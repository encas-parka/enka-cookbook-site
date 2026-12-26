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
 * avec l'acteur de session), sans toucher aucune projection d'événement.
 *
 * Idempotence par état attendu : `entryId` journalisé et prêt `completed` →
 * 200 no-op (prêt projeté) sans aucune écriture de stock ; `entryId` journalisé
 * dans un autre état → 400 ; prêt terminal sans `entryId` journalisé → 400
 * « Prêt déjà clos. ». Réponse 200 : prêt projeté (projection minimale de
 * l'Espace emprunteur, sans `actorId` ni `entryId`).
 */

routerAdd(
  "POST",
  "/api/enka/borrower-loan-return",
  function (e) {
    var edit = require(__hooks + "/lib/borrower-loan-edit.js");
    var trace = require(__hooks + "/lib/materiel-loan-trace.js");
    var space = require(__hooks + "/lib/borrower-space.js");
    var jsonField = require(__hooks + "/lib/json-field.js");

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
      response = space.projectLoan(readLoanFact(saved));
    });

    return e.json(200, response);
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
