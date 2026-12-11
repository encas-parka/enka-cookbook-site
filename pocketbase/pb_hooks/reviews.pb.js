/// <reference path="../pb_data/types.d.ts" />

/**
 * Hooks des avis de recettes (`recipe_reviews`) — invariants et règles :
 * `docs/avis-et-notes.md` (collections d'avis) et ADR 0013.
 *
 * Ce que ces hooks garantissent, quel que soit le client :
 *   - `authorName` est un snapshot serveur du compte `createdBy` (nom, puis
 *     email, puis chaîne vide) ; une valeur soumise est écrasée ;
 *   - seuls `rating` et `comment` traversent une mise à jour : `createdBy`,
 *     `recipe` et `authorName` sont réinitialisés depuis l'original (sauf
 *     superuser : l'Admin UI peut anonymiser un avis à la main, ADR 0014) ;
 *   - un update qui viderait l'avis (note ≤ 0 et commentaire blanc) est refusé
 *     en 400 : l'invariant « note ou commentaire » vaut aussi après édition ;
 *   - `recipe_stats` est recalculée en entier après chaque create/update/delete
 *     (auto-réparateur, pas de delta), dans la transaction du save de l'avis.
 *
 * L'agrégat utilise `e.app`, l'app transactionnelle que PocketBase rebinde sur
 * l'événement, et jamais `$app` : un save via l'app parente dans un hook
 * exécuté sous transaction risque le deadlock sur le verrou d'écriture SQLite.
 * Une recette absente (cascade de suppression) fait sortir sans erreur.
 *
 * Les handlers JSVM sont sérialisés puis rejoués isolément : l'aide est chargée
 * par `require()` DANS le handler. `e.next()` est requis dans tous les hooks
 * chaînables, y compris sur une sortie anticipée.
 *
 * Limite : un update serveur qui déplacerait un avis d'une recette à l'autre
 * ne recalculerait que la recette cible. Aucun chemin applicatif ne le fait
 * (la garde d'édition bloque les updates API hors superuser, et les seules
 * écritures internes sont des creates/deletes).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

onRecordCreate(function (e) {
  var record = e.record;
  var createdBy = record.getString("createdBy");
  var authorName = "";

  if (createdBy) {
    try {
      var user = e.app.findRecordById("users", createdBy);
      authorName = user.getString("name") || user.getString("email") || "";
    } catch (err) {
      // Compte introuvable : le snapshot reste vide, l'avis n'est pas perdu.
    }
  }

  record.set("authorName", authorName);

  e.next();
}, "recipe_reviews");

onRecordUpdateRequest(function (e) {
  // Admin UI : le superuser peut anonymiser un avis a la main (createdBy vide)
  // ou corriger un avis vide. Le protocole de suppression de compte passe par
  // `$app.save` (model hook) et n'est pas concerne par ce handler.
  if (e.hasSuperuserAuth()) {
    e.next();
    return;
  }

  var record = e.record;
  var original = record.original();

  if (original) {
    record.set("createdBy", original.getString("createdBy"));
    record.set("recipe", original.getString("recipe"));
    record.set("authorName", original.getString("authorName"));
  }

  var rating = record.getInt("rating");
  var comment = (record.getString("comment") || "").trim();

  if (rating <= 0 && comment === "") {
    throw new BadRequestError(
      "Un avis ne peut pas être vide : ajoutez une note ou un commentaire.",
    );
  }

  e.next();
}, "recipe_reviews");

onRecordAfterCreateSuccess(function (e) {
  var stats = require(__hooks + "/lib/review-stats.js");
  stats.refreshRecipeStats(e.app, e.record, e.app.logger());
  e.next();
}, "recipe_reviews");

onRecordAfterUpdateSuccess(function (e) {
  var stats = require(__hooks + "/lib/review-stats.js");
  stats.refreshRecipeStats(e.app, e.record, e.app.logger());
  e.next();
}, "recipe_reviews");

onRecordAfterDeleteSuccess(function (e) {
  var stats = require(__hooks + "/lib/review-stats.js");
  stats.refreshRecipeStats(e.app, e.record, e.app.logger());
  e.next();
}, "recipe_reviews");
