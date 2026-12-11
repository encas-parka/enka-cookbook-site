/**
 * Campagnes d'emails — sélection d'audience, lots, rejeu et traçabilité.
 *
 * Module pur : ni `$app`, ni `$os`, ni mailer réel. Il reçoit ses dépendances
 * (`users`, `mailer`, `campaign`) et se rejoue sous Vitest avec des fakes.
 * Appelé par `mailings.pb.js` DANS le handler (les helpers JSVM sont chargés
 * par `require()`). Style local conservé par cohérence (goja accepte
 * l'ES2020 courant).
 *
 * Contrats (`docs/pocketbase-flux-metier.md` § Campagnes d'emails) :
 *   - audience « all » ou union des `users.groupes` demandés, dédupliquée par
 *     email (insensible à la casse) ;
 *   - comptes sans email et comptes `mailingOptOut = true` exclus ; une
 *     audience résolue vide ne produit aucun email et le dit
 *     (`lastError = "Audience vide"`, transition consommée) ;
 *   - un seul envoi par transition explicite : `status = "sending"` et
 *     `dispatched = false`. Le hook réécrit la campagne avec `dispatched =
 *     true`, donc ni la réécriture ni une re-sauvegarde ne redéclenchent ;
 *   - lots de `batchSize` (50 par défaut, plafonné à 1000) via
 *     `mailer.sendBatch` ; un lot en échec n'empêche pas les suivants ;
 *   - la campagne garde l'audience résolue et l'issue par destinataire ;
 *     un rejeu (`dispatched` remis à false avec `status = "sending"`) ne
 *     renvoie qu'aux destinataires en échec, les succès étant conservés.
 */

var DEFAULT_BATCH_SIZE = 50;
var MAX_BATCH_SIZE = 1000;

function readString(record, name) {
  if (!record) return "";
  var value =
    typeof record.getString === "function"
      ? record.getString(name)
      : record[name];
  return value === undefined || value === null ? "" : String(value);
}

function readBool(record, name) {
  if (!record) return false;
  if (typeof record.getBool === "function")
    return record.getBool(name) === true;
  return record[name] === true;
}

function readArray(record, name) {
  if (!record) return [];
  var value =
    typeof record.get === "function" ? record.get(name) : record[name];
  if (value === undefined || value === null || value === "") return [];
  if (Array.isArray(value)) {
    var out = [];
    for (var i = 0; i < value.length; i++) out.push(String(value[i]));
    return out;
  }
  return [String(value)];
}

function readResults(record, name) {
  if (!record) return [];
  var value =
    typeof record.getString === "function"
      ? record.getString(name)
      : record[name];
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "object") return [];
  try {
    var parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function normalizeUser(user) {
  return {
    id: readString(user, "id"),
    email: readString(user, "email").trim(),
    groupes: readArray(user, "groupes"),
    mailingOptOut: readBool(user, "mailingOptOut"),
  };
}

function intersects(a, b) {
  for (var i = 0; i < a.length; i++) {
    for (var j = 0; j < b.length; j++) {
      if (a[i] === b[j]) return true;
    }
  }
  return false;
}

/**
 * Audience résolue : union des groupes, dédupliquée par email, opt-out et
 * comptes sans email exclus. L'ordre d'entrée est conservé (le hook lit les
 * users triés par email).
 *
 * @param {*} campaign
 * @param {Array<*>} users
 * @returns {Array<{userId: string, email: string}>}
 */
function resolveAudience(campaign, users) {
  var all = readString(campaign, "audience") === "all";
  var wanted = readArray(campaign, "groups");
  var seen = {};
  var out = [];
  var list = users || [];

  for (var i = 0; i < list.length; i++) {
    var user = normalizeUser(list[i]);
    if (!user.email || user.mailingOptOut) continue;
    if (!all) {
      if (!wanted.length || !intersects(user.groupes, wanted)) continue;
    }
    var key = user.email.toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    out.push({ userId: user.id, email: user.email });
  }
  return out;
}

/**
 * Vrai seulement sur la transition explicite. Le hook pose `dispatched` à
 * true avec son propre update : ni cette réécriture ni une re-sauvegarde ne
 * repassent ici. Un rejeu repasse `dispatched` à false avec `sending`.
 *
 * @param {*} campaign
 * @returns {boolean}
 */
function shouldDispatch(campaign) {
  return (
    readString(campaign, "status") === "sending" &&
    readBool(campaign, "dispatched") !== true
  );
}

/**
 * @param {Array<{userId: string, email: string}>} audience
 * @param {Array<{email: string, ok: boolean}>} prior
 * @returns {Array<{userId: string, email: string}>}
 */
function selectPending(audience, prior) {
  if (!prior || !prior.length) return audience.slice();
  var failed = {};
  for (var i = 0; i < prior.length; i++) {
    if (!prior[i] || prior[i].ok) continue;
    failed[String(prior[i].email || "").toLowerCase()] = true;
  }
  var out = [];
  for (var j = 0; j < audience.length; j++) {
    if (failed[audience[j].email.toLowerCase()]) out.push(audience[j]);
  }
  return out;
}

/**
 * @param {Array<*>} items
 * @param {number} size
 * @returns {Array<Array<*>>}
 */
function chunk(items, size) {
  var out = [];
  for (var i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Issue finale par destinataire : les succès antérieurs sont conservés, les
 * échecs remplacés par le résultat du rejeu. Un destinataire résolu sans
 * résultat est marqué en échec (fail-closed).
 *
 * @param {Array<{userId: string, email: string}>} audience
 * @param {Array<*>} prior
 * @param {Array<*>} fresh
 * @returns {Array<*>}
 */
function buildResults(audience, prior, fresh) {
  var byEmail = {};
  var i;
  for (i = 0; i < (prior || []).length; i++) {
    var old = prior[i];
    if (!old || !old.email) continue;
    byEmail[String(old.email).toLowerCase()] = old;
  }
  for (i = 0; i < (fresh || []).length; i++) {
    var cur = fresh[i];
    if (!cur || !cur.email) continue;
    byEmail[String(cur.email).toLowerCase()] = cur;
  }
  var results = [];
  for (i = 0; i < audience.length; i++) {
    var entry = audience[i];
    var result = byEmail[entry.email.toLowerCase()];
    results.push({
      userId: entry.userId,
      email: entry.email,
      ok: !!(result && result.ok),
      error: result && result.error ? String(result.error) : undefined,
    });
  }
  return results;
}

/**
 * Orchestre un envoi. Ne touche pas à la base : retourne les champs à
 * persister (`audience`, `results`, `status`, `dispatched`, …) que le hook
 * écrit sur la campagne.
 *
 * @param {{
 *   enabled?: boolean, campaign?: *, users?: Array<*>, mailer?: *,
 *   batchSize?: number, now?: string,
 * }} options
 * @returns {{
 *   enabled: boolean, dispatched: boolean, status: string,
 *   audience: Array<*>, results: Array<*>, batches: number,
 *   emails: number, sent: number, failed: number, skipped: number,
 *   lastError: string, now: string,
 * }}
 */
function runMailing(options) {
  var opts = options || {};
  var campaign = opts.campaign || {};
  var prior = readResults(campaign, "results");
  var now = opts.now || new Date().toISOString();
  var summary = {
    enabled: opts.enabled === true,
    dispatched: false,
    status: readString(campaign, "status") || "draft",
    audience: [],
    results: prior.slice(),
    batches: 0,
    emails: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    lastError: readString(campaign, "lastError"),
    now: now,
  };

  if (!summary.enabled) return summary;
  if (!shouldDispatch(campaign)) return summary;

  var audience = resolveAudience(campaign, opts.users);
  var wantedGroups = readArray(campaign, "groups");
  var invalid =
    readString(campaign, "audience") !== "all" && !wantedGroups.length
      ? "Audience groupes vide"
      : !readString(campaign, "subject")
        ? "Sujet manquant"
        : !readString(campaign, "bodyHtml")
          ? "Corps HTML manquant"
          : "";

  if (invalid) {
    summary.status = "failed";
    summary.lastError = invalid;
    summary.dispatched = true;
    return summary;
  }

  // Audience résolue nulle (aucun compte avec email, tous en opt-out, ou
  // aucun compte dans les groupes demandés) : rien à envoyer, mais un `failed`
  // muet serait illisible dans la console. La transition reste consommée.
  if (!audience.length) {
    summary.audience = [];
    summary.results = [];
    summary.status = "failed";
    summary.lastError = "Audience vide";
    summary.dispatched = true;
    return summary;
  }

  if (!opts.mailer || typeof opts.mailer.sendBatch !== "function") {
    summary.status = "failed";
    summary.lastError = "Mailer indisponible";
    summary.dispatched = true;
    return summary;
  }

  var pending = selectPending(audience, prior);
  var size = opts.batchSize || DEFAULT_BATCH_SIZE;
  size = Math.max(1, Math.min(size, MAX_BATCH_SIZE));
  var batches = chunk(pending, size);
  var fresh = [];
  var errors = [];

  for (var b = 0; b < batches.length; b++) {
    var batch = batches[b];
    var emails = [];
    for (var e = 0; e < batch.length; e++) {
      emails.push({
        to: batch[e].email,
        subject: readString(campaign, "subject"),
        html: readString(campaign, "bodyHtml"),
      });
    }
    var result;
    try {
      result = opts.mailer.sendBatch(emails, "mailings");
    } catch (err) {
      // Un lot en échec ne doit pas empêcher les lots suivants.
      result = [];
      errors.push(String(err));
      for (var x = 0; x < batch.length; x++) {
        result.push({ to: batch[x].email, ok: false, error: String(err) });
      }
    }
    if (!Array.isArray(result)) {
      errors.push("Résultat de lot illisible");
      result = [];
    }
    for (var r = 0; r < result.length; r++) {
      var item = result[r] || {};
      fresh.push({
        userId: batch[r] ? batch[r].userId : "",
        email: item.to || (batch[r] ? batch[r].email : ""),
        ok: item.ok === true,
        error: item.error ? String(item.error) : undefined,
      });
    }
    summary.batches++;
    summary.emails += emails.length;
  }

  summary.audience = audience;
  summary.results = buildResults(audience, prior, fresh);
  summary.skipped = audience.length - pending.length;
  for (var k = 0; k < summary.results.length; k++) {
    if (summary.results[k].ok) summary.sent++;
    else summary.failed++;
  }
  summary.status =
    audience.length > 0 && summary.failed === 0 ? "sent" : "failed";
  summary.lastError = errors.length ? errors.join(" | ") : "";
  summary.dispatched = true;
  return summary;
}

// CommonJS export
module.exports = {
  DEFAULT_BATCH_SIZE: DEFAULT_BATCH_SIZE,
  MAX_BATCH_SIZE: MAX_BATCH_SIZE,
  resolveAudience: resolveAudience,
  shouldDispatch: shouldDispatch,
  selectPending: selectPending,
  chunk: chunk,
  buildResults: buildResults,
  runMailing: runMailing,
};
