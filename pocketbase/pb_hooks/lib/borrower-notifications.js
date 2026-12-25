/**
 * Notifications email des Emprunteurs d'equipe — logique injectable,
 * testable sous Vitest par import direct (aucun `require` inter-libs, aucun
 * acces `$app`/`$os` : l'appelant fournit `mailer`, `templates`, `baseUrl`,
 * `dryRun` et un `log`).
 *
 * Quatre notifications :
 *   - `notifyNewBorrower` : un compte a rejoint l'equipe par le Lien
 *     emprunteur (`borrower-join` → `joined`) → responsables (owners) ;
 *   - `notifyNewBorrowerLoan` : un Emprunteur d'equipe a depose une Demande
 *     d'emprunt (`materiel_loan` cree `asked`) → responsables (owners) ;
 *   - `notifyBorrowerInvitation` : un compte a ete invite ou reactive comme
 *     Emprunteur d'equipe (`borrower-invite` → `invited`/`reactivated`) → le
 *     compte concerne ;
 *   - `notifyBorrowerRevocation` : l'acces d'un Emprunteur d'equipe a ete
 *     retire (`borrower-revoke` effectif) → l'emprunteur.
 *
 * Les responsables sont toujours notifies en v1 (pas d'opt-in des membres
 * hors owners). Les destinataires sont resolus par l'appelant DANS sa
 * transaction (`collectOwnerRecipients` / email du compte cible) puis passes
 * en snapshot : l'envoi part apres le commit, ne bloque jamais l'ecriture
 * metier et toute erreur est absorvee (log seulement).
 *
 * Destinataires dedoublonnes par email (insensible a la casse, ordre conserve).
 * Contenu : nom du compte seul, jamais l'email d'un tiers ; liens absolus
 * derives du `baseUrl` fourni par l'appelant (`getBaseUrl()` des hooks).
 *
 * `ENKA_BORROWER_MAIL_DRY_RUN=1` (`dryRun: true`) : aucun appel au mailer,
 * succes simule loge avec le prefixe `[borrower-mail][dry-run]` (kind,
 * destinataires, sujet et lien). `baseUrl` vide : envoi saute et loge. Aucun
 * destinataire : envoi saute et loge.
 *
 * Style local `var`/function conserve par coherence (goja accepte l'ES2020
 * courant, CommonJS, pas d'etat mutable partage).
 */

var DRY_RUN_PREFIX = "[borrower-mail][dry-run]";
var LOG_PREFIX = "[borrower-notifications]";
var SENDER_NAME = "borrower-notifications";

var KINDS = {
  newBorrower: "new-borrower",
  newLoanRequest: "borrower-loan-request",
  invitation: "borrower-invitation",
  revocation: "borrower-revocation",
};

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

function readArrayField(record, name) {
  if (!record) return [];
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
      value = [];
    }
  } else {
    value = record[name];
  }
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value) {
    try {
      var parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }
  return [];
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Identifiants des responsables (owners) d'une equipe, dedoublonnes, ordre
 * conserve. Ne depend pas de `app`.
 *
 * @param {Object} team record `teams` ou objet simple `{ owners }`
 * @returns {string[]}
 */
function collectOwnerRecipientIds(team) {
  var ids = [];
  var seen = {};
  var owners = readStringSlice(team, "owners");
  for (var i = 0; i < owners.length; i++) {
    var ownerId = String(owners[i] || "").trim();
    if (!ownerId || seen[ownerId]) continue;
    seen[ownerId] = true;
    ids.push(ownerId);
  }
  return ids;
}

/**
 * Resout les destinataires responsables (owners) en emails, dedoublonnes
 * par email (insensible a la casse), ordre d'apparition conserve. A appeler
 * DANS la transaction metier pour figer le snapshot avant l'envoi.
 *
 * @param {{ app: Object, team: Object }} options
 * @returns {Array<{ userId: string, email: string }>}
 */
function collectOwnerRecipients(options) {
  var opts = options || {};
  var app = opts.app;
  var ids = collectOwnerRecipientIds(opts.team);
  var seenEmails = {};
  var recipients = [];

  for (var i = 0; i < ids.length; i++) {
    var userId = ids[i];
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
 * Normalise et dedoublonne une liste de destinataires (objets `{userId,
 * email}` ou chaines d'emails) : emails trimes, vides ignores, dedoublonnage
 * insensible a la casse, ordre conserve.
 *
 * @param {*} raw
 * @returns {Array<{ userId: string, email: string }>}
 */
function normalizeRecipients(raw) {
  var list = Array.isArray(raw) ? raw : [];
  var seen = {};
  var recipients = [];
  for (var i = 0; i < list.length; i++) {
    var entry = list[i];
    var email = "";
    var userId = "";
    if (typeof entry === "string") {
      email = entry.trim();
    } else if (entry && typeof entry === "object") {
      email = readField(entry, "email").trim();
      userId = readField(entry, "userId").trim();
    }
    if (!email) continue;
    var key = email.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    recipients.push({ userId: userId, email: email });
  }
  return recipients;
}

function baseResult(kind, dryRun) {
  return {
    ok: false,
    kind: kind,
    skipped: "",
    dryRun: dryRun === true,
    recipients: [],
    sent: 0,
    failed: 0,
    error: "",
  };
}

/**
 * Coeur commun aux quatre notifications : garde `baseUrl`, dedoublonnage des
 * destinataires, construction du template, dry-run ou envoi via
 * `mailer.sendBatch`, echec avale et loge. Ne leve jamais.
 *
 * @param {Object} options
 * @returns {Object} resultat structure
 */
function dispatch(options) {
  var opts = options || {};
  var log = typeof opts.log === "function" ? opts.log : function () {};
  var kind = text(opts.kind);
  var dryRun = opts.dryRun === true;
  var result = baseResult(kind, dryRun);

  try {
    var baseUrl = String(opts.baseUrl || "")
      .trim()
      .replace(/\/+$/, "");
    if (!baseUrl) {
      log(
        LOG_PREFIX +
          " notification sautée: baseUrl manquante (kind " +
          kind +
          ")",
      );
      result.skipped = "base-url";
      return result;
    }

    var recipients = normalizeRecipients(opts.recipients);
    result.recipients = recipients;
    if (!recipients.length) {
      log(
        LOG_PREFIX +
          " notification sautée: aucun destinataire (kind " +
          kind +
          ")",
      );
      result.skipped = "no-recipients";
      return result;
    }

    var built;
    try {
      built = opts.build ? opts.build(baseUrl, recipients) : null;
    } catch (err) {
      log(LOG_PREFIX + " notification sautée: template en échec: " + err);
      result.skipped = "template";
      return result;
    }
    if (
      !built ||
      typeof built.subject !== "string" ||
      !built.subject ||
      typeof built.html !== "string" ||
      !built.html
    ) {
      log(LOG_PREFIX + " notification sautée: template en échec");
      result.skipped = "template";
      return result;
    }

    if (dryRun) {
      var addresses = [];
      for (var d = 0; d < recipients.length; d++) {
        addresses.push(recipients[d].email);
      }
      log(
        DRY_RUN_PREFIX +
          " kind=" +
          kind +
          " destinataires=" +
          addresses.join(",") +
          " sujet=" +
          built.subject +
          " lien=" +
          String(built.link || ""),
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
      var mailer = opts.mailer || {};
      var sendResults =
        typeof mailer.sendBatch === "function"
          ? mailer.sendBatch(emails, SENDER_NAME)
          : [];
      var okCount = 0;
      var failedCount = 0;
      for (var r = 0; r < recipients.length; r++) {
        var outcome = Array.isArray(sendResults) ? sendResults[r] : null;
        if (outcome && outcome.ok) {
          okCount++;
        } else {
          failedCount++;
          log(
            LOG_PREFIX +
              " échec envoi notification kind=" +
              kind +
              " destinataire=" +
              recipients[r].email +
              " erreur=" +
              String(outcome && outcome.error ? outcome.error : "inconnue"),
          );
        }
      }
      result.sent = okCount;
      result.failed = failedCount;
      result.ok = okCount > 0 && failedCount === 0;
      if (failedCount > 0) result.error = "envoi partiel ou échoué";
    } catch (err) {
      log(LOG_PREFIX + " échec envoi notification kind=" + kind + ": " + err);
      result.error = String(err);
      result.failed = recipients.length;
    }
  } catch (err) {
    log(LOG_PREFIX + " notification en échec kind=" + kind + ": " + err);
    result.error = String(err);
  }

  return result;
}

function teamFacts(team) {
  return {
    id: text(readField(team, "id")),
    name: text(readField(team, "name")),
  };
}

/**
 * Notifie les responsables d'une equipe qu'un nouveau compte a rejoint
 * l'equipe comme Emprunteur d'equipe par le Lien emprunteur.
 *
 * @param {Object} options
 * @param {Array<{userId?: string, email?: string}|string>} options.recipients
 *   snapshot des owners (resolu dans la transaction)
 * @param {Object} options.team record/objet `{ id, name }`
 * @param {string} [options.borrowerName] nom du compte (jamais son email)
 * @param {Object} options.templates module `lib/email-templates.js`
 * @param {Object} options.mailer module `lib/mailer.js`
 * @param {string} options.baseUrl
 * @param {boolean} [options.dryRun]
 * @param {function(string): void} [options.log]
 * @returns {Object}
 */
function notifyNewBorrower(options) {
  var opts = options || {};
  var team = teamFacts(opts.team);
  var borrowerName = text(opts.borrowerName);
  return dispatch({
    kind: KINDS.newBorrower,
    recipients: opts.recipients,
    mailer: opts.mailer,
    baseUrl: opts.baseUrl,
    dryRun: opts.dryRun,
    log: opts.log,
    build: function (baseUrl) {
      if (!opts.templates || !opts.templates.buildNewBorrowerEmail) {
        throw new Error("buildNewBorrowerEmail indisponible");
      }
      return opts.templates.buildNewBorrowerEmail({
        teamName: team.name,
        borrowerName: borrowerName,
        baseUrl: baseUrl,
      });
    },
  });
}

/**
 * Notifie les responsables d'une equipe qu'un Emprunteur d'equipe a depose
 * une nouvelle Demande d'emprunt.
 *
 * @param {Object} options
 * @param {Array<{userId?: string, email?: string}|string>} options.recipients
 *   snapshot des owners (resolu dans la transaction)
 * @param {Object} options.team record/objet `{ id, name }`
 * @param {string} [options.borrowerName] nom du compte (jamais son email)
 * @param {{ id?: string, startDate?: string, endDate?: string,
 *   materiels?: Array, notes?: string, responsibleName?: string }} [options.loan]
 *   faits du pret cree (id, periode, materiels, notes)
 * @param {Object} options.templates
 * @param {Object} options.mailer
 * @param {string} options.baseUrl
 * @param {boolean} [options.dryRun]
 * @param {function(string): void} [options.log]
 * @returns {Object}
 */
function notifyNewBorrowerLoan(options) {
  var opts = options || {};
  var team = teamFacts(opts.team);
  var loan = opts.loan || {};
  var borrowerName =
    text(opts.borrowerName) || text(readField(loan, "responsibleName"));
  var loanFacts = {
    id: text(readField(loan, "id")),
    startDate: text(readField(loan, "startDate")),
    endDate: text(readField(loan, "endDate")),
    notes:
      typeof loan.notes === "string" ? loan.notes : readField(loan, "notes"),
    materiels: readArrayField(loan, "materiels"),
  };
  return dispatch({
    kind: KINDS.newLoanRequest,
    recipients: opts.recipients,
    mailer: opts.mailer,
    baseUrl: opts.baseUrl,
    dryRun: opts.dryRun,
    log: opts.log,
    build: function (baseUrl) {
      if (!opts.templates || !opts.templates.buildBorrowerLoanRequestEmail) {
        throw new Error("buildBorrowerLoanRequestEmail indisponible");
      }
      return opts.templates.buildBorrowerLoanRequestEmail({
        teamName: team.name,
        borrowerName: borrowerName,
        teamId: team.id,
        loanId: loanFacts.id,
        startDate: loanFacts.startDate,
        endDate: loanFacts.endDate,
        materiels: loanFacts.materiels,
        notes: loanFacts.notes,
        baseUrl: baseUrl,
      });
    },
  });
}

/**
 * Notifie un compte qu'il a ete invite ou reactive comme Emprunteur d'equipe.
 *
 * @param {Object} options
 * @param {Array<{userId?: string, email?: string}|string>} options.recipients
 *   snapshot du (des) compte(s) invite(s)/reactive(s)
 * @param {Object} options.team record/objet `{ id, name }`
 * @param {boolean} [options.reactivated] true pour une reactivation
 * @param {Object} options.templates
 * @param {Object} options.mailer
 * @param {string} options.baseUrl
 * @param {boolean} [options.dryRun]
 * @param {function(string): void} [options.log]
 * @returns {Object}
 */
function notifyBorrowerInvitation(options) {
  var opts = options || {};
  var team = teamFacts(opts.team);
  var reactivated = opts.reactivated === true;
  return dispatch({
    kind: KINDS.invitation,
    recipients: opts.recipients,
    mailer: opts.mailer,
    baseUrl: opts.baseUrl,
    dryRun: opts.dryRun,
    log: opts.log,
    build: function (baseUrl) {
      if (!opts.templates || !opts.templates.buildBorrowerInvitationEmail) {
        throw new Error("buildBorrowerInvitationEmail indisponible");
      }
      return opts.templates.buildBorrowerInvitationEmail({
        teamName: team.name,
        teamId: team.id,
        reactivated: reactivated,
        baseUrl: baseUrl,
      });
    },
  });
}

/**
 * Notifie un Emprunteur d'equipe que son acces a ete retire.
 *
 * @param {Object} options
 * @param {Array<{userId?: string, email?: string}|string>} options.recipients
 *   snapshot du compte revoque
 * @param {Object} options.team record/objet `{ id, name }`
 * @param {Object} options.templates
 * @param {Object} options.mailer
 * @param {string} options.baseUrl
 * @param {boolean} [options.dryRun]
 * @param {function(string): void} [options.log]
 * @returns {Object}
 */
function notifyBorrowerRevocation(options) {
  var opts = options || {};
  var team = teamFacts(opts.team);
  return dispatch({
    kind: KINDS.revocation,
    recipients: opts.recipients,
    mailer: opts.mailer,
    baseUrl: opts.baseUrl,
    dryRun: opts.dryRun,
    log: opts.log,
    build: function (baseUrl) {
      if (!opts.templates || !opts.templates.buildBorrowerRevocationEmail) {
        throw new Error("buildBorrowerRevocationEmail indisponible");
      }
      return opts.templates.buildBorrowerRevocationEmail({
        teamName: team.name,
        teamId: team.id,
        baseUrl: baseUrl,
      });
    },
  });
}

// CommonJS export
module.exports = {
  DRY_RUN_PREFIX: DRY_RUN_PREFIX,
  LOG_PREFIX: LOG_PREFIX,
  SENDER_NAME: SENDER_NAME,
  KINDS: KINDS,
  collectOwnerRecipientIds: collectOwnerRecipientIds,
  collectOwnerRecipients: collectOwnerRecipients,
  normalizeRecipients: normalizeRecipients,
  notifyNewBorrower: notifyNewBorrower,
  notifyNewBorrowerLoan: notifyNewBorrowerLoan,
  notifyBorrowerInvitation: notifyBorrowerInvitation,
  notifyBorrowerRevocation: notifyBorrowerRevocation,
};
