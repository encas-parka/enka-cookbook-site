/**
 * @vitest-environment happy-dom
 */

/**
 * LoansPage — rappel du réglage de retour emprunteur à la confirmation.
 *
 * Contrat : un prêt déposé par un emprunteur (compte hors membres de
 * l'équipe) affiche dans la modale de confirmation le rappel du réglage
 * « Autoriser les emprunteurs à déclarer un retour », son effet et le chemin
 * pour le changer ; un prêt de membre n'affiche aucun rappel.
 */

const TEAM_ID = "t12team00000001";
const CURRENT_USER_ID = "t12user00000001";

const teamsState = vi.hoisted(() => ({
  myTeams: [
    {
      id: "t12team00000001",
      name: "Team One",
      members: [
        {
          id: "t12user00000001",
          userId: "t12user00000001",
          name: "Camille",
          userEmail: "",
          roles: ["owner"],
        },
      ] as Array<{
        id: string;
        userId: string;
        name: string;
        userEmail: string;
        roles: string[];
      }>,
    },
  ],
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
  isTeamOwner: vi.fn(() => true),
}));

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: globalStateMock,
}));

vi.mock("$lib/stores/TeamsStore.svelte", () => ({
  teamsStore: {
    get myTeams() {
      return teamsState.myTeams;
    },
    getTeamById: () => undefined,
  },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => ({
  navBarStore: {
    setConfig: () => {},
    actions: undefined,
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
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import {
  makeLoanRecord,
  makeMaterielRecord,
} from "$lib/stores/__tests__/harness/fixtures";
import { addCalendarDays, todayInputDate } from "$lib/utils/date-helpers";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import type { MaterielLoan } from "$lib/types/pb";
import LoansPage from "../LoansPage.svelte";

const TODAY = todayInputDate();
const TOMORROW = addCalendarDays(TODAY, 1);
const IN_FIVE_DAYS = addCalendarDays(TODAY, 5);

let loanSeq = 0;
function nextLoanId(): string {
  loanSeq += 1;
  return `t12acpt${String(loanSeq).padStart(8, "0")}`;
}

function askedLoan(overrides: Partial<MaterielLoan> = {}): MaterielLoan {
  return makeLoanRecord({
    id: nextLoanId(),
    status: "asked",
    startDate: TOMORROW,
    endDate: IN_FIVE_DAYS,
    ownerId: TEAM_ID,
    ...overrides,
  });
}

async function openAcceptConfirm(loan: MaterielLoan): Promise<HTMLElement> {
  currentFakePb().seed("materiel", [makeMaterielRecord({ quantity: 12 })]);
  currentFakePb().seed("materiel_loan", [loan]);
  await materielStore.initialize();
  await waitForTick(5);

  const target = mountSvelte(LoansPage);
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
  return dialog;
}

describe("LoansPage — rappel d'acceptation d'un emprunt emprunteur", () => {
  beforeEach(async () => {
    loanSeq = 0;
    await resetTestState({
      stores: [materielStore],
      sessionStorage: true,
    });
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("prêt déposé par un emprunteur : la confirmation affiche le rappel du réglage et où le changer", async () => {
    const loan = askedLoan({
      borrowerUser: "borrower0000001",
      responsibleId: "borrower0000001",
      responsibleName: "Emprunteur Externe",
    });

    const dialog = await openAcceptConfirm(loan);

    expect(dialog.textContent).toContain("Confirmer la réservation");
    expect(dialog.textContent).toContain(
      "Autoriser les emprunteurs à déclarer un retour",
    );
    expect(dialog.textContent).toContain(
      "seul un membre de l'équipe peut enregistrer le retour",
    );
    expect(dialog.textContent).toContain("onglet « Emprunteurs »");
  });

  it("prêt d'un membre : la confirmation n'affiche aucun rappel", async () => {
    const loan = askedLoan({
      borrowerUser: CURRENT_USER_ID,
      responsibleId: CURRENT_USER_ID,
      responsibleName: "Camille",
    });

    const dialog = await openAcceptConfirm(loan);

    expect(dialog.textContent).toContain("Confirmer la réservation");
    expect(dialog.textContent).not.toContain(
      "Autoriser les emprunteurs à déclarer un retour",
    );
    expect(dialog.textContent).not.toContain("onglet « Emprunteurs »");
  });
});
