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
 * Module des accès owner aux emprunteurs (réglages ici ; liste/invitation/
 * révocation dans les tickets suivants) : aucun état local, aucun Dexie.
 */

import { pb } from "$lib/db-sync/pb-sync";
import type { TeamBorrowerSettingsRecord } from "$lib/types/pb-generated";

// ===========================================================================
//  TYPES ET CONSTANTES
// ===========================================================================

export const BORROWER_SETTINGS_COLLECTION = "team_borrower_settings";
export const BORROWER_SETTINGS_ROUTE = "/api/enka/borrower-settings";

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
