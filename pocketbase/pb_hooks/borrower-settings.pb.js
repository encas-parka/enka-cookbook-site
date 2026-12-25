/// <reference path="../pb_data/types.d.ts" />

/**
 * Route custom : POST /api/enka/borrower-settings
 *
 * Réglages du Lien emprunteur d'une équipe (responsable seulement). Le
 * jeton est secret : la route est la seule écriture de `team_borrower_settings`
 * (`createRule`/`updateRule`/`deleteRule` = null), et la lecture reste bornée
 * aux owners par les règles API.
 *
 * Body : { teamId, action: "ensure" | "update" | "rotate",
 *          linkEnabled?, allowBorrowerReturn? }
 * Réponse 200 : { teamId, token, linkEnabled, allowBorrowerReturn, rotatedAt }
 * Erreurs : 401 sans session ; 404 équipe inconnue ; 403 non-owner
 * (« Réservé aux responsables de l'équipe. ») ; 400 payload invalide.
 *
 * Toute action assure d'abord la ligne : absente → création avec jeton frais
 * de 48 caractères alphanumériques, `linkEnabled: true`,
 * `allowBorrowerReturn: false` (défauts du contrat, voir
 * docs/pocketbase_collections.md). Ensuite :
 *   - `ensure` s'arrête là (idempotent, aucune écriture si la ligne existe) ;
 *   - `update` bascule les booléens fournis, jeton et `rotatedAt` intacts ;
 *   - `rotate` remplace le jeton et pose `rotatedAt` (l'ancien jeton cesse de
 *     résoudre côté adhésion ; les lignes et prêts existants ne sont pas
 *     touchés) ; sur ligne absente, crée avec un jeton frais et `rotatedAt`.
 *
 * Collision d'unicité (index unique `team` ou `token`) : jamais exposée en
 * 400 — la sauvegarde est rejouée dans la transaction, relisant la ligne
 * existante (`team`) ou régénérant le jeton (`token`). Les écritures passent
 * par `$app.save` (bump `updated` + SSE, pas de SQL brut). Tout se déroule
 * dans `e.app.runInTransaction` (sérialisé par la base).
 *
 * Décision pure : `lib/borrower-settings.js` (validation du payload, rôle
 * owner, état résultant par action, réponse normalisée, jeton aléatoire avec
 * hasard natif injecté `$security.pseudorandomStringWithAlphabet`).
 * Contraintes JSVM réelles : CommonJS, `require` dans le handler, pas
 * d'async, pas d'état mutable partagé, `console.log` pour les refus.
 */

routerAdd(
  "POST",
  "/api/enka/borrower-settings",
  function (e) {
    var settings = require(__hooks + "/lib/borrower-settings.js");

    if (!e.auth || !e.auth.id) {
      throw new UnauthorizedError("Authentification requise");
    }
    var userId = e.auth.id;

    var body = e.requestInfo().body || {};
    var validation = settings.validatePayload(body);
    if (!validation.ok) {
      console.log(
        "Borrower settings refused",
        "reason=invalid-payload",
        "userId=" + userId,
      );
      throw new BadRequestError(validation.message);
    }
    var teamId = validation.teamId;
    var action = validation.action;
    var nowIso = new Date().toISOString();
    var response = null;

    var snapshotOf = function (record) {
      return {
        token: record.getString("token") || "",
        linkEnabled: record.getBool("linkEnabled") === true,
        allowBorrowerReturn: record.getBool("allowBorrowerReturn") === true,
        rotatedAt: record.getString("rotatedAt") || "",
      };
    };

    $app.runInTransaction(function (txApp) {
      // --- Équipe relue fraîche et rôle owner ---
      var team;
      try {
        team = txApp.findRecordById("teams", teamId);
      } catch (err) {
        throw new NotFoundError(settings.MESSAGES.teamNotFound);
      }
      if (
        !settings.isOwner(
          { owners: team.getStringSlice("owners") || [] },
          userId,
        )
      ) {
        console.log(
          "Borrower settings refused",
          "reason=not-owner",
          "userId=" + userId,
          "teamId=" + teamId,
        );
        throw new ForbiddenError(settings.FORBIDDEN_MESSAGE);
      }

      var findRow = function () {
        var rows = txApp.findRecordsByFilter(
          "team_borrower_settings",
          "team = {:teamId}",
          "",
          1,
          0,
          { teamId: teamId },
        );
        return rows.length > 0 ? rows[0] : null;
      };
      var isTokenTaken = function (token) {
        try {
          var hit = txApp.findFirstRecordByFilter(
            "team_borrower_settings",
            "token = {:token}",
            { token: token },
          );
          return !!hit;
        } catch (err) {
          return false;
        }
      };
      var randomToken = function () {
        return settings.generateToken(function (length, alphabet) {
          return $security.pseudorandomStringWithAlphabet(length, alphabet);
        }, isTokenTaken);
      };

      var row = findRow();
      var current = row ? snapshotOf(row) : null;
      var needToken = row === null || action === "rotate";
      var newToken = needToken ? randomToken() : "";
      if (needToken && !newToken) {
        console.log(
          "Borrower settings failed",
          "reason=token-generation",
          "teamId=" + teamId,
        );
        throw new Error(settings.MESSAGES.saveFailed);
      }

      var attempts = 0;
      while (attempts < settings.TOKEN_MAX_ATTEMPTS && !response) {
        attempts++;
        var result = settings.applyAction(
          current,
          validation,
          nowIso,
          newToken,
        );

        // --- Création (ligne absente) : collision team ou token rattrapée ---
        if (row === null) {
          var record = new Record(
            txApp.findCollectionByNameOrId("team_borrower_settings"),
          );
          record.set("team", teamId);
          record.set("token", result.token);
          record.set("linkEnabled", result.linkEnabled);
          record.set("allowBorrowerReturn", result.allowBorrowerReturn);
          if (result.rotatedAt) record.set("rotatedAt", result.rotatedAt);
          try {
            txApp.save(record);
            response = settings.buildResponse(teamId, snapshotOf(record));
          } catch (err) {
            if (!settings.isUniqueViolation(err)) throw err;
            // Une autre requête a créé la ligne (team) ou le jeton est pris.
            var existing = findRow();
            if (existing) {
              row = existing;
              current = snapshotOf(row);
              if (action === "ensure") {
                response = settings.buildResponse(teamId, current);
              }
            } else {
              newToken = randomToken();
              if (!newToken) throw new Error(settings.MESSAGES.saveFailed);
            }
          }
          continue;
        }

        // --- ensure sur ligne existante : lecture seule ---
        if (action === "ensure") {
          response = settings.buildResponse(teamId, current);
          continue;
        }

        // --- update / rotate sur ligne existante ---
        row.set("token", result.token);
        row.set("linkEnabled", result.linkEnabled);
        row.set("allowBorrowerReturn", result.allowBorrowerReturn);
        if (result.rotatedAt) row.set("rotatedAt", result.rotatedAt);
        try {
          txApp.save(row);
          response = settings.buildResponse(teamId, snapshotOf(row));
        } catch (err2) {
          if (!settings.isUniqueViolation(err2)) throw err2;
          if (action === "rotate") {
            newToken = randomToken();
            if (!newToken) throw new Error(settings.MESSAGES.saveFailed);
            continue;
          }
          throw err2;
        }
      }

      if (!response) {
        console.log(
          "Borrower settings failed",
          "reason=attempts-exhausted",
          "teamId=" + teamId,
        );
        throw new Error(settings.MESSAGES.saveFailed);
      }
    });

    return e.json(200, response);
  },
  $apis.requireAuth(),
  $apis.bodyLimit(32 * 1024),
);
