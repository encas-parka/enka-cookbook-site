/**
 * Jour calendaire de référence des routes emprunteur — logique pure, sans
 * accès à `$app`.
 *
 * Les dates de prêt sont des jours calendaires locaux côté client
 * (`YYYY-MM-DD`), stockés à minuit UTC ; le serveur ne connaît que son jour
 * UTC. Le jour local déclaré par le client (`clientToday`) n'est accepté que
 * dans la fenêtre ±1 jour du jour UTC serveur (borne de confiance : un
 * mensonge ne gagne qu'un jour de bord) ; absent, invalide ou hors fenêtre →
 * jour UTC serveur (repli, jamais un rejet).
 *
 * `parseValidDay` est l'analyse unique des dates soumises et stockées,
 * injectée comme fait obligatoire dans les décisions de création et d'édition
 * emprunteur (`lib/borrower-loan-create.js`, `lib/borrower-loan-edit.js`) :
 * `YYYY-MM-DD` ou le même jour à minuit UTC normalisé par PocketBase
 * (` 00:00:00.000Z` ou `T00:00:00.000Z`), jour calendaire réel exigé
 * (`2026-02-30` refusé), jamais `Date.parse` ; toute autre forme → chaîne vide.
 *
 * Lib autonome, importable telle quelle par Vitest (CommonJS, sans `require`
 * inter-libs) : la règle `isValidDay`/`resolveClientToday` est la même que
 * `lib/event-loan-reduce.js` ; le test de parité compare les deux modules sur
 * les mêmes fixtures. Chargée par `require(__hooks + "/lib/borrower-calendar.js")`
 * dans les handlers.
 */

/**
 * Jour `YYYY-MM-DD` calendairement valide (mois/jour réels, `2026-02-30`
 * refusé) — jamais de `Date.parse` laxiste sur la confiance client.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isValidDay(value) {
  if (typeof value !== "string") return false;
  var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  var year = Number(match[1]);
  var month = Number(match[2]);
  var day = Number(match[3]);
  var parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Jour `YYYY-MM-DD` calendairement valide d'une date soumise ou stockée :
 * accepte `YYYY-MM-DD` et la forme normalisée PocketBase à minuit UTC
 * (`YYYY-MM-DD 00:00:00.000Z` ou `YYYY-MM-DDTHH:MM:SS.sssZ` à minuit).
 * Jour inexistant (`2026-02-30`), heure non minuit, forme non zéro-paddée ou
 * non-chaîne → chaîne vide (jamais `Date.parse`).
 *
 * @param {*} value
 * @returns {string}
 */
function parseValidDay(value) {
  if (typeof value !== "string") return "";
  var match =
    /^(\d{4}-\d{2}-\d{2})(?: (?:00:00:00\.000Z)|T00:00:00\.000Z)?$/.exec(value);
  if (!match) return "";
  return isValidDay(match[1]) ? match[1] : "";
}

/**
 * @param {string} day `YYYY-MM-DD` valide
 * @returns {number} numéro de jour absolu (différences en jours entiers)
 */
function dayNumber(day) {
  var parts = day.split("-");
  return (
    Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) /
    86400000
  );
}

/**
 * Jour de référence : le jour local du client (`clientToday`, `YYYY-MM-DD`)
 * est accepté seulement dans ±1 jour du jour UTC serveur ; sinon repli sur
 * le jour UTC serveur.
 *
 * @param {*} clientToday jour local déclaré par le client (`YYYY-MM-DD`)
 * @param {string} serverToday jour UTC serveur (`YYYY-MM-DD`)
 * @returns {string} le jour résolu, toujours `serverToday` si la confiance échoue
 */
function resolveClientToday(clientToday, serverToday) {
  if (!isValidDay(serverToday)) return serverToday || "";
  if (!isValidDay(clientToday)) return serverToday;
  var diff = dayNumber(clientToday) - dayNumber(serverToday);
  if (diff < 0) diff = -diff;
  return diff <= 1 ? clientToday : serverToday;
}

// CommonJS export
module.exports = {
  parseValidDay: parseValidDay,
  isValidDay: isValidDay,
  resolveClientToday: resolveClientToday,
};
