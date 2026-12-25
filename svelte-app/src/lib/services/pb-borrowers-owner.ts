/**
 * Réglages du Lien emprunteur côté responsable — accès PocketBase direct
 * (hors moteur de sync).
 *
 * `team_borrower_settings` n'est pas une collection de sync (ADR 0027) : la
 * lecture passe par l'API (règle owner de la collection) et les écritures par
 * la route serveur `POST /api/enka/borrower-settings` (ensure / update /
 * rotate), seule autorité — les règles `createRule`/`updateRule`/`deleteRule`
 * sont `null`. Le jeton est secret : il ne quitte jamais le serveur autrement
 * que vers un owner de l'équipe.
 *
 * Module des accès owner aux emprunteurs : lecture de la liste
 * `team_borrowers` (règle owner de la collection), réglages du lien
 * (ensure / update / rotate) et écritures par routes serveur — invitation
 * (`borrower-invite`, comptes résolus côté serveur, résultats par email) et
 * révocation (`borrower-revoke`, ligne tracée et demandes `asked` annulées
 * côté serveur). Aucun état local, aucun Dexie.
 */

import { pb } from "$lib/db-sync/pb-sync";
import { responseMessageOf } from "$lib/utils/sync-error-messages";
import type {
  TeamBorrowerSettingsRecord,
  TeamBorrowersRecord,
} from "$lib/types/pb-generated";

// ===========================================================================
//  TYPES ET CONSTANTES
// ===========================================================================

export const BORROWER_SETTINGS_COLLECTION = "team_borrower_settings";
export const BORROWERS_COLLECTION = "team_borrowers";
export const BORROWER_SETTINGS_ROUTE = "/api/enka/borrower-settings";
export const BORROWER_INVITE_ROUTE = "/api/enka/borrower-invite";
export const BORROWER_REVOKE_ROUTE = "/api/enka/borrower-revoke";
export const MAX_INVITE_EMAILS = 20;

export type BorrowerSettingsAction = "ensure" | "update" | "rotate";

/** Réglages d'une équipe, forme de la réponse de la route (jamais la ligne brute). */
export interface BorrowerSettings {
  teamId: string;
  token: string;
  linkEnabled: boolean;
  allowBorrowerReturn: boolean;
  rotatedAt: string;
}

/** Champs basculables par l'action `update` (au moins un requis). */
export interface BorrowerSettingsPatch {
  linkEnabled?: boolean;
  allowBorrowerReturn?: boolean;
}

/** Issue d'invitation d'un destinataire (forme `result` de la route). */
export type BorrowerInviteOutcome =
  | "not_found"
  | "already_member"
  | "already_borrower"
  | "reactivated"
  | "invited";

export const BORROWER_INVITE_OUTCOMES: readonly BorrowerInviteOutcome[] = [
  "not_found",
  "already_member",
  "already_borrower",
  "reactivated",
  "invited",
];

export interface BorrowerInviteResult {
  email: string;
  result: BorrowerInviteOutcome;
}

/** Ligne `team_borrowers` normalisée (liste owner et réponse de révocation). */
export interface BorrowerLine {
  id: string;
  team: string;
  /** Nom du compte emprunteur quand l'expand le fournit (best-effort). */
  userName: string;
  user: string;
  status: "active" | "revoked";
  source: "link" | "invitation";
  invitedBy: string;
  revokedAt: string;
  revokedBy: string;
  created: string;
  updated: string;
}

/** Record `team_borrowers` avec son `expand.user` optionnel. */
export type TeamBorrowerWithExpand = TeamBorrowersRecord & {
  expand?: { user?: { id?: string; name?: string } };
};

// ===========================================================================
//  ERREURS
// ===========================================================================

/** Écriture de réglages tentée sans session. */
export class BorrowerSettingsAuthRequiredError extends Error {
  constructor() {
    super("Authentification requise pour gérer le lien emprunteur");
    this.name = "BorrowerSettingsAuthRequiredError";
  }
}

/** Payload d'écriture invalide, refusé avant tout appel réseau. */
export class BorrowerSettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BorrowerSettingsValidationError";
  }
}

/**
 * Message métier d'un échec d'écriture emprunteur : refus serveur
 * (`response.message`), puis erreurs typées du domaine ; `undefined` sinon,
 * la classification d'action décide (`resolveDomainMessage` de
 * `reportActionError`). Même contrat que `resolveMaterielWriteError`.
 */
export function resolveBorrowerSettingsError(err: unknown): string | undefined {
  const serverMessage = responseMessageOf(err);
  if (serverMessage) return serverMessage;
  if (
    err instanceof BorrowerSettingsValidationError ||
    err instanceof BorrowerSettingsAuthRequiredError
  ) {
    return err.message;
  }
  return undefined;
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

function requireUserId(): string {
  const userId = currentUserId();
  if (!userId) throw new BorrowerSettingsAuthRequiredError();
  return userId;
}

/**
 * Normalise une réponse de la route (ou un record) en `BorrowerSettings` :
 * les booléens absents valent `false`, les chaînes absentes `""`.
 */
export function normalizeBorrowerSettings(
  raw: unknown,
  fallbackTeamId = "",
): BorrowerSettings {
  const source =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    teamId: typeof source.teamId === "string" ? source.teamId : fallbackTeamId,
    token: typeof source.token === "string" ? source.token : "",
    linkEnabled: source.linkEnabled === true,
    allowBorrowerReturn: source.allowBorrowerReturn === true,
    rotatedAt: typeof source.rotatedAt === "string" ? source.rotatedAt : "",
  };
}

/** Projette un record `team_borrower_settings` (ou son absence) en réglages. */
export function mapBorrowerSettingsRecord(
  record: TeamBorrowerSettingsRecord | null | undefined,
): BorrowerSettings | null {
  if (!record) return null;
  return normalizeBorrowerSettings(
    {
      teamId: record.team,
      token: record.token,
      linkEnabled: record.linkEnabled,
      allowBorrowerReturn: record.allowBorrowerReturn,
      rotatedAt: record.rotatedAt,
    },
    String(record.team ?? ""),
  );
}

function requireTeamId(teamId: string): string {
  const id = String(teamId ?? "").trim();
  if (!id) throw new BorrowerSettingsValidationError("Équipe requise.");
  return id;
}

function buildPatchBody(patch: BorrowerSettingsPatch | undefined): {
  linkEnabled?: boolean;
  allowBorrowerReturn?: boolean;
} {
  const body: { linkEnabled?: boolean; allowBorrowerReturn?: boolean } = {};
  if (patch?.linkEnabled !== undefined) {
    if (typeof patch.linkEnabled !== "boolean") {
      throw new BorrowerSettingsValidationError(
        "Valeur booléenne attendue pour ce réglage.",
      );
    }
    body.linkEnabled = patch.linkEnabled;
  }
  if (patch?.allowBorrowerReturn !== undefined) {
    if (typeof patch.allowBorrowerReturn !== "boolean") {
      throw new BorrowerSettingsValidationError(
        "Valeur booléenne attendue pour ce réglage.",
      );
    }
    body.allowBorrowerReturn = patch.allowBorrowerReturn;
  }
  if (
    body.linkEnabled === undefined &&
    body.allowBorrowerReturn === undefined
  ) {
    throw new BorrowerSettingsValidationError("Aucun réglage à modifier.");
  }
  return body;
}

// ===========================================================================
//  LECTURE
// ===========================================================================

/**
 * Réglages de l'équipe, ou `null` quand aucune ligne n'existe encore (absence
 * = réglages par défaut effectifs : lien désactivé, retour emprunteur non
 * autorisé). Règle API : lecture owner seulement.
 *
 * `requestKey: null` : la clé d'auto-annulation du SDK est `MODE + chemin` (la
 * query n'y entre pas) ; deux lectures pour deux équipes se concurrenceraient.
 */
export async function getBorrowerSettings(
  teamId: string,
): Promise<BorrowerSettings | null> {
  const id = requireTeamId(teamId);
  const records = await pb
    .collection(BORROWER_SETTINGS_COLLECTION)
    .getFullList<TeamBorrowerSettingsRecord>({
      filter: pb.filter("team = {:team}", { team: id }),
      requestKey: null,
    });
  return mapBorrowerSettingsRecord(records[0] ?? null);
}

// ===========================================================================
//  ÉCRITURE (route serveur owner)
// ===========================================================================

async function postSettings(
  teamId: string,
  action: BorrowerSettingsAction,
  patch?: BorrowerSettingsPatch,
): Promise<BorrowerSettings> {
  requireUserId();
  const id = requireTeamId(teamId);
  const body: Record<string, unknown> = { teamId: id, action };
  if (action === "update") {
    Object.assign(body, buildPatchBody(patch));
  }
  const response = await pb.send(BORROWER_SETTINGS_ROUTE, {
    method: "POST",
    body,
  });
  return normalizeBorrowerSettings(response, id);
}

/**
 * Assure la ligne de réglages de l'équipe (création avec jeton frais,
 * `linkEnabled: true`, `allowBorrowerReturn: false` si absente) et la renvoie.
 * Aucune autre écriture : `ensure` est idempotent.
 *
 * @throws BorrowerSettingsAuthRequiredError sans session
 */
export async function ensureBorrowerSettings(
  teamId: string,
): Promise<BorrowerSettings> {
  return postSettings(teamId, "ensure");
}

/**
 * Bascule `linkEnabled` / `allowBorrowerReturn` (au moins un champ booléen).
 * Le jeton et `rotatedAt` restent inchangés.
 *
 * @throws BorrowerSettingsAuthRequiredError sans session
 * @throws BorrowerSettingsValidationError aucun champ ou type invalide
 */
export async function updateBorrowerSettings(
  teamId: string,
  patch: BorrowerSettingsPatch,
): Promise<BorrowerSettings> {
  return postSettings(teamId, "update", patch);
}

/**
 * Régénère le jeton du lien et pose `rotatedAt` ; l'ancien jeton cesse de
 * résoudre à l'adhésion. Les emprunteurs existants et leurs prêts restent
 * intacts.
 *
 * @throws BorrowerSettingsAuthRequiredError sans session
 */
export async function rotateBorrowerSettings(
  teamId: string,
): Promise<BorrowerSettings> {
  return postSettings(teamId, "rotate");
}

// ===========================================================================
//  EMPRUNTEURS — LISTE, INVITATION, RÉVOCATION
// ===========================================================================

/**
 * Normalise et dédoublonne une saisie d'emails (espaces retirés, casse
 * abaissée, ordre d'apparition conservé). Miroir de la normalisation serveur
 * de `borrower-invite` : non-chaîne et vide ignorés, non-tableau → `[]`.
 */
export function normalizeBorrowerInviteEmails(emails: unknown): string[] {
  if (!Array.isArray(emails)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of emails) {
    if (typeof raw !== "string") continue;
    const email = raw.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

/** Normalise une ligne `team_borrowers` (ou une réponse de route) en `BorrowerLine`. */
export function normalizeBorrowerLine(
  raw: unknown,
  fallbackTeamId = "",
): BorrowerLine {
  const source =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawStatus = source.status === "revoked" ? "revoked" : "active";
  const rawSource = source.source === "invitation" ? "invitation" : "link";
  return {
    id: typeof source.id === "string" ? source.id : "",
    team: typeof source.team === "string" ? source.team : fallbackTeamId,
    userName: typeof source.userName === "string" ? source.userName : "",
    user: typeof source.user === "string" ? source.user : "",
    status: rawStatus,
    source: rawSource,
    invitedBy: typeof source.invitedBy === "string" ? source.invitedBy : "",
    revokedAt: typeof source.revokedAt === "string" ? source.revokedAt : "",
    revokedBy: typeof source.revokedBy === "string" ? source.revokedBy : "",
    created: typeof source.created === "string" ? source.created : "",
    updated: typeof source.updated === "string" ? source.updated : "",
  };
}

/** Projette un record `team_borrowers` (avec `expand.user` éventuel). */
export function mapBorrowerLineRecord(
  record: TeamBorrowerWithExpand,
): BorrowerLine {
  return normalizeBorrowerLine({
    ...record,
    userName:
      record.expand?.user && typeof record.expand.user.name === "string"
        ? record.expand.user.name
        : "",
  });
}

function normalizeInviteOutcome(value: unknown): BorrowerInviteOutcome {
  return BORROWER_INVITE_OUTCOMES.includes(value as BorrowerInviteOutcome)
    ? (value as BorrowerInviteOutcome)
    : "not_found";
}

/**
 * Liste des emprunteurs d'une équipe (actifs et révoqués, historique
 * conservé). Règle API : lecture owner seulement ; `expand: "user"` apporte
 * le nom d'affichage du compte (best-effort, les `users` ne livrent pas
 * d'email).
 *
 * `requestKey: null` : deux lectures d'équipes ne se concurrencent pas.
 */
export async function listBorrowers(teamId: string): Promise<BorrowerLine[]> {
  const id = requireTeamId(teamId);
  const records = await pb
    .collection(BORROWERS_COLLECTION)
    .getFullList<TeamBorrowerWithExpand>({
      filter: pb.filter("team = {:team}", { team: id }),
      expand: "user",
      requestKey: null,
    });
  return records.map(mapBorrowerLineRecord);
}

/**
 * Invite des comptes existants à devenir Emprunteurs d'équipe (ou réactive
 * une ligne révoquée). La résolution des comptes se fait côté serveur ; la
 * réponse donne l'issue par destinataire dédoublonné.
 *
 * @throws BorrowerSettingsAuthRequiredError sans session
 * @throws BorrowerSettingsValidationError liste vide ou > 20 adresses
 */
export async function inviteBorrowers(
  teamId: string,
  emails: string[],
): Promise<BorrowerInviteResult[]> {
  requireUserId();
  const id = requireTeamId(teamId);
  const normalized = normalizeBorrowerInviteEmails(emails);
  if (normalized.length === 0) {
    throw new BorrowerSettingsValidationError(
      "Au moins une adresse email requise.",
    );
  }
  if (normalized.length > MAX_INVITE_EMAILS) {
    throw new BorrowerSettingsValidationError(
      "20 adresses email au maximum par invitation.",
    );
  }
  const response = await pb.send(BORROWER_INVITE_ROUTE, {
    method: "POST",
    body: { teamId: id, emails: normalized },
  });
  const rawResults = Array.isArray(
    (response as { results?: unknown } | null)?.results,
  )
    ? ((response as { results: unknown[] }).results as unknown[])
    : [];
  const out: BorrowerInviteResult[] = [];
  for (const item of rawResults) {
    const source =
      item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    out.push({
      email: typeof source.email === "string" ? source.email : "",
      result: normalizeInviteOutcome(source.result),
    });
  }
  return out;
}

/**
 * Révoque un emprunteur (statut `revoked`, trace `revokedAt`/`revokedBy`) ;
 * ses demandes `asked` sont annulées côté serveur, ses emprunts `accepted`
 * restent intacts. Renvoie la ligne projetée.
 *
 * @throws BorrowerSettingsAuthRequiredError sans session
 * @throws BorrowerSettingsValidationError identifiant vide
 */
export async function revokeBorrower(
  borrowerId: string,
): Promise<BorrowerLine> {
  requireUserId();
  const id = String(borrowerId ?? "").trim();
  if (!id) throw new BorrowerSettingsValidationError("Emprunteur requis.");
  const response = await pb.send(BORROWER_REVOKE_ROUTE, {
    method: "POST",
    body: { borrowerId: id },
  });
  return normalizeBorrowerLine(response);
}
