/**
 * @vitest-environment jsdom
 */

/**
 * AddRecipeToEventModal — geste unique d'ajout à un événement (ADR 0004).
 *
 * Contrat : deux orchestration selon la carte de partage — décochée, l'entrée
 * de menu seule (`eventsStore.addRecipeToEvent`, aucun droit) ; cochée, le lien
 * complet (`linkRecipeToEvent` : consentement `eventIds` + menu). La carte
 * n'existe que pour l'auteur éditeur, la sélection est exigée, et sélection
 * comme consentement repartent de zéro à chaque ouverture.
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

const linkMock = vi.hoisted(() => vi.fn());

vi.mock("$lib/recipes/recipe-event-sharing", () => ({
  linkRecipeToEvent: linkMock,
}));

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
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { toastStub } from "$lib/test/toast-stub";
import { makeEvent } from "$lib/stores/__tests__/harness/fixtures";
import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
import { ResourceLockedError } from "$lib/services/pb-locks";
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
    recipeId: RECIPE_ID,
    recipeTitle: "Tarte aux pommes",
    recipeTypeR: "plat",
    events: eventFixtures(),
    canLinkEvent: true,
    onLinked: vi.fn(),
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

function shareCard(target: HTMLElement): HTMLElement | null {
  return target.querySelector<HTMLElement>('[data-role="choice-card"]');
}

function toggleShare(target: HTMLElement): void {
  const input = shareCard(target)?.querySelector<HTMLInputElement>("input");
  if (!input) throw new Error("Carte de partage introuvable");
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

beforeEach(() => {
  toastStub.reset();
  addToMenu.mockClear();
  linkMock.mockReset();
});

afterEach(() => cleanupSvelte());

describe("AddRecipeToEventModal — geste d'ajout fusionné", () => {
  it("décochée : écrit le menu seul et referme", async () => {
    const { target } = mountModal();

    confirmButton(target).click();
    await expectModalClosed(target);

    expect(addToMenu).toHaveBeenCalledWith(EVENT_A, RECIPE_ID, "plat");
    expect(linkMock).not.toHaveBeenCalled();

    const [, options] = toastStub.track.mock.calls[0]!;
    expect(options.success).toContain("Pique-nique printanier");
  });

  it("cochée : lie l'événement (consentement + menu) et remonte la recette", async () => {
    const linked = { id: RECIPE_ID, eventIds: [EVENT_B] };
    linkMock.mockResolvedValueOnce({ recipe: linked, menuAdded: true });
    const onLinked = vi.fn();
    const { target } = mountModal({ onLinked });

    selectEvent(target, 1);
    toggleShare(target);
    expect(shareCard(target)?.getAttribute("data-checked")).toBe("true");

    confirmButton(target).click();
    await expectModalClosed(target);

    expect(linkMock).toHaveBeenCalledWith({
      recipeId: RECIPE_ID,
      eventId: EVENT_B,
      typeR: "plat",
    });
    expect(addToMenu).not.toHaveBeenCalled();
    expect(onLinked).toHaveBeenCalledWith(linked);

    expect(toastStub.success).toHaveBeenCalledWith(
      expect.stringContaining("participants"),
    );
  });

  it("lien refusé (droits) : aucun toast, le modal reste ouvert", async () => {
    linkMock.mockRejectedValueOnce(
      new RecordWriteDeniedError(RECIPE_ID, "recipes"),
    );
    const { target } = mountModal();

    selectEvent(target, 1);
    toggleShare(target);
    confirmButton(target).click();
    // Assertion d'absence : budget borné — le rejet du mock est immédiat
    // (microtask), il ne reste que le catch et le finally du composant.
    await waitForTick(5);
    flushSync();

    expect(linkMock).toHaveBeenCalledOnce();
    expect(toastStub.error).not.toHaveBeenCalled();
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(toastStub.track).not.toHaveBeenCalled();
    expect(modalDialog(target)).not.toBeNull();
  });

  it("échec de verrou : toast au nom du détenteur, modal ouvert", async () => {
    linkMock.mockRejectedValueOnce(new ResourceLockedError("Camille"));
    const { target } = mountModal();

    selectEvent(target, 1);
    toggleShare(target);
    confirmButton(target).click();
    await waitForCondition(
      () => toastStub.error.mock.calls.length === 1,
      "le toast d'échec est émis",
      300,
      flushSync,
    );

    expect(toastStub.error).toHaveBeenCalledWith(
      expect.stringContaining("Camille"),
    );
    expect(toastStub.success).not.toHaveBeenCalled();
    expect(modalDialog(target)).not.toBeNull();
  });

  it("non-auteur : la carte de partage est absente, le menu reste offert", async () => {
    const { target } = mountModal({ canLinkEvent: false });

    expect(shareCard(target)).toBeNull();

    confirmButton(target).click();
    await expectModalClosed(target);

    expect(addToMenu).toHaveBeenCalledWith(EVENT_A, RECIPE_ID, "plat");
    expect(linkMock).not.toHaveBeenCalled();
  });

  it("sans sélection : la confirmation est désactivée et n'écrit rien", () => {
    const { target } = mountModal({ events: [] });

    const button = confirmButton(target);
    expect(button.disabled).toBe(true);

    button.click();
    flushSync();

    expect(addToMenu).not.toHaveBeenCalled();
    expect(linkMock).not.toHaveBeenCalled();
  });

  it("à la réouverture : premier événement resélectionné, consentement décoché", () => {
    const { target, holder } = mountModal();

    selectEvent(target, 1);
    toggleShare(target);
    expect(shareCard(target)?.getAttribute("data-checked")).toBe("true");

    holder.isOpen = false;
    flushSync();
    holder.isOpen = true;
    flushSync();

    const [first, second] = radios(target);
    expect(first!.checked).toBe(true);
    expect(second!.checked).toBe(false);
    expect(shareCard(target)?.getAttribute("data-checked")).toBe("false");
  });
});
