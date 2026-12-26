/**
 * Planificateur pur de projection `event_materiel` d'un prêt (allocation par
 * matériel + header de besoin), sans `$app` ni état : les handlers collectent
 * les faits frais et appliquent le plan dans leur transaction.
 *
 * Contrat d'entrée `planProjection(input)` :
 *   - `mode` : "upsert" | "reduce" | "remove" ;
 *   - `rows` : toutes les lignes `event_materiel` de l'événement cible
 *     (modes `upsert`/`reduce`) ou des événements du périmètre (mode `remove`);
 *   - `loan` (modes `upsert`/`reduce`) : faits frais du prêt
 *     `{ id, status, eventId, ownerName, responsibleName }` ;
 *   - `actorId` (ou `loan.actorId`) : acteur posé en `createdBy` des lignes
 *     créées ;
 *   - `materiels` (mode `upsert`) : items du prêt
 *     `[{ materielId, materielName, quantity }]` ;
 *   - `catalogue` (mode `upsert`) : matériel de l'équipe propriétaire
 *     `[{ id, name, type, location, quantity, repairQuantity }]` ;
 *   - `targets` (mode `reduce`) : `[{ materielId, quantity }]` ;
 *   - `loanIds` (mode `remove`) : ids de prêts à retirer.
 *
 * Sortie `{ creates, updates, deleteIds }` :
 *   - `creates` : lignes complètes à créer (ids dérivés déterministes) ;
 *   - `updates` : `[{ id, fields }]` (seuls les champs modifiés) ;
 *   - `deleteIds` : ids à supprimer.
 * Pure, déterministe et indépendante de l'ordre des lignes. Propriété de
 * l'invariant : `docs/adr/0033` (projection `event_materiel` écrite
 * exclusivement côté serveur).
 *
 * Règles portées :
 *   - statut d'allocation dérivé du statut du prêt (jamais `to_find`) :
 *     `asked`/vide → `to_check` ; `accepted` → `confirmed` ;
 *     `completed`/`returned`/`archived` → `confirmed` ; `canceled`/`refused`
 *     → lignes retirées ;
 *   - sur une allocation existante, seuls `quantity` et `status` sont mis à
 *     jour : `who`, `where` et `notes` restent ceux de la ligne ;
 *   - header auto-créé (porteur d'un `loanId`) : supprimé dès qu'il n'a plus
 *     aucune allocation ; encore référencé, il est conservé tel quel avec son
 *     `loanId` inchangé ; header manuel (`loanId` vide) jamais supprimé ;
 *     chaque plan balaie en plus les headers auto-créés vides de `rows` ;
 *   - appariement de header déterministe : score (exact 100, inclusion 80/70,
 *     recouvrement de mots 60, seuil 50) puis départage par `id` croissant ;
 *     le pool inclut les headers créés dans le même plan.
 */

const PB_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const HEADER_MATCH_THRESHOLD = 50;
const CONFIRMED_STATUSES = ["accepted", "completed", "returned", "archived"];

/**
 * Id PocketBase déterministe (15 caractères `[a-z0-9]`), FNV-1a double —
 * miroir exact de `svelte-app/src/lib/utils/pb-id.ts::derivePbId`. Même clé →
 * même id : un rejeu réécrit la même ligne au lieu d'en créer une seconde.
 *
 * @param {string} key
 * @returns {string}
 */
function derivePbId(key) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x85ebca6b) >>> 0;
  }
  let id = "";
  for (let i = 0; i < 15; i++) {
    a = Math.imul(a ^ (i + 0x9e37), 0x01000193) >>> 0;
    b = Math.imul(b ^ a, 0xc2b2ae35) >>> 0;
    id += PB_ID_ALPHABET[((a ^ b) >>> 0) % PB_ID_ALPHABET.length];
  }
  return id;
}

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .trim();
}

/**
 * Statut d'allocation dérivé du statut du prêt.
 *
 * @param {string} loanStatus
 * @returns {string|null} `to_check`, `confirmed`, ou `null` quand la
 *   projection doit être retirée (`canceled`/`refused`, statut inconnu)
 */
function deriveAllocationStatus(loanStatus) {
  const status = loanStatus || "";
  if (status === "" || status === "asked") return "to_check";
  if (CONFIRMED_STATUSES.indexOf(status) !== -1) return "confirmed";
  return null;
}

/**
 * Score d'appariement d'un nom de matériel contre un nom de header — même
 * barème que le sélecteur de header côté client : exact 100, inclusion du
 * nom dans le header 80, inclusion inverse 70, recouvrement de mots 60, seuil
 * 50.
 *
 * @param {string} name
 * @param {string} headerName
 * @returns {number}
 */
function scoreHeaderName(name, headerName) {
  const normalizedSearch = normalizeName(name);
  const normalizedHeader = normalizeName(headerName);
  if (!normalizedHeader) return 0;
  if (normalizedHeader === normalizedSearch) return 100;
  if (normalizedHeader.includes(normalizedSearch)) return 80;
  if (normalizedSearch.includes(normalizedHeader)) return 70;
  const searchWords = normalizedSearch.split(/\s+/);
  const headerWords = normalizedHeader.split(/\s+/);
  const overlap = searchWords.filter((word) =>
    headerWords.some((hw) => hw.includes(word) || word.includes(hw)),
  );
  return (
    (overlap.length / Math.max(searchWords.length, headerWords.length)) * 60
  );
}

/**
 * Meilleur header d'accueil pour un nom (score ≥ 50), départagé par `id`
 * croissant : l'ordre de `headers` ne change jamais le gagnant.
 *
 * @param {string} name
 * @param {Array<Object>} headers
 * @returns {Object|null}
 */
function matchHeaderByName(name, headers) {
  let best = null;
  let bestScore = 0;
  for (const header of headers) {
    if (!header) continue;
    const score = scoreHeaderName(name, header.name);
    if (score < HEADER_MATCH_THRESHOLD) continue;
    if (
      score > bestScore ||
      (score === bestScore && best && String(header.id) < String(best.id))
    ) {
      best = header;
      bestScore = score;
    }
  }
  return best;
}

function sortRowsById(rows) {
  return rows.slice().sort((left, right) => {
    const a = String((left && left.id) || "");
    const b = String((right && right.id) || "");
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });
}

function isAllocation(row) {
  return Boolean(row) && Boolean(row.groupId);
}

function isAutoHeader(row) {
  return Boolean(row) && !row.groupId && Boolean(row.loanId);
}

function collectReferencedHeaders(rows, deletedSet, creates) {
  const referenced = {};
  for (const row of rows) {
    if (!isAllocation(row)) continue;
    if (deletedSet[row.id]) continue;
    referenced[row.groupId] = true;
  }
  for (const created of creates) {
    if (isAllocation(created)) referenced[created.groupId] = true;
  }
  return referenced;
}

/**
 * Supprime les headers auto-créés devenus vides après application des
 * suppressions planifiées ; un header encore référencé reste tel quel.
 */
function sweepEmptyAutoHeaders(rows, deletedSet, creates) {
  const referenced = collectReferencedHeaders(rows, deletedSet, creates);
  for (const row of sortRowsById(rows)) {
    if (!isAutoHeader(row)) continue;
    if (deletedSet[row.id] || referenced[row.id]) continue;
    deletedSet[row.id] = true;
  }
}

function indexCatalogue(catalogue) {
  const byId = {};
  if (Array.isArray(catalogue)) {
    for (const entry of catalogue) {
      if (entry && entry.id) byId[entry.id] = entry;
    }
  }
  return byId;
}

function buildResult(creates, plannedUpdates, deletedSet) {
  const updates = Object.keys(plannedUpdates)
    .sort()
    .map((id) => ({ id, fields: plannedUpdates[id] }));
  const deleteIds = Object.keys(deletedSet).sort();
  return { creates, updates, deleteIds };
}

function planRemove(input) {
  const rows = Array.isArray(input.rows) ? input.rows : [];
  const loanIdSet = {};
  const loanIds = Array.isArray(input.loanIds) ? input.loanIds : [];
  for (const loanId of loanIds) {
    if (loanId) loanIdSet[String(loanId)] = true;
  }
  const deletedSet = {};
  for (const row of rows) {
    if (!isAllocation(row)) continue;
    if (row.loanId && loanIdSet[row.loanId]) deletedSet[row.id] = true;
  }
  sweepEmptyAutoHeaders(rows, deletedSet, []);
  return buildResult([], {}, deletedSet);
}

function planReduce(input) {
  const loan = input.loan || {};
  const loanId = String(loan.id || "");
  const eventId = String(loan.eventId || "");
  const rows = Array.isArray(input.rows) ? input.rows : [];
  if (!loanId) return buildResult([], {}, {});
  const status = deriveAllocationStatus(loan.status);
  if (status === null) {
    return planRemove({ rows: rows, loanIds: [loanId] });
  }

  const targets = Array.isArray(input.targets) ? input.targets : [];
  const allocationByMaterielId = {};
  for (const row of sortRowsById(rows)) {
    if (!isAllocation(row) || row.loanId !== loanId) continue;
    if (eventId && row.eventId && row.eventId !== eventId) continue;
    if (!row.sourceMaterielId) continue;
    if (!allocationByMaterielId[row.sourceMaterielId]) {
      allocationByMaterielId[row.sourceMaterielId] = row;
    }
  }

  const plannedUpdates = {};
  const deletedSet = {};
  for (const target of targets) {
    if (!target) continue;
    const materielId = String(target.materielId || "");
    if (!materielId) continue;
    const allocation = allocationByMaterielId[materielId];
    if (!allocation) continue;
    const quantity = Number(target.quantity);
    if (quantity === 0) {
      deletedSet[allocation.id] = true;
      continue;
    }
    const fields = {};
    if (allocation.quantity !== quantity) fields.quantity = quantity;
    if (allocation.status !== status) fields.status = status;
    if (Object.keys(fields).length > 0) {
      plannedUpdates[allocation.id] = fields;
    }
  }

  sweepEmptyAutoHeaders(rows, deletedSet, []);
  return buildResult([], plannedUpdates, deletedSet);
}

function planUpsert(input) {
  const loan = input.loan || {};
  const loanId = String(loan.id || "");
  const eventId = String(loan.eventId || "");
  const rows = Array.isArray(input.rows) ? input.rows : [];
  if (!loanId) return buildResult([], {}, {});
  const status = deriveAllocationStatus(loan.status);
  if (!eventId || status === null) {
    return planRemove({ rows: rows, loanIds: [loanId] });
  }

  const actorId = String(input.actorId || loan.actorId || "");
  const materiels = Array.isArray(input.materiels) ? input.materiels : [];
  const catalogueById = indexCatalogue(input.catalogue);

  const creates = [];
  const plannedUpdates = {};
  const deletedSet = {};
  const plannedHeadersByName = {};
  const headersPool = [];
  for (const row of rows) {
    if (isAllocation(row)) continue;
    if (eventId && row.eventId && row.eventId !== eventId) continue;
    headersPool.push(row);
  }

  const existingByMaterielId = {};
  for (const row of sortRowsById(rows)) {
    if (!isAllocation(row) || row.loanId !== loanId) continue;
    if (eventId && row.eventId && row.eventId !== eventId) {
      // Allocation restante hors de l'événement cible (changement
      // d'événement) : retirée.
      deletedSet[row.id] = true;
      continue;
    }
    if (!row.sourceMaterielId) continue;
    if (!existingByMaterielId[row.sourceMaterielId]) {
      existingByMaterielId[row.sourceMaterielId] = row;
    }
  }

  const processedMaterielIds = {};
  for (const item of materiels) {
    if (!item) continue;
    const materielId = String(item.materielId || "");
    if (!materielId || processedMaterielIds[materielId]) continue;
    processedMaterielIds[materielId] = true;

    const existing = existingByMaterielId[materielId];
    if (existing) {
      const fields = {};
      if (existing.quantity !== item.quantity) fields.quantity = item.quantity;
      if (existing.status !== status) fields.status = status;
      if (Object.keys(fields).length > 0) plannedUpdates[existing.id] = fields;
      continue;
    }

    const source = catalogueById[materielId] || {};
    const type = source.type || "other";
    const where = source.location || null;
    const materielName = item.materielName || source.name || "";
    const normalizedName = normalizeName(materielName);

    let header = plannedHeadersByName[normalizedName] || null;
    if (!header) header = matchHeaderByName(materielName, headersPool);
    if (!header) {
      header = {
        id: derivePbId(`loan-header:${loanId}:${normalizedName}`),
        eventId: eventId,
        name: materielName,
        quantity: item.quantity,
        type: type,
        status: "to_find",
        groupId: null,
        specs: null,
        deleted: false,
        who: null,
        where: null,
        fromTeamName: null,
        sourceMaterielId: null,
        loanId: loanId,
        notes: null,
        createdBy: actorId,
      };
      creates.push(header);
      headersPool.push(header);
      plannedHeadersByName[normalizedName] = header;
    }

    creates.push({
      id: derivePbId(`loan-allocation:${loanId}:${materielId}`),
      eventId: eventId,
      name: materielName,
      quantity: item.quantity,
      type: type,
      status: status,
      groupId: header.id,
      specs: null,
      deleted: false,
      who: loan.responsibleName || "",
      where: where,
      fromTeamName: loan.ownerName || "",
      sourceMaterielId: materielId,
      loanId: loanId,
      notes: null,
      createdBy: actorId,
    });
  }

  for (const materielId of Object.keys(existingByMaterielId)) {
    if (processedMaterielIds[materielId]) continue;
    deletedSet[existingByMaterielId[materielId].id] = true;
  }

  sweepEmptyAutoHeaders(rows, deletedSet, creates);
  return buildResult(creates, plannedUpdates, deletedSet);
}

/**
 * @param {Object} input
 * @returns {{creates: Array<Object>, updates: Array<{id: string,
 *   fields: Object}>, deleteIds: string[]}}
 */
function planProjection(input) {
  const options = input || {};
  if (options.mode === "remove") return planRemove(options);
  if (options.mode === "reduce") return planReduce(options);
  return planUpsert(options);
}

module.exports = {
  derivePbId: derivePbId,
  scoreHeaderName: scoreHeaderName,
  matchHeaderByName: matchHeaderByName,
  planProjection: planProjection,
};
