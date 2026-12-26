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
 *     catalogue `materiel` de l'équipe relu frais, événement cible relu frais
 *     (record `events` + `events.teams` → `teams.members`, jour serveur UTC)
 *     quand `eventId` est soumis, validation du payload (lien `eventId` sous
 *     P1 `lib/event-participant.js`, dates, items/quantités/stock exploitable
 *     par `lib/borrower-loan-validation.js`, notes) ;
 *   - succès : champs d'identité et de forme FORCÉS côté serveur par la lib
 *     (`lib/borrower-loan-create.js`), `e.next()` dans la transaction, puis
 *     projection `event_materiel` planifiée par
 *     `lib/event-materiel-projection.js` et appliquée via `txApp` si un
 *     événement est lié (acteur = `e.auth.id`) — un refus ou un échec de
 *     sauvegarde après écriture n'annule rien de partiel (transaction
 *     atomique).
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
  var participant = require(__hooks + "/lib/event-participant.js");
  var projection = require(__hooks + "/lib/event-materiel-projection.js");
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
    // D5 : un header auto-créé partagé par un autre prêt reste dans son
    // événement avec son id dérivé d'origine ; en cas de collision constatée
    // dans l'événement cible, l'id du header (et le groupId de ses
    // allocations dans le plan) est re-dérivé avec l'événement cible.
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
      var eventId = String(create.eventId || "");
      var candidate = "";
      var attempt = 0;
      var candidateTaken = true;
      while (candidateTaken && attempt <= 50) {
        candidate = projection.derivePbId(
          baseKey + ":" + eventId + (attempt > 0 ? ":" + attempt : ""),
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
      for (var key in createRow) {
        if (!Object.prototype.hasOwnProperty.call(createRow, key)) continue;
        var value = createRow[key];
        if (value === null || value === undefined) continue;
        rowRecord.set(key, value);
      }
      txApp.save(rowRecord);
    }
    for (var u = 0; u < plan.updates.length; u++) {
      var updated = txApp.findRecordById("event_materiel", plan.updates[u].id);
      var updateFields = plan.updates[u].fields;
      for (var fieldKey in updateFields) {
        if (Object.prototype.hasOwnProperty.call(updateFields, fieldKey)) {
          updated.set(fieldKey, updateFields[fieldKey]);
        }
      }
      txApp.save(updated);
    }
    for (var d = 0; d < plan.deleteIds.length; d++) {
      var toDelete = txApp.findRecordById("event_materiel", plan.deleteIds[d]);
      txApp.delete(toDelete);
    }
  };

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
          type: materials[m].getString("type") || "",
          location: materials[m].getString("location") || "",
          quantity: materials[m].getFloat("quantity"),
          repairQuantity: materials[m].getFloat("repairQuantity"),
        });
      }
    }

    var serverToday = new Date().toISOString().slice(0, 10);
    var submittedEventId = (record.getString("eventId") || "").trim();
    var eventFact = null;
    if (submittedEventId) {
      try {
        var eventRecord = txApp.findRecordById("events", submittedEventId);
        var eventTeamIds = eventRecord.getStringSlice("teams") || [];
        var eventTeamsMembers = [];
        for (var et = 0; et < eventTeamIds.length; et++) {
          try {
            var eventTeam = txApp.findRecordById("teams", eventTeamIds[et]);
            var eventTeamMembers = eventTeam.getStringSlice("members") || [];
            for (var em = 0; em < eventTeamMembers.length; em++) {
              eventTeamsMembers.push(eventTeamMembers[em]);
            }
          } catch (err) {
            // Équipe liée absente : ignorée, le participant peut venir d'ailleurs.
          }
        }
        eventFact = {
          id: eventRecord.id,
          name: eventRecord.getString("name") || "",
          status: eventRecord.getString("status") || "",
          dateEnd: eventRecord.getString("dateEnd") || "",
          createdBy: eventRecord.getString("createdBy") || "",
          guestUsers: eventRecord.getStringSlice("guestUsers") || [],
          teamsMembers: eventTeamsMembers,
        };
      } catch (err) {
        eventFact = null;
      }
    }

    var decision = create.decideBorrowerLoanCreate({
      isSuperuser: false,
      auth: authFact,
      team: teamFact,
      borrowerStatus: borrowerStatus,
      askedCount: askedCount,
      catalogue: catalogueFact,
      event: eventFact,
      today: serverToday,
      parseValidDay: calendar.parseValidDay,
      validateLoanItems: validation.validateLoanItems,
      isEventParticipant: participant.isEventParticipant,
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

    var createdEventId = decision.fields.eventId || "";
    if (createdEventId) {
      var freshLoan = null;
      try {
        freshLoan = txApp.findRecordById("materiel_loan", record.id);
      } catch (err) {
        freshLoan = null;
      }
      if (freshLoan) {
        var eventRowRecords = loadEventRows(txApp, createdEventId);
        var rawRows = [];
        for (var r = 0; r < eventRowRecords.length; r++) {
          rawRows.push(toRawRow(eventRowRecords[r]));
        }
        var plan = projection.planProjection({
          mode: "upsert",
          loan: {
            id: freshLoan.id,
            status: freshLoan.getString("status") || "",
            eventId: createdEventId,
            eventName: decision.fields.eventName || "",
            ownerName: freshLoan.getString("ownerName") || "",
            responsibleName: freshLoan.getString("responsibleName") || "",
          },
          actorId: authFact.id,
          materiels: jsonField.readJsonArrayField(freshLoan, "materiels"),
          catalogue: catalogueFact,
          rows: rawRows,
        });
        applyPlan(txApp, plan);
      }
    }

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
