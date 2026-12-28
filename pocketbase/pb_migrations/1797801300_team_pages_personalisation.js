/// <reference path="../pb_data/types.d.ts" />

/**
 * Pages publiques d'equipes — personnalisation (textes de sections, theme,
 * reglages de titre) : ajoute a `team_pages` les champs de personnalisation
 * de l'apparence et des titres de section.
 *
 * Champs ajoutes :
 *   - `theme` (texte) : slug de theme, vide/inconnu -> Enka au rendu ;
 *   - `headingSize` (texte) : compact | normal | large, vide/inconnu -> normal ;
 *   - `headingUnderline` (bool) : soulignement des h1/h2, defaut vrai ;
 *   - `headingCapitalize` (bool) : majuscules sur h1/h2, defaut faux ;
 *   - `sectionAboutTitle`, `sectionAnnoncesTitle`, `sectionCantinesTitle`,
 *     `sectionContactTitle` (texte, 40 max) : titres de sections, vide ->
 *     texte par defaut au rendu ;
 *   - `contactFormIntro` (texte, 300 max) : introduction du formulaire de
 *     contact, vide -> texte par defaut.
 *
 * Les images (logo, banniere) sont ajoutees par une migration ulterieure.
 * Les regles API sont inchangees.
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

migrate(
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) throw new Error("Collection team_pages introuvable");

    if (!hasField(pages, "theme")) {
      pages.fields.add(
        new Field({
          name: "theme",
          type: "text",
          required: false,
          max: 40,
          help: "Slug de theme de couleur (enka, ocean, foret, ambre, aubergine, corail, ardoise, nuit, cave) ; vide ou inconnu -> Enka.",
        }),
      );
    }
    if (!hasField(pages, "headingSize")) {
      pages.fields.add(
        new Field({
          name: "headingSize",
          type: "text",
          required: false,
          max: 20,
          help: "Taille des titres h1/h2 : compact | normal | large (defaut normal).",
        }),
      );
    }
    if (!hasField(pages, "headingUnderline")) {
      pages.fields.add(
        new Field({
          name: "headingUnderline",
          type: "bool",
          required: false,
          help: "Soulignement des h1/h2 (defaut vrai).",
        }),
      );
    }
    if (!hasField(pages, "headingCapitalize")) {
      pages.fields.add(
        new Field({
          name: "headingCapitalize",
          type: "bool",
          required: false,
          help: "Majuscules sur les h1/h2 (defaut faux).",
        }),
      );
    }
    var titleFields = [
      { name: "sectionAboutTitle", help: "Titre de la section A propos (40 max, vide -> defaut)." },
      { name: "sectionAnnoncesTitle", help: "Titre de la section Annonces (40 max, vide -> defaut)." },
      { name: "sectionCantinesTitle", help: "Titre de la section Nos prochaines cantines (40 max, vide -> defaut)." },
      { name: "sectionContactTitle", help: "Titre de la section Nous contacter (40 max, vide -> defaut)." },
    ];
    for (var i = 0; i < titleFields.length; i++) {
      var tf = titleFields[i];
      if (!hasField(pages, tf.name)) {
        pages.fields.add(
          new Field({
            name: tf.name,
            type: "text",
            required: false,
            max: 40,
            help: tf.help,
          }),
        );
      }
    }
    if (!hasField(pages, "contactFormIntro")) {
      pages.fields.add(
        new Field({
          name: "contactFormIntro",
          type: "text",
          required: false,
          max: 300,
          help: "Introduction du formulaire de contact (300 max, vide -> defaut).",
        }),
      );
    }

    app.save(pages);

    var pageRecords = app.findAllRecords("team_pages");
    if (pageRecords && pageRecords.length > 0) {
      for (var i = 0; i < pageRecords.length; i++) {
        var page = pageRecords[i];
        if (!page) continue;
        if (page.getBool("headingUnderline") === true) continue;
        page.set("headingUnderline", true);
        app.save(page);
      }
    }
  },
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) return;
    var toRemove = [
      "theme",
      "headingSize",
      "headingUnderline",
      "headingCapitalize",
      "sectionAboutTitle",
      "sectionAnnoncesTitle",
      "sectionCantinesTitle",
      "sectionContactTitle",
      "contactFormIntro",
    ];
    for (var i = 0; i < toRemove.length; i++) {
      if (hasField(pages, toRemove[i])) {
        pages.fields.removeByName(toRemove[i]);
      }
    }
    app.save(pages);
  },
);