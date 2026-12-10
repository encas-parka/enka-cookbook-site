/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeReviewsSection — orchestration de la fiche recette (docs/svelte-app-testing.md).
 *
 * Seam : vrais `RecipeReviewsStore` / `RecipeStatsStore` et vrai service sur le
 * transport PocketBase factice ; seuls `globalState` (réactif, pour simuler la
 * connexion) et le service de toasts sont doublés.
 *
 * Contrats : en-tête (moyenne à une décimale, notes, avis), avis personnel
 * épinglé, identité keyée sur `globalState.userId` (rechargement de « mon
 * avis » après connexion), CTA visiteur, écriture puis rafraîchissement de
 * l'agrégat, suppression confirmée, refus hors ligne, lecture en échec sans
 * crash.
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

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { currentFakePb, pbDate } from "$lib/stores/__tests__/harness/stub-pb";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeRecipeReviewRecord,
  makeRecipeStatsRecord,
  TEST_RECIPE_ID,
  TEST_RECIPE2_ID,
  TEST_USER_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import type {
  RecipeReviewsRecord,
  RecipeStatsRecord,
} from "$lib/types/pb-generated";
import { recipeReviewsStore } from "$lib/stores/RecipeReviewsStore.svelte";
import { recipeStatsStore } from "$lib/stores/RecipeStatsStore.svelte";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import { globalStateStub } from "$lib/test/global-state-stub.svelte";
import { toastStub } from "$lib/test/toast-stub";
import RecipeReviewsSection from "../RecipeReviewsSection.svelte";

const OTHER_USER_ID = "t12user00000002";
const AUTHOR_ID = "t12user00000003";
const MINE_ID = "t12review000010";
const RECENT_ID = "t12review000011";
const OLDER_ID = "t12review000012";
const AUTHOR_REVIEW_ID = "t12review000013";

function review(
  id: string,
  created: string,
  overrides: Partial<RecipeReviewsRecord> = {},
): RecipeReviewsRecord {
  return makeRecipeReviewRecord({
    id,
    recipe: TEST_RECIPE_ID,
    created,
    updated: created,
    ...overrides,
  });
}

const MINE = review(MINE_ID, pbDate(new Date("2026-06-08T09:00:00.000Z")), {
  createdBy: TEST_USER_ID,
  authorName: "Camille",
  rating: 5,
  comment: "Mon avis à moi",
});
const RECENT = review(RECENT_ID, pbDate(new Date("2026-06-08T12:00:00.000Z")), {
  createdBy: OTHER_USER_ID,
  authorName: "Aline",
  rating: 4,
  comment: "Très bon",
});
const OLDER = review(OLDER_ID, pbDate(new Date("2026-06-08T08:00:00.000Z")), {
  createdBy: OTHER_USER_ID,
  authorName: "Benoît",
  rating: 4,
  comment: "Bon",
});
const AUTHOR_REVIEW = review(
  AUTHOR_REVIEW_ID,
  pbDate(new Date("2026-06-08T10:00:00.000Z")),
  {
    createdBy: AUTHOR_ID,
    authorName: "Auteur",
    rating: 4,
    comment: "Mon avis d'auteur",
  },
);

function seedStats(overrides: Partial<RecipeStatsRecord> = {}): void {
  currentFakePb().seed("recipe_stats", [
    makeRecipeStatsRecord({ recipe: TEST_RECIPE_ID, ...overrides }),
  ]);
}

function signIn(userId = TEST_USER_ID, name = "Camille"): void {
  const fake = currentFakePb();
  fake.authStore.token = "test-token";
  fake.authStore.isValid = true;
  fake.authStore.record = {
    id: userId,
    created: pbDate(),
    updated: pbDate(),
  };
  globalStateStub.userId = userId;
  globalStateStub.userName = name;
}

function signOut(): void {
  const fake = currentFakePb();
  fake.authStore.token = "";
  fake.authStore.isValid = false;
  fake.authStore.record = null;
  globalStateStub.userId = null;
}

function mountSection(
  overrides: { recipeAuthorId?: string | null } = {},
): HTMLElement {
  return mountSvelte(RecipeReviewsSection, {
    recipeId: TEST_RECIPE_ID,
    ...overrides,
  });
}

function normalize(element: Element | null): string {
  return (element?.textContent ?? "").replace(/\s+/g, " ").trim();
}

function items(target: HTMLElement): HTMLElement[] {
  return Array.from(target.querySelectorAll<HTMLElement>("[data-review-id]"));
}

function textarea(target: HTMLElement): HTMLTextAreaElement {
  const field = target.querySelector<HTMLTextAreaElement>("textarea");
  if (!field) throw new Error("Textarea de l'avis introuvable");
  return field;
}

function setComment(target: HTMLElement, value: string): void {
  const field = textarea(target);
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  flushSync();
}

function reviewItem(target: HTMLElement, id: string): HTMLElement {
  const item = target.querySelector<HTMLElement>(`[data-review-id="${id}"]`);
  if (!item) throw new Error(`Avis ${id} introuvable`);
  return item;
}

function moderationButtons(target: HTMLElement): HTMLButtonElement[] {
  return Array.from(
    target.querySelectorAll<HTMLButtonElement>(
      "[data-action='moderate-review']",
    ),
  );
}

function confirmDialog(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[role="dialog"]');
}

function clickDialogButton(target: HTMLElement, label: string): void {
  const dialog = confirmDialog(target);
  if (!dialog) throw new Error("Boîte de confirmation absente");
  const button = Array.from(dialog.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!button) throw new Error(`Bouton « ${label} » introuvable`);
  button.click();
  flushSync();
}

beforeEach(() => {
  const fake = currentFakePb();
  vi.restoreAllMocks();
  fake.reset();
  recipeReviewsStore.softReset();
  recipeStatsStore.softReset();
  presence.reset();
  toastStub.reset();
  globalStateStub.reset();
});

afterEach(() => cleanupSvelte());

describe("RecipeReviewsSection — lecture et identité", () => {
  it("affiche moyenne, notes, avis et épingle l'avis personnel", async () => {
    signIn();
    seedStats({ ratingSum: 13, ratingCount: 3, reviewCount: 4 });
    currentFakePb().seed("recipe_reviews", [RECENT, MINE, OLDER]);

    const target = mountSection();
    await waitForCondition(
      () => items(target).length === 3,
      "les trois avis sont rendus",
      100,
      flushSync,
    );
    await waitForCondition(
      () =>
        normalize(target.querySelector("[data-role='rating-average']")) ===
        "4,3/5 3 notes",
      "l'en-tête chargé affiche la moyenne et les compteurs",
      100,
      flushSync,
    );

    expect(
      normalize(target.querySelector("[data-role='rating-average']")),
    ).toBe("4,3/5 3 notes");
    expect(
      target
        .querySelector("[data-role='rating-average'] [role='img']")
        ?.getAttribute("aria-label"),
    ).toBe("Note moyenne : 4,3 sur 5");
    expect(normalize(target.querySelector("[data-role='review-count']"))).toBe(
      "4 avis",
    );

    const rendered = items(target);
    expect(rendered[0].dataset.reviewId).toBe(MINE_ID);
    expect(rendered[0].dataset.mine).toBe("true");
    expect(rendered[1].dataset.reviewId).toBe(RECENT_ID);
    expect(rendered[2].dataset.reviewId).toBe(OLDER_ID);
  });

  it("sans note, aucune moyenne n'est affichée", async () => {
    signIn();
    seedStats({ ratingSum: 0, ratingCount: 0, reviewCount: 1 });
    currentFakePb().seed("recipe_reviews", [
      review(MINE_ID, pbDate(new Date("2026-06-08T09:00:00.000Z")), {
        createdBy: TEST_USER_ID,
        rating: 0,
        comment: "Astuce sans note",
      }),
    ]);

    const target = mountSection();
    await waitForCondition(
      () =>
        items(target).length === 1 &&
        target.querySelector("[data-role='rating-none']") !== null,
      "l'avis sans note et l'en-tête sont rendus",
      100,
      flushSync,
    );

    expect(target.querySelector("[data-role='rating-average']")).toBeNull();
    expect(normalize(target.querySelector("[data-role='rating-none']"))).toBe(
      "Pas encore de note",
    );
  });

  it("avant la résolution des chargements, aucun état vide n'est affiché", async () => {
    signIn();
    const statsGate = currentFakePb().deferFetch("recipe_stats");
    let releaseReviews!: () => void;
    const reviewsGate = new Promise<void>((resolve) => {
      releaseReviews = resolve;
    });
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "recipe_reviews") return api;
      return {
        ...api,
        getList: async (...args: unknown[]) => {
          await reviewsGate;
          return Reflect.apply(api.getList, api, args);
        },
      };
    });

    const target = mountSection();

    expect(target.querySelector("[data-role='rating-pending']")).not.toBeNull();
    expect(
      target.querySelector("[data-role='review-count-pending']"),
    ).not.toBeNull();
    expect(target.querySelector("[data-role='rating-none']")).toBeNull();
    expect(target.querySelector("[data-role='review-count']")).toBeNull();
    expect(target.querySelector("[data-state='empty']")).toBeNull();

    statsGate.release();
    releaseReviews();
    flushSync();

    await waitForCondition(
      () =>
        target.querySelector("[data-role='rating-none']") !== null &&
        normalize(target.querySelector("[data-role='review-count']")) ===
          "0 avis" &&
        target.querySelector("[data-state='empty']") !== null,
      "l'état vide réel apparaît après les chargements",
      100,
      flushSync,
    );
  });

  it("visiteur : liste et moyenne visibles, formulaire remplacé par le CTA", async () => {
    signOut();
    seedStats({ ratingSum: 4, ratingCount: 1, reviewCount: 1 });
    currentFakePb().seed("recipe_reviews", [RECENT]);

    const target = mountSection();
    await waitForCondition(
      () =>
        items(target).length === 1 &&
        normalize(target.querySelector("[data-role='rating-average']")) ===
          "4,0/5 1 note",
      "la liste et la moyenne sont visibles sans session",
      100,
      flushSync,
    );

    expect(
      normalize(target.querySelector("[data-role='rating-average']")),
    ).toBe("4,0/5 1 note");
    expect(target.querySelector("[data-section='review-form']")).toBeNull();

    const cta = target.querySelector<HTMLButtonElement>(
      "[data-action='sign-in']",
    );
    if (!cta) throw new Error("CTA de connexion introuvable");
    cta.click();
    flushSync();
    expect(globalStateStub.openAuthModal).toHaveBeenCalledTimes(1);
  });

  it("après connexion, l'effet d'identité recharge et préremplit « mon avis »", async () => {
    signOut();
    seedStats({ ratingSum: 5, ratingCount: 1, reviewCount: 2 });
    currentFakePb().seed("recipe_reviews", [RECENT, MINE]);

    const target = mountSection();
    await waitForCondition(
      () => items(target).length === 2,
      "la liste visiteur est rendue",
      100,
      flushSync,
    );
    expect(target.querySelector("[data-section='review-form']")).toBeNull();

    signIn();
    flushSync();

    await waitForCondition(
      () => textarea(target).value === "Mon avis à moi",
      "« mon avis » préremplit le formulaire après connexion",
      100,
      flushSync,
    );
    expect(
      target
        .querySelector("[data-mine='true']")
        ?.getAttribute("data-review-id"),
    ).toBe(MINE_ID);
  });

  it("changer de recette remonte le formulaire sans reporter le brouillon", async () => {
    signIn();
    seedStats({ ratingSum: 4, ratingCount: 1, reviewCount: 1 });
    currentFakePb().seed("recipe_reviews", [RECENT]);

    const holder = bindableProps({ recipeId: TEST_RECIPE_ID });
    const target = mountSvelte(RecipeReviewsSection, holder as never);
    await waitForCondition(
      () => target.querySelector("[data-section='review-form']") !== null,
      "le formulaire de la première recette est rendu",
      100,
      flushSync,
    );
    setComment(target, "Brouillon de la recette A");

    holder.recipeId = TEST_RECIPE2_ID;
    flushSync();

    await waitForCondition(
      () => textarea(target).value === "",
      "le brouillon n'est pas reporté sur la nouvelle recette",
      100,
      flushSync,
    );
  });

  it("une lecture en échec affiche l'indisponibilité sans casser la section", async () => {
    signIn();
    seedStats();
    currentFakePb().seed("recipe_reviews", [RECENT]);
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "recipe_reviews") return api;
      return {
        ...api,
        getList: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    const target = mountSection();
    await waitForCondition(
      () => target.querySelector("[data-state='unavailable']") !== null,
      "l'indisponibilité des avis est affichée",
      100,
      flushSync,
    );

    expect(
      target.querySelector("[data-section='recipe-reviews']"),
    ).not.toBeNull();
    expect(target.querySelector("[data-section='review-form']")).not.toBeNull();
  });
});

describe("RecipeReviewsSection — modération", () => {
  it("auteur : action sur l'avis d'autrui, jamais sur le sien", async () => {
    signIn(AUTHOR_ID, "Auteur");
    seedStats({ ratingSum: 8, ratingCount: 2, reviewCount: 2 });
    currentFakePb().seed("recipe_reviews", [RECENT, AUTHOR_REVIEW]);

    const target = mountSection({ recipeAuthorId: AUTHOR_ID });
    await waitForCondition(
      () =>
        items(target).length === 2 &&
        textarea(target).value === "Mon avis d'auteur",
      "les avis et « mon avis » sont rendus",
      100,
      flushSync,
    );

    expect(
      reviewItem(target, RECENT_ID).querySelector(
        "[data-action='moderate-review']",
      ),
    ).not.toBeNull();
    expect(
      reviewItem(target, AUTHOR_REVIEW_ID).querySelector(
        "[data-action='moderate-review']",
      ),
    ).toBeNull();
  });

  it("non-auteur : aucune action de modération", async () => {
    signIn(TEST_USER_ID, "Camille");
    seedStats();
    currentFakePb().seed("recipe_reviews", [RECENT]);

    const target = mountSection({ recipeAuthorId: AUTHOR_ID });
    await waitForCondition(
      () => items(target).length === 1,
      "la liste est rendue",
      100,
      flushSync,
    );

    expect(moderationButtons(target)).toHaveLength(0);
  });

  it("visiteur : aucune action de modération", async () => {
    signOut();
    seedStats();
    currentFakePb().seed("recipe_reviews", [RECENT]);

    const target = mountSection({ recipeAuthorId: AUTHOR_ID });
    await waitForCondition(
      () => items(target).length === 1,
      "la liste est rendue",
      100,
      flushSync,
    );

    expect(moderationButtons(target)).toHaveLength(0);
  });

  it("modération confirmée : retire l'avis d'autrui et rafraîchit l'agrégat", async () => {
    signIn(AUTHOR_ID, "Auteur");
    seedStats({ ratingSum: 8, ratingCount: 2, reviewCount: 2 });
    currentFakePb().seed("recipe_reviews", [RECENT, AUTHOR_REVIEW]);

    const target = mountSection({ recipeAuthorId: AUTHOR_ID });
    await waitForCondition(
      () => items(target).length === 2,
      "les deux avis sont rendus",
      100,
      flushSync,
    );

    // Effet attendu du hook serveur après la suppression.
    currentFakePb().putRecord(
      "recipe_stats",
      makeRecipeStatsRecord({
        recipe: TEST_RECIPE_ID,
        ratingSum: 4,
        ratingCount: 1,
        reviewCount: 1,
      }),
    );

    reviewItem(target, RECENT_ID)
      .querySelector<HTMLButtonElement>("[data-action='moderate-review']")!
      .click();
    flushSync();
    expect(confirmDialog(target)).not.toBeNull();

    clickDialogButton(target, "Supprimer");

    await waitForCondition(
      () => currentFakePb().records("recipe_reviews").length === 1,
      "l'avis modéré est supprimé côté serveur",
      100,
      flushSync,
    );
    await waitForCondition(
      () =>
        normalize(target.querySelector("[data-role='review-count']")) ===
        "1 avis",
      "l'agrégat est rafraîchi après la modération",
      100,
      flushSync,
    );

    expect(currentFakePb().records("recipe_reviews")[0].id).toBe(
      AUTHOR_REVIEW_ID,
    );
    expect(items(target).map((item) => item.dataset.reviewId)).toEqual([
      AUTHOR_REVIEW_ID,
    ]);
    expect(toastStub.track).toHaveBeenCalledWith(
      expect.any(Promise),
      expect.objectContaining({
        loading: "Suppression de l'avis...",
        success: "Avis supprimé",
      }),
    );
  });

  it("modération annulée : aucun retrait", async () => {
    signIn(AUTHOR_ID, "Auteur");
    seedStats({ ratingSum: 8, ratingCount: 2, reviewCount: 2 });
    currentFakePb().seed("recipe_reviews", [RECENT, AUTHOR_REVIEW]);

    const target = mountSection({ recipeAuthorId: AUTHOR_ID });
    await waitForCondition(
      () => items(target).length === 2,
      "les deux avis sont rendus",
      100,
      flushSync,
    );

    reviewItem(target, RECENT_ID)
      .querySelector<HTMLButtonElement>("[data-action='moderate-review']")!
      .click();
    flushSync();
    clickDialogButton(target, "Annuler");

    expect(confirmDialog(target)).toBeNull();
    expect(currentFakePb().records("recipe_reviews")).toHaveLength(2);
    expect(toastStub.track).not.toHaveBeenCalled();
  });

  it("hors ligne, la modération est refusée sans écriture", async () => {
    signIn(AUTHOR_ID, "Auteur");
    seedStats({ ratingSum: 8, ratingCount: 2, reviewCount: 2 });
    currentFakePb().seed("recipe_reviews", [RECENT, AUTHOR_REVIEW]);

    const target = mountSection({ recipeAuthorId: AUTHOR_ID });
    await waitForCondition(
      () => items(target).length === 2,
      "les deux avis sont rendus",
      100,
      flushSync,
    );

    presence.recordNetwork(false);
    reviewItem(target, RECENT_ID)
      .querySelector<HTMLButtonElement>("[data-action='moderate-review']")!
      .click();
    flushSync();
    clickDialogButton(target, "Supprimer");

    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(confirmDialog(target)).toBeNull();
    expect(currentFakePb().records("recipe_reviews")).toHaveLength(2);
    expect(toastStub.track).not.toHaveBeenCalled();
  });
});

describe("RecipeReviewsSection — écriture", () => {
  it("enregistre l'avis puis rafraîchit l'agrégat et les toasts", async () => {
    signIn();
    seedStats({ ratingSum: 4, ratingCount: 1, reviewCount: 1 });
    currentFakePb().seed("recipe_reviews", [RECENT]);

    const target = mountSection();
    await waitForCondition(
      () =>
        normalize(
          target.querySelector("[data-role='rating-average']"),
        ).includes("1 note"),
      "les statistiques initiales sont chargées",
      100,
      flushSync,
    );

    // Le hook serveur recalculerait l'agrégat : on simule son effet avant le refresh UI.
    currentFakePb().putRecord(
      "recipe_stats",
      makeRecipeStatsRecord({
        recipe: TEST_RECIPE_ID,
        ratingSum: 9,
        ratingCount: 2,
        reviewCount: 2,
      }),
    );

    target.querySelector<HTMLButtonElement>("button[data-rating='5']")!.click();
    flushSync();
    setComment(target, "Excellent");

    const save = target.querySelector<HTMLButtonElement>(
      "[data-action='save-review']",
    );
    if (!save) throw new Error("Bouton d'enregistrement introuvable");
    save.click();
    flushSync();

    await waitForCondition(
      () => currentFakePb().records("recipe_reviews").length === 2,
      "l'avis est créé côté serveur",
      100,
      flushSync,
    );
    await waitForCondition(
      () =>
        normalize(target.querySelector("[data-role='rating-average']")) ===
        "4,5/5 2 notes",
      "l'agrégat est rafraîchi après l'écriture",
      100,
      flushSync,
    );

    expect(items(target)[0].dataset.mine).toBe("true");
    expect(items(target)[0].textContent).toContain("Excellent");
    expect(
      target.querySelector("[data-action='delete-review']"),
    ).not.toBeNull();
    expect(toastStub.track).toHaveBeenCalledWith(
      expect.any(Promise),
      expect.objectContaining({
        loading: "Enregistrement de votre avis...",
        success: "Votre avis est enregistré",
      }),
    );
  });

  it("supprime l'avis après confirmation puis rafraîchit l'agrégat", async () => {
    signIn();
    seedStats({ ratingSum: 5, ratingCount: 1, reviewCount: 1 });
    currentFakePb().seed("recipe_reviews", [MINE]);

    const target = mountSection();
    await waitForCondition(
      () => textarea(target).value === "Mon avis à moi",
      "« mon avis » est prérempli",
      100,
      flushSync,
    );

    target
      .querySelector<HTMLButtonElement>("[data-action='delete-review']")!
      .click();
    flushSync();
    expect(confirmDialog(target)).not.toBeNull();

    clickDialogButton(target, "Annuler");
    expect(confirmDialog(target)).toBeNull();
    expect(currentFakePb().records("recipe_reviews")).toHaveLength(1);

    currentFakePb().putRecord(
      "recipe_stats",
      makeRecipeStatsRecord({
        recipe: TEST_RECIPE_ID,
        ratingSum: 0,
        ratingCount: 0,
        reviewCount: 0,
      }),
    );
    target
      .querySelector<HTMLButtonElement>("[data-action='delete-review']")!
      .click();
    flushSync();
    clickDialogButton(target, "Supprimer");

    await waitForCondition(
      () => currentFakePb().records("recipe_reviews").length === 0,
      "l'avis est supprimé côté serveur",
      100,
      flushSync,
    );
    await waitForCondition(
      () =>
        target.querySelector("[data-role='rating-none']") !== null &&
        target.querySelector("[data-action='delete-review']") === null,
      "l'agrégat retombe à zéro et le formulaire se vide",
      100,
      flushSync,
    );

    expect(textarea(target).value).toBe("");
    expect(toastStub.track).toHaveBeenCalledWith(
      expect.any(Promise),
      expect.objectContaining({
        loading: "Suppression de votre avis...",
        success: "Votre avis est supprimé",
      }),
    );
  });

  it("hors ligne, le geste est refusé et rien n'est écrit", async () => {
    signIn();
    seedStats({ ratingSum: 4, ratingCount: 1, reviewCount: 1 });
    currentFakePb().seed("recipe_reviews", [RECENT]);

    const target = mountSection();
    await waitForCondition(
      () => target.querySelector("[data-section='review-form']") !== null,
      "le formulaire est rendu",
      100,
      flushSync,
    );

    presence.recordNetwork(false);
    setComment(target, "Hors ligne");
    target
      .querySelector<HTMLButtonElement>("[data-action='save-review']")!
      .click();
    flushSync();

    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
    expect(currentFakePb().records("recipe_reviews")).toHaveLength(1);
  });

  it("un échec d'écriture affiche l'erreur du formulaire sans perdre la saisie", async () => {
    signIn();
    seedStats({ ratingSum: 4, ratingCount: 1, reviewCount: 1 });
    currentFakePb().seed("recipe_reviews", [RECENT]);
    const fake = currentFakePb();
    const original = fake.collection.bind(fake);
    vi.spyOn(fake, "collection").mockImplementation((name: string) => {
      const api = original(name);
      if (name !== "recipe_reviews") return api;
      return {
        ...api,
        create: () => Promise.reject(new TypeError("réseau indisponible")),
      };
    });

    const target = mountSection();
    await waitForCondition(
      () => target.querySelector("[data-section='review-form']") !== null,
      "le formulaire est rendu",
      100,
      flushSync,
    );

    setComment(target, "Ne doit pas se perdre");
    target
      .querySelector<HTMLButtonElement>("[data-action='save-review']")!
      .click();
    flushSync();

    await waitForCondition(
      () =>
        target.querySelector("[data-section='review-form'] [role='alert']") !==
        null,
      "l'erreur d'écriture est affichée",
      100,
      flushSync,
    );

    expect(
      target.querySelector("[data-section='review-form'] [role='alert']")
        ?.textContent,
    ).toContain("n'a pas pu être enregistré");
    expect(textarea(target).value).toBe("Ne doit pas se perdre");
  });
});
