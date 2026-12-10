/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeHistorySection — versions passées, comparaison à la demande.
 *
 * Contrat : la section est repliée par défaut et charge au premier dépliage ;
 * elle ne liste que des versions antérieures (« Remplacée le … par … »), sans
 * badge « Version actuelle » ni revert ; l'action Comparer remonte la
 * révision choisie à la page, qui ouvre le panneau.
 */

vi.mock("$lib/stores/GlobalState.svelte", async () => {
  const { globalStateStub } =
    await import("$lib/test/global-state-stub.svelte");
  return { globalState: globalStateStub };
});

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  TEST_RECIPE_ID,
  TEST_USER_ID,
  T0,
  T1,
} from "$lib/stores/__tests__/harness/fixtures";
import { recipeRevisionsStore } from "$lib/stores/RecipeRevisionsStore.svelte";
import { globalStateStub } from "$lib/test/global-state-stub.svelte";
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
  const onCompare = vi.fn();
  const target = mountSvelte(RecipeHistorySection, {
    recipeId: TEST_RECIPE_ID,
    onCompare,
    ...overrides,
  });
  return { target, onCompare };
}

function expand(target: HTMLElement): void {
  const toggle = target.querySelector<HTMLElement>(
    '[data-action="toggle-history"]',
  );
  if (!toggle) throw new Error("Bouton d'historique introuvable");
  toggle.click();
  flushSync();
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
  globalStateStub.userId = TEST_USER_ID;
  globalStateStub.userName = "Aline";
});

afterEach(() => cleanupSvelte());

describe("RecipeHistorySection", () => {
  it("repliée par défaut, puis liste les versions antérieures au dépliage", async () => {
    seedRevisions();
    const { target } = mountHistory();

    expect(target.querySelectorAll("[data-revision-id]")).toHaveLength(0);

    expand(target);
    await waitForRows(target, 2);

    const content = text(target);
    expect(content).toContain("Remplacée le");
    expect(content).toContain("par Aline");
    expect(content).not.toContain("Version actuelle");
    expect(
      target.querySelectorAll('[data-action="revert-revision"]'),
    ).toHaveLength(0);
    expect(
      target.querySelectorAll('[data-action="compare-revision"]'),
    ).toHaveLength(2);
  });

  it("l'action Comparer remonte la révision choisie", async () => {
    seedRevisions();
    const { target, onCompare } = mountHistory();
    expand(target);
    await waitForRows(target, 2);

    (
      target.querySelector('[data-action="compare-revision"]') as HTMLElement
    ).click();
    flushSync();

    expect(onCompare).toHaveBeenCalledTimes(1);
    expect(onCompare).toHaveBeenCalledWith(
      expect.objectContaining({
        id: RECENT_ID,
        snapshot: { title: "Tarte aux pommes", plate: 6 },
      }),
    );
  });

  it("aucune révision : état vide explicite après lecture", async () => {
    const { target } = mountHistory();
    expand(target);

    await waitForCondition(
      () =>
        text(target).includes(
          "Aucune version antérieure enregistrée pour cette recette",
        ),
      "l'état vide est rendu",
      200,
      flushSync,
    );
  });
});
