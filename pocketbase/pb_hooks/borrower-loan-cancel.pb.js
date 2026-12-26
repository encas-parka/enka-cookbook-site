/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-loan-cancel
 *
 * Annulation d'un prêt par son emprunteur (session requise) : la ligne
 * `team_borrowers` est résolue par le couple `(loan.ownerId, appelant)`
 * (multi-équipes), le prêt doit appartenir à l'appelant (`borrowerUser`).
 *
 * Body : { loanId, clientToday, entryId } — `entryId` requis.
 *
 * Un emprunteur actif annule `asked` ou `accepted` jusqu'au jour de début
 * inclus ; un emprunteur révoqué annule seulement `accepted`, même fenêtre.
 * Tout se déroule dans une transaction : prêt et ligne relus frais, décision
 * pure (`lib/borrower-loan-edit.js`), écriture par `$app.save` (bump `updated`
 * + SSE) sans toucher aux projections d'événement. Le statut passe `canceled`,
 * le tampon de clôture est décidé par `decideLoanClosure` et mappé par
 * `closureFields` (`completedAt`/`completedById`/`completedByName`) et le journal
 * `modifications` est fusionné par `lib/materiel-loan-trace.js` (`amended`,
 * acteur et horodatage de session). Idempotence : `entryId` déjà journalisé
 * avec un prêt `canceled` → 200 no-op projeté ; `entryId` présent dans un
 * autre état → 400 ; prêt terminal sans `entryId` journalisé → 400 « Prêt
 * déjà clos. ». Réponse 200 : prêt projeté (projection minimale, sans
 * `actorId` ni `entryId`).
 */

routerAdd(
  "POST",
  "/api/enka/borrower-loan-cancel",
  function (e) {
    var edit = require(__hooks + "/lib/borrower-loan-edit.js");
    var calendar = require(__hooks + "/lib/borrower-calendar.js");
    var trace = require(__hooks + "/lib/materiel-loan-trace.js");
    var space = require(__hooks + "/lib/borrower-space.js");
    var jsonField = require(__hooks + "/lib/json-field.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var actor = { id: userId, name: e.auth.getString("name") || "" };

    var body = e.requestInfo().body || {};
    var validation = edit.validateCancelPayload(body);
    if (!validation.ok) {
      console.log(
        "Borrower loan cancel refused",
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

      var decision = edit.decideBorrowerLoanCancel({
        loan: loanFact,
        borrowerStatus: borrowerStatus,
        today: today,
        nowIso: nowIso,
        actor: actor,
        entryId: validation.entryId,
        parseValidDay: calendar.parseValidDay,
        mergeModifications: trace.mergeModifications,
        decideLoanClosure: trace.decideLoanClosure,
        closureFields: trace.closureFields,
      });

      if (decision.action === "refuse") {
        console.log(
          "Borrower loan cancel refused",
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
