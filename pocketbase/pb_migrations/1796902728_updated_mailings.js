/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("mailings")

  // update field
  collection.fields.addAt(4, new Field({
    "help": "",
    "hidden": false,
    "id": "select4033689968",
    "maxSelect": 2,
    "name": "groups",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "select",
    "values": [
      "vip",
      "donnator"
    ]
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("mailings")

  // update field
  collection.fields.addAt(4, new Field({
    "help": "",
    "hidden": false,
    "id": "select4033689968",
    "maxSelect": 6,
    "name": "groups",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "select",
    "values": [
      "cuisine",
      "appro",
      "communication",
      "logistique",
      "tresorerie",
      "benevolat"
    ]
  }))

  return app.save(collection)
})
