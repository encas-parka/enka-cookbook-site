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
 *   - `eventId` non vide → `refuse` bad_request (une Demande d'emprunt
 *     emprunteur n'est jamais rattachée à un événement) ;
 *   - validation métier bad_request : dates calendaires valides `YYYY-MM-DD`
 *     avec `startDate < endDate` strict ; `materiels` non vide, items
 *     `{materielId, quantity}` uniques, au catalogue frais de l'équipe,
 *     quantité entière >= 1 et <= stock exploitable (`quantity -
 *     repairQuantity`, stock <= 0 refusé) ; `notes` <= 500 points de code ;
 *     plafond de 5 demandes `asked` simultanées du couple (équipe,
 *     emprunteur) ;
 *   - succès → `create` avec les champs FORCÉS côté serveur : `status =
 *     asked`, `borrowerUser`/`createdBy`/`responsibleId` = appelant,
 *     `responsibleName` = nom du compte (jamais d'email), `ownerName` = nom
 *     de l'équipe, `eventId`/`eventName` vides, `modifications` vide,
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
  eventNotAllowed: "Aucun événement n'est accepté pour une demande d'emprunt.",
  invalidDate: "Date de début ou de fin invalide.",
  invalidDateOrder: "La date de fin doit être postérieure à la date de début.",
  emptyItems: "Aucun matériel dans la demande d'emprunt.",
  invalidItem: "Matériel invalide dans la demande d'emprunt.",
  duplicateItem: "Matériel en double dans la demande d'emprunt.",
  unknownItem: "Matériel inconnu dans le catalogue de l'équipe.",
  invalidQuantity: "Quantité invalide pour {{name}}.",
  outOfStock: "Stock indisponible pour {{name}}.",
  quantityExceedsStock:
    "Quantité demandée supérieure au stock disponible pour {{name}}.",
  notesTooLong: "Note trop longue (500 caractères maximum).",
  askedCapReached:
    "Limite de 5 demandes d'emprunt en attente atteinte pour cette équipe.",
};

/**
 * Jour `YYYY-MM-DD` d'une valeur de champ date PocketBase : accepte la forme
 * soumise `YYYY-MM-DD` et la forme stockée/normalisée par PocketBase
 * (`YYYY-MM-DD 00:00:00.000Z` ou `YYYY-MM-DDTHH:MM:SS.sssZ` à minuit UTC).
 * Toute autre forme → chaîne vide (refus).
 *
 * @param {*} value
 * @returns {string}
 */
function dayOf(value) {
  if (typeof value !== "string") return "";
  var match =
    /^(\d{4}-\d{2}-\d{2})(?: (?:00:00:00\.000Z)|T00:00:00\.000Z)?$/.exec(value);
  return match ? match[1] : "";
}

/**
 * Jour `YYYY-MM-DD` calendairement valide (mois/jour réels : `2026-02-30`
 * refusé) — jamais de `Date.parse` laxiste.
 *
 * @param {*} day
 * @returns {boolean}
 */
function isValidDay(day) {
  if (typeof day !== "string") return false;
  var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return false;
  var year = Number(match[1]);
  var month = Number(match[2]);
  var dayNumber = Number(match[3]);
  var parsed = new Date(Date.UTC(year, month - 1, dayNumber));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === dayNumber
  );
}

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

/**
 * @param {*} value
 * @returns {boolean} nombre entier fini
 */
function isInteger(value) {
  return (
    typeof value === "number" && isFinite(value) && Math.floor(value) === value
  );
}

/**
 * Stock exploitable d'un matériel (borné à 0 côté négatif par l'appelant).
 *
 * @param {{quantity?: *, repairQuantity?: *}} materiel
 * @returns {number}
 */
function exploitableStock(materiel) {
  var quantity = Number(materiel && materiel.quantity);
  var repair = Number(materiel && materiel.repairQuantity);
  if (!isFinite(quantity)) quantity = 0;
  if (!isFinite(repair)) repair = 0;
  return quantity - repair;
}

function refuse(code, message) {
  return { action: "refuse", code: code, message: message };
}

function messageFor(template, name) {
  return template.replace("{{name}}", name || "");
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
 * @returns {{action: "pass"}
 *   | {action: "create", fields: Object, items: Array<{materielId: string,
 *       materielName: string, quantity: number}>}
 *   | {action: "refuse", code: "forbidden"|"bad_request", message: string}}
 */
function decideBorrowerLoanCreate(input) {
  var facts = input || {};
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

  var eventId = typeof loan.eventId === "string" ? loan.eventId : "";
  if (eventId !== "") {
    return refuse("bad_request", MESSAGES.eventNotAllowed);
  }

  var startDay = dayOf(loan.startDate);
  var endDay = dayOf(loan.endDate);
  if (!startDay || !endDay || !isValidDay(startDay) || !isValidDay(endDay)) {
    return refuse("bad_request", MESSAGES.invalidDate);
  }
  if (!(startDay < endDay)) {
    return refuse("bad_request", MESSAGES.invalidDateOrder);
  }

  var submittedItems = loan.materiels;
  if (!Array.isArray(submittedItems) || submittedItems.length === 0) {
    return refuse("bad_request", MESSAGES.emptyItems);
  }

  var catalogue = Array.isArray(facts.catalogue) ? facts.catalogue : [];
  var catalogueById = {};
  for (var c = 0; c < catalogue.length; c++) {
    var entry = catalogue[c];
    if (!entry || typeof entry.id !== "string" || !entry.id) continue;
    catalogueById[entry.id] = {
      name: typeof entry.name === "string" ? entry.name : "",
      stock: exploitableStock(entry),
    };
  }

  var canonicalItems = [];
  var seen = {};
  for (var i = 0; i < submittedItems.length; i++) {
    var item = submittedItems[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return refuse("bad_request", MESSAGES.invalidItem);
    }
    var materielId = typeof item.materielId === "string" ? item.materielId : "";
    if (!materielId) {
      return refuse("bad_request", MESSAGES.invalidItem);
    }
    if (seen[materielId]) {
      return refuse("bad_request", MESSAGES.duplicateItem);
    }
    seen[materielId] = true;
    if (!Object.prototype.hasOwnProperty.call(catalogueById, materielId)) {
      return refuse("bad_request", MESSAGES.unknownItem);
    }
    var catalogueEntry = catalogueById[materielId];
    var quantity = item.quantity;
    if (!isInteger(quantity) || quantity < 1) {
      return refuse(
        "bad_request",
        messageFor(MESSAGES.invalidQuantity, catalogueEntry.name),
      );
    }
    if (catalogueEntry.stock <= 0) {
      return refuse(
        "bad_request",
        messageFor(MESSAGES.outOfStock, catalogueEntry.name),
      );
    }
    if (quantity > catalogueEntry.stock) {
      return refuse(
        "bad_request",
        messageFor(MESSAGES.quantityExceedsStock, catalogueEntry.name),
      );
    }
    canonicalItems.push({
      materielId: materielId,
      materielName: catalogueEntry.name,
      quantity: quantity,
    });
  }

  var notes = typeof loan.notes === "string" ? loan.notes : "";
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
      eventId: "",
      eventName: "",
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
  dayOf: dayOf,
  isValidDay: isValidDay,
  codePointLength: codePointLength,
  exploitableStock: exploitableStock,
  decideBorrowerLoanCreate: decideBorrowerLoanCreate,
};
