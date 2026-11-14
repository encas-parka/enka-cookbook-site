/// <reference path="../pb_data/types.d.ts" />

// Avis et notes sur les recettes — couche de données.
//
// `recipe_reviews` porte un avis unique par (recette, utilisateur) : note
// entière 0–5 (0 = pas de note) et commentaire texte brut. `authorName` est un
// snapshot posé côté serveur pour rester lisible sans exposer le compte.
// `comment.max` est posé explicitement : `max: 0` appliquerait la limite par
// défaut de 5000.
//
// `recipe_stats` est une projection séparée (somme et compteurs) pour ne jamais
// réécrire `recipes.updated` — le tri « dernières recettes » en dépend. La ligne
// est conservée à zéro quand le dernier avis disparaît, et supprimée par
// cascade avec la recette.
//
// Lecture conditionnée par le statut de brouillon de la recette ; les avis
// restent modifiables par leur auteur, supprimables par l'auteur ou par le
// créateur de la recette. `recipe_stats` n'accepte aucune écriture cliente :
// les hooks serveur la composent.
//
// Down : retrait des champs de préférence puis des collections.

migrate((app) => {
  const recipes = app.findCollectionByNameOrId("recipes");
  const users = app.findCollectionByNameOrId("users");

  const reviews = new Collection({
    name: "recipe_reviews",
    type: "base",
    listRule: '@request.auth.id != "" || recipe.draft != true',
    viewRule: '@request.auth.id != "" || recipe.draft != true',
    createRule:
      '@request.auth.id != "" && @request.body.createdBy = @request.auth.id && (@request.body.rating > 0 || @request.body.comment != "")',
    updateRule: '@request.auth.id != "" && createdBy = @request.auth.id',
    deleteRule:
      '@request.auth.id != "" && (createdBy = @request.auth.id || recipe.createdBy = @request.auth.id)',
    fields: [
      {
        id: "relation7301452801",
        name: "recipe",
        type: "relation",
        required: true,
        collectionId: recipes.id,
        maxSelect: 1,
        minSelect: 1,
        cascadeDelete: true,
      },
      {
        id: "relation7301452802",
        name: "createdBy",
        type: "relation",
        required: true,
        collectionId: users.id,
        maxSelect: 1,
        minSelect: 1,
        cascadeDelete: false,
      },
      {
        id: "text7301452803",
        name: "authorName",
        type: "text",
        max: 255,
      },
      {
        id: "number7301452804",
        name: "rating",
        type: "number",
        min: 0,
        max: 5,
        onlyInt: true,
      },
      {
        id: "text7301452805",
        name: "comment",
        type: "text",
        max: 2000,
      },
      {
        id: "autodate7301452806",
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        id: "autodate7301452807",
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_recipe_reviews_recipe_createdBy ON recipe_reviews (recipe, createdBy)",
      "CREATE INDEX idx_recipe_reviews_recipe_created ON recipe_reviews (recipe, created)",
      "CREATE INDEX idx_recipe_reviews_created ON recipe_reviews (created)",
    ],
  });
  app.save(reviews);

  const stats = new Collection({
    name: "recipe_stats",
    type: "base",
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      {
        id: "relation7301452811",
        name: "recipe",
        type: "relation",
        required: true,
        collectionId: recipes.id,
        maxSelect: 1,
        minSelect: 1,
        cascadeDelete: true,
      },
      {
        id: "number7301452812",
        name: "ratingSum",
        type: "number",
        min: 0,
        onlyInt: true,
      },
      {
        id: "number7301452813",
        name: "ratingCount",
        type: "number",
        min: 0,
        onlyInt: true,
      },
      {
        id: "number7301452814",
        name: "reviewCount",
        type: "number",
        min: 0,
        onlyInt: true,
      },
      {
        id: "autodate7301452815",
        name: "created",
        type: "autodate",
        onCreate: true,
        onUpdate: false,
      },
      {
        id: "autodate7301452816",
        name: "updated",
        type: "autodate",
        onCreate: true,
        onUpdate: true,
      },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_recipe_stats_recipe ON recipe_stats (recipe)",
    ],
  });
  app.save(stats);

  users.fields.add(
    new BoolField({
      id: "bool7301452821",
      name: "notifyRecipeReviews",
      type: "bool",
    }),
  );
  users.fields.add(
    new DateField({
      id: "date7301452822",
      name: "recipeReviewsNotifiedAt",
      type: "date",
      min: "",
      max: "",
    }),
  );
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("notifyRecipeReviews");
  users.fields.removeByName("recipeReviewsNotifiedAt");
  app.save(users);

  app.delete(app.findCollectionByNameOrId("recipe_reviews"));
  app.delete(app.findCollectionByNameOrId("recipe_stats"));
});
