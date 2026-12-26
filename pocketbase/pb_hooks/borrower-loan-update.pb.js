/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-loan-update
 *
 * Édition d'un prêt par son emprunteur (session requise) : la ligne
 * `team_borrowers` est résolue par le couple `(loan.ownerId, appelant)`, ce
 * qui couvre un emprunteur actif de plusieurs équipes sans paramètre `teamId`.
 * Le prêt doit appartenir à l'appelant (`borrowerUser`), qui doit être un
 * emprunteur actif de l'équipe du prêt (sinon 403 « Accès emprunteur
 * requis. »).
 *
 * Body : { loanId, clientToday, entryId, startDate?, endDate?, materiels?,
 *          notes?, eventId? } — `entryId` requis ; `eventId` accepté (chaîne,
 * vide/`null` = détachement, validé sous P1 et fenêtre `canEditEvent` quand il
 * est créé ou changé ; un `eventId` inchangé n'est jamais revalidé) ;
 * `eventName` forcé serveur depuis l'enregistrement `events` (jamais du
 * client) ; `ownerId`/`status`/`borrowerUser`/`responsibleId` restent refusés
 * (400).
 *
 * Tout se déroule dans une transaction (`runInTransaction`) : prêt, ligne
 * emprunteur, catalogue, événement cible et compteur de demandes `asked` relus
 * frais, décision pure (`lib/borrower-loan-edit.js`, validation d'items par
 * `lib/borrower-loan-validation.js`, prédicat P1
 * `lib/event-participant.js`), écriture par `txApp.save` (bump `updated` +
 * SSE), puis projection `event_materiel` par
 * `lib/event-materiel-projection.js` dans la même transaction : retrait des
 * lignes du prêt (par `loanId`, événements touchés) si `eventId` a changé ou
 * est vidé, puis projection (mode `upsert`) dans l'événement cible s'il est
 * non vide (acteur = `e.auth.id`). Le journal `modifications` est fusionné par
 * `lib/materiel-loan-trace.js` (`amended`, acteur et horodatage de session).
 * Une entrée `entryId` déjà journalisée est un no-op 200 tant que le prêt
 * reste dans la fenêtre d'édition emprunteur, un refus 400 sinon. Un prêt
 * terminal ou retourné est refusé (« Prêt déjà clos. »). Réponse 200 : prêt
 * projeté (projection minimale de l'Espace emprunteur, sans `actorId` ni
 * `entryId`), portant `eventId` et `eventName`.
 */

routerAdd(
  "POST",
  "/api/enka/borrower-loan-update",
  function (e) {
    var edit = require(__hooks + "/lib/borrower-loan-edit.js");
    var calendar = require(__hooks + "/lib/borrower-calendar.js");
    var itemValidation = require(__hooks + "/lib/borrower-loan-validation.js");
    var trace = require(__hooks + "/lib/materiel-loan-trace.js");
    var space = require(__hooks + "/lib/borrower-space.js");
    var jsonField = require(__hooks + "/lib/json-field.js");
    var participant = require(__hooks + "/lib/event-participant.js");
    var projection = require(__hooks + "/lib/event-materiel-projection.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var actor = { id: userId, name: e.auth.getString("name") || "" };

    var body = e.requestInfo().body || {};
    var validation = edit.validateUpdatePayload(body);
    if (!validation.ok) {
      console.log(
        "Borrower loan update refused",
        "reason=invalid-payload",
        "userId=" + userId,
        "message=" + validation.message,
      );
      throw new BadRequestError(validation.message);
    }

    var nowIso = new Date().toISOString();
    var today = calendar.resolveClientToday(
      body.clientToday,
      nowIso.slice(0, 10),
    );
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

    var projectResponse = function (fact) {
      var projected = space.projectLoan(fact);
      projected.eventId = fact.eventId;
      projected.eventName = fact.eventName;
      return projected;
    };

    var loadEventFact = function (txApp, eventId) {
      if (!eventId) return null;
      try {
        var eventRecord = txApp.findRecordById("events", eventId);
        var teamIds = eventRecord.getStringSlice("teams") || [];
        var teamsMembers = [];
        for (var t = 0; t < teamIds.length; t++) {
          try {
            var eventTeam = txApp.findRecordById("teams", teamIds[t]);
            var members = eventTeam.getStringSlice("members") || [];
            for (var m = 0; m < members.length; m++) {
              teamsMembers.push(members[m]);
            }
          } catch (err) {
            // Équipe liée absente : ignorée, le participant peut venir d'ailleurs.
          }
        }
        return {
          id: eventRecord.id,
          name: eventRecord.getString("name") || "",
          status: eventRecord.getString("status") || "",
          dateEnd: eventRecord.getString("dateEnd") || "",
          createdBy: eventRecord.getString("createdBy") || "",
          guestUsers: eventRecord.getStringSlice("guestUsers") || [],
          teamsMembers: teamsMembers,
        };
      } catch (err) {
        return null;
      }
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

    var loadLoanRows = function (txApp, loanId) {
      return txApp.findRecordsByFilter(
        "event_materiel",
        "loanId = {:loanId}",
        "",
        999,
        0,
        { loanId: loanId },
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

    var removeProjection = function (txApp, loanId) {
      var loanRowRecords = loadLoanRows(txApp, loanId);
      var touchedEventIds = [];
      for (var i = 0; i < loanRowRecords.length; i++) {
        var rowEventId = loanRowRecords[i].getString("eventId") || "";
        if (rowEventId && touchedEventIds.indexOf(rowEventId) === -1) {
          touchedEventIds.push(rowEventId);
        }
      }
      var rows = [];
      for (var eIdx = 0; eIdx < touchedEventIds.length; eIdx++) {
        var eventRows = loadEventRows(txApp, touchedEventIds[eIdx]);
        for (var rIdx = 0; rIdx < eventRows.length; rIdx++) {
          rows.push(toRawRow(eventRows[rIdx]));
        }
      }
      var plan = projection.planProjection({
        mode: "remove",
        rows: rows,
        loanIds: [loanId],
      });
      applyPlan(txApp, plan);
    };

    var projectLoanFromRecord = function (txApp, fresh) {
      var finalEventId = fresh.getString("eventId") || "";
      var targetEvent = null;
      try {
        targetEvent = txApp.findRecordById("events", finalEventId);
      } catch (err) {
        targetEvent = null;
      }
      if (!targetEvent) return;
      var eventRowRecords = loadEventRows(txApp, finalEventId);
      var rows = [];
      for (var r = 0; r < eventRowRecords.length; r++) {
        rows.push(toRawRow(eventRowRecords[r]));
      }
      var ownerId = fresh.getString("ownerId") || "";
      var plan = projection.planProjection({
        mode: "upsert",
        loan: {
          id: fresh.id,
          status: fresh.getString("status") || "",
          eventId: finalEventId,
          eventName: targetEvent.getString("name") || "",
          ownerName: fresh.getString("ownerName") || "",
          responsibleName: fresh.getString("responsibleName") || "",
        },
        actorId: userId,
        materiels: jsonField.readJsonArrayField(fresh, "materiels"),
        catalogue: loadCatalogue(txApp, ownerId),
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

      var catalogue = [];
      if (
        Object.prototype.hasOwnProperty.call(validation.fields, "materiels") &&
        validation.fields.materiels !== undefined
      ) {
        var materialRows = txApp.findRecordsByFilter(
          "materiel",
          "teamId = {:teamId}",
          "",
          999,
          0,
          { teamId: ownerId },
        );
        for (var m = 0; m < materialRows.length; m++) {
          catalogue.push({
            id: materialRows[m].id,
            name: materialRows[m].getString("name") || "",
            quantity: materialRows[m].getFloat("quantity"),
            repairQuantity: materialRows[m].getFloat("repairQuantity"),
          });
        }
      }

      var askedCount = 0;
      if (loanFact.status === "asked") {
        var askedRows = txApp.findRecordsByFilter(
          "materiel_loan",
          "ownerId = {:teamId} && borrowerUser = {:userId} && status = {:status}",
          "",
          999,
          0,
          { teamId: ownerId, userId: userId, status: "asked" },
        );
        askedCount = askedRows.length > 0 ? askedRows.length - 1 : 0;
        if (askedCount < 0) askedCount = 0;
      }

      var submittedHasEvent =
        Object.prototype.hasOwnProperty.call(validation.fields, "eventId") &&
        validation.fields.eventId !== undefined;
      var submittedEventId = "";
      if (submittedHasEvent) {
        var rawSubmittedEventId = validation.fields.eventId;
        if (rawSubmittedEventId === null) {
          submittedEventId = "";
        } else if (typeof rawSubmittedEventId === "string") {
          submittedEventId = rawSubmittedEventId.trim();
        }
      }
      var eventFact = null;
      if (
        submittedEventId &&
        submittedEventId !== (loanFact.eventId || "").trim()
      ) {
        eventFact = loadEventFact(txApp, submittedEventId);
      }

      var decision = edit.decideBorrowerLoanUpdate({
        loan: loanFact,
        borrowerStatus: borrowerStatus,
        today: today,
        nowIso: nowIso,
        actor: actor,
        fields: validation.fields,
        hasFields: validation.hasFields,
        entryId: validation.entryId,
        catalogue: catalogue,
        askedCount: askedCount,
        event: eventFact,
        parseValidDay: calendar.parseValidDay,
        validateLoanItems: itemValidation.validateLoanItems,
        isEventParticipant: participant.isEventParticipant,
        mergeModifications: trace.mergeModifications,
      });

      if (decision.action === "refuse") {
        console.log(
          "Borrower loan update refused",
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
        response = projectResponse(loanFact);
        return;
      }

      var previousEventId = loanFact.eventId || "";
      var fields = decision.fields || {};
      for (var key in fields) {
        if (Object.prototype.hasOwnProperty.call(fields, key)) {
          loan.set(key, fields[key]);
        }
      }
      txApp.save(loan);

      var saved = txApp.findRecordById("materiel_loan", loan.id);
      var savedFact = readLoanFact(saved);
      var finalEventId = savedFact.eventId || "";
      if (finalEventId !== previousEventId) {
        removeProjection(txApp, loan.id);
      }
      if (finalEventId) {
        projectLoanFromRecord(txApp, saved);
      }
      response = projectResponse(savedFact);
    });

    return e.json(200, response);
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
