/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-join
 *
 * Adhésion d'un compte connecté comme Emprunteur d'équipe par le Lien
 * emprunteur (jeton secret). Le jeton fait foi : il résout la ligne
 * `team_borrower_settings` puis l'équipe, et une fois résolu `teamId` /
 * `teamName` figurent dans la réponse pour toutes les issues sauf
 * `invalid_token`.
 *
 * Body : { token }
 * Réponse 200 : { result, teamId?, teamName? }
 *   `invalid_token` | `link_disabled` | `already_member` | `revoked` |
 *   `already_borrower` | `joined` — aucune écriture hors `joined` (statut
 *   `active`, source `link`). Un jeton désactivé ou régénéré ne résout rien
 *   de plus qu'un jeton inconnu ou renvoie `link_disabled`.
 *
 * Tout se déroule dans une transaction (`runInTransaction`) : jeton, équipe
 * et ligne `team_borrowers` du couple sont relus frais ; une collision
 * d'unicité sur `(team, user)` est rattrapée par relecture fraîche de la
 * ligne gagnante et issue idempotente (`already_borrower`/`revoked`), jamais
 * exposée en 400. Les écritures passent par `$app.save` (bump `updated` +
 * SSE) ; aucun SQL brut. Pour `joined` seulement, les responsables (owners)
 * sont notifiés par email après le commit de la transaction (destinataires
 * figés dans la transaction, échec avalé — lib `lib/borrower-notifications.js`).
 *
 * Décision pure : `lib/borrower-join.js` (`decideBorrowerJoin`,
 * `buildJoinResponse`, `isUniqueViolation`). Contraintes JSVM : CommonJS,
 * `require(__hooks + "/lib/…")` dans le handler, pas d'async, pas d'état
 * mutable partagé, `console.log` pour les refus.
 */

routerAdd(
  "POST",
  "/api/enka/borrower-join",
  function (e) {
    var join = require(__hooks + "/lib/borrower-join.js");
    var borrowerNotifications = require(
      __hooks + "/lib/borrower-notifications.js",
    );
    var emailTemplates = require(__hooks + "/lib/email-templates.js");
    var mailer = require(__hooks + "/lib/mailer.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var authName = e.auth.getString("name") || "";
    var body = e.requestInfo().body || {};
    var token = typeof body.token === "string" ? body.token : "";
    var outcome = null;
    var teamSnapshot = null;
    var recipientSnapshot = [];

    $app.runInTransaction(function (txApp) {
      // --- Jeton, équipe et ligne emprunteur relus frais ----------------
      var settingsRow = null;
      if (token) {
        try {
          var settingsRows = txApp.findRecordsByFilter(
            "team_borrower_settings",
            "token = {:token}",
            "",
            1,
            0,
            { token: token },
          );
          if (settingsRows.length > 0) settingsRow = settingsRows[0];
        } catch (err) {
          settingsRow = null;
        }
      }

      var settingsFact = null;
      var teamFact = null;
      if (settingsRow) {
        var teamId = settingsRow.getString("team") || "";
        if (teamId) {
          try {
            var team = txApp.findRecordById("teams", teamId);
            teamFact = {
              id: team.id,
              name: team.getString("name") || "",
              members: team.getStringSlice("members") || [],
              owners: team.getStringSlice("owners") || [],
            };
          } catch (err) {
            teamFact = null;
          }
        }
        if (teamFact) {
          settingsFact = {
            linkEnabled: settingsRow.getBool("linkEnabled") === true,
          };
        }
      }

      var existingStatus = "";
      if (teamFact) {
        var lines = txApp.findRecordsByFilter(
          "team_borrowers",
          "team = {:teamId} && user = {:userId}",
          "",
          1,
          0,
          { teamId: teamFact.id, userId: userId },
        );
        if (lines.length > 0) {
          existingStatus = lines[0].getString("status") || "";
        }
      }

      var facts = {
        auth: { id: userId },
        token: token,
        settings: settingsFact,
        team: teamFact,
        existingStatus: existingStatus,
      };
      var decision = join.decideBorrowerJoin(facts);

      if (decision.action !== "create") {
        outcome = decision;
        return;
      }

      // --- Création : collision d'unicité rattrapée et convertie en issue
      // idempotente de la ligne gagnante (jamais de 400 d'unicité). -----------
      var attempts = 0;
      while (attempts < 3 && !outcome) {
        attempts++;
        var record = new Record(
          txApp.findCollectionByNameOrId("team_borrowers"),
        );
        record.set("team", decision.fields.team);
        record.set("user", decision.fields.user);
        record.set("status", decision.fields.status);
        record.set("source", decision.fields.source);
        try {
          txApp.save(record);
          outcome = decision;
        } catch (err) {
          if (!join.isUniqueViolation(err)) throw err;
          var freshLines = txApp.findRecordsByFilter(
            "team_borrowers",
            "team = {:teamId} && user = {:userId}",
            "",
            1,
            0,
            { teamId: teamFact.id, userId: userId },
          );
          var freshStatus =
            freshLines.length > 0
              ? freshLines[0].getString("status") || ""
              : "";
          facts.existingStatus = freshStatus;
          decision = join.decideBorrowerJoin(facts);
          if (decision.action !== "create") outcome = decision;
        }
      }

      if (!outcome) {
        console.log(
          "Borrower join failed",
          "reason=attempts-exhausted",
          "userId=" + userId,
          "teamId=" + teamFact.id,
        );
        throw new Error("Impossible d'enregistrer l'adhésion emprunteur.");
      }

      if (outcome.result === "joined") {
        teamSnapshot = { id: teamFact.id, name: teamFact.name };
        recipientSnapshot = borrowerNotifications.collectOwnerRecipients({
          app: txApp,
          team: teamFact,
        });
      }
    });

    console.log(
      "Borrower join",
      "result=" + outcome.result,
      "userId=" + userId,
      "teamId=" + (outcome.teamId || ""),
    );

    if (outcome.result === "joined") {
      try {
        borrowerNotifications.notifyNewBorrower({
          recipients: recipientSnapshot,
          team: teamSnapshot,
          borrowerName: authName,
          templates: emailTemplates,
          mailer: mailer,
          baseUrl: emailTemplates.getBaseUrl(),
          dryRun: $os.getenv("ENKA_BORROWER_MAIL_DRY_RUN") === "1",
          log: function (message) {
            console.log(message);
          },
        });
      } catch (err) {
        console.log("[borrower-join] notification email échouée: " + err);
      }
    }

    return e.json(200, join.buildJoinResponse(outcome));
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
