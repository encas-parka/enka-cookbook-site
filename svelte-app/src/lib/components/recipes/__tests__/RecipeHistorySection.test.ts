/**
 * @vitest-environment jsdom
 */

/**
 * RecipeHistorySection — historique attribué et revert (docs/svelte-app-testing.md).
 *
 * Seam : vrai service + vrai store de révisions sur le transport PocketBase
 * factice ; `revertRecipeToRevision` est doublé (le payload contenu-seul est
 * épinglé au seam domaine). Contrats : lecture à la demande, attribution,
 * « version actuelle » non restaurable, revert confirmé puis rafraîchissement,
 * absence d'action sans droit d'édition.
 */

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { globalStateStub } =
    await import("$lib/test/global-state-stub.svelte");
  return { globalState: globalStateStub };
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

const revertMock = vi.hoisted(() => vi.fn());

vi.mock("$lib/recipes/recipe-revision", () => ({
  revertRecipeToRevision: revertMock,
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte, getByText } from "$lib/test/mount-svelte";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeRecipeRecord,
  TEST_RECIPE_ID,
  TEST_USER_ID,
  T0,
  T1,
} from "$lib/stores/__tests__/harness/fixtures";
import { recipeRevisionsStore } from "$lib/stores/RecipeRevisionsStore.svelte";
import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
import { globalStateStub } from "$lib/test/global-state-stub.svelte";
import { toastStub } from "$lib/test/toast-stub";
import RecipeHistorySection from "../RecipeHistorySection.svelte";

const RECENT_ID = "revision0000001";
const OLDER_ID = "revision0000002";

function seedRevisions(): void {
  currentFakePb().seed("recipe_revisions", [
    {
      id: RECENT_ID,
      recipeId: TEST_RECIPE_ID,
      userId: TEST_USER_ID,
      snapshot: { title: "Tarte aux pommes", plate: 6 },
      created: pbDate(T1),
      expand: { userId: { id: TEST_USER_ID, name: "Aline" } },
    },
    {
      id: OLDER_ID,
      recipeId: TEST_RECIPE_ID,
      userId: null,
      snapshot: { title: "Ancienne tarte", plate: 4 },
      created: pbDate(T0),
    },
  ]);
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

function mountHistory(overrides: Record<string, unknown> = {}) {
  const onReverted = vi.fn();
  const target = mountSvelte(RecipeHistorySection, {
    recipeId: TEST_RECIPE_ID,
    canRevert: true,
    onReverted,
    ...overrides,
  });
  return { target, onReverted };
}

async function waitForRows(target: HTMLElement, count: number): Promise<void> {
  await waitForCondition(
    () => target.querySelectorAll("[data-revision-id]").length === count,
    "les révisions sont rendues",
    200,
    flushSync,
  );
}

beforeEach(() => {
  currentFakePb().reset();
  recipeRevisionsStore.softReset();
  revertMock.mockReset();
  revertMock.mockImplementation(async () => makeRecipeRecord());
  toastStub.reset();
  globalStateStub.userId = TEST_USER_ID;
  globalStateStub.userName = "Aline";
});

afterEach(() => cleanupSvelte());

describe("RecipeHistorySection", () => {
  it("affiche les révisions attribuées, la plus récente comme version actuelle", async () => {
    seedRevisions();
    const { target } = mountHistory();
    await waitForRows(target, 2);

    const content = text(target);
    expect(content).toContain("Aline");
    expect(content).toContain("Auteur non renseigné");
    expect(content).toContain("Version actuelle");

    // La version actuelle ne se restaure pas elle-même : une seule action.
    expect(
      target.querySelectorAll('[data-action="revert-revision"]'),
    ).toHaveLength(1);
  });

  it("revert : confirmation puis restauration de la révision choisie", async () => {
    seedRevisions();
    const { target, onReverted } = mountHistory();
    await waitForRows(target, 2);

    (
      target.querySelector('[data-action="revert-revision"]') as HTMLElement
    ).click();
    flushSync();

    getByText(target, "button", "Restaurer").click();
    flushSync();

    await waitForCondition(
      () => onReverted.mock.calls.length === 1,
      "le revert aboutit et rafraîchit la fiche",
      200,
      flushSync,
    );

    expect(revertMock).toHaveBeenCalledWith(
      TEST_RECIPE_ID,
      expect.objectContaining({
        id: OLDER_ID,
        snapshot: { title: "Ancienne tarte", plate: 4 },
      }),
    );
  });

  it("sans droit d'édition : historique visible, revert absent", async () => {
    seedRevisions();
    const { target } = mountHistory({ canRevert: false });
    await waitForRows(target, 2);

    expect(
      target.querySelectorAll('[data-action="revert-revision"]'),
    ).toHaveLength(0);
    // L'historique reste lisible : les révisions sont rendues sans action.
    expect(target.querySelectorAll("[data-revision-id]")).toHaveLength(2);
  });

  it("verrou d'un tiers : revert refusé sans écriture", async () => {
    currentFakePb().seed("locks", [
      {
        id: `recipe_${TEST_RECIPE_ID}`,
        userId: "otheruser000001",
        userName: "Marion",
        expiresAt: new Date(Date.now() + 7 * 60_000).toISOString(),
      },
    ]);
    seedRevisions();
    const { target, onReverted } = mountHistory();
    await waitForRows(target, 2);

    (
      target.querySelector('[data-action="revert-revision"]') as HTMLElement
    ).click();
    flushSync();
    getByText(target, "button", "Restaurer").click();
    flushSync();

    await waitForCondition(
      () => target.querySelector('[data-role="revert-error"]') !== null,
      "le refus de verrou est rendu",
      200,
      flushSync,
    );
    expect(revertMock).not.toHaveBeenCalled();
    expect(onReverted).not.toHaveBeenCalled();
  });

  it("perte d'accès en écriture : silence total (ni erreur, ni action)", async () => {
    revertMock.mockRejectedValueOnce(
      new RecordWriteDeniedError(TEST_RECIPE_ID, "recipes"),
    );
    seedRevisions();
    const { target, onReverted } = mountHistory();
    await waitForRows(target, 2);

    (
      target.querySelector('[data-action="revert-revision"]') as HTMLElement
    ).click();
    flushSync();
    getByText(target, "button", "Restaurer").click();
    flushSync();

    await waitForCondition(
      () => revertMock.mock.calls.length === 1,
      "la tentative de revert part",
      200,
      flushSync,
    );
    // Laisse retomber le catch (rejet déjà consommé par l'attente ci-dessus).
    await waitForCondition(
      () => toastStub.dismiss.mock.calls.length === 1,
      "le toast de chargement est refermé sans erreur",
      200,
      flushSync,
    );

    expect(onReverted).not.toHaveBeenCalled();
    expect(target.querySelector('[data-role="revert-error"]')).toBeNull();
    expect(toastStub.error).not.toHaveBeenCalled();
    expect(
      toastStub.update.mock.calls.some(
        ([, updates]) => updates.state === "error",
      ),
    ).toBe(false);
  });

  it("aucune révision : état vide explicite après lecture", async () => {
    const { target } = mountHistory();
    await waitForCondition(
      () =>
        text(target).includes(
          "Aucune modification enregistrée pour cette recette",
        ),
      "l'état vide est rendu",
      200,
      flushSync,
    );
  });
});
