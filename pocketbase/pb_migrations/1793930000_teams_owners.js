/// <reference path="../pb_data/types.d.ts" />

// Autorisation des équipes centrée sur `owners` (spec team-owners §2.3).
//
// `owners` provient exclusivement du pipeline Appwrite → PB ; cette migration
// ne lit ni `roles` ni `createdBy` et n'écrit aucune donnée. Sur une base déjà
// peuplée, les équipes restent sans owner jusqu'au rejeu du pipeline : c'est
// la reprise prévue (ticket 01b), pas un backfill.
//
// Règles : list/view inchangées (members) ; create impose owners et members =
// auth ; update/delete réservés aux owners. Rappel : updateRule owner-only
// bloque aussi la sortie volontaire d'un membre — la route leave-team la porte.

const OWNERS_RULE = '@request.auth.id != "" && owners ~ @request.auth.id';

migrate((app) => {
  const collection = app.findCollectionByNameOrId("teams");

  collection.fields.add(new RelationField({
    "cascadeDelete": false,
    "collectionId": "_pb_users_auth_",
    "help": "",
    "hidden": false,
    "id": "relation7710293845",
    "maxSelect": 999,
    "minSelect": 0,
    "name": "owners",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "relation"
  }));

  collection.createRule =
    '@request.auth.id != "" && @request.body.owners ~ @request.auth.id && @request.body.members ~ @request.auth.id';
  collection.updateRule = OWNERS_RULE;
  collection.deleteRule = OWNERS_RULE;

  collection.fields.removeByName("createdBy");
  collection.fields.removeByName("roles");

  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("teams");

  collection.fields.add(new RelationField({
    "cascadeDelete": false,
    "collectionId": "_pb_users_auth_",
    "help": "",
    "hidden": false,
    "id": "relation2204758921",
    "maxSelect": 1,
    "minSelect": 0,
    "name": "createdBy",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "relation"
  }));

  collection.fields.add(new JSONField({
    "help": "",
    "hidden": false,
    "id": "json1093847265",
    "maxSize": 0,
    "name": "roles",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }));

  collection.createRule =
    '@request.auth.id != "" && @request.body.createdBy = @request.auth.id';
  collection.updateRule = '@request.auth.id != "" && members ~ @request.auth.id';
  collection.deleteRule =
    '@request.auth.id != "" && (createdBy = @request.auth.id || (createdBy = "" && members ~ @request.auth.id))';

  collection.fields.removeByName("owners");

  return app.save(collection);
});
