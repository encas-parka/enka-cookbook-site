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
 * phase éditable minimale sur le jour résolu, retry d'unicité d'entryId),
 * prédicat participant P1 dans `lib/event-participant.js` (source unique
 * serveur, faits `events.teams` → `teams.members`), plan de projection dans
 * `lib/event-materiel-projection.js` (mode `reduce`, sémantique header D5).
 * Le chargement des lignes se fait par le handler via `findAllRecords`
 * filtré eventId. Tout — résolution événement/participant, relecture du
 * prêt, écritures — dans UNE transaction (`runInTransaction`) : items mis à
 * jour (retirés à 0, **statut inchangé même si la liste est vidée** — prêt
 * vidé conservé et modifiable), entrée `modifications` `event_reduced`
 * appendée via la fusion du hook de traçabilité (acteur reconstruit depuis
 * la session ; seul ce chemin interne pose `event_reduced`), projection
 * appliquée par le planificateur (`creates`/`updates`/`deleteIds`). Un
 * rejeu du même payload est un no-op accepté : aucune écriture, aucune
 * entrée en double.
 *
 * Le save interne ne déclenche pas le hook de requête de traçabilité
 * (`materiel-loan-trace.pb.js` est en `onRecordUpdateRequest`) ; même s'il
 * le déclenchait, sa fusion par entryId dédoublonnerait l'entrée et
 * forcerait le même acteur de session.
 *
 * Natif JSVM (0.41.1) : relations multi lues par `record.getStringSlice()`
 * (`teams`, `members`, `guestUsers`), hasard d'entryId par
 * `$security.pseudorandomStringWithAlphabet` injecté dans la lib (retry
 * pur sur collision avec le journal stocké), payload borné par le
 * middleware `$apis.bodyLimit` (32 Ko). Les aides sont chargées DANS le
 * handler (sérialisation/rejeu isolé) ; contraintes réelles : CommonJS,
 * `require` dans le handler, pas d'handler async, pas d'état mutable
 * partagé (voir docs/pocketbase_collections.md). Style `var`/function
 * conservé par cohérence locale.
 */

// Payload réel : ids + items `{materielId, quantity}` (quelques dizaines
// d'octets par item ; un prêt en compte au plus quelques centaines).
// 32 Ko ≈ 500 items — large pour le geste, minuscule face à la limite
// globale (~32 Mo) : au-delà, rejet natif 413 avant le handler.
routerAdd(
  "POST",
  "/api/enka/event-loan-reduce",
  function (e) {
    var reduce = require(__hooks + "/lib/event-loan-reduce.js");
    var trace = require(__hooks + "/lib/materiel-loan-trace.js");
    var jsonField = require(__hooks + "/lib/json-field.js");
    var participantLib = require(__hooks + "/lib/event-participant.js");
    var projection = require(__hooks + "/lib/event-materiel-projection.js");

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

      var teamIds = event.getStringSlice("teams") || [];
      var teamsMembers = [];
      for (var t = 0; t < teamIds.length; t++) {
        try {
          var team = txApp.findRecordById("teams", teamIds[t]);
          var teamMembers = team.getStringSlice("members") || [];
          for (var tm = 0; tm < teamMembers.length; tm++) {
            teamsMembers.push(teamMembers[tm]);
          }
        } catch (err) {
          // Équipe liée absente : ignorée, le participant peut venir d'ailleurs.
        }
      }

      var isParticipant = participantLib.isEventParticipant(
        {
          createdBy: event.getString("createdBy"),
          guestUsers: event.getStringSlice("guestUsers") || [],
          teamsMembers: teamsMembers,
        },
        userId,
      );
      if (!isParticipant) {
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

      // Toutes les lignes de l'événement via l'API native findAllRecords
      // filtrée par eventId — compromis assumé : lignes en mémoire,
      // échelle réaliste du domaine (besoins d'un événement) très en
      // dessous de tout volume problématique. Plus de pagination manuelle
      // par offset sur ce chemin (helper de collecte supprimé).
      var eventRows = txApp.findAllRecords(
        "event_materiel",
        $dbx.hashExp({ eventId: eventId }),
      );
      var rowInputs = [];
      for (var r = 0; r < eventRows.length; r++) {
        rowInputs.push({
          id: eventRows[r].id,
          eventId: eventRows[r].getString("eventId"),
          name: eventRows[r].getString("name"),
          quantity: eventRows[r].getFloat("quantity"),
          status: eventRows[r].getString("status"),
          groupId: eventRows[r].getString("groupId"),
          loanId: eventRows[r].getString("loanId"),
          sourceMaterielId: eventRows[r].getString("sourceMaterielId"),
        });
      }
      var plan = projection.planProjection({
        mode: "reduce",
        loan: {
          id: loanId,
          status: freshLoan.getString("status") || "",
          eventId: eventId,
          eventName: freshLoan.getString("eventName") || "",
          ownerName: freshLoan.getString("ownerName") || "",
          responsibleName: freshLoan.getString("responsibleName") || "",
        },
        targets: validation.targets,
        rows: rowInputs,
      });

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
      // Hasard natif `$security` injecté dans la lib : elle régénère en
      // cas de collision avec un entryId déjà stocké (retry pur).
      var entryId = reduce.generateEntryId(function () {
        return $security.pseudorandomStringWithAlphabet(
          reduce.ENTRY_ID_LENGTH,
          reduce.ENTRY_ID_ALPHABET,
        );
      }, knownIds);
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

      var collection = txApp.findCollectionByNameOrId("event_materiel");
      var u;
      var rowRecord;
      var key;
      for (u = 0; u < plan.creates.length; u++) {
        var create = plan.creates[u];
        rowRecord = new Record(collection);
        for (key in create) {
          var value = create[key];
          if (value === null || value === undefined) continue;
          rowRecord.set(key, value);
        }
        txApp.save(rowRecord);
      }
      for (u = 0; u < plan.updates.length; u++) {
        rowRecord = txApp.findRecordById("event_materiel", plan.updates[u].id);
        for (key in plan.updates[u].fields) {
          rowRecord.set(key, plan.updates[u].fields[key]);
        }
        txApp.save(rowRecord);
      }
      for (u = 0; u < plan.deleteIds.length; u++) {
        rowRecord = txApp.findRecordById("event_materiel", plan.deleteIds[u]);
        txApp.delete(rowRecord);
      }

      outcome = { items: newItems };
    });

    return e.json(200, { ok: true, loanId: loanId, items: outcome.items });
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
