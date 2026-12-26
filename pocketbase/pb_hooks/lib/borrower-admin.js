/**
 * Routes `POST /api/enka/borrower-invite` et `POST /api/enka/borrower-revoke`
 * — logique pure, sans accès à `$app`.
 *
 * Gestion des Emprunteurs d'équipe par un responsable (owner seulement) :
 *   - `validateInvitePayload` : `teamId` requis, `emails` tableau normalisé
 *     (casse/espaces/doublons) non vide et ≤ 20 adresses après dédoublonnage ;
 *   - `decideInviteOutcome` : issue par destinataire — `not_found` (compte
 *     inexistant), `already_member` (compte membre/owner de l'équipe),
 *     `already_borrower` (ligne active), `reactivated` (ligne révoquée →
 *     statut actif, `revokedAt`/`revokedBy` vidés, `source: "invitation"`,
 *     `invitedBy: owner`), `invited` (création `active`/`invitation`) ;
 *   - `validateRevokePayload` : `borrowerId` requis ;
 *   - `planLineRevoke` : ligne déjà révoquée → `noop` (idempotent, aucune
 *     écriture) ; sinon `status: "revoked"`, `revokedAt`, `revokedBy` ;
 *   - `planAskedLoanCancel` : champs d'un prêt `asked` du couple annulé par la
 *     révocation — `status: "canceled"`, tampon de clôture (`decideLoanClosure`
 *     et `closureFields` injectés de `lib/materiel-loan-trace.js`) et journal
 *     `amended` fusionné (`mergeModifications` injecté, acteur = owner,
 *     `entryId` généré serveur) ; les `accepted` ne passent jamais ici ;
 *   - `generateEntryId` : `entryId` frais (hasard natif injecté par le
 *     handler, format 15 caractères `[a-z0-9]`), régénéré sur collision avec
 *     le journal stocké ;
 *   - `projectBorrowerLine` : forme exacte de la ligne projetée
 *     `{id, team, user, status, source, invitedBy, revokedAt, revokedBy,
 *     created, updated}` ;
 *   - `isUniqueViolation` : reconnaissance de la collision d'index unique
 *     `(team, user)`, rattrapée par relecture (issue idempotente), jamais
 *     exposée en 400.
 *
 * Aucun email n'est envoyé ici (branchement des notifications hors de cette
 * lib). Chargé par `require(__hooks + "/lib/borrower-admin.js")` DANS le
 * handler : les handlers JSVM sont sérialisés puis rejoués isolément. Sans
 * état mutable. Style local `var`/function conservé par cohérence (goja
 * accepte l'ES2020 courant).
 */

var FORBIDDEN_MESSAGE = "Réservé aux responsables de l'équipe.";
var MAX_INVITE_EMAILS = 20;
// Format d'un entryId de journal (ids PB du client `newPbId`) : le hasard est
// fourni par le handler (`$security.pseudorandomStringWithAlphabet`).
var ENTRY_ID_LENGTH = 15;
var ENTRY_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

var MESSAGES = {
  forbidden: FORBIDDEN_MESSAGE,
  teamIdRequired: "Équipe requise.",
  teamNotFound: "Équipe introuvable.",
  invalidEmails: "Liste d'adresses email invalide.",
  emptyEmails: "Au moins une adresse email requise.",
  tooManyEmails: "20 adresses email au maximum par invitation.",
  borrowerIdRequired: "Emprunteur requis.",
  borrowerNotFound: "Emprunteur introuvable.",
  saveFailed: "Impossible d'enregistrer l'emprunteur.",
};

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function text(value) {
  return typeof value === "string" ? value : "";
}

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
 * L'utilisateur est-il membre ou owner de l'équipe (`members` ∪ `owners`) ?
 *
 * @param {{members?: string[], owners?: string[]}} team
 * @param {string} userId
 * @returns {boolean}
 */
function isTeamMember(team, userId) {
  if (!team || !userId) return false;
  var lists = [team.members, team.owners];
  for (var l = 0; l < lists.length; l++) {
    var list = Array.isArray(lists[l]) ? lists[l] : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] === userId) return true;
    }
  }
  return false;
}

/**
 * Normalise et dédoublonne une liste d'emails (ordre d'apparition conservé).
 * Non-tableau → `null` ; éléments non-chaîne ou vides ignorés.
 *
 * @param {*} raw
 * @returns {string[]|null}
 */
function normalizeInviteEmails(raw) {
  if (!Array.isArray(raw)) return null;
  var out = [];
  var seen = {};
  for (var i = 0; i < raw.length; i++) {
    if (typeof raw[i] !== "string") continue;
    var email = raw[i].trim().toLowerCase();
    if (!email || seen[email]) continue;
    seen[email] = true;
    out.push(email);
  }
  return out;
}

/**
 * Valide le corps de `borrower-invite`.
 *
 * @param {*} body
 * @returns {{ok: true, teamId: string, emails: string[]}
 *   | {ok: false, message: string}}
 */
function validateInvitePayload(body) {
  var input = body && typeof body === "object" ? body : {};
  var teamId = typeof input.teamId === "string" ? input.teamId.trim() : "";
  if (!teamId) {
    return { ok: false, message: MESSAGES.teamIdRequired };
  }
  if (!hasOwn(input, "emails") || !Array.isArray(input.emails)) {
    return { ok: false, message: MESSAGES.invalidEmails };
  }
  var emails = normalizeInviteEmails(input.emails);
  if (!emails || emails.length === 0) {
    return { ok: false, message: MESSAGES.emptyEmails };
  }
  if (emails.length > MAX_INVITE_EMAILS) {
    return { ok: false, message: MESSAGES.tooManyEmails };
  }
  return { ok: true, teamId: teamId, emails: emails };
}

/**
 * Issue d'invitation pour un destinataire, à partir des faits frais relus par
 * le handler (compte résolu côté serveur par email, ligne `team_borrowers`
 * existante du couple).
 *
 * @param {object} facts
 * @param {string} facts.email email normalisé
 * @param {string} [facts.userId] compte `users` résolu (vide si introuvable)
 * @param {{id?: string, members?: string[], owners?: string[]}} [facts.team]
 * @param {{id?: string, status?: string}|null} [facts.existing] ligne du couple
 * @param {string} [facts.invitedBy] owner auteur de l'invitation
 * @returns {{result: string, action: "none"|"create"|"update",
 *   email: string, fields: Object|null}}
 */
function decideInviteOutcome(facts) {
  var input = facts || {};
  var email = text(input.email);
  var userId = text(input.userId);
  if (!userId) {
    return { result: "not_found", action: "none", email: email, fields: null };
  }
  var team = input.team && typeof input.team === "object" ? input.team : {};
  if (isTeamMember(team, userId)) {
    return {
      result: "already_member",
      action: "none",
      email: email,
      fields: null,
    };
  }
  var existing =
    input.existing && typeof input.existing === "object"
      ? input.existing
      : null;
  var existingStatus = existing ? text(existing.status) : "";
  var invitedBy = text(input.invitedBy);
  if (existingStatus === "revoked") {
    return {
      result: "reactivated",
      action: "update",
      email: email,
      fields: {
        status: "active",
        revokedAt: "",
        revokedBy: "",
        source: "invitation",
        invitedBy: invitedBy,
      },
    };
  }
  if (existingStatus !== "") {
    return {
      result: "already_borrower",
      action: "none",
      email: email,
      fields: null,
    };
  }
  return {
    result: "invited",
    action: "create",
    email: email,
    fields: {
      team: text(team.id),
      user: userId,
      status: "active",
      source: "invitation",
      invitedBy: invitedBy,
    },
  };
}

/**
 * Forme exacte de la réponse 200 de `borrower-invite` :
 * `{results: [{email, result}]}`.
 *
 * @param {Array<{email?: string, result?: string}>} results
 * @returns {{results: Array<{email: string, result: string}>}}
 */
function buildInviteResponse(results) {
  var list = Array.isArray(results) ? results : [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i] && typeof list[i] === "object" ? list[i] : {};
    out.push({
      email: text(item.email),
      result: text(item.result),
    });
  }
  return { results: out };
}

/**
 * Valide le corps de `borrower-revoke`.
 *
 * @param {*} body
 * @returns {{ok: true, borrowerId: string} | {ok: false, message: string}}
 */
function validateRevokePayload(body) {
  var input = body && typeof body === "object" ? body : {};
  var borrowerId =
    typeof input.borrowerId === "string" ? input.borrowerId.trim() : "";
  if (!borrowerId) {
    return { ok: false, message: MESSAGES.borrowerIdRequired };
  }
  return { ok: true, borrowerId: borrowerId };
}

/**
 * Plan de révocation d'une ligne `team_borrowers` : déjà révoquée → `noop`
 * (idempotent, aucune écriture) ; sinon `status: "revoked"` avec
 * `revokedAt`/`revokedBy`.
 *
 * @param {{status?: string, actor?: {id?: string}, nowIso?: string}} facts
 * @returns {{action: "noop", fields: null}
 *   | {action: "revoke", fields: {status: string, revokedAt: string,
 *       revokedBy: string}}}
 */
function planLineRevoke(facts) {
  var input = facts || {};
  if (text(input.status) === "revoked") {
    return { action: "noop", fields: null };
  }
  var actor = input.actor && typeof input.actor === "object" ? input.actor : {};
  return {
    action: "revoke",
    fields: {
      status: "revoked",
      revokedAt: text(input.nowIso),
      revokedBy: text(actor.id),
    },
  };
}

/**
 * Champs de mise à jour d'un prêt `asked` du couple annulé par la révocation
 * de son emprunteur : `status: "canceled"`, tampon de clôture via
 * `decideLoanClosure` injecté et journal `amended` fusionné via
 * `mergeModifications` injecté (acteur = owner, `entryId` généré serveur).
 *
 * @param {object} facts
 * @param {object} facts.loan faits frais du prêt (`status`, `modifications`,
 *   tampons de clôture éventuels)
 * @param {{id?: string, name?: string}} facts.actor owner de session
 * @param {string} facts.nowIso horodatage serveur
 * @param {string} facts.entryId identifiant de geste unique pour ce prêt
 * @param {Function} [facts.mergeModifications] fusion du journal
 * @param {Function} [facts.decideLoanClosure] décision de clôture
 * @param {Function} facts.closureFields mapping du tampon de clôture
 *   obligatoire (`closureFields` de `lib/materiel-loan-trace.js`)
 * @returns {{fields: Object}}
 */
function planAskedLoanCancel(facts) {
  var input = facts || {};
  var closureFields = input.closureFields;
  if (typeof closureFields !== "function") {
    throw new Error(
      "planAskedLoanCancel: closureFields requis (lib/materiel-loan-trace.js)",
    );
  }
  var loan = input.loan && typeof input.loan === "object" ? input.loan : {};
  var actor = input.actor && typeof input.actor === "object" ? input.actor : {};
  var nowIso = text(input.nowIso);
  var entryId = text(input.entryId);

  var closure =
    typeof input.decideLoanClosure === "function"
      ? input.decideLoanClosure({
          storedStatus: text(loan.status),
          requestedStatus: "canceled",
        })
      : "stamp";

  var merged =
    typeof input.mergeModifications === "function"
      ? input.mergeModifications(
          loan.modifications,
          [{ entryId: entryId }],
          actor,
          nowIso,
          "amended",
        )
      : [];

  var stamp = closureFields(closure, {
    loan: loan,
    actor: actor,
    nowIso: nowIso,
  });
  var fields = {
    status: "canceled",
    modifications: JSON.stringify(merged),
    completedAt: stamp.completedAt,
    completedById: stamp.completedById,
    completedByName: stamp.completedByName,
  };
  return { fields: fields };
}

/**
 * `entryId` frais : `generate()` répété tant que `knownIds` (entryIds déjà
 * présents dans le journal stocké) contient la valeur.
 *
 * @param {function(): string} generate
 * @param {Object<string, boolean>} [knownIds]
 * @returns {string}
 */
function generateEntryId(generate, knownIds) {
  var entryId = generate();
  while (knownIds && knownIds[entryId]) entryId = generate();
  return entryId;
}

/**
 * Forme exacte de la ligne projetée (réponse de `borrower-revoke`, lignes
 * lues par l'onglet Emprunteurs) : `{id, team, user, status, source,
 * invitedBy, revokedAt, revokedBy, created, updated}`.
 *
 * @param {object} raw
 * @returns {{id: string, team: string, user: string, status: string,
 *   source: string, invitedBy: string, revokedAt: string, revokedBy: string,
 *   created: string, updated: string}}
 */
function projectBorrowerLine(raw) {
  var source = raw && typeof raw === "object" ? raw : {};
  return {
    id: text(source.id),
    team: text(source.team),
    user: text(source.user),
    status: text(source.status),
    source: text(source.source),
    invitedBy: text(source.invitedBy),
    revokedAt: text(source.revokedAt),
    revokedBy: text(source.revokedBy),
    created: text(source.created),
    updated: text(source.updated),
  };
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
  var message = "";
  try {
    message = String(err || "");
    if (err && err.message) message += " " + String(err.message);
    if (err && err.value && err.value.message) {
      message += " " + String(err.value.message);
    }
  } catch (ignored) {
    return false;
  }
  return (
    message.indexOf("validation_not_unique") !== -1 ||
    message.indexOf("must be unique") !== -1 ||
    message.indexOf("UNIQUE constraint failed") !== -1
  );
}

// CommonJS export
module.exports = {
  FORBIDDEN_MESSAGE: FORBIDDEN_MESSAGE,
  MAX_INVITE_EMAILS: MAX_INVITE_EMAILS,
  ENTRY_ID_LENGTH: ENTRY_ID_LENGTH,
  ENTRY_ID_ALPHABET: ENTRY_ID_ALPHABET,
  MESSAGES: MESSAGES,
  isOwner: isOwner,
  isTeamMember: isTeamMember,
  normalizeInviteEmails: normalizeInviteEmails,
  validateInvitePayload: validateInvitePayload,
  decideInviteOutcome: decideInviteOutcome,
  buildInviteResponse: buildInviteResponse,
  validateRevokePayload: validateRevokePayload,
  planLineRevoke: planLineRevoke,
  planAskedLoanCancel: planAskedLoanCancel,
  generateEntryId: generateEntryId,
  projectBorrowerLine: projectBorrowerLine,
  isUniqueViolation: isUniqueViolation,
};
