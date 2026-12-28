/// <reference path="../pb_data/types.d.ts" />

/**
 * Pages publiques d'equipes — images (logo, banniere) : ajoute a `team_pages`
 * deux champs fichier uniques, non proteges, jpeg/png/webp, 2 Mo max, sans
 * miniatures serveur.
 *
 * Champs ajoutes :
 *   - `logo` (file) : logo de l'equipe, affiche a cote du nom et dans la carte
 *     de l'annuaire ;
 *   - `banner` (file) : banniere en bande 3:1 en tete de page, sert d'og:image.
 *
 * Regles API inchangees. Le fichier est stocke cote PocketBase et servi par
 * son URL publique `/api/files/team_pages/{id}/{fichier}`.
 */

function findCollection(app, name) {
  try {
    return app.findCollectionByNameOrId(name);
  } catch (err) {
    return null;
  }
}

function hasField(collection, name) {
  for (var i = 0; i < collection.fields.length; i++) {
    if (collection.fields[i].name === name) return true;
  }
  return false;
}

var IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
var IMAGE_MAX_SIZE = 2097152;

migrate(
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) throw new Error("Collection team_pages introuvable");

    var imageFields = ["logo", "banner"];
    for (var i = 0; i < imageFields.length; i++) {
      var fieldName = imageFields[i];
      if (hasField(pages, fieldName)) continue;
      pages.fields.add(
        new Field({
          name: fieldName,
          type: "file",
          required: false,
          maxSelect: 1,
          maxSize: IMAGE_MAX_SIZE,
          mimeTypes: IMAGE_MIME_TYPES,
          thumbs: [],
          protected: false,
          help:
            fieldName === "logo"
              ? "Logo de l'equipe (jpeg/png/webp, 2 Mo max)."
              : "Banniere en bande 3:1 (jpeg/png/webp, 2 Mo max).",
        }),
      );
    }

    app.save(pages);
  },
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) return;
    var toRemove = ["logo", "banner"];
    for (var i = 0; i < toRemove.length; i++) {
      if (hasField(pages, toRemove[i])) {
        pages.fields.removeByName(toRemove[i]);
      }
    }
    app.save(pages);
  },
);