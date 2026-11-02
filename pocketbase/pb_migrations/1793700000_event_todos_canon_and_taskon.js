/// <reference path="../pb_data/types.d.ts" />

// event_todos — alignement canon des enfants d'event + bascule taskOn.
//
// 1. Règles : ajout de la clause créateur manquante sur les 5 règles, canon
//    posé par 1791800000 (event_materiel) et 1791700000 (products/purchases) :
//    membre OU invité OU créateur de l'event. La « création d'un organisateur
//    non membre » documentée pour event_materiel s'appliquait aussi ici
//    (probe sqlite 07-15 : 5 règles strictement identiques, sans clause
//    createdBy). L'asymétrie create/update supposée du ticket est réfutée.
// 2. taskOn : le type JSON `EventTodo.taskOn` est un enum conceptuel
//    ("beforeEvent" | "onEvent" | "afterEvent"), pas une date. La collection
//    le déclarait en `date` ; le transform script forçait null. Bascule en
//    select avec les 3 options. Les 17 rows de la base dev ont toutes
//    taskOn='' (mesuré) — bascule sans perte. Idempotent : si le champ est
//    déjà un select, on ne le recrée pas (rejeu sûr).
//
// Down : règles d'origine sans clause créateur, champ taskOn restauré en date.

migrate((app) => {
  const collection = app.findCollectionByNameOrId("event_todos");

  // 1. Règles — canon des enfants d'event.
  const rule =
    '@request.auth.id != "" && (eventId.teams.members ~ @request.auth.id || eventId.guestUsers ~ @request.auth.id || eventId.createdBy = @request.auth.id)';
  collection.listRule = rule;
  collection.viewRule = rule;
  collection.createRule = rule;
  collection.updateRule = rule;
  collection.deleteRule = rule;

  // 2. taskOn date → select (même nom, même id de métadonnée ; données vides).
  const taskOnField = collection.fields.getByName("taskOn");
  if (taskOnField && taskOnField.type() !== "select") {
    collection.fields.removeByName("taskOn");
    collection.fields.add(
      new SelectField({
        help: "",
        hidden: false,
        id: "date1707115695",
        maxSelect: 1,
        name: "taskOn",
        presentable: false,
        required: false,
        system: false,
        type: "select",
        values: ["beforeEvent", "onEvent", "afterEvent"],
      }),
    );
  }

  app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("event_todos");

  const original =
    '@request.auth.id != "" && (eventId.teams.members ~ @request.auth.id || eventId.guestUsers ~ @request.auth.id)';
  collection.listRule = original;
  collection.viewRule = original;
  collection.createRule = original;
  collection.updateRule = original;
  collection.deleteRule = original;

  const taskOnField = collection.fields.getByName("taskOn");
  if (taskOnField && taskOnField.type() === "select") {
    collection.fields.removeByName("taskOn");
    collection.fields.add(
      new DateField({
        help: "",
        hidden: false,
        id: "date1707115695",
        max: "",
        min: "",
        name: "taskOn",
        presentable: false,
        required: false,
        system: false,
        type: "date",
      }),
    );
  }

  app.save(collection);
});
