/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : traçabilité des acteurs sur les updates de `materiel_loan`
 * (`modifications` append-only + tampon de clôture `completedAt`/
 * `completedById`/`completedByName`). Patron : `reviews.pb.js` (hook de
 * requête, forçages avant `e.next()`) et le module pur
 * `lib/materiel-loan-trace.js` (chargé DANS le handler : les handlers JSVM
 * sont sérialisés puis rejoués isolément).
 *
 * Garanties, quel que soit le client :
 *   - lecture-fusion-écriture ATOMIQUES : le corps du hook tourne dans la
 *     transaction du framework (`e.app.runInTransaction`, app
 *     transactionnelle assignée à `e.app` avant la relecture du stocké,
 *     `e.next()` dedans) — deux PATCH concurrents ne peuvent plus lire le
 *     même journal et s'écraser mutuellement ;
 *   - le journal final est le tableau STOCKÉ (relu frais dans la
 *     transaction) plus AU PLUS UNE entrée nouvelle présentée, reconstruite :
 *     `actorId`/`actorName` depuis la session (`e.auth` : nom du compte,
 *     jamais l'email stocké), `at` = maintenant serveur, `action` DÉRIVÉE
 *     de la transition stocké → soumis hors `modifications` (seul le
 *     passage à `accepted` vaut `accepted`, tout autre changement métier
 *     vaut `amended`, aucun changement → aucune entrée, même soumise).
 *     L'`entryId` de la première entrée nouvelle valide est conservé
 *     (clé d'idempotence du rejeu). Suppression, réordonnancement ou
 *     réécriture d'entrées existantes sont ignorés par la fusion — aucune
 *     attribution fabriquée ne passe ;
 *   - transition vers un statut terminal (`completed`/`canceled`/`refused`,
 *     plus les terminaux historiques `returned`/`archived` qu'aucun écrivain
 *     actuel ne pose) depuis un non-terminal : le tampon est posé par le
 *     serveur et écrase toute valeur client. Déjà clos : le tampon stocké
 *     est réarmé tel quel (un prêt historique sans tampon le reste —
 *     abstention, jamais déduit). Réouverture (sortie de terminal) ou prêt
 *     ouvert : tampon effacé, aucun reste périmé ;
 *   - les anciens clients sont inchangés : un champ `modifications` absent ou
 *     `null` vaut `[]` côté soumis, la fusion réarme le stocké.
 *
 * Superuser (Admin UI, imports) : pas de forçage — l'auth hors collection
 * `users` ne peut pas porter la relation `completedById` et la maintenance
 * n'est pas de la trace applicative (même choix que `recipe-revisions.pb.js`).
 * Sans auth de collection `users` : passage tel quel plutôt qu'un acteur
 * invalide imposé. Le client pose ses propres valeurs dans le payload pour
 * le miroir optimiste ; le serveur les écrase toujours ici.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

onRecordUpdateRequest(function (e) {
  var trace = require(__hooks + "/lib/materiel-loan-trace.js");
  var jsonField = require(__hooks + "/lib/json-field.js");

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

  var record = e.record;

  var nowIso = new Date().toISOString();
  var actor = {
    id: e.auth.id,
    // Nom du compte uniquement : jamais d'email stocké dans la trace.
    name: e.auth.getString("name") || "",
  };

  // Snapshot métier d'un record pour la dérivation d'action : `getString`
  // partout, `materiels` déjà parsé (lib/json-field) — `modifications`
  // n'en fait pas partie, par construction.
  var snapshotLoan = function (loanRecord) {
    var snapshot = {};
    var fields = trace.BUSINESS_FIELDS;
    for (var f = 0; f < fields.length; f++) {
      var field = fields[f];
      snapshot[field] =
        field === "materiels"
          ? jsonField.readJsonArrayField(loanRecord, field)
          : loanRecord.getString(field);
    }
    return snapshot;
  };

  // Lecture-fusion-écriture atomiques : le stocké est relu APRÈS
  // l'ouverture de la transaction et `e.next()` (le save) reste dedans —
  // un PATCH concurrent attend le commit avant de relire le journal, plus
  // aucune entrée perdue par écrasement. Jamais `record.original()` seul,
  // qui ne voit pas un éventuel update concurrent déjà committé.
  e.app.runInTransaction(function (txApp) {
    e.app = txApp;

    var stored = null;
    try {
      stored = txApp.findRecordById("materiel_loan", record.id);
    } catch (err) {
      stored = null;
    }
    if (!stored) {
      e.next();
      return;
    }

    var derivedAction = trace.deriveModificationAction(
      snapshotLoan(stored),
      snapshotLoan(record),
    );
    var merged = trace.mergeModifications(
      jsonField.readJsonArrayField(stored, "modifications"),
      jsonField.readJsonArrayField(record, "modifications"),
      actor,
      nowIso,
      derivedAction,
    );
    record.set("modifications", JSON.stringify(merged));

    var decision = trace.decideLoanClosure({
      storedStatus: stored.getString("status"),
      requestedStatus: record.getString("status"),
    });
    if (decision === "stamp") {
      record.set("completedAt", nowIso);
      record.set("completedById", actor.id);
      record.set("completedByName", actor.name);
    } else if (decision === "keep") {
      record.set("completedAt", stored.getString("completedAt"));
      record.set("completedById", stored.getString("completedById"));
      record.set("completedByName", stored.getString("completedByName"));
    } else {
      record.set("completedAt", "");
      record.set("completedById", "");
      record.set("completedByName", "");
    }

    e.next();
  });
}, "materiel_loan");
