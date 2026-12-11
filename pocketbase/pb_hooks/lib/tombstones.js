/**
 * Tombstones `deletions` — helper partagé des hooks de suppression.
 *
 * Chargé par `require(__hooks + "/lib/tombstones.js")` DANS chaque handler :
 * les handlers JSVM sont sérialisés puis rejoués isolément, une fonction
 * déclarée au top-level d'un fichier de hooks y est indéfinie.
 *
 * Sans état mutable : le registre CommonJS est partagé entre les runtimes.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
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

// CommonJS export
module.exports = {
  DELETIONS_TTL_MS: DELETIONS_TTL_MS,
  DELETIONS_PURGE_BATCH: DELETIONS_PURGE_BATCH,
  createTombstone: createTombstone,
};
