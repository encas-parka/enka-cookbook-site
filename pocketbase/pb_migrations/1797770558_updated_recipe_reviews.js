/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_41914584")

  // update field
  collection.fields.addAt(2, new Field({
    "cascadeDelete": true,
    "collectionId": "pbc_842702175",
    "help": "",
    "hidden": false,
    "id": "relation7301452801",
    "maxSelect": 1,
    "minSelect": 0,
    "name": "recipe",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "relation"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_41914584")

  // update field
  collection.fields.addAt(2, new Field({
    "cascadeDelete": true,
    "collectionId": "pbc_842702175",
    "help": "",
    "hidden": false,
    "id": "relation7301452801",
    "maxSelect": 1,
    "minSelect": 1,
    "name": "recipe",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "relation"
  }))

  return app.save(collection)
})
