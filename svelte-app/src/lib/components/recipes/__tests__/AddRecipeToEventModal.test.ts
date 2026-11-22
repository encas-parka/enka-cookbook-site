/**
 * @vitest-environment jsdom
 */

/**
 * AddRecipeToEventModal — deux modes, deux contrats (ADR 0018, lot 02).
 *
 * Contrat :
 * - `menu` (fiche) : `eventsStore.addRecipeToEvent` seulement, immédiat, aucun
 *   droit ; la note oriente l'auteur vers l'éditeur et les autres vers la
 *   version alternative.
 * - `share` (éditeur) : la sélection est remontée par `onShareDraft`, aucune
 *   écriture serveur, aucun toast ; le save de la page persiste le brouillon.
 *
 * Sélection et consentement repartent de zéro à chaque ouverture.
 */

vi.mock("$lib/utils/write-guard.svelte", () => ({
  allowWrite: () => true,
}));

const addToMenu = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({ addRecipeToEvent: addToMenu });
});

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "author00000001",
    userName: "Aline",
    isAuthenticated: true,
    isMobile: false,
    userTeams: [],
  },
}));

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import {
  expectModalClosed,
  modalDialog,
} from "$lib/test/__tests__/modal-harness";
import { toastStub } from "$lib/test/toast-stub";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import AddRecipeToEventModal from "../AddRecipeToEventModal.svelte";

const RECIPE_ID = "recipe00000001";
const EVENT_A = "event000000001";
const EVENT_B = "event000000002";

function eventFixtures() {
  return [
    makeEvent({ id: EVENT_A, name: "Pique-nique printanier" }),
    makeEvent({ id: EVENT_B, name: "Marché de Noël" }),
  ];
}

/** Monte le modal ouvert, `isOpen` piloté par `onClose` (canal réel). */
function mountModal(props: Record<string, unknown> = {}) {
  const holder = bindableProps({
    isOpen: true,
    onClose: () => {},
    mode: "menu",
    recipeId: RECIPE_ID,
    recipeTitle: "Tarte aux pommes",
    recipeTypeR: "plat",
    events: eventFixtures(),
    ...props,
  });
  holder.onClose = () => {
    holder.isOpen = false;
  };
  const target = mountSvelte(AddRecipeToEventModal, holder as never);
  if (!modalDialog(target)) throw new Error("Le modal ne s'est pas rendu");
  return { target, holder };
}

function radios(target: HTMLElement): HTMLInputElement[] {
  return Array.from(
    target.querySelectorAll<HTMLInputElement>('input[name="event-select"]'),
  );
}

function selectEvent(target: HTMLElement, index: number): void {
  const input = radios(target)[index];
  if (!input) throw new Error(`Événement ${index} absent de la liste`);
  input.click();
  flushSync();
}

function confirmButton(target: HTMLElement): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    '[data-action="confirm-add-event"]',
  );
  if (!button) throw new Error("Bouton de confirmation introuvable");
  return button;
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

beforeEach(() => {
  toastStub.reset();
  addToMenu.mockClear();
});

afterEach(() => cleanupSvelte());

describe("AddRecipeToEventModal — mode menu", () => {
  it("écrit le menu seul et renvoie l'auteur vers l'éditeur", async () => {
    const editHref = `/recipe/${RECIPE_ID}/edit?focus=sharing`;
    const { target } = mountModal({ mode: "menu", isAuthor: true, editHref });

    expect(text(target)).toContain("Ajouter au menu d'un événement");
    expect(text(target)).toContain("Cela ne donne aucun droit d'édition");
    expect(target.querySelector('[data-role="choice-card"]')).toBeNull();

    const note = target.querySelector<HTMLElement>('[data-role="menu-note"]');
    if (!note) throw new Error("Note d'auteur introuvable");
    expect(note.getAttribute("data-author")).toBe("true");
    expect(text(note)).toContain("modifiez ses droits d'édition");
    expect(
      note.querySelector('[data-action="edit-sharing"]')?.getAttribute("href"),
    ).toBe(editHref);

    confirmButton(target).click();
    await expectModalClosed(target);

    expect(addToMenu).toHaveBeenCalledWith(EVENT_A, RECIPE_ID, "plat");
    const [, options] = toastStub.track.mock.calls[0]!;
    expect(options.success).toContain("Pique-nique printanier");
  });

  it("non-auteur : note et bouton de version alternative, aucun CTA de droits", () => {
    const duplicateHref = `/recipe/${RECIPE_ID}/duplicate`;
    const { target } = mountModal({
      mode: "menu",
      isAuthor: false,
      duplicateHref,
    });

    expect(target.querySelector('[data-role="choice-card"]')).toBeNull();

    const note = target.querySelector<HTMLElement>('[data-role="menu-note"]');
    if (!note) throw new Error("Note non-auteur introuvable");
    expect(note.getAttribute("data-author")).toBe("false");
    expect(text(note)).toContain("créez votre propre version de la recette");
    expect(
      note
        .querySelector('[data-action="create-alternative"]')
        ?.getAttribute("href"),
    ).toBe(duplicateHref);
    expect(note.querySelector('[data-action="edit-sharing"]')).toBeNull();
  });

  it("sans sélection : la confirmation est désactivée et n'écrit rien", () => {
    const { target } = mountModal({ events: [] });

    const button = confirmButton(target);
    expect(button.disabled).toBe(true);

    button.click();
    flushSync();

    expect(addToMenu).not.toHaveBeenCalled();
  });

  it("à la réouverture : premier événement resélectionné", () => {
    const { target, holder } = mountModal();

    selectEvent(target, 1);

    holder.isOpen = false;
    flushSync();
    holder.isOpen = true;
    flushSync();

    const [first, second] = radios(target);
    expect(first!.checked).toBe(true);
    expect(second!.checked).toBe(false);
  });
});

describe("AddRecipeToEventModal — mode share", () => {
  it("confirme le brouillon via onShareDraft, sans écriture ni toast", async () => {
    const onShareDraft = vi.fn();
    const { target } = mountModal({ mode: "share", onShareDraft });

    selectEvent(target, 1);
    confirmButton(target).click();
    await expectModalClosed(target);

    expect(onShareDraft).toHaveBeenCalledWith(EVENT_B);
    expect(addToMenu).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(toastStub.track).not.toHaveBeenCalled();
    expect(toastStub.error).not.toHaveBeenCalled();
  });

  it("annonce l'édition, l'ajout au menu et l'enregistrement avec la recette", () => {
    const { target } = mountModal({ mode: "share" });

    expect(text(target)).toContain("Accorder l'édition via un événement");
    expect(text(target)).toContain("pourront modifier");
    expect(text(target)).toContain("ajoutée à son menu");
    expect(text(target)).toContain("enregistrés avec la recette");
    expect(target.querySelector('[data-role="choice-card"]')).toBeNull();
    expect(target.querySelector('[data-role="menu-note"]')).toBeNull();
    expect(text(target)).toContain("Accorder l'édition");
  });

  it("sans sélection : la confirmation est désactivée", () => {
    const onShareDraft = vi.fn();
    const { target } = mountModal({
      mode: "share",
      events: [],
      onShareDraft,
    });

    const button = confirmButton(target);
    expect(button.disabled).toBe(true);

    button.click();
    flushSync();

    expect(onShareDraft).not.toHaveBeenCalled();
  });
});
