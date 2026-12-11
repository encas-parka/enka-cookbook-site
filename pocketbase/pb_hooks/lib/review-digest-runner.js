/**
 * Résumé quotidien des avis — orchestration du cron.
 *
 * Reçoit toutes ses dépendances (`app`, `mailer`, `digest`, `now`, `baseUrl`,
 * `enabled`, `logger`) : le module ne touche ni `$app`, ni `$os`, ni le mailer
 * réel, et se rejoue sous Vitest avec un faux app et un faux mailer.
 *
 * Appelé par `review-digest.pb.js` DANS le handler cron (les helpers JSVM sont
 * chargés par `require`) ; style local conservé par cohérence (goja
 * accepte l'ES2020 courant).
 *
 * Contrats (`docs/avis-et-notes.md` § Résumé quotidien, ADR 0013) :
 *   - `enabled` faux → aucune lecture ni écriture, retour immédiat ;
 *   - `runStart` = `now`, capturé une fois et écrit tel quel : tous les comptes
 *     d'un run partagent le même curseur ;
 *   - curseur (`users.recipeReviewsNotifiedAt`) absent ou illisible → traité
 *     comme `runStart` : au plus le run en cours, jamais de rattrapage
 *     historique massif ;
 *   - la requête users ne ramène que les comptes à email réel et à préférence
 *     active (`email != "" && notifyRecipeReviews = true`) ; une garde
 *     défensive double le filtre. Le toggle de « Mon compte » remet le curseur
 *     à maintenant à l'activation ; une activation hors UI avec un curseur
 *     absent est traitée comme `runStart` ;
 *   - aucun avis éligible → aucun email, curseur avancé ;
 *   - un seul email par auteur et par run, groupé par recette ; les avis de
 *     l'auteur sont exclus par `selectReviewsForDigest` ;
 *   - échec du mailer sous ses **deux** formes — retour `{ ok: false }` et
 *     exception levée (`getSenderAddress` lève hors du try de `sendEmail`) —
 *     → curseur non avancé, réessai au run suivant. C'est du « au moins une
 *     fois » : un doublon reste possible si l'écriture du curseur échoue après
 *     un envoi réussi.
 */

var PAGE_SIZE = 500;

/**
 * @param {*} now
 * @returns {string} ISO 8601 (UTC)
 */
function toDateString(now) {
  if (!now) return new Date().toISOString();
  if (Object.prototype.toString.call(now) === "[object Date]") {
    return now.toISOString();
  }
  return String(now);
}

/**
 * PocketBase sérialise les dates avec un espace (« 2026-01-02 03:04:05.000Z »).
 *
 * @param {*} value
 * @returns {boolean}
 */
function isReadableDate(value) {
  if (!value) return false;
  return !isNaN(Date.parse(String(value).replace(" ", "T")));
}

/**
 * Normalise une borne de filtre sur le format de stockage PocketBase.
 * Une borne ISO avec « T » serait comparée comme du texte et exclurait à tort
 * les avis du même jour (l'espace de stockage est inférieur à « T »).
 *
 * @param {string} value
 * @returns {string}
 */
function toPbDateTime(value) {
  var time = Date.parse(String(value).replace(" ", "T"));
  if (isNaN(time)) return String(value);
  return new Date(time).toISOString().replace("T", " ");
}

/**
 * Lecture paginée : `findRecordsByFilter` reçoit une limite explicite, donc on
 * boucle plutôt que de dépendre de la sémantique d'une limite nulle.
 *
 * @param {*} app
 * @param {string} collection
 * @param {string} filter filtre lié (`{:name}` + params)
 * @param {Object} params
 * @param {string} sort
 * @returns {Array<*>}
 */
function listRecords(app, collection, filter, params, sort) {
  var records = [];
  var offset = 0;
  for (;;) {
    var page = app.findRecordsByFilter(
      collection,
      filter,
      sort || "",
      PAGE_SIZE,
      offset,
      params || {},
    );
    if (!page || !page.length) break;
    for (var i = 0; i < page.length; i++) records.push(page[i]);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return records;
}

/**
 * Le logging ne doit jamais faire échouer un run.
 *
 * @param {*} logger
 * @param {string} level
 * @param {string} message
 * @param {Object} details
 */
function log(logger, level, message, details) {
  if (!logger || typeof logger[level] !== "function") return;
  try {
    logger[level](message, "details", JSON.stringify(details || {}));
  } catch (err) {
    // ignore : le log est accessoire au run
  }
}

/**
 * @param {*} app
 * @param {*} user
 * @param {string} runStart
 * @param {*} logger
 * @param {{failures: number}} summary
 */
function advanceCursor(app, user, runStart, logger, summary) {
  try {
    user.set("recipeReviewsNotifiedAt", runStart);
    app.save(user);
  } catch (err) {
    summary.failures++;
    log(logger, "error", "review digest: curseur non enregistre", {
      userId: user.id,
      error: String(err),
    });
  }
}

/**
 * @param {*} record
 * @returns {Object} avis réduit au contrat de `review-digest.js`
 */
function toPlainReview(record) {
  return {
    id: record.id,
    recipe: record.getString("recipe"),
    created: record.getString("created"),
    createdBy: record.getString("createdBy"),
    rating: record.getInt("rating"),
    comment: record.getString("comment"),
    authorName: record.getString("authorName"),
  };
}

/**
 * Parcourt un auteur : sélectionne ses avis, les groupe par recette et envoie
 * un seul email. Toute panne d'envoi laisse le curseur intact.
 *
 * @param {*} app
 * @param {*} mailer
 * @param {*} digest module pur `review-digest.js`
 * @param {*} user
 * @param {string} email
 * @param {string} runStart
 * @param {string} baseUrl
 * @param {*} logger
 * @param {{emailsSent: number, failures: number}} summary
 */
function processUser(
  app,
  mailer,
  digest,
  user,
  email,
  runStart,
  baseUrl,
  logger,
  summary,
) {
  var cursor = user.getString("recipeReviewsNotifiedAt");
  var effectiveCursor = isReadableDate(cursor) ? cursor : runStart;

  var reviews = listRecords(
    app,
    "recipe_reviews",
    "recipe.createdBy = {:authorId} && created > {:cursor} && createdBy != {:authorId}",
    { authorId: user.id, cursor: toPbDateTime(effectiveCursor) },
    "created",
  );

  var plainReviews = [];
  for (var i = 0; i < reviews.length; i++) {
    plainReviews.push(toPlainReview(reviews[i]));
  }

  var selected = digest.selectReviewsForDigest(
    plainReviews,
    user.id,
    effectiveCursor,
  );

  // Le regroupement exige un titre par recette ; le filtre `createdBy` de la
  // requête est reverifié ici pour que la propriété ne dépende pas d'un seul
  // prédicat de transport.
  var recipeRecords = listRecords(
    app,
    "recipes",
    "createdBy = {:authorId}",
    { authorId: user.id },
    "id",
  );
  var recipeRefs = [];
  for (var r = 0; r < recipeRecords.length; r++) {
    if (recipeRecords[r].getString("createdBy") !== user.id) continue;
    recipeRefs.push({
      id: recipeRecords[r].id,
      title: recipeRecords[r].getString("title"),
    });
  }

  var groups = digest.groupReviewsForDigest(selected, recipeRefs);
  var total = 0;
  for (var g = 0; g < groups.length; g++) total += groups[g].reviews.length;

  if (total === 0) {
    advanceCursor(app, user, runStart, logger, summary);
    return;
  }

  var message;
  try {
    message = digest.buildReviewDigestEmail(groups, { baseUrl: baseUrl });
  } catch (err) {
    summary.failures++;
    log(logger, "error", "review digest: construction email echouee", {
      userId: user.id,
      error: String(err),
    });
    return;
  }

  var result;
  try {
    result = mailer.sendEmail({
      to: email,
      subject: message.subject,
      html: message.html,
      senderName: "review-digest",
    });
  } catch (err) {
    // `getSenderAddress` lève hors du try de `sendEmail` : même contrat qu'un
    // retour `{ ok: false }`, le résumé repart au run suivant.
    result = { ok: false, error: String(err) };
  }

  if (!result || !result.ok) {
    summary.failures++;
    log(logger, "error", "review digest: envoi echoue", {
      userId: user.id,
      error: result && result.error ? String(result.error) : "inconnu",
    });
    return;
  }

  log(logger, "info", "review digest: email envoye", {
    userId: user.id,
    reviews: total,
  });
  summary.emailsSent++;
  advanceCursor(app, user, runStart, logger, summary);
}

/**
 * @param {{
 *   app: *,
 *   mailer: *,
 *   digest: *,
 *   now?: string|Date,
 *   baseUrl?: string,
 *   enabled?: boolean,
 *   logger?: *,
 * }} options
 * @returns {{enabled: boolean, runStart: string, users: number,
 *   emailsSent: number, failures: number}}
 */
function runReviewDigest(options) {
  var opts = options || {};
  var app = opts.app;
  var mailer = opts.mailer;
  var digest = opts.digest;
  var runStart = toDateString(opts.now);
  var logger = opts.logger || (app && app.logger ? app.logger() : null);
  var summary = {
    enabled: opts.enabled === true,
    runStart: runStart,
    users: 0,
    emailsSent: 0,
    failures: 0,
  };

  if (!summary.enabled) return summary;

  if (!app || !mailer || !digest || !opts.baseUrl) {
    summary.failures++;
    log(logger, "error", "review digest: dependance manquante", {
      app: !!app,
      mailer: !!mailer,
      digest: !!digest,
      baseUrl: !!opts.baseUrl,
    });
    return summary;
  }

  var users;
  try {
    users = listRecords(
      app,
      "users",
      'email != "" && notifyRecipeReviews = true',
      {},
      "id",
    );
  } catch (err) {
    summary.failures++;
    log(logger, "error", "review digest: lecture users echouee", {
      error: String(err),
    });
    return summary;
  }

  for (var u = 0; u < users.length; u++) {
    var user = users[u];
    var email = user.getString("email");
    if (!email) continue;

    // La requête filtre déjà les préférences off ; garde défensive pour un
    // faux app de test qui ignorerait le filtre ou un filtre ajusté.
    if (!user.getBool("notifyRecipeReviews")) continue;
    summary.users++;

    try {
      processUser(
        app,
        mailer,
        digest,
        user,
        email,
        runStart,
        opts.baseUrl,
        logger,
        summary,
      );
    } catch (err) {
      summary.failures++;
      log(logger, "error", "review digest: traitement auteur echoue", {
        userId: user.id,
        error: String(err),
      });
    }
  }

  log(logger, "info", "review digest: run termine", {
    runStart: runStart,
    users: summary.users,
    emailsSent: summary.emailsSent,
    failures: summary.failures,
  });
  return summary;
}

// CommonJS export
module.exports = {
  PAGE_SIZE: PAGE_SIZE,
  runReviewDigest: runReviewDigest,
};
