/// <reference path="../pb_data/types.d.ts" />

/**
 * Tombstones `deletions` — hooks `onRecordAfterDeleteSuccess` (ADR 0006,
 * spec §8.1, ticket 11).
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
 * Fail-open : l'échec d'une tombstone ne doit pas annuler un delete déjà
 * commité (contrairement aux cascades existantes qui sont fail-closed) — le
 * filet `reconcile()` côté client couvre les tombstones manquantes.
 *
 * ES5 (var, pas d'arrow) : contrainte JSVM.
 */

// Horizon de purge aligné sur EVENTS_EPOCH_FLOOR_DAYS côté app (constante
// locale au serveur, pas d'import croisé).
var DELETIONS_TTL_MS = 90 * 24 * 60 * 60 * 1000;
var DELETIONS_PURGE_BATCH = 500;

/**
 * Inscrit une tombstone dans `deletions`. Le grant réel vit dans la règle API
 * de la collection : on ne transmet que les transporteurs figés au delete.
 *
 * @param {string} targetCollection collection d'origine du delete
 * @param {string} targetId id du record supprimé
 * @param {object} grants { users: string[], teams: string[], event: string, publicData: bool }
 */
function createTombstone(targetCollection, targetId, grants) {
  var collection = $app.findCollectionByNameOrId("deletions");
  var users = grants.users || [];
  var teams = grants.teams || [];
  var eventId = grants.event || "";
  var publicData = grants.publicData === true;

  var record = new Record(collection, {
    targetCollection: targetCollection,
    targetId: targetId,
    users: users,
    teams: teams,
    publicData: publicData,
  });
  if (eventId) {
    record.set("event", eventId);
  }

  try {
    $app.save(record);
    $app
      .logger()
      .info(
        "Tombstone created",
        "collection",
        targetCollection,
        "targetId",
        targetId,
        "users",
        String(users.length),
        "teams",
        String(teams.length),
        "event",
        eventId,
        "publicData",
        String(publicData),
      );
    return;
  } catch (err) {
    // Le plus probable : la relation `event` pointe vers un record déjà
    // supprimé (cascade) — PocketBase rejette la validation de relation. Si
    // la tombstone porte un grant direct (users/teams), on la réessaie sans
    // `event` pour rester visible ; sinon on laisse le filet couvrir.
    if (eventId && (users.length > 0 || teams.length > 0)) {
      var retry = new Record(collection, {
        targetCollection: targetCollection,
        targetId: targetId,
        users: users,
        teams: teams,
        publicData: publicData,
      });
      try {
        $app.save(retry);
        $app
          .logger()
          .info(
            "Tombstone created without dangling event",
            "collection",
            targetCollection,
            "targetId",
            targetId,
          );
        return;
      } catch (retryErr) {
        $app
          .logger()
          .error(
            "Tombstone retry failed",
            "collection",
            targetCollection,
            "targetId",
            targetId,
            "error",
            String(retryErr),
          );
        return;
      }
    }
    $app
      .logger()
      .error(
        "Tombstone creation failed",
        "collection",
        targetCollection,
        "targetId",
        targetId,
        "error",
        String(err),
      );
  }
}

// --- events : users + teams (le record racine disparaît, `event` reste vide) ---
onRecordAfterDeleteSuccess(function (e) {
  var event = e.record;
  var users = [];
  var createdBy = event.getString("createdBy");
  if (createdBy) users.push(createdBy);
  var guestUsers = event.get("guestUsers");
  if (Array.isArray(guestUsers)) {
    for (var i = 0; i < guestUsers.length; i++) users.push(guestUsers[i]);
  }
  var teams = event.get("teams");
  var teamsArray = Array.isArray(teams) ? teams : [];
  createTombstone("events", event.id, { users: users, teams: teamsArray });
}, "events");

// --- products / purchases / event_materiel / event_todos : event ---
onRecordAfterDeleteSuccess(function (e) {
  createTombstone("products", e.record.id, {
    event: e.record.getString("eventId"),
  });
}, "products");

onRecordAfterDeleteSuccess(function (e) {
  createTombstone("purchases", e.record.id, {
    event: e.record.getString("eventId"),
  });
}, "purchases");

onRecordAfterDeleteSuccess(function (e) {
  createTombstone("event_materiel", e.record.id, {
    event: e.record.getString("eventId"),
  });
}, "event_materiel");

onRecordAfterDeleteSuccess(function (e) {
  createTombstone("event_todos", e.record.id, {
    event: e.record.getString("eventId"),
  });
}, "event_todos");

// --- teamdocs : teams et/ou event ---
onRecordAfterDeleteSuccess(function (e) {
  var teamId = e.record.getString("teamId");
  createTombstone("teamdocs", e.record.id, {
    teams: teamId ? [teamId] : [],
    event: e.record.getString("eventId"),
  });
}, "teamdocs");

// --- materiel : users et/ou teams (ownerUser / teamId) ---
onRecordAfterDeleteSuccess(function (e) {
  var ownerUser = e.record.getString("ownerUser");
  var teamId = e.record.getString("teamId");
  createTombstone("materiel", e.record.id, {
    users: ownerUser ? [ownerUser] : [],
    teams: teamId ? [teamId] : [],
  });
}, "materiel");

// --- materiel_loan : users et/ou teams (borrowerUser / ownerId), PAS event ---
onRecordAfterDeleteSuccess(function (e) {
  var borrowerUser = e.record.getString("borrowerUser");
  var ownerId = e.record.getString("ownerId");
  createTombstone("materiel_loan", e.record.id, {
    users: borrowerUser ? [borrowerUser] : [],
    teams: ownerId ? [ownerId] : [],
  });
}, "materiel_loan");

// --- share_links : users (auteur-only) ---
onRecordAfterDeleteSuccess(function (e) {
  var createdBy = e.record.getString("createdBy");
  createTombstone("share_links", e.record.id, {
    users: createdBy ? [createdBy] : [],
  });
}, "share_links");

// --- recipes / ingredients / categories : publicData ---
onRecordAfterDeleteSuccess(function (e) {
  createTombstone("recipes", e.record.id, { publicData: true });
}, "recipes");

onRecordAfterDeleteSuccess(function (e) {
  createTombstone("ingredients", e.record.id, { publicData: true });
}, "ingredients");

onRecordAfterDeleteSuccess(function (e) {
  createTombstone("categories", e.record.id, { publicData: true });
}, "categories");

// --- Purge 90 jours (aligné epochFilter) ---
cronAdd("purge_deletions", "0 3 * * *", function () {
  var cutoff = new Date(Date.now() - DELETIONS_TTL_MS).toISOString();
  var total = 0;
  for (;;) {
    var records = $app.findRecordsByFilter(
      "deletions",
      "created < {:cutoff}",
      "",
      DELETIONS_PURGE_BATCH,
      0,
      { cutoff: cutoff },
    );
    for (var i = 0; i < records.length; i++) {
      $app.delete(records[i]);
      total++;
    }
    if (records.length < DELETIONS_PURGE_BATCH) break;
  }
  if (total > 0) {
    $app
      .logger()
      .info("Purged deletions older than 90 days", "count", String(total));
  }
});
