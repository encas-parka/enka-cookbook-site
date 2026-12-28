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
 */

import { pb } from "$lib/db-sync/pb-sync";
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
export const TEAM_PAGE_SECTION_TITLE_MAX = 40;
export const TEAM_PAGE_CONTACT_FORM_INTRO_MAX = 300;

/** URL relative d'un fichier stocké sur la page publique. */
export function teamPageFileUrl(pageId: string, fileName: string): string {
  return `/api/files/team_pages/${pageId}/${fileName}`;
}

/** Slugs de thème connus (vide/inconnu -> enka) — miroir de KNOWN_THEMES côté serveur. */
export const TEAM_PAGE_THEMES: ReadonlyArray<string> = [
  "enka",
  "ocean",
  "foret",
  "ambre",
  "aubergine",
  "corail",
  "ardoise",
  "nuit",
  "cave",
];

/** Tailles de titre connues (vide/inconnu -> normal) — miroir de KNOWN_HEADING_SIZES. */
export const TEAM_PAGE_HEADING_SIZES: ReadonlyArray<string> = [
  "compact",
  "normal",
  "large",
];

/** Textes par défaut des sections — miroir des DEFAULT_* côté serveur. */
export const DEFAULT_SECTION_ABOUT_TITLE = "À propos";
export const DEFAULT_SECTION_ANNONCES_TITLE = "Annonces";
export const DEFAULT_SECTION_CANTINES_TITLE = "Nos prochaines cantines";
export const DEFAULT_SECTION_CONTACT_TITLE = "Nous contacter";
export const DEFAULT_CONTACT_FORM_INTRO =
  "Vous souhaitez proposer à cette équipe de cuisiner pour un événement ? Écrivez-lui via ce formulaire.";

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
  theme: string;
  headingSize: string;
  headingUnderline: boolean;
  headingCapitalize: boolean;
  sectionAboutTitle: string;
  sectionAnnoncesTitle: string;
  sectionCantinesTitle: string;
  sectionContactTitle: string;
  contactFormIntro: string;
}

/** Payload de fichiers optionnel pour l'upload multipart. */
export interface TeamPageFiles {
  logo?: File | Blob | null;
  banner?: File | Blob | null;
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
    theme: input.theme,
    headingSize: input.headingSize,
    headingUnderline: input.headingUnderline,
    headingCapitalize: input.headingCapitalize,
    sectionAboutTitle: input.sectionAboutTitle,
    sectionAnnoncesTitle: input.sectionAnnoncesTitle,
    sectionCantinesTitle: input.sectionCantinesTitle,
    sectionContactTitle: input.sectionContactTitle,
    contactFormIntro: input.contactFormIntro,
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
 * Ajoute les champs éditables à un FormData (multipart).
 */
function appendEditableFieldsToForm(
  form: FormData,
  input: TeamPageInput,
): void {
  const fields = editableFields(input);
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, String(value));
  }
}

function appendFilesToForm(form: FormData, files: TeamPageFiles): void {
  if (files.logo !== undefined) {
    if (files.logo === null) {
      form.append("logo", "");
    } else {
      form.append("logo", files.logo);
    }
  }
  if (files.banner !== undefined) {
    if (files.banner === null) {
      form.append("banner", "");
    } else {
      form.append("banner", files.banner);
    }
  }
}

/**
 * Crée le record brouillon de la page publique (le serveur force `slug` et
 * `published = false`, et pose `contactFormEnabled` par défaut à vrai).
 *
 * @throws TeamPageAuthRequiredError sans session
 */
export async function createTeamPage(
  teamId: string,
  input: TeamPageInput,
  files?: TeamPageFiles,
): Promise<TeamPage> {
  requireUserId();
  if (files) {
    const form = new FormData();
    form.append("team", teamId);
    appendEditableFieldsToForm(form, input);
    appendFilesToForm(form, files);
    return pb.collection(COLLECTION).create<TeamPage>(form);
  }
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
  files?: TeamPageFiles,
): Promise<TeamPage> {
  requireUserId();
  if (files) {
    const form = new FormData();
    appendEditableFieldsToForm(form, input);
    appendFilesToForm(form, files);
    return pb.collection(COLLECTION).update<TeamPage>(pageId, form);
  }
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
