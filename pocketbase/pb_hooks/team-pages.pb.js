/// <reference path="../pb_data/types.d.ts" />

/**
 * Pages publiques d'equipes — hooks de `team_pages` et routes HTML publiques.
 *
 * Hooks (toute sauvegarde, API ou interne) :
 *   - `onRecordCreateRequest` : force `published = false`, `contactFormEnabled`
 *     et `publicEventsEnabled` a vrai sauf envoi explicite de faux, et
 *     `slug = slugify(teams.name)` (slug client ignore, reserves suffixes,
 *     collisions `-2`, `-3`...) ;
 *   - `onRecordValidate` : bornes summary/body/name/city/department/annonces,
 *     publication (nom public requis, contactEmail valide si le formulaire est
 *     actif ; la region reste facultative), slug et equipe immuables sur
 *     update.
 *
 * Routes (GET, enregistrees avant l'attrape-tout) :
 *   - `/cantines` : annuaire des equipes publiees, filtre `?region=` ;
 *   - `/cantines/{slug}` : page d'equipe publiee, 404 HTML sinon ;
 *   - `/sitemap.xml` : sitemap absolu (base publique, lastmod max reel) ;
 *   - `/cantines/{path...}` : 404 HTML autonome pour tout le reste.
 *
 * Echec ferme : `ENKA_BASE_URL` absent/invalide -> 500 sur page, annuaire et
 * sitemap ; `ENKA_PUBLIC_CONTACT_EMAIL` absente/invalide -> 500 sur les pages
 * HTML publiques (le pied de page ne l'omet jamais silencieusement), le
 * sitemap n'en depend pas. Aucune donnee sensible (contactEmail de l'equipe,
 * membres, owners, brouillons) n'est rendue.
 *
 * Contraintes JSVM : CommonJS, helpers charges DANS chaque handler par
 * `require(__hooks + "/lib/...")`, pas d'async, `e.next()` sur les hooks.
 */

onRecordCreateRequest(function (e) {
  var slugLib = require(__hooks + "/lib/team-page-slug.js");
  var record = e.record;
  var app = e.app || $app;

  var body = {};
  try {
    body = e.requestInfo().body || {};
  } catch (err) {
    body = {};
  }

  record.set("published", false);

  var explicitFalse =
    body.contactFormEnabled === false || body.contactFormEnabled === "false";
  record.set("contactFormEnabled", explicitFalse ? false : true);

  var eventsExplicitFalse =
    body.publicEventsEnabled === false || body.publicEventsEnabled === "false";
  record.set("publicEventsEnabled", eventsExplicitFalse ? false : true);

  if (body.headingUnderline === undefined || body.headingUnderline === null) {
    record.set("headingUnderline", true);
  } else {
    record.set(
      "headingUnderline",
      body.headingUnderline === true || body.headingUnderline === "true",
    );
  }

  var teamId = record.getString("team") || body.team || "";
  var teamName = "";
  if (teamId) {
    try {
      teamName =
        app.findRecordById("teams", String(teamId)).getString("name") || "";
    } catch (err) {
      teamName = "";
    }
  }

  var slugTaken = function (candidate) {
    try {
      app.findFirstRecordByFilter("team_pages", "slug = {:slug}", {
        slug: candidate,
      });
      return true;
    } catch (err) {
      return false;
    }
  };

  var base = slugLib.slugifyTeamName(teamName);
  var attempt = 1;
  var candidate = slugLib.buildSlugCandidate(base, attempt);
  var guard = 0;
  while (
    (slugLib.isReservedSlug(candidate) || slugTaken(candidate)) &&
    guard < 1000
  ) {
    attempt += 1;
    candidate = slugLib.buildSlugCandidate(base, attempt);
    guard += 1;
  }
  record.set("slug", candidate);

  e.next();
}, "team_pages");

onRecordValidate(function (e) {
  var envLib = require(__hooks + "/lib/public-base-url.js");
  var record = e.record;

  var published = record.getBool("published") === true;
  var formEnabled = record.getBool("contactFormEnabled") === true;
  var contactEmail = String(record.getString("contactEmail") || "").trim();
  var name = String(record.getString("name") || "");
  var city = String(record.getString("city") || "");
  var department = String(record.getString("department") || "");
  var annonces = String(record.getString("annonces") || "");
  var summary = String(record.getString("summary") || "");
  var body = String(record.getString("body") || "");
  var slug = String(record.getString("slug") || "");
  var team = String(record.getString("team") || "");
  var sectionAboutTitle = String(record.getString("sectionAboutTitle") || "");
  var sectionAnnoncesTitle = String(
    record.getString("sectionAnnoncesTitle") || "",
  );
  var sectionCantinesTitle = String(
    record.getString("sectionCantinesTitle") || "",
  );
  var sectionContactTitle = String(
    record.getString("sectionContactTitle") || "",
  );
  var contactFormIntro = String(record.getString("contactFormIntro") || "");

  if (name.length > 50) {
    throw new BadRequestError(
      "Le nom public ne doit pas dépasser 50 caractères.",
    );
  }
  if (city.length > 50) {
    throw new BadRequestError(
      "La ville publique ne doit pas dépasser 50 caractères.",
    );
  }
  if (department.length > 60) {
    throw new BadRequestError(
      "Le département ne doit pas dépasser 60 caractères.",
    );
  }
  if (annonces.length > 1200) {
    throw new BadRequestError(
      "Les annonces ne doivent pas dépasser 1200 caractères.",
    );
  }
  if (summary.length > 250) {
    throw new BadRequestError(
      "Le résumé public ne doit pas dépasser 250 caractères.",
    );
  }
  if (body.length > 2000) {
    throw new BadRequestError(
      "La présentation publique ne doit pas dépasser 2000 caractères.",
    );
  }
  if (sectionAboutTitle.length > 40) {
    throw new BadRequestError(
      "Le titre de la section À propos ne doit pas dépasser 40 caractères.",
    );
  }
  if (sectionAnnoncesTitle.length > 40) {
    throw new BadRequestError(
      "Le titre de la section Annonces ne doit pas dépasser 40 caractères.",
    );
  }
  if (sectionCantinesTitle.length > 40) {
    throw new BadRequestError(
      "Le titre de la section Nos prochaines cantines ne doit pas dépasser 40 caractères.",
    );
  }
  if (sectionContactTitle.length > 40) {
    throw new BadRequestError(
      "Le titre de la section Nous contacter ne doit pas dépasser 40 caractères.",
    );
  }
  if (contactFormIntro.length > 300) {
    throw new BadRequestError(
      "L'introduction du formulaire de contact ne doit pas dépasser 300 caractères.",
    );
  }
  if (published && !name.trim()) {
    throw new BadRequestError("Renseignez un nom public pour publier la page.");
  }
  if (published && formEnabled) {
    if (!contactEmail || !envLib.isValidEmailAddress(contactEmail)) {
      throw new BadRequestError(
        "Une adresse email de contact valide est requise pour publier la page avec le formulaire de contact.",
      );
    }
  }

  var original = record.original();
  if (original) {
    var originalSlug = String(original.getString("slug") || "");
    if (originalSlug && originalSlug !== slug) {
      throw new BadRequestError("Le slug d'une page publique est immuable.");
    }
    var originalTeam = String(original.getString("team") || "");
    if (originalTeam && originalTeam !== team) {
      throw new BadRequestError("L'équipe d'une page publique est immuable.");
    }
  }

  e.next();
}, "team_pages");

routerAdd("GET", "/cantines", function (e) {
  var envLib = require(__hooks + "/lib/public-base-url.js");
  var viewLib = require(__hooks + "/lib/team-pages-view.js");
  var csp =
    "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

  var applyHeaders = function (cacheControl) {
    var h = e.response.header();
    h.set("Content-Type", "text/html; charset=utf-8");
    h.set("Content-Security-Policy", csp);
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    h.set("Cache-Control", cacheControl);
  };

  var fail = function (reason) {
    console.log("[team-pages] /cantines configuration: " + reason);
    applyHeaders("no-store");
    e.response.header().set("X-Robots-Tag", "noindex");
    return e.html(
      500,
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Erreur temporaire | Enka Cookbook</title></head><body><h1>Erreur temporaire</h1><p>Le service est momentanément indisponible.</p></body></html>',
    );
  };

  var baseUrl;
  var associationEmail;
  try {
    baseUrl = envLib.getPublicBaseUrl();
  } catch (err) {
    return fail("ENKA_BASE_URL: " + err);
  }
  try {
    associationEmail = envLib.getPublicContactEmail();
  } catch (err) {
    return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
  }

  var query = e.requestInfo().query || {};
  var rawRegion = "";
  if (typeof query.get === "function") {
    rawRegion = query.get("region") || "";
  } else if (query.region) {
    rawRegion = Array.isArray(query.region)
      ? query.region[0] || ""
      : String(query.region);
  }

  var pages = [];
  var offset = 0;
  for (;;) {
    var batch = $app.findRecordsByFilter(
      "team_pages",
      "published = true",
      "",
      500,
      offset,
      {},
    );
    if (!batch || !batch.length) break;
    for (var i = 0; i < batch.length; i++) pages.push(batch[i]);
    if (batch.length < 500) break;
    offset += 500;
  }

  var directoryPages = [];
  for (var j = 0; j < pages.length; j++) {
    var page = pages[j];
    directoryPages.push({
      id: page.id || page.getId(),
      name: page.getString("name") || "",
      city: page.getString("city") || "",
      department: page.getString("department") || "",
      region: page.getString("region") || "",
      summary: page.getString("summary") || "",
      slug: page.getString("slug") || "",
      logo: page.getString("logo") || "",
    });
  }

  var html;
  try {
    var model = viewLib.buildDirectoryModel({
      pages: directoryPages,
      baseUrl: baseUrl,
      associationEmail: associationEmail,
      regionFilter: String(rawRegion || ""),
    });
    html = $template
      .loadFiles(
        __hooks + "/views/team-pages/layout.html",
        __hooks + "/views/team-pages/directory.html",
      )
      .render(model);
  } catch (err) {
    return fail("rendu annuaire: " + err);
  }

  applyHeaders("public, max-age=60, s-maxage=300");
  return e.html(200, html);
});

routerAdd("GET", "/cantines/{slug}", function (e) {
  var envLib = require(__hooks + "/lib/public-base-url.js");
  var viewLib = require(__hooks + "/lib/team-pages-view.js");
  var csp =
    "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

  var applyHeaders = function (cacheControl, noindex) {
    var h = e.response.header();
    h.set("Content-Type", "text/html; charset=utf-8");
    h.set("Content-Security-Policy", csp);
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    h.set("Cache-Control", cacheControl);
    if (noindex) h.set("X-Robots-Tag", "noindex");
  };

  var fail = function (reason) {
    console.log("[team-pages] /cantines/{slug} configuration: " + reason);
    applyHeaders("no-store", true);
    return e.html(
      500,
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Erreur temporaire | Enka Cookbook</title></head><body><h1>Erreur temporaire</h1><p>Le service est momentanément indisponible.</p></body></html>',
    );
  };

  var baseUrl;
  var associationEmail;
  try {
    baseUrl = envLib.getPublicBaseUrl();
  } catch (err) {
    return fail("ENKA_BASE_URL: " + err);
  }
  try {
    associationEmail = envLib.getPublicContactEmail();
  } catch (err) {
    return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
  }

  var renderNotFound = function () {
    var html;
    try {
      var notFoundModel = viewLib.buildNotFoundModel({
        associationEmail: associationEmail,
      });
      html = $template
        .loadFiles(
          __hooks + "/views/team-pages/layout.html",
          __hooks + "/views/team-pages/not-found.html",
        )
        .render(notFoundModel);
    } catch (err) {
      return fail("rendu 404: " + err);
    }
    applyHeaders("no-store", true);
    return e.html(404, html);
  };

  var slug = String(e.request.pathValue("slug") || "");
  if (!slug) return renderNotFound();

  var page = null;
  try {
    page = $app.findFirstRecordByFilter(
      "team_pages",
      "slug = {:slug} && published = true",
      { slug: slug },
    );
  } catch (err) {
    page = null;
  }
  if (!page) return renderNotFound();

  var html;
  try {
    var eventsLib = require(__hooks + "/lib/team-page-events.js");
    var now = new Date();
    var publicEventsEnabled = page.getBool("publicEventsEnabled") === true;
    var publicEvents = [];
    if (publicEventsEnabled) {
      publicEvents = eventsLib.selectPublicEvents(
        eventsLib.loadPublishedEvents($app, now),
        page.getString("team") || "",
        now,
      );
    }
    var model = viewLib.buildTeamPageModel({
      page: {
        name: page.getString("name") || "",
        city: page.getString("city") || "",
        department: page.getString("department") || "",
        annonces: page.getString("annonces") || "",
        region: page.getString("region") || "",
        summary: page.getString("summary") || "",
        body: page.getString("body") || "",
        id: page.id || page.getId(),
        slug: page.getString("slug") || "",
        contactFormEnabled: page.getBool("contactFormEnabled"),
        theme: page.getString("theme") || "",
        headingSize: page.getString("headingSize") || "",
        headingUnderline: page.get("headingUnderline"),
        headingCapitalize: page.get("headingCapitalize"),
        sectionAboutTitle: page.getString("sectionAboutTitle") || "",
        sectionAnnoncesTitle: page.getString("sectionAnnoncesTitle") || "",
        sectionCantinesTitle: page.getString("sectionCantinesTitle") || "",
        sectionContactTitle: page.getString("sectionContactTitle") || "",
        contactFormIntro: page.getString("contactFormIntro") || "",
        logo: page.getString("logo") || "",
        banner: page.getString("banner") || "",
      },
      baseUrl: baseUrl,
      associationEmail: associationEmail,
      publicEventsEnabled: publicEventsEnabled,
      events: publicEvents,
    });
    html = $template
      .loadFiles(
        __hooks + "/views/team-pages/layout.html",
        __hooks + "/views/team-pages/team.html",
      )
      .render(model);
  } catch (err) {
    return fail("rendu page d'équipe: " + err);
  }

  applyHeaders("public, max-age=60, s-maxage=300", false);
  return e.html(200, html);
});

routerAdd("GET", "/sitemap.xml", function (e) {
  var envLib = require(__hooks + "/lib/public-base-url.js");
  var sitemapLib = require(__hooks + "/lib/team-page-sitemap.js");
  var csp =
    "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

  var applyHeaders = function (cacheControl) {
    var h = e.response.header();
    h.set("Content-Type", "application/xml; charset=utf-8");
    h.set("Content-Security-Policy", csp);
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    h.set("Cache-Control", cacheControl);
  };

  var fail = function (reason) {
    console.log("[team-pages] /sitemap.xml configuration: " + reason);
    applyHeaders("no-store");
    e.response.header().set("X-Robots-Tag", "noindex");
    return e.string(500, "Erreur temporaire");
  };

  var baseUrl;
  try {
    baseUrl = envLib.getPublicBaseUrl();
  } catch (err) {
    return fail("ENKA_BASE_URL: " + err);
  }

  var pages = [];
  var offset = 0;
  for (;;) {
    var batch = $app.findRecordsByFilter(
      "team_pages",
      "published = true",
      "",
      500,
      offset,
      {},
    );
    if (!batch || !batch.length) break;
    for (var i = 0; i < batch.length; i++) pages.push(batch[i]);
    if (batch.length < 500) break;
    offset += 500;
  }

  var entries = [];
  var eventsLib = require(__hooks + "/lib/team-page-events.js");
  var sitemapNow = new Date();
  var publishedEvents = eventsLib.loadPublishedEvents($app, sitemapNow);
  for (var j = 0; j < pages.length; j++) {
    var page = pages[j];
    var teamId = page.getString("team") || "";
    var teamUpdated = "";
    try {
      teamUpdated =
        $app.findRecordById("teams", teamId).getString("updated") || "";
    } catch (err) {
      teamUpdated = "";
    }
    var eventsVisible = page.getBool("publicEventsEnabled") === true;
    entries.push({
      slug: page.getString("slug") || "",
      lastmod: sitemapLib.buildPageLastmod({
        pageUpdated: page.getString("updated") || "",
        teamUpdated: teamUpdated,
        eventUpdated: eventsVisible
          ? eventsLib.eventUpdatedForTeam(publishedEvents, teamId)
          : "",
      }),
    });
  }

  var xml;
  try {
    xml = sitemapLib.buildSitemapXml({ baseUrl: baseUrl, pages: entries });
  } catch (err) {
    return fail("construction sitemap: " + err);
  }

  applyHeaders("public, max-age=60, s-maxage=300");
  return e.string(200, xml);
});

routerAdd("GET", "/cantines/{path...}", function (e) {
  var envLib = require(__hooks + "/lib/public-base-url.js");
  var viewLib = require(__hooks + "/lib/team-pages-view.js");
  var csp =
    "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

  var applyHeaders = function (cacheControl, noindex) {
    var h = e.response.header();
    h.set("Content-Type", "text/html; charset=utf-8");
    h.set("Content-Security-Policy", csp);
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    h.set("Cache-Control", cacheControl);
    if (noindex) h.set("X-Robots-Tag", "noindex");
  };

  var fail = function (reason) {
    console.log("[team-pages] /cantines/{path...} configuration: " + reason);
    applyHeaders("no-store", true);
    return e.html(
      500,
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Erreur temporaire | Enka Cookbook</title></head><body><h1>Erreur temporaire</h1><p>Le service est momentanément indisponible.</p></body></html>',
    );
  };

  var associationEmail;
  try {
    associationEmail = envLib.getPublicContactEmail();
  } catch (err) {
    return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
  }

  var html;
  try {
    var model = viewLib.buildNotFoundModel({
      associationEmail: associationEmail,
    });
    html = $template
      .loadFiles(
        __hooks + "/views/team-pages/layout.html",
        __hooks + "/views/team-pages/not-found.html",
      )
      .render(model);
  } catch (err) {
    return fail("rendu 404: " + err);
  }

  applyHeaders("no-store", true);
  return e.html(404, html);
});
