/**
 * Pages publiques d'équipes — accès PocketBase direct (hors moteur de sync).
 *
 * Exception assumée au cache Dexie : `team_pages` n'est pas une collection de
 * sync (ADR 0013 comme patron). La lecture et l'écriture passent par
 * l'API, bornées aux owners par les règles serveur ; aucun état local, aucune
 * table Dexie, aucun participant au registre.
 *
 * Contrats serveur (`pocketbase/pb_hooks/team-pages.pb.js`) :
 *  - le slug est généré serveur à la création et immuable ;
 *  - `published` est forcé à faux à la création (la publication est une
 *    écriture explicite) ;
 *  - `contactFormEnabled` et `publicEventsEnabled` sont posés à vrai par
 *    défaut, envoyés explicitement ici ; `replyViaContactEmail` (opt-out du
 *    lien de conversation, défaut faux) est envoyé explicitement : activé,
 *    la réponse de l'équipe part avec `Reply-To = contactEmail` et sans
 *    bouton de lien ;
 *  - `region` est facultative, y compris à la publication ; le résumé public
 *    est borné à 250 caractères ;
 *  - l'aperçu `GET /api/enka/team-page-preview/{slug}` rend du HTML : le SDK
 *    parse toujours la réponse en JSON (`Client.send`), d'où un `fetch`
 *    authentifié brut qui ne passe pas par `pb.afterSend` — le refus 401 est
 *    convergé vers le canal `auth-refusal` comme le fait `afterSend`.
 */

import { pb } from "$lib/db-sync/pb-sync";
import { notifyAuthRefusal } from "$lib/db-sync/auth-refusal";
import type {
  TeamPagesRecord,
  TeamPagesRegionOptions,
} from "$lib/types/pb-generated";

// ===========================================================================
//  TYPES ET CONSTANTES
// ===========================================================================

/** Une page publique telle que l'API la renvoie (champs système PB natifs). */
export type TeamPage = TeamPagesRecord;

export const TEAM_PAGE_NAME_MAX = 50;
export const TEAM_PAGE_CITY_MAX = 50;
export const TEAM_PAGE_DEPARTMENT_MAX = 60;
export const TEAM_PAGE_ANNONCES_MAX = 1200;
export const TEAM_PAGE_SUMMARY_MAX = 250;
export const TEAM_PAGE_BODY_MAX = 2000;

/** Les 18 régions françaises (libellés alignés sur la vue publique). */
export const TEAM_PAGE_REGIONS: ReadonlyArray<{
  slug: TeamPagesRegionOptions;
  label: string;
}> = [
  { slug: "auvergne-rhone-alpes", label: "Auvergne-Rhône-Alpes" },
  { slug: "bourgogne-franche-comte", label: "Bourgogne-Franche-Comté" },
  { slug: "bretagne", label: "Bretagne" },
  { slug: "centre-val-de-loire", label: "Centre-Val de Loire" },
  { slug: "corse", label: "Corse" },
  { slug: "grand-est", label: "Grand Est" },
  { slug: "hauts-de-france", label: "Hauts-de-France" },
  { slug: "ile-de-france", label: "Île-de-France" },
  { slug: "normandie", label: "Normandie" },
  { slug: "nouvelle-aquitaine", label: "Nouvelle-Aquitaine" },
  { slug: "occitanie", label: "Occitanie" },
  { slug: "pays-de-la-loire", label: "Pays de la Loire" },
  { slug: "provence-alpes-cote-d-azur", label: "Provence-Alpes-Côte d'Azur" },
  { slug: "guadeloupe", label: "Guadeloupe" },
  { slug: "guyane", label: "Guyane" },
  { slug: "martinique", label: "Martinique" },
  { slug: "mayotte", label: "Mayotte" },
  { slug: "la-reunion", label: "La Réunion" },
];

export interface TeamPageInput {
  name: string;
  city: string;
  department: string;
  annonces: string;
  summary: string;
  body: string;
  region: TeamPagesRegionOptions | "";
  contactEmail: string;
  contactFormEnabled: boolean;
  publicEventsEnabled: boolean;
  replyViaContactEmail: boolean;
}

// ===========================================================================
//  ERREURS
// ===========================================================================

/** Écriture de page publique tentée sans session : la règle API exige une identité. */
export class TeamPageAuthRequiredError extends Error {
  constructor() {
    super("Authentification requise pour modifier la page publique");
    this.name = "TeamPageAuthRequiredError";
  }
}

/**
 * Échec de lecture de l'aperçu. `status` vaut le statut HTTP (401/403/404/…)
 * ou `0` pour une panne de transport — l'UI traduit en message lisible.
 */
export class TeamPagePreviewError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "TeamPagePreviewError";
    this.status = status;
  }
}

// ===========================================================================
//  VALIDATION PARTAGÉE (UI ET SERVICE)
// ===========================================================================

export function isTeamPageRegion(
  value: string,
): value is TeamPagesRegionOptions {
  return TEAM_PAGE_REGIONS.some((region) => region.slug === value);
}

/** Même règle simple que le hook serveur : format, longueur, sans CR/LF. */
export function isValidTeamPageContactEmail(value: string): boolean {
  if (/[\r\n\u0000-\u001f\u007f]/.test(value)) return false;
  const email = value.trim();
  if (!email || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// ===========================================================================
//  HELPERS
// ===========================================================================

const COLLECTION = "team_pages";

function currentUserId(): string | null {
  const record = pb.authStore.record;
  return record && typeof record.id === "string" && record.id
    ? record.id
    : null;
}

function requireUserId(): string {
  const userId = currentUserId();
  if (!userId) throw new TeamPageAuthRequiredError();
  return userId;
}

/** Champs éditables par l'UI — jamais `slug`, `team` ni `published`. */
function editableFields(input: TeamPageInput): Record<string, unknown> {
  return {
    name: input.name,
    city: input.city,
    department: input.department,
    annonces: input.annonces,
    summary: input.summary,
    body: input.body,
    region: input.region,
    contactEmail: input.contactEmail,
    contactFormEnabled: input.contactFormEnabled,
    publicEventsEnabled: input.publicEventsEnabled,
    replyViaContactEmail: input.replyViaContactEmail,
  };
}

// ===========================================================================
//  LECTURE
// ===========================================================================

/**
 * Page publique de l'équipe, ou `null` si elle n'existe pas encore.
 *
 * `requestKey: null` : la clé d'auto-annulation du SDK est `METHODE + chemin`
 * (la query n'y entre pas) ; deux lectures de cette collection pour deux
 * équipes se concurrenceraient (même clé) — patron `pb-locks.ts`.
 */
export async function getTeamPage(teamId: string): Promise<TeamPage | null> {
  const records = await pb.collection(COLLECTION).getFullList<TeamPage>({
    filter: pb.filter("team = {:team}", { team: teamId }),
    requestKey: null,
  });
  return records[0] ?? null;
}

// ===========================================================================
//  ÉCRITURE
// ===========================================================================

/**
 * Crée le record brouillon de la page publique (le serveur force `slug` et
 * `published = false`, et pose `contactFormEnabled` par défaut à vrai).
 *
 * @throws TeamPageAuthRequiredError sans session
 */
export async function createTeamPage(
  teamId: string,
  input: TeamPageInput,
): Promise<TeamPage> {
  requireUserId();
  return pb.collection(COLLECTION).create<TeamPage>({
    team: teamId,
    ...editableFields(input),
  });
}

/**
 * Enregistre les champs éditables de la page (jamais `slug`, `team` ni
 * `published`).
 *
 * @throws TeamPageAuthRequiredError sans session
 */
export async function updateTeamPage(
  pageId: string,
  input: TeamPageInput,
): Promise<TeamPage> {
  requireUserId();
  return pb
    .collection(COLLECTION)
    .update<TeamPage>(pageId, editableFields(input));
}

/**
 * Bascule la publication sur l'état enregistré (`update` partiel `{ published }`).
 * La validation serveur refuse une publication incomplète (nom public, email
 * si le formulaire est actif ; la région reste facultative).
 *
 * @throws TeamPageAuthRequiredError sans session
 */
export async function setTeamPagePublished(
  pageId: string,
  published: boolean,
): Promise<TeamPage> {
  requireUserId();
  return pb.collection(COLLECTION).update<TeamPage>(pageId, { published });
}

// ===========================================================================
//  APERÇU (HTML brut authentifié)
// ===========================================================================

/**
 * Lit le HTML d'aperçu de la page publique (état enregistré, owner seul).
 *
 * `fetch` authentifié brut, base `pb.baseURL`, en-tête `Authorization` = jeton
 * brut comme le SDK : `pb.send` parse la réponse en JSON et rendrait `{}` sur
 * du HTML. Sur 401, le refus est annoncé par le canal `auth-refusal` (même
 * canal que `pb.afterSend`) ; 403/404/réseau lèvent `TeamPagePreviewError`.
 */
export async function fetchTeamPagePreview(slug: string): Promise<string> {
  const base = (pb.baseURL as string | undefined) ?? "";
  const token = pb.authStore.token;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = token;

  let response: Response;
  try {
    response = await fetch(
      `${base}/api/enka/team-page-preview/${encodeURIComponent(slug)}`,
      { method: "GET", headers },
    );
  } catch {
    throw new TeamPagePreviewError(
      0,
      "Impossible de charger l'aperçu : serveur injoignable.",
    );
  }

  if (response.status === 401) {
    if (token === pb.authStore.token && pb.authStore.record) {
      notifyAuthRefusal(
        Object.assign(new Error("401 Unauthorized"), { status: 401 }),
      );
    }
    throw new TeamPagePreviewError(
      401,
      "Session expirée : reconnectez-vous pour voir l'aperçu.",
    );
  }
  if (response.status === 403) {
    throw new TeamPagePreviewError(
      403,
      "L'aperçu est réservé aux responsables de l'équipe.",
    );
  }
  if (response.status === 404) {
    throw new TeamPagePreviewError(
      404,
      "Aperçu introuvable : enregistrez d'abord la page publique.",
    );
  }
  if (!response.ok) {
    throw new TeamPagePreviewError(
      response.status,
      "Impossible de charger l'aperçu de la page publique.",
    );
  }

  try {
    return await response.text();
  } catch {
    throw new TeamPagePreviewError(
      0,
      "Impossible de charger l'aperçu : réponse illisible.",
    );
  }
}
