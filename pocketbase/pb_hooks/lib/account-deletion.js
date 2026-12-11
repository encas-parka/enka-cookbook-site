/**
 * Décision de suppression d'un compte — logique pure, sans accès à `$app`.
 *
 * Le hook `account-deletion.pb.js` collecte les faits (prêts et équipes qui
 * portent le compte), cette fonction tranche :
 *   - un prêt actif (`asked`/`accepted`, cf. `ACTIVE_STATUSES` de
 *     `lib/materiel-delete-guard.js`) dont le compte est responsable ou
 *     emprunteur → refus métier ;
 *   - un dernier owner sans successeur, dans une équipe qui garde d'autres
 *     membres → refus (le parcours désigne un successeur par une écriture
 *     normale sur `teams`, le hook revérifie) ;
 *   - une équipe dont le compte est le seul membre → suppression de l'équipe
 *     (la cascade `teams` existante s'applique) ;
 *   - sinon les équipes sont re-sauvées sans le compte (`owners` et `members`),
 *     ce qui bumpe `updated` et déclenche `team_left` pour les membres restants.
 *
 * `activeStatuses` est fourni par l'appelant, qui le lit dans
 * `lib/materiel-delete-guard.js` : source de vérité unique de « prêt actif ».
 * Ce module ne le `require()` pas lui-même : un require relatif top-level
 * casserait son import sous Vitest (projet `type: module`, Node traite le
 * `.js` requis comme ESM) — en JSVM réel il fonctionnerait. Il doit rester
 * importable tel quel par le test unitaire ; l'appelant injecte le fait.
 *
 * Chargé par `require(__hooks + "/lib/account-deletion.js")` DANS le handler :
 * les handlers JSVM sont sérialisés puis rejoués isolément. Sans état mutable.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

/**
 * Libellé lisible d'un prêt : nom d'événement, sinon responsable, sinon id.
 *
 * @param {object} loan { id, eventName, responsibleName }
 * @returns {string}
 */
function loanLabel(loan) {
  return loan.eventName || loan.responsibleName || loan.id;
}

/**
 * Libellé lisible d'une équipe : son nom, sinon son id. La route d'audit et
 * `decideAccountDeletion` partagent ce choix d'affichage.
 *
 * @param {object} team { id, name }
 * @returns {string}
 */
function teamLabel(team) {
  return team.name || team.id;
}

/**
 * Tableau d'ids sans une valeur (nouveau tableau, l'entrée n'est pas mutée).
 *
 * @param {string[]} ids
 * @param {string} value
 * @returns {string[]}
 */
function withoutId(ids, value) {
  var out = [];
  for (var i = 0; i < ids.length; i++) {
    if (ids[i] !== value) out.push(ids[i]);
  }
  return out;
}

/**
 * @param {object} input
 * @param {string} input.userId id du compte supprimé
 * @param {Array<{id: string, status: string, responsibleId: string,
 *   borrowerUser: string, eventName: string, responsibleName: string}>} input.loans
 *   prêts qui portent le compte (le handler peut pré-filtrer, la fonction
 *   reste seule juge du statut)
 * @param {Array<{id: string, name: string, owners: string[],
 *   members: string[]}>} input.teams équipes qui portent le compte
 * @param {string[]} input.activeStatuses statuts de prêt actif
 * @returns {{action: "refuse", blockers: Array<{kind: string, id: string, label: string}>,
 *   teamDeletes: string[]}
 *   | {action: "proceed", teamDeletes: string[],
 *      teamUpdates: Array<{id: string, owners: string[], members: string[]}>}}
 */
function decideAccountDeletion(input) {
  var userId = input.userId;
  var loans = input.loans || [];
  var teams = input.teams || [];
  var activeStatuses = input.activeStatuses;

  if (!Array.isArray(activeStatuses)) {
    throw new Error(
      "decideAccountDeletion: activeStatuses requis (ACTIVE_STATUSES de lib/materiel-delete-guard.js)",
    );
  }

  var blockers = [];

  // 1. Prêt actif dont le compte est responsable OU emprunteur.
  for (var i = 0; i < loans.length; i++) {
    var loan = loans[i];
    if (activeStatuses.indexOf(loan.status) === -1) continue;
    if (loan.responsibleId === userId || loan.borrowerUser === userId) {
      blockers.push({
        kind: "active_loan",
        id: loan.id,
        label: loanLabel(loan),
      });
    }
  }

  var teamDeletes = [];
  var teamUpdates = [];

  for (var j = 0; j < teams.length; j++) {
    var team = teams[j];
    var owners = team.owners || [];
    var members = team.members || [];
    var isOwner = owners.indexOf(userId) !== -1;
    var isMember = members.indexOf(userId) !== -1;

    // Équipe qui ne porte pas le compte : rien à faire (pas de save inutile,
    // le hook reste idempotent au second passage).
    if (!isOwner && !isMember) continue;

    // 2. Dernier owner : successeur requis, sauf équipe à membre unique.
    if (isOwner && owners.length === 1) {
      if (members.length === 1) {
        teamDeletes.push(team.id);
      } else {
        blockers.push({
          kind: "team_without_successor",
          id: team.id,
          label: teamLabel(team),
        });
      }
      continue;
    }

    // 3. Re-sauvegarde sans le compte (owners ⊆ members conservé).
    var updatedOwners = withoutId(owners, userId);
    var updatedMembers = withoutId(members, userId);

    // 4. Plus aucun membre : l'équipe n'a pas de sens, on la supprime.
    if (updatedMembers.length === 0) {
      teamDeletes.push(team.id);
      continue;
    }

    teamUpdates.push({
      id: team.id,
      owners: updatedOwners,
      members: updatedMembers,
    });
  }

  if (blockers.length > 0) {
    // `teamDeletes` accompagne aussi le refus : l'audit peut annoncer les
    // équipes qui partiront une fois les bloqueurs résolus (contrat du lot 2).
    return {
      action: "refuse",
      blockers: blockers,
      teamDeletes: teamDeletes,
    };
  }

  return {
    action: "proceed",
    teamDeletes: teamDeletes,
    teamUpdates: teamUpdates,
  };
}

// CommonJS export
module.exports = {
  decideAccountDeletion: decideAccountDeletion,
  loanLabel: loanLabel,
  teamLabel: teamLabel,
};
