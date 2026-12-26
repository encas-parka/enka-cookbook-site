/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-loan-return
 *
 * Déclaration de retour d'un prêt par son emprunteur (session requise) : la
 * ligne `team_borrowers` est résolue par le couple `(loan.ownerId, appelant)`
 * (multi-équipes), active ou révoquée. Le prêt doit appartenir à l'appelant
 * (`borrowerUser`) et être au statut `accepted` ; le réglage de l'équipe du
 * prêt `allowBorrowerReturn` doit être actif (sinon 403 « Réglage de retour
 * emprunteur désactivé pour cette équipe. »).
 *
 * Body : { loanId, clientToday, entryId, return: [{ materielId,
 *          lostQuantity?, brokenQuantity? }], returnNotes? } — `entryId`
 * requis, `returnNotes` ≤ 500 caractères.
 *
 * Tout se déroule dans une transaction : prêt, ligne emprunteur, réglage,
 * matériels et stocks relus frais ; décision pure
 * (`lib/borrower-loan-edit.js`). La déclaration exige chaque item du prêt une
 * fois exactement (`lostQuantity`/`brokenQuantity` omis valant 0, entiers ≥ 0,
 * somme ≤ quantité prêtée). Pour chaque item avec perte ou casse, un stock
 * frais inférieur à la perte déclarée est refusé en 400 (« Déclaration
 * supérieure au stock pour <matériel>. ») ; sinon `quantity` est décrémentée
 * de `lostQuantity` et `repairQuantity` incrémentée de `brokenQuantity`, chaque
 * matériel étant sauvegardé par `$app.save` (bump `updated` + SSE). Le prêt
 * passe `completed` (`returnedAt`, tampon de clôture, `returnNotes`,
 * `materiels` avec déclarations, journal `modifications` fusionné en `amended`
 * avec l'acteur de session). La projection `event_materiel` du prêt lié est
 * recalculée dans la même transaction (`lib/event-materiel-projection.js`,
 * mode `upsert`, acteur = `e.auth.id`) : statut conservé `confirmed` (D4),
 * quantités de `materiels` synchronisées (`lostQuantity`/`brokenQuantity`
 * portés par le prêt).
 *
 * Idempotence par état attendu : `entryId` journalisé et prêt `completed` →
 * 200 no-op (prêt projeté) sans aucune écriture de stock ; `entryId` journalisé
 * dans un autre état → 400 ; prêt terminal sans `entryId` journalisé → 400
 * « Prêt déjà clos. ». Réponse 200 : prêt projeté (projection minimale de
 * l'Espace emprunteur, sans `actorId` ni `entryId`), portant `eventId` et
 * `eventName`.
 */

routerAdd(
  "POST",
  "/api/enka/borrower-loan-return",
  function (e) {
    var edit = require(__hooks + "/lib/borrower-loan-edit.js");
    var trace = require(__hooks + "/lib/materiel-loan-trace.js");
    var space = require(__hooks + "/lib/borrower-space.js");
    var jsonField = require(__hooks + "/lib/json-field.js");
    var projection = require(__hooks + "/lib/event-materiel-projection.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var actor = { id: userId, name: e.auth.getString("name") || "" };

    var body = e.requestInfo().body || {};
    var validation = edit.validateReturnPayload(body);
    if (!validation.ok) {
      console.log(
        "Borrower loan return refused",
        "reason=invalid-payload",
        "userId=" + userId,
        "message=" + validation.message,
      );
      throw new BadRequestError(validation.message);
    }

    var nowIso = new Date().toISOString();
    var response = null;

    var readLoanFact = function (record) {
      return {
        id: record.id,
        status: record.getString("status") || "",
        ownerId: record.getString("ownerId") || "",
        borrowerUser: record.getString("borrowerUser") || "",
        eventId: record.getString("eventId") || "",
        eventName: record.getString("eventName") || "",
        startDate: record.getString("startDate") || "",
        endDate: record.getString("endDate") || "",
        expectedReturnDate: record.getString("expectedReturnDate") || "",
        materiels: jsonField.readJsonArrayField(record, "materiels"),
        notes: record.getString("notes") || "",
        returnNotes: record.getString("returnNotes") || "",
        returnedAt: record.getString("returnedAt") || "",
        completedAt: record.getString("completedAt") || "",
        completedById: record.getString("completedById") || "",
        completedByName: record.getString("completedByName") || "",
        modifications: jsonField.readJsonArrayField(record, "modifications"),
      };
    };

    var toRawRow = function (rowRecord) {
      return {
        id: rowRecord.id,
        eventId: rowRecord.getString("eventId") || "",
        name: rowRecord.getString("name") || "",
        quantity: rowRecord.getFloat("quantity"),
        status: rowRecord.getString("status") || "",
        groupId: rowRecord.getString("groupId") || "",
        loanId: rowRecord.getString("loanId") || "",
        sourceMaterielId: rowRecord.getString("sourceMaterielId") || "",
      };
    };

    var loadEventRows = function (txApp, eventId) {
      return txApp.findAllRecords(
        "event_materiel",
        $dbx.hashExp({ eventId: eventId }),
      );
    };

    var loadCatalogue = function (txApp, ownerId) {
      var out = [];
      if (!ownerId) return out;
      var materialRows = txApp.findRecordsByFilter(
        "materiel",
        "teamId = {:teamId}",
        "",
        999,
        0,
        { teamId: ownerId },
      );
      for (var i = 0; i < materialRows.length; i++) {
        out.push({
          id: materialRows[i].id,
          name: materialRows[i].getString("name") || "",
          type: materialRows[i].getString("type") || "",
          location: materialRows[i].getString("location") || "",
          quantity: materialRows[i].getFloat("quantity"),
          repairQuantity: materialRows[i].getFloat("repairQuantity"),
        });
      }
      return out;
    };

    var applyPlan = function (txApp, plan) {
      var collection = txApp.findCollectionByNameOrId("event_materiel");
      var creates = plan.creates.map(function (create) {
        var copy = {};
        for (var key in create) {
          if (Object.prototype.hasOwnProperty.call(create, key)) {
            copy[key] = create[key];
          }
        }
        return copy;
      });
      // D5 : un header auto-créé partagé par une autre référence conserve son
      // id dérivé d'origine ; en cas de collision dans l'événement cible,
      // l'id du header (et le groupId de ses allocations du plan) est
      // re-dérivé avec l'événement cible.
      var takenIds = {};
      for (var c = 0; c < creates.length; c++) {
        var create = creates[c];
        if (!create.id) continue;
        var collision = Boolean(takenIds[create.id]);
        if (!collision) {
          try {
            txApp.findRecordById("event_materiel", create.id);
            collision = true;
          } catch (err) {
            collision = false;
          }
        }
        if (!collision) {
          takenIds[create.id] = true;
          continue;
        }
        var oldId = create.id;
        var baseKey = create.groupId
          ? "loan-allocation:" +
            String(create.loanId || "") +
            ":" +
            String(create.sourceMaterielId || "")
          : "loan-header:" +
            String(create.loanId || "") +
            ":" +
            String(create.name || "")
              .toLowerCase()
              .trim();
        var targetEventId = String(create.eventId || "");
        var candidate = "";
        var attempt = 0;
        var candidateTaken = true;
        while (candidateTaken && attempt <= 50) {
          candidate = projection.derivePbId(
            baseKey + ":" + targetEventId + (attempt > 0 ? ":" + attempt : ""),
          );
          candidateTaken = Boolean(takenIds[candidate]);
          if (!candidateTaken) {
            try {
              txApp.findRecordById("event_materiel", candidate);
              candidateTaken = true;
            } catch (err) {
              candidateTaken = false;
            }
          }
          attempt++;
        }
        create.id = candidate;
        takenIds[candidate] = true;
        for (var o = 0; o < creates.length; o++) {
          if (creates[o].groupId === oldId) creates[o].groupId = candidate;
        }
      }
      for (var ci = 0; ci < creates.length; ci++) {
        var rowRecord = new Record(collection);
        var createRow = creates[ci];
        for (var fieldKey in createRow) {
          if (!Object.prototype.hasOwnProperty.call(createRow, fieldKey)) {
            continue;
          }
          var value = createRow[fieldKey];
          if (value === null || value === undefined) continue;
          rowRecord.set(fieldKey, value);
        }
        txApp.save(rowRecord);
      }
      for (var u = 0; u < plan.updates.length; u++) {
        var updated = txApp.findRecordById(
          "event_materiel",
          plan.updates[u].id,
        );
        var updateFields = plan.updates[u].fields;
        for (var updateKey in updateFields) {
          if (Object.prototype.hasOwnProperty.call(updateFields, updateKey)) {
            updated.set(updateKey, updateFields[updateKey]);
          }
        }
        txApp.save(updated);
      }
      for (var d = 0; d < plan.deleteIds.length; d++) {
        var toDelete = txApp.findRecordById(
          "event_materiel",
          plan.deleteIds[d],
        );
        txApp.delete(toDelete);
      }
    };

    // Projection conservée au retour (statut `completed` → allocation
    // `confirmed`, D4) : lignes de l'événement du prêt relues frais.
    var projectLoanProjection = function (txApp, saved) {
      var eventId = saved.getString("eventId") || "";
      if (!eventId) return;
      var targetEvent = null;
      try {
        targetEvent = txApp.findRecordById("events", eventId);
      } catch (err) {
        targetEvent = null;
      }
      if (!targetEvent) return;
      var eventRowRecords = loadEventRows(txApp, eventId);
      var rows = [];
      for (var r = 0; r < eventRowRecords.length; r++) {
        rows.push(toRawRow(eventRowRecords[r]));
      }
      var plan = projection.planProjection({
        mode: "upsert",
        loan: {
          id: saved.id,
          status: saved.getString("status") || "",
          eventId: eventId,
          eventName: targetEvent.getString("name") || "",
          ownerName: saved.getString("ownerName") || "",
          responsibleName: saved.getString("responsibleName") || "",
        },
        actorId: userId,
        materiels: jsonField.readJsonArrayField(saved, "materiels"),
        catalogue: loadCatalogue(txApp, saved.getString("ownerId") || ""),
        rows: rows,
      });
      applyPlan(txApp, plan);
    };

    $app.runInTransaction(function (txApp) {
      var loan;
      try {
        loan = txApp.findRecordById("materiel_loan", validation.loanId);
      } catch (err) {
        throw new NotFoundError(edit.MESSAGES.loanNotFound);
      }

      var loanFact = readLoanFact(loan);
      var ownerId = loanFact.ownerId;

      var borrowerStatus = "";
      if (ownerId) {
        var lines = txApp.findRecordsByFilter(
          "team_borrowers",
          "team = {:teamId} && user = {:userId}",
          "",
          1,
          0,
          { teamId: ownerId, userId: userId },
        );
        if (lines.length > 0) {
          borrowerStatus = lines[0].getString("status") || "";
        }
      }

      var allowBorrowerReturn = false;
      if (ownerId) {
        var settingsRows = txApp.findRecordsByFilter(
          "team_borrower_settings",
          "team = {:teamId}",
          "",
          1,
          0,
          { teamId: ownerId },
        );
        if (settingsRows.length > 0) {
          allowBorrowerReturn =
            settingsRows[0].getBool("allowBorrowerReturn") === true;
        }
      }

      var stockRecords = {};
      var stockFacts = [];
      if (ownerId) {
        var materialRows = txApp.findRecordsByFilter(
          "materiel",
          "teamId = {:teamId}",
          "",
          999,
          0,
          { teamId: ownerId },
        );
        for (var m = 0; m < materialRows.length; m++) {
          var material = materialRows[m];
          stockRecords[material.id] = material;
          stockFacts.push({
            id: material.id,
            name: material.getString("name") || "",
            quantity: material.getFloat("quantity"),
            repairQuantity: material.getFloat("repairQuantity"),
          });
        }
      }

      var decision = edit.decideBorrowerLoanReturn({
        loan: loanFact,
        borrowerStatus: borrowerStatus,
        allowBorrowerReturn: allowBorrowerReturn,
        nowIso: nowIso,
        actor: actor,
        entryId: validation.entryId,
        returnItems: validation.returnItems,
        returnNotes: validation.returnNotes,
        stocks: stockFacts,
        mergeModifications: trace.mergeModifications,
        decideLoanClosure: trace.decideLoanClosure,
        closureFields: trace.closureFields,
      });

      if (decision.action === "refuse") {
        console.log(
          "Borrower loan return refused",
          "reason=" + decision.code,
          "userId=" + userId,
          "loanId=" + loan.id,
          "message=" + decision.message,
        );
        if (decision.code === "forbidden") {
          throw new ForbiddenError(decision.message);
        }
        throw new BadRequestError(decision.message);
      }

      if (decision.action === "noop") {
        response = space.projectLoan(loanFact);
        return;
      }

      var updates = decision.stockUpdates || [];
      for (var u = 0; u < updates.length; u++) {
        var update = updates[u];
        var materialRecord = stockRecords[update.id];
        if (!materialRecord) continue;
        materialRecord.set("quantity", update.quantity);
        materialRecord.set("repairQuantity", update.repairQuantity);
        txApp.save(materialRecord);
      }

      var fields = decision.fields || {};
      for (var key in fields) {
        if (Object.prototype.hasOwnProperty.call(fields, key)) {
          loan.set(key, fields[key]);
        }
      }
      txApp.save(loan);

      var saved = txApp.findRecordById("materiel_loan", loan.id);
      projectLoanProjection(txApp, saved);
      response = space.projectLoan(readLoanFact(saved));
    });

    return e.json(200, response);
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
