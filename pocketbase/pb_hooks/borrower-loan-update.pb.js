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
 *          notes? } — `entryId` requis ; les champs `eventId`/`eventName`/
 * `ownerId`/`status`/`borrowerUser`/`responsibleId` sont refusés (400).
 *
 * Tout se déroule dans une transaction (`runInTransaction`) : prêt, ligne
 * emprunteur, catalogue et compteur de demandes `asked` relus frais, décision
 * pure (`lib/borrower-loan-edit.js`, validation d'items par
 * `lib/borrower-loan-validation.js`), puis écriture par `$app.save` (bump
 * `updated` + SSE) sans toucher aux projections d'événement. Le journal
 * `modifications` est fusionné par `lib/materiel-loan-trace.js` (`amended`,
 * acteur et horodatage de session). Une entrée `entryId` déjà journalisée est
 * un no-op 200 tant que le prêt reste dans la fenêtre d'édition emprunteur,
 * un refus 400 sinon. Un prêt terminal ou retourné est refusé (« Prêt déjà
 * clos. »). Réponse 200 : prêt projeté (projection minimale de l'Espace
 * emprunteur, sans `actorId` ni `entryId`).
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
        parseValidDay: calendar.parseValidDay,
        validateLoanItems: itemValidation.validateLoanItems,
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
