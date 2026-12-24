/// <reference path="../pb_data/types.d.ts" />

/**
 * Suppression de compte — socle serveur (ADR 0014).
 *
 * Deux points d'entrée :
 *
 * 1. `onRecordDelete("users")` — model hook, donc transactionnel et couvrant
 *    `$app.delete` (Admin UI, route, suppression self-service via l'API).
 *      - `refuse` : un `BadRequestError` annule la transaction, rien n'est
 *        commité (prêt actif, dernier owner sans successeur) ;
 *      - `proceed` : suppression des équipes dont le compte est le seul membre
 *        (cascade `teams` existante), re-sauvegarde des autres (bump `updated`
 *        → `teams-resync-events` publie `team_left`), puis scrub des snapshots
 *        `events` (`guestUsers`, `contributors`), suppression de ses lignes
 *        `team_borrowers` (lignes des autres comptes dont il est
 *        `invitedBy`/`revokedBy` : PocketBase nullifie la référence sans
 *        cascade, ADR 0014), enfin `e.next()`.
 *
 * 2. `GET /api/enka/account-deletion-audit` — mêmes faits, sans écriture :
 *    bloqueurs à corriger et avertissements (matériel possédé, équipes qui
 *    seront supprimées). Le lot 2 (UI) consomme ce contrat.
 *
 * Les noms restent : `recipe_reviews.authorName`, `materiel_loan.responsibleName`
 * / `ownerName`, `purchases.who`, `products.who`, `event_materiel.who`,
 * `locks.userName` portent l'historique collectif.
 *
 * `e.app` (jamais `$app`) dans le hook : c'est l'app transactionnelle rebindée
 * sur l'événement, le save via l'app parente risquerait le deadlock SQLite
 * (cf. `reviews.pb.js`). La route, hors transaction, utilise `$app`.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

onRecordDelete(function (e) {
  var guard = require(__hooks + "/lib/materiel-delete-guard.js");
  var account = require(__hooks + "/lib/account-deletion.js");
  var factsLib = require(__hooks + "/lib/account-deletion-facts.js");

  var app = e.app;
  var userId = e.record.id;
  var facts = factsLib.collectFacts(app, userId);

  var decision = account.decideAccountDeletion({
    userId: userId,
    loans: facts.loans,
    teams: facts.teams,
    activeStatuses: guard.ACTIVE_STATUSES,
  });

  if (decision.action === "refuse") {
    var loanLabels = [];
    var teamLabels = [];
    for (var b = 0; b < decision.blockers.length; b++) {
      var blocker = decision.blockers[b];
      if (blocker.kind === "active_loan") loanLabels.push(blocker.label);
      else teamLabels.push(blocker.label);
    }
    var parts = [];
    if (loanLabels.length > 0) {
      parts.push("emprunt(s) en cours : " + loanLabels.join(", "));
    }
    if (teamLabels.length > 0) {
      parts.push(
        "équipe(s) sans successeur : " +
          teamLabels.join(", ") +
          " (désignez un autre owner avant de supprimer le compte)",
      );
    }

    app
      .logger()
      .warn(
        "Account deletion refused",
        "userId",
        userId,
        "blockers",
        String(decision.blockers.length),
      );

    throw new BadRequestError(
      "Suppression du compte impossible — " + parts.join(" ; ") + ".",
    );
  }

  // 1. Équipes à supprimer (la cascade `teams` s'applique).
  for (var d = 0; d < decision.teamDeletes.length; d++) {
    var teamToDelete = app.findRecordById("teams", decision.teamDeletes[d]);
    app.delete(teamToDelete);
  }

  // 2. Équipes à re-sauver sans le compte (bump `updated` → `team_left`).
  for (var u = 0; u < decision.teamUpdates.length; u++) {
    var update = decision.teamUpdates[u];
    var team = app.findRecordById("teams", update.id);
    team.set("owners", update.owners);
    team.set("members", update.members);
    app.save(team);
  }

  // 3. Snapshots d'événements : `contributors` n'est pas une relation.
  var scrubbedEventIds = factsLib.scrubEventSnapshots(app, userId);

  // 3b. Lignes emprunteur du compte (hors sync) : `invitedBy`/`revokedBy`
  // des lignes d'autres comptes sont nullifiés par PocketBase (relations
  // `users` sans cascade — ADR 0014).
  var borrowerLines = app.findRecordsByFilter(
    "team_borrowers",
    "user = {:userId}",
    "",
    factsLib.PAGE_SIZE,
    0,
    { userId: userId },
  );
  for (var bl = 0; bl < borrowerLines.length; bl++) {
    app.delete(borrowerLines[bl]);
  }

  // 4. Trace exploitable (avec `PB_DEV=1` ou dans les logs du conteneur).
  app
    .logger()
    .info(
      "Account deleted: references cleaned",
      "userId",
      userId,
      "teamsDeleted",
      String(decision.teamDeletes.length),
      "teamsUpdated",
      String(decision.teamUpdates.length),
      "eventsScrubbed",
      String(scrubbedEventIds.length),
      "borrowerLinesRemoved",
      String(borrowerLines.length),
    );

  e.next();
}, "users");

routerAdd(
  "GET",
  "/api/enka/account-deletion-audit",
  function (e) {
    var guard = require(__hooks + "/lib/materiel-delete-guard.js");
    var account = require(__hooks + "/lib/account-deletion.js");
    var factsLib = require(__hooks + "/lib/account-deletion-facts.js");

    var userId = e.auth.id;
    var facts = factsLib.collectFacts($app, userId);

    var decision = account.decideAccountDeletion({
      userId: userId,
      loans: facts.loans,
      teams: facts.teams,
      activeStatuses: guard.ACTIVE_STATUSES,
    });

    var warnings = [];

    // Matériel possédé : avertissement seul, aucune action au delete.
    var ownedMateriel = $app.findRecordsByFilter(
      "materiel",
      "ownerUser = {:userId}",
      "",
      factsLib.PAGE_SIZE,
      0,
      { userId: userId },
    );
    for (var i = 0; i < ownedMateriel.length; i++) {
      warnings.push({
        kind: "owned_materiel",
        id: ownedMateriel[i].id,
        label: ownedMateriel[i].getString("name") || ownedMateriel[i].id,
      });
    }

    // Équipes qui seront supprimées une fois les bloqueurs résolus (connues
    // dans les deux branches : la décision les calcule avant de refuser).
    for (var j = 0; j < decision.teamDeletes.length; j++) {
      var deletedTeamId = decision.teamDeletes[j];
      var deletedTeam;
      for (var k = 0; k < facts.teams.length; k++) {
        if (facts.teams[k].id === deletedTeamId) {
          deletedTeam = facts.teams[k];
          break;
        }
      }
      warnings.push({
        kind: "team_deleted",
        id: deletedTeamId,
        label: account.teamLabel(deletedTeam || { id: deletedTeamId }),
      });
    }

    return e.json(200, {
      blockers: decision.action === "refuse" ? decision.blockers : [],
      warnings: warnings,
    });
  },
  $apis.requireAuth(),
);
