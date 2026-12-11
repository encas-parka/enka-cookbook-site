/**
 * Décision de suppression d'un matériel — logique pure, sans accès à `$app`.
 *
 * Le hook `materiel-delete-guard.pb.js` collecte les faits (prêts et enfants
 * `storeIn`), cette fonction tranche :
 *   - un prêt actif (`asked`/`accepted`) dont le JSON `materiels` contient
 *     l'id → refus métier (le JSON n'est pas traversable en filtre serveur,
 *     le balayage se fait ici) ;
 *   - des enfants `storeIn` → détachement (feature rangement inexistante) ;
 *   - tout prêt terminé/refusé/annulé → laisse passer (la trace vit dans le
 *     JSON du prêt, ADR 0010).
 *
 * Chargé par `require(__hooks + "/lib/materiel-delete-guard.js")` DANS le
 * handler : les handlers JSVM sont sérialisés puis rejoués isolément.
 * Sans état mutable (registre CommonJS partagé entre les runtimes).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

var ACTIVE_STATUSES = ["asked", "accepted"];

/**
 * Normalise la valeur du champ JSON `materiels` : le handler la lit via
 * `lib/json-field.js` (`getString` + `JSON.parse` — `record.get()` sur un
 * champ JSON renverrait les octets bruts), cette fonction accepte le tableau
 * déjà parsé comme la chaîne JSON héritée de l'import. Une valeur illisible
 * est traitée comme vide : mieux vaut laisser passer une suppression que de
 * bloquer sur une donnée d'affichage.
 *
 * @param {*} raw
 * @returns {Array}
 */
function parseMateriels(raw) {
  var value = raw;
  if (typeof value === "string") {
    if (!value) return [];
    try {
      value = JSON.parse(value);
    } catch (err) {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

/**
 * Le prêt porte-t-il ce matériel ? Accepte les items objets
 * (`materielId`) et les ids bruts (forme historique).
 *
 * @param {object} loan { id, status, materiels }
 * @param {string} materielId
 * @returns {boolean}
 */
function loanReferencesMateriel(loan, materielId) {
  var items = parseMateriels(loan.materiels);
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (typeof item === "string" && item === materielId) return true;
    if (item && typeof item === "object" && item.materielId === materielId) {
      return true;
    }
  }
  return false;
}

/**
 * @param {object} input
 * @param {Array<{id: string, status: string, materiels: *}>} input.loans
 *   prêts à examiner (le handler peut pré-filtrer les statuts, la fonction
 *   reste seule juge)
 * @param {Array<{id: string}>} input.children matériels dont `storeIn` pointe
 *   vers le matériel supprimé
 * @returns {{action: "refuse", loanId: string}
 *   | {action: "detach", childIds: string[]}
 *   | {action: "pass"}}
 */
function decideMaterielDelete(input) {
  var loans = (input && input.loans) || [];
  for (var i = 0; i < loans.length; i++) {
    var loan = loans[i];
    if (ACTIVE_STATUSES.indexOf(loan.status) === -1) continue;
    if (loanReferencesMateriel(loan, input.materielId)) {
      return { action: "refuse", loanId: loan.id };
    }
  }

  var children = (input && input.children) || [];
  var childIds = [];
  for (var j = 0; j < children.length; j++) {
    childIds.push(children[j].id);
  }
  if (childIds.length > 0) return { action: "detach", childIds: childIds };

  return { action: "pass" };
}

// CommonJS export
module.exports = {
  ACTIVE_STATUSES: ACTIVE_STATUSES,
  parseMateriels: parseMateriels,
  loanReferencesMateriel: loanReferencesMateriel,
  decideMaterielDelete: decideMaterielDelete,
};
