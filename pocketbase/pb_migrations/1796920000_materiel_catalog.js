/// <reference path="../pb_data/types.d.ts" />

/**
 * Catalogue matériel (`materiel_catalog`, auto-référente, hors sync) et
 * `catalogRef` sur `materiel` / `event_materiel` (ADR 0022).
 *
 * Modèle main + variantes : chaque entrée porte un `slug` stable (clé
 * métier, index unique) ; `ref` est une relation simple optionnelle vers
 * l'entrée main (profondeur 1, jamais transitive) — vide = main ou
 * standalone, posé = variante. Les `aliases` ne vivent que sur les
 * mains/standalone (ponts de recherche, jamais de rapprochement).
 *
 * Lecture publique, écriture superuser/seed uniquement (règles create/
 * update/delete à `null`, comme `ingredient_prices`) : aucune inscription
 * au registre db-sync, aucun tombstone ; le cache Dexie public côté app
 * survit aux transitions d'identité.
 *
 * `catalogRef` (slug, texte libre) sur `materiel` et `event_materiel` :
 * posé à la création depuis le catalogue quand le nom résout exactement,
 * vide hors catalogue. Aucun backfill des inventaires existants ici —
 * la migration des lignes existantes est consignée en doc future, jamais
 * exécutée par ce schéma.
 */

var CATALOG_TYPES = [
  "electronic",
  "manual",
  "other",
  "tools",
  "dish",
  "cooking",
  "gaz",
  "hygiene",
];

function findCollection(app, name) {
  try {
    return app.findCollectionByNameOrId(name);
  } catch (err) {
    return null;
  }
}

function hasField(collection, name) {
  for (var i = 0; i < collection.fields.length; i++) {
    if (collection.fields[i].name === name) return true;
  }
  return false;
}

migrate(
  function (app) {
    var catalog = findCollection(app, "materiel_catalog");
    if (!catalog) {
      catalog = new Collection({
        type: "base",
        name: "materiel_catalog",
        listRule: "",
        viewRule: "",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        indexes: [
          "CREATE UNIQUE INDEX `idx_materiel_catalog_slug` ON `materiel_catalog` (`slug`)",
        ],
        fields: [
          {
            name: "slug",
            type: "text",
            required: true,
            max: 200,
            help: "Identifiant stable de l'entree catalogue (cle metier). Le renommage d'une entree ne change jamais le slug.",
          },
          {
            name: "name",
            type: "text",
            required: true,
            help: "Nom riche affiche du materiel (famille d'abord).",
          },
          {
            name: "type",
            type: "select",
            values: CATALOG_TYPES,
            maxSelect: 1,
            required: true,
            help: "Type nominal de l'entree. Pour un main cross-type, le type utile est celui de la variante choisie, jamais celui du main.",
          },
          {
            name: "aliases",
            type: "json",
            required: false,
            help: "Ponts de recherche du main seulement (tableau de chaines). Jamais utilises pour un rapprochement besoin-stock.",
          },
        ],
      });
      app.save(catalog);
      catalog = app.findCollectionByNameOrId("materiel_catalog");
    }

    if (!hasField(catalog, "ref")) {
      catalog.fields.addAt(
        catalog.fields.length,
        new Field({
          name: "ref",
          type: "relation",
          collectionId: catalog.id,
          maxSelect: 1,
          minSelect: 0,
          cascadeDelete: false,
          required: false,
          help: "Entree main de cette variante (profondeur 1). Vide = main ou standalone.",
        }),
      );
      catalog.indexes = [
        "CREATE UNIQUE INDEX `idx_materiel_catalog_slug` ON `materiel_catalog` (`slug`)",
        "CREATE INDEX `idx_materiel_catalog_ref` ON `materiel_catalog` (`ref`)",
      ];
      app.save(catalog);
    }

    var materiel = findCollection(app, "materiel");
    if (!materiel) throw new Error("Collection materiel introuvable");
    if (!hasField(materiel, "catalogRef")) {
      materiel.fields.addAt(
        materiel.fields.length,
        new Field({
          name: "catalogRef",
          type: "text",
          required: false,
          help: "Slug catalogue (materiel_catalog.slug) resolu a la creation depuis le nom exact ; vide hors catalogue.",
        }),
      );
      app.save(materiel);
    }

    var eventMateriel = findCollection(app, "event_materiel");
    if (!eventMateriel)
      throw new Error("Collection event_materiel introuvable");
    if (!hasField(eventMateriel, "catalogRef")) {
      eventMateriel.fields.addAt(
        eventMateriel.fields.length,
        new Field({
          name: "catalogRef",
          type: "text",
          required: false,
          help: "Slug catalogue (materiel_catalog.slug) resolu a la creation depuis le nom exact ; vide hors catalogue.",
        }),
      );
      app.save(eventMateriel);
    }
  },
  function (app) {
    var materiel = findCollection(app, "materiel");
    if (materiel && hasField(materiel, "catalogRef")) {
      materiel.fields.removeByName("catalogRef");
      app.save(materiel);
    }
    var eventMateriel = findCollection(app, "event_materiel");
    if (eventMateriel && hasField(eventMateriel, "catalogRef")) {
      eventMateriel.fields.removeByName("catalogRef");
      app.save(eventMateriel);
    }
    var catalog = findCollection(app, "materiel_catalog");
    if (catalog) app.delete(catalog);
  },
);
