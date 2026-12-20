/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_2149561062")

  // update field
  collection.fields.addAt(1, new Field({
    "cascadeDelete": true,
    "collectionId": "pbc_842702175",
    "help": "",
    "hidden": false,
    "id": "relation1795100011",
    "maxSelect": 1,
    "minSelect": 0,
    "name": "recipeId",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "relation"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_2149561062")

  // update field
  collection.fields.addAt(1, new Field({
    "cascadeDelete": true,
    "collectionId": "pbc_842702175",
    "help": "",
    "hidden": false,
    "id": "relation1795100011",
    "maxSelect": 1,
    "minSelect": 1,
    "name": "recipeId",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "relation"
  }))

  return app.save(collection)
})
