/**
 * Décision du hook `onRecordCreateRequest` de `materiel_loan` — logique pure,
 * sans accès à `$app`.
 *
 * Le hook `borrower-loan-create.pb.js` collecte les faits frais dans sa
 * transaction (équipe, ligne `team_borrowers` de l'appelant, plafond de
 * demandes `asked` du couple, catalogue matériel de l'équipe, payload soumis)
 * et délègue ici :
 *   - superuser, session sans compte `users` ou membre de l'équipe
 *     propriétaire (`team.members`) → `pass` : comportement membre inchangé,
 *     aucun champ touché ;
 *   - non-membre sans ligne `team_borrowers` active → `refuse` forbidden
 *     (« Accès emprunteur requis. » : ni ligne absente ni ligne révoquée ne
 *     passe) ;
 *   - `eventId` non vide → lien validé sous prédicat participant
 *     (`isEventParticipant`, injecté depuis `lib/event-participant.js`) sur
 *     les faits frais de l'événement :
 *     événement existant, non `canceled`/`archive`, non passé au jour serveur
 *     UTC (`dateEnd` absente ou ≥ jour), appelant participant ; `eventName`
 *     forcé depuis l'enregistrement `events` (jamais du client) ; `eventId`
 *     vide/omis → `eventName` vide ;
 *   - validation métier bad_request : dates calendaires valides `YYYY-MM-DD`
 *     avec `startDate < endDate` strict (analyse par `parseValidDay`, injecté
 *     depuis `lib/borrower-calendar.js`) ; `materiels` non vide, items
 *     `{materielId, quantity}` uniques, au catalogue frais de l'équipe,
 *     quantité entière >= 1 et <= stock exploitable (`quantity -
 *     repairQuantity`, stock <= 0 refusé) — validés par `validateLoanItems`,
 *     injecté depuis `lib/borrower-loan-validation.js` (contrat unique avec
 *     l'édition) ; `notes` chaîne (non-chaîne refusée `invalidNotes`, comme à
 *     l'édition) <= 500 points de code ; plafond de 5 demandes `asked`
 *     simultanées du couple (équipe, emprunteur) ;
 *   - succès → `create` avec les champs FORCÉS côté serveur : `status =
 *     asked`, `borrowerUser`/`createdBy`/`responsibleId` = appelant,
 *     `responsibleName` = nom du compte (jamais d'email), `ownerName` = nom
 *     de l'équipe, `eventId` validé et `eventName` du serveur (ou vides sans
 *     événement), `modifications` vide,
 *     `returnedAt`/`returnNotes`/`expectedReturnDate` vides, tampon de
 *     clôture vide, items au nom courant du catalogue.
 *
 * La disponibilité sur période (chevauchements d'autres prêts) n'est PAS un
 * contrôle de création (elle reste indicative, comme pour un membre) : seule
 * la borne au stock exploitable est refusée.
 *
 * Chargé par `require(__hooks + "/lib/borrower-loan-create.js")` DANS le
 * handler : les handlers JSVM sont sérialisés puis rejoués isolément. Sans
 * état mutable. Style local `var`/function conservé par cohérence (goja
 * accepte l'ES2020 courant).
 */

var FORBIDDEN_MESSAGE = "Accès emprunteur requis.";

var MAX_ASKED_PER_BORROWER = 5;
var NOTES_MAX_LENGTH = 500;

var MESSAGES = {
  forbidden: FORBIDDEN_MESSAGE,
  teamNotFound: "Équipe introuvable.",
  eventNotFound: "Événement introuvable.",
  eventNotAvailable: "Événement non réservable.",
  eventPast: "Événement passé.",
  eventNotParticipant: "Vous ne participez pas à cet événement.",
  invalidEvent: "Événement invalide.",
  invalidDate: "Date de début ou de fin invalide.",
  invalidDateOrder: "La date de fin doit être postérieure à la date de début.",
  notesTooLong: "Note trop longue (500 caractères maximum).",
  invalidNotes: "Note invalide.",
  askedCapReached:
    "Limite de 5 demandes d'emprunt en attente atteinte pour cette équipe.",
};

/**
 * Longueur en points de code (même comptage que le formulaire membre, qui
 * compte les points de code et non les unités UTF-16 : un emoji vaut 1).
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

function refuse(code, message) {
  return { action: "refuse", code: code, message: message };
}

/**
 * Valide un lien vers un événement sous prédicat participant : événement
 * existant, non `canceled`/`archive`, non passé au jour `today` (`dateEnd`
 * absente ou ≥ `today`), appelant participant. Retourne le nom serveur de
 * l'événement pour forcer `eventName`.
 *
 * @param {*} event faits frais collectés par le handler (ou null)
 * @param {string} today jour de référence `YYYY-MM-DD`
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
 * Décision de création d'un prêt `materiel_loan` par un appelant authentifié.
 *
 * @param {object} input faits frais collectés par le hook (ou doublés de test)
 * @param {boolean} [input.isSuperuser] appelant superuser → pass
 * @param {{id: string, name?: string}|null} [input.auth] compte `users` de
 *   session (nom du compte uniquement ; aucun email n'est lu ni stocké)
 * @param {{id: string, name?: string, members?: string[]}|null} [input.team]
 *   équipe `ownerId` relue fraîche
 * @param {string} [input.borrowerStatus] statut de la ligne `team_borrowers`
 *   active du couple (équipe, appelant) : `"active"`, `"revoked"` ou vide si
 *   aucune ligne
 * @param {number} [input.askedCount] nombre de demandes `asked` existantes du
 *   couple (équipe, appelant), relu frais avant création
 * @param {Array<{id: string, name?: string, quantity?: *, repairQuantity?: *}>}
 *   [input.catalogue] matériels de l'équipe relus frais
 * @param {{eventId?: *, startDate?: *, endDate?: *, materiels?: *,
 *   notes?: *}} [input.loan] payload soumis (champs utiles à la décision)
 * @param {{id?: string, name?: string, status?: string, dateEnd?: string,
 *   createdBy?: string, guestUsers?: string[], teamsMembers?: string[]}|null}
 *   [input.event] faits frais de l'événement cible (`null` si introuvable),
 *   collectés par le handler (record `events` + `events.teams` →
 *   `teams.members`)
 * @param {string} [input.today] jour serveur UTC `YYYY-MM-DD` (création via
 *   l'endpoint collection, pas de `clientToday`)
 * @param {Function} input.parseValidDay analyse de jour obligatoire
 *   (`parseValidDay` de `lib/borrower-calendar.js`)
 * @param {Function} input.validateLoanItems validation des items obligatoire
 *   (`validateLoanItems` de `lib/borrower-loan-validation.js`)
 * @param {Function} input.isEventParticipant prédicat participant obligatoire
 *   (`isEventParticipant` de `lib/event-participant.js`)
 * @returns {{action: "pass"}
 *   | {action: "create", fields: Object, items: Array<{materielId: string,
 *       materielName: string, quantity: number}>}
 *   | {action: "refuse", code: "forbidden"|"bad_request", message: string}}
 */
function decideBorrowerLoanCreate(input) {
  var facts = input || {};
  var parseValidDay = facts.parseValidDay;
  if (typeof parseValidDay !== "function") {
    throw new Error(
      "decideBorrowerLoanCreate: parseValidDay requis (lib/borrower-calendar.js)",
    );
  }
  var validateLoanItems = facts.validateLoanItems;
  if (typeof validateLoanItems !== "function") {
    throw new Error(
      "decideBorrowerLoanCreate: validateLoanItems requis (lib/borrower-loan-validation.js)",
    );
  }
  var isEventParticipant = facts.isEventParticipant;
  if (typeof isEventParticipant !== "function") {
    throw new Error(
      "decideBorrowerLoanCreate: isEventParticipant requis (lib/event-participant.js)",
    );
  }
  if (facts.isSuperuser) return { action: "pass" };

  var auth = facts.auth;
  if (!auth || !auth.id) return { action: "pass" };

  var team = facts.team;
  if (!team || !team.id) {
    return refuse("bad_request", MESSAGES.teamNotFound);
  }

  var members = Array.isArray(team.members) ? team.members : [];
  if (members.indexOf(auth.id) !== -1) return { action: "pass" };

  if (facts.borrowerStatus !== "active") {
    return refuse("forbidden", FORBIDDEN_MESSAGE);
  }

  var loan = facts.loan || {};

  var rawEventId = loan.eventId;
  if (
    rawEventId !== undefined &&
    rawEventId !== null &&
    typeof rawEventId !== "string"
  ) {
    return refuse("bad_request", MESSAGES.invalidEvent);
  }
  var eventId = typeof rawEventId === "string" ? rawEventId.trim() : "";
  var eventName = "";
  if (eventId !== "") {
    var todayDay = parseValidDay(facts.today);
    if (!todayDay) return refuse("bad_request", MESSAGES.invalidEvent);
    var eventCheck = validateEventLink(
      facts.event,
      todayDay,
      auth.id,
      parseValidDay,
      isEventParticipant,
    );
    if (!eventCheck.ok) return refuse(eventCheck.code, eventCheck.message);
    eventName = eventCheck.name;
  }

  var startDay = parseValidDay(loan.startDate);
  var endDay = parseValidDay(loan.endDate);
  if (!startDay || !endDay) {
    return refuse("bad_request", MESSAGES.invalidDate);
  }
  if (!(startDay < endDay)) {
    return refuse("bad_request", MESSAGES.invalidDateOrder);
  }

  var itemsResult = validateLoanItems(loan.materiels, facts.catalogue);
  if (!itemsResult.ok) {
    return refuse("bad_request", itemsResult.message);
  }
  var canonicalItems = itemsResult.items;

  var notes = "";
  if (loan.notes !== undefined) {
    if (typeof loan.notes !== "string") {
      return refuse("bad_request", MESSAGES.invalidNotes);
    }
    notes = loan.notes;
  }
  if (codePointLength(notes) > NOTES_MAX_LENGTH) {
    return refuse("bad_request", MESSAGES.notesTooLong);
  }

  var askedCount =
    typeof facts.askedCount === "number" && isFinite(facts.askedCount)
      ? facts.askedCount
      : 0;
  if (askedCount >= MAX_ASKED_PER_BORROWER) {
    return refuse("bad_request", MESSAGES.askedCapReached);
  }

  var authName = typeof auth.name === "string" ? auth.name : "";
  var teamName = typeof team.name === "string" ? team.name : "";

  return {
    action: "create",
    fields: {
      status: "asked",
      borrowerUser: auth.id,
      createdBy: auth.id,
      responsibleId: auth.id,
      responsibleName: authName,
      ownerName: teamName,
      eventId: eventId,
      eventName: eventName,
      modifications: "[]",
      returnedAt: "",
      returnNotes: "",
      expectedReturnDate: "",
      completedAt: "",
      completedById: "",
      completedByName: "",
      materiels: JSON.stringify(canonicalItems),
    },
    items: canonicalItems,
  };
}

// CommonJS export
module.exports = {
  FORBIDDEN_MESSAGE: FORBIDDEN_MESSAGE,
  MAX_ASKED_PER_BORROWER: MAX_ASKED_PER_BORROWER,
  NOTES_MAX_LENGTH: NOTES_MAX_LENGTH,
  MESSAGES: MESSAGES,
  codePointLength: codePointLength,
  decideBorrowerLoanCreate: decideBorrowerLoanCreate,
};
