/**
 * Agrégat d'avis d'une recette — logique pure partagée avec les hooks JSVM.
 *
 * `ratingCount` ne compte que les avis porteurs d'une note > 0 ; `reviewCount`
 * compte tous les avis, y compris ceux réduits à un commentaire. Un avis sans
 * note (0, null, absent) ne contribue donc ni à la somme ni au nombre de notes.
 *
 * Chargé par `require(__hooks + "/lib/review-stats.js")` DANS le handler : les
 * handlers JSVM sont sérialisés puis rejoués isolément. Sans état mutable.
 *
 * ES5 (var, pas d'arrow) : contrainte JSVM.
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

// CommonJS export
module.exports = {
  computeRecipeStats: computeRecipeStats,
};
