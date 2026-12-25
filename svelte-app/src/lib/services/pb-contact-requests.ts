/**
 * Demandes de contact des pages publiques — accès PocketBase direct (hors
 * moteur de sync).
 *
 * Exception assumée au cache Dexie : `team_contact_requests` n'est pas une
 * collection de sync (ADR 0013 comme patron). Aucun email de visiteur
 * n'est répliqué dans le Dexie d'un membre ; la lecture et l'écriture passent
 * par l'API, bornées aux membres (lecture, statut) et aux owners (suppression)
 * par les règles serveur. Aucune table Dexie, aucun participant au registre.
 *
 * Contrats serveur (`pocketbase/pb_hooks/team-contact.pb.js`) :
 *  - la création n'est ouverte qu'à la route publique `POST /cantines/{slug}/contact`
 *    (`createRule: null`) ;
 *  - le statut avance par update partiel `{ status }` uniquement (`new → read`,
 *    `archived` depuis tout état non archivé, `answered` réservé à la route de
 *    réponse qui contourne les règles) ; les champs du visiteur et `messages`
 *    sont figés côté API ;
 *  - la réponse de l'équipe passe par `POST /api/enka/contact-reply` (session
 *    requise, membre de l'équipe) : email au visiteur puis entrée append-only
 *    `{ author: "team", … }` dans `messages`, statut `answered` ;
 *  - une réponse du visiteur par le lien de conversation ajoute une entrée
 *    `{ author: "visitor", … }` et repasse le statut à `new` (rouvre
 *    `archived`).
 */

import { pb } from "$lib/db-sync/pb-sync";
import type { TeamContactRequestsStatusOptions } from "$lib/types/pb-generated";
import type {
  TeamContactMessageEntry,
  TeamContactRequestRecord,
} from "$lib/types/pb";

// ===========================================================================
//  TYPES ET CONSTANTES
// ===========================================================================

/** Une demande de contact telle que l'API la renvoie (champs système PB natifs). */
export type ContactRequest = TeamContactRequestRecord;

export type ContactRequestStatus = TeamContactRequestsStatusOptions;

/** Entrée append-only du fil à deux voix (`messages`) — shape dans `pb.d.ts`. */
export type ContactMessage = TeamContactMessageEntry;

/** Borne serveur du corps d'une réponse (caractères). */
export const CONTACT_REPLY_MAX = 2000;

export const CONTACT_REQUEST_COLLECTION = "team_contact_requests";

// ===========================================================================
//  ERREURS
// ===========================================================================

/** Écriture de demande de contact tentée sans session. */
export class ContactRequestsAuthRequiredError extends Error {
  constructor() {
    super("Authentification requise pour gérer les demandes de contact");
    this.name = "ContactRequestsAuthRequiredError";
  }
}

/** Réponse vide ou trop longue : refusée avant l'appel réseau. */
export class ContactReplyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContactReplyValidationError";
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
  if (!userId) throw new ContactRequestsAuthRequiredError();
  return userId;
}

/** Normalise un corps de réponse : fins de ligne LF, trim des bords. */
export function normalizeContactReplyBody(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n?/g, "\n").trim();
}

/**
 * Lit `messages` de façon défensive : tableau déjà parsé (API REST), chaîne
 * JSON (record JSVM) ou absence → tableau d'entrées normalisées. Miroir de
 * `lib/team-conversation.js` : `author` absent ou inconnu vaut `team`,
 * `emailOk` ne vaut que pour un message d'équipe (toujours faux pour un
 * visiteur).
 */
export function parseContactMessages(raw: unknown): ContactMessage[] {
  let value = raw;
  if (typeof value === "string") {
    if (!value) return [];
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];

  const messages: ContactMessage[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const author = item.author === "visitor" ? "visitor" : "team";
    messages.push({
      at: String(item.at ?? ""),
      author,
      byName: String(item.byName ?? ""),
      body: String(item.body ?? ""),
      emailOk: author === "team" && item.emailOk === true,
    });
  }
  return messages;
}

/** Tri d'affichage : dernière activité décroissante, création en départage. */
export function sortContactRequests(items: ContactRequest[]): ContactRequest[] {
  return [...items].sort((left, right) => {
    const updated = String(right.updated ?? "").localeCompare(
      String(left.updated ?? ""),
    );
    if (updated !== 0) return updated;
    const created = String(right.created ?? "").localeCompare(
      String(left.created ?? ""),
    );
    if (created !== 0) return created;
    return String(left.id).localeCompare(String(right.id));
  });
}

// ===========================================================================
//  LECTURE
// ===========================================================================

/**
 * Demandes d'une équipe, de la dernière activité à la plus ancienne.
 *
 * `requestKey: null` : la clé d'auto-annulation du SDK est `METHODE + chemin`
 * (la query n'y entre pas). Deux lectures concurrentes de cette collection
 * pour deux équipes différentes partagent donc la même clé et la seconde
 * annule la première (`ClientResponseError` isAbort) — patron `pb-locks.ts`.
 */
export async function listTeamContactRequests(
  teamId: string,
): Promise<ContactRequest[]> {
  const records = await pb
    .collection(CONTACT_REQUEST_COLLECTION)
    .getFullList<ContactRequest>({
      filter: pb.filter("team = {:team}", { team: teamId }),
      sort: "-updated",
      requestKey: null,
    });
  return sortContactRequests(records);
}

/** Demande fraîche par identifiant (page détail, relecture après réponse). */
export async function getContactRequest(id: string): Promise<ContactRequest> {
  return pb
    .collection(CONTACT_REQUEST_COLLECTION)
    .getOne<ContactRequest>(id, { requestKey: null });
}

// ===========================================================================
//  ÉCRITURE
// ===========================================================================

/**
 * Passe une demande de `new` à `read` par update partiel `{ status: "read" }`
 * (seule transition permise par la règle update ; un record complet périmé
 * serait refusé par les gardes `:changed`).
 *
 * @throws ContactRequestsAuthRequiredError sans session
 */
export async function markContactRequestRead(
  id: string,
): Promise<ContactRequest> {
  requireUserId();
  return pb
    .collection(CONTACT_REQUEST_COLLECTION)
    .update<ContactRequest>(id, { status: "read" });
}

/**
 * Archive une demande (membres) par update partiel `{ status: "archived" }`.
 *
 * @throws ContactRequestsAuthRequiredError sans session
 */
export async function archiveContactRequest(
  id: string,
): Promise<ContactRequest> {
  requireUserId();
  return pb
    .collection(CONTACT_REQUEST_COLLECTION)
    .update<ContactRequest>(id, { status: "archived" });
}

/**
 * Supprime définitivement une demande (owners). Effacement réel, pas de
 * tombstone : collection hors moteur de sync.
 *
 * @throws ContactRequestsAuthRequiredError sans session
 */
export async function removeContactRequest(id: string): Promise<void> {
  requireUserId();
  await pb.collection(CONTACT_REQUEST_COLLECTION).delete(id);
}

/**
 * Envoie une réponse au visiteur par la route serveur `contact-reply` :
 * email (`Reply-To` = adresse de l'équipe selon disponibilité), entrée
 * append-only `{ at, byName, body, emailOk: true }`, statut `answered`.
 * Une réponse réussie exige que le serveur ait écrit ; l'échec SMTP laisse la
 * demande inchangée.
 *
 * @throws ContactRequestsAuthRequiredError sans session
 * @throws ContactReplyValidationError corps vide ou au-delà de 2000 caractères
 */
export async function replyToContactRequest(
  requestId: string,
  body: string,
): Promise<void> {
  requireUserId();
  const id = String(requestId ?? "").trim();
  if (!id) {
    throw new ContactReplyValidationError("Demande de contact introuvable.");
  }
  const replyBody = normalizeContactReplyBody(body);
  if (!replyBody) {
    throw new ContactReplyValidationError("La réponse ne peut pas être vide.");
  }
  if (replyBody.length > CONTACT_REPLY_MAX) {
    throw new ContactReplyValidationError(
      `La réponse ne doit pas dépasser ${CONTACT_REPLY_MAX} caractères.`,
    );
  }
  await pb.send("/api/enka/contact-reply", {
    method: "POST",
    body: { requestId: id, body: replyBody },
  });
}
