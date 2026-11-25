/// <reference path="../pb_data/types.d.ts" />

// Collection `ingredient_nutrition` — valeurs nutritionnelles par ingrédient
// (contrat nutrition v1).
//
// Une ligne par `ref` du catalogue, unique. Lecture publique, écriture réservée
// au serveur : le seed est produit par `scripts_dev/nutrition/build.ts` et
// importé après le cutoff Appwrite → PocketBase.
//
// Hors sync Dexie : la donnée est lue à la demande à l'ouverture d'une fiche
// recette, elle n'a ni tombstone ni canal de synchronisation.
//
// `values` est un JSON de 8 nutriments pour 100 g, avec `null` = non mesuré.
// Le JSON préserve `null` là où un champ number PocketBase stockerait 0
// (`0 ≠ manquant`).
//
// Idempotent : la collection est créée une fois ; les relances ne l'écrasent pas.

migrate((app) => {
  try {
    app.findCollectionByNameOrId("ingredient_nutrition");
    return;
  } catch (_) {
    // absente — on la crée ci-dessous
  }

  const collection = new Collection({
    name: "ingredient_nutrition",
    type: "base",
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "ref", type: "text", required: true },
      { name: "values", type: "json", required: true },
      {
        name: "source",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["ciqual", "off", "label", "manual"],
      },
      {
        name: "confidence",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["A", "B", "C"],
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
      "CREATE UNIQUE INDEX `idx_ingredient_nutrition_ref` ON `ingredient_nutrition` (`ref`)",
    ],
  });

  app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("ingredient_nutrition");
  app.delete(collection);
});
