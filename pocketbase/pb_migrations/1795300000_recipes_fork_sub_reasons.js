/// <reference path="../pb_data/types.d.ts" />

// Métadonnées structurées du fork de recette — remplace la note libre.
//
// 1. `recipes.forkSubReasons` : select multiple, un seul champ pour les deux
//    familles, valeurs disjointes discriminées par `forkReason` — orientations
//    `economique`|`simple`|`gourmande` (raison `adapter`) et motifs de
//    correction `quantites`|`temps`|`etape`|`autre` (raison `corriger`).
//    `maxSelect` = nombre de valeurs : les deux familles ne coexistent jamais
//    sur une même version (ADR 0017).
// 2. `recipes.forkNote` : supprimé. Aucune lecture applicative, aucune
//    écriture hors du fork ; la note libre est remplacée par les sous-raisons
//    structurées. Les valeurs existantes sont perdues par décision assumée
//    (texte libre, pas de table de correspondance vers les sous-raisons).
//
// Down : retire `forkSubReasons` et recrée `forkNote` dans sa forme d'origine
// (TextField de 1795100000_recipes_event_sharing_revisions), vide — les valeurs
// saisies pendant l'intervalle ne sont pas restaurables.

migrate(
  (app) => {
    const recipes = app.findCollectionByNameOrId("recipes");

    if (!recipes.fields.getByName("forkSubReasons")) {
      recipes.fields.add(
        new SelectField({
          id: "select1795300001",
          name: "forkSubReasons",
          values: [
            "economique",
            "simple",
            "gourmande",
            "quantites",
            "temps",
            "etape",
            "autre",
          ],
          maxSelect: 7,
          required: false,
          presentable: false,
          system: false,
          hidden: false,
        }),
      );
    }

    if (recipes.fields.getByName("forkNote")) {
      recipes.fields.removeByName("forkNote");
    }

    app.save(recipes);
  },
  (app) => {
    const recipes = app.findCollectionByNameOrId("recipes");

    if (recipes.fields.getByName("forkSubReasons")) {
      recipes.fields.removeByName("forkSubReasons");
    }

    if (!recipes.fields.getByName("forkNote")) {
      recipes.fields.add(
        new TextField({
          id: "text1795300002",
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

    app.save(recipes);
  },
);
