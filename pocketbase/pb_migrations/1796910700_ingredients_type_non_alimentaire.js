/// <reference path="../pb_data/types.d.ts" />

// Nouveau rayon « non-alimentaire » pour les consommables de recette
// (papier aluminium, papier cuisson, brochettes en bois…) : des lignes
// d'ingrédient à quantité en unités, sans nutrition attendue, jusqu'ici
// noyées dans « autres » parmi les aliments. La liste des valeurs est
// absolue (pas d'accumulation) pour rester idempotente si l'instance a
// déjà reçu la valeur par l'API avant le redémarrage qui applique ce
// fichier.
//
// Le retrait des lignes de recette et du catalogue se fait par les
// amendements catalogue (fix + propagate), pas ici : le schéma ne porte
// que les valeurs admises du select.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("ingredients")

  // update field
  collection.fields.addAt(3, new Field({
    "help": "",
    "hidden": false,
    "id": "select2363381545",
    "maxSelect": 1,
    "name": "type",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "select",
    "values": [
      "legumes",
      "sec",
      "epices",
      "lof",
      "autres",
      "sucres",
      "animaux",
      "frais",
      "non-alimentaire"
    ]
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("ingredients")

  // update field
  collection.fields.addAt(3, new Field({
    "help": "",
    "hidden": false,
    "id": "select2363381545",
    "maxSelect": 1,
    "name": "type",
    "presentable": false,
    "required": true,
    "system": false,
    "type": "select",
    "values": [
      "legumes",
      "sec",
      "epices",
      "lof",
      "autres",
      "sucres",
      "animaux",
      "frais"
    ]
  }))

  return app.save(collection)
})
