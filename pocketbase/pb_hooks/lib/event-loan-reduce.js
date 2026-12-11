/**
 * Route `POST /api/enka/event-loan-reduce` — logique pure, sans `$app`.
 *
 * Un participant d'un événement peut RÉDUIRE (jamais augmenter) les items
 * d'un prêt d'une autre équipe lié à cet événement. Le handler
 * (`event-loan-reduce.pb.js`) collecte les faits frais et délègue ici :
 *   - `validateReduction` : payload borné contre les items actuels du prêt —
 *     quantité cible entière ≥ 0, materiel présent dans le prêt, jamais de
 *     hausse (égalité = no-op accepté, rejeu idempotent) ;
 *   - `isEventParticipant` : réplique exacte du prédicat d'écriture de
 *     `event_materiel` (snapshot `1796832300`) — membre d'une team liée à
 *     l'événement (`event.teams.members`), `guestUsers`, ou créateur de
 *     l'événement ;
 *   - `isLoanEditableForReduction` : réplique minimale des conditions
 *     `canEditItems` de `loan-lifecycle.ts` pour les champs du record
 *     (`status`, `startDate`, `endDate`, `returnedAt`) — demandé ou accepté
 *     avant/après le jour de début selon la phase, jamais un terminal ;
 *   - `applyReduction` : items mis à jour, retirés à 0, liste possiblement
 *     vide CONSERVÉE (statut inchangé — un prêt vidé reste modifiable) ;
 *   - `planProjectionUpdates` : plan des lignes `event_materiel` du prêt —
 *     allocation supprimée à 0 / quantité cible sinon, header auto-créé
 *     (loanId du prêt) supprimé s'il ne reste aucun apport, détaché
 *     (`loanId` vidé) s'il reste des apports, header manuel intouché
 *     (réplique des règles de `stageLoanRemoval` côté client).
 *
 * Chargé par `require(__hooks + "/lib/event-loan-reduce.js")` DANS le
 * handler : les handlers JSVM sont sérialisés puis rejoués isolément.
 *
 * ES5 (var, pas d'arrow) : contrainte JSVM.
 */

var MESSAGES = {
  itemsVides: "Aucun matériel à réduire.",
  payloadInvalide: "Quantités invalides pour la réduction.",
  materielInconnu: "Ce matériel ne fait pas partie de ce prêt.",
  hausseInterdite: "Réduction seule : la quantité ne peut pas augmenter.",
  pretNonModifiable: "Ce prêt n'est plus modifiable depuis l'événement.",
};

var TERMINAL_STATUSES = [
  "completed",
  "canceled",
  "refused",
  "returned",
  "archived",
];

/**
 * Le champ JSON `materiels` arrive du JSVM comme pour `modifications`
 * (tableau, chaîne JSON, ou octets `[]uint8`). Non-tableau → `[]`.
 *
 * @param {*} raw
 * @returns {Array}
 */
function parseLoanItems(raw) {
  var value = raw;
  if (isByteArray(value)) value = decodeBytes(value);
  if (typeof value === "string") {
    if (!value) return [];
    try {
      value = JSON.parse(value);
    } catch (err) {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  var out = [];
  for (var i = 0; i < value.length; i++) {
    var item = value[i];
    if (item && typeof item === "object") out.push(item);
  }
  return out;
}

function isByteArray(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (var i = 0; i < value.length; i++) {
    if (typeof value[i] !== "number" || value[i] < 0 || value[i] > 255) {
      return false;
    }
  }
  return true;
}

function decodeBytes(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * `@return {boolean}` quantité cible recevable : nombre entier ≥ 0.
 * @param {*} value
 */
function isTargetQuantity(value) {
  return (
    typeof value === "number" &&
    isFinite(value) &&
    Math.floor(value) === value &&
    value >= 0
  );
}

/**
 * Valide le payload contre les items actuels du prêt.
 *
 * @param {*} items payload `items` (attendu : tableau non vide)
 * @param {Array} loanItems items actuels du prêt (`materielId`, `quantity`)
 * @returns {{ok: true, targets: Array<{materielId: string, quantity: number,
 *   currentQuantity: number}>, changed: boolean}
 *   | {ok: false, code: string, message: string}}
 *   `changed` est faux quand toutes les cibles égalent l'existant (rejeu).
 */
function validateReduction(items, loanItems) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, code: "items_vides", message: MESSAGES.itemsVides };
  }

  var currentById = {};
  var i;
  var loanItem;
  for (i = 0; i < loanItems.length; i++) {
    loanItem = loanItems[i];
    if (loanItem && typeof loanItem.materielId === "string") {
      currentById[loanItem.materielId] = loanItem.quantity;
    }
  }

  var targets = [];
  var seen = {};
  var changed = false;
  for (i = 0; i < items.length; i++) {
    var item = items[i];
    var materielId =
      item && typeof item.materielId === "string" ? item.materielId : "";
    var quantity = item ? item.quantity : undefined;
    if (!materielId || !isTargetQuantity(quantity) || seen[materielId]) {
      return {
        ok: false,
        code: "payload_invalide",
        message: MESSAGES.payloadInvalide,
      };
    }
    seen[materielId] = true;
    if (!Object.prototype.hasOwnProperty.call(currentById, materielId)) {
      return {
        ok: false,
        code: "materiel_inconnu",
        message: MESSAGES.materielInconnu,
      };
    }
    var current = currentById[materielId];
    if (quantity > current) {
      return {
        ok: false,
        code: "hausse_interdite",
        message: MESSAGES.hausseInterdite,
      };
    }
    if (quantity !== current) changed = true;
    targets.push({
      materielId: materielId,
      quantity: quantity,
      currentQuantity: current,
    });
  }
  return { ok: true, targets: targets, changed: changed };
}

/**
 * Applique les cibles validées aux items du prêt : quantité cible, retrait
 * à 0, autres champs de l'item préservés. La liste peut devenir vide — le
 * prêt est conservé tel quel (le handler ne touche jamais au statut).
 *
 * @param {Array} loanItems
 * @param {Array<{materielId: string, quantity: number}>} targets
 * @returns {Array}
 */
function applyReduction(loanItems, targets) {
  var byId = {};
  var i;
  for (i = 0; i < targets.length; i++) {
    byId[targets[i].materielId] = targets[i].quantity;
  }
  var out = [];
  for (i = 0; i < loanItems.length; i++) {
    var item = loanItems[i];
    if (!Object.prototype.hasOwnProperty.call(byId, item.materielId)) {
      out.push(item);
      continue;
    }
    var quantity = byId[item.materielId];
    if (quantity === 0) continue;
    var copy = {};
    for (var key in item) copy[key] = item[key];
    copy.quantity = quantity;
    out.push(copy);
  }
  return out;
}

/**
 * Prédicat participant — réplique exacte de la règle d'écriture
 * `event_materiel` du snapshot : `eventId.teams.members ~ auth ||
 * eventId.guestUsers ~ auth || eventId.createdBy = auth`.
 *
 * @param {{userId: string, createdBy: string, guestUsers: string[],
 *   teamsMembers: string[][]}} facts `teamsMembers` = un tableau de membres
 *   par team liée à l'événement (résolu par le handler).
 * @returns {boolean}
 */
function isEventParticipant(facts) {
  if (!facts || !facts.userId) return false;
  if (facts.createdBy && facts.createdBy === facts.userId) return true;
  var guests = facts.guestUsers || [];
  var i;
  var j;
  for (i = 0; i < guests.length; i++) {
    if (guests[i] === facts.userId) return true;
  }
  var teamsMembers = facts.teamsMembers || [];
  for (i = 0; i < teamsMembers.length; i++) {
    var members = teamsMembers[i] || [];
    for (j = 0; j < members.length; j++) {
      if (members[j] === facts.userId) return true;
    }
  }
  return false;
}

/**
 * Jour `YYYY-MM-DD` d'une valeur PB (date ou datetime) — comparaison
 * lexicale, comme les `toInputDate` côté client.
 *
 * @param {*} value
 * @returns {string}
 */
function dayOf(value) {
  if (typeof value !== "string" || !value) return "";
  return value.slice(0, 10);
}

/**
 * Phase éditable pour une réduction, réplique minimale de `canEditItems`
 * (`loan-lifecycle.ts`) sur les seuls champs du record :
 *   - `asked` : éditable (phase en attente) ;
 *   - `accepted` sans début : éditable tant que la promesse n'est pas échue ;
 *   - `accepted` à venir (`startDate > today`) : éditable ;
 *   - `accepted` le jour de début (non échu) : éditable ;
 *   - tout le reste (démarré avant aujourd'hui, échu, terminal, `returnedAt`
 *     posé, statut inconnu/absent) : refusé.
 *
 * @param {{status: string, startDate: string, endDate: string,
 *   returnedAt: string}} loan
 * @param {string} today `YYYY-MM-DD`
 * @returns {boolean}
 */
function isLoanEditableForReduction(loan, today) {
  if (!loan || !today) return false;
  if (loan.returnedAt) return false;
  var status = loan.status || "";
  if (TERMINAL_STATUSES.indexOf(status) !== -1) return false;

  var start = dayOf(loan.startDate);
  var promiseEnd = dayOf(loan.endDate);

  if (status === "asked") return true;
  if (status !== "accepted") return false;

  if (!start) {
    // Accepté sans date de début : réparable tant que la fin ne l'a pas
    // rendu échu (miroir du `missingStart` client).
    return !(promiseEnd && today > promiseEnd);
  }
  if (start > today) return true;
  if (start === today) return !(promiseEnd && today > promiseEnd);
  return false;
}

/**
 * Plan des écritures `event_materiel` pour une réduction validée.
 *
 * @param {Array<{id: string, loanId: string, groupId: string,
 *   sourceMaterielId: string, quantity: number}>} rows toutes les lignes de
 *   l'événement (le handler scope par `eventId`)
 * @param {string} loanId prêt réduit
 * @param {Array<{materielId: string, quantity: number}>} targets
 * @returns {{deleteIds: string[], updates: Array<{id: string,
 *   quantity: number}>, detachIds: string[]}}
 *   - allocation du prêt sur un materiel cible : supprimée à 0, quantité
 *     cible sinon ;
 *   - header auto-créé (`loanId` du prêt) d'une allocation touchée : supprimé
 *     s'il ne reste aucun apport le référençant, détaché (`loanId` vidé)
 *     sinon ; header manuel (`loanId` vide) jamais touché.
 */
function planProjectionUpdates(rows, loanId, targets) {
  var targetById = {};
  var i;
  for (i = 0; i < targets.length; i++) {
    targetById[targets[i].materielId] = targets[i].quantity;
  }

  var deleteIds = [];
  var updates = [];
  var deleted = {};
  var affectedHeaderIds = {};
  for (i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (!row.groupId || row.loanId !== loanId) continue;
    if (
      !Object.prototype.hasOwnProperty.call(targetById, row.sourceMaterielId)
    ) {
      continue;
    }
    var target = targetById[row.sourceMaterielId];
    if (target === 0) {
      // Seules les suppressions d'allocations peuvent laisser un header
      // auto-créé vide ou à détacher ; une baisse partielle n'y touche pas.
      if (row.groupId) affectedHeaderIds[row.groupId] = true;
      deleteIds.push(row.id);
      deleted[row.id] = true;
    } else if (row.quantity !== target) {
      updates.push({ id: row.id, quantity: target });
    }
  }

  var detachIds = [];
  for (i = 0; i < rows.length; i++) {
    var header = rows[i];
    if (header.groupId || header.loanId !== loanId) continue;
    if (!affectedHeaderIds[header.id]) continue;
    var referenced = false;
    for (var j = 0; j < rows.length; j++) {
      var other = rows[j];
      if (other.groupId === header.id && !deleted[other.id]) {
        referenced = true;
        break;
      }
    }
    if (referenced) detachIds.push(header.id);
    else deleteIds.push(header.id);
  }

  return { deleteIds: deleteIds, updates: updates, detachIds: detachIds };
}

/**
 * entryId de journal au format PB (15 caractères `[a-z0-9]`), comme les ids
 * posés par le client (`newPbId`). `random` injecté pour les tests.
 *
 * @param {function(): number} random source dans [0, 1)
 * @returns {string}
 */
function randomEntryId(random) {
  var alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  var out = "";
  for (var i = 0; i < 15; i++) {
    var index = Math.floor(random() * alphabet.length);
    if (index < 0) index = 0;
    if (index >= alphabet.length) index = alphabet.length - 1;
    out += alphabet.charAt(index);
  }
  return out;
}

// CommonJS export
module.exports = {
  MESSAGES: MESSAGES,
  TERMINAL_STATUSES: TERMINAL_STATUSES,
  parseLoanItems: parseLoanItems,
  isTargetQuantity: isTargetQuantity,
  validateReduction: validateReduction,
  applyReduction: applyReduction,
  isEventParticipant: isEventParticipant,
  isLoanEditableForReduction: isLoanEditableForReduction,
  planProjectionUpdates: planProjectionUpdates,
  randomEntryId: randomEntryId,
};
