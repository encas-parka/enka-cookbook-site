/// <reference path="../pb_data/types.d.ts" />

/**
 * Campagnes d'emails superuser (`mailings`, hors sync) et audience par groupes.
 *
 * `users.groupes` est un select multi Hidden : les comptes ordinaires ne le
 * voient pas dans les réponses API et leurs écritures sur ce champ sont
 * ignorées ; le superuser le lit, l'écrit et filtre dessus. `users.mailingOptOut`
 * est la préférence réglable depuis « Mon compte » et respectée à l'envoi.
 *
 * Règles `mailings` toutes `null` : collection inaccessible hors superuser,
 * aucune insertion dans le registre de sync (ADR 0006), aucune tombstone.
 * Le hook `mailings.pb.js` porte l'unique transition d'envoi ; voir
 * `docs/pocketbase-flux-metier.md` § Campagnes d'emails.
 */

var MAILING_GROUPS = [
  "cuisine",
  "appro",
  "communication",
  "logistique",
  "tresorerie",
  "benevolat",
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
    var users = findCollection(app, "users");
    if (!users) throw new Error("Collection users introuvable");

    if (!hasField(users, "groupes")) {
      users.fields.add(
        new SelectField({
          name: "groupes",
          values: MAILING_GROUPS,
          maxSelect: MAILING_GROUPS.length,
          hidden: true,
          required: false,
          presentable: false,
        }),
      );
    }
    if (!hasField(users, "mailingOptOut")) {
      users.fields.add(
        new BoolField({ name: "mailingOptOut", required: false }),
      );
    }
    app.save(users);

    var mailings = findCollection(app, "mailings");
    if (!mailings) {
      mailings = new Collection({
        type: "base",
        name: "mailings",
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        indexes: ["CREATE INDEX `idx_mailings_status` ON `mailings` (`status`)"],
        fields: [
          { name: "subject", type: "text", required: true, max: 500 },
          { name: "bodyHtml", type: "editor", required: true },
          {
            name: "audience",
            type: "select",
            values: ["all", "groups"],
            maxSelect: 1,
            required: true,
          },
          {
            name: "groups",
            type: "select",
            values: MAILING_GROUPS,
            maxSelect: MAILING_GROUPS.length,
            required: false,
          },
          {
            name: "status",
            type: "select",
            values: ["draft", "sending", "sent", "failed"],
            maxSelect: 1,
            required: true,
          },
          { name: "dispatched", type: "bool", required: false },
          { name: "dispatchCount", type: "number", min: 0, required: false },
          { name: "audienceSnapshot", type: "json", required: false },
          { name: "results", type: "json", required: false },
          { name: "sentAt", type: "date", required: false },
          { name: "lastError", type: "text", required: false },
        ],
      });
      app.save(mailings);
    }
  },
  function (app) {
    var users = findCollection(app, "users");
    if (users) {
      users.fields.removeByName("groupes");
      users.fields.removeByName("mailingOptOut");
      app.save(users);
    }
    var mailings = findCollection(app, "mailings");
    if (mailings) app.delete(mailings);
  },
);
