/**
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const materielStoreMock = vi.hoisted(() => ({
  loans: [] as unknown[],
  syncFailed: false as boolean | null,
  loading: false,
  retry: vi.fn(),
}));

vi.mock("$lib/router", () => ({
  p: (path: string) => path,
}));
vi.mock("$lib/stores/MaterielStore.svelte", () => ({
  materielStore: materielStoreMock,
}));

import LatestLoansCard from "../LatestLoansCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { enrichLoanFromDb } from "$lib/utils/materiel.utils";
import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";
import type { MaterielLoan } from "$lib/types/pb";

const TEAM_A = "teamA";
const TEAM_B = "teamB";
const TODAY = "2026-11-11";

function loan(overrides: Partial<MaterielLoan> = {}): EnrichedMaterielLoan {
  return enrichLoanFromDb({
    id: "loan",
    created: "2026-11-01T00:00:00.000Z",
    updated: "2026-11-01T00:00:00.000Z",
    borrowerUser: null,
    eventId: null,
    startDate: "2026-11-11",
    endDate: "2026-11-12",
    status: "accepted",
    createdBy: null,
    responsibleId: null,
    responsibleName: "Marion",
    ownerId: TEAM_A,
    ownerName: "Team A",
    materiels: [{ materielId: "m1", materielName: "Assiettes", quantity: 4 }],
    notes: null,
    completedAt: null,
    returnedAt: null,
    returnNotes: null,
    eventName: null,
    ...overrides,
  });
}

function links(target: HTMLElement): Array<string | null> {
  return Array.from(target.querySelectorAll("a")).map((a) =>
    a.getAttribute("href"),
  );
}

function badgeLabels(target: HTMLElement): string[] {
  return Array.from(target.querySelectorAll(".badge")).map(
    (badge) => badge.textContent?.trim() ?? "",
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${TODAY}T12:00:00`));
  materielStoreMock.loans = [];
  materielStoreMock.syncFailed = false;
  materielStoreMock.loading = false;
  materielStoreMock.retry.mockClear();
});

afterEach(() => {
  cleanupSvelte();
  vi.useRealTimers();
});

describe("LatestLoansCard", () => {
  it("priorise retard, en cours et à venir entre les équipes de l'utilisateur", () => {
    materielStoreMock.loans = [
      loan({
        id: "upcoming-b",
        ownerId: TEAM_B,
        ownerName: "Team B",
        startDate: "2026-11-13",
        endDate: "2026-11-14",
        responsibleName: "Ghald",
      }),
      loan({
        id: "current-a",
        startDate: "2026-11-10",
        endDate: "2026-11-12",
        responsibleName: "Marion",
      }),
      loan({
        id: "overdue-b",
        ownerId: TEAM_B,
        ownerName: "Team B",
        startDate: "2026-11-01",
        endDate: "2026-11-05",
        responsibleName: "Nadia",
      }),
      loan({
        id: "other-team",
        ownerId: "teamC",
        ownerName: "Team C",
        responsibleName: "Autre",
      }),
    ];

    const target = mountSvelte(LatestLoansCard, {
      userTeamIds: [TEAM_A, TEAM_B],
    });
    const text = target.textContent ?? "";

    expect(text.indexOf("Nadia")).toBeLessThan(text.indexOf("Marion"));
    expect(text.indexOf("Marion")).toBeLessThan(text.indexOf("Ghald"));
    expect(text).not.toContain("Autre");
    expect(text).toContain("Team B");
    expect(badgeLabels(target)).toEqual(
      expect.arrayContaining(["Sans retour", "En cours", "À venir"]),
    );
    expect(links(target)).toContain(
      `/dashboard/loans/${TEAM_B}/loan/overdue-b`,
    );
    expect(links(target)).toContain(
      `/dashboard/loans/${TEAM_A}/loan/current-a`,
    );
    expect(links(target)).toContain(
      `/dashboard/loans/${TEAM_B}/loan/upcoming-b`,
    );
  });

  it("marque une demande active comme à confirmer", () => {
    materielStoreMock.loans = [loan({ id: "asked", status: "asked" })];

    const target = mountSvelte(LatestLoansCard, { userTeamIds: [TEAM_A] });

    expect(badgeLabels(target)).toContain("À confirmer");
  });

  it("affiche une demande déposée par un emprunteur avec le badge À confirmer", () => {
    materielStoreMock.loans = [
      loan({
        id: "asked-borrower",
        status: "asked",
        borrowerUser: "outsider-borrower",
        createdBy: "outsider-borrower",
        responsibleId: "outsider-borrower",
        responsibleName: "Camille Emprunteuse",
      }),
    ];

    const target = mountSvelte(LatestLoansCard, { userTeamIds: [TEAM_A] });

    expect(badgeLabels(target)).toContain("À confirmer");
    expect(links(target)).toContain(
      `/dashboard/loans/${TEAM_A}/loan/asked-borrower`,
    );
  });

  it("plafonne la liste à sept réservations", () => {
    materielStoreMock.loans = Array.from({ length: 9 }, (_, index) =>
      loan({
        id: `u${index}`,
        startDate: `2026-11-${String(12 + index).padStart(2, "0")}`,
        endDate: `2026-11-${String(13 + index).padStart(2, "0")}`,
      }),
    );

    const target = mountSvelte(LatestLoansCard, { userTeamIds: [TEAM_A] });

    expect(links(target)).toHaveLength(7);
  });

  it("état vide : aucun prêt des équipes dans les fenêtres affichées", () => {
    materielStoreMock.loans = [
      loan({ id: "other-team", ownerId: "teamC", responsibleName: "Autre" }),
      loan({ id: "done", status: "completed", responsibleName: "Terminé" }),
    ];

    const target = mountSvelte(LatestLoansCard, { userTeamIds: [TEAM_A] });

    expect(target.textContent).toContain(
      "Aucune réservation à venir ni en retard",
    );
    expect(target.textContent).not.toContain("Autre");
    expect(target.textContent).not.toContain("Terminé");
  });

  it("chargement tant que la première passe réseau n'a pas rendu son verdict", () => {
    materielStoreMock.syncFailed = null;

    const target = mountSvelte(LatestLoansCard, { userTeamIds: [TEAM_A] });

    expect(target.textContent).toContain("Chargement des réservations");
  });

  it("erreur de synchronisation : propose la relance", () => {
    materielStoreMock.syncFailed = true;

    const target = mountSvelte(LatestLoansCard, { userTeamIds: [TEAM_A] });

    expect(target.textContent).toContain(
      "Impossible de charger vos réservations",
    );
    expect(target.textContent).toContain("Réessayer");
  });
});
