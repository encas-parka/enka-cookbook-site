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
 *   - le journal final est le tableau STOCKÉ (relu frais sous `e.app` avant
 *     le save) plus les seules entrées nouvelles présentées, reconstruites :
 *     `actorId`/`actorName` depuis la session (`e.auth` : nom du compte,
 *     jamais l'email stocké), `at` = maintenant serveur. Suppression,
 *     réordonnancement ou réécriture d'entrées existantes sont ignorés par
 *     la fusion — aucune attribution fabriquée ne passe ;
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
 * ES5 (var, pas d'arrow) : contrainte JSVM.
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

  // Record stocké frais : relu sous l'app transactionnelle de la requête,
  // avant le save — jamais `record.original()` seul, qui ne voit pas un
  // éventuel update concurrent déjà committé dans le même lot.
  var stored = null;
  try {
    stored = e.app.findRecordById("materiel_loan", record.id);
  } catch (err) {
    stored = null;
  }
  if (!stored) {
    e.next();
    return;
  }

  var nowIso = new Date().toISOString();
  var actor = {
    id: e.auth.id,
    // Nom du compte uniquement : jamais d'email stocké dans la trace.
    name: e.auth.getString("name") || "",
  };

  var merged = trace.mergeModifications(
    jsonField.readJsonArrayField(stored, "modifications"),
    jsonField.readJsonArrayField(record, "modifications"),
    actor,
    nowIso,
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
}, "materiel_loan");
