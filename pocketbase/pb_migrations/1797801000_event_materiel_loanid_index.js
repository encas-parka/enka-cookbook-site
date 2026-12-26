/// <reference path="../pb_data/types.d.ts" />

/**
 * Index `event_materiel.loanId` : supprime le scan complet pour les lignes
 * d'un prêt (cascade d'équipe, nettoyages par `loanId`, relecture ciblée).
 *
 * La down migration retire l'index ; aucune donnée ni règle n'est touchée.
 */

var LOAN_ID_INDEX =
  "CREATE INDEX `idx_event_materiel_loanId` ON `event_materiel` (`loanId`)";

function findCollection(app, name) {
  try {
    return app.findCollectionByNameOrId(name);
  } catch (err) {
    return null;
  }
}

function hasIndex(collection, index) {
  var indexes = collection.indexes || [];
  for (var i = 0; i < indexes.length; i++) {
    if (String(indexes[i]) === index) return true;
  }
  return false;
}

function removeIndex(collection, index) {
  var indexes = collection.indexes || [];
  var kept = [];
  var removed = false;
  for (var i = 0; i < indexes.length; i++) {
    if (String(indexes[i]) === index) {
      removed = true;
      continue;
    }
    kept.push(indexes[i]);
  }
  if (removed) collection.indexes = kept;
  return removed;
}

migrate(
  function (app) {
    var collection = findCollection(app, "event_materiel");
    if (!collection) {
      throw new Error("Collection event_materiel introuvable");
    }
    if (!hasIndex(collection, LOAN_ID_INDEX)) {
      collection.indexes = (collection.indexes || []).concat([LOAN_ID_INDEX]);
    }
    app.save(collection);
  },
  function (app) {
    var collection = findCollection(app, "event_materiel");
    if (!collection) return;
    removeIndex(collection, LOAN_ID_INDEX);
    app.save(collection);
  },
);
