/**
 * View-model des pages publiques d'equipes — logique pure, aucun record
 * PocketBase, aucun acces `$app`/`$os`.
 *
 * Les gabarits Go (`views/team-pages/*.html`) ne font qu'afficher les
 * valeurs produites ici : titres, meta description tronquee proprement,
 * canonical, balises Open Graph/Twitter, JSON-LD Organization, booleens
 * d'affichage, cartes de l'annuaire, filtre par region, modeles 404, merci et
 * conversation a jeton (chronologie minimale date/canal, jamais les corps).
 * Toutes les valeurs publiques viennent de la page (`team_pages` :
 * name, city, department, annonces, region, summary, body) ; les champs
 * sensibles (contactEmail, membres, owners) ne sont jamais copies dans le
 * modele.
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

// Slugs de theme connus (vide/inconnu -> enka).
var KNOWN_THEMES = [
  "enka",
  "ocean",
  "foret",
  "ambre",
  "aubergine",
  "corail",
  "ardoise",
  "nuit",
  "cave",
];
// Tailles de titre connues (vide/inconnu -> normal).
var KNOWN_HEADING_SIZES = ["compact", "normal", "large"];

// Textes par defaut des sections — definis une seule fois ici, exportes pour
// que l'ecran client les pre-remplisse a l'identique.
var DEFAULT_SECTION_ABOUT_TITLE = "À propos";
var DEFAULT_SECTION_ANNONCES_TITLE = "Annonces";
var DEFAULT_SECTION_CANTINES_TITLE = "Nos prochaines cantines";
var DEFAULT_SECTION_CONTACT_TITLE = "Nous contacter";
var DEFAULT_CONTACT_FORM_INTRO =
  "Vous souhaitez proposer à cette équipe de cuisiner pour un événement ? Écrivez-lui via ce formulaire.";
var DEFAULT_OG_IMAGE_PATH = "/images/og-default.png";
var OG_IMAGE_WIDTH = 1200;
var OG_IMAGE_HEIGHT = 630;
var OG_IMAGE_ALT = "Enka Cookbook — cantines solidaires";
var DIRECTORY_PATH = "/cantines";
var PRIVACY_PATH = "/confidentialite.html";
var META_DESCRIPTION_MAX = 160;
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

// Mois français alignés sur `team-page-events.js` (formatage sans Intl).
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

/** Dernier dimanche du mois (index 0 = janvier), a 01:00 UTC. */
function lastSundayUtc(year, monthIndex) {
  var last = new Date(Date.UTC(year, monthIndex + 1, 0));
  var lastDate = last.getUTCDate() - last.getUTCDay();
  return Date.UTC(year, monthIndex, lastDate, 1, 0, 0, 0);
}

/**
 * Decalage horaire de Paris pour un instant UTC (+60 min CET, +120 min CEST),
 * arithmetique pure independante du fuseau du processus.
 */
function parisOffsetMinutes(instantMs) {
  var year = new Date(instantMs).getUTCFullYear();
  var dstStart = lastSundayUtc(year, 2);
  var dstEnd = lastSundayUtc(year, 9);
  return instantMs >= dstStart && instantMs < dstEnd ? 120 : 60;
}

function parseUtcInstantMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  var textValue = String(
    value === undefined || value === null ? "" : value,
  ).trim();
  if (!textValue) return NaN;
  var match =
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?\s*Z?$/.exec(
      textValue,
    );
  if (!match) return Date.parse(textValue);
  var fraction = match[7] || "";
  while (fraction.length < 3) fraction += "0";
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4] || 0),
    Number(match[5] || 0),
    Number(match[6] || 0),
    Number(fraction || 0),
  );
}

/**
 * Date d'un instant en journee locale Europe/Paris, formatee en francais
 * (« 24 décembre 2026 »), sans dependre du fuseau du processus ni d'Intl.
 */
function formatParisDayLabel(value) {
  var instantMs = parseUtcInstantMs(value);
  if (isNaN(instantMs)) return "";
  var local = new Date(instantMs + parisOffsetMinutes(instantMs) * 60000);
  var month = local.getUTCMonth() + 1;
  return (
    local.getUTCDate() + " " + MONTHS[month - 1] + " " + local.getUTCFullYear()
  );
}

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

function isKnownTheme(slug) {
  return (
    KNOWN_THEMES.indexOf(
      String(slug || "")
        .trim()
        .toLowerCase(),
    ) !== -1
  );
}

function resolveTheme(slug) {
  var value = String(slug === undefined || slug === null ? "" : slug)
    .trim()
    .toLowerCase();
  return isKnownTheme(value) ? value : "enka";
}

function isKnownHeadingSize(size) {
  return (
    KNOWN_HEADING_SIZES.indexOf(
      String(size || "")
        .trim()
        .toLowerCase(),
    ) !== -1
  );
}

function resolveHeadingSize(size) {
  var value = String(size === undefined || size === null ? "" : size)
    .trim()
    .toLowerCase();
  return isKnownHeadingSize(value) ? value : "normal";
}

function getRegionLabel(slug) {
  for (var i = 0; i < REGIONS.length; i++) {
    if (REGIONS[i].slug === slug) return REGIONS[i].label;
  }
  return "";
}

function regionOptions(pages) {
  var present = {};
  var source = Array.isArray(pages) ? pages : [];
  for (var i = 0; i < source.length; i++) {
    var region = String((source[i] && source[i].region) || "").trim();
    if (isKnownRegion(region)) present[region] = true;
  }
  var result = [];
  for (var j = 0; j < REGIONS.length; j++) {
    if (present[REGIONS[j].slug]) {
      result.push({ slug: REGIONS[j].slug, label: REGIONS[j].label });
    }
  }
  return result;
}

function buildSocialMeta(
  title,
  description,
  canonical,
  baseUrl,
  bannerUrl,
  pageName,
) {
  var hasBanner = Boolean(bannerUrl);
  var image = hasBanner ? bannerUrl : baseUrl + DEFAULT_OG_IMAGE_PATH;
  var imageAlt = hasBanner ? String(pageName || "") : OG_IMAGE_ALT;
  return {
    og: {
      title: title,
      description: description,
      url: canonical,
      type: "website",
      siteName: SITE_NAME,
      locale: "fr_FR",
      image: image,
      imageWidth: hasBanner ? 0 : OG_IMAGE_WIDTH,
      imageHeight: hasBanner ? 0 : OG_IMAGE_HEIGHT,
      imageAlt: imageAlt,
    },
    twitter: {
      card: "summary_large_image",
      title: title,
      description: description,
      image: image,
    },
  };
}

/**
 * Construit l'objet `page` du modele a partir d'un record `team_pages`.
 * Point unique pour la route `/cantines/{slug}` et le re-rendu d'erreur du
 * formulaire de contact : evite les modeles partiels (Enka/titres par defaut).
 *
 * @param {Object} record record PocketBase (ou objet avec getString/get/getBool)
 * @returns {Object}
 */
function buildPageInput(record) {
  var r = record || {};
  var getter =
    typeof r.getString === "function"
      ? r.getString.bind(r)
      : function () {
          return "";
        };
  var boolGetter =
    typeof r.get === "function"
      ? r.get.bind(r)
      : function () {
          return undefined;
        };
  var id =
    r && r.id ? String(r.id) : typeof r.getId === "function" ? r.getId() : "";
  return {
    id: id,
    name: getter("name") || "",
    city: getter("city") || "",
    department: getter("department") || "",
    annonces: getter("annonces") || "",
    region: getter("region") || "",
    summary: getter("summary") || "",
    body: getter("body") || "",
    slug: getter("slug") || "",
    contactFormEnabled: r.getBool ? r.getBool("contactFormEnabled") : true,
    theme: getter("theme") || "",
    headingSize: getter("headingSize") || "",
    headingUnderline: boolGetter("headingUnderline"),
    headingCapitalize: boolGetter("headingCapitalize"),
    sectionAboutTitle: getter("sectionAboutTitle") || "",
    sectionAnnoncesTitle: getter("sectionAnnoncesTitle") || "",
    sectionCantinesTitle: getter("sectionCantinesTitle") || "",
    sectionContactTitle: getter("sectionContactTitle") || "",
    contactFormIntro: getter("contactFormIntro") || "",
    logo: getter("logo") || "",
    banner: getter("banner") || "",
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
    /** Prefixe des URLs d'assets (vide en page publique = relatif). */
    assetBase: "",
    /** Classes de <body> (theme, taille, soulignement, majuscules). */
    bodyClass: "",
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
 * Toutes les donnees publiques viennent de la page (`team_pages`) : la page
 * publique ne lit plus le contenu de `teams`.
 *
 * @param {Object} options
 * @param {Object} options.page  { name, city, department, annonces, region,
 *                 summary, body, slug, contactFormEnabled }
 * @param {string} options.baseUrl base publique normalisee, sans slash final
 * @param {string} options.associationEmail email public de l'association
 * @param {boolean} [options.publicEventsEnabled] affiche le bloc des prochaines
 *                 cantines (defaut vrai pour retrocompat)
 * @param {Array}  [options.events] cartes d'evenements publies produites par
 *                 `team-page-events.js` : `{ name, description, datesText,
 *                 location }` (champs publics uniquement, dates deja
 *                 formatees par la lib)
 * @param {Date}   [options.now]
 * @param {boolean} [options.errorPage] re-rendu 200 du formulaire en erreur :
 *                 non indexable, sans canonical/OG/Twitter/JSON-LD (aucune
 *                 URL absolue : la base publique peut manquer)
 * @param {{ values?: Object, errors?: Object }} [options.contactForm] saisie
 *                 conservee et erreurs par champ (`senderName`,
 *                 `senderEmail`, `message`, `requestType`, `eventDate`,
 *                 `eventCovers`, `eventLocation`)
 * @returns {Object}
 */
function buildTeamPageModel(options) {
  var input = options || {};
  var pageInput = input.page || {};
  var baseUrl = String(input.baseUrl || "").replace(/\/+$/, "");
  var associationEmail = String(input.associationEmail || "");
  var errorPage = input.errorPage === true;
  var slug = String(pageInput.slug || "");
  var name = cleanText(pageInput.name);
  var city = cleanText(pageInput.city);
  var department = cleanText(pageInput.department);
  var annonces = keepParagraphs(pageInput.annonces);
  var region = String(pageInput.region || "").trim();
  var regionLabel = getRegionLabel(region);
  var summary = keepParagraphs(pageInput.summary);
  var body = keepParagraphs(pageInput.body);
  var contactFormEnabled = pageInput.contactFormEnabled !== false;

  var theme = resolveTheme(pageInput.theme);
  var headingSize = resolveHeadingSize(pageInput.headingSize);
  var headingUnderline = pageInput.headingUnderline !== false;
  var headingCapitalize = pageInput.headingCapitalize === true;

  var sectionAboutTitle = cleanText(pageInput.sectionAboutTitle);
  if (!sectionAboutTitle) sectionAboutTitle = DEFAULT_SECTION_ABOUT_TITLE;
  var sectionAnnoncesTitle = cleanText(pageInput.sectionAnnoncesTitle);
  if (!sectionAnnoncesTitle)
    sectionAnnoncesTitle = DEFAULT_SECTION_ANNONCES_TITLE;
  var sectionCantinesTitle = cleanText(pageInput.sectionCantinesTitle);
  if (!sectionCantinesTitle)
    sectionCantinesTitle = DEFAULT_SECTION_CANTINES_TITLE;
  var sectionContactTitle = cleanText(pageInput.sectionContactTitle);
  if (!sectionContactTitle) sectionContactTitle = DEFAULT_SECTION_CONTACT_TITLE;
  var contactFormIntro = keepParagraphs(pageInput.contactFormIntro);
  if (!contactFormIntro) contactFormIntro = DEFAULT_CONTACT_FORM_INTRO;

  var recordId = String(pageInput.id || "").trim();
  var logoFile = String(pageInput.logo || "").trim();
  var bannerFile = String(pageInput.banner || "").trim();
  var fileUrl = function (file) {
    return recordId && file
      ? "/api/files/team_pages/" + recordId + "/" + file
      : "";
  };
  var logoUrl = fileUrl(logoFile);
  var bannerUrl = fileUrl(bannerFile);
  var bannerAbsoluteUrl = bannerUrl ? baseUrl + bannerUrl : "";

  var bodyClasses = ["theme-" + theme, "heading-size-" + headingSize];
  if (headingUnderline) bodyClasses.push("heading-underline");
  else bodyClasses.push("heading-no-underline");
  if (headingCapitalize) bodyClasses.push("heading-uppercase");
  var bodyClass = bodyClasses.join(" ");
  var publicEventsEnabled =
    (input.publicEventsEnabled !== undefined
      ? input.publicEventsEnabled
      : pageInput.publicEventsEnabled) !== false;

  var title = city
    ? name + " — " + city + " | " + SITE_NAME
    : name + " | " + SITE_NAME;
  var metaDescription = truncateText(
    summary || body || genericMetaDescription(name, city),
    META_DESCRIPTION_MAX,
  );
  var canonical = errorPage ? "" : baseUrl + DIRECTORY_PATH + "/" + slug;
  var pageUrl = baseUrl + DIRECTORY_PATH + "/" + slug;
  var social = buildSocialMeta(
    title,
    metaDescription,
    pageUrl,
    baseUrl,
    bannerAbsoluteUrl,
    name,
  );

  var organization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: name,
    url: pageUrl,
    address: {
      "@type": "PostalAddress",
      addressLocality: city,
      addressRegion: regionLabel,
      addressCountry: "FR",
    },
  };
  if (cleanText(summary)) {
    organization.description = cleanText(summary);
  }

  var rawEvents = Array.isArray(input.events) ? input.events : [];
  var events = [];
  if (publicEventsEnabled) {
    for (var i = 0; i < rawEvents.length; i++) {
      var rawEvent = rawEvents[i] || {};
      var eventName = cleanText(rawEvent.name);
      if (!eventName) continue;
      events.push({
        name: eventName,
        description: keepParagraphs(rawEvent.description),
        datesText: cleanText(rawEvent.datesText),
        location: cleanText(rawEvent.location),
      });
    }
  }

  var formInput = input.contactForm || {};
  var formValuesInput = formInput.values || {};
  var formErrorsInput = formInput.errors || {};
  var contactValues = {
    senderName: String(formValuesInput.senderName || ""),
    senderEmail: String(formValuesInput.senderEmail || ""),
    subject: String(formValuesInput.subject || ""),
    message: String(formValuesInput.message || ""),
    requestType: formValuesInput.requestType === "event" ? "event" : "other",
    eventDate: String(formValuesInput.eventDate || ""),
    eventCovers:
      formValuesInput.eventCovers === undefined ||
      formValuesInput.eventCovers === null
        ? ""
        : String(formValuesInput.eventCovers),
    eventLocation: String(formValuesInput.eventLocation || ""),
  };
  var contactErrors = {};
  var contactErrorList = [];
  var errorFields = [
    "eventDate",
    "eventCovers",
    "eventLocation",
    "senderName",
    "senderEmail",
    "subject",
    "message",
  ];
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
  if (department) metaParts.push(department);
  if (regionLabel) metaParts.push(regionLabel);

  var model = baseModel(associationEmail);
  model.title = title;
  model.metaDescription = metaDescription;
  model.canonical = canonical;
  model.robots = errorPage ? "noindex" : "";
  model.assetBase = "";
  model.bodyClass = bodyClass;
  model.og = errorPage ? null : social.og;
  model.twitter = errorPage ? null : social.twitter;
  model.jsonLd = errorPage ? null : organization;
  model.page = {
    name: name,
    city: city,
    department: department,
    annonces: annonces,
    region: region,
    regionLabel: regionLabel,
    meta: metaParts.join(" · "),
    summary: summary,
    body: body,
    slug: slug,
    pageUrl: pageUrl,
    theme: theme,
    headingSize: headingSize,
    headingUnderline: headingUnderline,
    headingCapitalize: headingCapitalize,
    sectionAboutTitle: sectionAboutTitle,
    sectionAnnoncesTitle: sectionAnnoncesTitle,
    sectionCantinesTitle: sectionCantinesTitle,
    sectionContactTitle: sectionContactTitle,
    contactFormIntro: contactFormIntro,
    logoUrl: logoUrl,
    bannerUrl: bannerUrl,
  };
  model.contactFormEnabled = contactFormEnabled;
  model.contactAction = DIRECTORY_PATH + "/" + slug + "/contact";
  model.contactValues = contactValues;
  model.contactErrors = contactErrors;
  model.contactErrorList = contactErrorList;
  model.contactHasErrors = contactErrorList.length > 0;
  model.contactAria = {
    senderName: contactErrors.senderName ? "senderName-error" : "",
    senderEmail: contactErrors.senderEmail ? "senderEmail-error" : "",
    subject: contactErrors.subject ? "subject-error" : "",
    message: contactErrors.message
      ? "message-error message-hint"
      : "message-hint",
    eventDate: contactErrors.eventDate ? "eventDate-error" : "",
    eventCovers: contactErrors.eventCovers ? "eventCovers-error" : "",
    eventLocation: contactErrors.eventLocation ? "eventLocation-error" : "",
  };
  model.publicEventsEnabled = publicEventsEnabled;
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
 * liste complete, une region connue filtre sur `page.region`. Les cartes
 * viennent des pages publiques (`team_pages`), jamais de `teams`.
 *
 * @param {Object} options
 * @param {Array}  options.pages pages publiees { name, city, department,
 *                 region, summary, slug }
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

  var sourcePages = Array.isArray(input.pages) ? input.pages.slice() : [];
  sourcePages.sort(compareByName);

  var cards = [];
  for (var i = 0; i < sourcePages.length; i++) {
    var page = sourcePages[i] || {};
    var slug = String(page.slug || "");
    var region = String(page.region || "");
    if (filteredRegion && region !== filteredRegion) continue;
    var cardRegionLabel = getRegionLabel(region);
    var cardCity = cleanText(page.city);
    var cardDepartment = cleanText(page.department);
    var cardMetaParts = [];
    if (cardCity) cardMetaParts.push(cardCity);
    if (cardDepartment) cardMetaParts.push(cardDepartment);
    if (cardRegionLabel) cardMetaParts.push(cardRegionLabel);
    var cardRecordId = String(page.id || "").trim();
    var cardLogoFile = String(page.logo || "").trim();
    var cardLogoUrl =
      cardRecordId && cardLogoFile
        ? "/api/files/team_pages/" + cardRecordId + "/" + cardLogoFile
        : "";
    cards.push({
      name: cleanText(page.name),
      city: cardCity,
      department: cardDepartment,
      region: region,
      regionLabel: cardRegionLabel,
      meta: cardMetaParts.join(" · "),
      summary: keepParagraphs(page.summary),
      slug: slug,
      pageUrl: baseUrl + DIRECTORY_PATH + "/" + slug,
      logoUrl: cardLogoUrl,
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
  model.regionOptions = regionOptions(sourcePages);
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
 * Modele de la page de conversation du lien a jeton
 * (`/cantines/{slug}/conversation/{token}`). Minimal par construction :
 * uniquement le nom public de l'equipe, l'objet, la chronologie
 * date/canal (`timeline` de `team-conversation.js::buildTimeline`) et le
 * formulaire de reponse — jamais un corps de message existant, ni le nom ou
 * l'email du visiteur.
 *
 * @param {Object} options
 * @param {Object} [options.page] { name } nom public (peut etre vide)
 * @param {string} [options.subject]
 * @param {Array<{date: string, author: string}>} [options.timeline]
 * @param {boolean} [options.confirmation] banniere apres envoi (`?envoye=1`)
 * @param {string} [options.associationEmail]
 * @param {string} [options.formAction] action du formulaire (token deja encode)
 * @param {{ values?: { body?: string }, errors?: { body?: string } }} [options.form]
 * @returns {Object}
 */
function buildConversationModel(options) {
  var input = options || {};
  var pageInput = input.page || {};
  var teamName = cleanText(pageInput.name);
  var subject = String(
    input.subject === undefined || input.subject === null ? "" : input.subject,
  ).trim();
  var confirmation = input.confirmation === true;
  var timeline = Array.isArray(input.timeline) ? input.timeline : [];
  var formInput = input.form || {};
  var formValuesInput = formInput.values || {};
  var formErrorsInput = formInput.errors || {};

  var entries = [];
  for (var i = 0; i < timeline.length; i++) {
    var rawEntry = timeline[i] || {};
    var author =
      String(rawEntry.author || "") === "visitor" ? "visitor" : "team";
    var authorText;
    if (author === "visitor") {
      authorText =
        i === 0 ? "Votre message" : "Votre message (envoyé depuis cette page)";
    } else {
      authorText = "Réponse de l'équipe (envoyée par email)";
    }
    entries.push({
      dateText: formatParisDayLabel(rawEntry.date),
      authorText: authorText,
    });
  }

  var title =
    (teamName ? "Conversation avec " + teamName : "Conversation") +
    " | " +
    SITE_NAME;
  var model = baseModel(String(input.associationEmail || ""));
  model.title = title;
  model.teamName = teamName;
  model.subject = subject;
  model.entries = entries;
  model.confirmation = confirmation;
  model.confirmationText = confirmation
    ? "Votre réponse a bien été envoyée à l'équipe."
    : "";
  model.formAction = String(input.formAction || "");
  model.values = {
    body: String(
      formValuesInput.body === undefined || formValuesInput.body === null
        ? ""
        : formValuesInput.body,
    ),
  };
  var bodyError = formErrorsInput.body ? String(formErrorsInput.body) : "";
  model.errors = bodyError ? { body: bodyError } : {};
  model.errorList = bodyError ? [bodyError] : [];
  model.hasErrors = Boolean(bodyError);
  model.aria = { body: bodyError ? "body-error body-hint" : "body-hint" };
  model.robots = "noindex";
  return model;
}

/**
 * Modele de la page de confirmation d'envoi `/cantines/{slug}/merci`.
 *
 * @param {Object} options
 * @param {string} options.pageName nom public porte par `team_pages.name`
 * @param {string} options.slug
 * @param {string} options.associationEmail
 * @returns {Object}
 */
function buildThanksModel(options) {
  var input = options || {};
  var pageName = cleanText(input.pageName);
  var slug = String(input.slug || "");
  var model = baseModel(String(input.associationEmail || ""));
  model.title = "Message envoyé — " + pageName + " | " + SITE_NAME;
  model.heading = "Message envoyé — " + pageName;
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
  KNOWN_THEMES: KNOWN_THEMES,
  KNOWN_HEADING_SIZES: KNOWN_HEADING_SIZES,
  isKnownRegion: isKnownRegion,
  isKnownTheme: isKnownTheme,
  resolveTheme: resolveTheme,
  isKnownHeadingSize: isKnownHeadingSize,
  resolveHeadingSize: resolveHeadingSize,
  getRegionLabel: getRegionLabel,
  truncateText: truncateText,
  DEFAULT_SECTION_ABOUT_TITLE: DEFAULT_SECTION_ABOUT_TITLE,
  DEFAULT_SECTION_ANNONCES_TITLE: DEFAULT_SECTION_ANNONCES_TITLE,
  DEFAULT_SECTION_CANTINES_TITLE: DEFAULT_SECTION_CANTINES_TITLE,
  DEFAULT_SECTION_CONTACT_TITLE: DEFAULT_SECTION_CONTACT_TITLE,
  DEFAULT_CONTACT_FORM_INTRO: DEFAULT_CONTACT_FORM_INTRO,
  buildPageInput: buildPageInput,
  buildTeamPageModel: buildTeamPageModel,
  buildConversationModel: buildConversationModel,
  buildDirectoryModel: buildDirectoryModel,
  buildNotFoundModel: buildNotFoundModel,
  buildThanksModel: buildThanksModel,
};
