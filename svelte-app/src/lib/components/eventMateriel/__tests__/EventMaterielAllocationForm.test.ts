/**
 * @vitest-environment happy-dom
 */

/**
 * EventMaterielAllocationForm — le formulaire d'apport d'une allocation
 * (docs/svelte-app-testing.md). Il ne connaît ni le besoin ni le store : il valide la
 * quantité et la source (qui/où toujours requis — une allocation est
 * toujours à vérifier ou confirmée) et remonte le payload.
 *
 * Comportement épinglé : dépasser la quantité à trouver est un simple
 * avertissement affiché, PAS une erreur bloquante — plusieurs apports
 * peuvent excéder le besoin (surenchère volontaire), le composant
 * n'arbitre pas.
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { toastStub } from "$lib/test/toast-stub";
import EventMaterielAllocationForm from "../EventMaterielAllocationForm.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";

function quantityInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>('input[type="number"]');
  if (!input) throw new Error("Champ quantité introuvable");
  return input;
}

function whoInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[placeholder="Personne responsable"]',
  );
  if (!input) throw new Error("Champ qui introuvable");
  return input;
}

function missingButton(target: HTMLElement): HTMLButtonElement | null {
  return target.querySelector<HTMLButtonElement>(
    'button[aria-label^="Utiliser la quantité manquante"]',
  );
}

function statusSelect(target: HTMLElement): HTMLSelectElement {
  const select = [...target.querySelectorAll("select")].find((s) =>
    s.textContent?.includes("À vérifier"),
  );
  if (!select) throw new Error("Select statut introuvable");
  return select;
}

function mountAllocationForm(props: Partial<Record<string, unknown>> = {}): {
  target: HTMLElement;
  onSubmit: ReturnType<typeof vi.fn>;
} {
  const onSubmit = vi.fn(async () => {});
  const target = mountSvelte(EventMaterielAllocationForm, {
    remainingQuantity: 5,
    confirmedQuantity: 2,
    toCheckQuantity: 1,
    whereSuggestions: ["Cuisine", "Réserve"],
    onSubmit,
    onCancel: () => {},
    ...props,
  });
  return { target, onSubmit };
}

describe("EventMaterielAllocationForm — validation et payload", () => {
  afterEach(() => cleanupSvelte());

  /**
   * Canal composant : dispatch direct du submit. Mesuré en jsdom 30 :
   * `requestSubmit` applique les contraintes HTML (`min="1"` bloquerait
   * la quantité 0 avant le handler) — la validation du composant est le
   * second rideau, testé par ce canal.
   */
  function submitJs(target: HTMLElement): void {
    target
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    flushSync();
  }

  it("état initial : quantité 0, statut « à vérifier », badges manque/vérifier/Ok", () => {
    const { target } = mountAllocationForm();
    expect(quantityInput(target).value).toBe("0");
    expect(statusSelect(target).value).toBe("to_check");
    expect(target.textContent).toContain("Manque: 5");
    expect(target.textContent).toContain("vérifier: 1");
    expect(target.textContent).toContain("Ok: 2");
  });

  it("autocomplete Où : les lieux proposés alimentent le datalist du champ", () => {
    const { target } = mountAllocationForm();
    const input = target.querySelector<HTMLInputElement>(
      'input[placeholder="Lieu de stockage"]',
    )!;
    const datalist = target.querySelector("datalist");
    expect(datalist).not.toBeNull();
    expect(input.getAttribute("list")).toBe(datalist!.id);
    expect(
      [...datalist!.querySelectorAll("option")].map((o) => o.value),
    ).toEqual(["Cuisine", "Réserve"]);
  });

  it("bouton « +manquant » : le clic affecte la quantité manquante sans soumettre, puis se désactive", async () => {
    const { target, onSubmit } = mountAllocationForm();
    const button = missingButton(target);
    expect(button).not.toBeNull();
    expect(button!.disabled).toBe(false);

    button!.click();
    flushSync();

    expect(quantityInput(target).value).toBe("5");
    expect(onSubmit).not.toHaveBeenCalled();
    // Déjà appliqué : plus d'action possible tant que la valeur ne bouge pas.
    expect(missingButton(target)!.disabled).toBe(true);

    // Saisie différente (apport partiel) : le retour au manquant redevient possible.
    setInputValue(quantityInput(target), "2");
    expect(missingButton(target)!.disabled).toBe(false);
  });

  it("manquant nul : pas de bouton, badge Ok seul, quantité initiale 0", () => {
    const { target } = mountAllocationForm({
      remainingQuantity: 0,
      confirmedQuantity: 8,
      toCheckQuantity: 0,
    });
    expect(missingButton(target)).toBeNull();
    expect(target.textContent).toContain("Ok: 8");
    expect(target.textContent).not.toContain("Manque:");
    expect(quantityInput(target).value).toBe("0");
  });

  it("submit sans source : bloqué avec le toast « qui apporte ou d'où il vient »", async () => {
    const { target, onSubmit } = mountAllocationForm();
    // Quantité rendue valide via le bouton manquant : seule la source manque.
    missingButton(target)!.click();
    flushSync();
    target.querySelector("form")!.requestSubmit();
    flushSync();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(toastStub.error).toHaveBeenCalledWith(
      "Indiquez qui apporte le matériel ou d'où il vient.",
    );
  });

  it("avec qui : le payload remonte (source trimmée, notes vides → undefined)", async () => {
    const { target, onSubmit } = mountAllocationForm();
    setInputValue(quantityInput(target), "1");
    setInputValue(whoInput(target), " Jean ");
    target.querySelector("form")!.requestSubmit();
    flushSync();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      quantity: 1,
      status: "to_check",
      who: "Jean",
      where: "",
      notes: undefined,
    });
  });

  it("ouverture sans modification : quantité 0, submit bloqué « La quantité doit être ≥ 1. »", async () => {
    const { target, onSubmit } = mountAllocationForm();
    setInputValue(whoInput(target), "Jean");
    submitJs(target);

    expect(onSubmit).not.toHaveBeenCalled();
    expect(toastStub.error).toHaveBeenCalledWith("La quantité doit être ≥ 1.");
  });

  it("dépasser la quantité manquante est un avertissement affiché, pas une garde — le submit passe", async () => {
    const { target, onSubmit } = mountAllocationForm();
    setInputValue(quantityInput(target), "6");
    setInputValue(whoInput(target), "Jean");

    // L'avertissement est visible dans le rendu
    expect(target.textContent).toContain("Dépasse la quantité à trouver (5)");

    target.querySelector("form")!.requestSubmit();
    flushSync();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].quantity).toBe(6);
  });

  it("presetStatus positionne le statut initial (ouverture par le badge « Ok »)", () => {
    const { target } = mountAllocationForm({ presetStatus: "confirmed" });
    expect(statusSelect(target).value).toBe("confirmed");
  });

  it("sans defaultWho : le champ « Qui ? » reste vide", () => {
    const { target } = mountAllocationForm();
    expect(whoInput(target).value).toBe("");
  });

  it("defaultWho préremplit « Qui ? » et, quantité via le bouton manquant, le submit passe", async () => {
    const { target, onSubmit } = mountAllocationForm({ defaultWho: "Jean" });
    expect(whoInput(target).value).toBe("Jean");

    missingButton(target)!.click();
    flushSync();
    target.querySelector("form")!.requestSubmit();
    flushSync();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].who).toBe("Jean");
  });
});

describe("EventMaterielAllocationForm — badges de disponibilité des sources", () => {
  afterEach(() => cleanupSvelte());

  function availability(
    overrides: Partial<Record<string, unknown>> = {},
  ): Record<string, unknown> {
    return {
      teamId: "team-a",
      teamName: "Alpha",
      availableForPeriod: 3,
      totalQty: 8,
      dispoRelative: 3,
      reservedBaseline: 0,
      ...overrides,
    };
  }

  function badgeSpan(target: HTMLElement, text: string): HTMLElement {
    const span = [...target.querySelectorAll<HTMLElement>("span.badge")].find(
      (el) => el.textContent?.includes(text),
    );
    if (!span) throw new Error(`Badge « ${text} » introuvable`);
    return span;
  }

  it("badges rendus depuis la prop : info si dispo, neutral sinon, nom tronqué à 8", () => {
    const { target } = mountAllocationForm({
      teamAvailabilities: [
        availability({ teamName: "Alphabet Team" }),
        availability({
          teamId: "team-b",
          teamName: "Beta",
          availableForPeriod: 0,
          totalQty: 6,
          dispoRelative: 0,
        }),
      ],
    });

    expect(badgeSpan(target, "Alphabet : 3/8").className).toContain(
      "badge-info",
    );
    expect(badgeSpan(target, "Beta : 0/6").className).toContain(
      "badge-neutral",
    );
    // Les badges de couverture actuels restent rendus à côté des sources.
    expect(target.textContent).toContain("Manque: 5");
    expect(target.textContent).toContain("Ok: 2");
  });

  it("baseline > 0 : badge success, le badge de disponibilité de la source est masqué", () => {
    const { target } = mountAllocationForm({
      teamAvailabilities: [
        availability({
          availableForPeriod: 0,
          dispoRelative: 2,
          reservedBaseline: 2,
        }),
      ],
    });

    expect(badgeSpan(target, "Alpha: 2").className).toContain("badge-success");
    expect(target.textContent).not.toContain("Alpha : 2/8");
  });

  it("« Réserver chez {team} » émet le teamId sans soumettre l'allocation", () => {
    const onReserveTeam = vi.fn();
    const { target, onSubmit } = mountAllocationForm({
      teamAvailabilities: [availability()],
      onReserveTeam,
    });

    const button = [
      ...target.querySelectorAll<HTMLButtonElement>("button"),
    ].find((el) => el.textContent?.includes("Réserver chez Alpha"));
    expect(button).toBeTruthy();
    button!.click();
    flushSync();

    expect(onReserveTeam).toHaveBeenCalledTimes(1);
    expect(onReserveTeam).toHaveBeenCalledWith("team-a");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sans callback : aucun bouton de réservation, badges de couverture seuls", () => {
    const { target } = mountAllocationForm({
      teamAvailabilities: [availability()],
    });

    expect(target.textContent).not.toContain("Réserver chez");
    expect(target.textContent).toContain("Manque: 5");
    expect(target.textContent).toContain("Alpha : 3/8");
  });

  it("sans prop teamAvailabilities : rendu actuel inchangé, aucun bouton de réservation", () => {
    const onReserveTeam = vi.fn();
    const { target } = mountAllocationForm({ onReserveTeam });

    expect(target.textContent).not.toContain("Réserver chez");
    expect(target.textContent).toContain("Manque: 5");
    expect(target.textContent).toContain("vérifier: 1");
    expect(target.textContent).toContain("Ok: 2");
    expect(onReserveTeam).not.toHaveBeenCalled();
  });
});
