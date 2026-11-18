/**
 * @vitest-environment jsdom
 */

/**
 * RecipeVariants — alternatives du catalogue, badges d'orientation, bandeau de
 * correction et event d'origine (docs/svelte-app-testing.md).
 *
 * Contrat : les orientations de `forkSubReasons` sont badgées, sauf si le
 * `versionLabel` les porte déjà ; une raison de fork ne produit plus de badge ;
 * le bandeau « correction proposée » n'apparaît que sur la racine du groupe,
 * avec un lien vers la première correction ; l'event d'origine est résolu
 * depuis `eventIds[0]`, avec repli silencieux.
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
import { makeRecipeIndexEntry } from "$lib/stores/__tests__/harness/fixtures";
import RecipeVariants from "../RecipeVariants.svelte";

const ROOT_ID = "recipe00000001";
const VARIANT_ID = "recipe00000002";
const CORRIGER_ID = "recipe00000003";
const CORRIGER_RECENT_ID = "recipe00000004";
const ADAPTER_ID = "recipe00000005";
const KNOWN_EVENT_ID = "event000000001";

function variant(overrides: Record<string, unknown>) {
  return makeRecipeIndexEntry({
    title: "Tarte aux pommes",
    ...overrides,
  });
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

async function mountWithGroup(
  recipeId: string,
  variants: ReturnType<typeof variant>[],
): Promise<HTMLElement> {
  recipeStoreMock.getVariantGroup.mockResolvedValue({
    root: variants.find((entry) => entry.id === ROOT_ID) ?? null,
    variants,
    isRoot: recipeId === ROOT_ID,
  });

  const target = mountSvelte(RecipeVariants, { recipeId });
  await waitForCondition(
    () => target.querySelector("[data-variant-id]") !== null,
    "les variantes sont rendues",
    200,
    flushSync,
  );
  return target;
}

function baseGroup() {
  return [
    variant({ id: ROOT_ID }),
    variant({
      id: VARIANT_ID,
      rootRecipeId: ROOT_ID,
      versionLabel: "économique",
      forkReason: "adapter",
      forkSubReasons: ["economique", "quantites"],
      eventIds: [KNOWN_EVENT_ID],
      created: "2026-11-10 10:00:00.000Z",
    }),
    variant({
      id: CORRIGER_ID,
      rootRecipeId: ROOT_ID,
      versionLabel: "corrigée",
      forkReason: "corriger",
      forkSubReasons: ["quantites"],
      created: "2026-11-12 10:00:00.000Z",
    }),
    variant({
      id: ADAPTER_ID,
      rootRecipeId: ROOT_ID,
      versionLabel: "v3-ev-event-invisible",
      forkReason: "adapter",
      forkSubReasons: ["simple"],
      eventIds: ["event000000099"],
      created: "2026-11-13 10:00:00.000Z",
    }),
  ];
}

beforeEach(() => {
  events.records.clear();
  events.records.set(KNOWN_EVENT_ID, {
    id: KNOWN_EVENT_ID,
    name: "Fête des voisins",
  });
  recipeStoreMock.getVariantGroup.mockReset();
});

afterEach(() => cleanupSvelte());

describe("RecipeVariants — badges d'orientation", () => {
  it("badge l'orientation absente du label, ignore les motifs", async () => {
    const target = await mountWithGroup(ROOT_ID, baseGroup());

    const adapter = target.querySelector(
      `[data-variant-id="${ADAPTER_ID}"]`,
    ) as HTMLElement;
    expect(
      adapter.querySelector('[data-orientation="simple"]')?.textContent,
    ).toContain("simple");

    // `quantites` est un motif de correction, pas une orientation.
    const correction = target.querySelector(
      `[data-variant-id="${CORRIGER_ID}"]`,
    ) as HTMLElement;
    expect(correction.querySelector("[data-orientation]")).toBeNull();
  });

  it("n'ajoute pas de badge quand le label porte déjà l'orientation", async () => {
    const target = await mountWithGroup(ROOT_ID, baseGroup());

    const adapter = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"]`,
    ) as HTMLElement;
    expect(text(adapter)).toContain("économique");
    expect(adapter.querySelector('[data-orientation="economique"]')).toBeNull();
  });

  it("la raison de fork ne produit plus de badge", async () => {
    const target = await mountWithGroup(ROOT_ID, baseGroup());

    const rendered = text(target);
    expect(rendered).not.toContain("Correction");
    expect(rendered).not.toContain("Adaptation");
  });
});

describe("RecipeVariants — bandeau de correction", () => {
  it("sur la racine : bandeau et lien vers la première correction", async () => {
    const group = baseGroup();
    group.push(
      variant({
        id: CORRIGER_RECENT_ID,
        rootRecipeId: ROOT_ID,
        versionLabel: "corrigée-2",
        forkReason: "corriger",
        created: "2026-11-14 10:00:00.000Z",
      }),
    );

    const target = await mountWithGroup(ROOT_ID, group);

    const banner = target.querySelector<HTMLElement>(
      '[data-role="correction-banner"]',
    );
    if (!banner) throw new Error("Bandeau de correction introuvable");
    expect(text(banner)).toContain("Une correction a été proposée");
    expect(banner.querySelector("a")?.getAttribute("href")).toBe(
      `/recipe/${CORRIGER_ID}`,
    );
  });

  it("sans correction dans le groupe : pas de bandeau", async () => {
    const group = baseGroup().filter(
      (entry) => entry.forkReason !== "corriger",
    );

    const target = await mountWithGroup(ROOT_ID, group);

    expect(target.querySelector('[data-role="correction-banner"]')).toBeNull();
  });

  it("sur une variante : pas de bandeau, même si une correction existe", async () => {
    const target = await mountWithGroup(VARIANT_ID, baseGroup());

    expect(target.querySelector('[data-role="correction-banner"]')).toBeNull();
  });
});

describe("RecipeVariants — event d'origine", () => {
  it("affiche l'event d'origine résolu et le label tel quel", async () => {
    const target = await mountWithGroup(ROOT_ID, baseGroup());

    const adapter = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"]`,
    ) as HTMLElement;
    expect(text(adapter)).toContain("Fête des voisins");
    expect(text(adapter)).toContain("économique");
  });

  it("event d'origine non lisible : repli silencieux, la ligne reste", async () => {
    const target = await mountWithGroup(ROOT_ID, baseGroup());

    const adapter = target.querySelector(
      `[data-variant-id="${ADAPTER_ID}"]`,
    ) as HTMLElement;
    expect(text(adapter)).not.toContain("depuis");
    expect(text(adapter)).toContain("v3-ev-event-invisible");
  });
});
