/**
 * @vitest-environment jsdom
 */

/**
 * RecipeVariants — alternatives du catalogue, raison de fork et event
 * d'origine (US 33, docs/svelte-app-testing.md).
 *
 * Contrat : `forkReason` est rendu en libellé court, l'event d'origine est
 * résolu depuis `eventIds[0]` ; un event non lisible garde la ligne sans nom
 * (repli silencieux, les events ne sont pas tous lisibles).
 */

const recipeStoreMock = vi.hoisted(() => ({
  getVariantGroup: vi.fn(),
}));

const events = vi.hoisted(() => {
  const records = new Map<string, { id: string; name: string }>();
  return { records };
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: recipeStoreMock,
}));

vi.mock("$lib/stores/EventsStore.svelte", () => ({
  eventsStore: {
    getEventById: (id: string) => events.records.get(id) ?? null,
  },
}));

vi.mock("$lib/router", () => ({
  navigate: vi.fn(),
  p: (path: string) => path,
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import RecipeVariants from "../RecipeVariants.svelte";

const CURRENT_ID = "recipe00000001";
const ROOT_ID = "recipe00000002";
const FORK_CORRIGER_ID = "recipe00000003";
const FORK_ADAPTER_ID = "recipe00000004";
const KNOWN_EVENT_ID = "event000000001";

function indexEntry(overrides: Record<string, unknown>) {
  return {
    title: "Tarte aux pommes",
    typeR: "dessert",
    categories: [],
    regime: [],
    draft: false,
    materiel: [],
    region: null,
    serveHot: false,
    cuisson: false,
    check: true,
    saison: [],
    permissionWrite: [],
    plate: 6,
    createdBy: null,
    id: ROOT_ID,
    created: "2026-11-16 10:00:00.000Z",
    updated: "2026-11-16 10:00:00.000Z",
    ingredients: [],
    rootRecipeId: null,
    versionLabel: null,
    forkReason: null,
    eventIds: null,
    ...overrides,
  };
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

beforeEach(() => {
  events.records.clear();
  events.records.set(KNOWN_EVENT_ID, {
    id: KNOWN_EVENT_ID,
    name: "Fête des voisins",
  });
  recipeStoreMock.getVariantGroup.mockReset();
  recipeStoreMock.getVariantGroup.mockResolvedValue({
    root: indexEntry({ id: ROOT_ID }),
    variants: [
      indexEntry({ id: ROOT_ID }),
      indexEntry({ id: CURRENT_ID, rootRecipeId: ROOT_ID }),
      indexEntry({
        id: FORK_CORRIGER_ID,
        rootRecipeId: ROOT_ID,
        versionLabel: "v2-ev-fete-des-voisins",
        forkReason: "corriger",
        eventIds: [KNOWN_EVENT_ID],
      }),
      indexEntry({
        id: FORK_ADAPTER_ID,
        rootRecipeId: ROOT_ID,
        versionLabel: "v3-ev-event-invisible",
        forkReason: "adapter",
        eventIds: ["event000000099"],
      }),
    ],
    isRoot: false,
  });
});

afterEach(() => cleanupSvelte());

describe("RecipeVariants — raison de fork et event d'origine", () => {
  it("affiche la raison courte et l'event d'origine résolu", async () => {
    const target = mountSvelte(RecipeVariants, { recipeId: CURRENT_ID });

    await waitForCondition(
      () =>
        target.querySelector(`[data-variant-id="${FORK_CORRIGER_ID}"]`) !==
        null,
      "les variantes sont rendues",
      200,
      flushSync,
    );

    const correction = target.querySelector(
      `[data-variant-id="${FORK_CORRIGER_ID}"]`,
    ) as HTMLElement;
    expect(text(correction)).toContain("Correction");
    expect(text(correction)).toContain("Fête des voisins");
    expect(text(correction)).toContain("v2-ev-fete-des-voisins");
  });

  it("event d'origine non lisible : repli silencieux, la ligne reste", async () => {
    const target = mountSvelte(RecipeVariants, { recipeId: CURRENT_ID });

    await waitForCondition(
      () =>
        target.querySelector(`[data-variant-id="${FORK_ADAPTER_ID}"]`) !== null,
      "les variantes sont rendues",
      200,
      flushSync,
    );

    const adaptation = target.querySelector(
      `[data-variant-id="${FORK_ADAPTER_ID}"]`,
    ) as HTMLElement;
    expect(text(adaptation)).toContain("Adaptation");
    expect(text(adaptation)).not.toContain("depuis");
  });
});
