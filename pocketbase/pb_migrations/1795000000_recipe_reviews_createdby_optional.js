/// <reference path="../pb_data/types.d.ts" />

// `recipe_reviews.createdBy` devient optionnel : l'avis survit à la suppression
// de son auteur (suppression de compte, ADR 0014). PocketBase nullifie la
// relation mono au delete du compte (`createdBy` passe à '') et bumpe `updated`
// au passage (mesuré sur PB 0.41.1, cf. ADR 0014) : la ligne repart par
// delta-sync sans qu'aucun hook d'avis ne tourne. `authorName` reste le
// snapshot d'affichage.
//
// La règle `create` exige déjà `@request.body.createdBy = @request.auth.id` :
// l'optionalité n'ouvre aucun chemin de création sans auteur, elle autorise
// seulement l'anonymisation par le nettoyage implicite de PocketBase (et par
// l'Admin UI, cf. `reviews.pb.js`).
//
// L'index unique `(recipe, createdBy)` devient partiel (`createdBy != ''`) :
// sans cela, l'anonymisation d'un deuxième avis sur la même recette violerait
// l'unicité (deux lignes `createdBy = ''` pour la même recette) et ferait
// échouer la suppression du compte. L'invariant « un avis par (recette,
// compte) » est conservé pour les avis rattachés.
//
// Down : `required: true` + index plein — échoue si des avis anonymes existent
// (assumé : l'anonymisation est irréversible côté schéma).

const CREATED_BY_INDEX = "idx_recipe_reviews_recipe_createdBy";

function replaceCreatedByIndex(collection, sql) {
  const indexes = collection.indexes || [];
  const kept = [];
  for (let i = 0; i < indexes.length; i++) {
    if (indexes[i].indexOf(CREATED_BY_INDEX) !== -1) continue;
    kept.push(indexes[i]);
  }
  kept.push(sql);
  collection.indexes = kept;
}

function setCreatedByField(collection, required) {
  collection.fields.addAt(
    1,
    new RelationField({
      cascadeDelete: false,
      collectionId: "_pb_users_auth_",
      help: "",
      hidden: false,
      id: "relation7301452802",
      maxSelect: 1,
      minSelect: required ? 1 : 0,
      name: "createdBy",
      presentable: false,
      required: required,
      system: false,
      type: "relation",
    }),
  );
}

migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId("recipe_reviews");
    setCreatedByField(collection, false);
    replaceCreatedByIndex(
      collection,
      "CREATE UNIQUE INDEX `idx_recipe_reviews_recipe_createdBy` ON `recipe_reviews` (`recipe`, `createdBy`) WHERE `createdBy` != ''",
    );
    return app.save(collection);
  },
  (app) => {
    const collection = app.findCollectionByNameOrId("recipe_reviews");
    setCreatedByField(collection, true);
    replaceCreatedByIndex(
      collection,
      "CREATE UNIQUE INDEX `idx_recipe_reviews_recipe_createdBy` ON `recipe_reviews` (`recipe`, `createdBy`)",
    );
    return app.save(collection);
  },
);
