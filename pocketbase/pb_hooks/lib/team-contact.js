/**
 * Formulaire public de contact — normalisation, validation et retention.
 *
 * Module pur (aucun `$app`, `$os`, DOM ni autre lib) partage entre la route
 * `POST /cantines/{slug}/contact`, le cron de purge et les tests Vitest par
 * import direct. Aucun `require` inter-libs (le projet de test est
 * `type: module`) : les petits validateurs sont autonomes.
 *
 * Contrats :
 *   - normalisation : espaces compactes pour le nom, `trim` pour l'email,
 *     fins de ligne CRLF/CR -> LF et `trim` pour le message ;
 *   - bornes : nom <= 100, email <= 254 (simple format sans CR/LF ni
 *     caractere de controle), message <= 4000 ;
 *   - champ piege `website` non vide -> `honeypot: true` (le visiteur recoit
 *     la confirmation, aucune ecriture) ;
 *   - erreurs par champ avec cles stables (`senderName`, `senderEmail`,
 *     `message`) et `errorList` dans l'ordre fixe du formulaire ;
 *   - retention : 12 mois (365 jours), curseur au format date PocketBase
 *     (`YYYY-MM-DD HH:mm:ss.SSSZ`, separateur espace) pour comparaison en
 *     filtre `updated < {:cutoff}`.
 *
 * Style local conserve par coherence (goja accepte l'ES2020 courant).
 */

var SENDER_NAME_MAX = 100;
var SENDER_EMAIL_MAX = 254;
var MESSAGE_MAX = 4000;
var HONEYPOT_FIELD = "website";
var FIELD_ORDER = ["senderName", "senderEmail", "message"];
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
 * @param {Object} raw { senderName, senderEmail, message, website }
 * @returns {{ honeypot: boolean, valid: boolean, values: { senderName: string, senderEmail: string, message: string }, errors: Object, errorList: Array<{ field: string, message: string }> }}
 */
function evaluateSubmission(raw) {
  var input = raw || {};
  var values = {
    senderName: normalizeSenderName(input.senderName),
    senderEmail: normalizeSenderEmail(input.senderEmail),
    message: normalizeMessage(input.message),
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
  HONEYPOT_FIELD: HONEYPOT_FIELD,
  FIELD_ORDER: FIELD_ORDER,
  RETENTION_DAYS: RETENTION_DAYS,
  normalizeSenderName: normalizeSenderName,
  normalizeSenderEmail: normalizeSenderEmail,
  normalizeMessage: normalizeMessage,
  isValidEmail: isValidEmail,
  evaluateSubmission: evaluateSubmission,
  computeRetentionCutoff: computeRetentionCutoff,
};
