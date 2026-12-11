/**
 * Résumé quotidien des avis — sélection, groupement et construction de l'email.
 *
 * Logique pure partagée entre le cron JSVM et les tests Vitest : aucun accès à
 * `$app`, `$os`, au mailer ou au DOM. `baseUrl` est fourni explicitement par
 * l'appelant ; le module ne lit pas l'environnement.
 *
 * Chargé par `require(__hooks + "/lib/review-digest.js")` DANS le handler : les
 * handlers JSVM sont sérialisés puis rejoués isolément. Sans état mutable.
 *
 * Contrats :
 *   - sélection : `created` strictement postérieur au curseur, avis de l'auteur
 *     exclus, horodatage illisible exclu, curseur illisible traité comme absent ;
 *   - groupement : ordre d'apparition des recettes et des avis conservé ; un
 *     avis dont la recette est absente est ignoré (pas de lien mort) ; un titre
 *     vide reçoit `UNTITLED_RECIPE_LABEL` ;
 *   - email : extrait du commentaire normalisé (espaces compactés) et tronqué à
 *     `COMMENT_EXCERPT_MAX` caractères avant échappement HTML ; sujet au
 *     singulier/pluriel selon le nombre total d'avis ; pied de page « Mon
 *     compte » ; `options.baseUrl` requis, slash final toléré.
 *
 * `escapeHtml` est dupliqué depuis `email-templates.js` : un `require()`
 * relatif y échoue sous Vitest (le projet est `type: module`, Node traite le
 * `.js` requis comme ESM). Garder les deux implémentations alignées.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

var COMMENT_EXCERPT_MAX = 200;
var UNTITLED_RECIPE_LABEL = "Recette sans titre";
var UNKNOWN_AUTHOR_LABEL = "Un membre";

/**
 * Échappe les caractères HTML spéciaux (même contrat que l'export homonyme de
 * `email-templates.js`).
 *
 * @param {*} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (typeof str !== "string") str = String(str || "");
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * PocketBase sérialise les dates avec un espace (« 2026-01-02 03:04:05.000Z ») ;
 * les parseurs JS n'acceptent pas tous cette forme, d'où la normalisation en
 * « T » ISO avant `Date.parse`.
 *
 * @param {*} value
 * @returns {number} timestamp, NaN si illisible
 */
function parseTimestamp(value) {
  if (!value) return NaN;
  var text = String(value).replace(" ", "T");
  var time = Date.parse(text);
  return isNaN(time) ? NaN : time;
}

/**
 * Avis à inclure dans le digest d'un auteur.
 *
 * @param {Array<{created: string, createdBy: string}>} reviews
 * @param {string} authorId destinataire du digest
 * @param {string} [cursor] dernier horodatage notifié (inclus dans le passé
 *   strict ; un curseur vide ou illisible ramène tous les avis éligibles)
 * @returns {Array<*>} nouvel tableau, ordre d'entrée conservé
 */
function selectReviewsForDigest(reviews, authorId, cursor) {
  var list = reviews || [];
  var cursorTime = cursor ? parseTimestamp(cursor) : NaN;
  var hasCursor = !isNaN(cursorTime);
  var selected = [];

  for (var i = 0; i < list.length; i++) {
    var review = list[i];
    if (!review) continue;
    if (authorId && review.createdBy === authorId) continue;

    var createdTime = parseTimestamp(review.created);
    if (isNaN(createdTime)) continue;
    if (hasCursor && createdTime <= cursorTime) continue;

    selected.push(review);
  }

  return selected;
}

/**
 * Groupe les avis par recette.
 *
 * @param {Array<*>} reviews avis déjà sélectionnés
 * @param {Array<{id: string, title?: string}>} recipes recettes candidates
 * @returns {Array<{recipeId: string, recipeTitle: string, reviews: Array<*>}>}
 *   groupes dans l'ordre d'apparition ; un avis sans recette connue est ignoré
 */
function groupReviewsForDigest(reviews, recipes) {
  var recipeList = recipes || [];
  var recipeById = {};
  for (var r = 0; r < recipeList.length; r++) {
    var recipe = recipeList[r];
    if (!recipe || !recipe.id) continue;
    recipeById[recipe.id] = recipe;
  }

  var groups = [];
  var groupByRecipe = {};
  var list = reviews || [];

  for (var i = 0; i < list.length; i++) {
    var review = list[i];
    if (!review || !review.recipe) continue;

    var knownRecipe = recipeById[review.recipe];
    if (!knownRecipe) continue;

    var group = groupByRecipe[review.recipe];
    if (!group) {
      group = {
        recipeId: knownRecipe.id,
        recipeTitle: normalizeTitle(knownRecipe.title),
        reviews: [],
      };
      groupByRecipe[review.recipe] = group;
      groups.push(group);
    }

    group.reviews.push(review);
  }

  return groups;
}

/**
 * @param {*} title
 * @returns {string}
 */
function normalizeTitle(title) {
  if (title === undefined || title === null) return UNTITLED_RECIPE_LABEL;
  var text = String(title).replace(/\s+/g, " ").trim();
  return text ? text : UNTITLED_RECIPE_LABEL;
}

/**
 * @param {number} total
 * @returns {string}
 */
function buildSubject(total) {
  if (total === 0) return "Aucun nouvel avis sur vos recettes";
  if (total === 1) return "1 nouvel avis sur vos recettes";
  return total + " nouveaux avis sur vos recettes";
}

/**
 * @param {number} total
 * @returns {string}
 */
function buildHeading(total) {
  if (total === 0) return "Aucun nouvel avis";
  if (total === 1) return "Un nouvel avis sur vos recettes";
  return "Nouveaux avis sur vos recettes";
}

/**
 * Note affichée sous forme « 4/5 » ; sans note, libellé explicite.
 *
 * @param {*} rating
 * @returns {string} HTML
 */
function buildRatingHtml(rating) {
  if (typeof rating === "number" && rating > 0) {
    return (
      '<span style="color:#b7791f;font-weight:bold;">' + rating + "/5</span>"
    );
  }
  return '<span style="color:#718096;">Sans note</span>';
}

/**
 * Extrait du commentaire : espaces compactés, tronqué avant échappement.
 *
 * @param {*} comment
 * @returns {string} HTML échappé, vide si le commentaire est blanc
 */
function buildExcerptHtml(comment) {
  if (comment === undefined || comment === null) return "";

  var text = String(comment).replace(/\s+/g, " ").trim();
  if (!text) return "";

  if (text.length > COMMENT_EXCERPT_MAX) {
    text = text.slice(0, COMMENT_EXCERPT_MAX).replace(/\s+$/, "") + "\u2026";
  }

  return escapeHtml(text);
}

/**
 * @param {*} review
 * @returns {string} HTML d'un item de liste
 */
function buildReviewItemHtml(review) {
  var author = review.authorName ? String(review.authorName).trim() : "";
  if (!author) author = UNKNOWN_AUTHOR_LABEL;

  var html =
    '<div style="color:#2d3748;font-size:15px;margin:0 0 4px;">' +
    "<strong>" +
    escapeHtml(author) +
    "</strong> \u2014 " +
    buildRatingHtml(review.rating) +
    "</div>";

  var excerpt = buildExcerptHtml(review.comment);
  if (excerpt) {
    html +=
      '<p style="color:#555;font-size:15px;margin:0 0 12px;">' +
      excerpt +
      "</p>";
  }

  return '<li style="margin:0 0 8px;">' + html + "</li>";
}

/**
 * @param {{recipeId: string, recipeTitle: string, reviews: Array<*>}} group
 * @param {string} baseUrl sans slash final
 * @returns {string} HTML
 */
function buildGroupHtml(group, baseUrl) {
  var title = normalizeTitle(group.recipeTitle);
  var recipeUrl = baseUrl + "/recipe/" + encodeURIComponent(group.recipeId);
  var items = "";
  var reviews = group.reviews || [];

  for (var i = 0; i < reviews.length; i++) {
    items += buildReviewItemHtml(reviews[i]);
  }

  return (
    '<h2 style="color:#1a365d;font-size:20px;margin:24px 0 8px;">' +
    '<a href="' +
    recipeUrl +
    '" style="color:#1a365d;text-decoration:none;">' +
    escapeHtml(title) +
    "</a>" +
    "</h2>" +
    '<ul style="padding-left:20px;margin:0;">' +
    items +
    "</ul>"
  );
}

/**
 * Construit le sujet et le HTML du digest.
 *
 * Le builder est total : un digest vide produit un email « aucun avis » que le
 * handler peut ne pas envoyer (la décision d'envoi lui appartient).
 *
 * @param {Array<{recipeId: string, recipeTitle?: string, reviews: Array<*>}>} digest
 * @param {{baseUrl: string}} options URL publique d'une recette
 * @returns {{subject: string, html: string}}
 */
function buildReviewDigestEmail(digest, options) {
  var groups = digest || [];
  var opts = options || {};

  if (!opts.baseUrl) {
    throw new Error("buildReviewDigestEmail: options.baseUrl est requis");
  }

  var baseUrl = String(opts.baseUrl).replace(/\/+$/, "");
  var total = 0;
  for (var g = 0; g < groups.length; g++) {
    total += (groups[g].reviews || []).length;
  }

  var body = "";
  if (total === 0) {
    body =
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      "Aucun nouvel avis sur vos recettes." +
      "</p>";
  } else {
    body =
      '<p style="color:#555;font-size:15px;margin:16px 0;">' +
      "Voici les nouveaux avis laissés sur les recettes que vous avez créées." +
      "</p>";
    for (var i = 0; i < groups.length; i++) {
      if (!(groups[i].reviews || []).length) continue;
      body += buildGroupHtml(groups[i], baseUrl);
    }
  }

  var accountUrl = baseUrl + "/dashboard/user";
  var footer =
    '<p style="color:#a0aec0;font-size:13px;margin-top:32px;">' +
    "Vous recevez cet email parce que le résumé quotidien des avis est activé sur votre compte. " +
    '<a href="' +
    accountUrl +
    '" style="color:#4299e1;">Mon compte</a> permet de modifier cette préférence.' +
    "</p>";

  var html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px;">' +
    '<h1 style="color:#1a365d;font-size:24px;margin-top:0;">' +
    buildHeading(total) +
    "</h1>" +
    body +
    footer +
    "</div>";

  return { subject: buildSubject(total), html: html };
}

// CommonJS export
module.exports = {
  COMMENT_EXCERPT_MAX: COMMENT_EXCERPT_MAX,
  UNTITLED_RECIPE_LABEL: UNTITLED_RECIPE_LABEL,
  UNKNOWN_AUTHOR_LABEL: UNKNOWN_AUTHOR_LABEL,
  selectReviewsForDigest: selectReviewsForDigest,
  groupReviewsForDigest: groupReviewsForDigest,
  buildReviewDigestEmail: buildReviewDigestEmail,
};
