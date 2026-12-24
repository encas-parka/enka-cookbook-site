/**
 * Slug public d'une page d'equipe — fonctions pures, sans acces base.
 *
 * Le slug est genere cote serveur a la creation de `team_pages` a partir du
 * nom de l'equipe, puis immuable. La resolution des collisions et des slugs
 * reserves appartient a l'appelant (le hook de creation), qui teste les
 * candidats contre la base via `buildSlugCandidate`.
 *
 * Regles : NFD/diacritiques -> minuscules ASCII, separateur `-`, troncature
 * <= 60, repli `equipe`, slugs reserves `contact` et `merci` suffixes,
 * collision -> `-2`, `-3`...
 *
 * Module CommonJS autonome (aucun `require` inter-lib) : appele dans un
 * handler JSVM via `require(__hooks + "/lib/team-page-slug.js")` et importe
 * directement par les tests Vitest.
 */

var MAX_SLUG_LENGTH = 60;
var FALLBACK_SLUG = "equipe";
var RESERVED_SLUGS = ["contact", "merci"];

// Repli sans dependre de String.prototype.normalize (goja) pour les
// ligatures et caracteres que NFD ne decompose pas.
var EXTRA_FOLDING = {
  "\u0153": "oe",
  "\u00e6": "ae",
  "\u00f8": "o",
  "\u00df": "ss",
  "\u0142": "l",
  "\u0111": "d",
  "\u00f0": "d",
  "\u00fe": "th",
};

function foldToAscii(value) {
  var lowered = String(
    value === undefined || value === null ? "" : value,
  ).toLowerCase();
  var decomposed = lowered;
  if (typeof lowered.normalize === "function") {
    try {
      decomposed = lowered.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    } catch (err) {
      decomposed = lowered;
    }
  }
  var out = "";
  for (var i = 0; i < decomposed.length; i++) {
    var ch = decomposed.charAt(i);
    out += EXTRA_FOLDING[ch] !== undefined ? EXTRA_FOLDING[ch] : ch;
  }
  return out;
}

function truncateSlug(value, maxLength) {
  var slug = String(value || "");
  if (slug.length <= maxLength) return slug;
  var cut = slug.slice(0, maxLength);
  cut = cut.replace(/-+$/, "");
  return cut;
}

/**
 * @param {string} name nom d'equipe
 * @returns {string} slug de base (jamais vide, <= 60, sans tiret de bord)
 */
function slugifyTeamName(name) {
  var ascii = foldToAscii(name);
  var slug = ascii.replace(/[^a-z0-9]+/g, "-");
  slug = slug.replace(/^-+/, "").replace(/-+$/, "");
  slug = slug.replace(/-{2,}/g, "-");
  slug = truncateSlug(slug, MAX_SLUG_LENGTH);
  return slug || FALLBACK_SLUG;
}

/**
 * @param {string} slug
 * @returns {boolean}
 */
function isReservedSlug(slug) {
  return RESERVED_SLUGS.indexOf(String(slug || "")) !== -1;
}

/**
 * Suffixe un slug de base pour un essai >= 2, en gardant le total <= 60 et
 * sans laisser de tiret en fin de base tronquee.
 *
 * @param {string} baseSlug
 * @param {number} attempt 2, 3, ...
 * @returns {string}
 */
function suffixSlug(baseSlug, attempt) {
  var number = Math.floor(Number(attempt));
  if (!isFinite(number) || number < 2) return String(baseSlug || "");
  var suffix = "-" + number;
  var base = String(baseSlug || "");
  var room = MAX_SLUG_LENGTH - suffix.length;
  var truncated = truncateSlug(base, room);
  if (!truncated) truncated = FALLBACK_SLUG.slice(0, Math.max(0, room));
  return truncated + suffix;
}

/**
 * Candidat pour un essai donne : essai 1 = base, essais suivants = suffixes.
 *
 * @param {string} baseSlug
 * @param {number} attempt
 * @returns {string}
 */
function buildSlugCandidate(baseSlug, attempt) {
  var number = Math.floor(Number(attempt));
  if (!isFinite(number) || number <= 1) {
    return truncateSlug(
      String(baseSlug || "") || FALLBACK_SLUG,
      MAX_SLUG_LENGTH,
    );
  }
  return suffixSlug(baseSlug, number);
}

module.exports = {
  MAX_SLUG_LENGTH: MAX_SLUG_LENGTH,
  FALLBACK_SLUG: FALLBACK_SLUG,
  RESERVED_SLUGS: RESERVED_SLUGS,
  slugifyTeamName: slugifyTeamName,
  isReservedSlug: isReservedSlug,
  suffixSlug: suffixSlug,
  buildSlugCandidate: buildSlugCandidate,
};
