/// <reference path="../pb_data/types.d.ts" />

// Collection tombstone `deletions` (ticket 11, ADR 0006, spec §8.1).
// Post-commit tombstones : chaque delete insère une ligne ici ; le canal
// client `deletions` purge la ligne cible localement. La logique de grant
// vit dans LA règle API (pôle déclaratif, ADR 0006), pas en JS dupliqué par
// hook. Idempotent : la collection est créée une fois, les relances ne
// l'écrasent pas.
// Voir docs/adr/0006-delete-semantics-tombstones.md.

migrate((app) => {
  // Idempotent : une relance ne recrée pas la collection (le nom est unique).
  try {
    app.findCollectionByNameOrId("deletions");
    return;
  } catch (_) {
    // absente — on la crée ci-dessous
  }

  const users = app.findCollectionByNameOrId("users");
  const teams = app.findCollectionByNameOrId("teams");
  const events = app.findCollectionByNameOrId("events");

  const grantRule =
    '@request.auth.id != "" && (users ~ @request.auth.id || (event != "" && (event.teams.members ~ @request.auth.id || event.guestUsers ~ @request.auth.id || event.createdBy = @request.auth.id)) || teams.members ~ @request.auth.id || publicData = true)';

  const collection = new Collection({
    name: "deletions",
    type: "base",
    listRule: grantRule,
    viewRule: grantRule,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      {
        name: "targetCollection",
        type: "text",
        required: true,
      },
      {
        name: "targetId",
        type: "text",
        required: true,
      },
      {
        name: "users",
        type: "relation",
        collectionId: users.id,
        maxSelect: 999,
        cascadeDelete: false,
      },
      {
        name: "teams",
        type: "relation",
        collectionId: teams.id,
        maxSelect: 999,
        cascadeDelete: false,
      },
      {
        name: "event",
        type: "relation",
        collectionId: events.id,
        maxSelect: 1,
        cascadeDelete: false,
      },
      {
        name: "publicData",
        type: "bool",
      },
      {
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE INDEX idx_deletions_target ON deletions (targetCollection, targetId)",
      "CREATE INDEX idx_deletions_created ON deletions (created)",
    ],
  });

  app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("deletions");
  app.delete(collection);
});
