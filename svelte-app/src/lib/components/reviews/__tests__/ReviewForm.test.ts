/**
 * @vitest-environment happy-dom
 */

/**
 * ReviewForm — contrat de saisie d'un avis (docs/svelte-app-testing.md).
 *
 * Contrats : un avis vide ne part jamais, l'étoile sélectionnée se re-clique
 * pour revenir à zéro (« Sans note »), le préremplissage asynchrone de « mon
 * avis » n'écrase pas une saisie dirty, l'édition ne peut pas vider un avis
 * existant, la suppression est confirmée, la garde hors ligne refuse le geste
 * et l'état saving/error verrouille ou informe.
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import { toastStub } from "$lib/test/toast-stub";
import { presence } from "$lib/db-sync/presence";
import { OFFLINE_WRITE_MESSAGE } from "$lib/utils/write-guard.svelte";
import type { RecipeReview } from "$lib/services/pb-reviews";
import type { RecipeReviewsRecord } from "$lib/types/pb-generated";
import { makeRecipeReviewRecord } from "$lib/stores/__tests__/harness/fixtures";
import ReviewForm from "../ReviewForm.svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";

function review(overrides: Partial<RecipeReviewsRecord> = {}): RecipeReview {
  return {
    ...makeRecipeReviewRecord({
      id: "t12review000010",
      rating: 3,
      comment: "Très bon",
      ...overrides,
    }),
    collectionId: "pbc_recipe_reviews",
    collectionName: "recipe_reviews",
    expand: undefined,
  } as RecipeReview;
}

function mountForm(
  props: {
    review?: RecipeReview | null;
    saving?: boolean;
    error?: string | null;
  } = {},
) {
  const onsave = vi.fn(async () => {});
  const ondelete = vi.fn(async () => {});
  const holder = bindableProps({
    review: props.review ?? null,
    saving: props.saving ?? false,
    error: props.error ?? null,
    onsave,
    ondelete,
  });
  const target = mountSvelte(ReviewForm, holder as never);
  return { target, holder, onsave, ondelete };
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

function star(target: HTMLElement, value: number): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    `button[data-rating="${value}"]`,
  );
  if (!button) throw new Error(`Étoile ${value} introuvable`);
  return button;
}

function saveButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    "[data-action='save-review']",
  );
  if (!button) throw new Error("Bouton d'enregistrement introuvable");
  return button;
}

function click(target: HTMLElement, selector: string): void {
  const button = target.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`Élément « ${selector} » introuvable`);
  button.click();
  flushSync();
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
  presence.reset();
  toastStub.reset();
});

afterEach(() => {
  cleanupSvelte();
  vi.restoreAllMocks();
});

describe("ReviewForm — validation et retour à zéro", () => {
  it("refuse un avis vide, note ou commentaire suffit", () => {
    const target = mountForm().target;

    expect(saveButton(target).disabled).toBe(true);

    setComment(target, "   ");
    expect(saveButton(target).disabled).toBe(true);

    setComment(target, "Une astuce");
    expect(saveButton(target).disabled).toBe(false);

    setComment(target, "");
    expect(saveButton(target).disabled).toBe(true);

    star(target, 4).click();
    flushSync();
    expect(saveButton(target).disabled).toBe(false);
  });

  it("une note seule part sans commentaire", () => {
    const { target, onsave } = mountForm();

    star(target, 4).click();
    flushSync();
    saveButton(target).click();

    expect(onsave).toHaveBeenCalledWith({ rating: 4, comment: "" });
  });

  it("re-cliquer l'étoile sélectionnée ou « Sans note » remet la note à zéro", () => {
    const target = mountForm().target;

    star(target, 4).click();
    flushSync();
    expect(star(target, 4).getAttribute("aria-pressed")).toBe("true");
    expect(target.querySelector("[data-action='clear-rating']")).not.toBeNull();

    star(target, 4).click();
    flushSync();
    expect(star(target, 4).getAttribute("aria-pressed")).toBe("false");
    expect(saveButton(target).disabled).toBe(true);
    expect(target.querySelector("[data-action='clear-rating']")).toBeNull();

    star(target, 2).click();
    flushSync();
    click(target, "[data-action='clear-rating']");
    expect(star(target, 2).getAttribute("aria-pressed")).toBe("false");
    expect(saveButton(target).disabled).toBe(true);
  });

  it("le commentaire est borné à 2000 caractères", () => {
    const target = mountForm().target;
    expect(textarea(target).maxLength).toBe(2000);
  });
});

describe("ReviewForm — préremplissage et édition", () => {
  it("préremplit les champs avec l'avis existant", () => {
    const existing = review({ rating: 3, comment: "Très bon" });
    const target = mountForm({ review: existing }).target;

    expect(textarea(target).value).toBe("Très bon");
    expect(star(target, 3).getAttribute("aria-pressed")).toBe("true");
    expect(saveButton(target).disabled).toBe(true);
    expect(
      target.querySelector("[data-action='delete-review']"),
    ).not.toBeNull();
  });

  it("en édition, le save reste désactivé tant que rien n'a changé", () => {
    const target = mountForm({
      review: review({ rating: 3, comment: "Très bon" }),
    }).target;

    expect(saveButton(target).disabled).toBe(true);

    // Un blanc ajouté ne rend pas le formulaire dirty (commentaire trimé).
    setComment(target, "Très bon  ");
    expect(saveButton(target).disabled).toBe(true);

    setComment(target, "Très bon !");
    expect(saveButton(target).disabled).toBe(false);

    setComment(target, "Très bon");
    expect(saveButton(target).disabled).toBe(true);

    star(target, 4).click();
    flushSync();
    expect(saveButton(target).disabled).toBe(false);

    // Retour à la note d'origine : plus de modification.
    star(target, 4).click();
    flushSync();
    star(target, 3).click();
    flushSync();
    expect(saveButton(target).disabled).toBe(true);
  });

  it("un avis chargé après le rendu préremplit le formulaire vierge", () => {
    const { target, holder } = mountForm();

    holder.review = review({ rating: 2, comment: "Arrivé tard" });
    flushSync();

    expect(textarea(target).value).toBe("Arrivé tard");
    expect(star(target, 2).getAttribute("aria-pressed")).toBe("true");
  });

  it("un avis chargé après le rendu n'écrase pas une saisie dirty", () => {
    const { target, holder } = mountForm();

    setComment(target, "Mon brouillon");
    holder.review = review({ rating: 5, comment: "Avis serveur" });
    flushSync();

    expect(textarea(target).value).toBe("Mon brouillon");
    expect(star(target, 5).getAttribute("aria-pressed")).toBe("false");
  });

  it("l'édition soumet les champs modifiés", () => {
    const { target, onsave } = mountForm({
      review: review({ rating: 3, comment: "Très bon" }),
    });

    setComment(target, "Encore meilleur");
    star(target, 4).click();
    flushSync();
    saveButton(target).click();

    expect(onsave).toHaveBeenCalledWith({
      rating: 4,
      comment: "Encore meilleur",
    });
  });

  it("un avis existant ne peut pas être vidé par édition", () => {
    const target = mountForm({
      review: review({ rating: 3, comment: "Très bon" }),
    }).target;

    setComment(target, "");
    click(target, "[data-action='clear-rating']");

    expect(saveButton(target).disabled).toBe(true);
  });
});

describe("ReviewForm — états et suppression", () => {
  it("pendant l'écriture, les champs et les actions sont verrouillés", () => {
    const target = mountForm({
      review: review(),
      saving: true,
    }).target;

    expect(saveButton(target).disabled).toBe(true);
    expect(textarea(target).disabled).toBe(true);
    expect(star(target, 4).disabled).toBe(true);
    expect(
      target.querySelector<HTMLButtonElement>("[data-action='delete-review']")
        ?.disabled,
    ).toBe(true);
  });

  it("affiche l'erreur d'écriture", () => {
    const target = mountForm({ error: "Enregistrement impossible" }).target;

    expect(target.querySelector("[role='alert']")?.textContent).toContain(
      "Enregistrement impossible",
    );
  });

  it("la suppression n'appelle le parent qu'après confirmation", () => {
    const { target, ondelete } = mountForm({ review: review() });

    click(target, "[data-action='delete-review']");
    expect(confirmDialog(target)).not.toBeNull();
    expect(ondelete).not.toHaveBeenCalled();

    clickDialogButton(target, "Annuler");
    expect(confirmDialog(target)).toBeNull();
    expect(ondelete).not.toHaveBeenCalled();

    click(target, "[data-action='delete-review']");
    clickDialogButton(target, "Supprimer");
    expect(confirmDialog(target)).toBeNull();
    expect(ondelete).toHaveBeenCalledTimes(1);
  });

  it("hors ligne : aucun enregistrement, message unique de la garde", () => {
    const { target, onsave } = mountForm();
    presence.recordNetwork(false);

    setComment(target, "Hors ligne");
    saveButton(target).click();
    flushSync();

    expect(onsave).not.toHaveBeenCalled();
    expect(toastStub.warning).toHaveBeenCalledWith(OFFLINE_WRITE_MESSAGE, {
      autoCloseDelay: 3000,
    });
  });
});
