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
 *     `event_materiel` — membre d'une team liée à l'événement
 *     (`event.teams.members ?~` any-element, règle vivante depuis la
 *     migration `1796897051` ; le `~` du snapshot était un match-all sur
 *     la traversée multi), `guestUsers`, ou créateur de l'événement ;
 *   - `resolveClientToday` : le jour LOCAL du client (`clientToday`
 *     `YYYY-MM-DD` du payload) n'est accepté que dans la fenêtre ±1 jour
 *     du jour UTC serveur (borne de confiance : un mensonge ne gagne qu'un
 *     jour de bord) ; absent, invalide ou hors fenêtre → jour UTC serveur.
 *     La phase éditable se calcule sur ce jour résolu ;
 *   - `isLoanEditableForReduction` : réplique minimale des conditions
 *     `canEditItems` de `loan-lifecycle.ts` pour les champs du record
 *     (`status`, `startDate`, `endDate`, `returnedAt`) — demandé, statut
 *     vide (phase `asked` côté client), ou accepté avant/après le jour de
 *     début selon la phase, jamais un terminal ;
 *   - `applyReduction` : items mis à jour, retirés à 0, liste possiblement
 *     vide CONSERVÉE (statut inchangé — un prêt vidé reste modifiable) ;
 *   - `planProjectionUpdates` : plan des lignes `event_materiel` du prêt —
 *     allocation supprimée à 0 / quantité cible sinon, header auto-créé
 *     (loanId du prêt) supprimé seulement s'il ne reste plus AUCUNE
 *     allocation le référençant, conservé tel quel (loanId inchangé) sinon,
 *     header manuel intouché (sémantique partielle de
 *     `stageLoanProjection` côté client — pas le détachement de
 *     `stageLoanRemoval`, qui vise le retrait complet du prêt) ;
 *   - `collectPaged` : lecture paginée par batches avec offset des lignes
 *     de l'événement (patron `account-deletion-facts`), pour ne jamais
 *     tronquer au-delà d'une page de 999.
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
  pretIncoherent: "Ce prêt est incohérent : matériel en double.",
};

var PAGE_SIZE = 999;

var TERMINAL_STATUSES = [
  "completed",
  "canceled",
  "refused",
  "returned",
  "archived",
];

/**
 * Normalise la valeur du champ JSON `materiels` : le handler la lit via
 * `lib/json-field.js` (`getString` + `JSON.parse` — `record.get()` sur un
 * champ JSON renverrait les octets bruts), cette fonction accepte le tableau
 * déjà parsé comme la chaîne JSON. Non-tableau → `[]`.
 *
 * @param {*} raw
 * @returns {Array}
 */
function parseLoanItems(raw) {
  var value = raw;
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
    if (
      loanItem &&
      typeof loanItem.materielId === "string" &&
      loanItem.materielId
    ) {
      // Doublon dans les `materiels` STOCKÉS : refus explicite plutôt que
      // « le dernier gagne » en silence — le prêt est incohérent.
      if (
        Object.prototype.hasOwnProperty.call(currentById, loanItem.materielId)
      ) {
        return {
          ok: false,
          code: "materiel_doublon",
          message: MESSAGES.pretIncoherent,
        };
      }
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
 * `event_materiel` VIVANTE : `eventId.teams.members ?~ auth ||
 * eventId.guestUsers ~ auth || eventId.createdBy = auth`. Sur la traversée
 * multi `eventId.teams.members`, `?~` (any-element, migration
 * `1796897051`) dit « membre d'AU MOINS une team liée » — le `~` du
 * snapshot y était un match-all qui masquait l'événement aux membres
 * d'une seule équipe. Le `~` direct sur `guestUsers` reste un LIKE,
 * inchangé par cette migration.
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
 * Jour de référence de la phase éditable. Le client envoie son jour LOCAL
 * (`clientToday`) parce que les dates du prêt sont des jours calendaires
 * locaux côté client (`todayInputDate`) alors que le serveur ne connaît
 * que son jour UTC — sans cela, 1-2 h autour de minuit laissent réductible
 * un prêt déjà figé côté UI. Borne de confiance : le jour client n'est
 * accepté que dans la fenêtre ±1 jour du jour UTC serveur (un mensonge ne
 * gagne qu'un jour de bord) ; absent, invalide ou hors fenêtre → jour UTC
 * serveur (repli, pas un rejet de la requête).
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

/**
 * Lecture paginée complète par batches avec offset : appelle
 * `fetchPage(offset, limit)` jusqu'à une page incomplète (ou vide) et
 * concatène. Patron `lib/account-deletion-facts.js` — sans lui, au-delà
 * de la première page la réduction écrirait une projection partielle en
 * silence.
 *
 * @param {function(number, number): Array} fetchPage page à lire
 * @param {number} [pageSize] taille de page (défaut `PAGE_SIZE`)
 * @returns {Array}
 */
function collectPaged(fetchPage, pageSize) {
  var size =
    typeof pageSize === "number" &&
    isFinite(pageSize) &&
    Math.floor(pageSize) === pageSize &&
    pageSize > 0
      ? pageSize
      : PAGE_SIZE;
  var rows = [];
  var offset = 0;
  for (;;) {
    var page = fetchPage(offset, size);
    if (!page || !page.length) break;
    for (var i = 0; i < page.length; i++) rows.push(page[i]);
    if (page.length < size) break;
    offset += size;
  }
  return rows;
}

/**
 * Phase éditable pour une réduction, réplique minimale de `canEditItems`
 * (`loan-lifecycle.ts`) sur les seuls champs du record :
 *   - `asked` — et statut VIDE, que `getLoanPhase` classe aussi en phase
 *     `asked` (seuls `accepted` et les terminaux sortent du flux `asked`) :
 *     éditable ;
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

  if (status === "" || status === "asked") return true;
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
 *   quantity: number}>}}
 *   - allocation du prêt sur un materiel cible : supprimée à 0, quantité
 *     cible sinon ;
 *   - header auto-créé (`loanId` du prêt) d'une allocation supprimée :
 *     supprimé seulement s'il ne reste plus AUCUNE allocation le
 *     référençant ; s'il en reste, le header est CONSERVÉ TEL QUEL,
 *     `loanId` inchangé — sémantique partielle de `stageLoanProjection`
 *     côté client (le détachement serait celle du retrait complet de
 *     `stageLoanRemoval`) ; header manuel (`loanId` vide) jamais touché.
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
      // auto-créé vide ; une baisse partielle n'y touche pas.
      if (row.groupId) affectedHeaderIds[row.groupId] = true;
      deleteIds.push(row.id);
      deleted[row.id] = true;
    } else if (row.quantity !== target) {
      updates.push({ id: row.id, quantity: target });
    }
  }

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
    // Encore référencé : conservé tel quel (loanId inchangé, aucun
    // détachement) — seul un header sans aucun apport restant est supprimé.
    if (!referenced) deleteIds.push(header.id);
  }

  return { deleteIds: deleteIds, updates: updates };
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
  PAGE_SIZE: PAGE_SIZE,
  parseLoanItems: parseLoanItems,
  isTargetQuantity: isTargetQuantity,
  validateReduction: validateReduction,
  applyReduction: applyReduction,
  isEventParticipant: isEventParticipant,
  isValidDay: isValidDay,
  resolveClientToday: resolveClientToday,
  collectPaged: collectPaged,
  isLoanEditableForReduction: isLoanEditableForReduction,
  planProjectionUpdates: planProjectionUpdates,
  randomEntryId: randomEntryId,
};
