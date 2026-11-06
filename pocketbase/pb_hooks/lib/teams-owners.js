/**
 * Invariants d'autorisation de la collection `teams` (spec team-owners §2.2).
 *
 * Trois regles, verifiees a chaque create/update quel que soit l'appelant
 * (API ou `$app.save` interne) :
 *   1. owners ⊆ members — un owner est toujours membre ;
 *   2. une equipe avec des membres a au moins un owner ;
 *   3. le dernier owner ne peut pas disparaitre par un update (retrait ou
 *      retrogradation) : il faut designer un autre owner d'abord.
 *
 * Une equipe sans membre peut rester sans owner (equipe orpheline issue du
 * pipeline Appwrite → PB, cf. spec §2.2.2 et §3.2).
 *
 * Fonction pure, sans acces base. A charger DANS un handler JSVM via
 * `require(__hooks + "/lib/teams-owners.js")` : les handlers sont serialises
 * puis rejoues isolement, une fonction declaree au top-level d'un .pb.js y
 * serait indefinie.
 *
 * @param {Object} input
 * @param {string[]} input.owners          owners apres ecriture
 * @param {string[]} input.members         members apres ecriture
 * @param {string[]} input.previousOwners  owners avant ecriture ([] en create)
 * @param {boolean}  input.isCreate        true pour un create
 * @returns {{ ok: boolean, error?: string }}
 */
function validateTeamOwners(input) {
  var owners = Array.isArray(input.owners) ? input.owners : [];
  var members = Array.isArray(input.members) ? input.members : [];
  var previousOwners = Array.isArray(input.previousOwners)
    ? input.previousOwners
    : [];

  for (var i = 0; i < owners.length; i++) {
    if (members.indexOf(owners[i]) === -1) {
      return {
        ok: false,
        error:
          "Un owner doit etre membre de l'equipe (owner hors members refuse).",
      };
    }
  }

  if (!input.isCreate && previousOwners.length > 0 && owners.length === 0) {
    return {
      ok: false,
      error:
        "Impossible de retirer le dernier owner : designez un autre owner avant.",
    };
  }

  if (members.length > 0 && owners.length === 0) {
    return {
      ok: false,
      error: "Une equipe avec des membres doit avoir au moins un owner.",
    };
  }

  return { ok: true };
}

// CommonJS export
module.exports = {
  validateTeamOwners: validateTeamOwners,
};
