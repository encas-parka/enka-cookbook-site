/**
 * Édition et annulation d'un prêt par un Emprunteur d'équipe — logique pure,
 * sans accès à `$app`.
 *
 * Les routes `borrower-loan-update` et `borrower-loan-cancel` relisent le prêt
 * frais dans leur transaction, résolvent la ligne `team_borrowers` du couple
 * `(loan.ownerId, appelant)` et délèguent ici :
 *   - `validateUpdatePayload` / `validateCancelPayload` : `loanId` et `entryId`
 *     requis, champs d'identité ou d'état refusés à l'édition ; `eventId`
 *     accepté (chaîne, vide/`null` = détachement) ;
 *   - `getBorrowerLoanEditPolicy` : fenêtre d'édition de l'emprunteur, alignée
 *     sur la politique membre avant/au jour de début et restreinte à
 *     `asked` + `accepted` (`canEditEvent` = `reservationEditable` de
 *     `getLoanEditPolicy` côté SPA) :
 *       • `asked` → dates, items, note et événement éditables, annulation
 *         possible ;
 *       • `accepted` avant le jour de début → idem ;
 *       • `accepted` le jour de début → `endDate` et `materiels` seuls,
 *         annulation encore possible ;
 *       • `accepted` après le jour de début, terminal ou retourné → aucun
 *         champ éditable, annulation impossible ;
 *   - `canCancelLoan` : annulation active (`asked` ou `accepted` jusqu'au jour
 *     de début inclus) et révoquée (`accepted` seulement, même fenêtre) ;
 *   - `decideBorrowerLoanUpdate` : idempotence par `entryId` conditionnée à
 *     l'état et à la fenêtre, validation alignée sur la création : dates
 *     calendaires analysées par `parseValidDay` injecté depuis
 *     `lib/borrower-calendar.js`, avec `startDate < endDate`, items validés
 *     par `validateLoanItems` injecté depuis `lib/borrower-loan-validation.js`
 *     (contrat unique avec la création : uniques du catalogue frais, quantité
 *     entière bornée au stock exploitable, nom d'item écrasé par le catalogue
 *     courant), note chaîne (non-chaîne refusée `invalidNotes`) ≤ 500 points
 *     de code, lien d'événement : un `eventId` inchangé n'est jamais revalidé
 *     ni refusé ; un `eventId` changé exige `policy.canEditEvent`, et s'il est
 *     non vide un événement existant, non `canceled`/`archive`, non passé au
 *     jour résolu `today`, appelant participant (`isEventParticipant` injecté) ;
 *     `eventName` toujours forcé depuis l'événement serveur (vide
 *     au détachement) ; plafond de 5 demandes `asked` du couple en excluant le
 *     prêt courant ; entrée `amended` fusionnée par la lib de traçabilité avec
 *     l'acteur de session ;
 *   - `decideBorrowerLoanCancel` : idempotence `entryId` + statut `canceled`,
 *     prêt terminal sans `entryId` refusé « Prêt déjà clos. », passage
 *     `canceled` avec tampon de clôture (`decideLoanClosure` et `closureFields`
 *     injectés de `lib/materiel-loan-trace.js`), entrée `amended` fusionnée ;
 *     aucune projection d'événement ;
 *   - `validateReturnPayload` / `decideBorrowerLoanReturn` : déclaration de
 *     retour (`lostQuantity`/`brokenQuantity` par item du prêt, note ≤ 500),
 *     réglage `allowBorrowerReturn` requis, prêt `accepted` seulement,
 *     idempotence `entryId` + statut `completed`, plan de stock relatif
 *     (refus perte > stock frais, `quantity -= lost`, `repairQuantity +=
 *     broken`) et clôture `completed` tamponnée (`closureFields` injecté) avec
 *     journal `amended`.
 *
 * `readEntries` filtre les éléments non-objets comme
 * `materiel-loan-trace.js::parseModifications` (parité testée).
 *
 * Fonctions pures : faits frais, `parseValidDay` (`lib/borrower-calendar.js`),
 * `validateLoanItems` (`lib/borrower-loan-validation.js`) et helpers de la lib
 * de traçabilité injectés par le handler (ou les tests).
 * Style local `var`/function conservé par cohérence (goja accepte l'ES2020
 * courant).
 */

var FORBIDDEN_MESSAGE = "Accès emprunteur requis.";

var TERMINAL_STATUSES = [
  "completed",
  "canceled",
  "refused",
  "returned",
  "archived",
];

var FORBIDDEN_FIELDS = ["ownerId", "status", "borrowerUser", "responsibleId"];

var EDIT_FIELDS = ["startDate", "endDate", "materiels", "notes", "eventId"];

var MAX_ASKED_PER_BORROWER = 5;
var NOTES_MAX_LENGTH = 500;
var ENTRY_ID_MAX_LENGTH = 64;

var MESSAGES = {
  forbidden: FORBIDDEN_MESSAGE,
  loanIdRequired: "Prêt requis.",
  entryIdRequired: "Identifiant de geste requis.",
  forbiddenField: "Champ non modifiable par l'emprunteur : {{field}}.",
  loanNotFound: "Prêt introuvable.",
  eventNotFound: "Événement introuvable.",
  eventNotAvailable: "Événement non réservable.",
  eventPast: "Événement passé.",
  eventNotParticipant: "Vous ne participez pas à cet événement.",
  invalidEvent: "Événement invalide.",
  alreadyClosed: "Prêt déjà clos.",
  notEditable: "Ce prêt n'est plus modifiable.",
  notCancelable: "Ce prêt ne peut plus être annulé.",
  fieldNotEditable: "Champ non modifiable à cette étape : {{field}}.",
  noField: "Aucune modification à enregistrer.",
  entryAlreadyUsed: "Ce geste a déjà été enregistré dans un autre état.",
  invalidDate: "Date de début ou de fin invalide.",
  invalidDateOrder: "La date de fin doit être postérieure à la date de début.",
  notesTooLong: "Note trop longue (500 caractères maximum).",
  invalidNotes: "Note invalide.",
  askedCapReached:
    "Limite de 5 demandes d'emprunt en attente atteinte pour cette équipe.",
  returnDisabled: "Réglage de retour emprunteur désactivé pour cette équipe.",
  notReturnable: "Ce prêt ne peut pas être retourné.",
  invalidReturnDeclaration: "Déclaration de retour invalide.",
  duplicateReturnItem: "Matériel en double dans la déclaration de retour.",
  unknownReturnItem: "Matériel inconnu dans ce prêt.",
  missingReturnItem: "Tous les matériels du prêt doivent être déclarés.",
  invalidReturnQuantity: "Quantité déclarée invalide pour {{name}}.",
  returnQuantityExceeds:
    "Quantité déclarée supérieure à la quantité prêtée pour {{name}}.",
  invalidReturnNotes: "Note de retour invalide.",
  returnNotesTooLong: "Note de retour trop longue (500 caractères maximum).",
  stockExceeded: "Déclaration supérieure au stock pour {{name}}.",
};

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isTerminalStatus(status) {
  return TERMINAL_STATUSES.indexOf(status) !== -1;
}

/**
 * Longueur en points de code (même comptage que le formulaire membre).
 *
 * @param {*} value
 * @returns {number}
 */
function codePointLength(value) {
  if (typeof value !== "string") return 0;
  var count = 0;
  for (var i = 0; i < value.length; i++) {
    var code = value.charCodeAt(i);
    if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < value.length &&
      value.charCodeAt(i + 1) >= 0xdc00 &&
      value.charCodeAt(i + 1) <= 0xdfff
    ) {
      i++;
    }
    count++;
  }
  return count;
}

function isInteger(value) {
  return (
    typeof value === "number" && isFinite(value) && Math.floor(value) === value
  );
}

function isValidEntryId(entryId) {
  return (
    typeof entryId === "string" &&
    entryId.length > 0 &&
    entryId.length <= ENTRY_ID_MAX_LENGTH
  );
}

function readEntries(raw) {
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

function hasEntryId(loan, entryId) {
  var entries = readEntries(loan && loan.modifications);
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    if (entry && entry.entryId === entryId) return true;
  }
  return false;
}

function isClosedLoan(loan) {
  if (!loan) return true;
  if (isTerminalStatus(loan.status)) return true;
  return typeof loan.returnedAt === "string" && loan.returnedAt !== "";
}

function refuse(code, message) {
  return { action: "refuse", code: code, message: message };
}

function messageFor(template, value) {
  return template
    .replace("{{field}}", value || "")
    .replace("{{name}}", value || "");
}

function emptyPolicy() {
  return {
    canEditStartDate: false,
    canEditEndDate: false,
    canEditItems: false,
    canEditNotes: false,
    canEditEvent: false,
    canCancel: false,
    canEditAny: false,
  };
}

function fullPolicy() {
  return {
    canEditStartDate: true,
    canEditEndDate: true,
    canEditItems: true,
    canEditNotes: true,
    canEditEvent: true,
    canCancel: true,
    canEditAny: true,
  };
}

/**
 * Valide un lien vers un événement sous prédicat participant : événement
 * existant, non `canceled`/`archive`, non passé au jour résolu `today`
 * (`dateEnd` absente ou ≥ `today`), appelant participant. Retourne le nom
 * serveur de l'événement pour forcer `eventName`.
 *
 * @param {*} event faits frais collectés par le handler (ou null)
 * @param {string} today jour résolu `YYYY-MM-DD`
 * @param {string} userId appelant
 * @param {Function} parseValidDay analyse de jour obligatoire
 * @param {Function} isEventParticipant prédicat participant injecté
 * @returns {{ok: true, name: string} | {ok: false, code: string,
 *   message: string}}
 */
function validateEventLink(
  event,
  today,
  userId,
  parseValidDay,
  isEventParticipant,
) {
  if (!event) {
    return {
      ok: false,
      code: "bad_request",
      message: MESSAGES.eventNotFound,
    };
  }
  var status = typeof event.status === "string" ? event.status : "";
  if (status === "canceled" || status === "archive") {
    return {
      ok: false,
      code: "bad_request",
      message: MESSAGES.eventNotAvailable,
    };
  }
  var endDay = parseValidDay(event.dateEnd);
  if (endDay && endDay < today) {
    return { ok: false, code: "bad_request", message: MESSAGES.eventPast };
  }
  var fact = {
    createdBy: typeof event.createdBy === "string" ? event.createdBy : "",
    guestUsers: Array.isArray(event.guestUsers) ? event.guestUsers : [],
    teamsMembers: Array.isArray(event.teamsMembers) ? event.teamsMembers : [],
  };
  if (!isEventParticipant(fact, userId)) {
    return {
      ok: false,
      code: "forbidden",
      message: MESSAGES.eventNotParticipant,
    };
  }
  return { ok: true, name: typeof event.name === "string" ? event.name : "" };
}

/**
 * Fenêtre d'édition emprunteur d'un prêt, au jour calendaire `today`
 * (`YYYY-MM-DD`, déjà résolu ±1 côté handler).
 *
 * @param {{status?: string, startDate?: string, endDate?: string,
 *   returnedAt?: string}} loan
 * @param {string} today
 * @param {Function} parseValidDay analyse de jour obligatoire
 *   (`parseValidDay` de `lib/borrower-calendar.js`)
 * @returns {{canEditStartDate: boolean, canEditEndDate: boolean,
 *   canEditItems: boolean, canEditNotes: boolean, canEditEvent: boolean,
 *   canCancel: boolean, canEditAny: boolean}}
 */
function getBorrowerLoanEditPolicy(loan, today, parseValidDay) {
  if (typeof parseValidDay !== "function") {
    throw new Error(
      "getBorrowerLoanEditPolicy: parseValidDay requis (lib/borrower-calendar.js)",
    );
  }
  var source = loan || {};
  var todayDay = parseValidDay(today);
  if (!todayDay) return emptyPolicy();
  if (isClosedLoan(source)) return emptyPolicy();

  var status = typeof source.status === "string" ? source.status : "";
  if (status === "asked") return fullPolicy();
  if (status !== "accepted") return emptyPolicy();

  var startDay = parseValidDay(source.startDate);
  var endDay = parseValidDay(source.endDate);
  if (!startDay) {
    // Prêt confirmé sans date de début : réparable avant la fin (miroir de
    // la politique membre), figé une fois échu.
    var late = !!endDay && todayDay > endDay;
    return late ? emptyPolicy() : fullPolicy();
  }
  if (todayDay < startDay) return fullPolicy();
  if (todayDay === startDay) {
    return {
      canEditStartDate: false,
      canEditEndDate: true,
      canEditItems: true,
      canEditNotes: false,
      canEditEvent: false,
      canCancel: true,
      canEditAny: true,
    };
  }
  return emptyPolicy();
}

/**
 * Annulation autorisée pour ce prêt et ce statut de ligne emprunteur :
 * actif → `asked` ou `accepted` jusqu'au jour de début inclus ; révoqué →
 * `accepted` seulement, même fenêtre.
 *
 * @param {object} loan
 * @param {string} today
 * @param {string} borrowerStatus `"active"` | `"revoked"` | autre
 * @param {Function} parseValidDay analyse de jour obligatoire
 *   (`parseValidDay` de `lib/borrower-calendar.js`)
 * @returns {boolean}
 */
function canCancelLoan(loan, today, borrowerStatus, parseValidDay) {
  var policy = getBorrowerLoanEditPolicy(loan, today, parseValidDay);
  if (borrowerStatus === "active") return policy.canCancel;
  if (borrowerStatus === "revoked") {
    return !!loan && loan.status === "accepted" && policy.canCancel;
  }
  return false;
}

/**
 * Valide l'enveloppe de `borrower-loan-update` : `loanId` et `entryId`
 * requis, aucun champ `ownerId`/`status`/`borrowerUser`/`responsibleId`
 * soumis ; `eventId` accepté (chaîne, vide/`null` = détachement) et normalisé
 * en chaîne vide pour un détachement ; `eventName` ignoré (forcé serveur).
 *
 * @param {*} body
 * @returns {{ok: true, loanId: string, entryId: string,
 *   fields: Object, hasFields: boolean} | {ok: false, message: string}}
 */
function validateUpdatePayload(body) {
  var input = body && typeof body === "object" ? body : {};
  var loanId = typeof input.loanId === "string" ? input.loanId.trim() : "";
  if (!loanId) return { ok: false, message: MESSAGES.loanIdRequired };

  for (var f = 0; f < FORBIDDEN_FIELDS.length; f++) {
    var forbidden = FORBIDDEN_FIELDS[f];
    if (hasOwn(input, forbidden) && input[forbidden] !== undefined) {
      return {
        ok: false,
        message: messageFor(MESSAGES.forbiddenField, forbidden),
      };
    }
  }

  var entryId = typeof input.entryId === "string" ? input.entryId.trim() : "";
  if (!isValidEntryId(entryId)) {
    return { ok: false, message: MESSAGES.entryIdRequired };
  }

  var fields = {};
  var count = 0;
  for (var i = 0; i < EDIT_FIELDS.length; i++) {
    var field = EDIT_FIELDS[i];
    if (hasOwn(input, field) && input[field] !== undefined) {
      if (field === "eventId") {
        if (input[field] !== null && typeof input[field] !== "string") {
          return { ok: false, message: MESSAGES.invalidEvent };
        }
        fields[field] = input[field] === null ? "" : input[field].trim();
      } else {
        fields[field] = input[field];
      }
      count++;
    }
  }
  return {
    ok: true,
    loanId: loanId,
    entryId: entryId,
    fields: fields,
    hasFields: count > 0,
  };
}

/**
 * Valide l'enveloppe de `borrower-loan-cancel` : `loanId` et `entryId`
 * requis.
 *
 * @param {*} body
 * @returns {{ok: true, loanId: string, entryId: string}
 *   | {ok: false, message: string}}
 */
function validateCancelPayload(body) {
  var input = body && typeof body === "object" ? body : {};
  var loanId = typeof input.loanId === "string" ? input.loanId.trim() : "";
  if (!loanId) return { ok: false, message: MESSAGES.loanIdRequired };
  var entryId = typeof input.entryId === "string" ? input.entryId.trim() : "";
  if (!isValidEntryId(entryId)) {
    return { ok: false, message: MESSAGES.entryIdRequired };
  }
  return { ok: true, loanId: loanId, entryId: entryId };
}

/**
 * Valide l'enveloppe de `borrower-loan-return` : `loanId` et `entryId`
 * requis, `return` un tableau, `returnNotes` optionnel ≤ 500 points de code.
 *
 * @param {*} body
 * @returns {{ok: true, loanId: string, entryId: string,
 *   returnItems: Array<*>, returnNotes: string}
 *   | {ok: false, message: string}}
 */
function validateReturnPayload(body) {
  var input = body && typeof body === "object" ? body : {};
  var loanId = typeof input.loanId === "string" ? input.loanId.trim() : "";
  if (!loanId) return { ok: false, message: MESSAGES.loanIdRequired };
  var entryId = typeof input.entryId === "string" ? input.entryId.trim() : "";
  if (!isValidEntryId(entryId)) {
    return { ok: false, message: MESSAGES.entryIdRequired };
  }

  var returnNotes = "";
  if (hasOwn(input, "returnNotes") && input.returnNotes !== undefined) {
    if (typeof input.returnNotes !== "string") {
      return { ok: false, message: MESSAGES.invalidReturnNotes };
    }
    if (codePointLength(input.returnNotes) > NOTES_MAX_LENGTH) {
      return { ok: false, message: MESSAGES.returnNotesTooLong };
    }
    returnNotes = input.returnNotes;
  }

  if (!hasOwn(input, "return") || !Array.isArray(input.return)) {
    return { ok: false, message: MESSAGES.invalidReturnDeclaration };
  }

  return {
    ok: true,
    loanId: loanId,
    entryId: entryId,
    returnItems: input.return,
    returnNotes: returnNotes,
  };
}

/**
 * Retour autorisé pour ce prêt et ce statut de ligne emprunteur : actif ou
 * révoqué, prêt `accepted` non retourné, réglage `allowBorrowerReturn` actif.
 *
 * @param {object} loan
 * @param {string} borrowerStatus `"active"` | `"revoked"` | autre
 * @param {*} allowBorrowerReturn
 * @returns {boolean}
 */
function canReturnLoan(loan, borrowerStatus, allowBorrowerReturn) {
  if (borrowerStatus !== "active" && borrowerStatus !== "revoked") return false;
  if (!loan || loan.status !== "accepted" || isClosedLoan(loan)) return false;
  return allowBorrowerReturn === true;
}

function appendAmendedEntry(facts, entryId) {
  var loan = facts.loan || {};
  var stored = readEntries(loan.modifications);
  var submitted = [{ entryId: entryId }];
  if (typeof facts.mergeModifications === "function") {
    return facts.mergeModifications(
      stored,
      submitted,
      facts.actor,
      facts.nowIso,
      "amended",
    );
  }
  var out = stored.slice();
  var actor = facts.actor || {};
  out.push({
    entryId: entryId,
    at: facts.nowIso || "",
    actorId: typeof actor.id === "string" ? actor.id : "",
    actorName: typeof actor.name === "string" ? actor.name : "",
    action: "amended",
  });
  return out;
}

/**
 * Décision d'édition d'un prêt par un Emprunteur d'équipe actif.
 *
 * @param {object} facts faits frais collectés par le handler
 * @param {Function} facts.parseValidDay analyse de jour obligatoire
 *   (`parseValidDay` de `lib/borrower-calendar.js`)
 * @param {Function} facts.validateLoanItems validation des items obligatoire
 *   (`validateLoanItems` de `lib/borrower-loan-validation.js`)
 * @param {Function} facts.isEventParticipant prédicat participant obligatoire
 *   (`isEventParticipant` de `lib/event-participant.js`)
 * @param {{name?: string, status?: string, dateEnd?: string,
 *   createdBy?: string, guestUsers?: string[], teamsMembers?: string[]}|null}
 *   [facts.event] faits frais de l'événement cible (`null` si introuvable),
 *   collectés par le handler (`events` + `events.teams` → `teams.members`)
 * @returns {{action: "noop"}
 *   | {action: "update", fields: Object}
 *   | {action: "refuse", code: "forbidden"|"bad_request", message: string}}
 */
function decideBorrowerLoanUpdate(facts) {
  var input = facts || {};
  var parseValidDay = input.parseValidDay;
  if (typeof parseValidDay !== "function") {
    throw new Error(
      "decideBorrowerLoanUpdate: parseValidDay requis (lib/borrower-calendar.js)",
    );
  }
  var validateLoanItems = input.validateLoanItems;
  if (typeof validateLoanItems !== "function") {
    throw new Error(
      "decideBorrowerLoanUpdate: validateLoanItems requis (lib/borrower-loan-validation.js)",
    );
  }
  var isEventParticipant = input.isEventParticipant;
  if (typeof isEventParticipant !== "function") {
    throw new Error(
      "decideBorrowerLoanUpdate: isEventParticipant requis (lib/event-participant.js)",
    );
  }
  var actor = input.actor || {};
  var loan = input.loan || {};

  if (input.borrowerStatus !== "active") {
    return refuse("forbidden", FORBIDDEN_MESSAGE);
  }
  if (loan.borrowerUser !== actor.id) {
    return refuse("forbidden", FORBIDDEN_MESSAGE);
  }

  var entryId = typeof input.entryId === "string" ? input.entryId.trim() : "";
  if (!isValidEntryId(entryId)) {
    return refuse("bad_request", MESSAGES.entryIdRequired);
  }

  var policy = getBorrowerLoanEditPolicy(loan, input.today, parseValidDay);

  if (hasEntryId(loan, entryId)) {
    if (policy.canEditAny) return { action: "noop" };
    return refuse(
      "bad_request",
      isClosedLoan(loan) ? MESSAGES.alreadyClosed : MESSAGES.notEditable,
    );
  }

  if (isClosedLoan(loan)) {
    return refuse("bad_request", MESSAGES.alreadyClosed);
  }
  if (!input.hasFields) {
    return refuse("bad_request", MESSAGES.noField);
  }

  var fields =
    input.fields && typeof input.fields === "object" ? input.fields : {};
  var submitted = {};
  var submittedCount = 0;
  for (var i = 0; i < EDIT_FIELDS.length; i++) {
    var name = EDIT_FIELDS[i];
    if (hasOwn(fields, name) && fields[name] !== undefined) {
      submitted[name] = fields[name];
      submittedCount++;
    }
  }
  if (submittedCount === 0) {
    return refuse("bad_request", MESSAGES.noField);
  }

  if (hasOwn(submitted, "startDate") && !policy.canEditStartDate) {
    return refuse(
      "bad_request",
      messageFor(MESSAGES.fieldNotEditable, "startDate"),
    );
  }
  if (hasOwn(submitted, "endDate") && !policy.canEditEndDate) {
    return refuse(
      "bad_request",
      messageFor(MESSAGES.fieldNotEditable, "endDate"),
    );
  }
  if (hasOwn(submitted, "materiels") && !policy.canEditItems) {
    return refuse(
      "bad_request",
      messageFor(MESSAGES.fieldNotEditable, "materiels"),
    );
  }
  if (hasOwn(submitted, "notes") && !policy.canEditNotes) {
    return refuse(
      "bad_request",
      messageFor(MESSAGES.fieldNotEditable, "notes"),
    );
  }

  var hasEventField = hasOwn(submitted, "eventId");
  var currentEventId =
    typeof loan.eventId === "string" ? loan.eventId.trim() : "";
  var nextEventId = currentEventId;
  var eventChanged = false;
  var eventName = "";
  if (hasEventField) {
    var rawEventId = submitted.eventId;
    if (rawEventId !== null && typeof rawEventId !== "string") {
      return refuse("bad_request", MESSAGES.invalidEvent);
    }
    nextEventId = rawEventId === null ? "" : rawEventId.trim();
    eventChanged = nextEventId !== currentEventId;
  }
  if (eventChanged && !policy.canEditEvent) {
    return refuse(
      "bad_request",
      messageFor(MESSAGES.fieldNotEditable, "eventId"),
    );
  }
  if (eventChanged && nextEventId !== "") {
    var todayDay = parseValidDay(input.today);
    if (!todayDay) return refuse("bad_request", MESSAGES.invalidEvent);
    var eventCheck = validateEventLink(
      input.event,
      todayDay,
      actor.id,
      parseValidDay,
      isEventParticipant,
    );
    if (!eventCheck.ok) return refuse(eventCheck.code, eventCheck.message);
    eventName = eventCheck.name;
  }

  var resultStart = parseValidDay(loan.startDate);
  var resultEnd = parseValidDay(loan.endDate);
  if (hasOwn(submitted, "startDate") || hasOwn(submitted, "endDate")) {
    if (hasOwn(submitted, "startDate")) {
      resultStart = parseValidDay(submitted.startDate);
      if (!resultStart) return refuse("bad_request", MESSAGES.invalidDate);
    }
    if (hasOwn(submitted, "endDate")) {
      resultEnd = parseValidDay(submitted.endDate);
      if (!resultEnd) return refuse("bad_request", MESSAGES.invalidDate);
    }
    if (!resultStart || !resultEnd) {
      return refuse("bad_request", MESSAGES.invalidDate);
    }
    if (!(resultStart < resultEnd)) {
      return refuse("bad_request", MESSAGES.invalidDateOrder);
    }
  }

  var outFields = {};
  if (eventChanged) {
    outFields.eventId = nextEventId;
    outFields.eventName = nextEventId === "" ? "" : eventName;
  }
  if (hasOwn(submitted, "startDate")) outFields.startDate = resultStart;
  if (hasOwn(submitted, "endDate")) outFields.endDate = resultEnd;
  if (hasOwn(submitted, "materiels")) {
    var itemsResult = validateLoanItems(submitted.materiels, input.catalogue);
    if (!itemsResult.ok) {
      return refuse("bad_request", itemsResult.message);
    }
    outFields.materiels = JSON.stringify(itemsResult.items);
  }
  if (hasOwn(submitted, "notes")) {
    if (typeof submitted.notes !== "string") {
      return refuse("bad_request", MESSAGES.invalidNotes);
    }
    if (codePointLength(submitted.notes) > NOTES_MAX_LENGTH) {
      return refuse("bad_request", MESSAGES.notesTooLong);
    }
    outFields.notes = submitted.notes;
  }

  if (loan.status === "asked") {
    var askedCount =
      typeof input.askedCount === "number" && isFinite(input.askedCount)
        ? input.askedCount
        : 0;
    if (askedCount >= MAX_ASKED_PER_BORROWER) {
      return refuse("bad_request", MESSAGES.askedCapReached);
    }
  }

  outFields.modifications = JSON.stringify(appendAmendedEntry(input, entryId));
  return { action: "update", fields: outFields };
}

/**
 * Décision d'annulation d'un prêt par un Emprunteur d'équipe (actif ou
 * révoqué).
 *
 * @param {object} facts
 * @param {Function} facts.parseValidDay analyse de jour obligatoire
 *   (`parseValidDay` de `lib/borrower-calendar.js`)
 * @param {Function} facts.closureFields mapping du tampon de clôture
 *   obligatoire (`closureFields` de `lib/materiel-loan-trace.js`)
 * @returns {{action: "noop"}
 *   | {action: "cancel", fields: Object}
 *   | {action: "refuse", code: "forbidden"|"bad_request", message: string}}
 */
function decideBorrowerLoanCancel(facts) {
  var input = facts || {};
  var parseValidDay = input.parseValidDay;
  if (typeof parseValidDay !== "function") {
    throw new Error(
      "decideBorrowerLoanCancel: parseValidDay requis (lib/borrower-calendar.js)",
    );
  }
  var closureFields = input.closureFields;
  if (typeof closureFields !== "function") {
    throw new Error(
      "decideBorrowerLoanCancel: closureFields requis (lib/materiel-loan-trace.js)",
    );
  }
  var actor = input.actor || {};
  var loan = input.loan || {};

  if (input.borrowerStatus !== "active" && input.borrowerStatus !== "revoked") {
    return refuse("forbidden", FORBIDDEN_MESSAGE);
  }
  if (loan.borrowerUser !== actor.id) {
    return refuse("forbidden", FORBIDDEN_MESSAGE);
  }

  var entryId = typeof input.entryId === "string" ? input.entryId.trim() : "";
  if (!isValidEntryId(entryId)) {
    return refuse("bad_request", MESSAGES.entryIdRequired);
  }

  if (hasEntryId(loan, entryId)) {
    if (loan.status === "canceled") return { action: "noop" };
    return refuse("bad_request", MESSAGES.entryAlreadyUsed);
  }

  if (isTerminalStatus(loan.status)) {
    return refuse("bad_request", MESSAGES.alreadyClosed);
  }

  if (!canCancelLoan(loan, input.today, input.borrowerStatus, parseValidDay)) {
    return refuse("bad_request", MESSAGES.notCancelable);
  }

  var closure =
    typeof input.decideLoanClosure === "function"
      ? input.decideLoanClosure({
          storedStatus: loan.status,
          requestedStatus: "canceled",
        })
      : "stamp";

  var stamp = closureFields(closure, {
    loan: loan,
    actor: actor,
    nowIso: input.nowIso,
  });
  var fields = {
    status: "canceled",
    modifications: JSON.stringify(appendAmendedEntry(input, entryId)),
    completedAt: stamp.completedAt,
    completedById: stamp.completedById,
    completedByName: stamp.completedByName,
  };
  return { action: "cancel", fields: fields };
}

function finiteNumber(value) {
  return typeof value === "number" && isFinite(value) ? value : 0;
}

function isNonNegativeInteger(value) {
  return isInteger(value) && value >= 0;
}

/**
 * Décision de déclaration de retour d'un prêt par son Emprunteur d'équipe
 * (actif ou révoqué, réglage `allowBorrowerReturn` requis).
 *
 * @param {object} facts faits frais collectés par le handler
 * @param {object} facts.loan prêt relu frais
 * @param {string} facts.borrowerStatus statut de la ligne `team_borrowers`
 * @param {boolean} facts.allowBorrowerReturn réglage de l'équipe du prêt
 * @param {object} facts.actor `{id, name}` du compte de session
 * @param {string} facts.entryId clé d'idempotence du geste
 * @param {Array<*>} facts.returnItems déclarations `{materielId,
 *   lostQuantity?, brokenQuantity?}`
 * @param {string} [facts.returnNotes]
 * @param {Array<{id: string, name?: string, quantity?: number,
 *   repairQuantity?: number}>} [facts.stocks] stocks frais des matériels
 * @param {string} facts.nowIso horodatage serveur
 * @param {Function} [facts.mergeModifications] fusion du journal
 * @param {Function} [facts.decideLoanClosure] tampon de clôture
 * @param {Function} facts.closureFields mapping du tampon de clôture
 *   obligatoire (`closureFields` de `lib/materiel-loan-trace.js`)
 * @returns {{action: "noop"}
 *   | {action: "return", fields: Object,
 *      stockUpdates: Array<{id: string, quantity: number,
 *        repairQuantity: number}>}
 *   | {action: "refuse", code: "forbidden"|"bad_request", message: string}}
 */
function decideBorrowerLoanReturn(facts) {
  var input = facts || {};
  var closureFields = input.closureFields;
  if (typeof closureFields !== "function") {
    throw new Error(
      "decideBorrowerLoanReturn: closureFields requis (lib/materiel-loan-trace.js)",
    );
  }
  var actor = input.actor || {};
  var loan = input.loan || {};

  if (input.borrowerStatus !== "active" && input.borrowerStatus !== "revoked") {
    return refuse("forbidden", FORBIDDEN_MESSAGE);
  }
  if (loan.borrowerUser !== actor.id) {
    return refuse("forbidden", FORBIDDEN_MESSAGE);
  }
  if (input.allowBorrowerReturn !== true) {
    return refuse("forbidden", MESSAGES.returnDisabled);
  }

  var entryId = typeof input.entryId === "string" ? input.entryId.trim() : "";
  if (!isValidEntryId(entryId)) {
    return refuse("bad_request", MESSAGES.entryIdRequired);
  }

  if (hasEntryId(loan, entryId)) {
    if (loan.status === "completed") return { action: "noop" };
    return refuse("bad_request", MESSAGES.entryAlreadyUsed);
  }

  if (isTerminalStatus(loan.status) || isClosedLoan(loan)) {
    return refuse("bad_request", MESSAGES.alreadyClosed);
  }
  if (loan.status !== "accepted") {
    return refuse("bad_request", MESSAGES.notReturnable);
  }

  var returnNotes = "";
  if (
    hasOwn(input, "returnNotes") &&
    input.returnNotes !== undefined &&
    input.returnNotes !== null
  ) {
    if (typeof input.returnNotes !== "string") {
      return refuse("bad_request", MESSAGES.invalidReturnNotes);
    }
    if (codePointLength(input.returnNotes) > NOTES_MAX_LENGTH) {
      return refuse("bad_request", MESSAGES.returnNotesTooLong);
    }
    returnNotes = input.returnNotes;
  }

  var loanItems = readEntries(loan.materiels);
  var itemById = {};
  var itemOrder = [];
  for (var i = 0; i < loanItems.length; i++) {
    var li = loanItems[i];
    if (!li || typeof li !== "object") continue;
    var lid = typeof li.materielId === "string" ? li.materielId : "";
    if (!lid || hasOwn(itemById, lid)) continue;
    itemById[lid] = li;
    itemOrder.push(lid);
  }

  if (!Array.isArray(input.returnItems)) {
    return refuse("bad_request", MESSAGES.invalidReturnDeclaration);
  }

  var declared = {};
  for (var s = 0; s < input.returnItems.length; s++) {
    var sub = input.returnItems[s];
    if (!sub || typeof sub !== "object" || Array.isArray(sub)) {
      return refuse("bad_request", MESSAGES.invalidReturnDeclaration);
    }
    var sid = typeof sub.materielId === "string" ? sub.materielId.trim() : "";
    if (!sid) return refuse("bad_request", MESSAGES.invalidReturnDeclaration);
    if (hasOwn(declared, sid)) {
      return refuse("bad_request", MESSAGES.duplicateReturnItem);
    }
    if (!hasOwn(itemById, sid)) {
      return refuse("bad_request", MESSAGES.unknownReturnItem);
    }
    var loanItem = itemById[sid];
    var loanQuantity = isNonNegativeInteger(loanItem.quantity)
      ? loanItem.quantity
      : 0;
    var name =
      typeof loanItem.materielName === "string" && loanItem.materielName
        ? loanItem.materielName
        : sid;
    var lost = 0;
    if (hasOwn(sub, "lostQuantity") && sub.lostQuantity !== undefined) {
      if (!isNonNegativeInteger(sub.lostQuantity)) {
        return refuse(
          "bad_request",
          messageFor(MESSAGES.invalidReturnQuantity, name),
        );
      }
      lost = sub.lostQuantity;
    }
    var broken = 0;
    if (hasOwn(sub, "brokenQuantity") && sub.brokenQuantity !== undefined) {
      if (!isNonNegativeInteger(sub.brokenQuantity)) {
        return refuse(
          "bad_request",
          messageFor(MESSAGES.invalidReturnQuantity, name),
        );
      }
      broken = sub.brokenQuantity;
    }
    if (lost + broken > loanQuantity) {
      return refuse(
        "bad_request",
        messageFor(MESSAGES.returnQuantityExceeds, name),
      );
    }
    declared[sid] = { lostQuantity: lost, brokenQuantity: broken };
  }

  for (var m = 0; m < itemOrder.length; m++) {
    if (!hasOwn(declared, itemOrder[m])) {
      return refuse("bad_request", MESSAGES.missingReturnItem);
    }
  }

  var stocks = Array.isArray(input.stocks) ? input.stocks : [];
  var stockById = {};
  for (var st = 0; st < stocks.length; st++) {
    var stock = stocks[st];
    if (!stock || typeof stock.id !== "string" || !stock.id) continue;
    stockById[stock.id] = {
      name: typeof stock.name === "string" ? stock.name : "",
      quantity: finiteNumber(stock.quantity),
      repairQuantity: finiteNumber(stock.repairQuantity),
    };
  }

  var stockUpdates = [];
  var outItems = [];
  for (var k = 0; k < itemOrder.length; k++) {
    var mid = itemOrder[k];
    var loanItemFact = itemById[mid];
    var declaration = declared[mid];
    var itemName =
      typeof loanItemFact.materielName === "string"
        ? loanItemFact.materielName
        : "";
    if (declaration.lostQuantity > 0 || declaration.brokenQuantity > 0) {
      var fresh = hasOwn(stockById, mid) ? stockById[mid] : null;
      var freshQuantity = fresh ? fresh.quantity : 0;
      var freshRepair = fresh ? fresh.repairQuantity : 0;
      var displayName = fresh && fresh.name ? fresh.name : itemName || mid;
      if (declaration.lostQuantity > freshQuantity) {
        return refuse(
          "bad_request",
          messageFor(MESSAGES.stockExceeded, displayName),
        );
      }
      if (fresh) {
        stockUpdates.push({
          id: mid,
          quantity: freshQuantity - declaration.lostQuantity,
          repairQuantity: freshRepair + declaration.brokenQuantity,
        });
      }
    }
    outItems.push({
      materielId: mid,
      materielName: itemName,
      quantity: finiteNumber(loanItemFact.quantity),
      lostQuantity: declaration.lostQuantity,
      brokenQuantity: declaration.brokenQuantity,
    });
  }

  var closure =
    typeof input.decideLoanClosure === "function"
      ? input.decideLoanClosure({
          storedStatus: loan.status,
          requestedStatus: "completed",
        })
      : "stamp";

  var stamp = closureFields(closure, {
    loan: loan,
    actor: actor,
    nowIso: input.nowIso,
  });
  var fields = {
    status: "completed",
    returnedAt: input.nowIso || "",
    returnNotes: returnNotes,
    materiels: JSON.stringify(outItems),
    modifications: JSON.stringify(appendAmendedEntry(input, entryId)),
    completedAt: stamp.completedAt,
    completedById: stamp.completedById,
    completedByName: stamp.completedByName,
  };
  return { action: "return", fields: fields, stockUpdates: stockUpdates };
}

// CommonJS export
module.exports = {
  FORBIDDEN_MESSAGE: FORBIDDEN_MESSAGE,
  TERMINAL_STATUSES: TERMINAL_STATUSES,
  FORBIDDEN_FIELDS: FORBIDDEN_FIELDS,
  MAX_ASKED_PER_BORROWER: MAX_ASKED_PER_BORROWER,
  NOTES_MAX_LENGTH: NOTES_MAX_LENGTH,
  ENTRY_ID_MAX_LENGTH: ENTRY_ID_MAX_LENGTH,
  MESSAGES: MESSAGES,
  codePointLength: codePointLength,
  isTerminalStatus: isTerminalStatus,
  isValidEntryId: isValidEntryId,
  readEntries: readEntries,
  getBorrowerLoanEditPolicy: getBorrowerLoanEditPolicy,
  canCancelLoan: canCancelLoan,
  validateUpdatePayload: validateUpdatePayload,
  validateCancelPayload: validateCancelPayload,
  validateReturnPayload: validateReturnPayload,
  canReturnLoan: canReturnLoan,
  decideBorrowerLoanUpdate: decideBorrowerLoanUpdate,
  decideBorrowerLoanCancel: decideBorrowerLoanCancel,
  decideBorrowerLoanReturn: decideBorrowerLoanReturn,
};
