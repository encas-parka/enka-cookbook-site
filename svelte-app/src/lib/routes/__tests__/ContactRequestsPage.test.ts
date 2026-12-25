/**
 * @vitest-environment happy-dom
 */

/**
 * ContactRequestsPage — boîte de réception d'équipe (liste drill-in).
 *
 * Seam : page réelle, vrai `contactRequestsStore` + service sur
 * `FakePocketBase` (hors sync), routeur simulé, `teamsStore` simulé, seul le
 * service de toasts est doublé. Contrats épinglés : seulement les demandes de
 * l'équipe, pagination 20, filtre de statut, recherche (≥ 2 caractères),
 * états chargement / erreur + relance / vide, liens vers le détail et geste
 * retour vers le tableau de bord.
 */

const navigateMock = vi.hoisted(() => vi.fn());
const routeMock = vi.hoisted(() => ({
  params: {} as Record<string, string>,
}));
const globalStateMock = vi.hoisted(() => ({
  userId: "t12user00000001" as string | null,
  isMobile: false,
}));
const teamsStoreMock = vi.hoisted(() => ({
  getTeamById: vi.fn(),
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

vi.mock("$lib/router", () => ({
  route: routeMock,
  navigate: navigateMock,
  p: (path: string) => path,
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: teamsStoreMock,
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { resetSessionRealtime } from "$lib/db-sync/session-realtime";
import { contactRequestsStore } from "$lib/stores/ContactRequestsStore.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
} from "$lib/test/mount-svelte";
import ContactRequestsPage from "../ContactRequestsPage.svelte";

const TEAM_ID = "t123team0000001";
const OTHER_TEAM_ID = "t123team0000002";
const USER_ID = "t12user00000001";

function requestRecord(index: number, overrides: Record<string, unknown> = {}) {
  const base = Date.UTC(2026, 11, 24, 9);
  const stamp = pbDate(new Date(base - index * 60_000));
  return {
    id: `req${String(index).padStart(4, "0")}`,
    team: TEAM_ID,
    senderName: `Visiteur ${index + 1}`,
    senderEmail: `visiteur${index + 1}@example.test`,
    message: "Bonjour, pouvez-vous cuisiner samedi ?",
    subject: "",
    status: "new",
    messages: [],
    created: stamp,
    updated: stamp,
    ...overrides,
  };
}

function signIn(): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = { id: USER_ID } as never;
}

function rows(target: HTMLElement): HTMLElement[] {
  return Array.from(
    target.querySelectorAll<HTMLElement>('[data-role="contact-row"]'),
  );
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetSessionRealtime("logout");
  const fake = currentFakePb();
  fake.reset();
  signIn();
  routeMock.params = { teamId: TEAM_ID };
  navigateMock.mockReset();
  globalStateMock.userId = USER_ID;
  teamsStoreMock.getTeamById.mockReset();
  teamsStoreMock.getTeamById.mockReturnValue({
    id: TEAM_ID,
    name: "Les Marmitons",
  });
  contactRequestsStore.softReset();
  contactRequestsStore.setIdentity(USER_ID);
});

afterEach(async () => {
  cleanupSvelte();
  await resetSessionRealtime("logout");
  vi.restoreAllMocks();
});

describe("ContactRequestsPage — liste et pagination", () => {
  it("n'affiche que les demandes de l'équipe, paginées par 20", async () => {
    const fake = currentFakePb();
    const teamItems = Array.from({ length: 25 }, (_, index) =>
      requestRecord(index),
    );
    fake.seed("team_contact_requests", [
      ...teamItems,
      requestRecord(99, {
        id: "req-other-team",
        team: OTHER_TEAM_ID,
        senderName: "Autre équipe",
      }),
    ]);

    const target = mountSvelte(ContactRequestsPage);

    await waitForCondition(
      () => rows(target).length === 20,
      "les 20 premières demandes sont rendues",
      100,
      flushSync,
    );

    expect(
      rows(target).map((row) => row.getAttribute("data-request-id")),
    ).toEqual(teamItems.slice(0, 20).map((item) => item.id));
    expect(target.textContent).not.toContain("Autre équipe");
    expect(
      target
        .querySelector('[data-role="contact-count"]')
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe("25 demandes");
    expect(
      target.querySelector('[data-role="contact-page"]')?.textContent,
    ).toContain("Page 1 sur 2");
    expect(rows(target)[0]?.getAttribute("href")).toBe(
      `/dashboard/teams/${TEAM_ID}/contact/${teamItems[0]!.id}`,
    );
    expect(target.textContent).toContain("Les Marmitons");

    const next = target.querySelector<HTMLButtonElement>(
      '[data-action="next-page"]',
    );
    expect(next?.disabled).toBe(false);
    next!.click();
    flushSync();

    await waitForCondition(
      () => rows(target).length === 5,
      "la seconde page rend les 5 demandes restantes",
      100,
      flushSync,
    );
    expect(
      target.querySelector('[data-role="contact-page"]')?.textContent,
    ).toContain("Page 2 sur 2");
  });

  it("filtre par statut et par recherche (2 caractères minimum)", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord(0, { id: "req-new", status: "new", senderName: "Alice" }),
      requestRecord(1, {
        id: "req-answered",
        status: "answered",
        senderName: "Bertrand",
      }),
      requestRecord(2, {
        id: "req-archived",
        status: "archived",
        senderName: "Chloé",
      }),
    ]);

    const target = mountSvelte(ContactRequestsPage);
    await waitForCondition(
      () => rows(target).length === 3,
      "les trois demandes sont rendues",
      100,
      flushSync,
    );

    const statusSelect = target.querySelector<HTMLSelectElement>(
      '[data-role="status-filter"]',
    )!;
    setSelectValue(statusSelect, "answered");

    await waitForCondition(
      () => rows(target).length === 1,
      "le filtre de statut réduit à la demande répondue",
      100,
      flushSync,
    );
    expect(rows(target)[0]?.getAttribute("data-request-id")).toBe(
      "req-answered",
    );

    setSelectValue(statusSelect, "all");
    await waitForCondition(
      () => rows(target).length === 3,
      "le filtre « tous » restaure la liste",
      100,
      flushSync,
    );

    const searchInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rechercher dans les demandes de contact"]',
    )!;
    setInputValue(searchInput, "ch");
    await waitForCondition(
      () => rows(target).length === 1,
      "la recherche filtre sur le nom",
      100,
      flushSync,
    );
    expect(rows(target)[0]?.getAttribute("data-request-id")).toBe(
      "req-archived",
    );
  });

  it("la recherche ignore les diacritiques (sans accent trouve un message accentué)", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord(0, {
        id: "req-ete",
        senderName: "Alice",
        message: "Été à Noël : menu de fête ?",
      }),
      requestRecord(1, {
        id: "req-autre",
        senderName: "Bertrand",
        message: "Bonjour, pouvez-vous cuisiner samedi ?",
      }),
    ]);

    const target = mountSvelte(ContactRequestsPage);
    await waitForCondition(
      () => rows(target).length === 2,
      "les deux demandes sont rendues",
      100,
      flushSync,
    );

    const searchInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rechercher dans les demandes de contact"]',
    )!;
    setInputValue(searchInput, "ete");
    await waitForCondition(
      () => rows(target).length === 1,
      "la recherche sans accent trouve le message accentué",
      100,
      flushSync,
    );
    expect(rows(target)[0]?.getAttribute("data-request-id")).toBe("req-ete");
  });

  it("affiche l'objet de chaque demande et la recherche le trouve", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord(0, {
        id: "req-objet",
        senderName: "Alice",
        senderEmail: "alice@example.test",
        subject: "Repas anniversaire",
        message: "Bonjour, une question.",
      }),
      requestRecord(1, {
        id: "req-sans-objet",
        senderName: "Bertrand",
        senderEmail: "bertrand@example.test",
        subject: "",
        message: "Une autre demande.",
      }),
    ]);

    const target = mountSvelte(ContactRequestsPage);
    await waitForCondition(
      () => rows(target).length === 2,
      "les deux demandes sont rendues",
      100,
      flushSync,
    );

    const rowWithSubject = rows(target).find(
      (row) => row.getAttribute("data-request-id") === "req-objet",
    )!;
    expect(
      rowWithSubject
        .querySelector('[data-role="contact-subject"]')
        ?.textContent?.trim(),
    ).toBe("Repas anniversaire");
    const rowWithoutSubject = rows(target).find(
      (row) => row.getAttribute("data-request-id") === "req-sans-objet",
    )!;
    expect(
      rowWithoutSubject.querySelector('[data-role="contact-subject"]'),
    ).toBeNull();

    const searchInput = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rechercher dans les demandes de contact"]',
    )!;
    setInputValue(searchInput, "anniversaire");
    await waitForCondition(
      () => rows(target).length === 1,
      "la recherche trouve l'objet",
      100,
      flushSync,
    );
    expect(rows(target)[0]?.getAttribute("data-request-id")).toBe("req-objet");
  });

  it("signale une proposition d'événement par un badge, les autres demandes sans badge", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [
      requestRecord(0, {
        id: "req-event",
        senderName: "Camille",
        requestType: "event",
        eventDate: "2026-06-20",
        eventCovers: 40,
        eventLocation: "Salle des fêtes",
      }),
      requestRecord(1, {
        id: "req-other",
        senderName: "Bertrand",
        requestType: "other",
      }),
      requestRecord(2, { id: "req-legacy", senderName: "Chloé" }),
    ]);

    const target = mountSvelte(ContactRequestsPage);
    await waitForCondition(
      () => rows(target).length === 3,
      "les trois demandes sont rendues",
      100,
      flushSync,
    );

    const rowById = (id: string) =>
      rows(target).find((row) => row.getAttribute("data-request-id") === id)!;
    expect(
      rowById("req-event")
        .querySelector('[data-role="contact-type"]')
        ?.textContent?.trim(),
    ).toBe("Proposition d'événement");
    expect(
      rowById("req-other").querySelector('[data-role="contact-type"]'),
    ).toBeNull();
    expect(
      rowById("req-legacy").querySelector('[data-role="contact-type"]'),
    ).toBeNull();
  });

  it("états : chargement, erreur avec relance, puis liste ; retour au tableau de bord", async () => {
    const fake = currentFakePb();
    fake.seed("team_contact_requests", [requestRecord(0)]);
    const gate = fake.deferFetch("team_contact_requests");

    const target = mountSvelte(ContactRequestsPage);
    expect(
      target.querySelector('[data-role="contact-loading"]'),
    ).not.toBeNull();
    gate.release();

    await waitForCondition(
      () => rows(target).length === 1,
      "la liste remplace le chargement",
      100,
      flushSync,
    );

    cleanupSvelte();
    contactRequestsStore.softReset();
    contactRequestsStore.setIdentity(USER_ID);
    fake.failNextFetch(
      "team_contact_requests",
      new TypeError("réseau indisponible"),
    );

    const errorTarget = mountSvelte(ContactRequestsPage);
    await waitForCondition(
      () => errorTarget.textContent?.includes("Impossible de charger") === true,
      "le message d'erreur et sa relance sont rendus",
      100,
      flushSync,
    );
    const retryButton = Array.from(errorTarget.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Réessayer"),
    );
    retryButton!.click();
    flushSync();

    await waitForCondition(
      () => rows(errorTarget).length === 1,
      "la relance charge la liste",
      100,
      flushSync,
    );

    const backButton = Array.from(errorTarget.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Retour au tableau de bord"),
    );
    backButton!.click();
    flushSync();
    expect(navigateMock).toHaveBeenCalledWith("/dashboard");
  });
});
