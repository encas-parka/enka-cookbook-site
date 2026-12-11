/**
 * Traçabilité des acteurs sur `materiel_loan` — logique pure, sans `$app`.
 *
 * Le hook `materiel-loan-trace.pb.js` collecte les faits (record stocké
 * frais, valeur soumise, identité de session) et délègue ici :
 *   - `mergeModifications` : journal append-only. Le tableau final est le
 *     tableau STOCKÉ, intact et dans son ordre, plus les entrées NOUVELLES
 *     (entryId absent du stocké) présentées par le client — reconstruites
 *     par le serveur : `actorId`/`actorName`/`at` forcés depuis la session
 *     et l'horloge serveur, `action` validée contre le vocabulaire connu
 *     (repli `amended`). Une entrée soumise avec l'entryId d'une entrée
 *     stockée est ignorée (le stocké fait foi) : suppression, réordonnancement
 *     ou réécriture d'entrées existantes sont sans effet. Une entrée sans
 *     entryId stable est écartée (pas de clé de fusion, pas de trace).
 *   - `decideLoanClosure` : transition vers un statut terminal → tamponner
 *     (`completedAt`/`completedBy*` posés par le hook) ; déjà clos → conserver
 *     le tampon stocké tel quel (y compris vide sur l'historique) ; sortie de
 *     terminal ou prêt ouvert → effacer (aucun tampon périmé ou fabriqué ne
 *     survit à un update).
 *   - `referenceIdentity` : l'identité de référence du prêt
 *     (`responsibleId`, sinon `borrowerUser`, sinon `createdBy`). Le client
 *     ne journalise que les modifications d'un acteur différent ; le serveur
 *     ne filtre pas sur ce critère (il reconstruit toute entrée nouvelle) —
 *     l'affichage exclut la référence.
 *
 * Statuts terminaux : `completed`, `canceled`, `refused` sont les seuls
 * transitions que le client produit (retour complété, refus, annulation).
 * `returned` et `archived` sont des statuts historiques lus par la phase
 * « Retourné » (aucun écrivain actuel ne les pose) mais terminaux au sens du
 * cycle de vie : le hook les tamponne aussi, pour qu'un ancien client ou une
 * édition admin ne produise pas une clôture sans tampon.
 *
 * Chargé par `require(__hooks + "/lib/materiel-loan-trace.js")` DANS le
 * handler : les handlers JSVM sont sérialisés puis rejoués isolément.
 * Sans état mutable (registre CommonJS partagé entre les runtimes).
 *
 * ES5 (var, pas d'arrow) : contrainte JSVM.
 */

var TERMINAL_STATUSES = [
  "completed",
  "canceled",
  "refused",
  "returned",
  "archived",
];

var KNOWN_ACTIONS = ["amended", "accepted", "event_reduced"];

/**
 * Le champ JSON `modifications` arrive du JSVM sous trois formes selon le
 * runtime : tableau d'objets, chaîne JSON, ou tableau d'octets
 * (`types.JSONRaw` exposé en `[]uint8` par goja — même piège que
 * `materiels`, mesuré sur PB 0.37.x). `null`/absent → `[]` : les anciens
 * clients qui ne connaissent pas le champ ne perdent rien, le stocké est
 * réarmé par la fusion.
 *
 * @param {*} raw
 * @returns {Array}
 */
function parseModifications(raw) {
  var value = raw;
  if (isByteArray(value)) value = decodeBytes(value);
  if (typeof value === "string") {
    if (!value) return [];
    try {
      value = JSON.parse(value);
    } catch (err) {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  var out = [];
  for (var i = 0; i < value.length; i++) {
    var item = value[i];
    if (item && typeof item === "object") out.push(item);
  }
  return out;
}

/**
 * @param {*} value
 * @returns {boolean}
 */
function isByteArray(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (var i = 0; i < value.length; i++) {
    if (typeof value[i] !== "number" || value[i] < 0 || value[i] > 255) {
      return false;
    }
  }
  return true;
}

/**
 * @param {Array<number>} bytes
 * @returns {string}
 */
function decodeBytes(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * @param {string} status
 * @returns {boolean}
 */
function isTerminalStatus(status) {
  return TERMINAL_STATUSES.indexOf(status) !== -1;
}

/**
 * Identité de référence du prêt, ou `null` si tout est absent (donnée
 * historique incomplète : aucune attribution par défaut).
 *
 * @param {object} loan { responsibleId, borrowerUser, createdBy }
 * @returns {string|null}
 */
function referenceIdentity(loan) {
  if (!loan) return null;
  return loan.responsibleId || loan.borrowerUser || loan.createdBy || null;
}

/**
 * @param {*} action
 * @returns {string} l'action si elle appartient au vocabulaire, sinon `amended`
 */
function knownAction(action) {
  return KNOWN_ACTIONS.indexOf(action) !== -1 ? action : "amended";
}

/**
 * Fusion append-only du journal.
 *
 * @param {*} storedRaw valeur stockée (toutes formes JSVM acceptées)
 * @param {*} submittedRaw valeur présentée par le client
 * @param {{id: string, name: string}} actor identité de session (serveur)
 * @param {string} nowIso horodatage serveur (un seul instant pour tout le lot)
 * @returns {Array<{entryId: string, at: string, actorId: string,
 *   actorName: string, action: string}>}
 */
function mergeModifications(storedRaw, submittedRaw, actor, nowIso) {
  var stored = parseModifications(storedRaw);
  var submitted = parseModifications(submittedRaw);

  var seen = {};
  var out = [];
  var i;
  var entry;
  var entryId;
  for (i = 0; i < stored.length; i++) {
    entry = stored[i];
    out.push(entry);
    if (entry && typeof entry.entryId === "string" && entry.entryId) {
      seen[entry.entryId] = true;
    }
  }

  for (i = 0; i < submitted.length; i++) {
    entry = submitted[i];
    entryId = entry && typeof entry.entryId === "string" ? entry.entryId : "";
    if (!entryId || seen[entryId]) continue;
    seen[entryId] = true;
    out.push({
      entryId: entryId,
      at: nowIso,
      actorId: actor && actor.id ? actor.id : "",
      actorName: actor && actor.name ? actor.name : "",
      action: knownAction(entry.action),
    });
  }
  return out;
}

/**
 * Décision de tampon de clôture pour un update.
 *
 * @param {{storedStatus: string, requestedStatus: string}} input
 * @returns {"stamp"|"keep"|"clear"}
 *   - `stamp` : transition vers un terminal depuis un non-terminal ;
 *   - `keep` : déjà clos (terminal → terminal) — le tampon stocké est
 *     réarmé tel quel, jamais réattribué à l'éditeur courant, et un prêt
 *     historique sans tampon le reste (abstention) ;
 *   - `clear` : prêt ouvert ou réouverture manuelle — aucun tampon ne doit
 *     subsister, ni celui stocké ni un éventuel tampon client fabriqué.
 */
function decideLoanClosure(input) {
  var storedTerminal = isTerminalStatus(input && input.storedStatus);
  var requestedTerminal = isTerminalStatus(input && input.requestedStatus);
  if (requestedTerminal && !storedTerminal) return "stamp";
  if (requestedTerminal && storedTerminal) return "keep";
  return "clear";
}

// CommonJS export
module.exports = {
  TERMINAL_STATUSES: TERMINAL_STATUSES,
  KNOWN_ACTIONS: KNOWN_ACTIONS,
  parseModifications: parseModifications,
  isTerminalStatus: isTerminalStatus,
  referenceIdentity: referenceIdentity,
  knownAction: knownAction,
  mergeModifications: mergeModifications,
  decideLoanClosure: decideLoanClosure,
};
