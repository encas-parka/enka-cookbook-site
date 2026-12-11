/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : garde de suppression d'une recette référencée par un menu d'event.
 *
 * `events.meals` est un JSON (références faibles, ADR 0010) : PocketBase ne
 * voit pas les références recette→event et supprimerait la recette sous un
 * menu actif, laissant des entrées de menu sans cible. Ce hook est la
 * garantie autoritaire — la modale de suppression (UI) n'est qu'une
 * dissuasion en amont.
 *
 * Sémantique :
 *   - recette référencée dans `meals` d'un event `proposition`/`confirmed`
 *     → 400 métier avec les events en cause, delete annulé ;
 *   - fail-closed : toute autre valeur de statut (héritée `locked`, vide,
 *     ou future inconnue) refuse aussi — la liste d'acceptation explicite
 *     `proposition`/`confirmed` n'existe que pour le join, pas ici ;
 *   - tolérance produit assumée : `archive`/`canceled` acceptent les refs
 *     cassées (l'event est clos, le menu n'est plus vivant).
 *
 * Le balayage des events est complet (volume trivial à l'échelle actuelle ;
 * plafond 999 comme les cascades existantes). La normalisation de `meals`
 * en collections à lignes rendra ce scan exact — le plafond et le JSON sont
 * les limites assumées d'ici là.
 *
 * Un delete programmatique (`$app.delete`, cascade de compte…) ne passe pas
 * par ce hook de requête : la suppression de compte n'est pas bloquée par
 * les menus, conformément à l'ADR 0014 (l'historique collectif survit).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 * Les aides vivent DANS le
 * handler : les handlers sont sérialisés puis rejoués isolément, un
 * top-level de ce fichier y serait indéfini.
 */

onRecordDeleteRequest(function (e) {
  var recipeId = e.record.id;

  // Lecture d'un champ JSON en tableau JS pur. get() sur un champ JSON
  // renvoie l'export goja du []byte brut (codes ASCII) — getString() rend
  // le texte JSON : parse (même aide que join-event).
  var parseMeals = function (record) {
    var raw = record.getString("meals");
    if (!raw) {
      return [];
    }
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  };

  // La référence recette vit dans meal.recipes[].recipeUuid (weak ref
  // texte, types/events.d.ts). Un id ne matche qu'un type string : les
  // entrées non conformes sont ignorées, pas interprétées.
  var referencesRecipe = function (meals) {
    for (var m = 0; m < meals.length; m++) {
      var meal = meals[m];
      if (!meal || typeof meal !== "object") {
        continue;
      }
      var recipes = meal.recipes;
      if (!Array.isArray(recipes)) {
        continue;
      }
      for (var r = 0; r < recipes.length; r++) {
        var entry = recipes[r];
        if (
          entry &&
          typeof entry === "object" &&
          entry.recipeUuid === recipeId
        ) {
          return true;
        }
      }
    }
    return false;
  };

  var events = $app.findRecordsByFilter("events", "id != ''", "", 999, 0, {});
  var blockers = [];
  for (var i = 0; i < events.length; i++) {
    var event = events[i];
    var status = event.getString("status");

    // Tolérance archive/canceled ; tout le reste refuse (fail-closed).
    if (status === "archive" || status === "canceled") {
      continue;
    }
    if (referencesRecipe(parseMeals(event))) {
      blockers.push(event.getString("name") || event.id);
    }
  }

  if (blockers.length > 0) {
    $app
      .logger()
      .info(
        "Recipe delete refused: referenced by event menu(s)",
        "recipeId",
        recipeId,
        "events",
        blockers.join(", "),
      );
    throw new BadRequestError(
      "Cette recette est utilisée dans le menu de : " +
        blockers.join(", ") +
        ". Retirez-la des menus concernés avant de la supprimer.",
    );
  }

  e.next();
}, "recipes");
