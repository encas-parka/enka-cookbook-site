/// <reference path="../pb_data/types.d.ts" />

/**
 * Formulaire public de contact — routes et cron de retention.
 *
 * Routes publiques (enregistrees avant l'attrape-tout de `team-pages.pb.js` :
 * les fichiers de hooks se chargent en ordre alphabetique) :
 *   - `POST /cantines/{slug}/contact` : page publiee avec formulaire actif
 *     uniquement (404 HTML `no-store` + `noindex` sinon) ; corps urlencoded
 *     plafonne a 16 Ko (`$apis.bodyLimit`) ; champ piege `website` rempli ->
 *     303 vers `/cantines/{slug}/merci` sans ecriture ; erreurs de validation
 *     -> 200 HTML `no-store` (resume `role="alert"`, valeurs conservees,
 *     `aria-describedby` ; n'exige pas `ENKA_BASE_URL`, exige
 *     `ENKA_PUBLIC_CONTACT_EMAIL`) ; soumission valide -> enregistrement
 *     `team_contact_requests` (`status: "new"`, `replies: []`,
 *     `requestType: "event"|"other"` ; pour `event` seulement : `eventDate`
 *     requise, `eventCovers` si > 0, `eventLocation` si non vide), notification
 *     best-effort des destinataires, 303 relatif vers `/merci` (ni base URL
 *     ni email association requis : notification sautee avec log si la base
 *     manque) ;
 *   - `GET /cantines/{slug}/contact` : 405 `no-store` si page publiee avec
 *     formulaire, 404 HTML sinon ;
 *   - `GET /cantines/{slug}/merci` : 200 HTML confirmation (`no-store`,
 *     `X-Robots-Tag: noindex`) si page publiee avec formulaire, 404 sinon ;
 *   - `POST /api/enka/contact-reply` : reponse d'un membre de l'equipe a une
 *     demande (session requise, 403 hors membres) — email au visiteur puis,
 *     dans la meme transaction, entree `{ at, byName, body, emailOk }`
 *     appendue a `replies` et statut `answered` ; echec SMTP -> transaction
 *     avortee, aucune ecriture.
 *
 * Cron `purge_team_contact_requests` (quotidien 03:30) : suppression par lots
 * des demandes dont `updated` a plus de 12 mois (365 jours) — `updated` est
 * l'autodate PocketBase, il suit le dernier echange (reponse, changement de
 * statut). Patron `tombstones.pb.js::purge_deletions`.
 *
 * Contraintes JSVM : CommonJS, helpers charges DANS chaque handler par
 * `require(__hooks + "/lib/...")`, pas d'async, `e.next()` sans objet (routes
 * et cron ne sont pas des hooks chainables). Style local conserve.
 */

routerAdd(
  "POST",
  "/cantines/{slug}/contact",
  function (e) {
    var envLib = require(__hooks + "/lib/public-base-url.js");
    var contactLib = require(__hooks + "/lib/team-contact.js");
    var viewLib = require(__hooks + "/lib/team-pages-view.js");
    var eventsLib = require(__hooks + "/lib/team-page-events.js");
    var notificationsLib = require(__hooks + "/lib/contact-notifications.js");
    var templates = require(__hooks + "/lib/email-templates.js");
    var mailer = require(__hooks + "/lib/mailer.js");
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
      console.log("[team-contact] /contact configuration: " + reason);
      applyHeaders("no-store", true);
      return e.html(
        500,
        '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Erreur temporaire | Enka Cookbook</title></head><body><h1>Erreur temporaire</h1><p>Le service est momentanément indisponible.</p></body></html>',
      );
    };

    var renderNotFound = function () {
      var associationEmail;
      try {
        associationEmail = envLib.getPublicContactEmail();
      } catch (err) {
        return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
      }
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
        "slug = {:slug} && published = true && contactFormEnabled = true",
        { slug: slug },
      );
    } catch (err) {
      page = null;
    }
    if (!page) return renderNotFound();

    var team = null;
    try {
      team = $app.findRecordById("teams", page.getString("team"));
    } catch (err) {
      team = null;
    }
    if (!team) return renderNotFound();

    var readField = function (name) {
      var value = "";
      try {
        if (e.request && typeof e.request.postFormValue === "function") {
          value = e.request.postFormValue(name);
        }
      } catch (err) {
        value = "";
      }
      if (value === undefined || value === null) return "";
      return String(value);
    };

    var evaluation = contactLib.evaluateSubmission({
      senderName: readField("senderName"),
      senderEmail: readField("senderEmail"),
      message: readField("message"),
      requestType: readField("requestType"),
      eventDate: readField("eventDate"),
      eventCovers: readField("eventCovers"),
      eventLocation: readField("eventLocation"),
      website: readField("website"),
    });

    if (evaluation.honeypot) {
      applyHeaders("no-store", true);
      return e.redirect(
        303,
        "/cantines/" + encodeURIComponent(slug) + "/merci",
      );
    }

    if (!evaluation.valid) {
      var associationEmail;
      try {
        associationEmail = envLib.getPublicContactEmail();
      } catch (err) {
        return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
      }
      var errorHtml;
      try {
        var eventsNow = new Date();
        var publicEvents = eventsLib.selectPublicEvents(
          eventsLib.loadPublishedEvents($app, eventsNow),
          page.getString("team") || "",
          eventsNow,
        );
        var errorModel = viewLib.buildTeamPageModel({
          page: {
            name: page.getString("name") || "",
            city: page.getString("city") || "",
            department: page.getString("department") || "",
            annonces: page.getString("annonces") || "",
            region: page.getString("region") || "",
            summary: page.getString("summary") || "",
            body: page.getString("body") || "",
            slug: slug,
            contactFormEnabled: true,
          },
          baseUrl: "",
          associationEmail: associationEmail,
          events: publicEvents,
          errorPage: true,
          contactForm: {
            values: evaluation.values,
            errors: evaluation.errors,
          },
        });
        errorHtml = $template
          .loadFiles(
            __hooks + "/views/team-pages/layout.html",
            __hooks + "/views/team-pages/team.html",
          )
          .render(errorModel);
      } catch (err) {
        return fail("rendu erreurs de validation: " + err);
      }
      applyHeaders("no-store", true);
      return e.html(200, errorHtml);
    }

    var saved;
    try {
      var collection = $app.findCollectionByNameOrId("team_contact_requests");
      saved = new Record(collection, {
        team: page.getString("team"),
        senderName: evaluation.values.senderName,
        senderEmail: evaluation.values.senderEmail,
        message: evaluation.values.message,
        requestType: evaluation.values.requestType,
        status: "new",
      });
      if (evaluation.values.requestType === "event") {
        saved.set("eventDate", evaluation.values.eventDate);
        var eventCovers = Number(evaluation.values.eventCovers);
        if (eventCovers > 0) saved.set("eventCovers", eventCovers);
        if (evaluation.values.eventLocation) {
          saved.set("eventLocation", evaluation.values.eventLocation);
        }
      }
      saved.set("replies", JSON.stringify([]));
      $app.save(saved);
    } catch (err) {
      console.log(
        "[team-contact] enregistrement de la demande impossible: " + err,
      );
      return fail("enregistrement: " + err);
    }

    try {
      var baseUrl = "";
      try {
        baseUrl = envLib.getPublicBaseUrl();
      } catch (err) {
        baseUrl = "";
      }
      notificationsLib.notifyNewContactRequest({
        app: $app,
        team: team,
        request: saved,
        mailer: mailer,
        templates: templates,
        baseUrl: baseUrl,
        dryRun: $os.getenv("ENKA_CONTACT_MAIL_DRY_RUN") === "1",
        log: function (message) {
          console.log(message);
        },
      });
    } catch (err) {
      console.log("[team-contact] notification de la demande echouee: " + err);
    }

    applyHeaders("no-store", true);
    return e.redirect(303, "/cantines/" + encodeURIComponent(slug) + "/merci");
  },
  $apis.bodyLimit(16 * 1024),
);

routerAdd("GET", "/cantines/{slug}/contact", function (e) {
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
    console.log("[team-contact] GET /contact configuration: " + reason);
    applyHeaders("no-store", true);
    return e.html(
      500,
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Erreur temporaire | Enka Cookbook</title></head><body><h1>Erreur temporaire</h1><p>Le service est momentanément indisponible.</p></body></html>',
    );
  };

  var renderNotFound = function () {
    var associationEmail;
    try {
      associationEmail = envLib.getPublicContactEmail();
    } catch (err) {
      return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
    }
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
      "slug = {:slug} && published = true && contactFormEnabled = true",
      { slug: slug },
    );
  } catch (err) {
    page = null;
  }
  if (!page) return renderNotFound();

  var h = e.response.header();
  h.set("Content-Type", "text/plain; charset=utf-8");
  h.set("Content-Security-Policy", csp);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("Cache-Control", "no-store");
  h.set("X-Robots-Tag", "noindex");
  h.set("Allow", "POST");
  return e.string(
    405,
    "Méthode non autorisée : envoyez le formulaire de la page (POST).",
  );
});

routerAdd("GET", "/cantines/{slug}/merci", function (e) {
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
    console.log("[team-contact] /merci configuration: " + reason);
    applyHeaders("no-store", true);
    return e.html(
      500,
      '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Erreur temporaire | Enka Cookbook</title></head><body><h1>Erreur temporaire</h1><p>Le service est momentanément indisponible.</p></body></html>',
    );
  };

  var renderNotFound = function () {
    var associationEmail;
    try {
      associationEmail = envLib.getPublicContactEmail();
    } catch (err) {
      return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
    }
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
      "slug = {:slug} && published = true && contactFormEnabled = true",
      { slug: slug },
    );
  } catch (err) {
    page = null;
  }
  if (!page) return renderNotFound();

  var associationEmail;
  try {
    associationEmail = envLib.getPublicContactEmail();
  } catch (err) {
    return fail("ENKA_PUBLIC_CONTACT_EMAIL: " + err);
  }

  var html;
  try {
    var model = viewLib.buildThanksModel({
      pageName: page.getString("name") || "",
      slug: slug,
      associationEmail: associationEmail,
    });
    html = $template
      .loadFiles(
        __hooks + "/views/team-pages/layout.html",
        __hooks + "/views/team-pages/thanks.html",
      )
      .render(model);
  } catch (err) {
    return fail("rendu merci: " + err);
  }

  applyHeaders("no-store", true);
  return e.html(200, html);
});

// =============================================================================
// Route de reponse : POST /api/enka/contact-reply
// =============================================================================
routerAdd(
  "POST",
  "/api/enka/contact-reply",
  function (e) {
    var mailer = require(__hooks + "/lib/mailer.js");
    var templates = require(__hooks + "/lib/email-templates.js");
    var jsonField = require(__hooks + "/lib/json-field.js");
    var contactLib = require(__hooks + "/lib/team-contact.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;
    var responderName = e.auth.getString("name") || "";

    var body = e.requestInfo().body || {};
    var requestId =
      typeof body.requestId === "string" ? body.requestId.trim() : "";
    if (!requestId) {
      throw new BadRequestError("Demande de contact introuvable.");
    }
    var replyBody = typeof body.body === "string" ? body.body : "";
    replyBody = replyBody.replace(/\r\n?/g, "\n").trim();
    if (!replyBody) {
      throw new BadRequestError("La réponse ne peut pas être vide.");
    }
    if (replyBody.length > 2000) {
      throw new BadRequestError(
        "La réponse ne doit pas dépasser 2000 caractères.",
      );
    }

    var app = e.app || $app;

    // Demande et equipe lues hors transaction pour les gardes d'acces : un
    // non-membre recoit 403 avant toute ecriture, identifiant inconnu 404.
    var contactRequest;
    try {
      contactRequest = app.findRecordById("team_contact_requests", requestId);
    } catch (err) {
      throw new NotFoundError("Demande de contact introuvable.");
    }

    var teamId = contactRequest.getString("team") || "";
    var team;
    try {
      team = app.findRecordById("teams", teamId);
    } catch (err) {
      throw new NotFoundError("Équipe introuvable.");
    }

    var members = team.getStringSlice("members") || [];
    var isMember = false;
    for (var m = 0; m < members.length; m++) {
      if (members[m] === userId) {
        isMember = true;
        break;
      }
    }
    if (!isMember) {
      throw new ForbiddenError(
        "Vous ne faites pas partie de l'équipe destinataire.",
      );
    }

    var page = null;
    try {
      page = app.findFirstRecordByFilter("team_pages", "team = {:team}", {
        team: teamId,
      });
    } catch (err) {
      page = null;
    }
    if (!page) {
      throw new BadRequestError(
        "Aucune page publique n'est configurée pour cette équipe.",
      );
    }
    var contactEmail = String(page.getString("contactEmail") || "").trim();
    if (!contactEmail || !contactLib.isValidEmail(contactEmail)) {
      throw new BadRequestError(
        "Aucune adresse de contact valide n'est configurée pour cette équipe.",
      );
    }

    var senderEmail = String(
      contactRequest.getString("senderEmail") || "",
    ).trim();
    if (!senderEmail) {
      throw new BadRequestError(
        "Le visiteur n'a pas d'adresse email de réponse.",
      );
    }

    var teamName = team.getString("name") || "";
    var nowIso = new Date().toISOString();
    var dryRun = $os.getenv("ENKA_CONTACT_MAIL_DRY_RUN") === "1";

    app.runInTransaction(function (txApp) {
      var fresh;
      try {
        fresh = txApp.findRecordById("team_contact_requests", requestId);
      } catch (err) {
        throw new NotFoundError("Demande de contact introuvable.");
      }

      var built = templates.buildContactReplyEmail({
        teamName: teamName,
        senderName: fresh.getString("senderName") || "",
        body: replyBody,
        contactEmail: contactEmail,
        includeContactEmail: false,
      });

      if (dryRun) {
        console.log(
          "[contact][dry-run] réponse demande=" +
            requestId +
            " destinataire=" +
            senderEmail +
            " sujet=" +
            built.subject,
        );
      } else {
        var sendResult;
        try {
          sendResult = mailer.sendEmail({
            to: senderEmail,
            subject: built.subject,
            html: built.html,
            replyTo: contactEmail,
            senderName: "contact-reply",
          });
        } catch (err) {
          console.log("[team-contact] réponse: envoi échoué: " + err);
          throw new InternalServerError("L'envoi de la réponse a échoué.");
        }
        if (!sendResult || !sendResult.ok) {
          console.log(
            "[team-contact] réponse: envoi échoué: " +
              (sendResult && sendResult.error ? sendResult.error : "inconnu"),
          );
          throw new InternalServerError("L'envoi de la réponse a échoué.");
        }
      }

      var previousReplies = jsonField.readJsonArrayField(fresh, "replies");
      previousReplies.push({
        at: nowIso,
        byName: responderName,
        body: replyBody,
        emailOk: true,
      });
      fresh.set("replies", JSON.stringify(previousReplies));
      fresh.set("status", "answered");
      txApp.save(fresh);
    });

    return e.json(200, { ok: true });
  },
  $apis.requireAuth(),
  $apis.bodyLimit(16 * 1024),
);

cronAdd("purge_team_contact_requests", "30 3 * * *", function () {
  var contactLib = require(__hooks + "/lib/team-contact.js");
  var batchSize = 500;
  var cutoff = contactLib.computeRetentionCutoff(new Date());
  var total = 0;
  for (;;) {
    var records = $app.findRecordsByFilter(
      "team_contact_requests",
      "updated < {:cutoff}",
      "",
      batchSize,
      0,
      { cutoff: cutoff },
    );
    if (!records || !records.length) break;
    for (var i = 0; i < records.length; i++) {
      $app.delete(records[i]);
      total++;
    }
    if (records.length < batchSize) break;
  }
  if (total > 0) {
    $app
      .logger()
      .info(
        "Purged team_contact_requests older than 12 months",
        "count",
        String(total),
      );
  }
});
