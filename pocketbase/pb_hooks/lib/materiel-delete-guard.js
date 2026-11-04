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
 * ES5 (var, pas d'arrow) : contrainte JSVM.
 */

var ACTIVE_STATUSES = ["asked", "accepted"];

/**
 * Le champ JSON `materiels` arrive du JSVM sous trois formes selon le
 * runtime : tableau d'items, chaîne JSON héritée de l'import, ou tableau
 * d'octets (`types.JSONRaw` exposé en `[]uint8` par goja — mesuré). Une
 * valeur illisible est traitée comme vide : mieux vaut laisser passer une
 * suppression que de bloquer sur une donnée d'affichage.
 *
 * @param {*} raw
 * @returns {Array}
 */
function parseMateriels(raw) {
  var value = raw;
  if (isByteArray(value)) value = decodeBytes(value);
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch (err) {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

/**
 * `types.JSONRaw` traverse le JSVM comme un `[]uint8` : chaque octet est un
 * nombre de la chaîne JSON. Un tableau d'ids numériques n'existe pas dans
 * `materiels` (objets ou chaînes), donc la discrimination est sûre.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isByteArray(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (var i = 0; i < value.length; i++) {
    if (typeof value[i] !== "number" || value[i] < 0 || value[i] > 255) {
      return false;
    }
  }
  return true;
}

/**
 * @param {Array<number>} bytes
 * @returns {string}
 */
function decodeBytes(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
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
