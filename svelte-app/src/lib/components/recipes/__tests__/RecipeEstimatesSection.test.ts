/**
 * @vitest-environment jsdom
 */

/**
 * RecipeEstimatesSection — section N1 « Nutrition et coût » et ses deux volets.
 *
 * Contrats : coquille N1 avec ancre et `print:hidden`, en-tête et pied
 * méthode, une moitié seule qui prend toute la largeur, disparition quand
 * tout est vide, squelette en chargement sans cache, alerte discrète en
 * erreur sans cache. Les volets sont
 * vérifiés à travers la section : `≥` et note de minimum, `—` non renseigné,
 * couverture, 8 valeurs en détail, deux colonnes de qualité toujours présentes,
 * bande de fiabilité au-dessus des cartes (confiance en toutes lettres,
 * comptabilisés nommés), attribution, aucune lettre de grade ni compteur,
 * réessai remonté au parent sur erreur sans cache.
 *
 * Fixtures construites à la main : aucun store, aucun module de calcul.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { createRawSnippet, flushSync, type Snippet } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import type {
  CostTotalsByQuality,
  NutrientEstimate,
  NutritionEstimate,
  PriceEstimate,
  PriceQuality,
  PriceQualityEstimate,
} from "$lib/types/ingredient-estimates";
import RecipeEstimatesSection from "../RecipeEstimatesSection.svelte";

function nutrient(perCover: number | null, partial = false): NutrientEstimate {
  return { perCover, partial };
}

function nutritionEstimate(
  overrides: Partial<NutritionEstimate> = {},
): NutritionEstimate {
  return {
    values: {
      energyKcal: nutrient(53.4),
      proteinG: nutrient(0.7),
      carbohydrateG: nutrient(3.9),
      sugarsG: nutrient(2.6),
      fatG: nutrient(3.6, true),
      saturatedFatG: nutrient(0.5),
      fiberG: nutrient(1.2),
      saltG: nutrient(0.02),
    },
    includedCount: 5,
    countableCount: 6,
    missing: [{ ref: "tomate", name: "Tomate", reason: "no-data" }],
    unquantified: [{ ref: "sel", name: "Sel", reason: "unquantified" }],
    ...overrides,
  };
}

function priceQualityEstimate(
  quality: PriceQuality,
  overrides: Partial<PriceQualityEstimate> = {},
): PriceQualityEstimate {
  return {
    quality,
    medianTotal: 2.21,
    p10Total: 1.14,
    p90Total: 3.63,
    medianPerCover: 0.37,
    p10PerCover: 0.19,
    p90PerCover: 0.61,
    includedCount: 6,
    countableCount: 6,
    missing: [],
    unquantified: [],
    confidence: "haute",
    ...overrides,
  };
}

function priceEstimate(overrides: Partial<PriceEstimate> = {}): PriceEstimate {
  return {
    byQuality: {
      conventional: priceQualityEstimate("conventional"),
      organic: priceQualityEstimate("organic", {
        medianTotal: 2.86,
        p10Total: 1.52,
        p90Total: 4.4,
        medianPerCover: 0.48,
        p10PerCover: 0.25,
        p90PerCover: 0.73,
      }),
    },
    lines: [
      {
        ref: "tomate",
        name: "Tomate",
        quantity: 400,
        unit: "gr.",
        byQuality: {
          conventional: { pricePer: "kg", unitPrice: 3.49, cost: 1.4 },
          organic: null,
        },
        missingReason: { organic: "no-data" },
      },
    ],
    country: "FR",
    currency: "EUR",
    snapshotDate: "2025-11-12 00:00:00.000Z",
    ...overrides,
  };
}

const TOTALS: CostTotalsByQuality = {
  conventional: { median: 2.21, p10: 1.14, p90: 3.63 },
  organic: { median: 2.86, p10: 1.52, p90: 4.4 },
};

interface SectionProps {
  nutrition: NutritionEstimate | null;
  price: PriceEstimate | null;
  loading: boolean;
  refreshing: boolean;
  nutritionError: boolean;
  priceError: boolean;
  totals: CostTotalsByQuality | null;
  onRetry?: () => void;
  servings: number;
  headerAction?: Snippet;
  emptyState?: Snippet;
  stale?: boolean;
  description?: string;
}

function mountSection(overrides: Partial<SectionProps> = {}): HTMLElement {
  return mountSvelte(RecipeEstimatesSection, {
    nutrition: nutritionEstimate(),
    price: priceEstimate(),
    loading: false,
    refreshing: false,
    nutritionError: false,
    priceError: false,
    totals: TOTALS,
    servings: 6,
    ...overrides,
  });
}

function text(target: Element | null): string {
  return (target?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function headings(target: Element): string[] {
  return Array.from(target.querySelectorAll("h4")).map((node) => text(node));
}

afterEach(() => cleanupSvelte());

describe("RecipeEstimatesSection — coquille", () => {
  it("porte l'ancre, l'en-tête et le masquage à l'impression", () => {
    const target = mountSection({});

    const section = target.querySelector(
      "#recipe-estimates",
    ) as HTMLElement | null;
    expect(section).not.toBeNull();
    expect(section?.dataset.section).toBe("recipe-estimates");
    expect(section?.classList.contains("print:hidden")).toBe(true);
    expect(section?.classList.contains("rounded-box")).toBe(true);
    expect(section?.getAttribute("style")).toContain("scroll-margin-top");

    expect(text(target.querySelector("h3"))).toBe("Nutrition et coût");
    expect(text(target)).toContain(
      "Ordres de grandeur calculés à partir des ingrédients, pas des valeurs exactes.",
    );
  });

  it("rend les deux volets côte à côte et le pied méthode", () => {
    const target = mountSection({});

    expect(headings(target)).toEqual([
      "Valeurs nutritionnelles",
      "Coût de la recette",
    ]);
    const halves = target.querySelector(
      "[data-role='estimates-halves']",
    ) as HTMLElement;
    expect(halves.classList.contains("md:grid-cols-2")).toBe(true);
    expect(text(target)).toContain("Méthode, sources et limites");
  });

  it("une seule moitié : l'autre disparaît, celle qui reste prend toute la largeur", () => {
    const target = mountSection({ price: null, totals: null });

    expect(headings(target)).toEqual(["Valeurs nutritionnelles"]);
    const halves = target.querySelector(
      "[data-role='estimates-halves']",
    ) as HTMLElement;
    expect(halves.classList.contains("md:grid-cols-2")).toBe(false);
  });

  it("deux moitiés vides, hors chargement et sans erreur : rien n'est rendu", () => {
    const target = mountSection({ nutrition: null, price: null, totals: null });

    expect(target.querySelector("#recipe-estimates")).toBeNull();
    expect(text(target)).toBe("");
  });

  it("chargement sans cache : squelette avec la même ancre", () => {
    const target = mountSection({
      nutrition: null,
      price: null,
      totals: null,
      loading: true,
    });

    const section = target.querySelector("#recipe-estimates");
    expect(section).not.toBeNull();
    expect(
      target.querySelector("[data-role='estimates-section-skeleton']"),
    ).not.toBeNull();
    expect(section?.getAttribute("aria-busy")).toBe("true");
    expect(target.querySelector("[data-role='estimates-error']")).toBeNull();
  });

  it("erreur sans cache : alerte discrète en place des volets", () => {
    const target = mountSection({
      nutrition: null,
      price: null,
      totals: null,
      nutritionError: true,
      priceError: true,
    });

    expect(text(target.querySelector("[data-role='estimates-error']"))).toBe(
      "Estimations momentanément indisponibles",
    );
    expect(headings(target)).toEqual([]);
  });

  it("erreur sans cache : le réessai est remonté au parent", () => {
    const onRetry = vi.fn();
    const target = mountSection({
      nutrition: null,
      price: null,
      totals: null,
      nutritionError: true,
      priceError: true,
      onRetry,
    });

    const button = target.querySelector<HTMLButtonElement>(
      "[data-action='retry-estimates']",
    );
    expect(button).not.toBeNull();
    button!.click();
    flushSync();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("erreur d'une moitié avec cache : l'autre moitié reste visible", () => {
    const target = mountSection({ nutrition: null, nutritionError: true });

    expect(text(target.querySelector("[data-role='estimates-error']"))).toBe(
      "Estimations momentanément indisponibles",
    );
    expect(headings(target)).toEqual(["Coût de la recette"]);
  });
});

describe("RecipeEstimatesSection — volet nutrition", () => {
  it("énergie arrondie au multiple de 5, valeurs directes et couverture", () => {
    const target = mountSection({ price: null, totals: null });

    expect(text(target.querySelector("[data-role='nutrition-energy']"))).toBe(
      "≈ 55",
    );
    expect(text(target)).toContain("kcal / couvert");
    expect(
      text(target.querySelector("[data-role='nutrition-value-proteinG']")),
    ).toBe("0,7 g");
    expect(
      text(target.querySelector("[data-role='nutrition-value-fatG']")),
    ).toBe("≥ 3,6 g");
    expect(
      text(target.querySelector("[data-role='nutrition-partial-note']")),
    ).toBe("≥ valeur minimale : donnée absente pour un ingrédient");
    expect(text(target.querySelector("[data-role='nutrition-coverage']"))).toBe(
      "5 ingrédients sur 6 pris en compte",
    );
  });

  it("« — non renseigné » quand un nutriment n'a aucune valeur", () => {
    const base = nutritionEstimate();
    const target = mountSection({
      price: null,
      totals: null,
      nutrition: nutritionEstimate({
        values: {
          ...base.values,
          fatG: nutrient(null),
          saltG: nutrient(null),
        },
      }),
    });

    expect(
      text(target.querySelector("[data-role='nutrition-value-fatG']")),
    ).toBe("— non renseigné");
    expect(
      text(target.querySelector("[data-role='nutrition-value-saltG']")),
    ).toBe("— non renseigné");
    // Lipides absents : ce n'est pas un minimum, pas de note.
    expect(
      target.querySelector("[data-role='nutrition-partial-note']"),
    ).toBeNull();
  });

  it("affiche les sept valeurs restantes sans repli, avec sel et non-comptés", () => {
    const target = mountSection({ price: null, totals: null });

    expect(
      target.querySelectorAll("[data-role^='nutrition-value-']").length,
    ).toBe(7);
    expect(target.querySelector("details")).toBeNull();
    expect(text(target)).toContain(
      "Le sel ajouté en cuisson n'est pas compté.",
    );
    expect(text(target.querySelector("[data-role='nutrition-missing']"))).toBe(
      "Non comptés Tomate (donnée absente)",
    );
    expect(
      text(target.querySelector("[data-role='nutrition-unquantified']")),
    ).toBe("Au goût, non chiffré par nature : Sel");
  });

  it("affiche chaque occurrence d'un même ingrédient non compté", () => {
    const nutrition = nutritionEstimate({
      missing: [
        { ref: "zc7zqe", name: "Tomate", reason: "no-data" },
        { ref: "zc7zqe", name: "Tomate", reason: "no-data" },
      ],
    });
    const target = mountSection({ nutrition, price: null, totals: null });

    const items = target.querySelectorAll("[data-role='nutrition-missing'] li");
    expect(items).toHaveLength(2);
    expect(Array.from(items, (item) => text(item))).toEqual([
      "Tomate (donnée absente)",
      "Tomate (donnée absente)",
    ]);
  });

  it("affiche l'attribution des sources", () => {
    const target = mountSection({ price: null, totals: null });

    expect(
      text(target.querySelector("[data-role='nutrition-attribution']")),
    ).toBe(
      "Valeurs issues de la table CIQUAL (ANSES, CC-BY-4.0) et d'Open Food Facts (ODbL).",
    );
  });
});

describe("RecipeEstimatesSection — volet coût", () => {
  it("affiche médiane et intervalle bas < haut pour les deux qualités", () => {
    const target = mountSection({ nutrition: null });

    expect(text(target)).toContain("Coût pour 6 couverts");
    expect(
      text(
        target.querySelector("[data-role='price-total-median-conventional']"),
      ),
    ).toBe("2,21 €");
    expect(
      text(
        target.querySelector("[data-role='price-total-range-conventional']"),
      ),
    ).toBe("1,14 € < 3,63 €");
    expect(
      text(target.querySelector("[data-role='price-total-median-organic']")),
    ).toBe("2,86 €");
    expect(
      text(target.querySelector("[data-role='price-total-range-organic']")),
    ).toBe("1,52 € < 4,40 €");

    expect(
      text(
        target.querySelector(
          "[data-role='price-per-cover-median-conventional']",
        ),
      ),
    ).toBe("0,37 €");
    expect(
      text(
        target.querySelector(
          "[data-role='price-per-cover-range-conventional']",
        ),
      ),
    ).toBe("0,19 € < 0,61 €");
    expect(
      text(
        target.querySelector("[data-role='price-per-cover-median-organic']"),
      ),
    ).toBe("0,48 €");
    expect(
      text(target.querySelector("[data-role='price-per-cover-range-organic']")),
    ).toBe("0,25 € < 0,73 €");

    expect(text(target)).not.toContain("fourchette");
  });

  it("porte la fiabilité dans le pied de la carte de sa qualité", () => {
    const estimate = priceEstimate();
    estimate.byQuality.conventional.missing = [
      { ref: "ail", name: "Ail", reason: "no-data" },
    ];
    const target = mountSection({ nutrition: null, price: estimate });

    const conventionalCard = target.querySelector(
      "[data-role='price-card-conventional']",
    ) as HTMLElement;
    const organicCard = target.querySelector(
      "[data-role='price-card-organic']",
    ) as HTMLElement;
    expect(conventionalCard.dataset.confidence).toBe("haute");
    expect(organicCard.dataset.confidence).toBe("haute");

    const confidence = conventionalCard.querySelector(
      "[data-role='price-confidence-conventional']",
    ) as HTMLElement;
    expect(confidence.dataset.confidence).toBe("haute");
    expect(text(confidence)).toContain("Confiance : haute");
    expect(
      text(
        conventionalCard.querySelector(
          "[data-role='price-coverage-conventional']",
        ),
      ),
    ).toBe("6 sur 6 comptabilisés");
    expect(
      text(
        conventionalCard.querySelector(
          "[data-role='price-missing-conventional']",
        ),
      ),
    ).toBe("Non comptabilisés : Ail");

    // Pied de carte : la fiabilité vient après les chiffres, dans sa carte.
    const numbers = conventionalCard.querySelector(
      "[data-role='price-per-cover-line-conventional']",
    ) as HTMLElement;
    const reliability = conventionalCard.querySelector(
      "[data-role='price-reliability-conventional']",
    ) as HTMLElement;
    expect(
      numbers.compareDocumentPosition(reliability) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Aucune redite : la carte bio ne porte pas la fiabilité conventionnelle.
    expect(
      organicCard.querySelector("[data-role='price-confidence-conventional']"),
    ).toBeNull();
  });

  it("garde les deux colonnes de détail, sans mise en avant, coût de ligne au-dessus du prix unitaire", () => {
    const target = mountSection({ nutrition: null });

    const conventionalHeader = target.querySelector(
      "th[data-quality='conventional']",
    ) as HTMLElement;
    const organicHeader = target.querySelector(
      "th[data-quality='organic']",
    ) as HTMLElement;
    expect(text(conventionalHeader)).toBe("Conventionnel");
    expect(text(organicHeader)).toBe("Bio");
    expect(conventionalHeader.dataset.active).toBeUndefined();
    expect(organicHeader.dataset.active).toBeUndefined();

    const conventionalCell = target.querySelector(
      "[data-role='price-line-conventional']",
    );
    const cellText = text(conventionalCell);
    expect(cellText).toContain("1,40 €");
    expect(cellText).toContain("3,49 €/kg");
    expect(cellText.indexOf("1,40 €")).toBeLessThan(
      cellText.indexOf("3,49 €/kg"),
    );

    const organicCell = target.querySelector(
      "[data-role='price-line-organic']",
    );
    expect(text(organicCell)).toContain("—");
    expect(text(organicCell)).toContain("donnée absente");
  });

  it("bio sans données : médiane —, pas d'intervalle ni de confiance", () => {
    const estimate = priceEstimate();
    estimate.byQuality.organic = priceQualityEstimate("organic", {
      medianTotal: null,
      p10Total: null,
      p90Total: null,
      medianPerCover: null,
      p10PerCover: null,
      p90PerCover: null,
      includedCount: 0,
      countableCount: 2,
      confidence: null,
    });
    const target = mountSection({
      nutrition: null,
      price: estimate,
      totals: {
        conventional: TOTALS.conventional,
        organic: { median: null, p10: null, p90: null },
      },
    });

    expect(
      text(target.querySelector("[data-role='price-total-median-organic']")),
    ).toBe("—");
    expect(
      target.querySelector("[data-role='price-total-range-organic']"),
    ).toBeNull();
    expect(
      target.querySelector("[data-role='price-confidence-organic']"),
    ).toBeNull();
    expect(
      text(target.querySelector("[data-role='price-coverage-organic']")),
    ).toBe("0 sur 2 comptabilisés");
  });

  it("nomme les non comptabilisés près de la confiance et les détaille en bas", () => {
    const estimate = priceEstimate();
    estimate.byQuality.conventional.missing = [
      { ref: "ail", name: "Ail", reason: "no-data" },
    ];
    const target = mountSection({ nutrition: null, price: estimate });

    expect(
      text(target.querySelector("[data-role='price-missing-conventional']")),
    ).toBe("Non comptabilisés : Ail");
    expect(
      text(
        target.querySelector(
          "[data-role='price-missing-details-conventional']",
        ),
      ),
    ).toBe("Non comptabilisés en Conventionnel : Ail (donnée absente)");
  });

  it("affiche chaque ligne d'un même ingrédient dans le détail", () => {
    const line = priceEstimate().lines[0];
    const estimate = priceEstimate({
      lines: [
        { ...line, ref: "zc7zqe", name: "Tomate" },
        { ...line, ref: "zc7zqe", name: "Tomate" },
      ],
    });
    const target = mountSection({ nutrition: null, price: estimate });

    expect(
      target.querySelectorAll("[data-role='price-details'] tbody tr"),
    ).toHaveLength(2);
  });

  it("n'affiche ni lettre de grade ni compteur d'échantillon", () => {
    const target = mountSection({ nutrition: null });
    const rendered = text(target);

    expect(rendered).not.toMatch(/grade\s*:?\s*[A-D]\b/i);
    expect(rendered).not.toMatch(/\d+\s+relevés?/i);
    expect(rendered).not.toContain("relevé");
    expect(rendered).not.toContain("magasin");
    expect(rendered).not.toContain("nombre de produits");
  });

  it("attribue les prix avec la date du snapshot", () => {
    const target = mountSection({ nutrition: null });

    expect(text(target.querySelector("[data-role='price-attribution']"))).toBe(
      "Prix estimés à partir d'Open Prices (ODbL), snapshot du 12/11/2025 — France, EUR.",
    );
  });
});

describe("RecipeEstimatesSection — cycle de vie délégué", () => {
  it("emptyState fourni sans données : section montée, état vide, aucun squelette", () => {
    const emptyState = createRawSnippet(() => ({
      render: () => '<p data-testid="empty-hint">Aucune estimation.</p>',
    }));
    const target = mountSection({
      nutrition: null,
      price: null,
      totals: null,
      emptyState,
    });

    expect(target.querySelector("#recipe-estimates")).not.toBeNull();
    const empty = target.querySelector("[data-role='estimates-empty']");
    expect(empty).not.toBeNull();
    expect(text(empty)).toBe("Aucune estimation.");
    expect(target.querySelector("[data-testid='empty-hint']")).not.toBeNull();
    expect(
      target.querySelector("[data-role='estimates-section-skeleton']"),
    ).toBeNull();
  });

  it("headerAction fourni : rendu dans l'en-tête, à côté des volets", () => {
    const headerAction = createRawSnippet(() => ({
      render: () =>
        '<button data-testid="generate">Générer l’estimation</button>',
    }));
    const target = mountSection({ headerAction });

    const action = target.querySelector("[data-testid='generate']");
    expect(action).not.toBeNull();
    expect(target.querySelector("header")!.contains(action)).toBe(true);
    expect(
      target.querySelector("[data-role='estimates-halves']"),
    ).not.toBeNull();
  });

  it("stale : badge, grille atténuée, aide méthode non atténuée", () => {
    const target = mountSection({ stale: true });

    expect(
      target.querySelector("[data-role='estimates-stale']"),
    ).not.toBeNull();
    const halves = target.querySelector(
      "[data-role='estimates-halves']",
    ) as HTMLElement;
    expect(halves.classList.contains("opacity-60")).toBe(true);
    expect(halves.dataset.stale).toBe("true");

    // L'aide méthode reste à pleine opacité : elle vit hors de la grille.
    const helpButton = Array.from(target.querySelectorAll("button")).find(
      (node) => text(node).includes("Méthode, sources et limites"),
    );
    expect(helpButton).toBeTruthy();
    expect(helpButton!.closest("[data-role='estimates-halves']")).toBeNull();
  });

  it("stale absent : pas de badge, data-stale à false", () => {
    const target = mountSection({});

    expect(target.querySelector("[data-role='estimates-stale']")).toBeNull();
    const halves = target.querySelector(
      "[data-role='estimates-halves']",
    ) as HTMLElement;
    expect(halves.dataset.stale).toBe("false");
    expect(halves.classList.contains("opacity-60")).toBe(false);
  });

  it("description fournie remplace la phrase par défaut", () => {
    const custom = "Estimations calculées à la demande.";
    const target = mountSection({ description: custom });

    const rendered = text(target);
    expect(rendered).toContain(custom);
    expect(rendered).not.toContain("Ordres de grandeur calculés");
  });

  it("sans description : la phrase par défaut reste affichée", () => {
    const target = mountSection({});

    expect(text(target)).toContain(
      "Ordres de grandeur calculés à partir des ingrédients, pas des valeurs exactes.",
    );
  });
});
