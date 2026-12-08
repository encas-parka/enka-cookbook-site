/**
 * @vitest-environment jsdom
 */

/**
 * EstimateBanner — bandeau compact « Estimations » de la carte recette.
 *
 * Contrats : valeurs affichées (kcal arrondies au multiple de 5, coût total,
 * coût par couvert), lien d'ancre vers `#recipe-estimates`, badge `bio` quand
 * la qualité active est bio, squelette en chargement sans cache, disparition
 * sans donnée. Les fixtures sont construites à la main : le bandeau est
 * purement présentationnel (ni store, ni service, ni module de calcul).
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import type {
  NutrientEstimate,
  NutritionEstimate,
  PriceQuality,
  PriceQualityEstimate,
} from "$lib/types/ingredient-estimates";
import EstimateBanner from "../EstimateBanner.svelte";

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
    missing: [],
    unquantified: [],
    ...overrides,
  };
}

function activePrice(
  overrides: Partial<PriceQualityEstimate> = {},
): PriceQualityEstimate {
  return {
    quality: "conventional",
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

const TOTAL = { median: 2.21, p10: 1.14, p90: 3.63 };

function mountBanner(props: {
  nutrition?: NutritionEstimate | null;
  activePrice?: PriceQualityEstimate | null;
  total?: typeof TOTAL | null;
  quality?: PriceQuality;
  loading?: boolean;
  servings?: number;
}): HTMLElement {
  return mountSvelte(EstimateBanner, {
    nutrition: nutritionEstimate(),
    activePrice: activePrice(),
    total: TOTAL,
    quality: "conventional",
    loading: false,
    servings: 6,
    ...props,
  });
}

function text(target: Element | null): string {
  return (target?.textContent ?? "").replace(/\s+/g, " ").trim();
}

afterEach(() => cleanupSvelte());

describe("EstimateBanner — valeurs", () => {
  it("affiche les kcal arrondies, le coût total et le coût par couvert", () => {
    const target = mountBanner({});

    const banner = target.querySelector("[data-role='estimates-banner']");
    expect(text(banner)).toContain("Estimations :");
    expect(
      text(target.querySelector("[data-role='estimates-banner-kcal']")),
    ).toBe("≈ 55 kcal/couvert");
    expect(
      text(target.querySelector("[data-role='estimates-banner-total']")),
    ).toBe("≈ 2,21 € pour 6 couverts");
    expect(
      text(target.querySelector("[data-role='estimates-banner-per-cover']")),
    ).toBe("0,37 €/couvert");
  });

  it("marque un minimum quand l'énergie est partielle", () => {
    const nutrition = nutritionEstimate({
      values: {
        ...nutritionEstimate().values,
        energyKcal: nutrient(53.4, true),
      },
    });
    const target = mountBanner({ nutrition });

    expect(
      text(target.querySelector("[data-role='estimates-banner-kcal']")),
    ).toBe("≥ 50 kcal/couvert");
  });

  it("accorde le nombre de couverts", () => {
    const target = mountBanner({ servings: 1 });
    expect(
      text(target.querySelector("[data-role='estimates-banner-total']")),
    ).toBe("≈ 2,21 € pour 1 couvert");
  });

  it("n'affiche pas de faux zéro quand une seule estimation existe", () => {
    const target = mountBanner({
      activePrice: null,
      total: null,
    });

    const banner = text(target.querySelector("[data-role='estimates-banner']"));
    expect(banner).toContain("kcal/couvert");
    expect(banner).not.toContain("€");
    expect(
      target.querySelector("[data-role='estimates-banner-total']"),
    ).toBeNull();
  });

  it("est masqué à l'impression", () => {
    const target = mountBanner({});
    const banner = target.querySelector(
      "[data-role='estimates-banner']",
    ) as HTMLElement;
    expect(banner.classList.contains("print:hidden")).toBe(true);
  });
});

describe("EstimateBanner — ancre et qualité", () => {
  it("pointe vers la section par une vraie ancre", () => {
    const target = mountBanner({});

    const link = target.querySelector(
      "[data-role='estimates-banner-link']",
    ) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("#recipe-estimates");
    expect(text(link)).toBe("Voir le détail");
  });

  it("le clic sur le lien déclenche le défilement quand la section existe", () => {
    const destination = document.createElement("div");
    destination.id = "recipe-estimates";
    document.body.appendChild(destination);
    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView");

    const target = mountBanner({});
    target
      .querySelector<HTMLAnchorElement>("[data-role='estimates-banner-link']")!
      .click();

    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy.mock.instances[0]).toBe(destination);
    scrollSpy.mockRestore();
    destination.remove();
  });

  it("badge « bio » seulement quand la qualité active est bio", () => {
    const conventional = mountBanner({ quality: "conventional" });
    expect(
      conventional.querySelector("[data-role='estimates-banner-bio']"),
    ).toBeNull();

    cleanupSvelte();

    const organic = mountBanner({
      quality: "organic",
      activePrice: activePrice({ quality: "organic", medianPerCover: 0.48 }),
      total: { median: 2.86, p10: 1.52, p90: 4.4 },
    });
    expect(
      text(organic.querySelector("[data-role='estimates-banner-bio']")),
    ).toBe("bio");
    expect(text(organic)).toContain("0,48 €/couvert");
  });
});

describe("EstimateBanner — états", () => {
  it("montre un squelette d'une ligne en chargement sans cache", () => {
    const target = mountBanner({
      nutrition: null,
      activePrice: null,
      total: null,
      loading: true,
    });

    expect(
      target.querySelector("[data-role='estimates-banner-skeleton']"),
    ).not.toBeNull();
    expect(target.querySelector("[data-role='estimates-banner']")).toBeNull();
    expect(text(target)).not.toContain("kcal");
  });

  it("ne rend rien sans donnée et hors chargement", () => {
    const target = mountBanner({
      nutrition: null,
      activePrice: null,
      total: null,
      loading: false,
    });

    expect(target.querySelector("[data-role='estimates-banner']")).toBeNull();
    expect(
      target.querySelector("[data-role='estimates-banner-skeleton']"),
    ).toBeNull();
    expect(text(target)).toBe("");
  });
});
