/**
 * @vitest-environment happy-dom
 */

/**
 * LoansPage — parcours de la liste des réservations.
 *
 * Contrats : la liste montre tous les statuts par défaut, triés par urgence ;
 * un chip de statut filtre ; « Mes réservations » filtre sur le responsable ;
 * annulation et suppression passent par une confirmation ; l'action de
 * création est portée par la navbar.
 *
 * Seam : vraie page, vrai store, vrai pb-sync et Dexie, transport PB factice.
 * Sont doublés : routeur, session, équipes, navbar et toasts.
 */

const NAV = vi.hoisted(() => ({
  config: null as { title?: string; actions?: unknown } | null,
}));

vi.mock("$lib/router", () => ({
  route: {
    params: { teamId: "t12team00000001" },
    pathname: "/dashboard/loans/t12team00000001",
  },
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

const globalStateMock = vi.hoisted(() => ({
  userId: "t12user00000001",
  userName: "Camille",
  isAuthenticated: true,
  isDesktop: true,
  isMobile: false,
  isTeamOwner: vi.fn(() => false),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    myTeams: [{ id: "t12team00000001", name: "Team One" }],
    getTeamById: () => undefined,
  },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: {
    setConfig: (config: { title?: string; actions?: unknown }) => {
      NAV.config = config;
    },
    get actions() {
      return NAV.config?.actions;
    },
  },
}));

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import {
  mountSvelte,
  cleanupSvelte,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import {
  makeLoanRecord,
  makeMaterielRecord,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { addCalendarDays, todayInputDate } from "$lib/utils/date-helpers";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import { navigateTo } from "$lib/router";
import type { Materiel, MaterielLoan } from "$lib/types/pb";
import LoansPage from "../LoansPage.svelte";
import NavActionsProbe from "./NavActionsProbe.svelte";

const TODAY = todayInputDate();
const YESTERDAY = addCalendarDays(TODAY, -1);
const TOMORROW = addCalendarDays(TODAY, 1);
const IN_FIVE_DAYS = addCalendarDays(TODAY, 5);
const FIVE_DAYS_AGO = addCalendarDays(TODAY, -5);
const TWO_DAYS_AGO = addCalendarDays(TODAY, -2);

let loanSeq = 0;
function nextLoanId(): string {
  loanSeq += 1;
  return `t12loan${String(loanSeq).padStart(8, "0")}`;
}

function upcomingLoan(overrides: Partial<MaterielLoan> = {}): MaterielLoan {
  return makeLoanRecord({
    id: nextLoanId(),
    startDate: TOMORROW,
    endDate: IN_FIVE_DAYS,
    responsibleId: "t12user00000001",
    responsibleName: "Alice",
    ownerId: TEST_TEAM_ID,
    ...overrides,
  });
}

async function seedAndMount(
  loans: MaterielLoan[],
  materiels: Materiel[] = [makeMaterielRecord({ quantity: 12 })],
): Promise<HTMLElement> {
  currentFakePb().seed("materiel", materiels);
  currentFakePb().seed("materiel_loan", loans);
  await materielStore.initialize();
  await waitForTick(5);

  const target = mountSvelte(LoansPage);
  await waitForCondition(
    () => target.textContent?.includes("Filtres") === true,
    "leftbar rendue",
    800,
    flushSync,
  );
  return target;
}

function checkboxFor(target: HTMLElement, label: string): HTMLInputElement {
  const labelEl = Array.from(target.querySelectorAll("label")).find((el) =>
    el.textContent?.includes(label),
  );
  const input = labelEl?.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  );
  if (!input) throw new Error(`Case « ${label} » introuvable`);
  return input;
}

function chipFor(target: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    target.querySelectorAll<HTMLButtonElement>("button"),
  ).find((el) => el.textContent?.includes(label));
  if (!button) throw new Error(`Chip « ${label} » introuvable`);
  return button;
}

function cardFor(target: HTMLElement, text: string): HTMLElement {
  const card = Array.from(target.querySelectorAll<HTMLElement>(".card")).find(
    (el) => el.textContent?.includes(text),
  );
  if (!card) throw new Error(`Carte « ${text} » introuvable`);
  return card;
}

async function settle(): Promise<void> {
  flushSync();
  await waitForTick(2);
  flushSync();
}

async function toggleChip(target: HTMLElement, label: string): Promise<void> {
  chipFor(target, label).click();
  await settle();
}

async function toggleCheckbox(
  target: HTMLElement,
  label: string,
): Promise<void> {
  checkboxFor(target, label).click();
  await settle();
}

describe("LoansPage — filtres et actions du cycle de vie", () => {
  beforeEach(async () => {
    loanSeq = 0;
    NAV.config = null;
    await resetTestState({
      stores: [materielStore],
      sessionStorage: true,
    });
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("la liste montre tous les statuts par défaut", async () => {
    const active = upcomingLoan({ responsibleName: "Alice" });
    const returned = upcomingLoan({
      responsibleName: "Bob",
      status: "completed",
      returnedAt: `${TODAY}T09:00:00.000Z`,
    });
    const canceled = upcomingLoan({
      responsibleName: "Cara",
      status: "canceled",
    });

    const target = await seedAndMount([active, returned, canceled]);
    await waitForCondition(
      () => target.textContent?.includes("Alice") === true,
      "prêt actif rendu",
      800,
      flushSync,
    );

    expect(target.textContent).toContain("Alice");
    expect(target.textContent).toContain("Bob");
    expect(target.textContent).toContain("Cara");
    expect(queryByText(target, ".badge", "Retourné")).not.toBeNull();
    expect(queryByText(target, ".badge", "Annulée")).not.toBeNull();
  });

  it("un chip de statut filtre la liste", async () => {
    const active = upcomingLoan({ responsibleName: "Alice" });
    const returned = upcomingLoan({
      responsibleName: "Bob",
      status: "completed",
      returnedAt: `${TODAY}T09:00:00.000Z`,
    });
    const target = await seedAndMount([active, returned]);
    await waitForCondition(
      () =>
        target.textContent?.includes("Alice") === true &&
        target.textContent?.includes("Bob") === true,
      "les deux cartes rendues",
      800,
      flushSync,
    );

    await toggleChip(target, "Retourné");

    expect(target.textContent).toContain("Bob");
    expect(target.textContent).not.toContain("Alice");
  });

  it("« Mes réservations » ne garde que le responsable courant", async () => {
    const mine = upcomingLoan({ responsibleName: "Alice" });
    const other = upcomingLoan({
      responsibleName: "Benoit",
      responsibleId: "t12user00000002",
    });
    const target = await seedAndMount([mine, other]);
    await waitForCondition(
      () => target.textContent?.includes("Benoit") === true,
      "les deux prêts rendus",
      800,
      flushSync,
    );

    await toggleCheckbox(target, "Mes réservations");
    expect(target.textContent).toContain("Alice");
    expect(target.textContent).not.toContain("Benoit");
  });

  it("le chip flottant décrit les filtres actifs et les réinitialise", async () => {
    const active = upcomingLoan({ responsibleName: "Alice" });
    const target = await seedAndMount([active]);
    await waitForCondition(
      () => target.textContent?.includes("Alice") === true,
      "carte rendue",
      800,
      flushSync,
    );
    const indicator = () =>
      target.querySelector<HTMLElement>(
        '[data-role="active-filters-indicator"]',
      );

    await toggleCheckbox(target, "Mes réservations");
    await toggleCheckbox(target, "Avec pertes/casses");

    expect(indicator()?.textContent).toContain("Mes réservations");
    expect(indicator()?.textContent).toContain("Avec pertes/casses");

    indicator()!
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Effacer tous les filtres"]',
      )!
      .click();
    await settle();

    expect(indicator()).toBeNull();
    expect(checkboxFor(target, "Mes réservations").checked).toBe(false);
    expect(checkboxFor(target, "Avec pertes/casses").checked).toBe(false);
    expect(target.textContent).toContain("Alice");
  });

  it("l'annulation passe par une confirmation puis persiste canceled", async () => {
    const loan = upcomingLoan({ responsibleName: "Alice" });
    const target = await seedAndMount([loan]);
    await waitForCondition(
      () => target.textContent?.includes("Annuler") === true,
      "action d'annulation rendue",
      800,
      flushSync,
    );

    getByText(target, "button", "Annuler").click();
    flushSync();

    getByText(target, "button", "Confirmer l'annulation").click();
    await waitForCondition(
      () =>
        currentFakePb().records("materiel_loan")[0]?.status === "canceled" &&
        cardFor(target, "Alice").textContent?.includes("Annulée") === true,
      "statut annulé persisté et carte rendue",
      800,
      flushSync,
    );
    const card = cardFor(target, "Alice");
    expect(card.textContent).not.toContain("Annuler");
  });

  it("la suppression n'est proposée qu'aux annulées, dans le menu secondaire", async () => {
    const active = upcomingLoan({ responsibleName: "Alice" });
    const canceled = upcomingLoan({
      responsibleName: "Cara",
      status: "canceled",
    });
    const target = await seedAndMount([active, canceled]);

    await waitForCondition(
      () =>
        target.textContent?.includes("Alice") === true &&
        target.textContent?.includes("Cara") === true,
      "les deux cartes rendues",
      800,
      flushSync,
    );

    const activeCard = cardFor(target, "Alice");
    const canceledCard = cardFor(target, "Cara");
    expect(activeCard.textContent).not.toContain("Supprimer");
    expect(canceledCard.textContent).toContain("Supprimer");
    expect(
      canceledCard.querySelector('[title="Exporter en Markdown"]'),
    ).toBeNull();

    getByText(canceledCard, "button", "Supprimer").click();
    flushSync();

    const confirmButtons = Array.from(target.querySelectorAll("button")).filter(
      (button) => button.textContent?.trim() === "Supprimer",
    );
    confirmButtons.at(-1)?.click();
    await waitForCondition(
      () => currentFakePb().records("materiel_loan").length === 1,
      "suppression persistée",
      800,
      flushSync,
    );
    await waitForCondition(
      () => target.textContent?.includes("Cara") !== true,
      "carte retirée de la liste",
      800,
      flushSync,
    );
    expect(target.textContent).toContain("Alice");
  });

  it("l'état vide filtré invite à réinitialiser", async () => {
    const returned = upcomingLoan({
      responsibleName: "Bob",
      status: "completed",
      returnedAt: `${TODAY}T09:00:00.000Z`,
    });
    const target = await seedAndMount([returned]);
    await waitForCondition(
      () => target.textContent?.includes("Bob") === true,
      "archive rendue",
      800,
      flushSync,
    );

    await toggleChip(target, "En attente");
    await waitForCondition(
      () =>
        target.textContent?.includes("Aucune réservation pour ces filtres") ===
        true,
      "état vide filtré",
      800,
      flushSync,
    );
    expect(
      getByText(target, "button", "Réinitialiser les filtres"),
    ).toBeTruthy();
  });

  it("« Vue détaillée » ouvre le dossier sur l'onglet réservation", async () => {
    const returned = upcomingLoan({
      responsibleName: "Bob",
      status: "completed",
      returnedAt: `${TODAY}T09:00:00.000Z`,
    });
    const target = await seedAndMount([returned]);
    await waitForCondition(
      () => target.textContent?.includes("Bob") === true,
      "archive rendue",
      800,
      flushSync,
    );

    vi.mocked(navigateTo).mockClear();
    getByText(target, "button", "Vue détaillée →").click();
    expect(navigateTo).toHaveBeenCalledWith(
      `/dashboard/loans/${TEST_TEAM_ID}/loan/${returned.id}`,
      { search: { tab: "reservation" } },
    );
  });

  it("« Emprunt non effectué » est proposé après le début et clôture le prêt", async () => {
    const inProgress = upcomingLoan({
      responsibleName: "Alice",
      startDate: YESTERDAY,
      endDate: TOMORROW,
    });
    const target = await seedAndMount([inProgress]);
    await waitForCondition(
      () => target.textContent?.includes("Emprunt non effectué") === true,
      "action de clôture rendue",
      800,
      flushSync,
    );

    getByText(target, "button", "Emprunt non effectué").click();
    flushSync();
    getByText(target, "button", "Clôturer l'emprunt").click();

    await waitForCondition(
      () => currentFakePb().records("materiel_loan")[0]?.status === "canceled",
      "prêt clôturé",
      800,
      flushSync,
    );
  });

  it("la confirmation d'une demande passe par une modale puis persiste accepted", async () => {
    const asked = upcomingLoan({
      responsibleName: "Alice",
      status: "asked",
    });
    const target = await seedAndMount([asked]);
    await waitForCondition(
      () => target.textContent?.includes("Confirmer") === true,
      "action de confirmation rendue",
      800,
      flushSync,
    );

    getByText(target, "button", "Confirmer").click();
    flushSync();

    const dialog = target.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error("modale de confirmation introuvable");
    expect(dialog.textContent).toContain("Confirmer la réservation");
    getByText(dialog, "button", "Confirmer").click();

    await waitForCondition(
      () => currentFakePb().records("materiel_loan")[0]?.status === "accepted",
      "statut confirmé persisté",
      800,
      flushSync,
    );
  });

  it("la navbar porte l'action de création de réservation", async () => {
    await seedAndMount([upcomingLoan()]);
    expect(NAV.config?.title).toBe("Team One");
    expect(typeof NAV.config?.actions).toBe("function");

    vi.mocked(navigateTo).mockClear();
    const probe = mountSvelte(NavActionsProbe);
    getByText(probe, "button", "Nouvelle réservation").click();
    expect(navigateTo).toHaveBeenCalledWith(
      `/dashboard/loans/${TEST_TEAM_ID}/new`,
    );
  });
});

describe("LoansPage — bouton Lien emprunteur (navbar)", () => {
  const TOKEN = "A".repeat(48);

  beforeEach(async () => {
    loanSeq = 0;
    NAV.config = null;
    await resetTestState({
      stores: [materielStore],
      sessionStorage: true,
    });
    globalStateMock.isTeamOwner.mockReset();
    globalStateMock.isTeamOwner.mockReturnValue(false);
  });

  afterEach(() => {
    cleanupSvelte();
  });

  function signInFake(): void {
    const fake = currentFakePb();
    fake.authStore.token = "test-token";
    fake.authStore.isValid = true;
    fake.authStore.record = { id: "t12user00000001" } as never;
  }

  function borrowerLinkButton(root: ParentNode): HTMLButtonElement | null {
    return (
      Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.includes("Lien emprunteur"),
      ) ?? null
    );
  }

  it("reste absent pour un membre non owner", async () => {
    await seedAndMount([upcomingLoan()]);
    const probe = mountSvelte(NavActionsProbe);

    expect(borrowerLinkButton(probe)).toBeNull();
    expect(probe.textContent).toContain("Nouvelle réservation");
  });

  it("owner : le bouton ouvre la modale et déclenche ensure", async () => {
    globalStateMock.isTeamOwner.mockReturnValue(true);
    const target = await seedAndMount([upcomingLoan()]);
    signInFake();
    const sent: unknown[] = [];
    vi.spyOn(currentFakePb(), "send").mockImplementation(
      async (_path, options) => {
        sent.push(options?.body);
        return {
          teamId: TEST_TEAM_ID,
          token: TOKEN,
          linkEnabled: true,
          allowBorrowerReturn: false,
          rotatedAt: "",
        } as never;
      },
    );

    const probe = mountSvelte(NavActionsProbe);
    const open = borrowerLinkButton(probe);
    expect(open).not.toBeNull();
    open!.click();
    flushSync();

    await waitForCondition(
      () =>
        sent.length === 1 &&
        target.querySelector('[data-role="borrower-link-url"]') !== null,
      "modale ouverte et ensure appelé",
      800,
      flushSync,
    );

    expect(sent).toEqual([{ teamId: TEST_TEAM_ID, action: "ensure" }]);
    expect(
      target
        .querySelector('[data-role="borrower-link-url"]')
        ?.textContent?.includes(`/emprunter/${TEST_TEAM_ID}?token=${TOKEN}`),
    ).toBe(true);
  });
});
