/**
 * Route serveur `POST /api/enka/event-loan-reduce` : un participant de
 * l'événement réduit (jamais n'augmente) les items d'un prêt d'une autre
 * équipe lié à cet événement. La quantité envoyée est la quantité CIBLE
 * (≥ 0) ; la route valide décroissance, participation et phase éditable,
 * puis amende prêt et projections en une transaction. L'erreur serveur
 * (400/403, message métier français) voyage dans `response.message` —
 * l'appelant la remonte telle quelle (`responseMessageOf`).
 *
 * `clientToday` : le jour LOCAL courant (`todayInputDate`), que le serveur
 * n'accepte qu'à ±1 jour de son jour UTC pour calculer la phase éditable
 * (les dates du prêt sont des jours calendaires locaux côté client). Un
 * appelant peut le fournir explicitement (tests) ; sinon il est dérivé au
 * moment de l'envoi.
 */
import { pb } from "$lib/db-sync/pb-sync";
import { todayInputDate } from "$lib/utils/date-helpers";
import type { MaterielLoanItem } from "$lib/types/materiel.types";

export interface EventLoanReduceItem {
  materielId: string;
  quantity: number;
}

export interface EventLoanReduceResult {
  ok: true;
  loanId: string;
  items: MaterielLoanItem[];
}

export async function reduceEventLoan(payload: {
  eventId: string;
  loanId: string;
  items: EventLoanReduceItem[];
  clientToday?: string;
}): Promise<EventLoanReduceResult> {
  return pb.send<EventLoanReduceResult>("/api/enka/event-loan-reduce", {
    method: "POST",
    body: {
      eventId: payload.eventId,
      loanId: payload.loanId,
      items: payload.items,
      clientToday: payload.clientToday ?? todayInputDate(),
    },
  });
}
