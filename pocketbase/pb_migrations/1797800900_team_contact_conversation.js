/// <reference path="../pb_data/types.d.ts" />

/**
 * Conversation de contact par lien a jeton :
 *   - `team_contact_requests.messages` (json) remplace `replies` : copie
 *     explicite des valeurs existantes (pas de renommage de champ en place),
 *     puis retrait de `replies` et mise a jour de `updateRule`
 *     (`@request.body.messages:changed = false`) ;
 *   - `team_contact_requests.subject` (text max 150) : objet du message du
 *     visiteur (formulaire public) ;
 *   - `team_contact_requests.replyToken` (text cache, index unique) : jeton
 *     serveur du lien de conversation (`/cantines/{slug}/conversation/{token}`),
 *     backfille sur chaque demande existante avec `$security` ;
 *   - `team_pages.replyViaContactEmail` (bool, optionnel, defaut effectif
 *     faux) : opt-out du lien de conversation — les reponses de l'equipe
 *     partent avec `Reply-To = contactEmail` et sans bouton de lien.
 *
 * La down migration restaure `replies` (copie `messages` -> `replies`), retire
 * `messages`, `subject`, `replyToken`, l'index unique et le champ de la page,
 * et remet l'`updateRule` d'origine.
 */

var REPLY_TOKEN_LENGTH = 32;
var REPLY_TOKEN_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
var REPLY_TOKEN_INDEX =
  "CREATE UNIQUE INDEX `idx_team_contact_requests_reply_token` ON `team_contact_requests` (`replyToken`)";
var MESSAGES_HELP =
  "Messages du fil append-only { at, author, byName, body, emailOk } ; pose a [] a la creation.";
var REPLIES_HELP =
  "Reponses append-only { at, byName, body, emailOk } ; pose a [] a la creation.";
var SUBJECT_HELP =
  "Objet du message du visiteur (formulaire public, max 150).";
var REPLY_TOKEN_HELP =
  "Jeton du lien de conversation envoye au visiteur (aleatoire serveur, jamais expose par l API).";
var REPLY_VIA_EMAIL_HELP =
  "Recevoir les reponses des visiteurs par email a contactEmail (defaut faux : lien vers la page de conversation).";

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

function addFieldIfMissing(collection, def) {
  if (hasField(collection, def.name)) return false;
  collection.fields.add(new Field(def));
  return true;
}

function hasIndex(collection, index) {
  var indexes = collection.indexes || [];
  for (var i = 0; i < indexes.length; i++) {
    if (String(indexes[i]) === index) return true;
  }
  return false;
}

function removeIndex(collection, index) {
  var indexes = collection.indexes || [];
  var kept = [];
  var removed = false;
  for (var i = 0; i < indexes.length; i++) {
    if (String(indexes[i]) === index) {
      removed = true;
      continue;
    }
    kept.push(indexes[i]);
  }
  if (removed) collection.indexes = kept;
  return removed;
}

function generateReplyToken() {
  if (
    typeof $security === "undefined" ||
    !$security ||
    typeof $security.randomStringWithAlphabet !== "function"
  ) {
    throw new Error(
      "$security.randomStringWithAlphabet indisponible pour le jeton de conversation",
    );
  }
  return String(
    $security.randomStringWithAlphabet(
      REPLY_TOKEN_LENGTH,
      REPLY_TOKEN_ALPHABET,
    ),
  );
}

function readField(record, name) {
  var value = "";
  try {
    if (record && typeof record.getString === "function") {
      value = record.getString(name);
    } else if (record && typeof record.get === "function") {
      value = record.get(name);
    }
  } catch (err) {
    value = "";
  }
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : String(value);
}

migrate(
  function (app) {
    var requests = findCollection(app, "team_contact_requests");
    if (!requests) {
      throw new Error("Collection team_contact_requests introuvable");
    }

    // 1. Champs et regle, sans retirer `replies` avant la copie de donnees.
    var changed = false;
    if (
      addFieldIfMissing(requests, {
        name: "messages",
        type: "json",
        maxSize: 0,
        required: false,
        help: MESSAGES_HELP,
      })
    ) {
      changed = true;
    }
    if (
      addFieldIfMissing(requests, {
        name: "subject",
        type: "text",
        required: false,
        max: 150,
        help: SUBJECT_HELP,
      })
    ) {
      changed = true;
    }
    if (
      addFieldIfMissing(requests, {
        name: "replyToken",
        type: "text",
        required: false,
        hidden: true,
        help: REPLY_TOKEN_HELP,
      })
    ) {
      changed = true;
    }
    var previousRule = String(requests.updateRule || "");
    var nextRule = previousRule.replace(
      "@request.body.replies:changed = false",
      "@request.body.messages:changed = false",
    );
    if (nextRule !== previousRule) {
      requests.updateRule = nextRule;
      changed = true;
    }
    if (changed) app.save(requests);

    // 2. Copie `replies` -> `messages` et backfill des jetons sur l'existant.
    var hasReplies = hasField(requests, "replies");
    var records = app.findAllRecords("team_contact_requests");
    var usedTokens = {};
    if (records && records.length > 0) {
      for (var i = 0; i < records.length; i++) {
        var record = records[i];
        if (!record) continue;
        var existingToken = readField(record, "replyToken");
        if (!existingToken) {
          var token = "";
          for (var attempt = 0; attempt < 8; attempt++) {
            var candidate = generateReplyToken();
            if (!candidate || candidate.length !== REPLY_TOKEN_LENGTH) continue;
            if (usedTokens[candidate]) continue;
            token = candidate;
            break;
          }
          if (!token) {
            throw new Error(
              "Jeton de conversation introuvable pour la demande " +
                readField(record, "id"),
            );
          }
          usedTokens[token] = true;
          record.set("replyToken", token);
        } else {
          usedTokens[existingToken] = true;
        }

        if (hasReplies) {
          var repliesValue = readField(record, "replies");
          record.set(
            "messages",
            repliesValue && repliesValue !== "null" ? repliesValue : "[]",
          );
        }
        app.save(record);
      }
    }

    // 3. Retrait de `replies`, retrait du champ avant index unique.
    if (hasField(requests, "replies")) requests.fields.removeByName("replies");
    if (!hasIndex(requests, REPLY_TOKEN_INDEX)) {
      requests.indexes = (requests.indexes || []).concat([REPLY_TOKEN_INDEX]);
    }
    app.save(requests);

    // 4. Opt-out email par page (defaut effectif faux : aucun backfill).
    var pages = findCollection(app, "team_pages");
    if (pages) {
      if (
        addFieldIfMissing(pages, {
          name: "replyViaContactEmail",
          type: "bool",
          required: false,
          help: REPLY_VIA_EMAIL_HELP,
        })
      ) {
        app.save(pages);
      }
    }
  },
  function (app) {
    var pages = findCollection(app, "team_pages");
    if (pages && hasField(pages, "replyViaContactEmail")) {
      pages.fields.removeByName("replyViaContactEmail");
      app.save(pages);
    }

    var requests = findCollection(app, "team_contact_requests");
    if (!requests) return;

    // 1. Recreer `replies` avant de recopier les messages.
    var changed = false;
    if (
      addFieldIfMissing(requests, {
        name: "replies",
        type: "json",
        maxSize: 0,
        required: false,
        help: REPLIES_HELP,
      })
    ) {
      changed = true;
    }
    if (changed) app.save(requests);

    var hasMessages = hasField(requests, "messages");
    var records = app.findAllRecords("team_contact_requests");
    if (hasMessages && records && records.length > 0) {
      for (var i = 0; i < records.length; i++) {
        var record = records[i];
        if (!record) continue;
        var messagesValue = readField(record, "messages");
        record.set(
          "replies",
          messagesValue && messagesValue !== "null" ? messagesValue : "[]",
        );
        app.save(record);
      }
    }

    if (hasField(requests, "messages")) {
      requests.fields.removeByName("messages");
    }
    if (hasField(requests, "subject")) {
      requests.fields.removeByName("subject");
    }
    if (hasField(requests, "replyToken")) {
      requests.fields.removeByName("replyToken");
    }
    removeIndex(requests, REPLY_TOKEN_INDEX);
    var previousRule = String(requests.updateRule || "");
    var restoredRule = previousRule.replace(
      "@request.body.messages:changed = false",
      "@request.body.replies:changed = false",
    );
    if (restoredRule !== previousRule) requests.updateRule = restoredRule;
    app.save(requests);
  },
);
