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
 * Lib autonome : la règle est la même que `lib/event-loan-reduce.js`
 * (`dayOf`, `isValidDay`, `resolveClientToday`) ; le test de parité compare
 * les deux modules sur les mêmes fixtures. Chargée par
 * `require(__hooks + "/lib/borrower-calendar.js")` dans les handlers.
 */

/**
 * Jour `YYYY-MM-DD` d'une valeur de champ date PocketBase — les 10 premiers
 * caractères, comparaison lexicale (miroir de `toInputDate` côté client).
 *
 * @param {*} value
 * @returns {string}
 */
function dayOf(value) {
  if (typeof value !== "string" || !value) return "";
  return value.slice(0, 10);
}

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
  dayOf: dayOf,
  isValidDay: isValidDay,
  resolveClientToday: resolveClientToday,
};
