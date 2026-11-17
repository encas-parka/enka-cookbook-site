/**
 * @vitest-environment jsdom
 */

/**
 * ForkReasonModal — raison d'une nouvelle version de recette (docs/svelte-app-testing.md).
 *
 * Seam : vraie modale montée en jsdom ; `onConfirm`/`onClose` sont des
 * espions. Le composant ne connaît ni store ni réseau : il émet une intention
 * (`create` avec la sélection, ou `reuse` quand une version existe déjà).
 *
 * Contrats épinglés :
 *  - « corriger » est pré-sélectionné et n'envoie ni régime ni saison
 *  - « adapter » révèle les cases d'adaptation, pré-cochées depuis la source
 *  - les cases d'adaptation pilotent le pré-remplissage du fork ; les valeurs
 *    non gérées (sans-gluten…) restent attachées à la version
 *  - la description libre est trimée et émise
 *  - une version existante remplace le formulaire et émet `reuse`
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userId: "user0000000001",
    userName: "Test",
    isAuthenticated: true,
    isMobile: false,
  },
}));

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import ForkReasonModal from "../ForkReasonModal.svelte";
import { openModal } from "$lib/test/__tests__/modal-harness";
import {
  cleanupSvelte,
  getByText,
  setInputValue,
} from "$lib/test/mount-svelte";

const RECIPE_TITLE = "Blanquette de veau";
const EVENT_NAME = "Fête du village";

function mountModal(props: Record<string, unknown> = {}) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  const { target, dialog } = openModal(ForkReasonModal, {
    onClose,
    onConfirm,
    recipeTitle: RECIPE_TITLE,
    eventName: EVENT_NAME,
    ...props,
  });
  return { target, dialog, onConfirm, onClose };
}

function radio(target: HTMLElement, value: string): HTMLInputElement {
  const el = target.querySelector<HTMLInputElement>(
    `input[type="radio"][value="${value}"]`,
  );
  if (!el) throw new Error(`Radio ${value} introuvable`);
  return el;
}

function checkbox(target: HTMLElement, value: string): HTMLInputElement {
  const el = target.querySelector<HTMLInputElement>(
    `input[type="checkbox"][value="${value}"]`,
  );
  if (!el) throw new Error(`Case ${value} introuvable`);
  return el;
}

function confirmButton(target: HTMLElement): HTMLElement {
  return getByText(target, "button", "Créer la version pour l'événement");
}

afterEach(() => cleanupSvelte());

describe("ForkReasonModal", () => {
  it("« corriger » par défaut : raison et note émises, sans adaptation", () => {
    const { target, onConfirm } = mountModal();

    expect(radio(target, "corriger").checked).toBe(true);
    expect(target.querySelector('[data-section="adaptation"]')).toBeNull();

    const textarea = target.querySelector("textarea");
    if (!textarea) throw new Error("Description introuvable");
    setInputValue(textarea as unknown as HTMLInputElement, "  Moins de sel  ");
    flushSync();

    confirmButton(target).click();
    flushSync();

    expect(onConfirm).toHaveBeenCalledWith({
      mode: "create",
      selection: {
        reason: "corriger",
        note: "Moins de sel",
        regime: null,
        saison: null,
      },
    });
  });

  it("« adapter » pré-remplit régime et saison, et les cases pilotent le fork", () => {
    const { target, onConfirm } = mountModal({
      initialRegime: ["vegetarien", "sans-gluten"],
      initialSaison: ["ete"],
    });

    radio(target, "adapter").click();
    flushSync();

    expect(target.querySelector('[data-section="adaptation"]')).not.toBeNull();
    expect(checkbox(target, "vegetarien").checked).toBe(true);
    expect(checkbox(target, "ete").checked).toBe(true);

    checkbox(target, "vegan").click();
    flushSync();

    confirmButton(target).click();
    flushSync();

    expect(onConfirm).toHaveBeenCalledWith({
      mode: "create",
      selection: {
        reason: "adapter",
        note: null,
        // `sans-gluten` n'est pas piloté par les cases : il reste attaché.
        regime: ["sans-gluten", "vegetarien", "vegan"],
        saison: ["ete"],
      },
    });
  });

  it("une version existante remplace le formulaire et émet la réutilisation", () => {
    const { target, onConfirm } = mountModal({
      existingFork: {
        id: "fork0000000001",
        title: "Blanquette de veau (événement)",
        versionLabel: "v2-ev-Fête du village",
      },
      existingForkHref: "/recipe/fork0000000001?event=event0000001",
    });

    expect(target.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(target.textContent).toContain("v2-ev-Fête du village");

    getByText(target, "button", "Utiliser cette version").click();
    flushSync();

    expect(onConfirm).toHaveBeenCalledWith({
      mode: "reuse",
      forkId: "fork0000000001",
    });
  });
});
