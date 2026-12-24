/// <reference path="../pb_data/types.d.ts" />

/**
 * Collections hors sync de l'Espace emprunteur d'equipe :
 *   - `team_borrowers` : une ligne par couple (equipe, compte) accordant le
 *     role Emprunteur d'equipe (statut actif ou revoque, source lien ou
 *     invitation, trace d'invitation/revocation). Index unique composite
 *     `(team, user)` — une seule ligne par couple pour toujours (la
 *     reactivation met a jour la ligne). Les relations `user`, `invitedBy`,
 *     `revokedBy` vers `users` sont sans cascade (ADR 0014) : la suppression
 *     du compte supprime ses lignes emprunteur (hook `account-deletion`) et
 *     PocketBase nullifie les references des autres lignes.
 *   - `team_borrower_settings` : reglages par equipe (au plus une ligne,
 *     index unique `team`) — jeton du lien emprunteur (unique, >= 32
 *     caracteres, genere cote serveur par la route `borrower-settings`),
 *     activation du lien (`linkEnabled`), autorisation de declaration de
 *     retour par l'emprunteur (`allowBorrowerReturn`, defaut faux) et date
 *     de derniere rotation.
 *
 * Les deux collections restent hors du moteur de sync (aucune inscription au
 * registre, aucune tombstone, aucune table Dexie — ADR 0027) : lecture
 * reservee aux owners de l'equipe (`team.owners ~ auth`), ecritures par
 * routes serveur uniquement (`createRule`/`updateRule`/`deleteRule: null`).
 * L'invariant membre != emprunteur et les cascades sont portes par les hooks
 * (`team-borrowers-invariant.pb.js`, `cascade-delete-teams.pb.js`,
 * `account-deletion.pb.js`).
 */

function findCollection(app, name) {
  try {
    return app.findCollectionByNameOrId(name);
  } catch (err) {
    return null;
  }
}

var OWNER_READ_RULE = '@request.auth.id != "" && team.owners ~ @request.auth.id';

migrate(
  function (app) {
    var borrowers = findCollection(app, "team_borrowers");
    if (!borrowers) {
      borrowers = new Collection({
        type: "base",
        name: "team_borrowers",
        listRule: OWNER_READ_RULE,
        viewRule: OWNER_READ_RULE,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        indexes: [
          "CREATE UNIQUE INDEX `idx_team_borrowers_team_user` ON `team_borrowers` (`team`, `user`)",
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
            help: "Equipe qui accorde le droit d'emprunt.",
          },
          {
            name: "user",
            type: "relation",
            collectionId: "_pb_users_auth_",
            maxSelect: 1,
            minSelect: 0,
            cascadeDelete: false,
            required: true,
            help: "Compte emprunteur (jamais membre actuel de l'equipe).",
          },
          {
            name: "status",
            type: "select",
            values: ["active", "revoked"],
            maxSelect: 1,
            required: true,
            help: "Statut de la ligne : active ou revoked (historique conserve).",
          },
          {
            name: "source",
            type: "select",
            values: ["link", "invitation"],
            maxSelect: 1,
            required: true,
            help: "Origine de l'acces : lien emprunteur ou invitation d'un responsable.",
          },
          {
            name: "invitedBy",
            type: "relation",
            collectionId: "_pb_users_auth_",
            maxSelect: 1,
            minSelect: 0,
            cascadeDelete: false,
            required: false,
            help: "Responsable auteur de l'invitation (nullifie a la suppression du compte).",
          },
          {
            name: "revokedAt",
            type: "date",
            required: false,
            help: "Date de la revocation (absente tant que la ligne est active).",
          },
          {
            name: "revokedBy",
            type: "relation",
            collectionId: "_pb_users_auth_",
            maxSelect: 1,
            minSelect: 0,
            cascadeDelete: false,
            required: false,
            help: "Responsable auteur de la revocation (nullifie a la suppression du compte).",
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
      app.save(borrowers);
    }

    var settings = findCollection(app, "team_borrower_settings");
    if (!settings) {
      settings = new Collection({
        type: "base",
        name: "team_borrower_settings",
        listRule: OWNER_READ_RULE,
        viewRule: OWNER_READ_RULE,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        indexes: [
          "CREATE UNIQUE INDEX `idx_team_borrower_settings_team` ON `team_borrower_settings` (`team`)",
          "CREATE UNIQUE INDEX `idx_team_borrower_settings_token` ON `team_borrower_settings` (`token`)",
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
            help: "Equipe proprietaire des reglages (une ligne au plus par equipe).",
          },
          {
            name: "token",
            type: "text",
            required: true,
            min: 32,
            max: 0,
            help: "Jeton URL-safe du lien emprunteur (genere cote serveur, unique).",
          },
          {
            name: "linkEnabled",
            type: "bool",
            required: false,
            help: "Lien emprunteur actif (absent de la ligne = defaut effectif faux).",
          },
          {
            name: "allowBorrowerReturn",
            type: "bool",
            required: false,
            help: "Autorise l'emprunteur a declarer un retour (defaut faux).",
          },
          {
            name: "rotatedAt",
            type: "date",
            required: false,
            help: "Date de la derniere rotation du jeton.",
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
      app.save(settings);
    }
  },
  function (app) {
    var borrowers = findCollection(app, "team_borrowers");
    if (borrowers) app.delete(borrowers);
    var settings = findCollection(app, "team_borrower_settings");
    if (settings) app.delete(settings);
  },
);
