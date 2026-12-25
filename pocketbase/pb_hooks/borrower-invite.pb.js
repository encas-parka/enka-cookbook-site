/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-invite
 *
 * Invitation (ou réactivation) d'un responsable d'un compte existant comme
 * Emprunteur d'équipe. Les comptes sont résolus côté serveur par email (la
 * `listRule` de `users` interdit la recherche client) ; les écritures
 * `team_borrowers` passent par cette route seule (`createRule`/`updateRule`
 * = null).
 *
 * Body : { teamId, emails: [...] } — `emails` non vide, ≤ 20 adresses après
 * normalisation (casse/espaces) et dédoublonnage.
 * Réponse 200 : { results: [{ email, result }] } — un item par email
 * dédoublonné, `result` parmi `not_found` (aucune écriture), `already_member`
 * (aucune ligne), `already_borrower` (ligne active), `reactivated` (ligne
 * révoquée → active, `revokedAt`/`revokedBy` vidés, `source: "invitation"`,
 * `invitedBy: owner`), `invited` (création active/invitation).
 * Erreurs : 401 sans session ; 400 payload invalide ; 404 équipe inconnue ;
 * 403 non-owner (« Réservé aux responsables de l'équipe. »).
 *
 * Tout se déroule dans une transaction (`runInTransaction`) : équipe et
 * lignes relues fraîches ; une collision d'unicité `(team, user)` est
 * rattrapée par relecture et convertie en `already_borrower`, jamais exposée
 * en 400. Les écritures passent par `$app.save` (bump `updated` + SSE). Pour
 * chaque issue `invited` ou `reactivated` seulement, le compte concerné est
 * notifié par email après le commit de la transaction (destinataires figés
 * dans la transaction, échec avalé — lib `lib/borrower-notifications.js`).
 */

routerAdd(
  "POST",
  "/api/enka/borrower-invite",
  function (e) {
    var admin = require(__hooks + "/lib/borrower-admin.js");
    var borrowerNotifications = require(
      __hooks + "/lib/borrower-notifications.js",
    );
    var emailTemplates = require(__hooks + "/lib/email-templates.js");
    var mailer = require(__hooks + "/lib/mailer.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;

    var body = e.requestInfo().body || {};
    var validation = admin.validateInvitePayload(body);
    if (!validation.ok) {
      console.log(
        "Borrower invite refused",
        "reason=invalid-payload",
        "userId=" + userId,
        "message=" + validation.message,
      );
      throw new BadRequestError(validation.message);
    }
    var teamId = validation.teamId;
    var results = [];
    var teamName = "";
    var notificationJobs = [];

    $app.runInTransaction(function (txApp) {
      var team;
      try {
        team = txApp.findRecordById("teams", teamId);
      } catch (err) {
        throw new NotFoundError(admin.MESSAGES.teamNotFound);
      }
      teamName = team.getString("name") || "";
      var teamFact = {
        id: team.id,
        owners: team.getStringSlice("owners") || [],
        members: team.getStringSlice("members") || [],
      };
      if (!admin.isOwner(teamFact, userId)) {
        console.log(
          "Borrower invite refused",
          "reason=not-owner",
          "userId=" + userId,
          "teamId=" + teamId,
        );
        throw new ForbiddenError(admin.FORBIDDEN_MESSAGE);
      }

      var findExistingRow = function (targetUserId) {
        var rows = txApp.findRecordsByFilter(
          "team_borrowers",
          "team = {:teamId} && user = {:userId}",
          "",
          1,
          0,
          { teamId: teamId, userId: targetUserId },
        );
        return rows.length > 0 ? rows[0] : null;
      };

      for (var i = 0; i < validation.emails.length; i++) {
        var email = validation.emails[i];
        var targetUser = null;
        try {
          targetUser = txApp.findFirstRecordByFilter(
            "users",
            "email = {:email}",
            { email: email },
          );
        } catch (err) {
          targetUser = null;
        }
        var targetId = targetUser ? targetUser.id : "";
        var existingRow = targetId ? findExistingRow(targetId) : null;
        var existingFact = existingRow
          ? {
              id: existingRow.id,
              status: existingRow.getString("status") || "",
            }
          : null;
        var decision = admin.decideInviteOutcome({
          email: email,
          userId: targetId,
          team: teamFact,
          existing: existingFact,
          invitedBy: userId,
        });

        if (decision.action === "update") {
          existingRow.set("status", decision.fields.status);
          existingRow.set("revokedAt", decision.fields.revokedAt);
          existingRow.set("revokedBy", decision.fields.revokedBy);
          existingRow.set("source", decision.fields.source);
          existingRow.set("invitedBy", decision.fields.invitedBy);
          txApp.save(existingRow);
        } else if (decision.action === "create") {
          var record = new Record(
            txApp.findCollectionByNameOrId("team_borrowers"),
          );
          record.set("team", decision.fields.team);
          record.set("user", decision.fields.user);
          record.set("status", decision.fields.status);
          record.set("source", decision.fields.source);
          record.set("invitedBy", decision.fields.invitedBy);
          try {
            txApp.save(record);
          } catch (err) {
            if (!admin.isUniqueViolation(err)) throw err;
            // Une autre requête a créé la ligne du couple entre-temps :
            // issue idempotente sur l'existant, jamais une 400 d'unicité.
            decision = { result: "already_borrower", email: email };
          }
        }
        if (
          decision.result === "invited" ||
          decision.result === "reactivated"
        ) {
          var targetEmail =
            (targetUser && targetUser.getString("email")) || email;
          notificationJobs.push({
            userId: targetId,
            email: targetEmail,
            reactivated: decision.result === "reactivated",
          });
        }
        results.push({ email: email, result: decision.result });
      }
    });

    if (notificationJobs.length > 0) {
      try {
        var notified = [];
        var reactivated = [];
        for (var j = 0; j < notificationJobs.length; j++) {
          var job = notificationJobs[j];
          var recipient = { userId: job.userId, email: job.email };
          if (job.reactivated) reactivated.push(recipient);
          else notified.push(recipient);
        }
        var baseUrl = emailTemplates.getBaseUrl();
        var dryRun = $os.getenv("ENKA_BORROWER_MAIL_DRY_RUN") === "1";
        var teamSnapshot = { id: teamId, name: teamName };
        if (notified.length > 0) {
          borrowerNotifications.notifyBorrowerInvitation({
            recipients: notified,
            team: teamSnapshot,
            reactivated: false,
            templates: emailTemplates,
            mailer: mailer,
            baseUrl: baseUrl,
            dryRun: dryRun,
            log: function (message) {
              console.log(message);
            },
          });
        }
        if (reactivated.length > 0) {
          borrowerNotifications.notifyBorrowerInvitation({
            recipients: reactivated,
            team: teamSnapshot,
            reactivated: true,
            templates: emailTemplates,
            mailer: mailer,
            baseUrl: baseUrl,
            dryRun: dryRun,
            log: function (message) {
              console.log(message);
            },
          });
        }
      } catch (err) {
        console.log("[borrower-invite] notification email échouée: " + err);
      }
    }

    return e.json(200, admin.buildInviteResponse(results));
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
