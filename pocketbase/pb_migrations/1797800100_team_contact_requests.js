/// <reference path="../pb_data/types.d.ts" />

/**
 * Demandes de contact des pages publiques d'equipes (`team_contact_requests`,
 * hors sync).
 *
 * Une demande est creee uniquement par la route publique
 * `POST /cantines/{slug}/contact` (`createRule: null` — aucune ecriture
 * directe par l'API). Les membres de l'equipe lisent et font avancer le
 * statut (`new -> read -> archived`) ; seuls les owners suppriment
 * (effacement reel, pas de tombstone : collection hors moteur de sync).
 *
 * Les reponses de l'equipe vivent dans `replies` (json append-only, ecrit par
 * la route de reponse qui contourne les regles) : `:changed` refuse toute
 * modification de `replies` ou des champs du visiteur par l'API. Un passage
 * a `read` n'est permis que depuis `new` ; `archived` depuis tout etat non
 * archive ; `answered` n'est pose que par la route de reponse.
 *
 * `replies` n'a pas de valeur par defaut exprimable en schema json : la route
 * d'ecriture pose `[]` explicitement.
 */

function findCollection(app, name) {
  try {
    return app.findCollectionByNameOrId(name);
  } catch (err) {
    return null;
  }
}

migrate(
  function (app) {
    var requests = findCollection(app, "team_contact_requests");
    if (!requests) {
      requests = new Collection({
        type: "base",
        name: "team_contact_requests",
        listRule: '@request.auth.id != "" && team.members ~ @request.auth.id',
        viewRule: '@request.auth.id != "" && team.members ~ @request.auth.id',
        createRule: null,
        updateRule:
          '@request.auth.id != "" && team.members ~ @request.auth.id && @request.body.team:changed = false && @request.body.senderName:changed = false && @request.body.senderEmail:changed = false && @request.body.message:changed = false && @request.body.replies:changed = false && (@request.body.status = status || (@request.body.status = "read" && status = "new") || (@request.body.status = "archived" && status != "archived"))',
        deleteRule:
          '@request.auth.id != "" && team.owners ~ @request.auth.id',
        indexes: [
          "CREATE INDEX `idx_team_contact_requests_team_updated` ON `team_contact_requests` (`team`, `updated`)",
        ],
        fields: [
          {
            name: "team",
            type: "relation",
            collectionId: "pbc_1568971955",
            maxSelect: 1,
            minSelect: 0,
            cascadeDelete: false,
            required: true,
            help: "Equipe destinataire de la demande de contact.",
          },
          {
            name: "senderName",
            type: "text",
            required: true,
            max: 100,
            help: "Nom du visiteur (nettoye et borne par la route publique).",
          },
          {
            name: "senderEmail",
            type: "email",
            required: true,
            exceptDomains: [],
            onlyDomains: [],
            help: "Adresse email du visiteur (reponse par email ; borne 254 en validation de route).",
          },
          {
            name: "message",
            type: "text",
            required: true,
            max: 4000,
            help: "Message du visiteur (texte simple).",
          },
          {
            name: "status",
            type: "select",
            values: ["new", "read", "answered", "archived"],
            maxSelect: 1,
            required: true,
            help: "Statut de la demande : new a la reception, answered par la route de reponse, archived par un membre.",
          },
          {
            name: "replies",
            type: "json",
            maxSize: 0,
            required: false,
            help: "Reponses append-only { at, byName, body, emailOk } ; pose a [] a la creation.",
          },
          {
            name: "created",
            type: "autodate",
            onCreate: true,
            onUpdate: false,
            hidden: false,
            presentable: false,
          },
          {
            name: "updated",
            type: "autodate",
            onCreate: true,
            onUpdate: true,
            hidden: false,
            presentable: false,
          },
        ],
      });
      app.save(requests);
    }
  },
  function (app) {
    var requests = findCollection(app, "team_contact_requests");
    if (requests) app.delete(requests);
  },
);
