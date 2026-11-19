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
 *  - aucune raison pré-sélectionnée, primaire désactivé tant que rien n'est choisi
 *  - chaque panneau est visible mais désactivé tant que sa raison n'est pas choisie
 *  - « Créer une variante » émet les orientations du groupe « Préciser (optionnel) »
 *  - aucune case régime ni saison : le fork conserve les valeurs de la source
 *  - « Corriger une erreur » émet les motifs ; les deux familles ne coexistent pas
 *  - la carte sélectionnée se distingue (anneau primaire, bordure marquée)
 *  - alerte variantes existantes : 3 fiches puis compteur, absente sans variante
 *  - alerte propriétaire : propriété de la source ET raison « corriger »
 *  - copies généralistes de la spec (raisons, intros) ; plus aucune note libre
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
import { cleanupSvelte, getByText } from "$lib/test/mount-svelte";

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

function panel(target: HTMLElement, section: string): HTMLFieldSetElement {
  const el = target.querySelector<HTMLFieldSetElement>(
    `[data-section="${section}"]`,
  );
  if (!el) throw new Error(`Panneau ${section} introuvable`);
  return el;
}

function confirmButton(target: HTMLElement): HTMLButtonElement {
  const el = target.querySelector<HTMLButtonElement>(
    '[data-action="confirm-version"]',
  );
  if (!el) throw new Error("Bouton de confirmation introuvable");
  return el;
}

function text(target: HTMLElement): string {
  return (target.textContent ?? "").replace(/\s+/g, " ").trim();
}

afterEach(() => cleanupSvelte());

describe("ForkReasonModal — choix conscient", () => {
  it("aucune raison pré-sélectionnée : primaire désactivé, panneaux inactifs", () => {
    const { target } = mountModal();

    expect(radio(target, "adapter").checked).toBe(false);
    expect(radio(target, "corriger").checked).toBe(false);
    expect(confirmButton(target).disabled).toBe(true);
    expect(panel(target, "variant-options").disabled).toBe(true);
    expect(panel(target, "correction-options").disabled).toBe(true);
    // Plus aucune note libre.
    expect(target.querySelector("textarea")).toBeNull();
  });

  it("la carte sélectionnée est marquée, les autres gardent une bordure discrète", () => {
    const { target } = mountModal();

    const card = (value: string) => {
      const el = target.querySelector<HTMLElement>(`[data-reason="${value}"]`);
      if (!el) throw new Error(`Carte ${value} introuvable`);
      return el;
    };

    // Toutes les cartes portent l'ombre et la bordure marquée.
    for (const value of ["adapter", "corriger"]) {
      expect(card(value).classList.contains("shadow-sm")).toBe(true);
      expect(card(value).classList.contains("border-base-content/20")).toBe(
        true,
      );
      expect(card(value).classList.contains("ring-2")).toBe(false);
    }

    radio(target, "adapter").click();
    flushSync();

    expect(card("adapter").classList.contains("ring-2")).toBe(true);
    expect(card("adapter").classList.contains("ring-primary/30")).toBe(true);
    expect(card("corriger").classList.contains("ring-2")).toBe(false);
  });

  it("choisir une raison active son panneau et désactive l'autre", () => {
    const { target } = mountModal();

    radio(target, "adapter").click();
    flushSync();

    expect(panel(target, "variant-options").disabled).toBe(false);
    expect(panel(target, "correction-options").disabled).toBe(true);
    expect(confirmButton(target).disabled).toBe(false);

    radio(target, "corriger").click();
    flushSync();

    expect(panel(target, "variant-options").disabled).toBe(true);
    expect(panel(target, "correction-options").disabled).toBe(false);
  });

  it("rend les copies généralistes de la spec, variante en premier", () => {
    const { target } = mountModal();

    const cards = target.querySelectorAll<HTMLElement>("[data-reason]");
    expect(cards[0]?.dataset.reason).toBe("adapter");

    const rendered = text(target);
    expect(rendered).toContain("Créer une variante");
    expect(rendered).toContain("Corriger une erreur");
    expect(rendered).toContain(
      "Je souhaite créer une variante pour répondre à un besoin ou une préférence spécifique (régime, goût personnel, produit de saison…)",
    );
    expect(rendered).toContain(
      "Selon moi, quelque chose ne va pas dans l'originale : quantité, temps de cuisson, étape, ingrédient…",
    );
    expect(rendered).toContain(
      `${RECIPE_TITLE} est dans le menu de ${EVENT_NAME}. Créer une version la remplacera dans ce menu ; l'originale reste intacte.`,
    );
    expect(rendered).not.toContain("L'adapter à cet événement");
  });
});

describe("ForkReasonModal — intention émise", () => {
  it("« Créer une variante » : groupe « Préciser (optionnel) », orientations seules", () => {
    const { target, onConfirm } = mountModal();

    radio(target, "adapter").click();
    flushSync();

    // Régime et saison ne se saisissent plus ici (arbitrage du 18-11).
    expect(target.querySelector('input[value="vegetarien"]')).toBeNull();
    expect(target.querySelector('input[value="ete"]')).toBeNull();
    expect(text(target)).toContain("Préciser (optionnel)");
    expect(text(target)).not.toContain("Objectif");

    checkbox(target, "economique").click();
    flushSync();

    confirmButton(target).click();
    flushSync();

    expect(onConfirm).toHaveBeenCalledWith({
      mode: "create",
      selection: {
        reason: "adapter",
        subReasons: ["economique"],
      },
    });
  });

  it("« Corriger une erreur » : motifs seuls, les objectifs du panneau variante sont oubliés", () => {
    const { target, onConfirm } = mountModal();

    radio(target, "adapter").click();
    flushSync();
    checkbox(target, "economique").click();
    flushSync();

    radio(target, "corriger").click();
    flushSync();
    checkbox(target, "autre").click();
    flushSync();

    confirmButton(target).click();
    flushSync();

    expect(onConfirm).toHaveBeenCalledWith({
      mode: "create",
      selection: {
        reason: "corriger",
        subReasons: ["autre"],
      },
    });
  });
});

describe("ForkReasonModal — alertes conditionnelles", () => {
  function variants(count: number) {
    return Array.from({ length: count }, (_, index) => ({
      id: `variant000000${index}`,
      title: `${RECIPE_TITLE} (${index + 1})`,
      versionLabel: `variante-${index + 1}`,
      href: `/recipe/variant000000${index}`,
    }));
  }

  it("variantes existantes : 3 fiches puis compteur, dans la vue formulaire", () => {
    const { target } = mountModal({ existingVariants: variants(4) });

    const alert = target.querySelector<HTMLElement>(
      '[data-role="existing-variants"]',
    );
    if (!alert) throw new Error("Alerte variantes introuvable");

    const links = alert.querySelectorAll("a");
    expect(links).toHaveLength(3);
    expect(links[0]?.getAttribute("href")).toBe("/recipe/variant0000000");
    expect(text(alert)).toContain("+1 autres");
  });

  it("variantes existantes : alerte absente sans variante", () => {
    const { target } = mountModal({ existingVariants: [] });

    expect(target.querySelector('[data-role="existing-variants"]')).toBeNull();
  });

  it("propriétaire : avertissement seulement pour « corriger » sur sa recette", () => {
    const { target } = mountModal({
      sourceOwnedByCurrentUser: true,
      editSourceHref: "/recipe/source000000001/edit",
    });

    expect(target.querySelector('[data-role="owner-warning"]')).toBeNull();

    radio(target, "adapter").click();
    flushSync();
    expect(target.querySelector('[data-role="owner-warning"]')).toBeNull();

    radio(target, "corriger").click();
    flushSync();

    const warning = target.querySelector<HTMLElement>(
      '[data-role="owner-warning"]',
    );
    if (!warning) throw new Error("Avertissement propriétaire introuvable");
    expect(text(warning)).toContain("C'est votre recette.");
    expect(warning.querySelector("a")?.getAttribute("href")).toBe(
      "/recipe/source000000001/edit",
    );
    // Non bloquant : le primaire reste actif.
    expect(confirmButton(target).disabled).toBe(false);
  });

  it("propriétaire : pas d'avertissement sur la recette d'un autre", () => {
    const { target } = mountModal({ sourceOwnedByCurrentUser: false });

    radio(target, "corriger").click();
    flushSync();

    expect(target.querySelector('[data-role="owner-warning"]')).toBeNull();
  });
});

describe("ForkReasonModal — version existante", () => {
  it("remplace le formulaire, garde la priorité et émet la réutilisation", () => {
    const { target, onConfirm } = mountModal({
      existingFork: {
        id: "fork0000000001",
        title: "Blanquette de veau (événement)",
        versionLabel: "v2-ev-Fête du village",
      },
      existingForkHref: "/recipe/fork0000000001?event=event0000001",
      existingVariants: [
        {
          id: "variant0000001",
          title: "Blanquette végétarienne",
          versionLabel: "végétarienne",
          href: "/recipe/variant0000001",
        },
      ],
    });

    expect(target.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(target.querySelector('[data-role="existing-variants"]')).toBeNull();
    expect(target.textContent).toContain("v2-ev-Fête du village");

    getByText(target, "button", "Utiliser cette version").click();
    flushSync();

    expect(onConfirm).toHaveBeenCalledWith({
      mode: "reuse",
      forkId: "fork0000000001",
    });
  });
});
