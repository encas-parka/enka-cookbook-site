/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-revoke
 *
 * Révocation d'un Emprunteur d'équipe par un responsable (owner seulement) :
 * la ligne `team_borrowers` reste (trace : `revokedAt`, `revokedBy`, source),
 * l'historique des prêts est conservé. Tous les prêts `asked` du couple
 * (`ownerId = team`, `borrowerUser = user`) passent `canceled` dans la même
 * transaction, avec tampon de clôture et entrée journal `amended` portant un
 * `entryId` généré côté serveur (collision vérifiée contre le journal
 * stocké, acteur = owner). Pour ces prêts `asked` annulés, la projection
 * `event_materiel` est retirée dans la même transaction
 * (`lib/event-materiel-projection.js`, mode `remove`, lignes de leurs
 * événements, `loanIds` de tous les prêts annulés). Les prêts `accepted`
 * restent intacts.
 *
 * Body : { borrowerId }
 * Réponse 200 : la ligne projetée `{id, team, user, status, source,
 * invitedBy, revokedAt, revokedBy, created, updated}`.
 * Erreurs : 401 sans session ; 400 payload invalide ; 404 emprunteur ou
 * équipe inconnus ; 403 non-owner (« Réservé aux responsables de l'équipe. »).
 * Ligne déjà révoquée → 200 idempotent sans aucune écriture.
 *
 * Écritures par `$app.save` uniquement (bump `updated` + SSE), jamais de SQL
 * brut ; le hook requête de traçabilité ne s'exécute pas sur ces écritures,
 * d'où la fusion du journal par la lib partagée. Pour une révocation
 * effective seulement (jamais une ligne déjà révoquée), l'emprunteur est
 * notifié par email après le commit de la transaction (destinataire figé dans
 * la transaction, échec avalé — lib `lib/borrower-notifications.js`).
 */

routerAdd(
  "POST",
  "/api/enka/borrower-revoke",
  function (e) {
    var admin = require(__hooks + "/lib/borrower-admin.js");
    var trace = require(__hooks + "/lib/materiel-loan-trace.js");
    var jsonField = require(__hooks + "/lib/json-field.js");
    var projection = require(__hooks + "/lib/event-materiel-projection.js");
    var borrowerNotifications = require(
      __hooks + "/lib/borrower-notifications.js",
    );
    var emailTemplates = require(__hooks + "/lib/email-templates.js");
    var mailer = require(__hooks + "/lib/mailer.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var actor = { id: userId, name: e.auth.getString("name") || "" };

    var body = e.requestInfo().body || {};
    var validation = admin.validateRevokePayload(body);
    if (!validation.ok) {
      console.log(
        "Borrower revoke refused",
        "reason=invalid-payload",
        "userId=" + userId,
        "message=" + validation.message,
      );
      throw new BadRequestError(validation.message);
    }

    var nowIso = new Date().toISOString();
    var response = null;
    var notification = null;

    var projectRow = function (record) {
      return admin.projectBorrowerLine({
        id: record.id,
        team: record.getString("team") || "",
        user: record.getString("user") || "",
        status: record.getString("status") || "",
        source: record.getString("source") || "",
        invitedBy: record.getString("invitedBy") || "",
        revokedAt: record.getString("revokedAt") || "",
        revokedBy: record.getString("revokedBy") || "",
        created: record.getString("created") || "",
        updated: record.getString("updated") || "",
      });
    };

    var readLoanFact = function (record) {
      return {
        id: record.id,
        status: record.getString("status") || "",
        ownerId: record.getString("ownerId") || "",
        borrowerUser: record.getString("borrowerUser") || "",
        modifications: jsonField.readJsonArrayField(record, "modifications"),
        completedAt: record.getString("completedAt") || "",
        completedById: record.getString("completedById") || "",
        completedByName: record.getString("completedByName") || "",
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

    $app.runInTransaction(function (txApp) {
      var row;
      try {
        row = txApp.findRecordById("team_borrowers", validation.borrowerId);
      } catch (err) {
        throw new NotFoundError(admin.MESSAGES.borrowerNotFound);
      }

      var teamId = row.getString("team") || "";
      var team;
      try {
        team = txApp.findRecordById("teams", teamId);
      } catch (err) {
        throw new NotFoundError(admin.MESSAGES.teamNotFound);
      }
      var teamFact = {
        id: team.id,
        name: team.getString("name") || "",
        owners: team.getStringSlice("owners") || [],
        members: team.getStringSlice("members") || [],
      };
      if (!admin.isOwner(teamFact, userId)) {
        console.log(
          "Borrower revoke refused",
          "reason=not-owner",
          "userId=" + userId,
          "teamId=" + teamId,
        );
        throw new ForbiddenError(admin.FORBIDDEN_MESSAGE);
      }

      var revokePlan = admin.planLineRevoke({
        status: row.getString("status") || "",
        actor: actor,
        nowIso: nowIso,
      });
      if (revokePlan.action === "noop") {
        response = projectRow(row);
        return;
      }

      row.set("status", revokePlan.fields.status);
      row.set("revokedAt", revokePlan.fields.revokedAt);
      row.set("revokedBy", revokePlan.fields.revokedBy);
      txApp.save(row);

      // Demandes en attente du couple annulées dans la même transaction ; les
      // prêts acceptés (et tout autre statut) restent intacts.
      var borrowerUserId = row.getString("user") || "";
      var askedLoans = txApp.findRecordsByFilter(
        "materiel_loan",
        "ownerId = {:teamId} && borrowerUser = {:userId} && status = 'asked'",
        "",
        500,
        0,
        { teamId: teamId, userId: borrowerUserId },
      );
      var canceledLoanIds = [];
      for (var i = 0; i < askedLoans.length; i++) {
        var loan = askedLoans[i];
        var loanFact = readLoanFact(loan);
        var knownIds = {};
        var stored = trace.parseModifications(loanFact.modifications);
        for (var s = 0; s < stored.length; s++) {
          if (stored[s] && stored[s].entryId)
            knownIds[stored[s].entryId] = true;
        }
        var entryId = admin.generateEntryId(function () {
          return $security.pseudorandomStringWithAlphabet(
            admin.ENTRY_ID_LENGTH,
            admin.ENTRY_ID_ALPHABET,
          );
        }, knownIds);
        var cancel = admin.planAskedLoanCancel({
          loan: loanFact,
          actor: actor,
          nowIso: nowIso,
          entryId: entryId,
          mergeModifications: trace.mergeModifications,
          decideLoanClosure: trace.decideLoanClosure,
          closureFields: trace.closureFields,
        });
        for (var key in cancel.fields) {
          if (Object.prototype.hasOwnProperty.call(cancel.fields, key)) {
            loan.set(key, cancel.fields[key]);
          }
        }
        txApp.save(loan);
        canceledLoanIds.push(loan.id);
      }

      // Projection retirée pour chacun des prêts annulés (allocations par
      // `loanId`, headers auto-créés devenus vides) dans la même transaction.
      if (canceledLoanIds.length > 0) {
        var touchedEventIds = [];
        var rows = [];
        for (var c = 0; c < canceledLoanIds.length; c++) {
          var loanRowRecords = txApp.findRecordsByFilter(
            "event_materiel",
            "loanId = {:loanId}",
            "",
            999,
            0,
            { loanId: canceledLoanIds[c] },
          );
          for (var lr = 0; lr < loanRowRecords.length; lr++) {
            var rowEventId = loanRowRecords[lr].getString("eventId") || "";
            if (rowEventId && touchedEventIds.indexOf(rowEventId) === -1) {
              touchedEventIds.push(rowEventId);
            }
          }
        }
        for (var e = 0; e < touchedEventIds.length; e++) {
          var eventRows = txApp.findAllRecords(
            "event_materiel",
            $dbx.hashExp({ eventId: touchedEventIds[e] }),
          );
          for (var r = 0; r < eventRows.length; r++) {
            rows.push(toRawRow(eventRows[r]));
          }
        }
        var projectionPlan = projection.planProjection({
          mode: "remove",
          rows: rows,
          loanIds: canceledLoanIds,
        });
        for (var d = 0; d < projectionPlan.deleteIds.length; d++) {
          var toDelete = txApp.findRecordById(
            "event_materiel",
            projectionPlan.deleteIds[d],
          );
          txApp.delete(toDelete);
        }
      }

      var recipient = [];
      if (borrowerUserId) {
        var targetUser = null;
        try {
          targetUser = txApp.findRecordById("users", borrowerUserId);
        } catch (err) {
          targetUser = null;
        }
        var targetEmail = targetUser ? targetUser.getString("email") || "" : "";
        if (targetEmail) {
          recipient.push({ userId: borrowerUserId, email: targetEmail });
        }
      }
      notification = {
        recipients: recipient,
        team: { id: teamFact.id, name: teamFact.name },
      };

      response = projectRow(txApp.findRecordById("team_borrowers", row.id));
    });

    if (notification) {
      try {
        borrowerNotifications.notifyBorrowerRevocation({
          recipients: notification.recipients,
          team: notification.team,
          templates: emailTemplates,
          mailer: mailer,
          baseUrl: emailTemplates.getBaseUrl(),
          dryRun: $os.getenv("ENKA_BORROWER_MAIL_DRY_RUN") === "1",
          log: function (message) {
            console.log(message);
          },
        });
      } catch (err) {
        console.log("[borrower-revoke] notification email échouée: " + err);
      }
    }

    return e.json(200, response);
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
