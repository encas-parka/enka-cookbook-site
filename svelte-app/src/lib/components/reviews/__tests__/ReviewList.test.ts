/**
 * @vitest-environment happy-dom
 */

/**
 * ReviewList — liste d'avis d'une recette (docs/svelte-app-testing.md).
 *
 * Contrats de données : état vide explicite, pagination « Voir plus », avis
 * personnel épinglé même absent de la page chargée, nom public (expand puis
 * snapshot `authorName`), date, texte brut (jamais de HTML), note optionnelle.
 */

const formatDateRelativeMock = vi.hoisted(() =>
  vi.fn((date: string) => `date:${date}`),
);

vi.mock("$lib/utils/date-helpers", () => ({
  formatDateRelative: formatDateRelativeMock,
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { RecipeReview } from "$lib/services/pb-reviews";
import type { RecipeReviewsRecord } from "$lib/types/pb-generated";
import { makeRecipeReviewRecord } from "$lib/stores/__tests__/harness/fixtures";
import ReviewList from "../ReviewList.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

/** Un avis tel que le service le renvoie (record PB + champs système). */
function review(
  id: string,
  created: string,
  overrides: Partial<RecipeReviewsRecord> = {},
  expand?: unknown,
): RecipeReview {
  return {
    ...makeRecipeReviewRecord({ id, created, updated: created, ...overrides }),
    collectionId: "pbc_recipe_reviews",
    collectionName: "recipe_reviews",
    expand,
  } as RecipeReview;
}

const MINE = review("t12review000010", "2026-06-08 09:00:00.000Z", {
  authorName: "Camille",
  rating: 5,
  comment: "Mon avis",
});
const RECENT = review("t12review000011", "2026-06-08 12:00:00.000Z", {
  authorName: "Aline",
  rating: 4,
  comment: "Très bon",
});
const OLDER = review("t12review000012", "2026-06-08 08:00:00.000Z", {
  authorName: "Benoît",
  rating: 0,
  comment: "Bon",
});

function mountList(props: Record<string, unknown> = {}) {
  return mountSvelte(ReviewList, {
    reviews: [RECENT, OLDER],
    ...props,
  });
}

function items(target: HTMLElement): HTMLElement[] {
  return Array.from(target.querySelectorAll<HTMLElement>("[data-review-id]"));
}

beforeEach(() => formatDateRelativeMock.mockClear());
afterEach(() => cleanupSvelte());

describe("ReviewList — état et contenu", () => {
  it("sans avis : état vide explicite, aucune ligne", () => {
    const target = mountList({ reviews: [] });

    expect(target.querySelector("[data-state='empty']")).not.toBeNull();
    expect(items(target)).toHaveLength(0);
  });

  it("avant la première résolution, affiche le chargement et pas l'état vide", () => {
    const target = mountList({ reviews: [], loaded: false });

    expect(target.textContent).toContain("Chargement des avis");
    expect(target.querySelector("[data-state='empty']")).toBeNull();
  });

  it("affiche le nom expandu, sinon le snapshot authorName, et la date", () => {
    const expanded = review(
      "t12review000013",
      "2026-06-08 10:00:00.000Z",
      { authorName: "Ancien nom" },
      { createdBy: { id: "t12user00000002", name: "Camille" } },
    );
    const target = mountList({ reviews: [expanded, OLDER] });

    const [first, second] = items(target);
    expect(first.textContent).toContain("Camille");
    expect(first.textContent).not.toContain("Ancien nom");
    expect(second.textContent).toContain("Benoît");
    expect(
      first.querySelector<HTMLTimeElement>("[data-role='review-date']")
        ?.textContent,
    ).toContain("date:2026-06-08 10:00:00.000Z");
    expect(formatDateRelativeMock).toHaveBeenCalledWith(
      "2026-06-08 10:00:00.000Z",
    );
  });

  it("rend le commentaire en texte brut, retours à la ligne préservés", () => {
    const raw = review("t12review000014", "2026-06-08 10:00:00.000Z", {
      comment: "Ligne 1\n<b>pas du gras</b>",
    });
    const target = mountList({ reviews: [raw] });

    const paragraph = items(target)[0].querySelector("p");
    expect(paragraph?.textContent).toBe("Ligne 1\n<b>pas du gras</b>");
    expect(paragraph?.querySelector("b")).toBeNull();
  });

  it("note optionnelle : étoiles seulement pour un avis noté", () => {
    const target = mountList({ reviews: [RECENT, OLDER] });
    const [rated, commentOnly] = items(target);

    expect(rated.querySelector("[data-role='review-rating']")).not.toBeNull();
    expect(
      rated
        .querySelector("[data-role='review-rating'] [role='img']")
        ?.getAttribute("aria-label"),
    ).toBe("Note : 4 sur 5");
    expect(commentOnly.querySelector("[data-role='review-rating']")).toBeNull();
  });
});

describe("ReviewList — avis personnel et pagination", () => {
  it("épingle l'avis personnel en tête, même absent de la page chargée", () => {
    // « Mon avis » n'a pas été chargé par la pagination : seule la prop le porte.
    const target = mountList({ reviews: [RECENT, OLDER], myReview: MINE });

    const [first, second, third] = items(target);
    expect(first.dataset.reviewId).toBe(MINE.id);
    expect(first.dataset.mine).toBe("true");
    expect(second.dataset.reviewId).toBe(RECENT.id);
    expect(third.dataset.reviewId).toBe(OLDER.id);
  });

  it("ne duplique pas l'avis personnel présent dans la page", () => {
    const target = mountList({ reviews: [RECENT, MINE], myReview: MINE });

    expect(items(target).map((item) => item.dataset.reviewId)).toEqual([
      MINE.id,
      RECENT.id,
    ]);
  });

  it("« Voir plus » n'existe qu'avec une page suivante et charge la suivante", () => {
    const onloadmore = vi.fn();
    const target = mountList({ hasMore: true, onloadmore });
    const button = target.querySelector<HTMLButtonElement>(
      "[data-action='load-more']",
    );
    if (!button) throw new Error("Bouton « Voir plus » introuvable");

    button.click();
    expect(onloadmore).toHaveBeenCalledTimes(1);
    cleanupSvelte();

    const withoutMore = mountList({ hasMore: false, onloadmore });
    expect(withoutMore.querySelector("[data-action='load-more']")).toBeNull();
  });

  it("pendant le chargement, « Voir plus » est désactivé", () => {
    const target = mountList({
      hasMore: true,
      loading: true,
      onloadmore: vi.fn(),
    });
    const button = target.querySelector<HTMLButtonElement>(
      "[data-action='load-more']",
    );

    expect(button?.disabled).toBe(true);
  });

  it("un échec de lecture affiche l'indisponibilité plutôt que l'état vide", () => {
    const target = mountList({ reviews: [], error: "réseau indisponible" });

    expect(target.querySelector("[data-state='unavailable']")).not.toBeNull();
    expect(target.querySelector("[data-state='empty']")).toBeNull();
  });
});
