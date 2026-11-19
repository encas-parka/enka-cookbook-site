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
 * depuis `eventIds[0]`, avec repli silencieux. Le diff ajoute : variantes
 * dépliées par défaut avec bascule globale « Tout replier / Tout déplier »,
 * clic sur la ligne pour dé/replier et bouton dédié pour ouvrir la fiche,
 * régimes en icônes seules dans la ligne, résumé en badges directionnels
 * (hausse = success, baisse = warning) ou « ingrédients identiques ». Le mode
 * `embedded` monte sans chrome de carte ni titre, pour le panneau dépliant
 * d'une RecipeCard (footer du catalogue) — la visibilité des brouillons est
 * appliquée en amont par le store (`filterGroupForViewer`).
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

function text(target: Element | null): string {
  return (target?.textContent ?? "").replace(/\s+/g, " ").trim();
}

async function mountWithGroup(
  recipeId: string,
  variants: ReturnType<typeof variant>[],
  props: { embedded?: boolean; onCountChange?: (count: number) => void } = {},
): Promise<HTMLElement> {
  recipeStoreMock.getVariantGroup.mockResolvedValue({
    root: variants.find((entry) => entry.id === ROOT_ID) ?? null,
    variants,
    isRoot: recipeId === ROOT_ID,
  });

  const target = mountSvelte(RecipeVariants, { recipeId, ...props });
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
      regime: ["vegetarien"],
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

/**
 * Détails du groupe : seule la variante « économique » diffère — beurre en
 * hausse, farine en baisse, tofu ajouté, sucre identique.
 */
function baseDetails(): Map<string, RecipeForDisplay> {
  const same = [
    ing({ ref: "farine", name: "Farine", normalizedQuantity: 300 }),
    ing({ ref: "beurre", name: "Beurre", normalizedQuantity: 50 }),
    ing({ ref: "sucre", name: "Sucre", normalizedQuantity: 100 }),
  ];
  return new Map([
    [ROOT_ID, details(ROOT_ID, same)],
    [
      VARIANT_ID,
      details(VARIANT_ID, [
        ing({ ref: "farine", name: "Farine", normalizedQuantity: 200 }),
        ing({ ref: "beurre", name: "Beurre", normalizedQuantity: 80 }),
        ing({ ref: "sucre", name: "Sucre", normalizedQuantity: 100 }),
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
  it("badges directionnels : hausse en success, baisse en warning, ajout en success", async () => {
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
        '[data-diff-zone="removed"][data-role="diff-summary"]',
      ),
    ).toBeNull();

    const upChip = adapter.querySelector(
      '[data-role="diff-summary"][data-diff-dir="up"]',
    );
    expect(text(upChip)).toBe("1 quantité en hausse");
    expect(upChip?.className).toContain("badge-success");

    const downChip = adapter.querySelector(
      '[data-role="diff-summary"][data-diff-dir="down"]',
    );
    expect(text(downChip)).toBe("1 quantité en baisse");
    expect(downChip?.className).toContain("badge-warning");
  });

  it("badge « ingrédients identiques » pour la variante sans différence", async () => {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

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
    // Tout est déplié par défaut : le bloc annonce la comparaison en cours.
    expect(target.querySelectorAll('[data-role="variant-diff"]')).toHaveLength(
      3,
    );
    expect(text(target)).toContain("Comparaison en cours");
  });
});

describe("RecipeVariants — dépliage et ouverture", () => {
  it("tout est déplié au montage ; replier une variante ne touche pas les autres", async () => {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

    expect(target.querySelectorAll('[data-role="variant-diff"]')).toHaveLength(
      3,
    );

    const toggleFor = (id: string) =>
      target.querySelector(
        `[data-variant-id="${id}"] [data-role="diff-toggle"]`,
      ) as HTMLButtonElement;

    toggleFor(VARIANT_ID).click();
    flushSync();

    expect(target.querySelectorAll('[data-role="variant-diff"]')).toHaveLength(
      2,
    );
    expect(toggleFor(VARIANT_ID).getAttribute("aria-expanded")).toBe("false");
    expect(toggleFor(CORRIGER_ID).getAttribute("aria-expanded")).toBe("true");
  });

  it("la bascule du header replie puis redéplie l'ensemble", async () => {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

    const toggleAll = target.querySelector(
      '[data-role="diff-toggle-all"]',
    ) as HTMLButtonElement;
    expect(text(toggleAll)).toBe("Tout replier");

    toggleAll.click();
    flushSync();
    expect(target.querySelectorAll('[data-role="variant-diff"]')).toHaveLength(
      0,
    );
    expect(text(toggleAll)).toBe("Tout déplier");

    toggleAll.click();
    flushSync();
    expect(target.querySelectorAll('[data-role="variant-diff"]')).toHaveLength(
      3,
    );
    expect(text(toggleAll)).toBe("Tout replier");
  });

  it("la ligne ne navigue pas : bouton dédié pour ouvrir la fiche", async () => {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

    const row = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"]`,
    ) as HTMLElement;
    // Le bouton de dépliage ne contient aucun lien.
    expect(row.querySelector('[data-role="diff-toggle"] a')).toBeNull();
    const open = row.querySelector(
      '[data-role="variant-open"]',
    ) as HTMLAnchorElement;
    expect(open?.getAttribute("href")).toBe(`/recipe/${VARIANT_ID}`);
    expect(open?.getAttribute("aria-label")).toContain("Ouvrir la fiche");
  });
});

describe("RecipeVariants — régimes dans la ligne", () => {
  it("icônes de régime seules pour la variante qui en porte", async () => {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);

    const regimeIcon = target.querySelector(
      `[data-variant-id="${VARIANT_ID}"] svg use`,
    );
    expect(regimeIcon?.getAttribute("href")).toBe(
      "/icons/sprite-icons.svg#vegetarien",
    );

    // La correction sans régime n'affiche aucune icône.
    expect(
      target.querySelector(`[data-variant-id="${CORRIGER_ID}"] svg use`),
    ).toBeNull();
  });
});

describe("RecipeVariants — détail du diff déplié", () => {
  async function mountWithDetails(): Promise<HTMLElement> {
    recipeStoreMock.getRecipesByUuidsBulk.mockResolvedValue(baseDetails());
    const target = await mountWithGroup(ROOT_ID, baseGroup());
    await waitForDiff(target);
    return target;
  }

  function diffBlock(target: HTMLElement, id: string): HTMLElement {
    const block = target.querySelector(
      `[data-variant-id="${id}"] [data-role="variant-diff"]`,
    );
    if (!block) throw new Error(`Bloc diff introuvable pour ${id}`);
    return block as HTMLElement;
  }

  it("trois zones flex-wrap, quantités colorées par direction, base de couverts en header", async () => {
    const target = await mountWithDetails();

    const block = diffBlock(target, VARIANT_ID);
    expect(text(block)).toContain("pour 6 couverts");
    expect(block.querySelector('[data-diff-zone="added"]')).not.toBeNull();
    expect(block.querySelector('[data-diff-zone="changed"]')).not.toBeNull();
    // Rien à retirer : pas de zone « en moins ».
    expect(block.querySelector('[data-diff-zone="removed"]')).toBeNull();

    const changedItems = block.querySelectorAll('[data-diff-kind="changed"]');
    expect(changedItems).toHaveLength(2);

    const up = block.querySelector(
      '[data-diff-kind="changed"][data-diff-dir="up"]',
    ) as HTMLElement;
    expect(text(up)).toBe("Beurre : 80 gr. (+30 gr.)");
    expect(up.className).toContain("badge-success");

    const down = block.querySelector(
      '[data-diff-kind="changed"][data-diff-dir="down"]',
    ) as HTMLElement;
    expect(text(down)).toBe("Farine : 200 gr. (-100 gr.)");
    expect(down.className).toContain("badge-warning");

    const addedItems = block.querySelectorAll('[data-diff-kind="added"]');
    expect(text(addedItems[0] as HTMLElement)).toBe("Tofu (200 gr.)");
    expect(text(block)).toContain("L'autre ingrédient est identique.");
  });

  it("variante sans différence : ligne dédiée avec la base de couverts", async () => {
    const target = await mountWithDetails();

    const block = diffBlock(target, CORRIGER_ID);
    expect(text(block)).toContain("Aucune différence d'ingrédient");
    expect(text(block)).toContain("pour 6 couverts");
  });
});

describe("RecipeVariants — compte remonté (rail d'ancres)", () => {
  it("remonte le nombre de variantes affichées, hors recette courante", async () => {
    const onCountChange = vi.fn();
    await mountWithGroup(ROOT_ID, baseGroup(), { onCountChange });

    expect(onCountChange).toHaveBeenLastCalledWith(3);
  });

  it("mode embarqué : le panneau est inchangé quand le compte est demandé", async () => {
    const onCountChange = vi.fn();
    const target = await mountWithGroup(ROOT_ID, baseGroup(), {
      embedded: true,
      onCountChange,
    });

    expect(onCountChange).toHaveBeenLastCalledWith(3);
    expect(
      target.querySelector('[data-role="variants-embedded"]'),
    ).not.toBeNull();
    expect(target.querySelector(".card")).toBeNull();
  });
});

describe("RecipeVariants — mode embarqué (panneau d'une RecipeCard)", () => {
  it("sans chrome de carte : pas de card, ni de titre, ni de bascule globale", async () => {
    const target = await mountWithGroup(ROOT_ID, baseGroup(), {
      embedded: true,
    });

    expect(target.querySelector(".card")).toBeNull();
    expect(
      target.querySelector('[data-role="variants-embedded"]'),
    ).not.toBeNull();
    expect(text(target)).not.toContain("de cette recette");
    // Ambiguë en panneau (l'user attend un repli de la zone) : la bascule
    // globale n'existe qu'en mode carte ; le repli passe par le footer.
    expect(target.querySelector('[data-role="diff-toggle-all"]')).toBeNull();
  });

  it("le chargement initial reste compact (spinner sans carte)", () => {
    recipeStoreMock.getVariantGroup.mockReturnValue(new Promise(() => {}));

    const target = mountSvelte(RecipeVariants, {
      recipeId: ROOT_ID,
      embedded: true,
    });

    expect(target.querySelector(".card")).toBeNull();
    expect(target.querySelector(".loading")).not.toBeNull();
  });
});
