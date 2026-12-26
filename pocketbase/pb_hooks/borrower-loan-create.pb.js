/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook requête : création de `materiel_loan` par un Emprunteur d'équipe —
 * autorité serveur de la demande d'emprunt (voir docs/pocketbase_collections.md).
 *
 * La règle API `createRule` est évaluée AVANT ce hook : la branche non-membre
 * laisse passer la seule forme `status = "asked"` ; le hook tranche ensuite,
 * dans `e.app.runInTransaction` (`e.app = txApp`) :
 *   - superuser, session sans compte `users` ou membre de l'équipe
 *     propriétaire → passage inchangé (`e.next()`) ;
 *   - non-membre : équipe relue fraîche, ligne `team_borrowers` active de
 *     l'appelant exigée (sinon 403 « Accès emprunteur requis. » — révoqué ou
 *     sans ligne compris), plafond de 5 demandes `asked` du couple relu frais,
 *     catalogue `materiel` de l'équipe relu frais, validation du payload
 *     (`eventId` refusé, dates, items/quantités/stock exploitable par
 *     `lib/borrower-loan-validation.js`, notes) ;
 *   - succès : champs d'identité et de forme FORCÉS côté serveur par la lib
 *     (`lib/borrower-loan-create.js`), puis `e.next()` dans la transaction —
 *     un refus ou un échec de sauvegarde après écriture n'annule rien de
 *     partiel (transaction atomique).
 *
 * La décision est pure (`decideBorrowerLoanCreate`) : faits frais,
 * `parseValidDay` (`lib/borrower-calendar.js`) et `validateLoanItems`
 * (`lib/borrower-loan-validation.js`) injectés, testée sous Vitest. Pour une création emprunteur acceptée, les responsables
 * (owners) sont notifiés par email APRÈS le commit de la transaction (un
 * rollback n'envoie rien ; destinataires figés dans la transaction, échec
 * avalé — lib `lib/borrower-notifications.js`).
 *
 * Chargé par `require(__hooks + "/lib/borrower-loan-create.js")` DANS le
 * handler (les handlers JSVM sont sérialisés puis rejoués isolément).
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

onRecordCreateRequest(function (e) {
  var create = require(__hooks + "/lib/borrower-loan-create.js");
  var calendar = require(__hooks + "/lib/borrower-calendar.js");
  var validation = require(__hooks + "/lib/borrower-loan-validation.js");
  var jsonField = require(__hooks + "/lib/json-field.js");
  var borrowerNotifications = require(
    __hooks + "/lib/borrower-notifications.js",
  );
  var emailTemplates = require(__hooks + "/lib/email-templates.js");
  var mailer = require(__hooks + "/lib/mailer.js");

  if (e.hasSuperuserAuth() || !e.auth || !e.auth.id) {
    e.next();
    return;
  }

  var authCollectionName = "";
  try {
    authCollectionName = e.auth.collection().name;
  } catch (err) {
    authCollectionName = "";
  }
  if (authCollectionName !== "users") {
    e.next();
    return;
  }

  var authFact = {
    id: e.auth.id,
    // Nom du compte uniquement : jamais d'email stocké ni expose.
    name: e.auth.getString("name") || "",
  };
  var record = e.record;
  var ownerId = record.getString("ownerId") || "";
  var notification = null;

  e.app.runInTransaction(function (txApp) {
    e.app = txApp;

    var teamFact = null;
    if (ownerId) {
      try {
        var team = txApp.findRecordById("teams", ownerId);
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

    var borrowerStatus = "";
    if (teamFact) {
      var lines = txApp.findRecordsByFilter(
        "team_borrowers",
        "team = {:teamId} && user = {:userId}",
        "",
        1,
        0,
        { teamId: teamFact.id, userId: authFact.id },
      );
      if (lines.length > 0) {
        borrowerStatus = lines[0].getString("status") || "";
      }
    }

    var askedCount = 0;
    if (teamFact) {
      askedCount = txApp.findRecordsByFilter(
        "materiel_loan",
        "ownerId = {:teamId} && borrowerUser = {:userId} && status = {:status}",
        "",
        999,
        0,
        { teamId: teamFact.id, userId: authFact.id, status: "asked" },
      ).length;
    }

    var catalogueFact = [];
    if (teamFact) {
      var materials = txApp.findRecordsByFilter(
        "materiel",
        "teamId = {:teamId}",
        "",
        999,
        0,
        { teamId: teamFact.id },
      );
      for (var m = 0; m < materials.length; m++) {
        catalogueFact.push({
          id: materials[m].id,
          name: materials[m].getString("name") || "",
          quantity: materials[m].getFloat("quantity"),
          repairQuantity: materials[m].getFloat("repairQuantity"),
        });
      }
    }

    var decision = create.decideBorrowerLoanCreate({
      isSuperuser: false,
      auth: authFact,
      team: teamFact,
      borrowerStatus: borrowerStatus,
      askedCount: askedCount,
      catalogue: catalogueFact,
      parseValidDay: calendar.parseValidDay,
      validateLoanItems: validation.validateLoanItems,
      loan: {
        eventId: record.getString("eventId") || "",
        startDate: record.getString("startDate") || "",
        endDate: record.getString("endDate") || "",
        materiels: jsonField.readJsonArrayField(record, "materiels"),
        notes: record.getString("notes") || "",
      },
    });

    if (decision.action === "pass") {
      e.next();
      return;
    }

    if (decision.action === "refuse") {
      console.log(
        "Borrower loan create refused",
        "reason=" + decision.code,
        "userId=" + authFact.id,
        "ownerId=" + ownerId,
        "message=" + decision.message,
      );
      if (decision.code === "forbidden") {
        throw new ForbiddenError(decision.message);
      }
      throw new BadRequestError(decision.message);
    }

    // Destinataires figés DANS la transaction (snapshot owners) avant la
    // sauvegarde ; l'envoi partira après le commit seulement.
    var recipientSnapshot = borrowerNotifications.collectOwnerRecipients({
      app: txApp,
      team: teamFact,
    });
    var teamSnapshot = { id: teamFact.id, name: teamFact.name };

    var fields = decision.fields;
    for (var key in fields) {
      if (Object.prototype.hasOwnProperty.call(fields, key)) {
        record.set(key, fields[key]);
      }
    }

    e.next();

    notification = {
      recipients: recipientSnapshot,
      team: teamSnapshot,
      borrowerName: authFact.name,
      loan: {
        id: record.id || record.getString("id") || "",
        startDate: record.getString("startDate") || "",
        endDate: record.getString("endDate") || "",
        notes: record.getString("notes") || "",
        materiels: decision.items || [],
      },
    };
  });

  if (notification) {
    try {
      borrowerNotifications.notifyNewBorrowerLoan({
        recipients: notification.recipients,
        team: notification.team,
        borrowerName: notification.borrowerName,
        loan: notification.loan,
        templates: emailTemplates,
        mailer: mailer,
        baseUrl: emailTemplates.getBaseUrl(),
        dryRun: $os.getenv("ENKA_BORROWER_MAIL_DRY_RUN") === "1",
        log: function (message) {
          console.log(message);
        },
      });
    } catch (err) {
      console.log("[borrower-loan-create] notification email échouée: " + err);
    }
  }
}, "materiel_loan");
