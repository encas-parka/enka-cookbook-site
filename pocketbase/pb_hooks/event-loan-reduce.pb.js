/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/event-loan-reduce
 *
 * Un participant d'un événement réduit (jamais n'augmente) des items d'un
 * prêt d'une autre équipe lié à cet événement — le geste qui débloque la
 * suppression d'un besoin par des participants non membres de l'équipe du
 * matériel réservé. La règle `materiel_loan.update` (emprunteur ou équipe
 * propriétaire) ne peut pas porter ce geste : cette route est l'autorité.
 *
 * Body : { eventId, loanId, items: [{ materielId, quantity }] } — quantity
 * est la quantité CIBLE (≥ 0). Réponse : { ok, loanId, items } (items du
 * prêt après réduction). Erreurs : 403 non-participant, 400 tout le reste
 * (mauvais couple event/prêt, hausse, prêt non modifiable, item inconnu),
 * messages métier stables en français.
 *
 * Décision pure : `lib/event-loan-reduce.js` (validation décroissante,
 * prédicat participant = règle `event_materiel` du snapshot, phase éditable
 * minimale, plan de projections). Écritures dans UNE transaction
 * (`runInTransaction`) : prêt relu frais juste avant écriture, items mis à
 * jour (retirés à 0, **statut inchangé même si la liste est vidée** — prêt
 * vidé conservé et modifiable), entrée `modifications` `event_reduced`
 * appendée via la fusion du hook de traçabilité (acteur reconstruit depuis
 * la session), projections alignées (`lib` plan). Un rejeu du même payload
 * est un no-op accepté : aucune écriture, aucune entrée en double.
 *
 * Le save interne ne déclenche pas le hook de requête de traçabilité
 * (`materiel-loan-trace.pb.js` est en `onRecordUpdateRequest`) ; même s'il
 * le déclenchait, sa fusion par entryId dédoublonnerait l'entrée et
 * forcerait le même acteur de session.
 *
 * ES5 (var, pas d'arrow) : contrainte JSVM. Les aides sont chargées DANS le
 * handler (sérialisation/rejeu isolé).
 */

routerAdd(
  "POST",
  "/api/enka/event-loan-reduce",
  function (e) {
    var reduce = require(__hooks + "/lib/event-loan-reduce.js");
    var trace = require(__hooks + "/lib/materiel-loan-trace.js");
    var jsonField = require(__hooks + "/lib/json-field.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var actor = { id: userId, name: e.auth.getString("name") || "" };

    var body = e.requestInfo().body || {};
    var eventId = typeof body.eventId === "string" ? body.eventId : "";
    var loanId = typeof body.loanId === "string" ? body.loanId : "";
    if (!eventId || !loanId) {
      throw new BadRequestError("Événement ou prêt manquant.");
    }

    var refuse = function (message) {
      $app
        .logger()
        .info(
          "Event loan reduce refused",
          "reason",
          message,
          "userId",
          userId,
          "eventId",
          eventId,
          "loanId",
          loanId,
        );
      throw new BadRequestError(message);
    };

    // --- Événement frais + prédicat participant (règle event_materiel) ---
    var event;
    try {
      event = $app.findRecordById("events", eventId);
    } catch (err) {
      throw new NotFoundError("Événement introuvable.");
    }

    var teamIds = event.get("teams") || [];
    var teamsMembers = [];
    for (var t = 0; t < teamIds.length; t++) {
      try {
        var team = $app.findRecordById("teams", teamIds[t]);
        teamsMembers.push(team.get("members") || []);
      } catch (err) {
        teamsMembers.push([]);
      }
    }

    var participant = reduce.isEventParticipant({
      userId: userId,
      createdBy: event.getString("createdBy"),
      guestUsers: event.get("guestUsers") || [],
      teamsMembers: teamsMembers,
    });
    if (!participant) {
      $app
        .logger()
        .info(
          "Event loan reduce refused: not a participant",
          "userId",
          userId,
          "eventId",
          eventId,
          "loanId",
          loanId,
        );
      throw new ForbiddenError("Vous ne participez pas à cet événement.");
    }

    // --- Prêt frais + lien à l'événement (recontrôlés dans la transaction) ---
    var loan;
    try {
      loan = $app.findRecordById("materiel_loan", loanId);
    } catch (err) {
      throw new NotFoundError("Prêt introuvable.");
    }
    if (loan.getString("eventId") !== eventId) {
      refuse("Ce prêt n'est pas lié à cet événement.");
    }

    var nowIso = new Date().toISOString();
    var today = nowIso.slice(0, 10);
    var outcome = null;

    $app.runInTransaction(function (txApp) {
      var freshLoan;
      try {
        freshLoan = txApp.findRecordById("materiel_loan", loanId);
      } catch (err) {
        throw new NotFoundError("Prêt introuvable.");
      }
      if (freshLoan.getString("eventId") !== eventId) {
        refuse("Ce prêt n'est pas lié à cet événement.");
      }

      var loanItems = reduce.parseLoanItems(
        jsonField.readJsonArrayField(freshLoan, "materiels"),
      );
      var validation = reduce.validateReduction(body.items, loanItems);
      if (!validation.ok) {
        refuse(validation.message);
      }

      var editable = reduce.isLoanEditableForReduction(
        {
          status: freshLoan.getString("status"),
          startDate: freshLoan.getString("startDate"),
          endDate: freshLoan.getString("endDate"),
          returnedAt: freshLoan.getString("returnedAt"),
        },
        today,
      );
      if (!editable) {
        refuse(reduce.MESSAGES.pretNonModifiable);
      }

      if (!validation.changed) {
        // Rejeu idempotent : rien à écrire, aucune entrée en double.
        outcome = { items: loanItems };
        return;
      }

      var rows = txApp.findRecordsByFilter(
        "event_materiel",
        "eventId = {:eventId}",
        "",
        999,
        0,
        { eventId: eventId },
      );
      var rowInputs = [];
      for (var r = 0; r < rows.length; r++) {
        rowInputs.push({
          id: rows[r].id,
          loanId: rows[r].getString("loanId"),
          groupId: rows[r].getString("groupId"),
          sourceMaterielId: rows[r].getString("sourceMaterielId"),
          quantity: rows[r].getInt("quantity"),
        });
      }
      var plan = reduce.planProjectionUpdates(
        rowInputs,
        loanId,
        validation.targets,
      );

      var newItems = reduce.applyReduction(loanItems, validation.targets);

      // Entrée event_reduced appendée via la fusion de traçabilité : acteur
      // et horodatage reconstruits depuis la session quand bien même.
      var storedEntries = trace.parseModifications(
        jsonField.readJsonArrayField(freshLoan, "modifications"),
      );
      var knownIds = {};
      for (var s = 0; s < storedEntries.length; s++) {
        if (storedEntries[s].entryId) knownIds[storedEntries[s].entryId] = true;
      }
      var entryId = reduce.randomEntryId(Math.random);
      while (knownIds[entryId]) entryId = reduce.randomEntryId(Math.random);
      var candidate = {
        entryId: entryId,
        at: nowIso,
        actorId: userId,
        actorName: actor.name,
        action: "event_reduced",
      };
      var merged = trace.mergeModifications(
        jsonField.readJsonArrayField(freshLoan, "modifications"),
        storedEntries.concat([candidate]),
        actor,
        nowIso,
      );

      freshLoan.set("materiels", JSON.stringify(newItems));
      freshLoan.set("modifications", JSON.stringify(merged));
      txApp.save(freshLoan);

      var u;
      var record;
      for (u = 0; u < plan.updates.length; u++) {
        record = txApp.findRecordById("event_materiel", plan.updates[u].id);
        record.set("quantity", plan.updates[u].quantity);
        txApp.save(record);
      }
      for (u = 0; u < plan.detachIds.length; u++) {
        record = txApp.findRecordById("event_materiel", plan.detachIds[u]);
        record.set("loanId", "");
        txApp.save(record);
      }
      for (u = 0; u < plan.deleteIds.length; u++) {
        record = txApp.findRecordById("event_materiel", plan.deleteIds[u]);
        txApp.delete(record);
      }

      outcome = { items: newItems };
    });

    return e.json(200, { ok: true, loanId: loanId, items: outcome.items });
  },
  $apis.requireAuth(),
);
