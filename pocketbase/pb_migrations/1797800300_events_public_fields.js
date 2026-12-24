/// <reference path="../pb_data/types.d.ts" />

/**
 * Evenements publies (`events`) : opt-in `listedPublicly` et quatre champs
 * publics distincts des champs internes — `publicDescription`,
 * `publicDateStart`, `publicDateEnd`, `publicLocation`.
 *
 * La page publique ne lit que le nom de l'evenement et ces quatre champs,
 * jamais `description`, `location`, `dateStart`, `dateEnd` ni les autres
 * champs internes : un champ public vide n'affiche rien (aucun repli).
 * Aucune regle API n'est modifiee : ces champs suivent `events.updateRule`
 * (createur, invites, membres d'une equipe rattachee). Le hook
 * `events-public-fields.pb.js` valide l'opt-in (date de debut publique
 * requise, fin >= debut) et les bornes des textes publics.
 */

var EVENTS_PUBLIC_FIELDS = [
  {
    name: "listedPublicly",
    type: "bool",
    required: false,
    help: "Afficher l'evenement sur les pages publiques des equipes (opt-in).",
  },
  {
    name: "publicDescription",
    type: "text",
    required: false,
    max: 2000,
    help: "Description publique (jamais de repli sur la description interne).",
  },
  {
    name: "publicDateStart",
    type: "date",
    required: false,
    min: "",
    max: "",
    help: "Date de debut publique : requise pour afficher l'evenement publiquement.",
  },
  {
    name: "publicDateEnd",
    type: "date",
    required: false,
    min: "",
    max: "",
    help: "Date de fin publique optionnelle (posterieure ou egale au debut).",
  },
  {
    name: "publicLocation",
    type: "text",
    required: false,
    max: 200,
    help: "Lieu public du service (distinct du lieu interne).",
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
    var events = findCollection(app, "events");
    if (!events) throw new Error("Collection events introuvable");
    var added = false;
    for (var i = 0; i < EVENTS_PUBLIC_FIELDS.length; i++) {
      var def = EVENTS_PUBLIC_FIELDS[i];
      if (hasField(events, def.name)) continue;
      events.fields.add(new Field(def));
      added = true;
    }
    if (added) app.save(events);
  },
  function (app) {
    var events = findCollection(app, "events");
    if (!events) return;
    var removed = false;
    for (var i = 0; i < EVENTS_PUBLIC_FIELDS.length; i++) {
      var name = EVENTS_PUBLIC_FIELDS[i].name;
      if (hasField(events, name)) {
        events.fields.removeByName(name);
        removed = true;
      }
    }
    if (removed) app.save(events);
  },
);
