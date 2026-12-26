/**
 * Route `POST /api/enka/borrower-space` — logique pure, sans accès à `$app`.
 *
 * État et projection de l'Espace emprunteur d'une équipe. Le handler
 * (`borrower-space.pb.js`) relit l'équipe, la ligne `team_borrowers` du
 * couple et ne collecte que les faits utiles au statut résolu, puis délègue
 * ici :
 *   - `validatePayload` : `teamId` requis (`clientToday` et les dates de
 *     période sont lus par le handler — la disponibilité du catalogue est
 *     ajoutée par le calcul de période) ;
 *   - `resolveStatus` : `member` (membre ou owner de l'équipe), `active`
 *     (ligne active), `revoked` (ligne révoquée), `none` sinon ;
 *   - `projectLoan` / `projectLoans` : projection minimale d'un prêt — id,
 *     statut, dates, items réduits à `{materielId, materielName, quantity,
 *     lostQuantity, brokenQuantity}`, notes, tampons de clôture, journal
 *     réduit à `{at, actorName, action}` (jamais `actorId` ni `entryId`) ;
 *   - `buildContactUrl` : `/cantines/{slug}` seulement pour un statut
 *     `revoked` quand une page d'équipe est publiée avec formulaire de
 *     contact actif ; vide sinon ;
 *   - `buildSpaceResponse` : forme exacte de la réponse 200 —
 *     `{status, team?, settings?, loans?, catalogue?, contactUrl}` : `team`
 *     pour `member`/`active`/`revoked`, absent pour `none` (aucune fuite du
 *     nom) ; `settings: {allowBorrowerReturn}` (défaut faux sans ligne) et
 *     `loans` pour `active`/`revoked` seulement ; `catalogue` pour `active`
 *     seulement quand une période valide a été calculée côté handler —
 *     projection `{id, name, available}` filtrée à `available > 0`, jamais
 *     `quantity`, `repairQuantity` ni `type` ; clé absente sinon.
 *
 * Chargé par `require(__hooks + "/lib/borrower-space.js")` DANS le handler :
 * les handlers JSVM sont sérialisés puis rejoués isolément. Sans état mutable.
 * Style local `var`/function conservé par cohérence (goja accepte l'ES2020).
 */

var MESSAGES = {
  teamIdRequired: "Équipe requise.",
  teamNotFound: "Équipe introuvable.",
};

/**
 * Valide le corps de la requête (`teamId` requis). Les champs de période
 * (`clientToday`, `startDate`, `endDate`) sont acceptés sans être requis ici.
 *
 * @param {*} body
 * @returns {{ok: true, teamId: string} | {ok: false, message: string}}
 */
function validatePayload(body) {
  var input = body && typeof body === "object" ? body : {};
  var teamId = typeof input.teamId === "string" ? input.teamId.trim() : "";
  if (!teamId) {
    return { ok: false, message: MESSAGES.teamIdRequired };
  }
  return { ok: true, teamId: teamId };
}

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
 * Statut de l'Espace emprunteur pour le couple (équipe, appelant).
 *
 * @param {{userId?: string, team?: {members?: string[], owners?: string[]},
 *   borrowerStatus?: string}} facts
 * @returns {"member"|"active"|"revoked"|"none"}
 */
function resolveStatus(facts) {
  var input = facts || {};
  var userId = typeof input.userId === "string" ? input.userId : "";
  if (isTeamMember(input.team, userId)) return "member";
  var borrowerStatus =
    typeof input.borrowerStatus === "string" ? input.borrowerStatus : "";
  if (borrowerStatus === "active") return "active";
  if (borrowerStatus === "revoked") return "revoked";
  return "none";
}

function parseArrayOrJson(raw) {
  var value = raw;
  if (typeof value === "string") {
    if (!value) return [];
    try {
      value = JSON.parse(value);
    } catch (err) {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return typeof value === "string" ? value : "";
}

function finiteNumber(value) {
  return typeof value === "number" && isFinite(value) ? value : 0;
}

function projectMateriels(raw) {
  var items = parseArrayOrJson(raw);
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (!item || typeof item !== "object") continue;
    out.push({
      materielId: text(item.materielId),
      materielName: text(item.materielName),
      quantity: finiteNumber(item.quantity),
      lostQuantity: finiteNumber(item.lostQuantity),
      brokenQuantity: finiteNumber(item.brokenQuantity),
    });
  }
  return out;
}

function projectModifications(raw) {
  var entries = parseArrayOrJson(raw);
  var out = [];
  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    if (!entry || typeof entry !== "object") continue;
    out.push({
      at: text(entry.at),
      actorName: text(entry.actorName),
      action: text(entry.action),
    });
  }
  return out;
}

/**
 * Projection minimale d'un prêt pour l'Espace emprunteur — sans identifiants
 * d'acteurs ni données internes d'équipe.
 *
 * @param {{id?: string, status?: string, startDate?: string,
 *   endDate?: string, expectedReturnDate?: string, materiels?: *,
 *   notes?: string, returnNotes?: string, returnedAt?: string,
 *   completedAt?: string, completedByName?: string,
 *   modifications?: *}} loan faits plats relus par le handler
 * @returns {object}
 */
function projectLoan(loan) {
  var source = loan && typeof loan === "object" ? loan : {};
  return {
    id: text(source.id),
    status: text(source.status),
    startDate: text(source.startDate),
    endDate: text(source.endDate),
    expectedReturnDate: text(source.expectedReturnDate),
    materiels: projectMateriels(source.materiels),
    notes: text(source.notes),
    returnNotes: text(source.returnNotes),
    returnedAt: text(source.returnedAt),
    completedAt: text(source.completedAt),
    completedByName: text(source.completedByName),
    modifications: projectModifications(source.modifications),
  };
}

/**
 * @param {Array<object>} loans
 * @returns {Array<object>}
 */
function projectLoans(loans) {
  var list = Array.isArray(loans) ? loans : [];
  var out = [];
  for (var i = 0; i < list.length; i++) out.push(projectLoan(list[i]));
  return out;
}

/**
 * `contactUrl` de l'espace : `/cantines/{slug}` seulement pour un emprunteur
 * révoqué dont l'équipe a une page publique publiée avec formulaire de
 * contact actif (la page publique porte la section « Nous contacter ») ;
 * vide sinon.
 *
 * @param {string} status
 * @param {{published?: boolean, contactFormEnabled?: boolean,
 *   slug?: string}|null} page
 * @returns {string}
 */
function buildContactUrl(status, page) {
  if (status !== "revoked" || !page || typeof page !== "object") return "";
  if (page.published !== true || page.contactFormEnabled !== true) return "";
  var slug = typeof page.slug === "string" ? page.slug : "";
  if (!slug) return "";
  return "/cantines/" + slug;
}

/**
 * Projection défensive du catalogue : `{id, name, available}` seulement,
 * filtré à `available > 0` (jamais `quantity`, `repairQuantity` ni `type`).
 *
 * @param {*} raw
 * @returns {Array<{id: string, name: string, available: number}>}
 */
function projectCatalogue(raw) {
  if (!Array.isArray(raw)) return [];
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var item = raw[i];
    if (!item || typeof item !== "object") continue;
    var id = text(item.id);
    if (!id) continue;
    var available = finiteNumber(item.available);
    if (available <= 0) continue;
    out.push({
      id: id,
      name: text(item.name),
      available: available,
    });
  }
  return out;
}

/**
 * Forme exacte de la réponse 200 de l'état de l'Espace emprunteur.
 *
 * @param {object} facts
 * @param {string} facts.status statut résolu (`resolveStatus`)
 * @param {{id?: string, name?: string}} [facts.team]
 * @param {{allowBorrowerReturn?: boolean}|null} [facts.settings]
 * @param {Array<object>} [facts.loans] faits plats des prêts filtrés
 * @param {{published?: boolean, contactFormEnabled?: boolean,
 *   slug?: string}|null} [facts.teamPage]
 * @param {Array<object>|null} [facts.catalogue] disponibilité calculée par
 *   `lib/borrower-availability.js` pour une période valide (statut `active`)
 * @returns {object}
 */
function buildSpaceResponse(facts) {
  var input = facts || {};
  var status = typeof input.status === "string" ? input.status : "none";
  if (status !== "member" && status !== "active" && status !== "revoked") {
    return { status: "none", contactUrl: "" };
  }
  var team = input.team && typeof input.team === "object" ? input.team : {};
  var teamOut = {
    id: text(team.id),
    name: text(team.name),
  };
  if (status === "member") {
    return { status: "member", team: teamOut, contactUrl: "" };
  }
  var settings =
    input.settings && typeof input.settings === "object"
      ? input.settings
      : null;
  var allowReturn = !!(settings && settings.allowBorrowerReturn === true);
  var response = {
    status: status,
    team: teamOut,
    settings: { allowBorrowerReturn: allowReturn },
    loans: projectLoans(input.loans),
    contactUrl: buildContactUrl(status, input.teamPage),
  };
  if (status === "active" && Array.isArray(input.catalogue)) {
    response.catalogue = projectCatalogue(input.catalogue);
  }
  return response;
}

// CommonJS export
module.exports = {
  MESSAGES: MESSAGES,
  isTeamMember: isTeamMember,
  validatePayload: validatePayload,
  resolveStatus: resolveStatus,
  projectLoan: projectLoan,
  projectLoans: projectLoans,
  projectCatalogue: projectCatalogue,
  buildContactUrl: buildContactUrl,
  buildSpaceResponse: buildSpaceResponse,
};
