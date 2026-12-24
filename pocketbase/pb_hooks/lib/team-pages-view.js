/**
 * View-model des pages publiques d'equipes — logique pure, aucun record
 * PocketBase, aucun acces `$app`/`$os`.
 *
 * Les gabarits Go (`views/team-pages/*.html`) ne font qu'afficher les
 * valeurs produites ici : titres, meta description tronquee proprement,
 * canonical, balises Open Graph/Twitter, JSON-LD Organization, booleens
 * d'affichage, cartes de l'annuaire, filtre par region, modeles 404 et
 * merci. Les champs sensibles (contactEmail de l'equipe, membres, owners)
 * ne sont jamais copies dans le modele.
 *
 * `jsonLd` est un objet simple : dans un `<script type="application/ld+json">`,
 * `html/template` serialise un objet Go/JS en JSON en echappant `<`, `>`, `&`
 * (pas de `raw` sur des donnees utilisateur).
 *
 * Module CommonJS autonome (aucun `require` inter-lib) : appele dans un
 * handler JSVM via `require(__hooks + "/lib/team-pages-view.js")` et importe
 * directement par les tests Vitest.
 */

var SITE_NAME = "Enka Cookbook";
var DEFAULT_OG_IMAGE_PATH = "/images/og-default.png";
var OG_IMAGE_WIDTH = 1200;
var OG_IMAGE_HEIGHT = 630;
var OG_IMAGE_ALT = "Enka Cookbook — cantines solidaires";
var DIRECTORY_PATH = "/cantines";
var PRIVACY_PATH = "/confidentialite.html";
var META_DESCRIPTION_MAX = 160;
/**
 * CSP portee par `<meta http-equiv="Content-Security-Policy">` dans le
 * document d'apercu (les en-tetes HTTP de la reponse API ne s'appliquent pas
 * au document `srcdoc`). `frame-ancestors` est ignore en meta : omis ici,
 * porte par l'en-tete HTTP de la route d'apercu.
 */
var PREVIEW_CSP =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'";

var REGIONS = [
  { slug: "auvergne-rhone-alpes", label: "Auvergne-Rhône-Alpes" },
  { slug: "bourgogne-franche-comte", label: "Bourgogne-Franche-Comté" },
  { slug: "bretagne", label: "Bretagne" },
  { slug: "centre-val-de-loire", label: "Centre-Val de Loire" },
  { slug: "corse", label: "Corse" },
  { slug: "grand-est", label: "Grand Est" },
  { slug: "hauts-de-france", label: "Hauts-de-France" },
  { slug: "ile-de-france", label: "Île-de-France" },
  { slug: "normandie", label: "Normandie" },
  { slug: "nouvelle-aquitaine", label: "Nouvelle-Aquitaine" },
  { slug: "occitanie", label: "Occitanie" },
  { slug: "pays-de-la-loire", label: "Pays de la Loire" },
  { slug: "provence-alpes-cote-d-azur", label: "Provence-Alpes-Côte d'Azur" },
  { slug: "guadeloupe", label: "Guadeloupe" },
  { slug: "guyane", label: "Guyane" },
  { slug: "martinique", label: "Martinique" },
  { slug: "mayotte", label: "Mayotte" },
  { slug: "la-reunion", label: "La Réunion" },
];

var REGION_SLUGS = REGIONS.map(function (region) {
  return region.slug;
});

var MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];

function cleanText(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/\s+/g, " ")
    .trim();
}

function keepParagraphs(value) {
  return String(value === undefined || value === null ? "" : value).trim();
}

/**
 * Tronque proprement un texte (sur une frontiere de mot, sans ponctuation
 * orpheline en fin de coupe) et ajoute une ellipse.
 *
 * @param {string} value
 * @param {number} maxLength
 * @returns {string}
 */
function truncateText(value, maxLength) {
  var text = cleanText(value);
  var max = Number(maxLength) > 0 ? Math.floor(Number(maxLength)) : 160;
  if (text.length <= max) return text;
  var cut = text.slice(0, max - 1);
  var lastSpace = cut.lastIndexOf(" ");
  if (lastSpace >= Math.floor(max / 2)) {
    cut = cut.slice(0, lastSpace);
  }
  cut = cut.replace(/[\s,.;:!?-]+$/, "");
  return cut + "…";
}

function isKnownRegion(slug) {
  return REGION_SLUGS.indexOf(String(slug || "")) !== -1;
}

function getRegionLabel(slug) {
  for (var i = 0; i < REGIONS.length; i++) {
    if (REGIONS[i].slug === slug) return REGIONS[i].label;
  }
  return "";
}

function regionOptions() {
  return REGIONS.map(function (region) {
    return { slug: region.slug, label: region.label };
  });
}

function extractDateParts(value) {
  var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(
    String(value === undefined || value === null ? "" : value),
  );
  if (!match) return null;
  var month = Number(match[2]);
  var day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return {
    year: Number(match[1]),
    month: month,
    day: day,
    iso: match[1] + "-" + match[2] + "-" + match[3],
  };
}

function formatDayMonth(parts, includeYear) {
  var text = parts.day + " " + MONTHS[parts.month - 1];
  return includeYear ? text + " " + parts.year : text;
}

/**
 * Formate une periode en francais, sans jour de semaine :
 * « Le 12 mars », « Du 12 au 14 mars 2026 ». Lecture lexicale du prefixe
 * `YYYY-MM-DD` (sans passage UTC), meme logique que `formatDateRange` cote
 * client.
 *
 * @param {string} start
 * @param {string} end
 * @param {Date} [now]
 * @returns {string}
 */
function formatPublicDateRange(start, end, now) {
  var startParts = extractDateParts(start);
  var endParts = extractDateParts(end);
  if (!startParts && !endParts) return "";

  var currentYear = (now || new Date()).getFullYear();
  var startYear = startParts ? startParts.year : undefined;
  var endYear = endParts ? endParts.year : undefined;
  var sameYear =
    startYear !== undefined && endYear !== undefined && startYear === endYear;
  var spansYears =
    startYear !== undefined && endYear !== undefined && startYear !== endYear;
  var startIncludesYear =
    spansYears ||
    (startYear !== undefined && startYear !== currentYear && !sameYear);
  var endIncludesYear =
    spansYears || (endYear !== undefined && endYear !== currentYear);

  if (!startParts && endParts) {
    return "Jusqu'au " + formatDayMonth(endParts, endIncludesYear);
  }
  if (startParts && !endParts) {
    return "Le " + formatDayMonth(startParts, startIncludesYear);
  }
  if (startParts.iso === endParts.iso) {
    return "Le " + formatDayMonth(endParts, endIncludesYear);
  }
  if (sameYear && startParts.month === endParts.month) {
    return (
      "Du " +
      startParts.day +
      " au " +
      formatDayMonth(endParts, endIncludesYear)
    );
  }
  return (
    "Du " +
    formatDayMonth(startParts, startIncludesYear) +
    " au " +
    formatDayMonth(endParts, endIncludesYear)
  );
}

function buildSocialMeta(title, description, canonical, baseUrl) {
  var image = baseUrl + DEFAULT_OG_IMAGE_PATH;
  return {
    og: {
      title: title,
      description: description,
      url: canonical,
      type: "website",
      siteName: SITE_NAME,
      locale: "fr_FR",
      image: image,
      imageWidth: OG_IMAGE_WIDTH,
      imageHeight: OG_IMAGE_HEIGHT,
      imageAlt: OG_IMAGE_ALT,
    },
    twitter: {
      card: "summary_large_image",
      title: title,
      description: description,
      image: image,
    },
  };
}

function baseModel(associationEmail) {
  return {
    siteName: SITE_NAME,
    associationEmail: associationEmail,
    directoryUrl: DIRECTORY_PATH,
    privacyUrl: PRIVACY_PATH,
    canonical: "",
    robots: "",
    metaDescription: "",
    og: null,
    twitter: null,
    jsonLd: null,
    preview: false,
    metaCsp: "",
    /** Prefixe des URLs d'assets (vide en page publique = relatif). */
    assetBase: "",
  };
}

function genericMetaDescription(teamName, city) {
  if (city) {
    return cleanText(teamName) + " — cantine solidaire à " + city;
  }
  return cleanText(teamName) + " — cantine solidaire";
}

/**
 * Modele d'une page d'equipe publiee.
 *
 * @param {Object} options
 * @param {Object} options.team  { name, city, region, summary, body }
 * @param {Object} options.page  { slug, contactFormEnabled }
 * @param {string} options.baseUrl base publique normalisee, sans slash final
 * @param {string} options.associationEmail email public de l'association
 * @param {Array}  [options.events] evenements publics deja filtres (champs publics)
 * @param {Date}   [options.now]
 * @param {boolean} [options.preview] apercu owner : non indexable, sans
 *                 canonical ni action de formulaire, assets absolus
 * @param {boolean} [options.errorPage] re-rendu 200 du formulaire en erreur :
 *                 non indexable, sans canonical/OG/Twitter/JSON-LD (aucune
 *                 URL absolue : la base publique peut manquer)
 * @param {{ values?: Object, errors?: Object }} [options.contactForm] saisie
 *                 conservee et erreurs par champ (`senderName`,
 *                 `senderEmail`, `message`)
 * @returns {Object}
 */
function buildTeamPageModel(options) {
  var input = options || {};
  var teamInput = input.team || {};
  var pageInput = input.page || {};
  var baseUrl = String(input.baseUrl || "").replace(/\/+$/, "");
  var associationEmail = String(input.associationEmail || "");
  var preview = input.preview === true;
  var errorPage = input.errorPage === true;
  var slug = String(pageInput.slug || "");
  var name = String(
    teamInput.name === undefined || teamInput.name === null
      ? ""
      : teamInput.name,
  ).trim();
  var city = cleanText(teamInput.city);
  var region = String(teamInput.region || "").trim();
  var regionLabel = getRegionLabel(region);
  var summary = keepParagraphs(teamInput.summary);
  var body = keepParagraphs(teamInput.body);
  var contactFormEnabled = pageInput.contactFormEnabled !== false;

  var title = city
    ? name + " — " + city + " | " + SITE_NAME
    : name + " | " + SITE_NAME;
  var metaDescription = truncateText(
    summary || body || genericMetaDescription(name, city),
    META_DESCRIPTION_MAX,
  );
  var canonical =
    preview || errorPage ? "" : baseUrl + DIRECTORY_PATH + "/" + slug;
  var pageUrl = baseUrl + DIRECTORY_PATH + "/" + slug;
  var social = buildSocialMeta(title, metaDescription, pageUrl, baseUrl);

  var organization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: name,
    url: pageUrl,
    address: {
      "@type": "PostalAddress",
      addressLocality: city,
      addressCountry: "FR",
    },
  };
  if (cleanText(summary)) {
    organization.description = cleanText(summary);
  }

  var rawEvents = Array.isArray(input.events) ? input.events : [];
  var events = [];
  for (var i = 0; i < rawEvents.length; i++) {
    var rawEvent = rawEvents[i] || {};
    var eventName = cleanText(rawEvent.name);
    if (!eventName) continue;
    events.push({
      name: eventName,
      description: keepParagraphs(rawEvent.description),
      datesText: formatPublicDateRange(
        rawEvent.dateStart,
        rawEvent.dateEnd,
        input.now,
      ),
      location: cleanText(rawEvent.location),
    });
  }

  var formInput = input.contactForm || {};
  var formValuesInput = formInput.values || {};
  var formErrorsInput = formInput.errors || {};
  var contactValues = {
    senderName: String(formValuesInput.senderName || ""),
    senderEmail: String(formValuesInput.senderEmail || ""),
    message: String(formValuesInput.message || ""),
  };
  var contactErrors = {};
  var contactErrorList = [];
  var errorFields = ["senderName", "senderEmail", "message"];
  for (var f = 0; f < errorFields.length; f++) {
    var errorField = errorFields[f];
    if (formErrorsInput[errorField]) {
      var errorMessage = String(formErrorsInput[errorField]);
      contactErrors[errorField] = errorMessage;
      contactErrorList.push(errorMessage);
    }
  }

  var metaParts = [];
  if (city) metaParts.push(city);
  if (regionLabel) metaParts.push(regionLabel);

  var model = baseModel(associationEmail);
  model.title = title;
  model.metaDescription = metaDescription;
  model.canonical = canonical;
  model.robots = preview || errorPage ? "noindex" : "";
  model.preview = preview;
  model.metaCsp = preview ? PREVIEW_CSP : "";
  model.assetBase = preview ? baseUrl : "";
  model.og = errorPage ? null : social.og;
  model.twitter = errorPage ? null : social.twitter;
  model.jsonLd = errorPage ? null : organization;
  model.team = {
    name: name,
    city: city,
    region: region,
    regionLabel: regionLabel,
    meta: metaParts.join(" · "),
    summary: summary,
    body: body,
    slug: slug,
    pageUrl: pageUrl,
  };
  model.contactFormEnabled = contactFormEnabled;
  model.contactAction = preview ? "" : DIRECTORY_PATH + "/" + slug + "/contact";
  model.contactValues = contactValues;
  model.contactErrors = contactErrors;
  model.contactErrorList = contactErrorList;
  model.contactHasErrors = contactErrorList.length > 0;
  model.contactAria = {
    senderName: contactErrors.senderName ? "senderName-error" : "",
    senderEmail: contactErrors.senderEmail ? "senderEmail-error" : "",
    message: contactErrors.message
      ? "message-error message-hint"
      : "message-hint",
  };
  model.events = events;
  model.eventsEmpty = events.length === 0;
  return model;
}

function compareByName(a, b) {
  var left = cleanText(a && a.name).toLowerCase();
  var right = cleanText(b && b.name).toLowerCase();
  if (left < right) return -1;
  if (left > right) return 1;
  var leftSlug = String((a && a.slug) || "");
  var rightSlug = String((b && b.slug) || "");
  if (leftSlug < rightSlug) return -1;
  if (leftSlug > rightSlug) return 1;
  return 0;
}

/**
 * Modele de l'annuaire `/cantines` (liste complete ou filtree par region).
 * Le filtre region est applique ici : une region inconnue ou absente rend la
 * liste complete, une region connue filtre sur `team.region`.
 *
 * @param {Object} options
 * @param {Array}  options.teams equipes publiees { name, city, region, summary, slug }
 * @param {string} options.baseUrl
 * @param {string} options.associationEmail
 * @param {string} [options.regionFilter]
 * @returns {Object}
 */
function buildDirectoryModel(options) {
  var input = options || {};
  var baseUrl = String(input.baseUrl || "").replace(/\/+$/, "");
  var associationEmail = String(input.associationEmail || "");
  var rawRegion = String(input.regionFilter || "").trim();
  var filteredRegion = isKnownRegion(rawRegion) ? rawRegion : "";
  var regionLabel = filteredRegion ? getRegionLabel(filteredRegion) : "";

  var sourceTeams = Array.isArray(input.teams) ? input.teams.slice() : [];
  sourceTeams.sort(compareByName);

  var cards = [];
  for (var i = 0; i < sourceTeams.length; i++) {
    var team = sourceTeams[i] || {};
    var slug = String(team.slug || "");
    var region = String(team.region || "");
    if (filteredRegion && region !== filteredRegion) continue;
    var cardRegionLabel = getRegionLabel(region);
    var cardMetaParts = [];
    if (cleanText(team.city)) cardMetaParts.push(cleanText(team.city));
    if (cardRegionLabel) cardMetaParts.push(cardRegionLabel);
    cards.push({
      name: cleanText(team.name),
      city: cleanText(team.city),
      region: region,
      regionLabel: cardRegionLabel,
      meta: cardMetaParts.join(" · "),
      summary: keepParagraphs(team.summary),
      slug: slug,
      pageUrl: baseUrl + DIRECTORY_PATH + "/" + slug,
    });
  }

  var title = filteredRegion
    ? "Cantines — " + regionLabel + " | " + SITE_NAME
    : "Cantines — annuaire | " + SITE_NAME;
  var metaDescription = filteredRegion
    ? "Cantines solidaires publiées en " + regionLabel + " — " + SITE_NAME + "."
    : "Annuaire des cantines solidaires publiées — " + SITE_NAME + ".";
  var canonical = filteredRegion
    ? baseUrl + DIRECTORY_PATH + "?region=" + filteredRegion
    : baseUrl + DIRECTORY_PATH;
  var social = buildSocialMeta(title, metaDescription, canonical, baseUrl);

  var model = baseModel(associationEmail);
  model.title = title;
  model.heading = "Cantines";
  model.metaDescription = metaDescription;
  model.canonical = canonical;
  model.robots = filteredRegion ? "noindex, follow" : "";
  model.og = social.og;
  model.twitter = social.twitter;
  model.cards = cards;
  model.filtered = Boolean(filteredRegion);
  model.selectedRegion = filteredRegion;
  model.regionOptions = regionOptions();
  model.showAllLink = Boolean(filteredRegion);
  model.emptyMessage =
    cards.length > 0
      ? ""
      : filteredRegion
        ? "Aucune équipe dans cette région pour le moment"
        : "Aucune équipe publiée pour le moment";
  return model;
}

/**
 * Modele de la page 404 (autonome, non indexable).
 *
 * @param {Object} options
 * @param {string} options.associationEmail
 * @returns {Object}
 */
function buildNotFoundModel(options) {
  var input = options || {};
  var model = baseModel(String(input.associationEmail || ""));
  model.title = "Page introuvable | " + SITE_NAME;
  model.heading = "Page introuvable";
  model.message = "Cette page n'existe pas ou n'est plus disponible.";
  model.robots = "noindex";
  return model;
}

/**
 * Modele de la page de confirmation d'envoi `/cantines/{slug}/merci`.
 *
 * @param {Object} options
 * @param {string} options.teamName
 * @param {string} options.slug
 * @param {string} options.associationEmail
 * @returns {Object}
 */
function buildThanksModel(options) {
  var input = options || {};
  var teamName = cleanText(input.teamName);
  var slug = String(input.slug || "");
  var model = baseModel(String(input.associationEmail || ""));
  model.title = "Message envoyé — " + teamName + " | " + SITE_NAME;
  model.heading = "Message envoyé — " + teamName;
  model.message =
    "Votre message a bien été envoyé. L'équipe vous répondra par email.";
  model.robots = "noindex";
  model.teamUrl = DIRECTORY_PATH + "/" + slug;
  return model;
}

module.exports = {
  SITE_NAME: SITE_NAME,
  REGIONS: REGIONS,
  REGION_SLUGS: REGION_SLUGS,
  isKnownRegion: isKnownRegion,
  getRegionLabel: getRegionLabel,
  truncateText: truncateText,
  formatPublicDateRange: formatPublicDateRange,
  PREVIEW_CSP: PREVIEW_CSP,
  buildTeamPageModel: buildTeamPageModel,
  buildDirectoryModel: buildDirectoryModel,
  buildNotFoundModel: buildNotFoundModel,
  buildThanksModel: buildThanksModel,
};
