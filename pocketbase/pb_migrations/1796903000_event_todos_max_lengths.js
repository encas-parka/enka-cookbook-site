/// <reference path="../pb_data/types.d.ts" />

// Bornes de longueur alignées sur la modale de tâche : `task` (titre) à 250
// caractères, `taskDescription` à 2000. Le snapshot les laissait illimitées
// (`max: 0`) des deux côtés ; sans borne serveur, un payload hors UI
// (import, script) pouvait enregistrer des textes arbitrairement longs.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("event_todos")

  // update field
  collection.fields.addAt(2, new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text1384045349",
    "max": 250,
    "min": 0,
    "name": "task",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": true,
    "system": false,
    "type": "text"
  }))

  // update field
  collection.fields.addAt(6, new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text2485154854",
    "max": 2000,
    "min": 0,
    "name": "taskDescription",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("event_todos")

  // update field
  collection.fields.addAt(2, new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text1384045349",
    "max": 0,
    "min": 0,
    "name": "task",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": true,
    "system": false,
    "type": "text"
  }))

  // update field
  collection.fields.addAt(6, new Field({
    "autogeneratePattern": "",
    "help": "",
    "hidden": false,
    "id": "text2485154854",
    "max": 0,
    "min": 0,
    "name": "taskDescription",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }))

  return app.save(collection)
})
