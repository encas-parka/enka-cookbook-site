/**
 * Agrégat d'avis d'une recette — logique pure partagée avec les hooks JSVM,
 * et projection `recipe_stats` qui l'accompagne.
 *
 * `ratingCount` ne compte que les avis porteurs d'une note > 0 ; `reviewCount`
 * compte tous les avis, y compris ceux réduits à un commentaire. Un avis sans
 * note (0, null, absent) ne contribue donc ni à la somme ni au nombre de notes.
 *
 * Chargé par `require(__hooks + "/lib/review-stats.js")` DANS le handler : les
 * handlers JSVM sont sérialisés puis rejoués isolément. Sans état mutable.
 *
 * `refreshRecipeStats` reçoit l'app de l'événement (`e.app`, app
 * transactionnelle du save) et ne touche jamais `$app` : le save de la
 * projection doit participer à la transaction de l'avis.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

/**
 * @param {Array<{rating?: number}>} reviews avis de la recette
 * @returns {{ratingSum: number, ratingCount: number, reviewCount: number}}
 */
function computeRecipeStats(reviews) {
  var ratingSum = 0;
  var ratingCount = 0;
  var reviewCount = 0;
  var list = reviews || [];

  for (var i = 0; i < list.length; i++) {
    var review = list[i];
    if (!review) continue;

    reviewCount += 1;

    var rating = review.rating;
    if (typeof rating === "number" && rating > 0) {
      ratingSum += rating;
      ratingCount += 1;
    }
  }

  return {
    ratingSum: ratingSum,
    ratingCount: ratingCount,
    reviewCount: reviewCount,
  };
}

var AGGREGATE_PAGE_SIZE = 1000;

/**
 * Tous les avis d'une recette, paginés au-delà du plafond de 1000.
 *
 * @param {any} app app PocketBase (transactionnelle du hook)
 * @param {string} recipeId
 * @param {{warn: function}} logger
 * @returns {Array<{rating: number}>}
 */
function loadReviewRatings(app, recipeId, logger) {
  var ratings = [];
  var offset = 0;

  for (;;) {
    var page = app.findRecordsByFilter(
      "recipe_reviews",
      "recipe = {:recipe}",
      "",
      AGGREGATE_PAGE_SIZE,
      offset,
      { recipe: recipeId },
    );

    for (var i = 0; i < page.length; i++) {
      ratings.push({ rating: page[i].getInt("rating") });
    }

    if (page.length < AGGREGATE_PAGE_SIZE) break;

    offset += AGGREGATE_PAGE_SIZE;
    logger.warn(
      "Recipe stats: review page full, next page fetched",
      "recipeId",
      recipeId,
      "offset",
      String(offset),
    );
  }

  return ratings;
}

/**
 * Recale la projection `recipe_stats` d'un avis après create/update/delete.
 *
 * Sortie silencieuse si l'avis ne porte pas de recette ou si la recette a
 * disparu (cascade de suppression). Une projection absente n'est créée que
 * quand des avis subsistent : une ligne à zéro est conservée, jamais fabriquée.
 *
 * @param {any} app app PocketBase (transactionnelle du hook)
 * @param {any} review record de l'avis, même supprimé
 * @param {{warn: function}} logger
 * @returns {any|null} la projection sauvegardée, ou null
 */
function refreshRecipeStats(app, review, logger) {
  var recipeId = review ? review.getString("recipe") : "";
  if (!recipeId) return null;

  try {
    app.findRecordById("recipes", recipeId);
  } catch (err) {
    // Recette absente : la cascade a déjà emporté la cible, rien à projeter.
    return null;
  }

  var computed = computeRecipeStats(loadReviewRatings(app, recipeId, logger));

  var stats = null;
  try {
    stats = app.findFirstRecordByFilter("recipe_stats", "recipe = {:recipe}", {
      recipe: recipeId,
    });
  } catch (err) {
    stats = null;
  }

  if (!stats) {
    if (computed.reviewCount === 0) return null;
    stats = new Record(app.findCollectionByNameOrId("recipe_stats"));
    stats.set("recipe", recipeId);
  } else if (
    stats.getInt("ratingSum") === computed.ratingSum &&
    stats.getInt("ratingCount") === computed.ratingCount &&
    stats.getInt("reviewCount") === computed.reviewCount
  ) {
    return stats;
  }

  stats.set("ratingSum", computed.ratingSum);
  stats.set("ratingCount", computed.ratingCount);
  stats.set("reviewCount", computed.reviewCount);
  app.save(stats);

  return stats;
}

// CommonJS export
module.exports = {
  computeRecipeStats: computeRecipeStats,
  refreshRecipeStats: refreshRecipeStats,
};
