/**
 * Lecture d'un champ JSON de record PocketBase — helper partagé des hooks.
 *
 * Contrat JSVM (mesuré, précédent `join-event.pb.js`) : `record.get(champ)`
 * sur un champ JSON renvoie l'export Goja du `[]byte` brut (tableau
 * d'entiers `[91, 123, …]`), alors que `record.getString(champ)` renvoie le
 * texte JSON (UTF-8 correct). Toute lecture de champ JSON passe donc par
 * `getString` + `JSON.parse` — jamais par un décodage d'octets.
 *
 * Les wrappers `.pb.js` chargent ce module DANS le handler
 * (`require(__hooks + "/lib/json-field.js")`, jamais de require relatif —
 * les libs ne peuvent pas se charger entre elles sous JSVM/Vitest, cf.
 * `lib/account-deletion.js`) et passent les tableaux déjà parsés aux lib
 * pures, qui normalisent les valeurs simples (tableau, chaîne JSON,
 * null/absent) avec les mêmes replis.
 *
 * ES5 (var, pas d'arrow) : contrainte JSVM.
 */

/**
 * Parse une valeur brute de champ JSON en tableau.
 *
 * @param {*} raw texte JSON (forme `getString`), tableau déjà parsé
 *   (doubles de test, valeurs simples), ou null/absent
 * @returns {Array} le tableau parsé, ou `[]` sur texte vide, JSON invalide
 *   ou JSON non-tableau — jamais d'exception : un champ illisible vaut une
 *   liste vide, le décisionnaire tranche ensuite.
 */
function parseJsonArray(raw) {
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
 * Lit un champ JSON tableau d'un record via `getString` + `JSON.parse`.
 *
 * @param {{getString: function(string): string}} record record PocketBase
 *   (ou double exposant `getString`)
 * @param {string} field nom du champ JSON
 * @returns {Array}
 */
function readJsonArrayField(record, field) {
  if (!record || typeof record.getString !== "function") return [];
  return parseJsonArray(record.getString(field));
}

// CommonJS export
module.exports = {
  parseJsonArray: parseJsonArray,
  readJsonArrayField: readJsonArrayField,
};
