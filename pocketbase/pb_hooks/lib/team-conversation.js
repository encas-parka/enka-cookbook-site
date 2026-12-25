/**
 * Conversation de contact par lien a jeton — logique pure, sans `$app` ni
 * `$os`, partagee entre les routes `GET`/`POST
 * `/cantines/{slug}/conversation/{token}` et les tests Vitest.
 *
 * Contrats :
 *   - `parseMessages(raw)` : lecture defensive du champ `messages` (tableau
 *     deja parse ou chaine JSON, sinon `[]`) — `{ at, author, byName, body,
 *     emailOk }`, `author` absent ou inconnu vaut `team`, `emailOk` ne vaut
 *     que pour un message d'equipe (toujours faux pour un visiteur) ;
 *   - `buildTimeline(record)` : chronologie minimale
 *     `[{ date, author: "visitor"|"team" }]` — premiere entree = `created`
 *     (visiteur), puis chaque `messages[].at` avec son auteur ; aucun corps
 *     de message ni nom dans la sortie (la page du lien ne les affiche
 *     jamais) ;
 *   - `validateVisitorReply(raw)` : corps de 1 a 2000 caracteres
 *     (`VISITOR_REPLY_MAX`), fins de ligne LF et `trim` comme la reponse
 *     d'equipe.
 *
 * Module CommonJS autonome (aucun `require` inter-lib) : appele dans un
 * handler JSVM via `require(__hooks + "/lib/team-conversation.js")` et
 * importe directement par les tests Vitest.
 */

var VISITOR_REPLY_MAX = 2000;

function text(value) {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : String(value);
}

/**
 * Lit `messages` de facon defensive.
 *
 * @param {*} raw tableau deja parse, chaine JSON ou absence
 * @returns {Array<{at: string, author: "team"|"visitor", byName: string, body: string, emailOk: boolean}>}
 */
function parseMessages(raw) {
  var value = raw;
  if (typeof value === "string") {
    if (!value) return [];
    try {
      value = JSON.parse(value);
    } catch (err) {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];

  var messages = [];
  for (var i = 0; i < value.length; i++) {
    var entry = value[i];
    if (!entry || typeof entry !== "object") continue;
    var author = entry.author === "visitor" ? "visitor" : "team";
    messages.push({
      at: text(entry.at),
      author: author,
      byName: text(entry.byName),
      body: text(entry.body),
      emailOk: author === "team" && entry.emailOk === true,
    });
  }
  return messages;
}

function readField(record, name) {
  if (!record) return "";
  var value;
  if (typeof record.getString === "function") {
    try {
      value = record.getString(name);
    } catch (err) {
      value = "";
    }
  } else if (typeof record.get === "function") {
    try {
      value = record.get(name);
    } catch (err) {
      value = "";
    }
  } else {
    value = record[name];
  }
  return text(value);
}

function readMessagesRaw(record) {
  if (!record) return "";
  if (typeof record.getString === "function") {
    try {
      return record.getString("messages");
    } catch (err) {
      return "";
    }
  }
  return record.messages;
}

/**
 * Chronologie minimale d'une demande : date + canal seulement.
 *
 * @param {Object} record record `team_contact_requests` (ou double/getString)
 * @returns {Array<{date: string, author: "team"|"visitor"}>}
 */
function buildTimeline(record) {
  var source = record || {};
  var timeline = [{ date: readField(source, "created"), author: "visitor" }];
  var messages = parseMessages(readMessagesRaw(source));
  for (var i = 0; i < messages.length; i++) {
    timeline.push({
      date: messages[i].at,
      author: messages[i].author === "visitor" ? "visitor" : "team",
    });
  }
  return timeline;
}

/**
 * Valide le corps d'une reponse visiteur (1..2000 caracteres, LF + trim).
 *
 * @param {*} raw
 * @returns {{valid: boolean, value: string, error: string}}
 */
function validateVisitorReply(raw) {
  var value = text(raw).replace(/\r\n?/g, "\n").trim();
  if (!value) {
    return {
      valid: false,
      value: value,
      error: "Écrivez votre réponse.",
    };
  }
  if (value.length > VISITOR_REPLY_MAX) {
    return {
      valid: false,
      value: value,
      error:
        "La réponse ne doit pas dépasser " + VISITOR_REPLY_MAX + " caractères.",
    };
  }
  return { valid: true, value: value, error: "" };
}

// CommonJS export
module.exports = {
  VISITOR_REPLY_MAX: VISITOR_REPLY_MAX,
  parseMessages: parseMessages,
  buildTimeline: buildTimeline,
  validateVisitorReply: validateVisitorReply,
};
