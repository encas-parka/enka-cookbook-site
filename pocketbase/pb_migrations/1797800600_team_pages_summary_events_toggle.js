/// <reference path="../pb_data/types.d.ts" />

/**
 * Pages publiques d'equipes — assouplissement des requis et bascule des
 * prochaines cantines :
 *   - `summary` : borne ramenee de 350 a 250, aide precise (« Votre cantine, en
 *     quelques mots ; resume public (meta description et carte d'annuaire) ») ;
 *     aucune troncature n'est appliquee aux enregistrements existants ;
 *   - `region` : aide mise a jour, la region devient facultative (utile pour le
 *     filtre par region de l'annuaire) ;
 *   - `publicEventsEnabled` (bool) : affiche le bloc des prochaines cantines
 *     sur la page publique, backfill a vrai sur toutes les pages existantes.
 *
 * La down migration restaure les bornes et aides d'origine puis retire
 * `publicEventsEnabled`.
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

var SUMMARY_HELP =
  "Votre cantine, en quelques mots ; resume public (meta description et carte d'annuaire)";
var SUMMARY_HELP_ORIGINAL =
  "Resume public (meta description et carte d'annuaire).";
var REGION_HELP_ORIGINAL = "Region francaise (slug), requise pour publier la page.";
var REGION_HELP_NEW =
  "Region francaise (slug), facultative ; sert au filtre par region de l'annuaire.";
var PUBLIC_EVENTS_HELP =
  "Afficher le bloc des prochaines cantines publiees sur la page (defaut vrai).";

migrate(
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) throw new Error("Collection team_pages introuvable");

    var summary = pages.fields.getByName("summary");
    summary.max = 250;
    summary.help = SUMMARY_HELP;

    var region = pages.fields.getByName("region");
    region.help = REGION_HELP_NEW;

    if (!hasField(pages, "publicEventsEnabled")) {
      pages.fields.add(
        new Field({
          name: "publicEventsEnabled",
          type: "bool",
          required: false,
          help: PUBLIC_EVENTS_HELP,
        }),
      );
    }
    app.save(pages);

    var pageRecords = app.findAllRecords("team_pages");
    if (pageRecords && pageRecords.length > 0) {
      for (var i = 0; i < pageRecords.length; i++) {
        var page = pageRecords[i];
        if (!page) continue;
        if (page.getBool("publicEventsEnabled") === true) continue;
        page.set("publicEventsEnabled", true);
        app.save(page);
      }
    }
  },
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) return;

    var summary = pages.fields.getByName("summary");
    summary.max = 350;
    summary.help = SUMMARY_HELP_ORIGINAL;

    var region = pages.fields.getByName("region");
    region.help = REGION_HELP_ORIGINAL;

    if (hasField(pages, "publicEventsEnabled")) {
      pages.fields.removeByName("publicEventsEnabled");
    }
    app.save(pages);
  },
);
