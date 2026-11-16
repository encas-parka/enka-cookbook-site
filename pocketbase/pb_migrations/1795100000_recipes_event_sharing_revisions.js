/// <reference path="../pb_data/types.d.ts" />

// Droits d'écriture des recettes par events liés — couche de données.
//
// 1. `recipes.eventIds` : relation multi vers `events`, non requise, sans
//    cascade — la liste de partage vivante. Une règle API la traverse, donc
//    relation et pas référence faible (ADR 0010). Non requise : la
//    suppression d'un event nettoie le champ (mono → nullify, multi →
//    retrait d'id, mesuré 16-11), l'accès meurt sans dangling.
//    Sans backfill : l'origine est inconnue pour l'existant, vide =
//    comportement actuel.
// 2. `recipes.forkReason` / `recipes.forkNote` : métadonnées de fork
//    (`corriger`|`adapter` + note libre), posées pour la lisibilité des
//    forks ; débloquent plus tard notification et classification.
// 3. `recipes.updateRule` : forme validée par sonde sur le binaire 0.41.1
//    (16-11). Deuxième clause :
//    l'auteur, un collaborateur `permissionWrite`, ou un participant d'un
//    event lié (`?~` = any sur traversée à racine multi ; `~` serait
//    match-all et exclurait les recettes partagées à plusieurs events).
//    Troisième clause : les non-auteurs ne peuvent toucher ni `createdBy`,
//    ni la liste de partage, ni `eventIds` — les gardes `:changed`
//    acceptent l'envoi du record complet par le client (mesuré).
//    `permissionWrite` garde son `~` : champ direct du record, pas une
//    traversée imbriquée. `createRule`/`deleteRule` inchangés.
// 4. Fix latent dans la même migration : les règles `events` (list/view/
//    update) utilisant `teams.members ~` passent en `?~`. Racine multi =
//    match-all latente sur events multi-équipes (0 en base aujourd'hui,
//    mesuré 16-11) ; les champs directs (`guestUsers ~`) restent en `~`.
// 5. Collection `recipe_revisions` : une ligne par update de contenu, écrite
//    par hook requête (`recipe-revisions.pb.js`) avec l'identité de session.
//    Hors sync (pas de registre, pas de tombstone — ADR 0006), lecture à la
//    demande (précédent ADR 0013). `userId` non requis et `cascadeDelete:
//    false` : la suppression de compte nullifie l'attribution sans détruire
//    l'historique (ADR 0014 — `cascadeDelete: true` sur les relations users
//    est rejeté). `recipeId` requis et cascade : les révisions meurent avec
//    la recette (précédent `recipe_reviews.recipe`).
//
// Down : retrait de la collection et des champs, restauration des règles
// d'avant la migration.

migrate((app) => {
  const recipes = app.findCollectionByNameOrId("recipes");
  const events = app.findCollectionByNameOrId("events");
  const users = app.findCollectionByNameOrId("users");

  if (!recipes.fields.getByName("eventIds")) {
    recipes.fields.add(
      new RelationField({
        id: "relation1795100001",
        name: "eventIds",
        collectionId: events.id,
        cascadeDelete: false,
        required: false,
        minSelect: 0,
        maxSelect: 999,
        presentable: false,
        system: false,
        hidden: false,
      }),
    );
  }
  if (!recipes.fields.getByName("forkReason")) {
    recipes.fields.add(
      new SelectField({
        id: "select1795100002",
        name: "forkReason",
        values: ["corriger", "adapter"],
        maxSelect: 1,
        required: false,
        presentable: false,
        system: false,
        hidden: false,
      }),
    );
  }
  if (!recipes.fields.getByName("forkNote")) {
    recipes.fields.add(
      new TextField({
        id: "text1795100003",
        name: "forkNote",
        required: false,
        presentable: false,
        system: false,
        hidden: false,
        autogeneratePattern: "",
        min: 0,
        max: 0,
        pattern: "",
      }),
    );
  }

  recipes.updateRule =
    '@request.auth.id != "" && (@request.auth.id = createdBy || permissionWrite ~ @request.auth.id || eventIds.guestUsers ?~ @request.auth.id || eventIds.teams.members ?~ @request.auth.id) && (@request.auth.id = createdBy || (@request.body.createdBy:changed = false && @request.body.permissionWrite:changed = false && @request.body.eventIds:changed = false))';
  app.save(recipes);

  events.listRule =
    '@request.auth.id != "" && (teams.members ?~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)';
  events.viewRule = events.listRule;
  events.updateRule = events.listRule;
  app.save(events);

  const revisions = new Collection({
    name: "recipe_revisions",
    type: "base",
    listRule: '@request.auth.id != ""',
    viewRule: '@request.auth.id != ""',
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      {
        id: "relation1795100011",
        name: "recipeId",
        type: "relation",
        required: true,
        minSelect: 1,
        maxSelect: 1,
        collectionId: recipes.id,
        cascadeDelete: true,
        presentable: false,
        system: false,
        hidden: false,
      },
      {
        id: "relation1795100012",
        name: "userId",
        type: "relation",
        required: false,
        minSelect: 0,
        maxSelect: 1,
        collectionId: users.id,
        cascadeDelete: false,
        presentable: false,
        system: false,
        hidden: false,
      },
      {
        id: "json1795100013",
        name: "snapshot",
        type: "json",
        // Contenu seul d'une recette ; une recette riche reste très en
        // dessous. 2 Mo explicites : le défaut implicite de la json field
        // est 1 Mo, autant donner la marge dès la définition.
        maxSize: 2000000,
        required: true,
        presentable: false,
        system: false,
        hidden: false,
      },
      {
        id: "autodate1795100014",
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
        presentable: false,
        system: false,
        hidden: false,
      },
    ],
    indexes: [
      "CREATE INDEX idx_recipe_revisions_recipeId_created ON recipe_revisions (recipeId, created)",
    ],
  });
  app.save(revisions);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("recipe_revisions"));

  const events = app.findCollectionByNameOrId("events");
  events.listRule =
    '@request.auth.id != "" && (teams.members ~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)';
  events.viewRule = events.listRule;
  events.updateRule = events.listRule;
  app.save(events);

  const recipes = app.findCollectionByNameOrId("recipes");
  recipes.fields.removeByName("eventIds");
  recipes.fields.removeByName("forkReason");
  recipes.fields.removeByName("forkNote");
  recipes.updateRule =
    '@request.auth.id != "" && (@request.auth.id = createdBy || permissionWrite ~ @request.auth.id)';
  app.save(recipes);
});
