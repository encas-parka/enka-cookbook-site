/// <reference path="../pb_data/types.d.ts" />

// Favoris des recettes — marqueur personnel porté par le record `users`.
//
// Relation multi vers `recipes`, non requise, SANS cascade : `cascadeDelete:
// true` détruirait le compte à la suppression d'une recette (mécanique
// inverse de `recipe_reviews.recipe`, 1794600000 — précédent `teams.owners`,
// 1793930000). La suppression d'une recette retire son id de la liste
// (nettoyage implicite PB des relations multi, docs/pocketbase-flux-metier.md
// § Relations vs références faibles). Aucune règle API à changer : `updateRule = id = @request.auth.id`
// autorise déjà l'auto-écriture. Aucun hook ni tombstone (hors db-sync).
//
// Down : retrait du champ.

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    const recipes = app.findCollectionByNameOrId("recipes");

    if (!users.fields.getByName("favorites")) {
      users.fields.add(
        new RelationField({
          id: "relation1795200001",
          name: "favorites",
          collectionId: recipes.id,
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
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("favorites");
    app.save(users);
  },
);
