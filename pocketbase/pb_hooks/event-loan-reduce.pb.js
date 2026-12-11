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
 * Body : { eventId, loanId, items: [{ materielId, quantity }], clientToday }
 * — quantity est la quantité CIBLE (≥ 0) ; `clientToday` (`YYYY-MM-DD`, jour
 * LOCAL du client) borne la phase éditable (voir `resolveClientToday` dans
 * la lib : accepté seulement à ±1 jour du jour UTC serveur, sinon repli).
 * Réponse : { ok, loanId, items } (items du prêt après réduction). Erreurs :
 * 403 non-participant, 400 tout le reste (mauvais couple event/prêt, hausse,
 * prêt non modifiable, item inconnu, prêt incohérent), messages métier
 * stables en français.
 *
 * Décision pure : `lib/event-loan-reduce.js` (validation décroissante,
 * prédicat participant = règle `event_materiel` vivante `?~` any-element,
 * phase éditable minimale sur le jour résolu, plan de projections, lecture
 * paginée des lignes). Tout — résolution événement/participant, relecture
 * du prêt, écritures — dans UNE transaction (`runInTransaction`) : items
 * mis à jour (retirés à 0, **statut inchangé même si la liste est vidée** —
 * prêt vidé conservé et modifiable), entrée `modifications` `event_reduced`
 * appendée via la fusion du hook de traçabilité (acteur reconstruit depuis
 * la session ; seul ce chemin interne pose `event_reduced`), projections
 * alignées (`lib` plan : header auto-créé conservé tel quel s'il reste un
 * apport, supprimé seulement vide). Un rejeu du même payload est un no-op
 * accepté : aucune écriture, aucune entrée en double.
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

    // `$app.logger()` est invisible sur 0.41.1 (mesuré dans le repo) :
    // `console.log` comme les autres hooks qui consignent un refus.
    var refuse = function (message) {
      console.log(
        "Event loan reduce refused",
        "reason=" + message,
        "userId=" + userId,
        "eventId=" + eventId,
        "loanId=" + loanId,
      );
      throw new BadRequestError(message);
    };

    var nowIso = new Date().toISOString();
    var today = reduce.resolveClientToday(
      body.clientToday,
      nowIso.slice(0, 10),
    );
    var outcome = null;

    $app.runInTransaction(function (txApp) {
      // --- Événement + participant relus DANS la transaction ---
      var event;
      try {
        event = txApp.findRecordById("events", eventId);
      } catch (err) {
        throw new NotFoundError("Événement introuvable.");
      }

      var teamIds = event.get("teams") || [];
      var teamsMembers = [];
      for (var t = 0; t < teamIds.length; t++) {
        try {
          var team = txApp.findRecordById("teams", teamIds[t]);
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
        console.log(
          "Event loan reduce refused",
          "reason=not-a-participant",
          "userId=" + userId,
          "eventId=" + eventId,
          "loanId=" + loanId,
        );
        throw new ForbiddenError("Vous ne participez pas à cet événement.");
      }

      // --- Prêt frais + lien à l'événement ---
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

      // Toutes les lignes de l'événement, paginées par batches : au-delà
      // d'une page, une lecture tronquée écrirait une projection partielle.
      var rowInputs = reduce.collectPaged(function (offset, limit) {
        var page = txApp.findRecordsByFilter(
          "event_materiel",
          "eventId = {:eventId}",
          "",
          limit,
          offset,
          { eventId: eventId },
        );
        var inputs = [];
        for (var r = 0; r < page.length; r++) {
          inputs.push({
            id: page[r].id,
            loanId: page[r].getString("loanId"),
            groupId: page[r].getString("groupId"),
            sourceMaterielId: page[r].getString("sourceMaterielId"),
            quantity: page[r].getInt("quantity"),
          });
        }
        return inputs;
      }, reduce.PAGE_SIZE);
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
      // Action serveur interne explicite : `event_reduced` ne se pose que
      // par ce chemin (le hook de traçabilité dérive `accepted`/`amended`
      // depuis la transition et ignore toute action soumise par un client).
      var merged = trace.mergeModifications(
        jsonField.readJsonArrayField(freshLoan, "modifications"),
        storedEntries.concat([candidate]),
        actor,
        nowIso,
        "event_reduced",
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
