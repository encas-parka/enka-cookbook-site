/**
 * @vitest-environment happy-dom
 */

/**
 * LoanEditPage — parcours du dossier d'une réservation.
 *
 * Contrats :
 *  - la phase décide la vue par défaut (réservation avant / jour J, fiche de
 *    retour après) ; `?tab=` ne force la fiche de retour que si elle est
 *    légitime ;
 *  - le formulaire affiche le responsable enregistré, pas l'éditeur ;
 *  - la leftbar de facettes n'est montée que tant que les items sont
 *    éditables ;
 *  - après le début, « Emprunt non effectué » clôture le prêt ;
 *  - un prêt échu annonce une date de retour tardive et montre les
 *    réservations impactées.
 *
 * Seam : vraie page, vrai store, vrai pb-sync et Dexie, transport PB factice.
 * Sont doublés : routeur, session, équipes, navbar et toasts.
 */

const ROUTE = vi.hoisted(() => ({
  params: {
    teamId: "t12team00000001",
    loanId: "t12loan00000001",
  } as Record<string, string | undefined>,
  pathname: "/dashboard/loans/t12team00000001/loan/t12loan00000001",
  search: {} as Record<string, string>,
}));

const NAV = vi.hoisted(() => ({
  config: null as { title?: string; actions?: unknown } | null,
}));

vi.mock("$lib/router", () => ({
  route: ROUTE,
  navigate: vi.fn(),
  navigateTo: vi.fn(),
  p: (path: string) => path,
  searchParams: { get: () => null, set: () => {} },
  blockNavigation: vi.fn(() => vi.fn()),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "t12user00000001",
    userName: "Camille",
    isAuthenticated: true,
    isDesktop: true,
  },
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
  setInputValue,
} from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import {
  makeLoanRecord,
  makeMaterielRecord,
  TEST_LOAN_ID,
  TEST_MATERIEL_ID,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { navigate } from "$lib/router";
import {
  addCalendarDays,
  formatDateDayMonthShort,
  todayInputDate,
} from "$lib/utils/date-helpers";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import type { MaterielLoan } from "$lib/types/pb";
import LoanEditPage from "../LoanEditPage.svelte";

const TODAY = todayInputDate();
const YESTERDAY = addCalendarDays(TODAY, -1);
const TOMORROW = addCalendarDays(TODAY, 1);
const IN_FIVE_DAYS = addCalendarDays(TODAY, 5);
const FIVE_DAYS_AGO = addCalendarDays(TODAY, -5);
const TWO_DAYS_AGO = addCalendarDays(TODAY, -2);

function loanFor(overrides: Partial<MaterielLoan> = {}): MaterielLoan {
  return makeLoanRecord({
    id: TEST_LOAN_ID,
    startDate: TOMORROW,
    endDate: IN_FIVE_DAYS,
    responsibleId: "t12user00000001",
    responsibleName: "Alice",
    ownerId: TEST_TEAM_ID,
    ...overrides,
  });
}

async function seedAndMount(
  loan: MaterielLoan,
  waitText: string,
  extraLoans: MaterielLoan[] = [],
): Promise<HTMLElement> {
  currentFakePb().seed("materiel", [
    makeMaterielRecord({ quantity: 12, id: TEST_MATERIEL_ID }),
  ]);
  currentFakePb().seed("materiel_loan", [loan, ...extraLoans]);
  await materielStore.initialize();
  await waitForTick(5);

  const target = mountSvelte(LoanEditPage);
  await waitForCondition(
    () => target.textContent?.includes(waitText) === true,
    `dossier rendu (${waitText})`,
    1200,
    flushSync,
  );
  return target;
}

function responsibleInput(target: HTMLElement): HTMLInputElement {
  const label = Array.from(target.querySelectorAll("label")).find((el) =>
    el.textContent?.includes("Responsable"),
  );
  const input = label?.querySelector<HTMLInputElement>('input[type="text"]');
  if (!input) throw new Error("Champ Responsable introuvable");
  return input;
}

/** La rangée de bascule de vue, nommée par son titre résolu (`aria-labelledby`). */
function viewSwitchEntry(
  target: HTMLElement,
  label: string,
): HTMLButtonElement {
  const entry = Array.from(target.querySelectorAll("button")).find((button) => {
    const titleId = button.getAttribute("aria-labelledby") ?? "";
    return (
      titleId !== "" &&
      target.querySelector(`#${titleId}`)?.textContent === label
    );
  });
  if (!entry) throw new Error(`Rangée de bascule « ${label} » introuvable`);
  return entry;
}

describe("LoanEditPage — vue par défaut et politique de phase", () => {
  beforeEach(async () => {
    ROUTE.params = {
      teamId: TEST_TEAM_ID,
      loanId: TEST_LOAN_ID,
    };
    ROUTE.search = {};
    NAV.config = null;
    vi.mocked(navigate).mockClear();
    await resetTestState({
      stores: [materielStore],
      sessionStorage: true,
    });
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("avant le début : réservation, responsable enregistré, facettes et annulation", async () => {
    const target = await seedAndMount(loanFor(), "Période & événement");

    expect(responsibleInput(target).value).toBe("Alice");
    expect(target.textContent).toContain("Filtres");
    expect(getByText(target, "button", "Annuler la réservation")).toBeTruthy();
    expect(viewSwitchEntry(target, "Fiche de retour")).toBeTruthy();
    // Les onglets internes ont disparu : la seule mention d'onglet est la
    // barre de section (Inventaire / Réservation).
    expect(queryByText(target, ".tab", "Fiche de retour")).toBeNull();

    viewSwitchEntry(target, "Fiche de retour").click();
    flushSync();
    expect(target.textContent).toContain("Matériels empruntés");
  });

  it("après le début, non échu : fiche de retour par défaut, sans facettes ni annulation", async () => {
    const target = await seedAndMount(
      loanFor({ startDate: YESTERDAY, endDate: TOMORROW }),
      "Matériels empruntés",
    );

    expect(target.textContent).toContain("Emprunt non effectué");
    expect(target.textContent).not.toContain("Filtres");
    expect(queryByText(target, "button", "Annuler la réservation")).toBeNull();
    expect(
      getByText(target, "button", "Ajuster la date de retour"),
    ).toBeTruthy();
    // L'annonce est disponible dès après le jour de début, pas seulement échu.
    expect(target.textContent).toContain("Retour annoncé");
    expect(getByText(target, "button", "Annoncer le retour")).toBeTruthy();
  });

  it("?tab=return sur un prêt encore éditable ouvre la fiche de retour", async () => {
    ROUTE.search = { tab: "return" };
    const target = await seedAndMount(loanFor(), "Matériels empruntés");
    expect(target.textContent).toContain("Matériels empruntés");
  });

  it("« Emprunt non effectué » clôture le prêt en canceled et retire la vue", async () => {
    const target = await seedAndMount(
      loanFor({ startDate: YESTERDAY, endDate: TOMORROW }),
      "Matériels empruntés",
    );

    getByText(target, "button", "Emprunt non effectué").click();
    flushSync();
    getByText(target, "button", "Clôturer l'emprunt").click();

    await waitForCondition(
      () => currentFakePb().records("materiel_loan")[0]?.status === "canceled",
      "prêt clôturé en annulé",
      1200,
      flushSync,
    );
    await waitForCondition(
      () =>
        vi
          .mocked(navigate)
          .mock.calls.some(
            ([path]) => path === `/dashboard/loans/${TEST_TEAM_ID}`,
          ),
      "retour à la liste",
      1200,
      flushSync,
    );
  });

  it("annulée : alerte « clos par » depuis le tampon et ligne « Modifié aussi par »", async () => {
    const closedAt = `${TWO_DAYS_AGO}T09:00:00.000Z`;
    const target = await seedAndMount(
      loanFor({
        status: "canceled",
        completedAt: closedAt,
        completedById: "t12user00000002",
        completedByName: "Chloé",
        modifications: [
          {
            entryId: "entry-trace-001",
            at: `${FIVE_DAYS_AGO}T08:00:00.000Z`,
            actorId: "t12user00000003",
            actorName: "Bob",
            action: "amended",
          },
        ],
      }),
      "clos par Chloé",
    );

    expect(target.textContent).toContain(formatDateDayMonthShort(closedAt));
    expect(target.textContent).toContain("Modifié aussi par Bob.");
  });

  it("retournée : alerte « clos par » sur la vue réservation explicite", async () => {
    ROUTE.search = { tab: "reservation" };
    const closedAt = `${YESTERDAY}T09:00:00.000Z`;
    const target = await seedAndMount(
      loanFor({
        status: "completed",
        returnedAt: closedAt,
        completedAt: closedAt,
        completedById: "t12user00000002",
        completedByName: "Chloé",
      }),
      "clos par Chloé",
    );

    expect(target.textContent).toContain("Retourné");
    expect(target.textContent).toContain(formatDateDayMonthShort(closedAt));
  });

  it("l'annulation jusqu'au jour J est confirmée et persiste canceled", async () => {
    const target = await seedAndMount(loanFor(), "Période & événement");

    getByText(target, "button", "Annuler la réservation").click();
    flushSync();
    getByText(target, "button", "Confirmer l'annulation").click();

    await waitForCondition(
      () => currentFakePb().records("materiel_loan")[0]?.status === "canceled",
      "annulation persistée",
      1200,
      flushSync,
    );
  });
});

describe("LoanEditPage — retard annoncé et réservations impactées", () => {
  beforeEach(async () => {
    ROUTE.params = {
      teamId: TEST_TEAM_ID,
      loanId: TEST_LOAN_ID,
    };
    ROUTE.search = {};
    NAV.config = null;
    vi.mocked(navigate).mockClear();
    await resetTestState({
      stores: [materielStore],
      sessionStorage: true,
    });
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("un prêt échu montre la fiche de retour, l'annonce et les réservations impactées", async () => {
    const late = loanFor({
      startDate: FIVE_DAYS_AGO,
      endDate: TWO_DAYS_AGO,
    });
    const future = makeLoanRecord({
      id: "t12loan00000002",
      startDate: IN_FIVE_DAYS,
      endDate: addCalendarDays(TODAY, 7),
      responsibleId: "t12user00000002",
      responsibleName: "Bob",
      ownerId: TEST_TEAM_ID,
      materiels: [
        {
          materielId: TEST_MATERIEL_ID,
          materielName: "Gastro 1/1",
          quantity: 1,
        },
      ],
    });

    const target = await seedAndMount(late, "Matériels empruntés", [future]);

    expect(
      getByText(target, ".badge", "En retard — retour non annoncé"),
    ).toBeTruthy();
    expect(getByText(target, "button", "Annoncer un retard")).toBeTruthy();
    expect(target.textContent).toContain("Réservations impactées");
    expect(target.textContent).toContain("Bob");

    const announceInput =
      target.querySelector<HTMLInputElement>('input[type="date"]');
    if (!announceInput) throw new Error("Champ date annoncée introuvable");
    const announced = addCalendarDays(TODAY, 2);
    setInputValue(announceInput, announced);

    const announceButton = getByText(
      target,
      "button",
      "Annoncer le retour",
    ) as HTMLButtonElement;
    expect(announceButton.disabled).toBe(false);
    announceButton.click();

    await waitForCondition(
      () =>
        currentFakePb().records("materiel_loan")[0]?.expectedReturnDate ===
        announced,
      "date annoncée persistée",
      1200,
      flushSync,
    );

    // La fenêtre d'extension s'arrête avant la réservation future : plus
    // d'impact.
    await waitForCondition(
      () => target.textContent?.includes("Réservations impactées") !== true,
      "impact resserré après l'annonce",
      1200,
      flushSync,
    );
  });
});
