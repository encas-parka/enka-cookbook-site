/**
 * Disponibilité sur période du catalogue de l'équipe — logique pure, sans
 * accès à `$app`.
 *
 * Miroir exact des utilitaires clients de la réservation membre :
 *   - `loan-lifecycle.ts` : `getLoanEffectiveEndDay` (plus tardive de
 *     `endDate` et `expectedReturnDate`), `getLoanBlockingWindow` (fenêtre
 *     bloquante par statut, retour, échéance), `loanBlocksPeriod` ;
 *   - `materiel.utils.ts` : `calculateLoanedQuantityForPeriod` et la formule
 *     de `MaterielStore.getAvailableMaterielsForPeriod` :
 *     `available = max(0, quantity - quantités chevauchantes - repairQuantity)`.
 *
 * Les dates de prêt sont des jours calendaires (`YYYY-MM-DD`) stockés à
 * minuit UTC ; la comparaison porte sur les 10 premiers caractères. Le jour
 * de référence (`today`) est le jour résolu par `lib/borrower-calendar.js`
 * (`resolveClientToday`, borne ±1 jour du jour UTC serveur, repli serveur).
 *
 * Fenêtres bloquantes :
 *   - `canceled` / `refused` : aucun blocage ;
 *   - `returnedAt` renseigné : libère le jour du retour (`returnedAt` est un
 *     instant horodaté, lu sur son jour local ; dernier jour bloqué : la
 *     veille), rien si ce dernier jour précède `startDate` ;
 *   - `completed` / `returned` / `archived` sans `returnedAt` : aucun blocage ;
 *   - `asked` / `accepted` avec fin effective : bloquent jusqu'à cette fin ;
 *   - `accepted` sans fin ou échu non rendu (`fin < today`) : `unbounded`,
 *     bloque toute période après son début ;
 *   - `asked` sans fin : aucun blocage.
 *
 * Resultats identiques aux utilitaires clients sur les fixtures de parité
 * (`borrower-availability.test.ts`). Chargé par
 * `require(__hooks + "/lib/borrower-availability.js")` dans le handler.
 * Style local `var`/`function` conservé par cohérence (goja accepte l'ES2020).
 */

var CANCELED_STATUSES = { canceled: true, refused: true };
var RETURNED_STATUSES = { completed: true, returned: true, archived: true };

function hasStatus(map, value) {
  return typeof value === "string" && map[value] === true;
}

function text(value) {
  return typeof value === "string" ? value : "";
}

/**
 * Nombre fini, 0 pour toute valeur non numérique (mêmes replis que les
 * normalisations de projection).
 *
 * @param {*} value
 * @returns {number}
 */
function finiteNumber(value) {
  return typeof value === "number" && isFinite(value) ? value : 0;
}

function pad2(value) {
  return value < 10 ? "0" + value : String(value);
}

/**
 * Jour local `YYYY-MM-DD` d'un `Date` (sans passage UTC).
 *
 * @param {Date} date
 * @returns {string}
 */
function formatLocalDay(date) {
  return (
    date.getFullYear() +
    "-" +
    pad2(date.getMonth() + 1) +
    "-" +
    pad2(date.getDate())
  );
}

/**
 * Jour `YYYY-MM-DD` extrait d'une valeur date (miroir de `toInputDate`).
 *
 * @param {*} value
 * @returns {string}
 */
function toInputDate(value) {
  if (typeof value !== "string") return "";
  var match = /^\d{4}-\d{2}-\d{2}/.exec(value);
  return match ? match[0] : "";
}

function parseInputDay(day) {
  if (typeof day !== "string") return null;
  var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/**
 * Décale une journée calendaire locale (`YYYY-MM-DD`), sans passage UTC.
 *
 * @param {string} day
 * @param {number} delta
 * @returns {string}
 */
function addCalendarDays(day, delta) {
  var date = parseInputDay(day);
  if (!date) return day;
  date.setDate(date.getDate() + delta);
  return formatLocalDay(date);
}

/**
 * Normalise une journée de période : chaîne → extraction lexicale, `Date` →
 * journée locale (miroir de `toCalendarDay`).
 *
 * @param {string|Date} value
 * @returns {string}
 */
function toCalendarDay(value) {
  return typeof value === "string" ? toInputDate(value) : formatLocalDay(value);
}

/**
 * Journée locale d'un horodatage de retour (`returnedAt` est un instant,
 * contrairement aux dates sans heure) ; extraction lexicale de repli.
 *
 * @param {*} value
 * @returns {string}
 */
function returnedLocalDay(value) {
  if (!value) return "";
  var date = new Date(value);
  return isNaN(date.getTime()) ? toInputDate(value) : formatLocalDay(date);
}

/**
 * Fin effective d'un prêt : la plus tardive de `endDate` et
 * `expectedReturnDate` (une date annoncée ne raccourcit jamais la promesse).
 *
 * @param {{endDate?: *, expectedReturnDate?: *}} loan
 * @returns {string|null}
 */
function getLoanEffectiveEndDay(loan) {
  var source = loan && typeof loan === "object" ? loan : {};
  var end = toInputDate(source.endDate);
  var announced = toInputDate(source.expectedReturnDate);
  if (end && announced) return end >= announced ? end : announced;
  return announced || end || null;
}

/**
 * Fenêtre pendant laquelle un prêt occupe le matériel.
 *
 * @param {{status?: *, startDate?: *, endDate?: *,
 *   expectedReturnDate?: *, returnedAt?: *}} loan
 * @param {string} today jour de référence résolu (`YYYY-MM-DD`)
 * @returns {{kind: "none"} | {kind: "until", lastDay: string}
 *   | {kind: "unbounded"}}
 */
function getLoanBlockingWindow(loan, today) {
  var source = loan && typeof loan === "object" ? loan : {};
  var status = text(source.status);

  if (hasStatus(CANCELED_STATUSES, status)) return { kind: "none" };

  var start = toInputDate(source.startDate);
  if (!start) return { kind: "none" };

  var returned = returnedLocalDay(source.returnedAt);
  if (returned) {
    var lastDay = addCalendarDays(returned, -1);
    return lastDay >= start
      ? { kind: "until", lastDay: lastDay }
      : { kind: "none" };
  }

  if (hasStatus(RETURNED_STATUSES, status)) return { kind: "none" };
  if (status !== "asked" && status !== "accepted") return { kind: "none" };

  var end = getLoanEffectiveEndDay(source);
  if (!end) {
    return status === "accepted" ? { kind: "unbounded" } : { kind: "none" };
  }

  if (status === "asked") return { kind: "until", lastDay: end };

  var todayDay = text(today);
  return end < todayDay
    ? { kind: "unbounded" }
    : { kind: "until", lastDay: end };
}

/**
 * Le prêt occupe-t-il la période demandée ?
 *
 * @param {object} loan
 * @param {string} periodStart journée `YYYY-MM-DD`
 * @param {string} periodEnd journée `YYYY-MM-DD`
 * @param {string} today jour de référence résolu
 * @returns {boolean}
 */
function loanBlocksPeriod(loan, periodStart, periodEnd, today) {
  var blockingWindow = getLoanBlockingWindow(loan, today);
  if (blockingWindow.kind === "none") return false;

  var start = toInputDate(loan && loan.startDate);
  if (!start) return false;
  if (periodEnd < start) return false;
  if (blockingWindow.kind === "unbounded") return true;
  return periodStart <= blockingWindow.lastDay;
}

function parseArrayOrJson(raw) {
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
 * Quantité empruntée d'un matériel sur une période (somme des items des
 * prêts dont la fenêtre bloquante chevauche la période).
 *
 * @param {string} materielId
 * @param {Array<object>} loans faits des prêts relus frais
 * @param {string} periodStart journée `YYYY-MM-DD`
 * @param {string} periodEnd journée `YYYY-MM-DD`
 * @param {string} today jour de référence résolu
 * @param {string} [excludeLoanId] prêt à exclure du comptage
 * @returns {number}
 */
function calculateLoanedQuantityForPeriod(
  materielId,
  loans,
  periodStart,
  periodEnd,
  today,
  excludeLoanId,
) {
  var total = 0;
  var periodStartDay = toCalendarDay(periodStart);
  var periodEndDay = toCalendarDay(periodEnd);
  var list = Array.isArray(loans) ? loans : [];

  for (var i = 0; i < list.length; i++) {
    var loan = list[i];
    if (!loan || typeof loan !== "object") continue;
    if (excludeLoanId && loan.id === excludeLoanId) continue;
    if (!loanBlocksPeriod(loan, periodStartDay, periodEndDay, today)) {
      continue;
    }
    var items = parseArrayOrJson(loan.materiels);
    for (var j = 0; j < items.length; j++) {
      var item = items[j];
      if (!item || typeof item !== "object") continue;
      if (item.materielId !== materielId) continue;
      total += finiteNumber(item.quantity);
    }
  }
  return total;
}

/**
 * Catalogue disponible sur une période : chaque matériel de l'équipe à
 * `{id, name, available}` — `available = max(0, quantity - quantités
 * chevauchantes - repairQuantity)` — filtré à `available > 0`. Ne renvoie
 * jamais `quantity`, `repairQuantity` ni `type`.
 *
 * @param {Array<{id?: string, name?: *, quantity?: *, repairQuantity?: *}>}
 *   materiels
 * @param {Array<object>} loans
 * @param {string} periodStart
 * @param {string} periodEnd
 * @param {string} today
 * @param {string} [excludeLoanId] prêt à exclure du comptage (édition du
 *   prêt : sa propre réservation ne s'auto-bloque pas)
 * @returns {Array<{id: string, name: string, available: number}>}
 */
function computeCatalogueAvailability(
  materiels,
  loans,
  periodStart,
  periodEnd,
  today,
  excludeLoanId,
) {
  var list = Array.isArray(materiels) ? materiels : [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var materiel = list[i];
    if (
      !materiel ||
      typeof materiel !== "object" ||
      typeof materiel.id !== "string" ||
      !materiel.id
    ) {
      continue;
    }
    var loaned = calculateLoanedQuantityForPeriod(
      materiel.id,
      loans,
      periodStart,
      periodEnd,
      today,
      excludeLoanId,
    );
    var quantity = finiteNumber(materiel.quantity);
    var repair = finiteNumber(materiel.repairQuantity);
    var available = quantity - loaned - repair;
    if (available < 0) available = 0;
    if (available <= 0) continue;
    out.push({
      id: materiel.id,
      name: text(materiel.name),
      available: available,
    });
  }
  return out;
}

// CommonJS export
module.exports = {
  toInputDate: toInputDate,
  addCalendarDays: addCalendarDays,
  toCalendarDay: toCalendarDay,
  returnedLocalDay: returnedLocalDay,
  getLoanEffectiveEndDay: getLoanEffectiveEndDay,
  getLoanBlockingWindow: getLoanBlockingWindow,
  loanBlocksPeriod: loanBlocksPeriod,
  calculateLoanedQuantityForPeriod: calculateLoanedQuantityForPeriod,
  computeCatalogueAvailability: computeCatalogueAvailability,
};
