/**
 * Cycle de vie des emprunts de matériel — règles pures, sans UI ni store.
 *
 * La phase est **dérivée** de `status`, des dates et de la journée locale :
 * aucun statut « en retard » n'est persisté. Le gel est **champ par champ** :
 * début, fin, items, notes, annulation, retour et suppression ont chacun leur
 * fenêtre, au lieu du gel tout-ou-rien historique.
 *
 * `endDate` est la promesse de retour ; `expectedReturnDate` la prévision
 * annoncée par l'emprunteur ; `returnedAt` le fait. La fin effective — celle
 * qui pilote la phase, la disponibilité et les réservations impactées — est la
 * plus tardive des deux premières.
 */
import type {
  MaterielLoanItem,
  MaterielLoanModification,
} from "$lib/types/materiel.types";
import { addCalendarDays, toInputDate, todayInputDate } from "./date-helpers";

export type LoanPhase =
  "asked" | "upcoming" | "in_progress" | "late" | "returned" | "canceled";

export interface LoanLifecycleInput {
  id: string;
  status: string | null;
  startDate: string | null;
  endDate: string | null;
  expectedReturnDate?: string | null;
  returnedAt?: string | null;
  /** Tri déterminé : compare uniquement, n'ordonne jamais par insertion. */
  created?: string | null;
  updated?: string | null;
}

export interface LoanWithLifecycleItems extends LoanLifecycleInput {
  id: string;
  responsibleName?: string | null;
  materielItems: MaterielLoanItem[];
}

export interface LoanEditPolicy {
  phase: LoanPhase;
  canEditStartDate: boolean;
  canEditEndDate: boolean;
  canEditItems: boolean;
  canEditNotes: boolean;
  canEditEvent: boolean;
  /** Annulation (ou retrait d'une demande) jusqu'au jour de début inclus. */
  canCancel: boolean;
  /** « Emprunt non effectué » : après le jour de début, avant tout retour. */
  canNonOccurrence: boolean;
  /** Déclarer un retour (le prêt est accepté et non rendu). */
  canReturn: boolean;
  /** Ouvrir la fiche de retour (prêt accepté ou déjà rendu). */
  canViewReturn: boolean;
  /** Annoncer / ajuster une date de retour tardive. */
  canAnnounceLateReturn: boolean;
  /** Carte « Retour annoncé » visible : geste ouvert ou date déjà consignée. */
  canViewAnnouncedReturn: boolean;
  /** Suppression réservée aux archives annulées / refusées. */
  canDelete: boolean;
  /** Au moins un champ est modifiable : le dossier peut enregistrer. */
  canEditAny: boolean;
  defaultView: "reservation" | "return";
}

/**
 * Fenêtre pendant laquelle un prêt occupe le matériel.
 * - `none` : aucun blocage (annulé, refusé, rendu sans date…).
 * - `until` : dernier jour bloqué inclus ; la première journée disponible est
 *   le lendemain.
 * - `unbounded` : prêt échu sans retour ni date annoncée future — rien n'est
 *   réservable tant qu'il n'est pas rendu ou qu'une date n'est pas annoncée.
 */
export type LoanBlockingWindow =
  { kind: "none" } | { kind: "until"; lastDay: string } | { kind: "unbounded" };

export interface ImpactedLoan {
  loan: LoanWithLifecycleItems;
  /** Items partagés avec le prêt courant, dans les quantités de l'autre prêt. */
  items: MaterielLoanItem[];
}

const RETURNED_STATUSES = new Set(["completed", "returned", "archived"]);
const CANCELED_STATUSES = new Set(["canceled", "refused"]);

/**
 * Statuts terminaux — clôture tamponnée (`completedAt`/`completedBy*`) à toute
 * transition entrante. Le client ne produit que `completed` (retour),
 * `canceled` et `refused` ; `returned`/`archived` sont les terminaux
 * historiques lus par la phase « Retourné » (aucun écrivain actuel), inclus
 * pour que le hook serveur tamponne aussi leurs transitions.
 */
export const TERMINAL_LOAN_STATUSES = [
  "completed",
  "canceled",
  "refused",
  "returned",
  "archived",
] as const;

export function isTerminalLoanStatus(
  status: string | null | undefined,
): boolean {
  return (
    !!status && (TERMINAL_LOAN_STATUSES as readonly string[]).includes(status)
  );
}

/**
 * Identité de référence du prêt : responsable, sinon emprunteur, sinon
 * créateur. C'est elle que le journal `modifications` exclut — seul un acteur
 * différent laisse une entrée. `null` si la donnée historique ne porte aucune
 * identité (abstention, jamais d'attribution déduite).
 */
export function getLoanReferenceIdentity(loan: {
  responsibleId?: string | null;
  borrowerUser?: string | null;
  createdBy?: string | null;
}): string | null {
  return loan.responsibleId || loan.borrowerUser || loan.createdBy || null;
}

/**
 * Noms uniques, dans l'ordre du journal, des acteurs tiers ayant modifié le
 * prêt — hors identité de référence. Les entrées sans nom affichable sont
 * sautées (snapshot vide côté serveur quand le compte n'a pas de nom).
 */
export function getLoanOtherModifierNames(loan: {
  modifications?: MaterielLoanModification[] | null;
  responsibleId?: string | null;
  borrowerUser?: string | null;
  createdBy?: string | null;
}): string[] {
  const reference = getLoanReferenceIdentity(loan);
  const names: string[] = [];
  for (const entry of loan.modifications ?? []) {
    if (reference && entry.actorId === reference) continue;
    const name = entry.actorName?.trim() ?? "";
    if (!name || names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

export interface LoanClosureInfo {
  /** Snapshot du nom de qui a clos, ou `null` (inconnu/historique). */
  byName: string | null;
  /** Instant de clôture, ou `null` (inconnu/historique). */
  at: string | null;
}

/**
 * Tampon de clôture d'un prêt, ou `null` quand ni nom ni date ne sont
 * consignés (prêt ouvert, ou clos avant la migration de traçabilité —
 * abstention historique préservée).
 */
export function getLoanClosure(loan: {
  completedByName?: string | null;
  completedAt?: string | null;
}): LoanClosureInfo | null {
  const byName = loan.completedByName?.trim() ? loan.completedByName : null;
  const at = loan.completedAt || null;
  if (!byName && !at) return null;
  return { byName, at };
}

function latestDay(a: string, b: string): string {
  return a >= b ? a : b;
}

/**
 * Fin effective du prêt : la plus tardive entre la promesse (`endDate`) et la
 * prévision (`expectedReturnDate`). Une date annoncée ne raccourcit jamais la
 * promesse, même si la donnée est incohérente.
 */
export function getLoanEffectiveEndDay(
  loan: LoanLifecycleInput,
): string | null {
  const end = toInputDate(loan.endDate);
  const announced = toInputDate(loan.expectedReturnDate);
  if (end && announced) return latestDay(end, announced);
  return announced || end || null;
}

/** Phase d'affichage dérivée — jamais persistée. Le retard se lit sur la
 * promesse (`endDate`) : une date annoncée future ne supprime pas le statut
 * « En retard », elle pilote la disponibilité. */
export function getLoanPhase(
  loan: LoanLifecycleInput,
  now: Date = new Date(),
): LoanPhase {
  const status = loan.status;

  if (status && CANCELED_STATUSES.has(status)) return "canceled";
  if (loan.returnedAt) return "returned";
  if (status && RETURNED_STATUSES.has(status)) return "returned";
  if (status === "asked") return "asked";

  // Statut inconnu : on le traite comme une préparation, jamais comme un prêt
  // actif — la disponibilité, elle, ne bloque que `asked` et `accepted`.
  if (status !== "accepted" && status !== null) return "asked";

  const today = todayInputDate(now);
  const start = toInputDate(loan.startDate);
  const promiseEnd = toInputDate(loan.endDate);

  if (start && today < start) return "upcoming";
  if (!start && !promiseEnd) return "in_progress";
  if (promiseEnd && today > promiseEnd) return "late";
  return "in_progress";
}

/**
 * Politique d'édition champ par champ.
 *
 * - avant le début : dates, items, notes et événement libres ;
 * - jour de début : items et annulation encore ouverts, début figé ;
 * - après le début : seuls `endDate` et le retour annoncé restent ajustables ;
 * - échu : plus rien n'est éditable, le retour ou « Emprunt non effectué »
 *   clôturent ;
 * - retourné / annulé / refusé : lecture seule.
 */
/**
 * Rang de préférence d'un prêt de réservation, du meilleur candidat au pire :
 * éditable, préparation ou en cours non éditable, à venir non éditable, puis
 * retourné figé. La phase `canceled` (annulé ou refusé) est exclue avant ce tri.
 */
function reservationRank(
  loan: LoanLifecycleInput,
  policy: LoanEditPolicy,
): number {
  if (policy.canEditItems) return 0;
  if (
    policy.phase === "asked" ||
    policy.phase === "in_progress" ||
    policy.phase === "late"
  ) {
    return 1;
  }
  if (policy.phase === "upcoming") return 2;
  return 3;
}

function compareReservationCandidates(
  left: LoanLifecycleInput,
  right: LoanLifecycleInput,
  now: Date,
): number {
  const leftPolicy = getLoanEditPolicy(left, now);
  const rightPolicy = getLoanEditPolicy(right, now);
  const byRank =
    reservationRank(left, leftPolicy) - reservationRank(right, rightPolicy);
  if (byRank !== 0) return byRank;

  const leftDate = toInputDate(left.startDate) || "9999-12-31";
  const rightDate = toInputDate(right.startDate) || "9999-12-31";
  if (leftDate !== rightDate) return leftDate < rightDate ? -1 : 1;

  const leftUpdated = left.updated ?? "";
  const rightUpdated = right.updated ?? "";
  if (leftUpdated !== rightUpdated) return leftUpdated > rightUpdated ? -1 : 1;

  if (left.id !== right.id) return left.id < right.id ? -1 : 1;
  return 0;
}

/**
 * Sélectionne LE prêt de réservation d'une équipe pour un événement. Les prêts
 * annulés/refusés (phase `canceled`) sont ignorés : une re-réservation en crée
 * un nouveau et l'ancien reste dans les archives. Parmi les candidats restants,
 * un prêt éditable/actif l'emporte sur un prêt retourné figé ; à rang égal,
 * le plus proche (`startDate` croissant, puis `updated` décroissant, puis `id`)
 * départage de façon indépendante de l'ordre d'entrée.
 */
export function getTeamEventReservationLoan<
  T extends LoanLifecycleInput & {
    ownerId: string | null;
    eventId: string | null;
  },
>(
  loans: readonly T[],
  teamId: string,
  eventId: string,
  now: Date = new Date(),
): T | null {
  const candidates = loans.filter((loan) => {
    if (loan.ownerId !== teamId || loan.eventId !== eventId) return false;
    return getLoanPhase(loan, now) !== "canceled";
  });
  if (candidates.length === 0) return null;
  return [...candidates].sort((left, right) =>
    compareReservationCandidates(left, right, now),
  )[0];
}

export function getLoanEditPolicy(
  loan: LoanLifecycleInput,
  now: Date = new Date(),
): LoanEditPolicy {
  const phase = getLoanPhase(loan, now);
  const status = loan.status;
  const accepted = status === "accepted";
  const start = toInputDate(loan.startDate);
  const today = todayInputDate(now);
  const asked = phase === "asked";
  const upcoming = phase === "upcoming";
  const inProgress = phase === "in_progress";
  const late = phase === "late";
  const startDay = accepted && inProgress && start === today;
  const afterStart =
    accepted && ((inProgress && !!start && today > start) || late);
  // Un prêt confirmé sans date de début est une donnée incomplète : on laisse
  // le formulaire la réparer tant que la fin ne l'a pas rendu échu.
  const missingStart = accepted && !start;
  const reservationEditable = asked || upcoming || (missingStart && !late);

  const canEditStartDate = reservationEditable;
  const canEditEndDate = reservationEditable || (accepted && inProgress);
  const canEditItems = reservationEditable || startDay;
  const canEditNotes = reservationEditable;
  const canEditEvent = reservationEditable;
  const canCancel = reservationEditable || startDay;
  const canNonOccurrence = afterStart;
  const canReturn = accepted;
  const canViewReturn = accepted || phase === "returned";
  // L'annonce est une prévision : elle est ouverte dès après le jour de début,
  // pas seulement une fois la promesse dépassée.
  const canAnnounceLateReturn = accepted && afterStart;
  const canViewAnnouncedReturn =
    canAnnounceLateReturn || !!toInputDate(loan.expectedReturnDate);
  const canDelete = phase === "canceled";

  return {
    phase,
    canEditStartDate,
    canEditEndDate,
    canEditItems,
    canEditNotes,
    canEditEvent,
    canCancel,
    canNonOccurrence,
    canReturn,
    canViewReturn,
    canAnnounceLateReturn,
    canViewAnnouncedReturn,
    canDelete,
    canEditAny:
      canEditStartDate ||
      canEditEndDate ||
      canEditItems ||
      canEditNotes ||
      canEditEvent,
    defaultView: phase === "returned" || afterStart ? "return" : "reservation",
  };
}

/**
 * Droit d'édition du champ « Événement lié » d'un prêt existant : politique de
 * phase (`getLoanEditPolicy`) plus autorité d'identité — seul le créateur du
 * prêt peut modifier l'événement lié, quand bien même la règle API autorise
 * tout membre de l'équipe propriétaire. Un `createdBy` vide (données
 * historiques) retombe sur `borrowerUser` ; sans utilisateur courant ni
 * identité du prêt, l'édition est refusée.
 */
export function canEditLoanEvent(
  loan: LoanLifecycleInput & {
    createdBy?: string | null;
    borrowerUser?: string | null;
  },
  currentUserId: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!currentUserId) return false;
  const creatorId = loan.createdBy || loan.borrowerUser || null;
  if (!creatorId || creatorId !== currentUserId) return false;
  return getLoanEditPolicy(loan, now).canEditEvent;
}

export interface LoanEventPatch {
  eventId?: string | null;
  eventName?: string | null;
}

/**
 * Delta d'événement lié entre le prêt chargé et la sélection du formulaire.
 * `selectedEvent` est l'événement résolu dans le store, ou `null` s'il y est
 * absent : dans ce cas, à sélection inchangée, le snapshot `eventName` est
 * conservé (jamais écrasé à null). Un changement d'identifiant porte les deux
 * champs ; un simple renommage d'un événement visible ne porte que le nom.
 */
export function getLoanEventPatch(
  existing: { eventId?: string | null; eventName?: string | null },
  selectedEventId: string | null | undefined,
  selectedEvent: { name?: string | null } | null,
): LoanEventPatch {
  const nextId = selectedEventId ?? null;
  const currentId = existing.eventId ?? null;
  if (nextId !== currentId) {
    return { eventId: nextId, eventName: selectedEvent?.name ?? null };
  }
  if (!selectedEvent) return {};
  const nextName = selectedEvent.name ?? null;
  if (nextName !== (existing.eventName ?? null)) {
    return { eventName: nextName };
  }
  return {};
}

/**
 * Égalité sémantique d'une liste de matériels de prêt : identifiants et
 * quantités, sans tenir compte de l'ordre ni du snapshot de nom.
 */
export function loanMaterielsEqual(
  left: readonly { materielId: string; quantity: number }[],
  right: readonly { materielId: string; quantity: number }[],
): boolean {
  const toMap = (
    items: readonly { materielId: string; quantity: number }[],
  ): Map<string, number> => {
    const map = new Map<string, number>();
    for (const item of items) map.set(item.materielId, item.quantity);
    return map;
  };
  const leftMap = toMap(left);
  const rightMap = toMap(right);
  if (leftMap.size !== rightMap.size) return false;
  for (const [materielId, quantity] of leftMap) {
    if (rightMap.get(materielId) !== quantity) return false;
  }
  return true;
}

/**
 * Journée locale d'un horodatage de retour. `returnedAt` est un fait horodaté,
 * contrairement aux dates sans heure (`startDate`/`endDate`) : on lit la
 * journée locale de l'instant, pas la date lexicale UTC.
 */
function returnedLocalDay(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? toInputDate(value)
    : todayInputDate(date);
}

/**
 * Fenêtre d'occupation utilisée par la disponibilité. Un prêt rendu libère le
 * matériel le jour même de `returnedAt` (dernier jour bloqué : la veille).
 */
export function getLoanBlockingWindow(
  loan: LoanLifecycleInput,
  now: Date = new Date(),
): LoanBlockingWindow {
  const status = loan.status;
  if (status && CANCELED_STATUSES.has(status)) return { kind: "none" };

  const start = toInputDate(loan.startDate);
  if (!start) return { kind: "none" };

  const returned = returnedLocalDay(loan.returnedAt ?? null);
  if (returned) {
    const lastDay = addCalendarDays(returned, -1);
    return lastDay >= start ? { kind: "until", lastDay } : { kind: "none" };
  }

  if (status && RETURNED_STATUSES.has(status)) return { kind: "none" };
  if (status !== "asked" && status !== "accepted") return { kind: "none" };

  const end = getLoanEffectiveEndDay(loan);
  if (!end) {
    // Un prêt confirmé sans date de fin est une occupation ouverte : bloquer
    // toute période future est la lecture conservatrice. Une demande en
    // attente sans date ne bloque rien (aucune période calculable).
    return status === "accepted" ? { kind: "unbounded" } : { kind: "none" };
  }

  if (status === "asked") return { kind: "until", lastDay: end };

  const today = todayInputDate(now);
  return end < today ? { kind: "unbounded" } : { kind: "until", lastDay: end };
}

/**
 * Le prêt occupe-t-il la période demandée ? Remplace le chevauchement
 * brut `startDate..endDate` : un prêt échu non rendu bloque toute période
 * future, une date annoncée repousse la libération.
 */
export function loanBlocksPeriod(
  loan: LoanLifecycleInput,
  periodStart: string,
  periodEnd: string,
  now: Date = new Date(),
): boolean {
  const blockingWindow = getLoanBlockingWindow(loan, now);
  if (blockingWindow.kind === "none") return false;

  const start = toInputDate(loan.startDate);
  if (!start) return false;
  if (periodEnd < start) return false;
  if (blockingWindow.kind === "unbounded") return true;
  return periodStart <= blockingWindow.lastDay;
}

/**
 * Réservations impactées par le prolongement effectif du prêt courant.
 *
 * La fenêtre d'impact commence le lendemain de la promesse (`endDate + 1`) et
 * court jusqu'à la fin effective : date annoncée, ou infini pour un prêt échu
 * sans annonce. Seuls les prêts `accepted` puis `asked` qui partagent au moins
 * un matériel sont retenus ; le prêt courant est exclu. Les quantités portées
 * sont celles **en conflit** — le minimum des deux demandes sur le matériel —,
 * pas la demande de l'autre prêt. Tri : acceptés avant demandes, puis date de
 * début.
 */
export function getImpactedLoans(
  loan: LoanWithLifecycleItems,
  allLoans: LoanWithLifecycleItems[],
  now: Date = new Date(),
): ImpactedLoan[] {
  const currentWindow = getLoanBlockingWindow(loan, now);
  if (currentWindow.kind === "none") return [];

  const promiseEnd = toInputDate(loan.endDate);
  const loanStart = toInputDate(loan.startDate);
  const extensionStart = promiseEnd
    ? addCalendarDays(promiseEnd, 1)
    : loanStart;
  if (!extensionStart) return [];

  const extensionEnd =
    currentWindow.kind === "unbounded" ? null : currentWindow.lastDay;
  if (extensionEnd && extensionEnd < extensionStart) return [];

  const currentItems = new Map(
    loan.materielItems.map((item) => [item.materielId, item]),
  );

  const impacted: ImpactedLoan[] = [];
  for (const other of allLoans) {
    if (other.id === loan.id) continue;
    if (other.status !== "accepted" && other.status !== "asked") continue;

    const otherStart = toInputDate(other.startDate);
    if (!otherStart) continue;

    const otherWindow = getLoanBlockingWindow(other, now);
    if (otherWindow.kind === "none") continue;
    const otherEnd =
      otherWindow.kind === "unbounded" ? null : otherWindow.lastDay;

    // Chevauchement avec [extensionStart, extensionEnd] (infini si null).
    if (extensionEnd && otherStart > extensionEnd) continue;
    if (otherEnd && otherEnd < extensionStart) continue;

    const items: MaterielLoanItem[] = [];
    for (const item of other.materielItems) {
      const current = currentItems.get(item.materielId);
      if (!current) continue;
      const quantity = Math.min(current.quantity, item.quantity);
      if (quantity > 0) items.push({ ...item, quantity });
    }
    if (items.length === 0) continue;

    impacted.push({ loan: other, items });
  }

  return impacted.sort((a, b) => {
    const acceptedRank = (status: string | null) =>
      status === "accepted" ? 0 : 1;
    const byStatus = acceptedRank(a.loan.status) - acceptedRank(b.loan.status);
    if (byStatus !== 0) return byStatus;
    const aStart = toInputDate(a.loan.startDate) ?? "";
    const bStart = toInputDate(b.loan.startDate) ?? "";
    return aStart.localeCompare(bStart) || a.loan.id.localeCompare(b.loan.id);
  });
}
