/// <reference path="../pb_data/types.d.ts" />

/**
 * Preference utilisateur `users.notifyContactRequests` (opt-in) : les membres
 * d'une equipe qui l'activent recoivent un email a chaque nouvelle demande de
 * contact, en plus des responsables de l'equipe (notifies dans tous les cas).
 * Defaut effectif faux (champ bool optionnel absent des records anterieurs).
 * Patron `notifyRecipeReviews` — sans curseur : chaque demande notifie.
 */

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
    var users = findCollection(app, "users");
    if (!users) throw new Error("Collection users introuvable");
    if (!hasField(users, "notifyContactRequests")) {
      users.fields.add(
        new Field({
          name: "notifyContactRequests",
          type: "bool",
          required: false,
          hidden: false,
          presentable: false,
        }),
      );
      app.save(users);
    }
  },
  function (app) {
    var users = findCollection(app, "users");
    if (!users) return;
    if (hasField(users, "notifyContactRequests")) {
      users.fields.removeByName("notifyContactRequests");
      app.save(users);
    }
  },
);
