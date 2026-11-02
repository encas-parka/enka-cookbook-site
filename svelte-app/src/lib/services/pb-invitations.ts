/**
 * Services pour la gestion des invitations — PocketBase
 *
 * createShareLink : CRUD direct sur la collection share_links
 * redeemShareLink : appelle la route custom PB /api/enka/join-event
 *                   (le hook server-side pose l'invitation : entrée au
 *                   registre en statut invité, accès via guestUsers[])
 */

import { db, pb, type JoinLinkRow } from "$lib/db-sync/pb-sync";

/**
 * Génère un share link pour un événement.
 * Le lien est multi-utilisateurs : il reste actif tant que isActive = true.
 *
 * @param eventId - ID de l'événement
 * @param createdBy - userId du créateur du lien
 * @returns { id: string } — l'ID du share_link (= linkId dans l'URL /join/:linkId)
 */
export async function createShareLink(
  eventId: string,
  createdBy: string,
): Promise<{ id: string }> {
  const record = await pb.collection("share_links").create({
    target_id: eventId,
    link_type: "event",
    isActive: true,
    token: "", // pas besoin de token — l'ID du record sert de token
    createdBy,
  });

  return { id: record.id };
}

/**
 * Garantie « chaque événement porte son lien » : retourne les liens actifs
 * de l'événement, en créant le premier s'il n'en possède pas. Point de
 * passage unique de cette garantie — l'appel n'orchestre rien lui-même.
 */
export async function getOrEnsureShareLinks(
  eventId: string,
  createdBy: string,
): Promise<string[]> {
  const existing = await getEventShareLinks(eventId);
  if (existing.length > 0) {
    return existing;
  }
  const link = await createShareLink(eventId, createdBy);
  return [link.id];
}

/**
 * Retourne le lien actif de l'événement (créé s'il n'en possède pas) —
 * la variante mono-lien des usages non affichants (store, naissance).
 */
export async function getOrCreateShareLink(
  eventId: string,
  createdBy: string,
): Promise<{ id: string }> {
  const links = await getOrEnsureShareLinks(eventId, createdBy);
  return { id: links[0] };
}

/**
 * Régénère le lien : désactive tous les liens actifs de l'événement puis en
 * crée un neuf — remède au cas de lien divulgué (les usages passés du lien
 * précédent ne sont pas rappelés).
 */
export async function regenerateShareLink(
  eventId: string,
  createdBy: string,
): Promise<{ id: string }> {
  const active = await getEventShareLinks(eventId);
  for (const linkId of active) {
    await deactivateShareLink(linkId);
  }
  return createShareLink(eventId, createdBy);
}

/**
 * Utilise un share link pour rejoindre un événement.
 * Appelle la route custom PB qui pose l'invitation côté serveur : entrée au
 * registre en statut invité (le bandeau porte la confirmation) et accès via
 * guestUsers[]. Idempotent — re-joindre ne duplique rien.
 *
 * @param linkId - ID du share_link (= UUID dans l'URL /join/:linkId)
 * @param _userId - ID de l'utilisateur courant (inutilisé — PB lit e.auth)
 * @returns { eventId: string }
 */
export async function redeemShareLink(
  linkId: string,
  _userId: string,
): Promise<{ eventId: string }> {
  const result = await pb.send("/api/enka/join-event", {
    method: "POST",
    body: { linkId },
  });

  return { eventId: result.eventId };
}

/**
 * Récupère les share links d'un événement.
 */
export async function getEventShareLinks(eventId: string): Promise<string[]> {
  const links = await pb.collection("share_links").getFullList({
    filter: pb.filter("target_id = {:eventId} && isActive = true", {
      eventId,
    }),
    sort: "-created",
  });

  return links.map((l) => l.id);
}

/**
 * Désactive un share link.
 */
export async function deactivateShareLink(linkId: string): Promise<void> {
  await pb.collection("share_links").update(linkId, { isActive: false });
}

// =============================================================================
// CACHE LOCAL joinLinks (Dexie — liens déjà rejoints sur cet appareil)
// =============================================================================

/**
 * Lit le cache local des liens rejoints — `undefined` si le lien n'a jamais
 * été utilisé sur cet appareil.
 */
export async function getCachedJoinLink(
  linkId: string,
): Promise<JoinLinkRow | undefined> {
  return db.joinLinks.get(linkId);
}

/**
 * Marque le lien comme utilisé dans le cache local (après un redeem réussi)
 * — les visites suivantes du lien court-circuitent le redeem et redirigent
 * directement vers l'événement.
 */
export async function markJoinLinkUsed(
  linkId: string,
  eventId: string,
): Promise<void> {
  await db.joinLinks.put({
    linkId,
    eventId,
    joinedAt: new Date().toISOString(),
  });
}
