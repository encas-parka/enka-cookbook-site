/// <reference path="../pb_data/types.d.ts" />

/**
 * Type de demande et champs d'evenement sur `team_contact_requests` : le
 * formulaire public propose « Proposition d'evenement » ou « Autre demande »,
 * et les champs `eventDate`, `eventCovers`, `eventLocation` ne sont ecrits
 * que par la route publique `POST /cantines/{slug}/contact` (validation dans
 * `lib/team-contact.js`). Aucune regle API n'est modifiee.
 *
 * `requestType` est optionnel : un enregistrement anterieur sans valeur vaut
 * `other` (aucun backfill). Un envoi `other` jette les champs evenement
 * (valeurs vides cote route, jamais ecrites en base).
 */

var EVENT_COVERS_MAX = 10000;

var CONTACT_REQUEST_TYPE_FIELDS = [
  {
    name: "requestType",
    type: "select",
    values: ["event", "other"],
    maxSelect: 1,
    required: false,
    help: "Type de demande : event (proposition d'evenement) ou other (autre demande, defaut effectif si absent).",
  },
  {
    name: "eventDate",
    type: "date",
    required: false,
    min: "",
    max: "",
    help: "Date de l'evenement propose (requise pour une proposition d'evenement, vide sinon).",
  },
  {
    name: "eventCovers",
    type: "number",
    required: false,
    onlyInt: true,
    min: 0,
    max: EVENT_COVERS_MAX,
    help: "Nombre de couverts prevus (entier, 0 ou absent = non renseigne).",
  },
  {
    name: "eventLocation",
    type: "text",
    required: false,
    max: 200,
    help: "Lieu de l'evenement propose (optionnel, max 200).",
  },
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
    var requests = findCollection(app, "team_contact_requests");
    if (!requests) throw new Error("Collection team_contact_requests introuvable");
    var added = false;
    for (var i = 0; i < CONTACT_REQUEST_TYPE_FIELDS.length; i++) {
      var def = CONTACT_REQUEST_TYPE_FIELDS[i];
      if (hasField(requests, def.name)) continue;
      requests.fields.add(new Field(def));
      added = true;
    }
    if (added) app.save(requests);
  },
  function (app) {
    var requests = findCollection(app, "team_contact_requests");
    if (!requests) return;
    var removed = false;
    for (var i = 0; i < CONTACT_REQUEST_TYPE_FIELDS.length; i++) {
      var name = CONTACT_REQUEST_TYPE_FIELDS[i].name;
      if (hasField(requests, name)) {
        requests.fields.removeByName(name);
        removed = true;
      }
    }
    if (removed) app.save(requests);
  },
);
