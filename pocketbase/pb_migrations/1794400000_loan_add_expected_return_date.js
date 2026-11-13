/// <reference path="../pb_data/types.d.ts" />

// Cycle de vie des emprunts (spec 26-11-12_emprunts-cycle-de-vie) : le champ
// `expectedReturnDate` porte la prévision de retour annoncée par l'emprunteur,
// au-delà de la promesse `endDate`. Il ne réécrit jamais la promesse et ne
// change pas le statut : la phase « En retard » reste dérivée côté client.
//
// Champ nullable et rétrocompatible : les prêts existants restent à null.
// Aucune résolution d'id ni script post-import (valeur date copiée telle
// quelle par le pipeline Appwrite → PocketBase).
//
// Down : le champ est retiré ; aucune donnée d'origine n'est à restaurer.

migrate((app) => {
  const collection = app.findCollectionByNameOrId("materiel_loan");

  if (!collection.fields.getByName("expectedReturnDate")) {
    collection.fields.add(
      new DateField({
        help: "",
        hidden: false,
        id: "date1794400001",
        max: "",
        min: "",
        name: "expectedReturnDate",
        presentable: false,
        required: false,
        system: false,
        type: "date",
      }),
    );
    app.save(collection);
  }
}, (app) => {
  const collection = app.findCollectionByNameOrId("materiel_loan");
  collection.fields.removeByName("expectedReturnDate");
  return app.save(collection);
});
