/**
 * Invariant membre ≠ emprunteur d'équipe — logique pure, sans accès à `$app`.
 *
 * Aucune ligne `team_borrowers` ne peut exister pour un membre actuel de
 * l'équipe :
 *   - `decideBorrowerLine` : refuse la création ou la mise à jour d'une
 *     ligne dont l'utilisateur figure dans `teams.members` (hook modèle
 *     `team-borrowers-invariant.pb.js`) ;
 *   - `newlyAddedMembers` : utilisateurs entrés dans `teams.members` entre
 *     l'état original et l'état soumis d'un update de `teams` (comparaison
 *     `original().members`) — leurs lignes `team_borrowers` sont supprimées
 *     par le hook, sans toucher à leurs prêts existants.
 *
 * Un membre retiré de `teams.members` redevient un visiteur (ré-adhésion par
 * lien ou invitation) ; aucune ligne n'est créée par le retrait, puisqu'il
 * ne pouvait pas en porter pendant qu'il était membre.
 *
 * Chargé par `require(__hooks + "/lib/team-borrowers-invariant.js")` DANS le
 * handler : les handlers JSVM sont sérialisés puis rejoués isolément. Sans
 * état mutable. Style local `var`/function conservé par cohérence (goja
 * accepte l'ES2020 courant).
 */

var MESSAGES = {
  memberNotBorrower: "Un membre de l'équipe ne peut pas être emprunteur.",
  teamNotFound: "Équipe introuvable.",
};

/**
 * Utilisateurs nouvellement ajoutés entre deux états de `members`, dans
 * l'ordre du nouvel état, sans doublon.
 *
 * @param {string[]} previousMembers `original().members`
 * @param {string[]} currentMembers membres soumis
 * @returns {string[]}
 */
function newlyAddedMembers(previousMembers, currentMembers) {
  var previous = Array.isArray(previousMembers) ? previousMembers : [];
  var current = Array.isArray(currentMembers) ? currentMembers : [];
  var known = {};
  var i;
  for (i = 0; i < previous.length; i++) {
    if (typeof previous[i] === "string" && previous[i]) {
      known[previous[i]] = true;
    }
  }
  var added = [];
  for (i = 0; i < current.length; i++) {
    var userId = current[i];
    if (typeof userId !== "string" || !userId) continue;
    if (known[userId]) continue;
    known[userId] = true;
    added.push(userId);
  }
  return added;
}

/**
 * @param {{userId?: string, teamFound?: boolean, teamMembers?: string[]}} input
 * @returns {{ok: true} | {ok: false, message: string}}
 */
function decideBorrowerLine(input) {
  var facts = input || {};
  if (facts.teamFound === false) {
    return { ok: false, message: MESSAGES.teamNotFound };
  }
  var members = Array.isArray(facts.teamMembers) ? facts.teamMembers : [];
  var userId = typeof facts.userId === "string" ? facts.userId : "";
  if (userId && members.indexOf(userId) !== -1) {
    return { ok: false, message: MESSAGES.memberNotBorrower };
  }
  return { ok: true };
}

// CommonJS export
module.exports = {
  MESSAGES: MESSAGES,
  newlyAddedMembers: newlyAddedMembers,
  decideBorrowerLine: decideBorrowerLine,
};
