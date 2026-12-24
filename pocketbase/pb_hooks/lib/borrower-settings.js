/**
 * Route `POST /api/enka/borrower-settings` — logique pure, sans accès à `$app`.
 *
 * Réglages du Lien emprunteur d'une équipe (owner seulement ; le handler
 * vérifie l'équipe et le rôle, la lib décide du reste) :
 *   - `validatePayload` : payload borné — `teamId` requis, `action` dans
 *     `ensure` / `update` / `rotate` ; `update` n'accepte que des booléens
 *     `linkEnabled` / `allowBorrowerReturn` et exige au moins un champ (un
 *     update sans champ n'a rien à écrire) ;
 *   - `isOwner` : appartenance à `teams.owners` (jamais `members`) ;
 *   - `applyAction` : état résultant d'une action — ligne absente = création
 *     avec `linkEnabled: true`, `allowBorrowerReturn: false` et le jeton frais
 *     fourni ; `ensure` s'arrête là ; `update` bascule les booléens fournis
 *     sans toucher au jeton ni à `rotatedAt` ; `rotate` remplace le jeton et
 *     pose `rotatedAt` (sur ligne absente, crée avec ces valeurs) ;
 *   - `buildResponse` : forme exacte de la réponse 200
 *     `{teamId, token, linkEnabled, allowBorrowerReturn, rotatedAt}` ;
 *   - `generateToken` : jeton de l'alphabet alphanumérique (48 caractères),
 *     hasard injecté par le handler (`$security.pseudorandomStringWithAlphabet`),
 *     régénéré si la place est prise (collision unique sur `token`) ;
 *   - `isUniqueViolation` : reconnaissance de l'erreur d'index unique pour ne
 *     rattraper que la collision (relecture de la ligne existante), jamais une
 *     autre erreur de sauvegarde.
 *
 * Chargé par `require(__hooks + "/lib/borrower-settings.js")` DANS le handler :
 * les handlers JSVM sont sérialisés puis rejoués isolément. Sans état mutable.
 * Style local `var`/function conservé par cohérence (goja accepte l'ES2020).
 */

var TOKEN_LENGTH = 48;
var TOKEN_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
var TOKEN_MAX_ATTEMPTS = 8;

var FORBIDDEN_MESSAGE = "Réservé aux responsables de l'équipe.";

var MESSAGES = {
  forbidden: FORBIDDEN_MESSAGE,
  teamIdRequired: "Équipe requise.",
  teamNotFound: "Équipe introuvable.",
  invalidAction: "Action invalide.",
  invalidBoolean: "Valeur booléenne attendue pour ce réglage.",
  updateEmpty: "Aucun réglage à modifier.",
  saveFailed: "Impossible d'enregistrer les réglages du lien emprunteur.",
};

var ACTIONS = {
  ensure: true,
  update: true,
  rotate: true,
};

/**
 * L'appelant est-il owner de l'équipe (`teams.owners`) ?
 *
 * @param {{owners?: string[]}} team
 * @param {string} userId
 * @returns {boolean}
 */
function isOwner(team, userId) {
  if (!team || !userId) return false;
  var owners = Array.isArray(team.owners) ? team.owners : [];
  for (var i = 0; i < owners.length; i++) {
    if (owners[i] === userId) return true;
  }
  return false;
}

/**
 * Valide le corps de la requête.
 *
 * @param {*} body
 * @returns {{ok: true, teamId: string, action: string,
 *   fields: {linkEnabled?: boolean, allowBorrowerReturn?: boolean}}
 *   | {ok: false, message: string}}
 */
function validatePayload(body) {
  var input = body && typeof body === "object" ? body : {};
  var teamId = typeof input.teamId === "string" ? input.teamId.trim() : "";
  if (!teamId) {
    return { ok: false, message: MESSAGES.teamIdRequired };
  }
  var action = typeof input.action === "string" ? input.action : "";
  if (!ACTIONS[action]) {
    return { ok: false, message: MESSAGES.invalidAction };
  }

  var fields = {};
  if (action === "update") {
    var hasAny = false;
    if (input.linkEnabled !== undefined) {
      if (typeof input.linkEnabled !== "boolean") {
        return { ok: false, message: MESSAGES.invalidBoolean };
      }
      fields.linkEnabled = input.linkEnabled;
      hasAny = true;
    }
    if (input.allowBorrowerReturn !== undefined) {
      if (typeof input.allowBorrowerReturn !== "boolean") {
        return { ok: false, message: MESSAGES.invalidBoolean };
      }
      fields.allowBorrowerReturn = input.allowBorrowerReturn;
      hasAny = true;
    }
    if (!hasAny) {
      return { ok: false, message: MESSAGES.updateEmpty };
    }
  }

  return { ok: true, teamId: teamId, action: action, fields: fields };
}

/**
 * État résultant d'une action. `current` est l'instantané de la ligne
 * existante (`null` si absente) ; `newToken` est le jeton frais généré par le
 * handler (obligatoire pour toute création et pour `rotate`).
 *
 * @param {{token: string, linkEnabled: boolean, allowBorrowerReturn: boolean,
 *   rotatedAt: string}|null} current
 * @param {{teamId: string, action: string, fields: Object}} input
 * @param {string} nowIso
 * @param {string} newToken
 * @returns {{teamId: string, token: string, linkEnabled: boolean,
 *   allowBorrowerReturn: boolean, rotatedAt: string}}
 */
function applyAction(current, input, nowIso, newToken) {
  var action = input.action;
  var fields = input.fields || {};
  var state = current
    ? {
        token: current.token || "",
        linkEnabled: current.linkEnabled === true,
        allowBorrowerReturn: current.allowBorrowerReturn === true,
        rotatedAt: current.rotatedAt || "",
      }
    : {
        token: newToken || "",
        linkEnabled: true,
        allowBorrowerReturn: false,
        rotatedAt: "",
      };

  if (action === "update") {
    if (typeof fields.linkEnabled === "boolean") {
      state.linkEnabled = fields.linkEnabled;
    }
    if (typeof fields.allowBorrowerReturn === "boolean") {
      state.allowBorrowerReturn = fields.allowBorrowerReturn;
    }
  } else if (action === "rotate") {
    if (newToken) state.token = newToken;
    if (nowIso) state.rotatedAt = nowIso;
  }

  return {
    teamId: input.teamId,
    token: state.token,
    linkEnabled: state.linkEnabled,
    allowBorrowerReturn: state.allowBorrowerReturn,
    rotatedAt: state.rotatedAt,
  };
}

/**
 * Forme exacte de la réponse 200 de la route.
 *
 * @param {string} teamId
 * @param {*} snapshot `{token, linkEnabled, allowBorrowerReturn, rotatedAt}`
 * @returns {{teamId: string, token: string, linkEnabled: boolean,
 *   allowBorrowerReturn: boolean, rotatedAt: string}}
 */
function buildResponse(teamId, snapshot) {
  var source = snapshot && typeof snapshot === "object" ? snapshot : {};
  return {
    teamId: String(teamId || ""),
    token: typeof source.token === "string" ? source.token : "",
    linkEnabled: source.linkEnabled === true,
    allowBorrowerReturn: source.allowBorrowerReturn === true,
    rotatedAt: typeof source.rotatedAt === "string" ? source.rotatedAt : "",
  };
}

/**
 * Jeton frais : `randomFn(TOKEN_LENGTH, TOKEN_ALPHABET)` répété tant que
 * `isTaken(token)` accepte la valeur (collision avec un jeton existant).
 * Chaîne vide si les tentatives sont épuisées (le handler échoue sans exposer
 * de 400 d'unicité).
 *
 * @param {function(number, string): string} randomFn
 * @param {function(string): boolean} isTaken
 * @returns {string}
 */
function generateToken(randomFn, isTaken) {
  for (var i = 0; i < TOKEN_MAX_ATTEMPTS; i++) {
    var token = randomFn(TOKEN_LENGTH, TOKEN_ALPHABET);
    if (typeof token !== "string" || token.length !== TOKEN_LENGTH) continue;
    if (typeof isTaken === "function" && isTaken(token)) continue;
    return token;
  }
  return "";
}

/**
 * Reconnaît une violation d'index unique (format PocketBase
 * `validation_not_unique` / « Value must be unique »). Le handler rattrape
 * cette collision par relecture de la ligne existante ; toute autre erreur de
 * sauvegarde est propagée telle quelle.
 *
 * @param {*} err
 * @returns {boolean}
 */
function isUniqueViolation(err) {
  var text = "";
  try {
    text = String(err || "");
    if (err && err.message) text += " " + String(err.message);
    if (err && err.value && err.value.message) {
      text += " " + String(err.value.message);
    }
  } catch (ignored) {
    return false;
  }
  return (
    text.indexOf("validation_not_unique") !== -1 ||
    text.indexOf("must be unique") !== -1 ||
    text.indexOf("UNIQUE constraint failed") !== -1
  );
}

// CommonJS export
module.exports = {
  TOKEN_LENGTH: TOKEN_LENGTH,
  TOKEN_ALPHABET: TOKEN_ALPHABET,
  TOKEN_MAX_ATTEMPTS: TOKEN_MAX_ATTEMPTS,
  FORBIDDEN_MESSAGE: FORBIDDEN_MESSAGE,
  MESSAGES: MESSAGES,
  isOwner: isOwner,
  validatePayload: validatePayload,
  applyAction: applyAction,
  buildResponse: buildResponse,
  generateToken: generateToken,
  isUniqueViolation: isUniqueViolation,
};
