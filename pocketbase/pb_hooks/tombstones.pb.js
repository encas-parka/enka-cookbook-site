/// <reference path="../pb_data/types.d.ts" />

/**
 * Tombstones `deletions` — hooks `onRecordAfterDeleteSuccess` (ADR 0006).
 *
 * PocketBase n'a aucun tracking natif des deletes : un hard delete pendant une
 * coupure SSE laisse des lignes fantômes locales. Chaque collection syncée
 * inscrit donc une tombstone post-commit dans `deletions` ; le canal client
 * purifie la table locale correspondante. La logique de grant reste dans LA
 * règle API de la collection — les hooks ne font que figer les transporteurs.
 *
 * PIÈGE MESURÉ : en `onRecordAfterDeleteSuccess`, les relations vers le record
 * supprimé sont déjà nullifiées (filtre par id introuvable). Les transporteurs
 * se lisent donc sur `e.record` en mémoire (valeurs figées au delete).
 *
 * CHARGEMENT : chaque handler (et le cron) charge le helper par
 * `require(__hooks + "/lib/tombstones.js")`. Les handlers JSVM sont sérialisés
 * puis rejoués isolément : une fonction déclarée au top-level de ce fichier y
 * est indéfinie (piège mesuré : `ReferenceError: createTombstone is not
 * defined`, DELETE en 400). Le module chargé reste sans état mutable — le
 * registre CommonJS est partagé entre les runtimes.
 *
 * Fail-open : l'échec d'une tombstone ne doit pas annuler un delete déjà
 * commité (contrairement aux cascades existantes qui sont fail-closed) — le
 * filet `reconcile()` côté client couvre les tombstones manquantes.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

// --- events : users + teams (le record racine disparaît, `event` reste vide) ---
onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  var event = e.record;
  var users = [];
  var createdBy = event.getString("createdBy");
  if (createdBy) users.push(createdBy);
  var guestUsers = event.getStringSlice("guestUsers");
  if (Array.isArray(guestUsers)) {
    for (var i = 0; i < guestUsers.length; i++) users.push(guestUsers[i]);
  }
  var teams = event.getStringSlice("teams");
  var teamsArray = Array.isArray(teams) ? teams : [];
  tombstones.createTombstone("events", event.id, {
    users: users,
    teams: teamsArray,
  });
  e.next();
}, "events");

// --- products / purchases / event_materiel / event_todos : event ---
onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  tombstones.createTombstone("products", e.record.id, {
    event: e.record.getString("eventId"),
  });
  e.next();
}, "products");

onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  tombstones.createTombstone("purchases", e.record.id, {
    event: e.record.getString("eventId"),
  });
  e.next();
}, "purchases");

onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  tombstones.createTombstone("event_materiel", e.record.id, {
    event: e.record.getString("eventId"),
  });
  e.next();
}, "event_materiel");

onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  tombstones.createTombstone("event_todos", e.record.id, {
    event: e.record.getString("eventId"),
  });
  e.next();
}, "event_todos");

// --- teamdocs : teams et/ou event ---
onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  var teamId = e.record.getString("teamId");
  tombstones.createTombstone("teamdocs", e.record.id, {
    teams: teamId ? [teamId] : [],
    event: e.record.getString("eventId"),
  });
  e.next();
}, "teamdocs");

// --- materiel : users et/ou teams (ownerUser / teamId) ---
onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  var ownerUser = e.record.getString("ownerUser");
  var teamId = e.record.getString("teamId");
  tombstones.createTombstone("materiel", e.record.id, {
    users: ownerUser ? [ownerUser] : [],
    teams: teamId ? [teamId] : [],
  });
  e.next();
}, "materiel");

// --- materiel_loan : users et/ou teams (borrowerUser / ownerId), PAS event ---
onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  var borrowerUser = e.record.getString("borrowerUser");
  var ownerId = e.record.getString("ownerId");
  tombstones.createTombstone("materiel_loan", e.record.id, {
    users: borrowerUser ? [borrowerUser] : [],
    teams: ownerId ? [ownerId] : [],
  });
  e.next();
}, "materiel_loan");

// --- share_links : users (auteur-only) ---
onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  var createdBy = e.record.getString("createdBy");
  tombstones.createTombstone("share_links", e.record.id, {
    users: createdBy ? [createdBy] : [],
  });
  e.next();
}, "share_links");

// --- recipes / ingredients / categories : publicData ---
onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  tombstones.createTombstone("recipes", e.record.id, { publicData: true });
  e.next();
}, "recipes");

onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  tombstones.createTombstone("ingredients", e.record.id, { publicData: true });
  e.next();
}, "ingredients");

onRecordAfterDeleteSuccess(function (e) {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  tombstones.createTombstone("categories", e.record.id, { publicData: true });
  e.next();
}, "categories");

// --- Purge 90 jours (aligné epochFilter) ---
cronAdd("purge_deletions", "0 3 * * *", function () {
  var tombstones = require(__hooks + "/lib/tombstones.js");
  var cutoff = new Date(Date.now() - tombstones.DELETIONS_TTL_MS).toISOString();
  var total = 0;
  for (;;) {
    var records = $app.findRecordsByFilter(
      "deletions",
      "created < {:cutoff}",
      "",
      tombstones.DELETIONS_PURGE_BATCH,
      0,
      { cutoff: cutoff },
    );
    for (var i = 0; i < records.length; i++) {
      $app.delete(records[i]);
      total++;
    }
    if (records.length < tombstones.DELETIONS_PURGE_BATCH) break;
  }
  if (total > 0) {
    $app
      .logger()
      .info("Purged deletions older than 90 days", "count", String(total));
  }
});
