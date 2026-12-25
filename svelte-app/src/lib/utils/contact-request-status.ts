/**
 * Libellés et tons d'affichage des statuts d'une demande de contact.
 * Aucun accès réseau ni store : partagé par le tableau de bord, la liste et
 * le détail (un seul vocabulaire affiché).
 */

import type { ContactRequestStatus } from "$lib/services/pb-contact-requests";
import { formatDateDayMonthShort, toInputDate } from "$lib/utils/date-helpers";

const STATUS_LABELS: Record<ContactRequestStatus, string> = {
  new: "À traiter",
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

export const CONTACT_REQUEST_TYPE_EVENT_LABEL = "Proposition d'événement";
export const CONTACT_REQUEST_TYPE_OTHER_LABEL = "Autre demande";

export function contactRequestStatusLabel(status: string): string {
  return STATUS_LABELS[status as ContactRequestStatus] ?? status;
}

export function contactRequestStatusBadgeClass(status: string): string {
  return STATUS_BADGE_CLASSES[status as ContactRequestStatus] ?? "badge-ghost";
}

/**
 * Libellé du type de demande pour les badges : seule la proposition
 * d'événement se signale (`""` pour `other`, absent ou inconnu).
 */
export function contactRequestTypeLabel(
  type: string | null | undefined,
): string {
  return type === "event" ? CONTACT_REQUEST_TYPE_EVENT_LABEL : "";
}

/**
 * Formate une date PocketBase (`YYYY-MM-DD HH:mm:ss.SSSZ`) ou ISO en français.
 * Délègue à `formatDateDayMonthShort` (heure locale, `""` si invalide).
 */
export function formatContactRequestDate(
  value: string | null | undefined,
  withTime = false,
): string {
  return formatDateDayMonthShort(value ?? null, { withTime });
}

/**
 * Formate la date d'un événement proposé en jour complet (`12 mars 2026`),
 * à partir du jour lexical `YYYY-MM-DD` sans bascule UTC ; `""` si illisible.
 */
export function formatContactRequestEventDate(
  value: string | null | undefined,
): string {
  const day = toInputDate(value);
  if (!day) return "";
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
