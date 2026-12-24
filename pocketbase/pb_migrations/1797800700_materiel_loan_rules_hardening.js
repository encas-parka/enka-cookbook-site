/// <reference path="../pb_data/types.d.ts" />

/**
 * Durcissement des règles API de `materiel_loan` — prérequis de l'Espace
 * emprunteur d'équipe.
 *
 * Les règles d'origine laissaient un droit implicite à tout compte :
 * `borrowerUser = auth` (lecture/édition), `responsibleId = auth` (création)
 * et `createdBy = auth` (suppression). Elles sont remplacées par le seul
 * droit de l'équipe propriétaire (`ownerId.members ~ auth`) :
 *   - `list`/`view`/`update`/`delete` : membres de l'équipe propriétaire
 *     uniquement ;
 *   - `create` : membre de l'équipe propriétaire, ou forme `asked` (branche
 *     grossière qui laisse passer le dépôt d'une Demande d'emprunt par un
 *     non-membre — le hook serveur `onRecordCreateRequest` est l'autorité :
 *     emprunteur actif de l'équipe, champs forcés, validation).
 *
 * La règle API est évaluée avant le hook requête : la branche non-membre de
 * `create` doit donc accepter toute création `asked` pour que le hook puisse
 * trancher (403 emprunteur inactif/absent, 400 validation).
 *
 * La lecture/écriture des emprunteurs passe par les routes serveur (hors
 * règles API élargies). Les membres gardent leur comportement de création.
 */

var PREVIOUS_RULES = {
  listRule:
    '@request.auth.id != "" && (borrowerUser = @request.auth.id || ownerId.members ~ @request.auth.id)',
  viewRule:
    '@request.auth.id != "" && (borrowerUser = @request.auth.id || ownerId.members ~ @request.auth.id)',
  updateRule:
    '@request.auth.id != "" && (borrowerUser = @request.auth.id || ownerId.members ~ @request.auth.id)',
  deleteRule:
    '@request.auth.id != "" && (createdBy = @request.auth.id || ownerId.members ~ @request.auth.id)',
  createRule:
    '@request.auth.id != "" && (@request.body.responsibleId = @request.auth.id || @request.body.ownerId.members ~ @request.auth.id)',
};

var HARDENED_RULES = {
  listRule: '@request.auth.id != "" && ownerId.members ~ @request.auth.id',
  viewRule: '@request.auth.id != "" && ownerId.members ~ @request.auth.id',
  updateRule: '@request.auth.id != "" && ownerId.members ~ @request.auth.id',
  deleteRule: '@request.auth.id != "" && ownerId.members ~ @request.auth.id',
  createRule:
    '@request.auth.id != "" && (@request.body.ownerId.members ~ @request.auth.id || @request.body.status = "asked")',
};

migrate(
  function (app) {
    var collection = app.findCollectionByNameOrId("materiel_loan");
    collection.listRule = HARDENED_RULES.listRule;
    collection.viewRule = HARDENED_RULES.viewRule;
    collection.updateRule = HARDENED_RULES.updateRule;
    collection.deleteRule = HARDENED_RULES.deleteRule;
    collection.createRule = HARDENED_RULES.createRule;
    return app.save(collection);
  },
  function (app) {
    var collection = app.findCollectionByNameOrId("materiel_loan");
    collection.listRule = PREVIOUS_RULES.listRule;
    collection.viewRule = PREVIOUS_RULES.viewRule;
    collection.updateRule = PREVIOUS_RULES.updateRule;
    collection.deleteRule = PREVIOUS_RULES.deleteRule;
    collection.createRule = PREVIOUS_RULES.createRule;
    return app.save(collection);
  },
);
