/// <reference path="../pb_data/types.d.ts" />

// Traçabilité des acteurs sur `materiel_loan` : qui a aussi modifié le prêt
// (`modifications`, journal append-only forcé par le hook serveur) et qui l'a
// clos (`completedById`/`completedByName`, miroir de `responsibleId`/
// `responsibleName`). `completedAt` existait déjà (date optionnelle jamais
// posée en runtime) : il est réhabilité par le hook, sans backfill — les
// prêts clos avant cette migration gardent un tampon vide (abstention
// historique), jamais une date déduite.
//
// `modifications` : entrées `{entryId, at, actorId, actorName, action}` sans
// détail de diff. Actions connues : `amended`, `accepted`, `event_reduced`
// (réservée au tour de réduction inter-teams, aucun écrivain client ne la
// produit encore — le vocabulaire vit dans le schéma dès maintenant pour ne
// pas rouvrir le type JSON plus tard).
//
// Le hook `materiel-loan-trace.pb.js` est l'autorité : fusion append-only par
// `entryId` sur le record stocké frais, identité forcée depuis la session,
// tampon de clôture à toute transition vers un statut terminal, effacement à
// la réouverture. Voir `docs/pocketbase_collections.md` et
// `docs/pocketbase-flux-metier.md` § Cycle de vie des emprunts.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("materiel_loan")

  // update field
  collection.fields.addAt(20, new Field({
    "help": "",
    "hidden": false,
    "id": "json1828459041",
    "maxSize": 0,
    "name": "modifications",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  // update field
  collection.fields.addAt(21, new Field({
    "cascadeDelete": false,
    "collectionId": "_pb_users_auth_",
    "help": "",
    "hidden": false,
    "id": "relation1828459042",
    "maxSelect": 1,
    "minSelect": 0,
    "name": "completedById",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "relation"
  }))

  // update field
  collection.fields.addAt(22, new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text1828459043",
    "max": 0,
    "min": 0,
    "name": "completedByName",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("materiel_loan")

  collection.fields.removeByName("modifications")
  collection.fields.removeByName("completedById")
  collection.fields.removeByName("completedByName")

  return app.save(collection)
})
