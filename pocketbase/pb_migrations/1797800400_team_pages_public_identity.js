/// <reference path="../pb_data/types.d.ts" />

/**
 * Identite publique des pages d'equipes (`team_pages`) — la page publique est
 * un objet a part entiere et ne lit plus le contenu de `teams` :
 *   - `name` (max 50) : nom public, requis pour publier ;
 *   - `city` (max 50) : ville publique ;
 *   - `department` (max 60) : libelle libre du departement saisi ;
 *   - `annonces` (max 1200) : annonces multi-ligne optionnelles.
 *
 * Backfill des pages existantes : `name` <- `teams.name`, `city` <-
 * `teams.city`, uniquement si le champ de la page est vide et si l'equipe se
 * lit. `teams.city` est ensuite retiree (aucun index ni contrainte ne s'y
 * appuie) : la ville Appwrite des equipes n'est pas reportee au cutover.
 *
 * La down migration re-cree `teams.city`, le re-remplit depuis
 * `team_pages.city` quand une page existe, puis retire les quatre champs.
 */

var PAGE_PUBLIC_FIELDS = [
  {
    name: "name",
    type: "text",
    required: false,
    max: 50,
    help: "Nom public affiche sur la page et dans l'annuaire ; requis pour publier.",
  },
  {
    name: "city",
    type: "text",
    required: false,
    max: 50,
    help: "Ville publique affichee sur la page et dans l'annuaire.",
  },
  {
    name: "department",
    type: "text",
    required: false,
    max: 60,
    help: "Libelle du departement tel que saisi (ex. Gironde) ; texte libre, aucune liste serveur.",
  },
  {
    name: "annonces",
    type: "text",
    required: false,
    max: 1200,
    help: "Annonces publiques multi-ligne (section Annonces de la page, juste apres A propos).",
  },
];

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
    var added = false;
    for (var i = 0; i < PAGE_PUBLIC_FIELDS.length; i++) {
      var def = PAGE_PUBLIC_FIELDS[i];
      if (hasField(pages, def.name)) continue;
      pages.fields.add(new Field(def));
      added = true;
    }
    if (added) app.save(pages);

    var pageRecords = app.findAllRecords("team_pages");
    if (pageRecords && pageRecords.length > 0) {
      for (var j = 0; j < pageRecords.length; j++) {
        var page = pageRecords[j];
        if (!page) continue;
        var team = null;
        try {
          team = app.findRecordById("teams", page.getString("team"));
        } catch (err) {
          team = null;
        }
        if (!team) continue;
        var changed = false;
        if (!String(page.getString("name") || "")) {
          var teamName = team.getString("name") || "";
          if (teamName) {
            page.set("name", teamName);
            changed = true;
          }
        }
        if (!String(page.getString("city") || "")) {
          var teamCity = team.getString("city") || "";
          if (teamCity) {
            page.set("city", teamCity);
            changed = true;
          }
        }
        if (changed) app.save(page);
      }
    }

    var teams = findCollection(app, "teams");
    if (!teams) throw new Error("Collection teams introuvable");
    if (hasField(teams, "city")) {
      teams.fields.removeByName("city");
      app.save(teams);
    }
  },
  function (app) {
    var teams = findCollection(app, "teams");
    if (!teams) throw new Error("Collection teams introuvable");
    if (!hasField(teams, "city")) {
      teams.fields.add(
        new Field({
          name: "city",
          type: "text",
          required: false,
        }),
      );
      app.save(teams);
    }

    var pageRecords = app.findAllRecords("team_pages");
    if (pageRecords && pageRecords.length > 0) {
      for (var i = 0; i < pageRecords.length; i++) {
        var page = pageRecords[i];
        if (!page) continue;
        var pageCity = page.getString("city") || "";
        if (!pageCity) continue;
        var team = null;
        try {
          team = app.findRecordById("teams", page.getString("team"));
        } catch (err) {
          team = null;
        }
        if (!team) continue;
        if (!String(team.getString("city") || "")) {
          team.set("city", pageCity);
          app.save(team);
        }
      }
    }

    var pages = findCollection(app, "team_pages");
    if (!pages) return;
    var removed = false;
    for (var j = 0; j < PAGE_PUBLIC_FIELDS.length; j++) {
      var name = PAGE_PUBLIC_FIELDS[j].name;
      if (hasField(pages, name)) {
        pages.fields.removeByName(name);
        removed = true;
      }
    }
    if (removed) app.save(pages);
  },
);
