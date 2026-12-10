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

import TeamMaterielCard from "../TeamMaterielCard.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { enrichLoanFromDb } from "$lib/utils/materiel.utils";
import type { EnrichedMaterielLoan } from "$lib/types/materiel.types";
import type { MaterielLoan } from "$lib/types/pb";

const TEAM = "teamA";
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
    ownerId: TEAM,
    ownerName: "Team A",
    materiels: [
      { materielId: "m1", materielName: "Assiettes", quantity: 4 },
      { materielId: "m2", materielName: "Tables", quantity: 2 },
      { materielId: "m3", materielName: "Verres", quantity: 12 },
    ],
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

describe("TeamMaterielCard", () => {
  it("affiche les prêts actifs de l'équipe, en cours d'abord", () => {
    materielStoreMock.loans = [
      loan({
        id: "upcoming",
        startDate: "2026-11-13",
        endDate: "2026-11-14",
        responsibleName: "Ghald",
      }),
      loan({
        id: "current",
        startDate: "2026-11-10",
        endDate: "2026-11-12",
        responsibleName: "Marion",
      }),
      loan({ id: "other-team", ownerId: "teamB", responsibleName: "Autre" }),
      loan({
        id: "done",
        status: "completed",
        responsibleName: "Terminé",
      }),
    ];

    const target = mountSvelte(TeamMaterielCard, { teamId: TEAM });
    const text = target.textContent ?? "";

    expect(text).toContain("Marion");
    expect(text).toContain("Ghald");
    expect(text).not.toContain("Autre");
    expect(text).not.toContain("Terminé");
    expect(text.indexOf("Marion")).toBeLessThan(text.indexOf("Ghald"));
    expect(badgeLabels(target)).toContain("En cours");
    expect(badgeLabels(target)).toContain("À venir");
    expect(text).toContain("4 × Assiettes · 2 × Tables · +1");
    expect(links(target)).toContain(`/dashboard/loans/${TEAM}/loan/current`);
    expect(links(target)).toContain(`/dashboard/materiel/${TEAM}`);
    expect(links(target)).toContain(`/dashboard/loans/${TEAM}`);
  });

  it("affiche un retour en retard accepté, sans y mêler une demande échue", () => {
    materielStoreMock.loans = [
      loan({
        id: "late",
        startDate: "2026-11-01",
        endDate: "2026-11-05",
        responsibleName: "Marion",
      }),
      loan({
        id: "asked-late",
        status: "asked",
        startDate: "2026-11-01",
        endDate: "2026-11-05",
        responsibleName: "Demande",
      }),
    ];

    const target = mountSvelte(TeamMaterielCard, { teamId: TEAM });
    const text = target.textContent ?? "";

    expect(text).toContain("Sans retour déclaré (1)");
    expect(text).toContain("Marion");
    expect(text).not.toContain("Demande");
    expect(badgeLabels(target)).toContain("Sans retour");
    expect(links(target)).toContain(`/dashboard/loans/${TEAM}/loan/late`);
  });

  it("marque une demande active comme à confirmer", () => {
    materielStoreMock.loans = [loan({ id: "asked", status: "asked" })];

    const target = mountSvelte(TeamMaterielCard, { teamId: TEAM });

    expect(badgeLabels(target)).toContain("À confirmer");
  });

  it("plafonne les deux listes et renvoie vers les autres réservations", () => {
    const upcoming = Array.from({ length: 4 }, (_, index) =>
      loan({
        id: `u${index}`,
        startDate: `2026-11-1${2 + index}`,
        endDate: `2026-11-1${3 + index}`,
      }),
    );
    const overdue = Array.from({ length: 3 }, (_, index) =>
      loan({
        id: `o${index}`,
        startDate: `2026-10-0${index + 1}`,
        endDate: `2026-10-0${index + 2}`,
      }),
    );
    materielStoreMock.loans = [...upcoming, ...overdue];

    const target = mountSvelte(TeamMaterielCard, { teamId: TEAM });
    const hrefs = links(target);

    expect(hrefs.filter((href) => href?.includes("/loan/u"))).toHaveLength(3);
    expect(hrefs.filter((href) => href?.includes("/loan/o"))).toHaveLength(2);
    expect(target.textContent).toContain("Voir 1 autre réservation");
    expect(target.textContent).toContain("Voir 1 autre retard");
  });

  it("état vide : message et actions de navigation", () => {
    const target = mountSvelte(TeamMaterielCard, { teamId: TEAM });

    expect(target.textContent).toContain("Aucune réservation à venir");
    expect(links(target)).toContain(`/dashboard/materiel/${TEAM}`);
    expect(links(target)).toContain(`/dashboard/loans/${TEAM}`);
  });

  it("chargement tant que la première passe réseau n'a pas rendu son verdict", () => {
    materielStoreMock.syncFailed = null;

    const target = mountSvelte(TeamMaterielCard, { teamId: TEAM });

    expect(target.textContent).toContain("Chargement des réservations");
  });

  it("erreur de synchronisation : propose la relance", () => {
    materielStoreMock.syncFailed = true;

    const target = mountSvelte(TeamMaterielCard, { teamId: TEAM });

    expect(target.textContent).toContain(
      "Impossible de charger les réservations",
    );
    expect(target.textContent).toContain("Réessayer");
  });
});
