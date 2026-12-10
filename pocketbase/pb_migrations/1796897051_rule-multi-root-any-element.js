/// <reference path="../pb_data/types.d.ts" />

// Correctif daté du snapshot 1796832300, déjà appliqué au cutover : on ne
// réécrit pas le snapshot, on corrige les règles sur une instance existante.
// Sur une traversée de relation multi (eventId.teams.members), `~` est un
// match-all : un event à plusieurs équipes masque ses enfants aux membres
// d'une seule équipe. `?~` est any-element et restaure l'accès sans fuite.
// Le `~` direct sur un champ multi (teams.members, guestUsers, …) reste un
// LIKE et n'est volontairement pas touché ici.
//
// Pièges JSVM vérifiés sur 0.41.1 : les règles s'écrivent en notation pointée
// (`c.listRule = …`, pas `c[rule] = …`), et `typeof c.listRule` vaut "object"
// (wrapper Go) — un garde `typeof === "string"` empêcherait toute écriture.
migrate(
  (app) => {
    const swapAll = (c, from, to) => {
      if (c.listRule != null) c.listRule = c.listRule.split(from).join(to);
      if (c.viewRule != null) c.viewRule = c.viewRule.split(from).join(to);
      if (c.createRule != null)
        c.createRule = c.createRule.split(from).join(to);
      if (c.updateRule != null)
        c.updateRule = c.updateRule.split(from).join(to);
      if (c.deleteRule != null)
        c.deleteRule = c.deleteRule.split(from).join(to);
    };

    for (const name of [
      "products",
      "purchases",
      "event_materiel",
      "event_todos",
      "teamdocs",
    ]) {
      const c = app.findCollectionByNameOrId(name);
      swapAll(
        c,
        "eventId.teams.members ~ @request.auth.id",
        "eventId.teams.members ?~ @request.auth.id",
      );
      app.save(c);
    }

    const deletions = app.findCollectionByNameOrId("deletions");
    if (deletions.listRule != null) {
      let value = deletions.listRule
        .split("event.teams.members ~ @request.auth.id")
        .join("event.teams.members ?~ @request.auth.id");
      // Après la passe `event.…`, il ne reste que le grant direct `teams`.
      deletions.listRule = value
        .split("teams.members ~ @request.auth.id")
        .join("teams.members ?~ @request.auth.id");
    }
    if (deletions.viewRule != null) {
      let value = deletions.viewRule
        .split("event.teams.members ~ @request.auth.id")
        .join("event.teams.members ?~ @request.auth.id");
      deletions.viewRule = value
        .split("teams.members ~ @request.auth.id")
        .join("teams.members ?~ @request.auth.id");
    }
    app.save(deletions);
  },
  (app) => {
    const swapAll = (c, from, to) => {
      if (c.listRule != null) c.listRule = c.listRule.split(from).join(to);
      if (c.viewRule != null) c.viewRule = c.viewRule.split(from).join(to);
      if (c.createRule != null)
        c.createRule = c.createRule.split(from).join(to);
      if (c.updateRule != null)
        c.updateRule = c.updateRule.split(from).join(to);
      if (c.deleteRule != null)
        c.deleteRule = c.deleteRule.split(from).join(to);
    };

    for (const name of [
      "products",
      "purchases",
      "event_materiel",
      "event_todos",
      "teamdocs",
    ]) {
      const c = app.findCollectionByNameOrId(name);
      swapAll(
        c,
        "eventId.teams.members ?~ @request.auth.id",
        "eventId.teams.members ~ @request.auth.id",
      );
      app.save(c);
    }

    const deletions = app.findCollectionByNameOrId("deletions");
    if (deletions.listRule != null) {
      let value = deletions.listRule
        .split("event.teams.members ?~ @request.auth.id")
        .join("event.teams.members ~ @request.auth.id");
      deletions.listRule = value
        .split("teams.members ?~ @request.auth.id")
        .join("teams.members ~ @request.auth.id");
    }
    if (deletions.viewRule != null) {
      let value = deletions.viewRule
        .split("event.teams.members ?~ @request.auth.id")
        .join("event.teams.members ~ @request.auth.id");
      deletions.viewRule = value
        .split("teams.members ?~ @request.auth.id")
        .join("teams.members ~ @request.auth.id");
    }
    app.save(deletions);
  },
);
