/// <reference path="../pb_data/types.d.ts" />

// teamdocs.content — limite portée de 5 000 à 10 000 caractères.
//
// Le snapshot de collection laisse `max: 0` (aucune limite dans la
// définition), mais PocketBase 0.41 applique un défaut de 5 000 à la
// validation : un document plus long est refusé au create
// (`validation_max_text_constraint`, max 5 000), et l'import en perd un
// (mesuré 27-11 : teamdoc aw_6a3ff71f0008dcb17ba5, « 21/22 présents » dans
// validate). On fixe donc la limite explicitement à 10 000.
//
// `FieldsList.add` remplace le champ existant par son id (documenté JSVM) :
// même id `text4274335913`, donc pas de doublon et pas de perte de colonne.
//
// Down : retour à `max: 0` (défaut PB 5 000). Échoue si des documents de plus
// de 5 000 caractères existent — assumé, le down n'est pas une perte de données.

const CONTENT_FIELD_ID = "text4274335913";
const MAX_LENGTH = 10000;

function setContentMax(app, max) {
  const collection = app.findCollectionByNameOrId("teamdocs");

  collection.fields.add(
    new TextField({
      autogeneratePattern: "",
      help: "",
      hidden: false,
      id: CONTENT_FIELD_ID,
      max: max,
      min: 0,
      name: "content",
      pattern: "",
      presentable: false,
      primaryKey: false,
      required: false,
      system: false,
      type: "text",
    }),
  );

  return app.save(collection);
}

migrate(
  (app) => setContentMax(app, MAX_LENGTH),
  (app) => setContentMax(app, 0),
);
