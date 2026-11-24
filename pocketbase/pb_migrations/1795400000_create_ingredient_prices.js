/// <reference path="../pb_data/types.d.ts" />

// Collection `ingredient_prices` — estimations de prix par ingrédient
// (chantier prix, protocole 1.2.0).
//
// Une ligne par `ref` × `country` × `quality`, unique. Lecture publique,
// écriture réservée au serveur : le seed est produit par
// `scripts_dev/prices/build.ts` et importé par `scripts_dev/prices/import.ts`.
//
// Hors sync Dexie : la donnée est lue à la demande par le calcul de coût côté
// client, elle n'a ni tombstone ni canal de synchronisation.
//
// Note : `productCount` vaut 0 en régime CATEGORY. PocketBase ne stocke pas
// `null` dans un champ number ; le seed fait foi avec `null` (= non applicable),
// l'import normalise à 0 et le client n'affiche le compte produits que s'il est
// supérieur à 0.
//
// Idempotent : la collection est créée une fois ; les relances ne l'écrasent pas.

migrate((app) => {
  try {
    app.findCollectionByNameOrId("ingredient_prices");
    return;
  } catch (_) {
    // absente — on la crée ci-dessous
  }

  const collection = new Collection({
    name: "ingredient_prices",
    type: "base",
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "ref", type: "text", required: true },
      { name: "country", type: "text", required: true, max: 2 },
      { name: "currency", type: "text", required: true, max: 3 },
      {
        name: "quality",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["conventional", "organic"],
      },
      {
        name: "pricePer",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["kg", "l", "unit"],
      },
      { name: "median", type: "number", required: true },
      { name: "p10", type: "number", required: true },
      { name: "p90", type: "number", required: true },
      { name: "sampleCount", type: "number", required: true, onlyInt: true },
      { name: "productCount", type: "number", required: false, onlyInt: true },
      { name: "storeCount", type: "number", required: true, onlyInt: true },
      { name: "periodFrom", type: "text", required: true },
      { name: "periodTo", type: "text", required: true },
      {
        name: "confidence",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["A", "B", "C", "D"],
      },
      { name: "source", type: "text", required: true },
      { name: "sourceRef", type: "text", required: true },
      { name: "snapshotDate", type: "text", required: true },
      { name: "computedAt", type: "text", required: true },
      { name: "protocolVersion", type: "text", required: true },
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
      "CREATE UNIQUE INDEX `idx_ingredient_prices_ref_country_quality` ON `ingredient_prices` (`ref`, `country`, `quality`)",
      "CREATE INDEX `idx_ingredient_prices_country` ON `ingredient_prices` (`country`)",
    ],
  });

  app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("ingredient_prices");
  app.delete(collection);
});
