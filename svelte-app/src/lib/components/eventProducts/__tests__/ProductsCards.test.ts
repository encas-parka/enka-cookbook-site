/**
 * @vitest-environment jsdom
 */

/**
 * ProductsCards — état vide (docs/svelte-app-testing.md).
 *
 * Le message « Aucun produit trouvé avec les filtres actuels » est un
 * contrat de données : il n'est vrai que si le store porte des données pour
 * le périmètre courant. Sans données, le parent porte l'état (squelette,
 * puis RetryNotice au verdict `failed`) et le composant ne rend rien. La
 * branche « event sans recettes » garde son message distinct.
 *
 * La bascule de vue du contenu est masquée sous `lg` (la barre porte celle du
 * mobile) : l'assertion de classe garde cette règle de non-duplication.
 *
 * Seam : composant réel + `productsStore` mocké (le store a ses propres
 * tests d'intégration) ; aucun groupe rendu, donc les cartes produit ne
 * sont pas instanciées.
 */

const storeState = vi.hoisted(() => ({
  groups: {} as Record<string, unknown[]>,
  hasData: false,
}));

vi.mock("$lib/stores/ProductsStore.svelte", async () => {
  const { reactiveDateStore } = await import("./reactive-date-store.svelte");
  return {
    productsStore: {
      get groupedProducts() {
        return storeState.groups;
      },
      get filters() {
        return { groupBy: "productType", completionStatus: "all" };
      },
      get orphanedPurchases() {
        return [];
      },
      get currentMainId() {
        return storeState.hasData ? "t12event00000001" : null;
      },
      hasDataFor: () => storeState.hasData,
      get dateStore() {
        return reactiveDateStore;
      },
    },
  };
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: { isMobile: false },
}));

vi.mock("$lib/stores/hover-help.svelte", () => ({
  hoverHelp: {},
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { tick } from "svelte";
import ProductsCards from "../ProductsCards.svelte";
import { cleanupSvelte, mountSvelte } from "$lib/test/mount-svelte";
import { formatDateWdDayMonthShort } from "$lib/utils/date-helpers";
import { reactiveDateStore } from "./reactive-date-store.svelte";

const FILTERS_EMPTY_MESSAGE = "Aucun produit trouvé avec les filtres actuels";
const NO_RECIPES_MESSAGE = "Aucune recette pour le moment";
const EMPTY_SCOPE_MESSAGE = "Aucun produit pour cet événement";

const eventWithRecipes = {
  meals: [{ date: "2026-12-19", guests: 10, recipes: [{ recipeUuid: "r1" }] }],
};
const eventWithoutRecipes = {
  meals: [{ date: "2026-12-19", guests: 10, recipes: [] }],
};

function mountCards(currentEvent: unknown, loaded = true): HTMLElement {
  return mountSvelte(ProductsCards, {
    currentEvent,
    loaded,
    onOpenModal: vi.fn(),
    onOpenGroupEditModal: vi.fn(),
    onOpenGroupPurchaseModal: vi.fn(),
    onQuickValidation: vi.fn(),
  });
}

function textOf(target: HTMLElement): string {
  return target.textContent ?? "";
}

beforeEach(() => {
  storeState.groups = {};
  storeState.hasData = false;
  reactiveDateStore.start = null;
  reactiveDateStore.end = null;
  reactiveDateStore.isFullRange = false;
});

afterEach(() => {
  cleanupSvelte();
});

describe("ProductsCards — bascule de vue du contenu", () => {
  it("masque la bascule sous lg ; le label Détails recettes reste", () => {
    const target = mountCards(eventWithRecipes);

    const group = target.querySelector<HTMLElement>(".join");
    expect(group).not.toBeNull();
    expect(group!.classList.contains("max-lg:hidden")).toBe(true);
    // Le contrôle reste monté pour ≥ lg (masquage CSS, pas de démontage).
    expect(target.querySelector('button[title="Vue cartes"]')).not.toBeNull();
    expect(target.querySelector('button[title="Vue compacte"]')).not.toBeNull();

    const label = Array.from(target.querySelectorAll("label")).find((el) =>
      el.textContent?.includes("Détails recettes"),
    );
    expect(label).not.toBeUndefined();
    expect(label!.classList.contains("max-lg:hidden")).toBe(false);
  });
});

describe("ProductsCards — état vide", () => {
  it("périmètre non chargé → rien, même sans recettes", () => {
    const target = mountCards(eventWithoutRecipes, false);
    expect(textOf(target)).not.toContain(NO_RECIPES_MESSAGE);
    expect(textOf(target)).not.toContain(FILTERS_EMPTY_MESSAGE);
    expect(textOf(target)).not.toContain(EMPTY_SCOPE_MESSAGE);
  });

  it("périmètre chargé sans aucune donnée → message neutre", () => {
    const target = mountCards(eventWithRecipes);
    expect(textOf(target)).toContain(EMPTY_SCOPE_MESSAGE);
    expect(textOf(target)).not.toContain(FILTERS_EMPTY_MESSAGE);
    expect(textOf(target)).not.toContain(NO_RECIPES_MESSAGE);
  });

  it("données présentes et filtres qui excluent tout → message conservé", () => {
    storeState.hasData = true;
    const target = mountCards(eventWithRecipes);
    expect(textOf(target)).toContain(FILTERS_EMPTY_MESSAGE);
  });

  it("event sans recettes → message dédié, jamais celui des filtres", () => {
    const target = mountCards(eventWithoutRecipes);
    expect(textOf(target)).toContain(NO_RECIPES_MESSAGE);
    expect(textOf(target)).not.toContain(FILTERS_EMPTY_MESSAGE);
    expect(textOf(target)).not.toContain(EMPTY_SCOPE_MESSAGE);
  });

  it("met à jour l'en-tête d'impression quand la plage de dates change", async () => {
    storeState.hasData = true;
    storeState.groups = { Sec: [] };
    reactiveDateStore.start = "2026-04-19";
    reactiveDateStore.end = "2026-04-21";

    const target = mountCards(eventWithRecipes);
    const firstRange = `du ${formatDateWdDayMonthShort("2026-04-19")} au ${formatDateWdDayMonthShort("2026-04-21")}`;
    expect(textOf(target)).toContain(firstRange);

    reactiveDateStore.start = "2026-05-01";
    reactiveDateStore.end = "2026-05-03";
    await tick();

    expect(textOf(target)).toContain(
      `du ${formatDateWdDayMonthShort("2026-05-01")} au ${formatDateWdDayMonthShort("2026-05-03")}`,
    );
    expect(textOf(target)).not.toContain(firstRange);
  });
});
