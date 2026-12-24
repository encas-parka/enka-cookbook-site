/**
 * Libellés et tons d'affichage des statuts d'une demande de contact.
 * Aucun accès réseau ni store : partagé par le tableau de bord, la liste et
 * le détail (un seul vocabulaire affiché).
 */

import type { ContactRequestStatus } from "$lib/services/pb-contact-requests";

const STATUS_LABELS: Record<ContactRequestStatus, string> = {
  new: "Nouvelle",
  read: "Lue",
  answered: "Répondue",
  archived: "Archivée",
};

const STATUS_BADGE_CLASSES: Record<ContactRequestStatus, string> = {
  new: "badge-secondary",
  read: "badge-ghost",
  answered: "badge-success",
  archived: "badge-ghost",
};

export function contactRequestStatusLabel(status: string): string {
  return STATUS_LABELS[status as ContactRequestStatus] ?? status;
}

export function contactRequestStatusBadgeClass(status: string): string {
  return STATUS_BADGE_CLASSES[status as ContactRequestStatus] ?? "badge-ghost";
}

/**
 * Formate une date PocketBase (`YYYY-MM-DD HH:mm:ss.SSSZ`) ou ISO en français.
 * La conversion se fait en heure locale ; une chaîne invalide rend `""`.
 */
export function formatContactRequestDate(
  value: string | null | undefined,
  withTime = false,
): string {
  if (!value) return "";
  const iso = value.includes("T") ? value : value.replace(" ", "T");
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}
