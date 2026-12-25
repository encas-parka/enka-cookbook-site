/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielPage — parcours des facettes d'inventaire (docs/svelte-app-testing.md).
 *
 * Contrat : les six états dérivés sont proposés ; cocher un état filtre les
 * cartes, décocher le retire ; deux états se cumulent (OU) et « Effacer »
 * restaure l'inventaire complet. La rangée d'ajout en haut de page ouvre la
 * modale catalogue de l'équipe active.
 *
 * Seam : vraie page, vrai materielStore, vrai pb-sync et Dexie, transport PB
 * factice. Sont doublés : routeur, session, équipes, navbar et toasts.
 */

vi.mock("$lib/router", () => ({
  route: {
    params: { teamId: "t12team00000001" },
    pathname: "/dashboard/materiel/t12team00000001",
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
    getTeamById: (id: string) =>
      id === "t12team00000001" ? { id, name: "Team One" } : undefined,
  },
}));

vi.mock("$lib/stores/NavBarStore.svelte", () => {
  // Capture fonctionnelle : le test du dock monte la vraie PageActionDock,
  // qui lit `dockActions` (repli sur `actions`) comme en production.
  const state: {
    config: { actions?: unknown; dockActions?: unknown } | undefined;
  } = { config: undefined };
  return {
    navBarStore: {
      setConfig: vi.fn(
        (config: { actions?: unknown; dockActions?: unknown }) => {
          state.config = config;
        },
      ),
      get actions() {
        return state.config?.actions;
      },
      get dockActions() {
        return state.config?.dockActions ?? state.config?.actions;
      },
    },
  };
});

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
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { makeMaterielRecord } from "$lib/stores/__tests__/harness/fixtures";
import type { MaterielDisplayState } from "$lib/types/materiel.types";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import MaterielPage from "../MaterielPage.svelte";
import PageActionDock from "$lib/components/ui/PageActionDock.svelte";
import NavActionsProbe from "./NavActionsProbe.svelte";

const ALL_STATES: MaterielDisplayState[] = [
  "complete",
  "partial",
  "repair",
  "depleted",
  "loan",
  "reserved",
];

/** La rangée d'ajout, nommée par son titre résolu (`aria-labelledby`). */
function addCatalogEntry(target: HTMLElement): HTMLButtonElement {
  const entry = Array.from(target.querySelectorAll("button")).find((button) => {
    const titleId = button.getAttribute("aria-labelledby") ?? "";
    return (
      titleId !== "" &&
      target.querySelector(`#${titleId}`)?.textContent === "Ajouter du matériel"
    );
  });
  if (!entry) throw new Error("Rangée « Ajouter du matériel » introuvable");
  return entry;
}

/** Noms des cartes de l'inventaire, triés pour ignorer l'ordre des groupes. */
function cardNames(target: HTMLElement): string[] {
  return Array.from(target.querySelectorAll("[data-materiel-card] h3"))
    .map((heading) => heading.textContent?.trim() ?? "")
    .filter(Boolean)
    .sort();
}

/** L'input checkbox d'un état dérivé, désigné par sa valeur métier. */
function stateCheckbox(
  target: HTMLElement,
  state: MaterielDisplayState,
): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    `fieldset[data-section="state"] input[data-value="${state}"]`,
  );
  if (!input) throw new Error(`Checkbox de l'état « ${state} » introuvable`);
  return input;
}

async function seedAndMount(): Promise<HTMLElement> {
  currentFakePb().seed("materiel", [
    makeMaterielRecord({
      id: "t03matcomplete01",
      name: "Gastro",
      type: "other",
      quantity: 5,
    }),
    makeMaterielRecord({
      id: "t03matrepair001",
      name: "Mixeur",
      type: "electronic",
      quantity: 2,
      repairQuantity: 2,
    }),
    makeMaterielRecord({
      id: "t03matdepleted1",
      name: "Table",
      type: "dish",
      quantity: 0,
    }),
  ]);
  currentFakePb().seed("materiel_loan", []);
  await materielStore.initialize();
  await waitForTick(5);

  const target = mountSvelte(MaterielPage);
  await waitForCondition(
    () =>
      target.querySelector('fieldset[data-section="type"]') !== null &&
      cardNames(target).length === 3,
    "page inventaire rendue",
    800,
    flushSync,
  );
  return target;
}

describe("MaterielPage — facettes d'inventaire", () => {
  beforeEach(async () => {
    await resetTestState({
      stores: [materielStore],
      sessionStorage: true,
    });
  });

  afterEach(() => cleanupSvelte());

  it("propose les six états ; un état filtre les cartes et se retire", async () => {
    const target = await seedAndMount();
    expect(cardNames(target)).toEqual(["Gastro", "Mixeur", "Table"]);

    for (const state of ALL_STATES) {
      expect(stateCheckbox(target, state)).toBeTruthy();
    }

    stateCheckbox(target, "repair").click();
    flushSync();

    expect(cardNames(target)).toEqual(["Mixeur"]);
    expect(stateCheckbox(target, "repair").checked).toBe(true);

    stateCheckbox(target, "repair").click();
    flushSync();

    expect(cardNames(target)).toEqual(["Gastro", "Mixeur", "Table"]);
  });

  it("deux états se cumulent et « Effacer » restaure l'inventaire", async () => {
    const target = await seedAndMount();

    stateCheckbox(target, "repair").click();
    flushSync();
    stateCheckbox(target, "depleted").click();
    flushSync();

    expect(cardNames(target)).toEqual(["Mixeur", "Table"]);

    const clear = target.querySelector<HTMLButtonElement>(
      'button[data-action="clear-filters"]',
    );
    if (!clear) throw new Error("Effacer les filtres introuvable");
    clear.click();
    flushSync();

    expect(cardNames(target)).toEqual(["Gastro", "Mixeur", "Table"]);
    expect(stateCheckbox(target, "repair").checked).toBe(false);
    expect(stateCheckbox(target, "depleted").checked).toBe(false);
  });

  it("le chip flottant décrit les filtres actifs et les réinitialise", async () => {
    const target = await seedAndMount();
    const indicator = () =>
      target.querySelector<HTMLElement>(
        '[data-role="active-filters-indicator"]',
      );

    const typeCheckbox = target.querySelector<HTMLInputElement>(
      'fieldset[data-section="type"] input[data-value="electronic"]',
    );
    if (!typeCheckbox)
      throw new Error("Checkbox du type « electronic » introuvable");
    typeCheckbox.click();
    flushSync();
    stateCheckbox(target, "repair").click();
    flushSync();

    expect(cardNames(target)).toEqual(["Mixeur"]);
    expect(indicator()?.textContent).toContain("Électronique");
    expect(indicator()?.textContent).toContain("En réparation");

    indicator()!
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Effacer tous les filtres"]',
      )!
      .click();
    await waitForTick(2);
    flushSync();

    expect(indicator()).toBeNull();
    expect(typeCheckbox.checked).toBe(false);
    expect(stateCheckbox(target, "repair").checked).toBe(false);
    expect(cardNames(target)).toEqual(["Gastro", "Mixeur", "Table"]);
  });

  it("la rangée d'ajout ouvre la modale catalogue de l'équipe active", async () => {
    const target = await seedAndMount();

    addCatalogEntry(target).click();
    flushSync();

    const dialog = target.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Ajouter du matériel");
    expect(dialog?.textContent).toContain(
      "Catalogue et créations hors catalogue",
    );
  });

  it("le dock mobile ajoute « Ajouter matériel » et ouvre la même modale catalogue", async () => {
    const target = await seedAndMount();
    const dock = mountSvelte(PageActionDock);

    const addMaterial = Array.from(dock.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("Ajouter matériel"),
    );
    if (!addMaterial)
      throw new Error("Action de dock « Ajouter matériel » introuvable");
    // La réservation du header reste dans la barre, à côté du nouvel ajout.
    expect(dock.textContent).toContain("Nouvelle réservation");

    addMaterial.click();
    flushSync();

    const dialog = target.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Ajouter du matériel");
    expect(dialog?.textContent).toContain(
      "Catalogue et créations hors catalogue",
    );
  });
});

describe("MaterielPage — bouton Lien emprunteur (navbar)", () => {
  const TEAM_ID = "t12team00000001";
  const TOKEN = "A".repeat(48);

  beforeEach(async () => {
    await resetTestState({
      stores: [materielStore],
      sessionStorage: true,
    });
    globalStateMock.isTeamOwner.mockReset();
    globalStateMock.isTeamOwner.mockReturnValue(false);
  });

  afterEach(() => cleanupSvelte());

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
    await seedAndMount();
    const probe = mountSvelte(NavActionsProbe);

    expect(borrowerLinkButton(probe)).toBeNull();
    expect(probe.textContent).toContain("Nouvelle réservation");
  });

  it("owner : le bouton ouvre la modale et déclenche ensure", async () => {
    globalStateMock.isTeamOwner.mockReturnValue(true);
    const target = await seedAndMount();
    signInFake();
    const sent: unknown[] = [];
    vi.spyOn(currentFakePb(), "send").mockImplementation(
      async (_path, options) => {
        sent.push(options?.body);
        return {
          teamId: TEAM_ID,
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

    expect(sent).toEqual([{ teamId: TEAM_ID, action: "ensure" }]);
    expect(
      target
        .querySelector('[data-role="borrower-link-url"]')
        ?.textContent?.includes(`/emprunter/${TEAM_ID}?token=${TOKEN}`),
    ).toBe(true);
  });
});
