/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update field
  collection.fields.addAt(14, new Field({
    "help": "",
    "hidden": true,
    "id": "select1466132185",
    "maxSelect": 1,
    "name": "groupes",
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
  const collection = app.findCollectionByNameOrId("_pb_users_auth_")

  // update field
  collection.fields.addAt(14, new Field({
    "help": "",
    "hidden": true,
    "id": "select1466132185",
    "maxSelect": 6,
    "name": "groupes",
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
