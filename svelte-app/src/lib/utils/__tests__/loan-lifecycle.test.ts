import { describe, it, expect } from "vitest";
import {
  canEditLoanEvent,
  getImpactedLoans,
  getLoanBlockingWindow,
  getLoanClosure,
  getLoanEditPolicy,
  getLoanEventPatch,
  getLoanOtherModifierNames,
  getLoanPhase,
  getLoanReferenceIdentity,
  getTeamEventReservationLoan,
  isTerminalLoanStatus,
  loanBlocksPeriod,
  loanMaterielsEqual,
  type LoanWithLifecycleItems,
} from "../loan-lifecycle";
import type { MaterielLoanItem } from "$lib/types/materiel.types";
import { addCalendarDays, todayInputDate } from "../date-helpers";

/** Journée de référence locale : 12 novembre 2026, midi. */
const NOW = new Date("2026-11-12T12:00:00");

function item(
  materielId: string,
  quantity = 1,
  materielName = "Matériel",
): MaterielLoanItem {
  return { materielId, materielName, quantity };
}

function makeLoan(
  overrides: Partial<LoanWithLifecycleItems> = {},
): LoanWithLifecycleItems {
  return {
    id: "loan-a",
    status: "accepted",
    startDate: "2026-11-10",
    endDate: "2026-11-15",
    expectedReturnDate: null,
    returnedAt: null,
    responsibleName: "Alice",
    materielItems: [item("m1", 2, "Verres")],
    ...overrides,
  };
}

describe("getLoanPhase — phase dérivée du statut, des dates et de la journée", () => {
  it("une demande en attente reste « En attente », même avec des dates passées", () => {
    const loan = makeLoan({
      status: "asked",
      startDate: "2026-11-01",
      endDate: "2026-11-02",
    });
    expect(getLoanPhase(loan, NOW)).toBe("asked");
  });

  it("accepté avant le début : À venir", () => {
    const loan = makeLoan({ startDate: "2026-11-14", endDate: "2026-11-16" });
    expect(getLoanPhase(loan, NOW)).toBe("upcoming");
  });

  it("accepté le jour du début : En cours", () => {
    const loan = makeLoan({ startDate: "2026-11-12", endDate: "2026-11-14" });
    expect(getLoanPhase(loan, NOW)).toBe("in_progress");
  });

  it("accepté le dernier jour de la promesse : En cours", () => {
    const loan = makeLoan({ startDate: "2026-11-10", endDate: "2026-11-12" });
    expect(getLoanPhase(loan, NOW)).toBe("in_progress");
  });

  it("accepté le lendemain de la promesse : En retard", () => {
    const loan = makeLoan({ startDate: "2026-11-08", endDate: "2026-11-11" });
    expect(getLoanPhase(loan, NOW)).toBe("late");
  });

  it("une date annoncée future ne supprime pas le retard : la promesse est dépassée", () => {
    const loan = makeLoan({
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      expectedReturnDate: "2026-11-20",
    });
    expect(getLoanPhase(loan, NOW)).toBe("late");
  });

  it("une date annoncée passée laisse le prêt En retard", () => {
    const loan = makeLoan({
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      expectedReturnDate: "2026-11-10",
    });
    expect(getLoanPhase(loan, NOW)).toBe("late");
  });

  it("une date annoncée antérieure à la promesse ne raccourcit pas le prêt", () => {
    const loan = makeLoan({
      startDate: "2026-11-01",
      endDate: "2026-11-15",
      expectedReturnDate: "2026-11-10",
    });
    expect(getLoanPhase(loan, NOW)).toBe("in_progress");
  });

  it("un retour enregistré prime sur le statut : Retourné", () => {
    const loan = makeLoan({
      status: "completed",
      returnedAt: "2026-11-11T09:00:00.000Z",
    });
    expect(getLoanPhase(loan, NOW)).toBe("returned");
  });

  it("un accepted portant returnedAt est un fait : Retourné", () => {
    const loan = makeLoan({ returnedAt: "2026-11-11T09:00:00.000Z" });
    expect(getLoanPhase(loan, NOW)).toBe("returned");
  });

  it("les statuts de retour legacy sont normalisés en Retourné", () => {
    expect(getLoanPhase(makeLoan({ status: "returned" }), NOW)).toBe(
      "returned",
    );
    expect(getLoanPhase(makeLoan({ status: "archived" }), NOW)).toBe(
      "returned",
    );
  });

  it("annulée et refusée : Annulée", () => {
    expect(getLoanPhase(makeLoan({ status: "canceled" }), NOW)).toBe(
      "canceled",
    );
    expect(getLoanPhase(makeLoan({ status: "refused" }), NOW)).toBe("canceled");
  });
});

describe("getLoanEditPolicy — gel champ par champ", () => {
  it("demande en attente : tout est libre, retrait possible, pas de retour", () => {
    const policy = getLoanEditPolicy(makeLoan({ status: "asked" }), NOW);
    expect(policy.canEditStartDate).toBe(true);
    expect(policy.canEditEndDate).toBe(true);
    expect(policy.canEditItems).toBe(true);
    expect(policy.canEditNotes).toBe(true);
    expect(policy.canEditEvent).toBe(true);
    expect(policy.canCancel).toBe(true);
    expect(policy.canReturn).toBe(false);
    expect(policy.canViewReturn).toBe(false);
    expect(policy.canNonOccurrence).toBe(false);
    expect(policy.canDelete).toBe(false);
    expect(policy.defaultView).toBe("reservation");
  });

  it("avant le début : dates et items libres, annulation et retour anticipé", () => {
    const policy = getLoanEditPolicy(
      makeLoan({ startDate: "2026-11-14", endDate: "2026-11-16" }),
      NOW,
    );
    expect(policy.phase).toBe("upcoming");
    expect(policy.canEditStartDate).toBe(true);
    expect(policy.canEditItems).toBe(true);
    expect(policy.canCancel).toBe(true);
    expect(policy.canReturn).toBe(true);
    expect(policy.canNonOccurrence).toBe(false);
    expect(policy.canAnnounceLateReturn).toBe(false);
    expect(policy.canEditAny).toBe(true);
    expect(policy.defaultView).toBe("reservation");
  });

  it("jour de début : début figé, items et annulation ouverts pour la dernière fois", () => {
    const policy = getLoanEditPolicy(
      makeLoan({ startDate: "2026-11-12", endDate: "2026-11-14" }),
      NOW,
    );
    expect(policy.phase).toBe("in_progress");
    expect(policy.canEditStartDate).toBe(false);
    expect(policy.canEditEndDate).toBe(true);
    expect(policy.canEditItems).toBe(true);
    expect(policy.canEditNotes).toBe(false);
    expect(policy.canCancel).toBe(true);
    expect(policy.canNonOccurrence).toBe(false);
    expect(policy.canAnnounceLateReturn).toBe(false);
    expect(policy.defaultView).toBe("reservation");
  });

  it("après le début, non échu : seuls la fin et le retour annoncé restent ajustables", () => {
    const policy = getLoanEditPolicy(
      makeLoan({ startDate: "2026-11-08", endDate: "2026-11-15" }),
      NOW,
    );
    expect(policy.phase).toBe("in_progress");
    expect(policy.canEditStartDate).toBe(false);
    expect(policy.canEditEndDate).toBe(true);
    expect(policy.canEditItems).toBe(false);
    expect(policy.canEditNotes).toBe(false);
    expect(policy.canEditEvent).toBe(false);
    expect(policy.canCancel).toBe(false);
    expect(policy.canNonOccurrence).toBe(true);
    expect(policy.canReturn).toBe(true);
    expect(policy.canAnnounceLateReturn).toBe(true);
    expect(policy.canEditAny).toBe(true);
    expect(policy.defaultView).toBe("return");
  });

  it("un prêt confirmé sans date de début reste réparable avant la fin", () => {
    const policy = getLoanEditPolicy(
      makeLoan({ startDate: null, endDate: "2026-11-15" }),
      NOW,
    );
    expect(policy.phase).toBe("in_progress");
    expect(policy.canEditStartDate).toBe(true);
    expect(policy.canEditItems).toBe(true);
    expect(policy.defaultView).toBe("reservation");
  });

  it("échu : plus rien n'est éditable ; retour ou emprunt non effectué clôturent", () => {
    const policy = getLoanEditPolicy(
      makeLoan({ startDate: "2026-11-01", endDate: "2026-11-05" }),
      NOW,
    );
    expect(policy.phase).toBe("late");
    expect(policy.canEditEndDate).toBe(false);
    expect(policy.canEditItems).toBe(false);
    expect(policy.canCancel).toBe(false);
    expect(policy.canNonOccurrence).toBe(true);
    expect(policy.canReturn).toBe(true);
    expect(policy.canAnnounceLateReturn).toBe(true);
    expect(policy.canEditAny).toBe(false);
    expect(policy.defaultView).toBe("return");
  });

  it("échu avec une date annoncée future : la promesse est figée, l'annonce ajustable", () => {
    const policy = getLoanEditPolicy(
      makeLoan({
        startDate: "2026-11-01",
        endDate: "2026-11-05",
        expectedReturnDate: "2026-11-20",
      }),
      NOW,
    );
    expect(policy.phase).toBe("late");
    expect(policy.canEditEndDate).toBe(false);
    expect(policy.canAnnounceLateReturn).toBe(true);
    expect(policy.canNonOccurrence).toBe(true);
    expect(policy.defaultView).toBe("return");
  });

  it("retourné : lecture seule, la fiche de retour reste consultable", () => {
    const policy = getLoanEditPolicy(
      makeLoan({ status: "completed", returnedAt: "2026-11-11T09:00:00.000Z" }),
      NOW,
    );
    expect(policy.canEditAny).toBe(false);
    expect(policy.canReturn).toBe(false);
    expect(policy.canViewReturn).toBe(true);
    expect(policy.canDelete).toBe(false);
    expect(policy.canViewAnnouncedReturn).toBe(false);
    expect(policy.defaultView).toBe("return");
  });

  it("retourné avec une date annoncée : la carte reste lisible en lecture seule", () => {
    const policy = getLoanEditPolicy(
      makeLoan({
        status: "completed",
        returnedAt: "2026-11-11T09:00:00.000Z",
        expectedReturnDate: "2026-11-10",
      }),
      NOW,
    );
    expect(policy.canAnnounceLateReturn).toBe(false);
    expect(policy.canViewAnnouncedReturn).toBe(true);
  });

  it("annulée : lecture seule, suppression réservée aux archives", () => {
    const policy = getLoanEditPolicy(makeLoan({ status: "canceled" }), NOW);
    expect(policy.canEditAny).toBe(false);
    expect(policy.canViewReturn).toBe(false);
    expect(policy.canDelete).toBe(true);
    expect(policy.defaultView).toBe("reservation");
  });
});

describe("getTeamEventReservationLoan — prêt actif d'une team pour un event", () => {
  const TEAM = "team-1";
  const EVENT = "event-1";

  function reservationLoan(
    overrides: Partial<
      LoanWithLifecycleItems & {
        ownerId: string | null;
        eventId: string | null;
      }
    > = {},
  ): LoanWithLifecycleItems & {
    ownerId: string | null;
    eventId: string | null;
  } {
    return {
      ...makeLoan({ startDate: "2026-11-14", endDate: "2026-11-16" }),
      ownerId: TEAM,
      eventId: EVENT,
      ...overrides,
    };
  }

  it("exclut canceled et refused, et retourne null sans candidat actif", () => {
    expect(
      getTeamEventReservationLoan(
        [reservationLoan({ id: "canceled", status: "canceled" })],
        TEAM,
        EVENT,
        NOW,
      ),
    ).toBeNull();
    expect(
      getTeamEventReservationLoan(
        [reservationLoan({ id: "refused", status: "refused" })],
        TEAM,
        EVENT,
        NOW,
      ),
    ).toBeNull();
    expect(getTeamEventReservationLoan([], TEAM, EVENT, NOW)).toBeNull();
  });

  it("préfère un prêt éditable/actif à un prêt retourné, quel que soit l'ordre", () => {
    const returned = reservationLoan({
      id: "returned",
      status: "completed",
      returnedAt: "2026-11-11T09:00:00.000Z",
      startDate: "2026-11-01",
    });
    const active = reservationLoan({ id: "active" });
    expect(
      getTeamEventReservationLoan([returned, active], TEAM, EVENT, NOW)?.id,
    ).toBe("active");
    expect(
      getTeamEventReservationLoan([active, returned], TEAM, EVENT, NOW)?.id,
    ).toBe("active");
  });

  it("ignore les prêts d'une autre team ou d'un autre event", () => {
    const foreign = reservationLoan({ id: "foreign", ownerId: "team-2" });
    const otherEvent = reservationLoan({ id: "other", eventId: "event-2" });
    expect(
      getTeamEventReservationLoan([foreign, otherEvent], TEAM, EVENT, NOW),
    ).toBeNull();
  });
});

describe("getLoanBlockingWindow — fin effective de disponibilité", () => {
  it("retour aujourd'hui : libéré aujourd'hui même", () => {
    const loan = makeLoan({ returnedAt: "2026-11-12T08:00:00.000Z" });
    expect(getLoanBlockingWindow(loan, NOW)).toEqual({
      kind: "until",
      lastDay: "2026-11-11",
    });
  });

  it("retour avant le début : aucune occupation", () => {
    const loan = makeLoan({
      startDate: "2026-11-14",
      returnedAt: "2026-11-12T08:00:00.000Z",
    });
    expect(getLoanBlockingWindow(loan, NOW)).toEqual({ kind: "none" });
  });

  it("retour après minuit local : libéré la journée locale, pas la date UTC", () => {
    const returnedAt = "2026-11-12T23:30:00.000Z"; // 13 nov 00:30 à Paris
    const localDay = todayInputDate(new Date(returnedAt));
    const loan = makeLoan({ returnedAt });
    const afterReturn = new Date("2026-11-13T12:00:00");

    expect(getLoanBlockingWindow(loan, afterReturn)).toEqual({
      kind: "until",
      lastDay: addCalendarDays(localDay, -1),
    });
    expect(loanBlocksPeriod(loan, localDay, localDay, afterReturn)).toBe(false);
  });

  it("date annoncée future : bloqué jusqu'à la date inclus, disponible le lendemain", () => {
    const loan = makeLoan({
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      expectedReturnDate: "2026-11-20",
    });
    expect(getLoanBlockingWindow(loan, NOW)).toEqual({
      kind: "until",
      lastDay: "2026-11-20",
    });
  });

  it("échu sans retour ni date future : unbounded", () => {
    const loan = makeLoan({ startDate: "2026-11-01", endDate: "2026-11-05" });
    expect(getLoanBlockingWindow(loan, NOW)).toEqual({ kind: "unbounded" });
  });

  it("échu avec une date annoncée elle aussi passée : unbounded", () => {
    const loan = makeLoan({
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      expectedReturnDate: "2026-11-10",
    });
    expect(getLoanBlockingWindow(loan, NOW)).toEqual({ kind: "unbounded" });
  });

  it("non échu : bloqué jusqu'à la fin de la promesse incluse", () => {
    expect(getLoanBlockingWindow(makeLoan(), NOW)).toEqual({
      kind: "until",
      lastDay: "2026-11-15",
    });
  });

  it("demande en attente échue : elle bloque seulement sa période, pas l'infini", () => {
    const loan = makeLoan({
      status: "asked",
      startDate: "2026-11-01",
      endDate: "2026-11-05",
    });
    expect(getLoanBlockingWindow(loan, NOW)).toEqual({
      kind: "until",
      lastDay: "2026-11-05",
    });
  });

  it("annulée / refusée / retournée sans returnedAt : aucun blocage", () => {
    expect(
      getLoanBlockingWindow(makeLoan({ status: "canceled" }), NOW),
    ).toEqual({ kind: "none" });
    expect(getLoanBlockingWindow(makeLoan({ status: "refused" }), NOW)).toEqual(
      {
        kind: "none",
      },
    );
    expect(
      getLoanBlockingWindow(makeLoan({ status: "completed" }), NOW),
    ).toEqual({ kind: "none" });
    expect(
      getLoanBlockingWindow(makeLoan({ status: "returned" }), NOW),
    ).toEqual({
      kind: "none",
    });
  });

  it("prêt confirmé sans date de fin : occupation ouverte (conservateur)", () => {
    const loan = makeLoan({ endDate: null });
    expect(getLoanBlockingWindow(loan, NOW)).toEqual({ kind: "unbounded" });
  });

  it("statut inconnu : aucun blocage", () => {
    expect(getLoanBlockingWindow(makeLoan({ status: null }), NOW)).toEqual({
      kind: "none",
    });
  });
});

describe("loanBlocksPeriod — chevauchement avec la fenêtre effective", () => {
  it("un prêt échu bloque une période future lointaine", () => {
    const loan = makeLoan({ startDate: "2026-11-01", endDate: "2026-11-05" });
    expect(loanBlocksPeriod(loan, "2027-03-01", "2027-03-10", NOW)).toBe(true);
  });

  it("un prêt rendu aujourd'hui ne bloque pas une période qui commence aujourd'hui", () => {
    const loan = makeLoan({ returnedAt: "2026-11-12T08:00:00.000Z" });
    expect(loanBlocksPeriod(loan, "2026-11-12", "2026-11-13", NOW)).toBe(false);
  });

  it("une date annoncée libère le lendemain, pas le jour même", () => {
    const loan = makeLoan({
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      expectedReturnDate: "2026-11-20",
    });
    expect(loanBlocksPeriod(loan, "2026-11-20", "2026-11-21", NOW)).toBe(true);
    expect(loanBlocksPeriod(loan, "2026-11-21", "2026-11-22", NOW)).toBe(false);
  });

  it("une période antérieure au prêt ne le bloque pas", () => {
    expect(loanBlocksPeriod(makeLoan(), "2026-11-01", "2026-11-05", NOW)).toBe(
      false,
    );
  });
});

describe("getImpactedLoans — réservations touchées par le prolongement", () => {
  it("prêt échu sans annonce : toutes les réservations futures partageant un item", () => {
    const current = makeLoan({
      id: "current",
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      materielItems: [item("m1", 2)],
    });
    const acceptedLater = makeLoan({
      id: "accepted-later",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      materielItems: [item("m1", 1)],
    });
    const askedLater = makeLoan({
      id: "asked-later",
      status: "asked",
      startDate: "2026-11-20",
      endDate: "2026-11-21",
      materielItems: [item("m1", 1)],
    });
    const otherMateriel = makeLoan({
      id: "other-materiel",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      materielItems: [item("m2", 1)],
    });
    const canceled = makeLoan({
      id: "canceled",
      status: "canceled",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
      materielItems: [item("m1", 1)],
    });

    const impacted = getImpactedLoans(
      current,
      [current, acceptedLater, askedLater, otherMateriel, canceled],
      NOW,
    );
    expect(impacted.map((i) => i.loan.id)).toEqual([
      "accepted-later",
      "asked-later",
    ]);
    expect(impacted[0].items).toEqual([item("m1", 1)]);
  });

  it("la quantité portée est le conflit réel, pas la demande de l'autre prêt", () => {
    const current = makeLoan({
      id: "current",
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      materielItems: [item("m1", 2)],
    });
    const later = makeLoan({
      id: "later",
      startDate: "2026-11-20",
      endDate: "2026-11-21",
      materielItems: [item("m1", 5)],
    });

    const [impact] = getImpactedLoans(current, [current, later], NOW);
    expect(impact.items).toEqual([item("m1", 2)]);
  });

  it("date annoncée : seules les réservations qui chevauchent l'extension sont retenues", () => {
    const current = makeLoan({
      id: "current",
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      expectedReturnDate: "2026-11-20",
      materielItems: [item("m1", 2)],
    });
    const inside = makeLoan({
      id: "inside",
      startDate: "2026-11-15",
      endDate: "2026-11-16",
      materielItems: [item("m1", 1)],
    });
    const after = makeLoan({
      id: "after",
      startDate: "2026-11-21",
      endDate: "2026-11-22",
      materielItems: [item("m1", 1)],
    });

    const impacted = getImpactedLoans(current, [current, inside, after], NOW);
    expect(impacted.map((i) => i.loan.id)).toEqual(["inside"]);
  });

  it("prêt non prolongé (promesse future) : aucun impact", () => {
    const current = makeLoan({
      id: "current",
      startDate: "2026-11-10",
      endDate: "2026-11-15",
      materielItems: [item("m1", 2)],
    });
    const later = makeLoan({
      id: "later",
      startDate: "2026-11-16",
      endDate: "2026-11-18",
      materielItems: [item("m1", 1)],
    });
    expect(getImpactedLoans(current, [current, later], NOW)).toEqual([]);
  });

  it("le prêt courant est exclu et le tri est accepté puis demandé, par début", () => {
    const current = makeLoan({
      id: "current",
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      materielItems: [item("m1", 1)],
    });
    const askedLate = makeLoan({
      id: "asked-late",
      status: "asked",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      materielItems: [item("m1", 1)],
    });
    const acceptedLate = makeLoan({
      id: "accepted-late",
      startDate: "2026-12-01",
      endDate: "2026-12-02",
      materielItems: [item("m1", 1)],
    });
    const askedEarly = makeLoan({
      id: "asked-early",
      status: "asked",
      startDate: "2026-11-20",
      endDate: "2026-11-21",
      materielItems: [item("m1", 1)],
    });

    const impacted = getImpactedLoans(
      current,
      [current, askedLate, acceptedLate, askedEarly],
      NOW,
    );
    expect(impacted.map((i) => i.loan.id)).toEqual([
      "accepted-late",
      "asked-early",
      "asked-late",
    ]);
  });
});

describe("canEditLoanEvent — événement lié réservé au créateur du prêt", () => {
  const upcoming = () =>
    makeLoan({ startDate: "2026-11-14", endDate: "2026-11-16" });

  it("le créateur peut éditer pendant la fenêtre de phase", () => {
    const loan = { ...upcoming(), createdBy: "alice", borrowerUser: "bob" };
    expect(canEditLoanEvent(loan, "alice", NOW)).toBe(true);
  });

  it("un autre membre de l'équipe ne peut pas éditer, même en phase ouverte", () => {
    const loan = { ...upcoming(), createdBy: "alice", borrowerUser: "alice" };
    expect(canEditLoanEvent(loan, "bob", NOW)).toBe(false);
  });

  it("createdBy vide (données historiques) : repli sur borrowerUser", () => {
    expect(
      canEditLoanEvent(
        { ...upcoming(), createdBy: null, borrowerUser: "bob" },
        "bob",
        NOW,
      ),
    ).toBe(true);
    expect(
      canEditLoanEvent(
        { ...upcoming(), createdBy: "", borrowerUser: "bob" },
        "alice",
        NOW,
      ),
    ).toBe(false);
  });

  it("sans utilisateur courant ou sans identité du prêt : pas d'édition", () => {
    const loan = { ...upcoming(), createdBy: "alice" };
    expect(canEditLoanEvent(loan, null, NOW)).toBe(false);
    expect(canEditLoanEvent(loan, undefined, NOW)).toBe(false);
    expect(canEditLoanEvent(loan, "", NOW)).toBe(false);
    expect(
      canEditLoanEvent(
        { ...upcoming(), createdBy: null, borrowerUser: null },
        "alice",
        NOW,
      ),
    ).toBe(false);
  });

  it("le créateur reste soumis à la politique de phase (après le début)", () => {
    const loan = {
      ...makeLoan({ startDate: "2026-11-08", endDate: "2026-11-15" }),
      createdBy: "alice",
    };
    expect(getLoanEditPolicy(loan, NOW).canEditEvent).toBe(false);
    expect(canEditLoanEvent(loan, "alice", NOW)).toBe(false);
  });
});

describe("getLoanEventPatch — delta de l'événement lié", () => {
  it("sélection inchangée de l'événement visible : aucun champ", () => {
    expect(
      getLoanEventPatch({ eventId: "evt-1", eventName: "Fête" }, "evt-1", {
        name: "Fête",
      }),
    ).toEqual({});
  });

  it("sélection inchangée mais événement absent du store : snapshot conservé", () => {
    expect(
      getLoanEventPatch({ eventId: "evt-1", eventName: "Fête" }, "evt-1", null),
    ).toEqual({});
  });

  it("événement choisi : id et nom partent ensemble", () => {
    expect(
      getLoanEventPatch({ eventId: null, eventName: null }, "evt-2", {
        name: "Mariage",
      }),
    ).toEqual({ eventId: "evt-2", eventName: "Mariage" });
    expect(
      getLoanEventPatch({ eventId: "evt-1", eventName: "Fête" }, null, null),
    ).toEqual({ eventId: null, eventName: null });
  });

  it("événement visible renommé : seul le nom part", () => {
    expect(
      getLoanEventPatch({ eventId: "evt-1", eventName: "Ancien" }, "evt-1", {
        name: "Nouveau",
      }),
    ).toEqual({ eventName: "Nouveau" });
  });
});

describe("loanMaterielsEqual — égalité ids + quantités", () => {
  it("même contenu dans un autre ordre ou avec un autre nom : égal", () => {
    expect(
      loanMaterielsEqual(
        [
          { materielId: "m1", quantity: 2 },
          { materielId: "m2", quantity: 1 },
        ],
        [
          { materielId: "m2", quantity: 1 },
          { materielId: "m1", quantity: 2 },
        ],
      ),
    ).toBe(true);
  });

  it("quantité, identifiant ou cardinalité différent : non égal", () => {
    expect(
      loanMaterielsEqual(
        [{ materielId: "m1", quantity: 2 }],
        [{ materielId: "m1", quantity: 1 }],
      ),
    ).toBe(false);
    expect(
      loanMaterielsEqual(
        [{ materielId: "m1", quantity: 1 }],
        [{ materielId: "m2", quantity: 1 }],
      ),
    ).toBe(false);
    expect(
      loanMaterielsEqual(
        [
          { materielId: "m1", quantity: 1 },
          { materielId: "m2", quantity: 1 },
        ],
        [{ materielId: "m1", quantity: 1 }],
      ),
    ).toBe(false);
  });
});

describe("traçabilité — identité de référence, modificateurs tiers, clôture", () => {
  const entry = (
    entryId: string,
    actorId: string,
    actorName: string,
  ): {
    entryId: string;
    at: string;
    actorId: string;
    actorName: string;
    action: "amended";
  } => ({
    entryId,
    at: "2026-11-12T10:00:00.000Z",
    actorId,
    actorName,
    action: "amended",
  });

  it("référence : responsibleId prime, puis borrowerUser, puis createdBy, sinon null", () => {
    expect(
      getLoanReferenceIdentity({
        responsibleId: "resp",
        borrowerUser: "borr",
        createdBy: "crea",
      }),
    ).toBe("resp");
    expect(
      getLoanReferenceIdentity({
        responsibleId: null,
        borrowerUser: "borr",
        createdBy: "crea",
      }),
    ).toBe("borr");
    expect(
      getLoanReferenceIdentity({
        responsibleId: "",
        borrowerUser: null,
        createdBy: "crea",
      }),
    ).toBe("crea");
    expect(
      getLoanReferenceIdentity({
        responsibleId: null,
        borrowerUser: null,
        createdBy: null,
      }),
    ).toBeNull();
  });

  it("les cinq statuts terminaux sont reconnus, les actifs non", () => {
    for (const status of [
      "completed",
      "canceled",
      "refused",
      "returned",
      "archived",
    ]) {
      expect(isTerminalLoanStatus(status)).toBe(true);
    }
    for (const status of ["asked", "accepted", "", null, undefined]) {
      expect(isTerminalLoanStatus(status)).toBe(false);
    }
  });

  it("modificateurs tiers : noms uniques ordonnés, référence et noms vides exclus", () => {
    const names = getLoanOtherModifierNames({
      responsibleId: "resp",
      borrowerUser: "borr",
      createdBy: "crea",
      modifications: [
        entry("e1", "resp", "Alice"),
        entry("e2", "bob", "Bob"),
        entry("e3", "bob", "Bob"),
        entry("e4", "chloe", "Chloé"),
        entry("e5", "dan", ""),
        entry("e6", "borr", "Borrower"),
      ],
    });
    expect(names).toEqual(["Bob", "Chloé", "Borrower"]);
  });

  it("sans identité de référence, aucune entrée n'est exclue par ce critère", () => {
    expect(
      getLoanOtherModifierNames({
        responsibleId: null,
        borrowerUser: null,
        createdBy: null,
        modifications: [entry("e1", "bob", "Bob")],
      }),
    ).toEqual(["Bob"]);
    expect(getLoanOtherModifierNames({ modifications: null })).toEqual([]);
    expect(getLoanOtherModifierNames({})).toEqual([]);
  });

  it("clôture : nom + date, date seule, nom seul, puis abstention historique", () => {
    expect(
      getLoanClosure({
        completedByName: "Chloé",
        completedAt: "2026-11-12T10:00:00.000Z",
      }),
    ).toEqual({ byName: "Chloé", at: "2026-11-12T10:00:00.000Z" });
    expect(
      getLoanClosure({
        completedByName: null,
        completedAt: "2026-11-12T10:00:00.000Z",
      }),
    ).toEqual({
      byName: null,
      at: "2026-11-12T10:00:00.000Z",
    });
    expect(
      getLoanClosure({ completedByName: "Chloé", completedAt: null }),
    ).toEqual({
      byName: "Chloé",
      at: null,
    });
    expect(
      getLoanClosure({ completedByName: "", completedAt: null }),
    ).toBeNull();
    expect(getLoanClosure({})).toBeNull();
  });
});
