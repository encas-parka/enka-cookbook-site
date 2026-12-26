/**
 * Traçabilité des acteurs sur `materiel_loan` — logique pure, sans `$app`.
 *
 * Le hook `materiel-loan-trace.pb.js` collecte les faits (record stocké
 * frais relu DANS la transaction du hook, valeur soumise, identité de
 * session) et délègue ici :
 *   - `deriveModificationAction` : l'action du journal dérivée côté serveur
 *     de la transition constatée (snapshot stocké vs soumis, hors
 *     `modifications` et les champs système `id`/`created`/`updated`) —
 *     seul le passage du statut à `accepted` vaut `accepted`, tout autre
 *     changement métier vaut `amended`, aucun changement vaut `null`
 *     (aucune entrée). L'`action` soumise par le client ne fait jamais foi :
 *     un `accepted` fantôme devient `amended` (ou rien), un `event_reduced`
 *     client est reconstruit en l'action dérivée réelle — seul un écrivain
 *     serveur interne (la route de réduction, qui écrit hors hook de
 *     requête) pose `event_reduced`.
 *   - `mergeModifications` : journal append-only. Le tableau final est le
 *     tableau STOCKÉ, intact et dans son ordre, plus AU PLUS UNE entrée
 *     NOUVELLE (entryId absent du stocké) présentée par le client —
 *     reconstruite par le serveur : `actorId`/`actorName`/`at` forcés
 *     depuis la session et l'horloge serveur, `action` = action dérivée
 *     serveur passée par l'appelant (`null` ou inconnue → aucune entrée).
 *     L'`entryId` conservé est celui de la première entrée soumise
 *     nouvelle valide (chaîne non vide, ≤ `ENTRY_ID_MAX_LENGTH`
 *     caractères) — c'est lui qui rend un rejeu idempotent : une entrée
 *     soumise avec l'entryId d'une entrée stockée est ignorée (le stocké
 *     fait foi) : suppression, réordonnancement ou réécriture d'entrées
 *     existantes sont sans effet. Une entrée sans entryId stable est
 *     écartée (pas de clé de fusion, pas de trace).
 *   - `decideLoanClosure` : transition vers un statut terminal → tamponner
 *     (`completedAt`/`completedBy*` posés par le hook) ; déjà clos → conserver
 *     le tampon stocké tel quel (y compris vide sur l'historique) ; sortie de
 *     terminal ou prêt ouvert → effacer (aucun tampon périmé ou fabriqué ne
 *     survit à un update).
 *   - `closureFields` : mapping unique de la décision `stamp`/`keep`/`clear`
 *     vers les champs `completedAt`/`completedById`/`completedByName` —
 *     `stamp` pose l'horodatage et l'acteur de session, `keep` réarme le
 *     tampon stocké (chaîne vide s'il manque), `clear` vide les trois champs.
 *     Injecté comme fait obligatoire dans `borrower-admin.js::planAskedLoanCancel`,
 *     `borrower-loan-edit.js::decideBorrowerLoanCancel` et
 *     `decideBorrowerLoanReturn` (aucune copie locale de ce mapping).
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
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

var TERMINAL_STATUSES = [
  "completed",
  "canceled",
  "refused",
  "returned",
  "archived",
];

var SERVER_ACTIONS = ["amended", "accepted", "event_reduced"];

// Borne de l'`entryId` accepté pour une entrée nouvelle : chaîne non vide
// de 64 caractères maximum (les ids posés par le client font 15 caractères
// `[a-z0-9]` ; 64 laisse de la marge sans admettre de clé arbitraire).
var ENTRY_ID_MAX_LENGTH = 64;

// Champs métier du prêt comparés pour dériver l'action (snapshot posé par
// le hook : `getString` partout, `materiels` déjà parsé). `modifications`
// et les champs système (`id`, `created`, `updated`) sont exclus :
// `deriveModificationAction` ignore ces clés si elles sont présentes.
var BUSINESS_FIELDS = [
  "borrowerUser",
  "completedAt",
  "completedById",
  "completedByName",
  "createdBy",
  "endDate",
  "eventId",
  "eventName",
  "expectedReturnDate",
  "materiels",
  "notes",
  "ownerId",
  "ownerName",
  "responsibleId",
  "responsibleName",
  "returnNotes",
  "returnedAt",
  "startDate",
  "status",
];

/**
 * Normalise la valeur du champ JSON `modifications` : le handler la lit via
 * `lib/json-field.js` (`getString` + `JSON.parse` — `record.get()` sur un
 * champ JSON renverrait les octets bruts), cette fonction accepte le tableau
 * déjà parsé comme la chaîne JSON. `null`/absent → `[]` : les anciens
 * clients qui ne connaissent pas le champ ne perdent rien, le stocké est
 * réarmé par la fusion.
 *
 * @param {*} raw
 * @returns {Array}
 */
function parseModifications(raw) {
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
  var out = [];
  for (var i = 0; i < value.length; i++) {
    var item = value[i];
    if (item && typeof item === "object") out.push(item);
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
 * Sérialisation stable pour comparer deux snapshots : clés d'objet triées
 * (l'ordre des clés JSON ne signifie rien — le stocké PB et le soumis
 * client ne sérialisent pas pareil), ordre des tableaux significatif,
 * `null`/`undefined` ramenés à la chaîne vide (forme `getString` des
 * champs absents).
 *
 * @param {*} value
 * @returns {string}
 */
function stableStringify(value) {
  if (value === null || value === undefined) return '""';
  if (Array.isArray(value)) {
    var parts = [];
    for (var i = 0; i < value.length; i++) {
      parts.push(stableStringify(value[i]));
    }
    return "[" + parts.join(",") + "]";
  }
  if (typeof value === "object") {
    var keys = [];
    for (var key in value) keys.push(key);
    keys.sort();
    var pairs = [];
    for (var j = 0; j < keys.length; j++) {
      pairs.push(
        JSON.stringify(keys[j]) + ":" + stableStringify(value[keys[j]]),
      );
    }
    return "{" + pairs.join(",") + "}";
  }
  return JSON.stringify(value);
}

/**
 * Action de journal dérivée de la transition stocké → soumis, hors champ
 * `modifications` (et hors `id`/`created`/`updated`, jamais des changements
 * métier) :
 *   - seul changement : le statut passe à `accepted` → `"accepted"` ;
 *   - tout autre changement (dont acceptation accompagnée d'un autre
 *     champ) → `"amended"` ;
 *   - aucun changement métier → `null` : aucune entrée ne sera appendée,
 *     même si le client en soumet une.
 *
 * @param {{status: string}} stored snapshot du record stocké frais
 * @param {{status: string}} submitted snapshot du record soumis
 * @returns {"accepted"|"amended"|null}
 */
function deriveModificationAction(stored, submitted) {
  if (
    !stored ||
    !submitted ||
    typeof stored !== "object" ||
    typeof submitted !== "object"
  ) {
    return null;
  }
  var ignored = {
    modifications: true,
    id: true,
    created: true,
    updated: true,
  };
  var keys = {};
  var key;
  for (key in stored) {
    if (!ignored[key]) keys[key] = true;
  }
  for (key in submitted) {
    if (!ignored[key]) keys[key] = true;
  }
  var changed = [];
  for (key in keys) {
    if (stableStringify(stored[key]) !== stableStringify(submitted[key])) {
      changed.push(key);
    }
  }
  if (changed.length === 0) return null;
  if (
    changed.length === 1 &&
    changed[0] === "status" &&
    submitted.status === "accepted" &&
    stored.status !== "accepted"
  ) {
    return "accepted";
  }
  return "amended";
}

/**
 * @param {*} entryId
 * @returns {boolean} chaîne non vide bornée à `ENTRY_ID_MAX_LENGTH`
 */
function isValidEntryId(entryId) {
  return (
    typeof entryId === "string" &&
    entryId.length > 0 &&
    entryId.length <= ENTRY_ID_MAX_LENGTH
  );
}

/**
 * Fusion append-only du journal : le stocké intact, plus au plus UNE
 * entrée nouvelle reconstruite avec l'action DÉRIVÉE serveur
 * (`derivedAction`, calculée par l'appelant — le hook via
 * `deriveModificationAction`, la route de réduction en interne avec
 * `event_reduced`). L'`action` des entrées soumises est toujours ignorée.
 * `derivedAction` absente/`null`/hors vocabulaire → aucune entrée
 * ajoutée (fermeture par défaut : rien ne trace sans transition constatée).
 * L'`entryId` retenu est celui de la première entrée soumise nouvelle
 * valide (non invalide, absent du stocké) — la clé d'idempotence du rejeu.
 *
 * @param {*} storedRaw valeur stockée (toutes formes JSVM acceptées)
 * @param {*} submittedRaw valeur présentée par le client
 * @param {{id: string, name: string}} actor identité de session (serveur)
 * @param {string} nowIso horodatage serveur (un seul instant pour tout le lot)
 * @param {string|null} derivedAction action serveur dérivée
 * @returns {Array<{entryId: string, at: string, actorId: string,
 *   actorName: string, action: string}>}
 */
function mergeModifications(
  storedRaw,
  submittedRaw,
  actor,
  nowIso,
  derivedAction,
) {
  var stored = parseModifications(storedRaw);
  var submitted = parseModifications(submittedRaw);

  var seen = Object.create(null);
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

  if (SERVER_ACTIONS.indexOf(derivedAction) === -1) return out;

  for (i = 0; i < submitted.length; i++) {
    entry = submitted[i];
    entryId = entry ? entry.entryId : "";
    if (!isValidEntryId(entryId) || seen[entryId]) continue;
    out.push({
      entryId: entryId,
      at: nowIso,
      actorId: actor && actor.id ? actor.id : "",
      actorName: actor && actor.name ? actor.name : "",
      action: derivedAction,
    });
    break;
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

/**
 * Champs de tampon de clôture `{completedAt, completedById, completedByName}`
 * pour une décision `decideLoanClosure` :
 *   - `stamp` : horodatage serveur et acteur de session ;
 *   - `keep` : tampon stocké réarmé tel quel (chaîne vide si absent) ;
 *   - `clear` (ou toute autre valeur) : les trois champs vidés.
 *
 * @param {"stamp"|"keep"|"clear"} closure
 * @param {{loan?: object, actor?: {id?: string, name?: string},
 *   nowIso?: string}} input
 * @returns {{completedAt: string, completedById: string,
 *   completedByName: string}}
 */
function closureFields(closure, input) {
  var facts = input || {};
  var loan = facts.loan && typeof facts.loan === "object" ? facts.loan : {};
  var actor = facts.actor && typeof facts.actor === "object" ? facts.actor : {};
  if (closure === "stamp") {
    return {
      completedAt: typeof facts.nowIso === "string" ? facts.nowIso : "",
      completedById: typeof actor.id === "string" ? actor.id : "",
      completedByName: typeof actor.name === "string" ? actor.name : "",
    };
  }
  if (closure === "keep") {
    return {
      completedAt: typeof loan.completedAt === "string" ? loan.completedAt : "",
      completedById:
        typeof loan.completedById === "string" ? loan.completedById : "",
      completedByName:
        typeof loan.completedByName === "string" ? loan.completedByName : "",
    };
  }
  return { completedAt: "", completedById: "", completedByName: "" };
}

// CommonJS export
module.exports = {
  TERMINAL_STATUSES: TERMINAL_STATUSES,
  SERVER_ACTIONS: SERVER_ACTIONS,
  ENTRY_ID_MAX_LENGTH: ENTRY_ID_MAX_LENGTH,
  BUSINESS_FIELDS: BUSINESS_FIELDS,
  parseModifications: parseModifications,
  isTerminalStatus: isTerminalStatus,
  referenceIdentity: referenceIdentity,
  deriveModificationAction: deriveModificationAction,
  isValidEntryId: isValidEntryId,
  mergeModifications: mergeModifications,
  decideLoanClosure: decideLoanClosure,
  closureFields: closureFields,
};
