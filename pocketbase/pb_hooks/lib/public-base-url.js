/**
 * Configuration publique de la fonctionnalite pages d'equipes — echec ferme.
 *
 * `ENKA_BASE_URL` fournit la base absolue (canonical, OG, sitemap) ; son
 * absence ou une valeur invalide leve une erreur : aucun repli silencieux
 * vers un autre domaine. `ENKA_PUBLIC_CONTACT_EMAIL` fournit l'adresse de
 * l'association affichee dans le pied de page des pages publiques ; meme
 * regime d'echec ferme.
 *
 * Module CommonJS autonome (aucun `require` inter-lib) : appele dans un
 * handler JSVM via `require(__hooks + "/lib/public-base-url.js")` et importe
 * directement par les tests Vitest (les fonctions de normalisation
 * n'accedent pas a `$os`).
 */

var CONTACT_EMAIL_MAX_LENGTH = 254;

function readEnv(name) {
  if (typeof $os !== "undefined" && $os && typeof $os.getenv === "function") {
    return $os.getenv(name) || "";
  }
  return "";
}

/**
 * Valide et normalise une base publique http(s) absolue, sans slash final.
 * Leve une Error si la valeur est absente ou invalide.
 *
 * @param {string} raw
 * @returns {string}
 */
function normalizePublicBaseUrl(raw) {
  if (typeof raw !== "string") {
    throw new Error("ENKA_BASE_URL manquante ou invalide");
  }
  var value = raw.trim();
  if (!value) {
    throw new Error("ENKA_BASE_URL manquante");
  }
  if (/[\u0000-\u001f\u007f\s]/.test(value)) {
    throw new Error("ENKA_BASE_URL invalide");
  }
  var match = /^(https?):\/\/([^\/?#\s]+)(\/[^?#\s]*)?$/.exec(value);
  if (!match) {
    throw new Error("ENKA_BASE_URL invalide");
  }
  var host = match[2];
  if (!host || host.charAt(0) === "." || host.charAt(host.length - 1) === ".") {
    throw new Error("ENKA_BASE_URL invalide");
  }
  var path = (match[3] || "").replace(/\/+$/, "");
  return match[1] + "://" + host + path;
}

function getPublicBaseUrl() {
  return normalizePublicBaseUrl(readEnv("ENKA_BASE_URL"));
}

/**
 * Format d'adresse email simple, sans caractere de controle ni CR/LF.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isValidEmailAddress(value) {
  if (typeof value !== "string") return false;
  if (/[\r\n\u0000-\u001f\u007f]/.test(value)) return false;
  var email = value.trim();
  if (!email || email.length > CONTACT_EMAIL_MAX_LENGTH) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Valide et normalise l'adresse email de l'association. Leve une Error si
 * absente ou invalide.
 *
 * @param {*} raw
 * @returns {string}
 */
function normalizeContactEmail(raw) {
  var email = typeof raw === "string" ? raw.trim() : "";
  if (!email) {
    throw new Error("ENKA_PUBLIC_CONTACT_EMAIL manquante");
  }
  if (!isValidEmailAddress(email)) {
    throw new Error("ENKA_PUBLIC_CONTACT_EMAIL invalide");
  }
  return email;
}

function getPublicContactEmail() {
  return normalizeContactEmail(readEnv("ENKA_PUBLIC_CONTACT_EMAIL"));
}

module.exports = {
  normalizePublicBaseUrl: normalizePublicBaseUrl,
  getPublicBaseUrl: getPublicBaseUrl,
  isValidEmailAddress: isValidEmailAddress,
  normalizeContactEmail: normalizeContactEmail,
  getPublicContactEmail: getPublicContactEmail,
};
