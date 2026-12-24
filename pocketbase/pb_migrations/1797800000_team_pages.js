/// <reference path="../pb_data/types.d.ts" />

/**
 * Pages publiques d'equipes (`team_pages`, hors sync).
 *
 * Une equipe publiee dispose d'au plus un record `team_pages` (index unique
 * `team`) et d'un slug public unique et immuable (index unique `slug`,
 * genere cote serveur par le hook de creation). Le contenu public est
 * lisible et inscriptible par les owners de l'equipe uniquement : aucune
 * regle anonyme, la lecture publique passe par les routes HTML serveur.
 *
 * La collection est hors moteur de sync (aucune inscription au registre,
 * aucune tombstone) : services directs et cache memoire cote app. Les
 * contraintes conditionnelles de publication (region requise, contactEmail
 * valide quand le formulaire est active) sont portees par le hook
 * `onRecordValidate` de `team-pages.pb.js`.
 *
 * `contactFormEnabled` n'a pas de valeur par defaut exprimable en schema :
 * le hook de creation la pose a vrai sauf envoi explicite de faux.
 */

var TEAM_PAGES_REGIONS = [
  "auvergne-rhone-alpes",
  "bourgogne-franche-comte",
  "bretagne",
  "centre-val-de-loire",
  "corse",
  "grand-est",
  "hauts-de-france",
  "ile-de-france",
  "normandie",
  "nouvelle-aquitaine",
  "occitanie",
  "pays-de-la-loire",
  "provence-alpes-cote-d-azur",
  "guadeloupe",
  "guyane",
  "martinique",
  "mayotte",
  "la-reunion",
];

function findCollection(app, name) {
  try {
    return app.findCollectionByNameOrId(name);
  } catch (err) {
    return null;
  }
}

migrate(
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (!pages) {
      pages = new Collection({
        type: "base",
        name: "team_pages",
        listRule: '@request.auth.id != "" && team.owners ~ @request.auth.id',
        viewRule: '@request.auth.id != "" && team.owners ~ @request.auth.id',
        createRule:
          '@request.auth.id != "" && @request.body.team.owners ~ @request.auth.id',
        updateRule:
          '@request.auth.id != "" && team.owners ~ @request.auth.id && @request.body.slug:changed = false && @request.body.team:changed = false',
        deleteRule: null,
        indexes: [
          "CREATE UNIQUE INDEX `idx_team_pages_team` ON `team_pages` (`team`)",
          "CREATE UNIQUE INDEX `idx_team_pages_slug` ON `team_pages` (`slug`)",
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
            help: "Equipe proprietaire de la page (une page au plus par equipe).",
          },
          {
            name: "slug",
            type: "text",
            required: true,
            max: 60,
            pattern: "^[a-z0-9]+(-[a-z0-9]+)*$",
            help: "Slug public de la page, genere cote serveur a la creation et immuable ensuite.",
          },
          {
            name: "published",
            type: "bool",
            required: false,
            help: "Bascule de publication : seul un record publie est servi au public.",
          },
          {
            name: "summary",
            type: "text",
            required: false,
            max: 350,
            help: "Resume public (meta description et carte d'annuaire).",
          },
          {
            name: "body",
            type: "text",
            required: false,
            max: 2000,
            help: "Presentation publique en texte simple (paragraphes sur lignes vides).",
          },
          {
            name: "contactEmail",
            type: "email",
            required: false,
            exceptDomains: [],
            onlyDomains: [],
            help: "Adresse de reponse de l'equipe : jamais affichee sur la page publique.",
          },
          {
            name: "contactFormEnabled",
            type: "bool",
            required: false,
            help: "Formulaire de contact actif sur la page publiee (defaut vrai a la creation).",
          },
          {
            name: "region",
            type: "select",
            values: TEAM_PAGES_REGIONS,
            maxSelect: 1,
            required: false,
            help: "Region francaise (slug), requise pour publier la page.",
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
      app.save(pages);
    }
  },
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (pages) app.delete(pages);
  },
);
