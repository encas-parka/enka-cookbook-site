/**
 * Formulaire public de contact — normalisation, validation et retention.
 *
 * Module pur (aucun `$app`, `$os`, DOM ni autre lib) partage entre la route
 * `POST /cantines/{slug}/contact`, le cron de purge et les tests Vitest par
 * import direct. Aucun `require` inter-libs (le projet de test est
 * `type: module`) : les petits validateurs sont autonomes.
 *
 * Contrats :
 *   - normalisation : espaces compactes pour le nom et le lieu, `trim` pour
 *     l'email, fins de ligne CRLF/CR -> LF et `trim` pour le message ;
 *   - `requestType` : `event` (proposition d'evenement) ou `other` (defaut
 *     effectif pour une valeur vide ou inconnue) ;
 *   - bornes : nom <= 100, email <= 254 (simple format sans CR/LF ni
 *     caractere de controle), message <= 4000, lieu d'evenement <= 200 ;
 *   - proposition d'evenement : date requise et calendaire (`YYYY-MM-DD`),
 *     nombre de couverts entier optionnel (1..10000 ; 0 ou vide = non
 *     renseigne), lieu optionnel ; pour `other`, les champs evenement sont
 *     jetes (valeurs normalisees vides, aucune erreur) ;
 *   - champ piege `website` non vide -> `honeypot: true` (le visiteur recoit
 *     la confirmation, aucune ecriture) ;
 *   - erreurs par champ avec cles stables (`eventDate`, `eventCovers`,
 *     `eventLocation`, `senderName`, `senderEmail`, `message`) et `errorList`
 *     dans l'ordre fixe du formulaire ;
 *   - retention : 12 mois (365 jours), curseur au format date PocketBase
 *     (`YYYY-MM-DD HH:mm:ss.SSSZ`, separateur espace) pour comparaison en
 *     filtre `updated < {:cutoff}`.
 *
 * Style local conserve par coherence (goja accepte l'ES2020 courant).
 */

var SENDER_NAME_MAX = 100;
var SENDER_EMAIL_MAX = 254;
var MESSAGE_MAX = 4000;
var EVENT_LOCATION_MAX = 200;
var EVENT_COVERS_MAX = 10000;
var HONEYPOT_FIELD = "website";
var REQUEST_TYPES = ["event", "other"];
var FIELD_ORDER = [
  "eventDate",
  "eventCovers",
  "eventLocation",
  "senderName",
  "senderEmail",
  "message",
];
var RETENTION_DAYS = 365;

/**
 * @param {*} raw
 * @returns {string}
 */
function normalizeSenderName(raw) {
  if (raw === undefined || raw === null) return "";
  return String(raw).replace(/\s+/g, " ").trim();
}

/**
 * @param {*} raw
 * @returns {string}
 */
function normalizeSenderEmail(raw) {
  if (raw === undefined || raw === null) return "";
  return String(raw).trim();
}

/**
 * @param {*} raw
 * @returns {string}
 */
function normalizeMessage(raw) {
  if (raw === undefined || raw === null) return "";
  return String(raw).replace(/\r\n?/g, "\n").trim();
}

/**
 * @param {*} raw
 * @returns {"event"|"other"}
 */
function normalizeRequestType(raw) {
  if (raw === undefined || raw === null) return "other";
  var value = String(raw).trim();
  return value === "event" ? "event" : "other";
}

/**
 * Date de l'evenement : `YYYY-MM-DD` tel que fourni par `<input type="date">`.
 *
 * @param {*} raw
 * @returns {string}
 */
function normalizeEventDate(raw) {
  if (raw === undefined || raw === null) return "";
  return String(raw).trim();
}

/**
 * Jour calendaire valide `YYYY-MM-DD` (annee a quatre chiffres, mois 01..12,
 * jour existant dans le mois — 2026-02-31 refuse).
 *
 * @param {*} value
 * @returns {boolean}
 */
function isValidEventDate(value) {
  if (typeof value !== "string") return false;
  var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  var year = Number(match[1]);
  var month = Number(match[2]);
  var day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  var date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Nombre de couverts : saisie texte conservee pour l'echo ; `0` et vide
 * valent tous deux « non renseigne » (chaine vide).
 *
 * @param {*} raw
 * @returns {string}
 */
function normalizeEventCovers(raw) {
  if (raw === undefined || raw === null) return "";
  var value = String(raw).trim();
  if (!value) return "";
  if (/^0+$/.test(value)) return "";
  return value;
}

/**
 * @param {*} raw
 * @returns {string}
 */
function normalizeEventLocation(raw) {
  if (raw === undefined || raw === null) return "";
  return String(raw).replace(/\s+/g, " ").trim();
}

/**
 * Format d'adresse email simple : pas de caractere de controle ni CR/LF,
 * borne 254, un `@` et un point dans le domaine.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isValidEmail(value) {
  if (typeof value !== "string") return false;
  if (/[\r\n\u0000-\u001f\u007f]/.test(value)) return false;
  var email = value.trim();
  if (!email || email.length > SENDER_EMAIL_MAX) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Evalue une soumission brute (valeurs de champs de formulaire).
 *
 * @param {Object} raw { senderName, senderEmail, message, website, requestType,
 *   eventDate, eventCovers, eventLocation }
 * @returns {{ honeypot: boolean, valid: boolean, values: { senderName: string, senderEmail: string, message: string, requestType: "event"|"other", eventDate: string, eventCovers: string, eventLocation: string }, errors: Object, errorList: Array<{ field: string, message: string }> }}
 */
function evaluateSubmission(raw) {
  var input = raw || {};
  var requestType = normalizeRequestType(input.requestType);
  var isEvent = requestType === "event";
  var values = {
    senderName: normalizeSenderName(input.senderName),
    senderEmail: normalizeSenderEmail(input.senderEmail),
    message: normalizeMessage(input.message),
    requestType: requestType,
    eventDate: isEvent ? normalizeEventDate(input.eventDate) : "",
    eventCovers: isEvent ? normalizeEventCovers(input.eventCovers) : "",
    eventLocation: isEvent ? normalizeEventLocation(input.eventLocation) : "",
  };
  var honeypotRaw =
    input[HONEYPOT_FIELD] === undefined || input[HONEYPOT_FIELD] === null
      ? ""
      : String(input[HONEYPOT_FIELD]).trim();

  if (honeypotRaw) {
    return {
      honeypot: true,
      valid: false,
      values: values,
      errors: {},
      errorList: [],
    };
  }

  var errors = {};
  if (isEvent) {
    if (!values.eventDate) {
      errors.eventDate = "Indiquez la date de l'événement.";
    } else if (!isValidEventDate(values.eventDate)) {
      errors.eventDate =
        "Indiquez une date valide pour l'événement (format AAAA-MM-JJ).";
    }
    if (values.eventCovers) {
      if (!/^\d+$/.test(values.eventCovers)) {
        errors.eventCovers = "Indiquez un nombre entier de couverts.";
      } else if (Number(values.eventCovers) > EVENT_COVERS_MAX) {
        errors.eventCovers =
          "Le nombre de couverts ne doit pas dépasser " +
          EVENT_COVERS_MAX +
          ".";
      }
    }
    if (values.eventLocation.length > EVENT_LOCATION_MAX) {
      errors.eventLocation =
        "Le lieu ne doit pas dépasser " + EVENT_LOCATION_MAX + " caractères.";
    }
  }

  if (!values.senderName) {
    errors.senderName = "Indiquez votre nom.";
  } else if (values.senderName.length > SENDER_NAME_MAX) {
    errors.senderName =
      "Le nom ne doit pas dépasser " + SENDER_NAME_MAX + " caractères.";
  }

  if (!values.senderEmail) {
    errors.senderEmail = "Indiquez votre adresse email.";
  } else if (!isValidEmail(values.senderEmail)) {
    errors.senderEmail =
      "Indiquez une adresse email valide (sans retour à la ligne).";
  }

  if (!values.message) {
    errors.message = "Écrivez votre message.";
  } else if (values.message.length > MESSAGE_MAX) {
    errors.message =
      "Le message ne doit pas dépasser " + MESSAGE_MAX + " caractères.";
  }

  var errorList = [];
  for (var i = 0; i < FIELD_ORDER.length; i++) {
    var field = FIELD_ORDER[i];
    if (errors[field]) errorList.push({ field: field, message: errors[field] });
  }

  return {
    honeypot: false,
    valid: errorList.length === 0,
    values: values,
    errors: errors,
    errorList: errorList,
  };
}

/**
 * Curseur de purge (date PocketBase au format espace) : `now - 365 jours`.
 *
 * @param {Date|string|number} [now]
 * @returns {string}
 */
function computeRetentionCutoff(now) {
  var base = now === undefined || now === null ? new Date() : new Date(now);
  var ms = base.getTime();
  if (isNaN(ms)) ms = Date.now();
  return new Date(ms - RETENTION_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .replace("T", " ");
}

module.exports = {
  SENDER_NAME_MAX: SENDER_NAME_MAX,
  SENDER_EMAIL_MAX: SENDER_EMAIL_MAX,
  MESSAGE_MAX: MESSAGE_MAX,
  EVENT_LOCATION_MAX: EVENT_LOCATION_MAX,
  EVENT_COVERS_MAX: EVENT_COVERS_MAX,
  HONEYPOT_FIELD: HONEYPOT_FIELD,
  REQUEST_TYPES: REQUEST_TYPES,
  FIELD_ORDER: FIELD_ORDER,
  RETENTION_DAYS: RETENTION_DAYS,
  normalizeSenderName: normalizeSenderName,
  normalizeSenderEmail: normalizeSenderEmail,
  normalizeMessage: normalizeMessage,
  normalizeRequestType: normalizeRequestType,
  normalizeEventDate: normalizeEventDate,
  isValidEventDate: isValidEventDate,
  normalizeEventCovers: normalizeEventCovers,
  normalizeEventLocation: normalizeEventLocation,
  isValidEmail: isValidEmail,
  evaluateSubmission: evaluateSubmission,
  computeRetentionCutoff: computeRetentionCutoff,
};
