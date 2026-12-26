/**
 * Espace emprunteur — adhésion par Lien emprunteur, état/projection de
 * l'espace d'une équipe et dépôt de la Demande d'emprunt, accès PocketBase
 * direct (hors moteur de sync).
 *
 * Les collections emprunteur et `materiel_loan` côté espace emprunteur ne
 * passent ni par le registre de sync ni par Dexie : les lectures, le geste
 * d'adhésion et le dépôt de la Demande d'emprunt passent par les routes
 * serveur `POST /api/enka/borrower-join` et `POST /api/enka/borrower-space`,
 * ou l'endpoint collection `materiel_loan` (création `asked` tranchée par le
 * hook serveur — jamais le store de sync des membres). Le jeton du lien est
 * secret et n'est jamais résolu côté client ; le filtrage des prêts, la
 * projection minimale (`{id, status, dates, événement lié, materiels réduits,
 * notes, clôture, modifications sans actorId}`), le choix des événements
 * liables (`events`, statut `active` seulement) et le calcul de disponibilité
 * du catalogue sont faits côté serveur, la normalisation ici est défensive et
 * ne réintroduit aucun champ écarté.
 */

import { pb } from "$lib/db-sync/pb-sync";
import { statusOf } from "$lib/utils/sync-error-messages";
import { todayInputDate } from "$lib/utils/date-helpers";
import { MaterielLoanStatusOptions } from "$lib/types/pb-generated";

// ===========================================================================
//  TYPES ET CONSTANTES
// ===========================================================================

export const BORROWER_JOIN_ROUTE = "/api/enka/borrower-join";
export const BORROWER_SPACE_ROUTE = "/api/enka/borrower-space";
export const BORROWER_LOAN_UPDATE_ROUTE = "/api/enka/borrower-loan-update";
export const BORROWER_LOAN_CANCEL_ROUTE = "/api/enka/borrower-loan-cancel";
export const BORROWER_LOAN_RETURN_ROUTE = "/api/enka/borrower-loan-return";
export const BORROWER_LOAN_COLLECTION = "materiel_loan";

/** Borne de note des formulaires emprunteur (points de code, comme le serveur). */
export const NOTES_MAX_LENGTH = 500;

export type BorrowerJoinResult =
  | "invalid_token"
  | "link_disabled"
  | "already_member"
  | "revoked"
  | "already_borrower"
  | "joined";

const JOIN_RESULTS: readonly BorrowerJoinResult[] = [
  "invalid_token",
  "link_disabled",
  "already_member",
  "revoked",
  "already_borrower",
  "joined",
];

export interface BorrowerJoinResponse {
  result: BorrowerJoinResult;
  /** Présents dès que le jeton résout une équipe ; absents pour invalid_token. */
  teamId?: string;
  teamName?: string;
}

export type BorrowerSpaceStatus = "member" | "active" | "revoked" | "none";

const SPACE_STATUSES: readonly BorrowerSpaceStatus[] = [
  "member",
  "active",
  "revoked",
  "none",
];

export interface BorrowerSpaceTeam {
  id: string;
  name: string;
}

export interface BorrowerSpaceSettings {
  allowBorrowerReturn: boolean;
}

/** Événement liables de l'Espace emprunteur (statut `active` seulement). */
export interface BorrowerSpaceEvent {
  id: string;
  name: string;
  dateStart: string;
  dateEnd: string;
}

export interface BorrowerSpaceMateriel {
  materielId: string;
  materielName: string;
  quantity: number;
  lostQuantity: number;
  brokenQuantity: number;
}

export interface BorrowerSpaceModification {
  at: string;
  actorName: string;
  action: string;
}

export interface BorrowerSpaceLoan {
  id: string;
  /**
   * Statut PocketBase de l'union `materiel_loan.status`, ou `""` quand la
   * valeur est absente ou hors union (chaîne vide plutôt que `null` :
   * `getLoanPhase` traite `""` comme `asked`, jamais comme un prêt actif).
   */
  status: MaterielLoanStatusOptions | "";
  startDate: string;
  endDate: string;
  expectedReturnDate: string;
  eventId: string;
  eventName: string;
  materiels: BorrowerSpaceMateriel[];
  notes: string;
  returnNotes: string;
  returnedAt: string;
  completedAt: string;
  completedByName: string;
  modifications: BorrowerSpaceModification[];
}

/** Matériel du catalogue de l'équipe avec sa disponibilité sur la période. */
export interface BorrowerSpaceCatalogueItem {
  id: string;
  name: string;
  available: number;
}

export interface BorrowerSpace {
  status: BorrowerSpaceStatus;
  team?: BorrowerSpaceTeam;
  settings?: BorrowerSpaceSettings;
  loans?: BorrowerSpaceLoan[];
  /** Événements liables, présents pour `active` seulement (tableau éventuellement vide). */
  events?: BorrowerSpaceEvent[];
  /** Présent pour `active` seulement, quand une période valide a été calculée. */
  catalogue?: BorrowerSpaceCatalogueItem[];
  contactUrl: string;
}

/** Demande d'emprunt soumise par l'emprunteur (prêt `asked`, événement facultatif). */
export interface BorrowerLoanRequestInput {
  startDate: string;
  endDate: string;
  materiels: Array<{ materielId: string; quantity: number }>;
  notes?: string;
  /** Événement lié choisi ; omis du payload quand aucun événement n'est choisi. */
  eventId?: string;
}

/** Édition d'un prêt par son emprunteur (champs absents non soumis). */
export interface BorrowerLoanUpdateInput {
  entryId: string;
  startDate?: string;
  endDate?: string;
  materiels?: Array<{ materielId: string; quantity: number }>;
  notes?: string;
  /** `""` détache le prêt de son événement. */
  eventId?: string;
  clientToday?: string;
}

/** Annulation d'un prêt par son emprunteur. */
export interface BorrowerLoanCancelInput {
  entryId: string;
  clientToday?: string;
}

/** Déclaration de retour d'un item du prêt (`lost`/`broken` omis valent 0). */
export interface BorrowerLoanReturnItemInput {
  materielId: string;
  lostQuantity?: number;
  brokenQuantity?: number;
}

/** Déclaration de retour d'un prêt par son emprunteur. */
export interface BorrowerLoanReturnInput {
  entryId: string;
  items: BorrowerLoanReturnItemInput[];
  returnNotes?: string;
  clientToday?: string;
}

export interface BorrowerSpaceRequestOptions {
  /** Jour local du client (`YYYY-MM-DD`), borné côté serveur ; défaut : aujourd'hui local. */
  clientToday?: string;
  /** Période de disponibilité du catalogue (jour local `YYYY-MM-DD`). */
  startDate?: string;
  endDate?: string;
  /**
   * Prêt à exclure du comptage de disponibilité (édition de son propre prêt).
   * Le serveur ne l'honore que pour un prêt de l'équipe appartenant à
   * l'appelant ; sinon il est ignoré.
   */
  excludeLoanId?: string;
}

// ===========================================================================
//  ERREURS
// ===========================================================================

/** Appel emprunteur tenté sans session (les routes exigent une identité). */
export class BorrowerSpaceAuthRequiredError extends Error {
  constructor() {
    super("Authentification requise pour l'Espace emprunteur");
    this.name = "BorrowerSpaceAuthRequiredError";
  }
}

/** Payload invalide refusé avant tout appel réseau (équipe absente). */
export class BorrowerSpaceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BorrowerSpaceValidationError";
  }
}

/** Équipe inconnue côté serveur (404). */
export class BorrowerSpaceNotFoundError extends Error {
  constructor() {
    super("Équipe introuvable.");
    this.name = "BorrowerSpaceNotFoundError";
  }
}

// ===========================================================================
//  HELPERS PURS
// ===========================================================================

function currentUserId(): string | null {
  const record = pb.authStore.record;
  return record && typeof record.id === "string" && record.id
    ? record.id
    : null;
}

function requireUserId(): void {
  if (!currentUserId()) throw new BorrowerSpaceAuthRequiredError();
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function isJoinResult(value: unknown): value is BorrowerJoinResult {
  return (
    typeof value === "string" &&
    (JOIN_RESULTS as readonly string[]).includes(value)
  );
}

const LOAN_STATUSES: readonly string[] = Object.values(
  MaterielLoanStatusOptions,
);

function isLoanStatus(value: unknown): value is MaterielLoanStatusOptions {
  return typeof value === "string" && LOAN_STATUSES.includes(value);
}

function isSpaceStatus(value: unknown): value is BorrowerSpaceStatus {
  return (
    typeof value === "string" &&
    (SPACE_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Normalise la réponse de `borrower-join`. Une issue inconnue retombe sur
 * `invalid_token` (aucune équipe) ; `invalid_token` ne porte jamais
 * `teamId`/`teamName`.
 */
export function normalizeBorrowerJoinResponse(
  raw: unknown,
): BorrowerJoinResponse {
  const source = asRecord(raw);
  const result = isJoinResult(source.result) ? source.result : "invalid_token";
  if (result === "invalid_token") return { result };
  return {
    result,
    teamId: asText(source.teamId),
    teamName: asText(source.teamName),
  };
}

function normalizeMateriels(raw: unknown): BorrowerSpaceMateriel[] {
  if (!Array.isArray(raw)) return [];
  const out: BorrowerSpaceMateriel[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    out.push({
      materielId: asText(entry.materielId),
      materielName: asText(entry.materielName),
      quantity: asNumber(entry.quantity),
      lostQuantity: asNumber(entry.lostQuantity),
      brokenQuantity: asNumber(entry.brokenQuantity),
    });
  }
  return out;
}

function normalizeModifications(raw: unknown): BorrowerSpaceModification[] {
  if (!Array.isArray(raw)) return [];
  const out: BorrowerSpaceModification[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    out.push({
      at: asText(entry.at),
      actorName: asText(entry.actorName),
      action: asText(entry.action),
    });
  }
  return out;
}

/** Projette un prêt à la forme minimale attendue par l'espace (sans actorId). */
export function normalizeBorrowerSpaceLoan(raw: unknown): BorrowerSpaceLoan {
  const source = asRecord(raw);
  return {
    id: asText(source.id),
    status: isLoanStatus(source.status) ? source.status : "",
    startDate: asText(source.startDate),
    endDate: asText(source.endDate),
    expectedReturnDate: asText(source.expectedReturnDate),
    eventId: asText(source.eventId),
    eventName: asText(source.eventName),
    materiels: normalizeMateriels(source.materiels),
    notes: asText(source.notes),
    returnNotes: asText(source.returnNotes),
    returnedAt: asText(source.returnedAt),
    completedAt: asText(source.completedAt),
    completedByName: asText(source.completedByName),
    modifications: normalizeModifications(source.modifications),
  };
}

function normalizeLoans(raw: unknown): BorrowerSpaceLoan[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((loan) => normalizeBorrowerSpaceLoan(loan));
}

/**
 * Normalise les événements liables : `{id, name, dateStart, dateEnd}` en
 * chaînes, entrées sans id non vide écartées. `undefined` quand la clé est
 * absente (réponse sans `events`) ; un tableau vide reste un tableau vide.
 */
export function normalizeBorrowerSpaceEvents(
  raw: unknown,
): BorrowerSpaceEvent[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) return [];
  const out: BorrowerSpaceEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const id = asText(entry.id);
    if (!id) continue;
    out.push({
      id,
      name: asText(entry.name),
      dateStart: asText(entry.dateStart),
      dateEnd: asText(entry.dateEnd),
    });
  }
  return out;
}

/**
 * Normalise le catalogue de disponibilité : `{id, name, available}` seulement
 * (aucun `quantity`, `repairQuantity` ni `type`), filtré à `available > 0`.
 * `undefined` quand la clé est absente (période invalide : l'UI masque la
 * disponibilité) ; un tableau vide reste un tableau vide.
 */
export function normalizeBorrowerSpaceCatalogue(
  raw: unknown,
): BorrowerSpaceCatalogueItem[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) return [];
  const out: BorrowerSpaceCatalogueItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const id = asText(entry.id);
    const available = asNumber(entry.available);
    if (!id || available <= 0) continue;
    out.push({ id, name: asText(entry.name), available });
  }
  return out;
}

/**
 * Normalise la réponse de `borrower-space` selon le statut :
 *  - `none` : ni équipe, ni réglages, ni prêts (aucune fuite) ;
 *  - `member` : équipe seule ;
 *  - `active` / `revoked` : équipe, réglages (défaut faux), prêts projetés
 *    (événement lié en chaînes vides si absent) ; `contactUrl` n'est retenu
 *    que pour `revoked` ; `events` et `catalogue` ne sont retenus que pour
 *    `active` et seulement si le serveur les a renvoyés (`catalogue` aussi
 *    exige une période valide).
 */
export function normalizeBorrowerSpaceResponse(raw: unknown): BorrowerSpace {
  const source = asRecord(raw);
  const status = isSpaceStatus(source.status) ? source.status : "none";
  if (status === "none") {
    return { status: "none", contactUrl: "" };
  }
  const teamSource = asRecord(source.team);
  const team: BorrowerSpaceTeam = {
    id: asText(teamSource.id),
    name: asText(teamSource.name),
  };
  if (status === "member") {
    return { status: "member", team, contactUrl: "" };
  }
  const settingsSource = asRecord(source.settings);
  const space: BorrowerSpace = {
    status,
    team,
    settings: {
      allowBorrowerReturn: settingsSource.allowBorrowerReturn === true,
    },
    loans: normalizeLoans(source.loans),
    contactUrl: status === "revoked" ? asText(source.contactUrl) : "",
  };
  if (status === "active") {
    const events = normalizeBorrowerSpaceEvents(source.events);
    if (events !== undefined) space.events = events;
    const catalogue = normalizeBorrowerSpaceCatalogue(source.catalogue);
    if (catalogue !== undefined) space.catalogue = catalogue;
  }
  return space;
}

// ===========================================================================
//  ROUTES SERVEUR
// ===========================================================================

/**
 * Adhésion par Lien emprunteur. Le jeton est soumis tel quel au serveur
 * (une chaîne vide ou inconnue rend `invalid_token`). Session requise.
 *
 * @throws BorrowerSpaceAuthRequiredError sans session
 */
export async function joinBorrowerByLink(
  token: string,
): Promise<BorrowerJoinResponse> {
  requireUserId();
  const response = await pb.send(BORROWER_JOIN_ROUTE, {
    method: "POST",
    body: { token: typeof token === "string" ? token : "" },
  });
  return normalizeBorrowerJoinResponse(response);
}

/**
 * État et projection de l'Espace emprunteur de l'équipe. Session requise ;
 * équipe inconnue → `BorrowerSpaceNotFoundError`. `startDate`/`endDate`
 * demandent la disponibilité du catalogue sur la période ; `excludeLoanId`
 * (fourni) exclut un prêt du comptage (le serveur l'ignore s'il n'appartient
 * pas à l'appelant).
 *
 * @throws BorrowerSpaceAuthRequiredError sans session
 * @throws BorrowerSpaceValidationError `teamId` vide
 * @throws BorrowerSpaceNotFoundError équipe inconnue (404)
 */
export async function getBorrowerSpace(
  teamId: string,
  options: BorrowerSpaceRequestOptions = {},
): Promise<BorrowerSpace> {
  requireUserId();
  const id = typeof teamId === "string" ? teamId.trim() : "";
  if (!id) throw new BorrowerSpaceValidationError("Équipe requise.");
  const body: Record<string, unknown> = {
    teamId: id,
    clientToday:
      typeof options.clientToday === "string"
        ? options.clientToday
        : todayInputDate(),
  };
  if (typeof options.startDate === "string") body.startDate = options.startDate;
  if (typeof options.endDate === "string") body.endDate = options.endDate;
  if (typeof options.excludeLoanId === "string")
    body.excludeLoanId = options.excludeLoanId;
  let response: unknown;
  try {
    response = await pb.send(BORROWER_SPACE_ROUTE, {
      method: "POST",
      body,
    });
  } catch (err) {
    if (statusOf(err) === 404) throw new BorrowerSpaceNotFoundError();
    throw err;
  }
  return normalizeBorrowerSpaceResponse(response);
}

/**
 * Dépose une Demande d'emprunt (prêt `asked`) sur le catalogue de l'équipe
 * via l'endpoint collection `materiel_loan` — le hook serveur de création
 * fait autorité (emprunteur actif, champs d'identité forcés, événement lié
 * validé sous prédicat participant, validation dates/catalogue/stock
 * exploitable/notes/plafond).
 * `eventId` est omis du payload quand aucun événement n'est choisi (jamais
 * `eventId: ""`). Hors store de sync : aucune écriture Dexie.
 * `requestKey: null` désactive l'auto-annulation du SDK.
 *
 * @throws BorrowerSpaceAuthRequiredError sans session
 * @throws BorrowerSpaceValidationError `teamId` vide
 */
export async function createBorrowerLoanRequest(
  teamId: string,
  request: BorrowerLoanRequestInput,
): Promise<BorrowerSpaceLoan> {
  requireUserId();
  const id = typeof teamId === "string" ? teamId.trim() : "";
  if (!id) throw new BorrowerSpaceValidationError("Équipe requise.");
  const input = (request ?? {}) as Partial<BorrowerLoanRequestInput>;
  const materiels = (Array.isArray(input.materiels) ? input.materiels : [])
    .map((item) => ({
      materielId: asText(item?.materielId).trim(),
      quantity: asNumber(item?.quantity),
    }))
    .filter((item) => item.materielId !== "");
  const data: Record<string, unknown> = {
    ownerId: id,
    status: "asked",
    startDate: asText(input.startDate),
    endDate: asText(input.endDate),
    materiels,
    notes: asText(input.notes).trim(),
  };
  const eventId = asText(input.eventId).trim();
  if (eventId !== "") data.eventId = eventId;
  const record = await pb
    .collection(BORROWER_LOAN_COLLECTION)
    .create(data, { requestKey: null });
  return normalizeBorrowerSpaceLoan(record);
}

function requireLoanId(loanId: string): string {
  const id = typeof loanId === "string" ? loanId.trim() : "";
  if (!id) throw new BorrowerSpaceValidationError("Prêt requis.");
  return id;
}

function requireEntryId(entryId: string): string {
  const id = typeof entryId === "string" ? entryId.trim() : "";
  if (!id)
    throw new BorrowerSpaceValidationError("Identifiant de geste requis.");
  return id;
}

/**
 * Modifie un prêt de l'emprunteur (route serveur `borrower-loan-update`,
 * hors sync). Seuls les champs fournis sont soumis ; l'acteur, le journal et
 * l'idempotence (`entryId`) sont tranchés côté serveur.
 *
 * @throws BorrowerSpaceAuthRequiredError sans session
 * @throws BorrowerSpaceValidationError `loanId` ou `entryId` vide
 */
export async function updateBorrowerLoan(
  loanId: string,
  input: BorrowerLoanUpdateInput,
): Promise<BorrowerSpaceLoan> {
  requireUserId();
  const id = requireLoanId(loanId);
  const entryId = requireEntryId(input?.entryId ?? "");
  const body: Record<string, unknown> = {
    loanId: id,
    clientToday:
      typeof input.clientToday === "string"
        ? input.clientToday
        : todayInputDate(),
    entryId,
  };
  if (input.startDate !== undefined) body.startDate = asText(input.startDate);
  if (input.endDate !== undefined) body.endDate = asText(input.endDate);
  if (input.notes !== undefined) body.notes = asText(input.notes).trim();
  if (input.eventId !== undefined) body.eventId = asText(input.eventId).trim();
  if (input.materiels !== undefined) {
    body.materiels = (Array.isArray(input.materiels) ? input.materiels : [])
      .map((item) => ({
        materielId: asText(item?.materielId).trim(),
        quantity: asNumber(item?.quantity),
      }))
      .filter((item) => item.materielId !== "");
  }
  const response = await pb.send(BORROWER_LOAN_UPDATE_ROUTE, {
    method: "POST",
    body,
  });
  return normalizeBorrowerSpaceLoan(response);
}

/**
 * Annule un prêt de l'emprunteur (route serveur `borrower-loan-cancel`, hors
 * sync), avec `entryId` stable par geste.
 *
 * @throws BorrowerSpaceAuthRequiredError sans session
 * @throws BorrowerSpaceValidationError `loanId` ou `entryId` vide
 */
export async function cancelBorrowerLoan(
  loanId: string,
  input: BorrowerLoanCancelInput,
): Promise<BorrowerSpaceLoan> {
  requireUserId();
  const id = requireLoanId(loanId);
  const entryId = requireEntryId(input?.entryId ?? "");
  const response = await pb.send(BORROWER_LOAN_CANCEL_ROUTE, {
    method: "POST",
    body: {
      loanId: id,
      clientToday:
        typeof input.clientToday === "string"
          ? input.clientToday
          : todayInputDate(),
      entryId,
    },
  });
  return normalizeBorrowerSpaceLoan(response);
}

/**
 * Déclare le retour d'un prêt de l'emprunteur (route serveur
 * `borrower-loan-return`, hors sync) : `lostQuantity`/`brokenQuantity` par
 * item du prêt et note de retour optionnelle. Le réglage
 * `allowBorrowerReturn`, le stock frais, la clôture et l'idempotence
 * (`entryId`) sont tranchés côté serveur.
 *
 * @throws BorrowerSpaceAuthRequiredError sans session
 * @throws BorrowerSpaceValidationError `loanId` ou `entryId` vide
 */
export async function returnBorrowerLoan(
  loanId: string,
  input: BorrowerLoanReturnInput,
): Promise<BorrowerSpaceLoan> {
  requireUserId();
  const id = requireLoanId(loanId);
  const entryId = requireEntryId(input?.entryId ?? "");
  const items = (Array.isArray(input?.items) ? input.items : [])
    .map((item) => ({
      materielId: asText(item?.materielId).trim(),
      lostQuantity: asNumber(item?.lostQuantity),
      brokenQuantity: asNumber(item?.brokenQuantity),
    }))
    .filter((item) => item.materielId !== "");
  const response = await pb.send(BORROWER_LOAN_RETURN_ROUTE, {
    method: "POST",
    body: {
      loanId: id,
      clientToday:
        typeof input.clientToday === "string"
          ? input.clientToday
          : todayInputDate(),
      entryId,
      return: items,
      returnNotes: asText(input?.returnNotes).trim(),
    },
  });
  return normalizeBorrowerSpaceLoan(response);
}
