/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : invariant membre ≠ emprunteur d'équipe (modèle, collection taguée).
 *
 * Modèle et non requête : couvre les écritures API *et* les `$app.save()`
 * des routes internes (`borrower-join`, `borrower-invite`, `borrower-revoke`,
 * `cascade-delete-teams`, `account-deletion`).
 *   - `team_borrowers` (create/update) : refuse une ligne dont l'utilisateur
 *     est membre actuel de l'équipe (`decideBorrowerLine`) — la route
 *     `borrower-join`/`borrower-invite` renvoie `already_member` sans écrire,
 *     ce hook est le filet de l'invariant ;
 *   - `teams` (update) : supprime les lignes `team_borrowers` des
 *     utilisateurs **nouvellement** ajoutés à `members` (comparaison
 *     `original().members`) — couvre l'invitation membre, la promotion et
 *     toute écriture API de `members`. Les prêts existants de ces
 *     utilisateurs ne sont pas touchés (une demande `asked` en cours reste
 *     une réservation traitée par le flux membre).
 *
 * La logique pure (`newlyAddedMembers`, `decideBorrowerLine`) vit dans
 * `lib/team-borrowers-invariant.js`, chargée DANS chaque handler (les
 * handlers JSVM sont sérialisés puis rejoués isolément).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

onRecordCreate(function (e) {
  var invariant = require(__hooks + "/lib/team-borrowers-invariant.js");
  var app = e.app || $app;
  var record = e.record;
  var teamId = record.getString("team") || "";
  var userId = record.getString("user") || "";

  var team = null;
  try {
    team = app.findRecordById("teams", teamId);
  } catch (err) {
    team = null;
  }

  var decision = invariant.decideBorrowerLine({
    userId: userId,
    teamFound: !!team,
    teamMembers: team ? team.getStringSlice("members") || [] : [],
  });
  if (!decision.ok) {
    console.log(
      "Team borrower create refused",
      "reason=" + decision.message,
      "teamId=" + teamId,
      "userId=" + userId,
    );
    throw new BadRequestError(decision.message);
  }

  e.next();
}, "team_borrowers");

onRecordUpdate(function (e) {
  var invariant = require(__hooks + "/lib/team-borrowers-invariant.js");
  var app = e.app || $app;
  var record = e.record;
  var teamId = record.getString("team") || "";
  var userId = record.getString("user") || "";

  var team = null;
  try {
    team = app.findRecordById("teams", teamId);
  } catch (err) {
    team = null;
  }

  var decision = invariant.decideBorrowerLine({
    userId: userId,
    teamFound: !!team,
    teamMembers: team ? team.getStringSlice("members") || [] : [],
  });
  if (!decision.ok) {
    console.log(
      "Team borrower update refused",
      "reason=" + decision.message,
      "teamId=" + teamId,
      "userId=" + userId,
    );
    throw new BadRequestError(decision.message);
  }

  e.next();
}, "team_borrowers");

onRecordUpdate(function (e) {
  var invariant = require(__hooks + "/lib/team-borrowers-invariant.js");
  var app = e.app || $app;
  var record = e.record;
  var original = record.original();
  var previousMembers =
    original && typeof original.getStringSlice === "function"
      ? original.getStringSlice("members") || []
      : [];
  var currentMembers = record.getStringSlice("members") || [];
  var added = invariant.newlyAddedMembers(previousMembers, currentMembers);

  for (var i = 0; i < added.length; i++) {
    var userId = added[i];
    var lines = app.findRecordsByFilter(
      "team_borrowers",
      "team = {:teamId} && user = {:userId}",
      "",
      999,
      0,
      { teamId: record.id, userId: userId },
    );
    for (var j = 0; j < lines.length; j++) {
      app.delete(lines[j]);
    }
    if (lines.length > 0) {
      console.log(
        "Team borrowers removed for newly added member",
        "teamId=" + record.id,
        "userId=" + userId,
        "count=" + String(lines.length),
      );
    }
  }

  e.next();
}, "teams");
