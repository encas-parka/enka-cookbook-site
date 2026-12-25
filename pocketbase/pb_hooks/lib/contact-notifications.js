/**
 * Notifications de contact aux destinataires de l'equipe — logique
 * injectable, testable sous Vitest par import direct :
 *   - `notifyNewContactRequest` : nouvelle demande de contact (objet et champs
 *     visiteur) ;
 *   - `notifyContactVisitorReply` : reponse du visiteur depuis la page du lien
 *     a jeton (`options.body`), lien vers la demande dans le tableau de bord.
 *
 * Aucun `require` inter-libs ni acces `$app`/`$os` : l'appelant fournit
 * `app`, `mailer`, `templates`, `baseUrl`, `dryRun` et un `log`. Toutes les
 * erreurs sont absorbees (best-effort : jamais bloquant pour le visiteur).
 *
 * Destinataires : les owners de l'equipe (toujours, sans preference) union
 * les membres de l'equipe ayant active `users.notifyContactRequests`. Une
 * personne est dedoublonnee (owner ET opt-in -> un seul email). La resolution
 * des identifiants vit dans `collectRecipientUserIds` ; les emails sont
 * resolus cote serveur (`users.emailVisibility = false`) et dedoublonnes par
 * personne (id puis email, insensible a la casse).
 *
 * Contenu identique pour tous -> `mailer.sendBatch` (BCC, une expedition).
 *
 * `ENKA_CONTACT_MAIL_DRY_RUN=1` (`dryRun: true`) : aucun SMTP, succes simule
 * loge avec un prefixe stable `[contact][dry-run]`. Base URL absente :
 * notification sautee avec log (la demande reste enregistree par la route).
 *
 * Style local conserve par coherence (goja accepte l'ES2020 courant).
 */

var DRY_RUN_PREFIX = "[contact][dry-run]";
var LOG_PREFIX = "[contact-notifications]";

function readField(record, name) {
  if (!record) return "";
  if (name === "id" && typeof record.id === "string" && record.id) {
    return record.id;
  }
  var value;
  if (typeof record.getString === "function") {
    value = record.getString(name);
  } else if (typeof record.get === "function") {
    value = record.get(name);
  } else {
    value = record[name];
  }
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  return String(value);
}

function readNumber(record, name) {
  if (!record) return 0;
  if (typeof record.getInt === "function") {
    try {
      var intValue = record.getInt(name);
      return typeof intValue === "number" && isFinite(intValue) ? intValue : 0;
    } catch (err) {
      return 0;
    }
  }
  var raw = readField(record, name).trim();
  if (!raw) return 0;
  var parsed = Number(raw);
  return isFinite(parsed) ? parsed : 0;
}

function readStringSlice(record, name) {
  if (!record) return [];
  var value;
  if (typeof record.getStringSlice === "function") {
    try {
      value = record.getStringSlice(name);
    } catch (err) {
      value = [];
    }
  } else if (typeof record.get === "function") {
    try {
      value = record.get(name);
    } catch (err) {
      value = [];
    }
  } else {
    value = record[name];
  }
  if (value === undefined || value === null || value === "") return [];
  if (Array.isArray(value)) {
    var out = [];
    for (var i = 0; i < value.length; i++) {
      var item = value[i];
      if (item === undefined || item === null) continue;
      var text = String(item);
      if (text) out.push(text);
    }
    return out;
  }
  return [String(value)];
}

function readBool(record, name) {
  if (!record) return false;
  var value;
  if (typeof record.getBool === "function") {
    try {
      return record.getBool(name) === true;
    } catch (err) {
      return false;
    }
  }
  if (typeof record.get === "function") {
    try {
      value = record.get(name);
    } catch (err) {
      value = undefined;
    }
  } else {
    value = record[name];
  }
  return value === true || value === "true" || value === 1 || value === "1";
}

/**
 * Identifiants utilisateurs cibles de la notification, ordre conserve.
 *
 * Owners de l'equipe (toujours, sans preference) puis membres de l'equipe
 * dont `users.notifyContactRequests === true` ; une personne dedoublonnee.
 * `app` est requis pour lire la preference des membres (absent : owners seuls).
 *
 * @param {Object} team record PocketBase `teams` (ou objet simple `owners`, `members`)
 * @param {Object} [app] app PocketBase pour resoudre les utilisateurs
 * @returns {Array<string>}
 */
function collectRecipientUserIds(team, app) {
  var ids = [];
  var seen = {};
  var owners = readStringSlice(team, "owners");
  for (var i = 0; i < owners.length; i++) {
    var ownerId = String(owners[i] || "");
    if (!ownerId || seen[ownerId]) continue;
    seen[ownerId] = true;
    ids.push(ownerId);
  }

  if (!app) return ids;
  var members = readStringSlice(team, "members");
  for (var m = 0; m < members.length; m++) {
    var memberId = String(members[m] || "");
    if (!memberId || seen[memberId]) continue;
    var user = null;
    try {
      user = app.findRecordById("users", memberId);
    } catch (err) {
      user = null;
    }
    if (!user) continue;
    if (!readBool(user, "notifyContactRequests")) continue;
    seen[memberId] = true;
    ids.push(memberId);
  }
  return ids;
}

/**
 * Resout les destinataires en emails, dedoublonnes par personne.
 *
 * @param {{ app: Object, team: Object }} options
 * @returns {Array<{ userId: string, email: string }>}
 */
function collectRecipientEmails(options) {
  var opts = options || {};
  var app = opts.app;
  var recipientIds = collectRecipientUserIds(opts.team, app);
  var seenIds = {};
  var seenEmails = {};
  var recipients = [];

  for (var i = 0; i < recipientIds.length; i++) {
    var userId = String(recipientIds[i] || "");
    if (!userId || seenIds[userId]) continue;
    seenIds[userId] = true;

    var user = null;
    try {
      user = app.findRecordById("users", userId);
    } catch (err) {
      user = null;
    }
    if (!user) continue;

    var email = readField(user, "email").trim();
    if (!email) continue;

    var key = email.toLowerCase();
    if (seenEmails[key]) continue;
    seenEmails[key] = true;
    recipients.push({ userId: userId, email: email });
  }

  return recipients;
}

/**
 * Notifie les destinataires d'une nouvelle demande de contact. Ne leve
 * jamais : retourne un resultat structure et logge par le canal injecte.
 *
 * @param {Object} options
 * @param {Object} options.app
 * @param {Object} options.team record `teams` (owners, name)
 * @param {Object} options.request record `team_contact_requests` (id, team, senderName, senderEmail, message, requestType, eventDate, eventCovers, eventLocation)
 * @param {Object} options.mailer module `lib/mailer.js` (sendBatch)
 * @param {Object} options.templates module `lib/email-templates.js` (buildContactRequestEmail)
 * @param {string} [options.baseUrl] base publique sans slash final ; vide/absente = saut
 * @param {boolean} [options.dryRun]
 * @param {function(string): void} [options.log]
 * @returns {{ ok: boolean, skipped: string, dryRun: boolean, recipients: Array<{ userId: string, email: string }>, sent: number, failed: number, error: string }}
 */
function notifyNewContactRequest(options) {
  var opts = options || {};
  var log = typeof opts.log === "function" ? opts.log : function () {};
  var request = opts.request || {};
  var team = opts.team || {};
  var requestId = readField(request, "id");
  var result = {
    ok: false,
    skipped: "",
    dryRun: opts.dryRun === true,
    recipients: [],
    sent: 0,
    failed: 0,
    error: "",
  };

  var baseUrl = String(opts.baseUrl || "").replace(/\/+$/, "");
  if (!baseUrl) {
    log(
      LOG_PREFIX +
        " notification sautée: ENKA_BASE_URL manquante (demande " +
        requestId +
        ")",
    );
    result.skipped = "base-url";
    return result;
  }

  var recipients = collectRecipientEmails({ app: opts.app, team: team });
  result.recipients = recipients;
  if (!recipients.length) {
    log(
      LOG_PREFIX +
        " notification sautée: aucun destinataire (demande " +
        requestId +
        ")",
    );
    result.skipped = "no-recipients";
    return result;
  }

  var built;
  try {
    built = opts.templates.buildContactRequestEmail({
      teamName: readField(team, "name").trim(),
      senderName: readField(request, "senderName").trim(),
      senderEmail: readField(request, "senderEmail").trim(),
      subject: readField(request, "subject"),
      message: readField(request, "message"),
      requestType: readField(request, "requestType"),
      eventDate: readField(request, "eventDate"),
      eventCovers: readNumber(request, "eventCovers"),
      eventLocation: readField(request, "eventLocation"),
      teamId: readField(request, "team") || readField(team, "id"),
      requestId: requestId,
      baseUrl: baseUrl,
    });
  } catch (err) {
    log(LOG_PREFIX + " notification sautée: template en échec: " + err);
    result.skipped = "template";
    return result;
  }

  if (opts.dryRun === true) {
    var addresses = [];
    for (var d = 0; d < recipients.length; d++) {
      addresses.push(recipients[d].email);
    }
    log(
      DRY_RUN_PREFIX +
        " notification demande=" +
        requestId +
        " destinataires=" +
        addresses.join(",") +
        " sujet=" +
        built.subject,
    );
    result.ok = true;
    result.sent = recipients.length;
    return result;
  }

  var emails = [];
  for (var e = 0; e < recipients.length; e++) {
    emails.push({
      to: recipients[e].email,
      subject: built.subject,
      html: built.html,
    });
  }

  try {
    var sendResults =
      typeof opts.mailer.sendBatch === "function"
        ? opts.mailer.sendBatch(emails, "contact-notifications")
        : [];
    var okCount = 0;
    var failedCount = 0;
    for (var r = 0; r < recipients.length; r++) {
      var outcome = Array.isArray(sendResults) ? sendResults[r] : null;
      if (outcome && outcome.ok) okCount++;
      else failedCount++;
    }
    result.sent = okCount;
    result.failed = failedCount;
    result.ok = okCount > 0 && failedCount === 0;
    if (failedCount > 0) result.error = "envoi partiel ou échoué";
  } catch (err) {
    log(LOG_PREFIX + " échec envoi notification: " + err);
    result.error = String(err);
    result.failed = recipients.length;
  }

  return result;
}

/**
 * Notifie les destinataires d'une reponse du visiteur depuis la page de
 * conversation du lien a jeton. Memes destinataires, meme structure de
 * resultat et meme regime best-effort que `notifyNewContactRequest` ;
 * `options.body` porte le texte de la reponse visiteur.
 *
 * @param {Object} options
 * @param {Object} options.app
 * @param {Object} options.team record `teams` (owners, members, name)
 * @param {Object} options.request record `team_contact_requests` (id, team, senderName, subject, requestType)
 * @param {string} options.body reponse du visiteur (deja validee par la route)
 * @param {Object} options.mailer module `lib/mailer.js` (sendBatch)
 * @param {Object} options.templates module `lib/email-templates.js` (buildContactVisitorReplyNotificationEmail)
 * @param {string} [options.baseUrl] base publique sans slash final ; vide/absente = saut
 * @param {boolean} [options.dryRun]
 * @param {function(string): void} [options.log]
 * @returns {{ ok: boolean, skipped: string, dryRun: boolean, recipients: Array<{ userId: string, email: string }>, sent: number, failed: number, error: string }}
 */
function notifyContactVisitorReply(options) {
  var opts = options || {};
  var log = typeof opts.log === "function" ? opts.log : function () {};
  var request = opts.request || {};
  var team = opts.team || {};
  var requestId = readField(request, "id");
  var result = {
    ok: false,
    skipped: "",
    dryRun: opts.dryRun === true,
    recipients: [],
    sent: 0,
    failed: 0,
    error: "",
  };

  var baseUrl = String(opts.baseUrl || "").replace(/\/+$/, "");
  if (!baseUrl) {
    log(
      LOG_PREFIX +
        " notification sautée: ENKA_BASE_URL manquante (réponse demande " +
        requestId +
        ")",
    );
    result.skipped = "base-url";
    return result;
  }

  var recipients = collectRecipientEmails({ app: opts.app, team: team });
  result.recipients = recipients;
  if (!recipients.length) {
    log(
      LOG_PREFIX +
        " notification sautée: aucun destinataire (réponse demande " +
        requestId +
        ")",
    );
    result.skipped = "no-recipients";
    return result;
  }

  var built;
  try {
    built = opts.templates.buildContactVisitorReplyNotificationEmail({
      teamName: readField(team, "name").trim(),
      senderName: readField(request, "senderName").trim(),
      body: String(opts.body || ""),
      subject: readField(request, "subject"),
      requestType: readField(request, "requestType"),
      teamId: readField(request, "team") || readField(team, "id"),
      requestId: requestId,
      baseUrl: baseUrl,
    });
  } catch (err) {
    log(LOG_PREFIX + " notification sautée: template en échec: " + err);
    result.skipped = "template";
    return result;
  }

  if (opts.dryRun === true) {
    var addresses = [];
    for (var d = 0; d < recipients.length; d++) {
      addresses.push(recipients[d].email);
    }
    log(
      DRY_RUN_PREFIX +
        " réponse visiteur demande=" +
        requestId +
        " destinataires=" +
        addresses.join(",") +
        " sujet=" +
        built.subject,
    );
    result.ok = true;
    result.sent = recipients.length;
    return result;
  }

  var emails = [];
  for (var e = 0; e < recipients.length; e++) {
    emails.push({
      to: recipients[e].email,
      subject: built.subject,
      html: built.html,
    });
  }

  try {
    var sendResults =
      typeof opts.mailer.sendBatch === "function"
        ? opts.mailer.sendBatch(emails, "contact-notifications")
        : [];
    var okCount = 0;
    var failedCount = 0;
    for (var r = 0; r < recipients.length; r++) {
      var outcome = Array.isArray(sendResults) ? sendResults[r] : null;
      if (outcome && outcome.ok) okCount++;
      else failedCount++;
    }
    result.sent = okCount;
    result.failed = failedCount;
    result.ok = okCount > 0 && failedCount === 0;
    if (failedCount > 0) result.error = "envoi partiel ou échoué";
  } catch (err) {
    log(LOG_PREFIX + " échec envoi notification: " + err);
    result.error = String(err);
    result.failed = recipients.length;
  }

  return result;
}

module.exports = {
  DRY_RUN_PREFIX: DRY_RUN_PREFIX,
  LOG_PREFIX: LOG_PREFIX,
  collectRecipientUserIds: collectRecipientUserIds,
  collectRecipientEmails: collectRecipientEmails,
  notifyNewContactRequest: notifyNewContactRequest,
  notifyContactVisitorReply: notifyContactVisitorReply,
};
