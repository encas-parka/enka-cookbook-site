/**
 * @vitest-environment jsdom
 */

/**
 * RecipeVariants — alternatives du catalogue, badges d'orientation, bandeau de
 * correction, event d'origine (docs/svelte-app-testing.md) et diff
 * d'ingrédients par variante (`recipe-diff.ts`).
 *
 * Contrats : les orientations de `forkSubReasons` sont badgées, sauf si le
 * `versionLabel` les porte déjà ; une raison de fork ne produit plus de badge ;
 * le bandeau « correction proposée » n'apparaît que sur la racine du groupe,
 * avec un lien vers la première correction ; l'event d'origine est résolu
 * depuis `eventIds[0]`, avec repli silencieux. Le diff ajoute : résumé en
 * badges par zone (ou « ingrédients identiques »), dépliage indépendant par
 * variante, header du diff portant la base de couverts, silence tant que les
 * détails ne sont pas chargés.
 */

const recipeStoreMock = vi.hoisted(() => ({
  getVariantGroup: vi.fn(),
  getRecipesByUuidsBulk: vi.fn(),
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
import {
  makeRecipeIndexEntry,
  makeRecipeRecord,
} from "$lib/stores/__tests__/harness/fixtures";
import type {
  RecipeForDisplay,
  RecipeIngredient,
} from "$lib/types/recipes.types";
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

function ing(
  overrides: Partial<RecipeIngredient> & Pick<RecipeIngredient, "ref" | "name">,
): RecipeIngredient {
  return {
    originalQuantity: 0,
    originalUnit: "gr.",
    normalizedQuantity: 0,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type: "autres",
    ...overrides,
  };
}

function details(
  id: string,
  ingredients: RecipeIngredient[],
  plate = 6,
): RecipeForDisplay {
  return {
    ...makeRecipeRecord({ id, plate }),
    ingredients,
  } as unknown as RecipeForDisplay;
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

/** Attend la résolution du diff (badges résumé) après le rendu de la liste. */
async function waitForDiff(target: HTMLElement): Promise<void> {
  await waitForCondition(
    () => target.querySelector('[data-role="diff-summary"]') !== null,
    "le résumé du diff est rendu",
    200,
    flushSync,
  );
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

/** Groupe de base + détails : seule la variante « économique » diffère. */
function baseDetails(): Map<string, RecipeForDisplay> {
  const same = [
    ing({ ref: "farine", name: "Farine", normalizedQuantity: 300 }),
    ing({ ref: "beurre", name: "Beurre", normalizedQuantity: 50 }),
  ];
  return new Map([
    [ROOT_ID, details(ROOT_ID, same)],
    [
      VARIANT_ID,
      details(VARIANT_ID, [
        ing({ ref: "farine", name: "Farine", normalizedQuantity: 300 }),
        ing({ ref: "beurre", name: "Beurre", normalizedQuantity: 80 }),
        ing({ ref: "tofu", name: "Tofu", normalizedQuantity: 200 }),
      ]),
    ],
    [CORRIGER_ID, details(CORRIGER_ID, same)],
    [ADAPTER_ID, details(ADAPTER_ID, same)],
  ]);
}

beforeEach(() => {
  events.records.clear();
  events.records.set(KNOWN_EVENT_ID, {
    id: KNOWN_EVENT_ID,
    name: "Fête des voisins",
  });
  recipeStoreMock.getVariantGroup.mockReset();
  recipeStoreMock.getRecipesByUuidsBulk.mockReset();
  // Par défaut : aucun détail → dégradation silencieuse en liste sans diff.
  recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(new Map());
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

describe("RecipeVariants — résumé du diff", () => {
  it("badges par zone pour la variante qui diffère, identique pour les autres", async () => {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

    const adapter = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"]`,
    ) as HTMLElement;
    expect(
      adapter.querySelector(
        '[data-diff-zone="added"][data-role="diff-summary"]',
      )?.textContent,
    ).toContain("+1");
    expect(
      adapter.querySelector(
        '[data-diff-zone="changed"][data-role="diff-summary"]',
      )?.textContent,
    ).toContain("1 quantité");

    const correction = target.querySelector(
      `[data-variant-id="${CORRIGER_ID}"]`,
    ) as HTMLElement;
    expect(
      correction.querySelector('[data-diff-state="identical"]')?.textContent,
    ).toContain("ingrédients identiques");
  });

  it("pas de résumé tant que les détails ne sont pas chargés", async () => {
    const target = await mountWithGroup(ROOT_ID, baseGroup());

    expect(target.querySelector('[data-role="diff-summary"]')).toBeNull();
    // Le dépliage reste possible et annonce la comparaison en cours.
    const toggle = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"] [data-role="diff-toggle"]`,
    ) as HTMLButtonElement;
    toggle.click();
    flushSync();

    const diffBlock = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"] [data-role="variant-diff"]`,
    );
    expect(diffBlock).not.toBeNull();
    expect(text(diffBlock as HTMLElement)).toContain("Comparaison en cours");
  });
});

describe("RecipeVariants — détail du diff déplié", () => {
  async function mountAndExpand(variantId: string): Promise<HTMLElement> {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

    const toggle = target.querySelector(
      `[data-variant-id="${variantId}"] [data-role="diff-toggle"]`,
    ) as HTMLButtonElement;
    toggle.click();
    flushSync();
    return target;
  }

  it("trois zones flex-wrap, header portant la base de couverts", async () => {
    const target = await mountAndExpand(VARIANT_ID);

    const block = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"] [data-role="variant-diff"]`,
    ) as HTMLElement;
    expect(text(block)).toContain("pour 6 couverts");
    expect(block.querySelector('[data-diff-zone="added"]')).not.toBeNull();
    expect(block.querySelector('[data-diff-zone="changed"]')).not.toBeNull();
    // Rien à retirer : pas de zone « en moins ».
    expect(block.querySelector('[data-diff-zone="removed"]')).toBeNull();

    const changedItems = block.querySelectorAll('[data-diff-kind="changed"]');
    expect(changedItems).toHaveLength(1);
    expect(text(changedItems[0] as HTMLElement)).toBe(
      "Beurre : 80 gr. (+30 gr.)",
    );
    const addedItems = block.querySelectorAll('[data-diff-kind="added"]');
    expect(text(addedItems[0] as HTMLElement)).toBe("Tofu (200 gr.)");
    expect(text(block)).toContain("L'autre ingrédient est identique.");
  });

  it("dépliements indépendants : les autres variantes restent ouvertes", async () => {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

    const toggleFor = (id: string) =>
      target.querySelector(
        `[data-variant-id="${id}"] [data-role="diff-toggle"]`,
      ) as HTMLButtonElement;

    toggleFor(VARIANT_ID).click();
    flushSync();
    toggleFor(CORRIGER_ID).click();
    flushSync();

    expect(target.querySelectorAll('[data-role="variant-diff"]')).toHaveLength(
      2,
    );
    expect(toggleFor(VARIANT_ID).getAttribute("aria-expanded")).toBe("true");
    expect(toggleFor(CORRIGER_ID).getAttribute("aria-expanded")).toBe("true");
  });

  it("variante sans différence : ligne dédiée avec la base de couverts", async () => {
    const target = await mountAndExpand(CORRIGER_ID);

    const block = target.querySelector(
      `[data-variant-id="${CORRIGER_ID}"] [data-role="variant-diff"]`,
    ) as HTMLElement;
    expect(text(block)).toContain("Aucune différence d'ingrédient");
    expect(text(block)).toContain("pour 6 couverts");
  });
});
