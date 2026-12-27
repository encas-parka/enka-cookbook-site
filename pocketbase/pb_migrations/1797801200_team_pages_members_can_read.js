/// <reference path="../pb_data/types.d.ts" />

/**
 * Pages publiques d'equipes : la configuration (`team_pages`) devient
 * lisible par les **membres** de l'equipe, l'edition reste reservee aux
 * owners.
 *
 * Un membre non owner doit pouvoir savoir si la page de son equipe est
 * publiee et si elle affiche les evenements (`published`,
 * `publicEventsEnabled`) pour que l'edition d'evenement lui propose la case
 * d'opt-in public de son equipe. `members` contient les owners (la creation
 * exige les deux, la promotion n'en retire pas, un depart retire des deux) :
 * la lecture par `team.members` couvre les owners.
 *
 * `createRule` et `updateRule` sont inchanges (owners seuls, `slug` et
 * `team` figes en update). La lecture publique reste portee par les routes
 * HTML serveur, aucune regle anonyme.
 */

var MEMBERS_READ_RULE = '@request.auth.id != "" && team.members ~ @request.auth.id';
var OWNERS_READ_RULE = '@request.auth.id != "" && team.owners ~ @request.auth.id';

function findCollection(app, name) {
  try {
    return app.findCollectionByNameOrId(name);
  } catch (err) {
    return null;
  }
}

migrate(
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) throw new Error("Collection team_pages introuvable");
    pages.listRule = MEMBERS_READ_RULE;
    pages.viewRule = MEMBERS_READ_RULE;
    app.save(pages);
  },
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) return;
    pages.listRule = OWNERS_READ_RULE;
    pages.viewRule = OWNERS_READ_RULE;
    app.save(pages);
  },
);
