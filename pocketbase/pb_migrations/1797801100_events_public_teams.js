/// <reference path="../pb_data/types.d.ts" />

/**
 * Opt-in public par equipe : `events.publicTeams`, snapshot JSON
 * `[{ id, name }]` des equipes dont la page publique affiche l'evenement.
 *
 * Une relation multi ne convient pas : les regles de `teams` ne rendent une
 * equipe lisible qu'a ses membres, or le badge « publie sur la page publique
 * de <equipe> » doit s'afficher pour tous les participants de l'evenement.
 * L'`id` porte la semantique, le `name` est un snapshot dont le hook
 * `events-public-fields.pb.js` force la valeur depuis le record `teams`.
 * `listedPublicly` reste en place comme miroir serveur (`publicTeams` non
 * vide) : il porte le filtre grossier `PUBLISHED_EVENTS_FILTER` et un filtre
 * PocketBase sur JSON n'est pas fiable.
 *
 * Backfill : chaque evenement `listedPublicly = true` recoit une entree par
 * equipe de ses `events.teams` (l'affichage public d'avant filtrait sur
 * `events.teams`) ; une equipe introuvable est ignoree. Un evenement liste
 * sans aucune equipe reste donc sans `publicTeams` et son miroir retombe a
 * faux (il n'apparaissait deja sur aucune page).
 *
 * La down migration retire le champ ; `listedPublicly` reste tel quel.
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
    var events = findCollection(app, "events");
    if (!events) throw new Error("Collection events introuvable");
    if (!hasField(events, "publicTeams")) {
      events.fields.add(
        new Field({
          name: "publicTeams",
          type: "json",
          required: false,
          maxSize: 0,
          help: "Equipes dont la page publique affiche l'evenement : snapshot [{ id, name }], nom force serveur.",
        }),
      );
      app.save(events);
    }

    var toBackfill = [];
    var records = app.findAllRecords("events");
    if (records && records.length > 0) {
      for (var i = 0; i < records.length; i++) {
        var event = records[i];
        if (!event || event.getBool("listedPublicly") !== true) continue;
        var teamIds = event.getStringSlice("teams") || [];
        var entries = [];
        for (var j = 0; j < teamIds.length; j++) {
          var teamId = String(teamIds[j] || "");
          if (!teamId) continue;
          try {
            var team = app.findRecordById("teams", teamId);
            var name = team.getString("name") || "";
            if (name) entries.push({ id: teamId, name: name });
          } catch (err) {
            // equipe supprimee : rien a publier pour elle
          }
        }
        toBackfill.push({ event: event, entries: entries });
      }
    }
    for (var k = 0; k < toBackfill.length; k++) {
      var item = toBackfill[k];
      item.event.set("publicTeams", item.entries);
      item.event.set("listedPublicly", item.entries.length > 0);
      app.save(item.event);
    }
  },
  function (app) {
    var events = findCollection(app, "events");
    if (!events) return;
    if (hasField(events, "publicTeams")) {
      events.fields.removeByName("publicTeams");
      app.save(events);
    }
  },
);
