/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielForm — les gestes de réparation et les contrats du formulaire
 * (granularité des dommages, docs/svelte-app-testing.md pour l'approche).
 *
 * Seam : vrai composant monté en happy-dom + vrai store (harness stub-pb +
 * fake-indexeddb). On épingle les contrats de données portés par l'UI :
 *  - les gestes n'apparaissent qu'en édition et si repairQuantity > 0
 *  - après un geste, le formulaire est resynchronisé sur la vérité du
 *    store : « Enregistrer » soumet l'état post-geste, jamais celui
 *    d'ouverture (sinon la réforme serait silencieusement annulée)
 *  - la garde du geste (n entier, 1 ≤ n ≤ repairQuantity) désactive
 *    les boutons
 *  - le rebut (quantity 0) est valide en édition seulement
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "testuser12345678",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync } from "svelte";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeMaterielRecord,
  TEST_MATERIEL_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import MaterielForm from "../MaterielForm.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";

interface InitialValues {
  id: string;
  name: string;
  description: string | null;
  type: "other" | null;
  quantity: number;
  repairQuantity: number;
  location: string | null;
  shareableWith: string[] | null;
  catalogRef: string | null;
}

function makeInitialValues(
  overrides: Partial<InitialValues> = {},
): InitialValues {
  return {
    id: TEST_MATERIEL_ID,
    name: "Gastro 1/1",
    description: null,
    type: "other",
    quantity: 5,
    repairQuantity: 3,
    location: null,
    shareableWith: null,
    catalogRef: null,
    ...overrides,
  };
}

/**
 * L'input quantité principale (celui sans aria-label du geste).
 */
function quantityInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[type="number"]:not([aria-label])',
  );
  if (!input) throw new Error("Input quantité introuvable");
  return input;
}

function gestureInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    '[aria-label="Quantité concernée par le geste"]',
  );
  if (!input) throw new Error("Input du geste introuvable");
  return input;
}

async function seedAndInitialize(repairQuantity: number, quantity: number) {
  currentFakePb().seed("materiel", [
    makeMaterielRecord({ quantity, repairQuantity }),
  ]);
  currentFakePb().seed("materiel_loan", []);
  await materielStore.initialize();
  await waitForTick(5);
}

/** État neuf : transport, spies, store et Dexie remis à zéro. */
async function resetMaterielState() {
  currentFakePb().reset();
  vi.restoreAllMocks();
  await materielStore.destroy();
  await clearDexie();
}

describe("MaterielForm — gestes de réparation", () => {
  beforeEach(resetMaterielState);

  afterEach(() => cleanupSvelte());

  it("affiche les gestes seulement en édition avec repairQuantity > 0", async () => {
    await seedAndInitialize(3, 5);
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues(),
    });
    expect(getByText(target, "button", "Réformer")).toBeTruthy();

    const withoutRepair = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues({ repairQuantity: 0 }),
    });
    expect(queryByText(withoutRepair, "button", "Réformer")).toBeNull();
  });

  it("la réforme resynchronise le formulaire : « Enregistrer » soumet l'état post-geste", async () => {
    await seedAndInitialize(3, 5);
    const submitted: Array<{ quantity: number }> = [];
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues(),
      onSubmit: (data: { quantity: number }) => submitted.push(data),
    });

    // Réformer 1 exemplaire (valeur par défaut du geste)
    getByText(target, "button", "Réformer").click();
    await waitForCondition(
      () => quantityInput(target).value === "4",
      "le formulaire se resync après la réforme",
      100,
      flushSync,
    );
    // Le snapshot suit le store : quantité 4, plus que 2 en réparation
    expect(quantityInput(target).value).toBe("4");
    expect(gestureInput(target).max).toBe("2");

    // « Enregistrer » sans toucher aux champs : la quantité réformée
    // n'est PAS restaurée (le décrément de réforme est définitif)
    getByText(target, "button", "Enregistrer").click();
    expect(submitted).toHaveLength(1);
    expect(submitted[0].quantity).toBe(4);
  });

  it("la remise en service redescend repairQuantity sans toucher la quantité", async () => {
    await seedAndInitialize(3, 5);
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues(),
    });

    getByText(target, "button", "Remettre en service").click();
    await waitForCondition(
      () => gestureInput(target).max === "2",
      "repairQuantity redescend après la remise en service",
      100,
      flushSync,
    );
    expect(quantityInput(target).value).toBe("5");
  });

  it("garde du geste : bornes inclusives, hors bornes désactivé", async () => {
    await seedAndInitialize(3, 5);
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues(),
    });
    const reformer = getByText(
      target,
      "button",
      "Réformer",
    ) as HTMLButtonElement;

    // Borne haute inclusive : n = repairQuantity reste valide
    setInputValue(gestureInput(target), "3");
    expect(reformer.disabled).toBe(false);

    // Dépassement : désactivé
    setInputValue(gestureInput(target), "4");
    expect(reformer.disabled).toBe(true);

    // Borne basse : n = 0 invalide (le geste commence à 1)
    setInputValue(gestureInput(target), "0");
    expect(reformer.disabled).toBe(true);

    // Valeur valide : réactivé
    setInputValue(gestureInput(target), "2");
    expect(reformer.disabled).toBe(false);
  });
});

describe("MaterielForm — type et suggestions", () => {
  beforeEach(resetMaterielState);

  afterEach(() => cleanupSvelte());

  it("le type choisi dans le groupe part dans le payload", () => {
    const submitted: Array<{ type: string | null }> = [];
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues({ type: "other" }),
      onSubmit: (data: { type: string | null }) => submitted.push(data),
    });

    // Le groupe propose le set complet des options de type.
    for (const label of [
      "Électronique",
      "Ustensile",
      "Outils",
      "Vaisselle",
      "Matériel de Cuisine",
      "Gaz",
      "Hygiène",
      "Autre",
    ]) {
      expect(getByText(target, "button", label)).toBeTruthy();
    }

    getByText(target, "button", "Électronique").click();
    flushSync();

    getByText(target, "button", "Enregistrer").click();
    expect(submitted).toHaveLength(1);
    expect(submitted[0].type).toBe("electronic");
  });

  it("les suggestions de lieu sont plafonnées et la sélection alimente le champ", () => {
    const locations = Array.from(
      { length: 20 },
      (_, index) => `Lieu ${String(index + 1).padStart(2, "0")}`,
    );
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues({ location: null }),
      availableLocations: locations,
    });

    const chip = (label: string) =>
      Array.from(target.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.trim() === label,
      );

    expect(chip("Lieu 01")).toBeTruthy();
    expect(chip("Lieu 15")).toBeTruthy();
    // Défaut `maxSuggestions = 15` : au-delà, la puce n'est pas rendue.
    expect(chip("Lieu 16")).toBeUndefined();

    chip("Lieu 03")!.click();
    flushSync();

    const location = target.querySelector<HTMLInputElement>(
      'input[placeholder="Où c\'est stocké"]',
    );
    if (!location) throw new Error("Champ lieu introuvable");
    expect(location.value).toBe("Lieu 03");
  });
});

describe("MaterielForm — garde de soumission", () => {
  beforeEach(resetMaterielState);

  afterEach(() => cleanupSvelte());

  it("pendant l'envoi : champs et boutons désactivés, second clic sans re-soumission", async () => {
    // L'envoi reste en vol tant que la promesse différée n'est pas résolue.
    let resolveSubmit!: () => void;
    const pending = new Promise<void>((resolve) => (resolveSubmit = resolve));
    const submitted: unknown[] = [];
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues(),
      onSubmit: (data: unknown) => {
        submitted.push(data);
        return pending;
      },
    });

    const save = getByText(
      target,
      "button",
      "Enregistrer",
    ) as HTMLButtonElement;
    save.click();
    flushSync();

    // Le callback part avant le premier await : l'envoi est bien déclenché.
    expect(submitted).toHaveLength(1);
    // Pendant l'attente, le formulaire se verrouille.
    expect(save.disabled).toBe(true);
    expect(quantityInput(target).disabled).toBe(true);
    expect(
      (getByText(target, "button", "Annuler") as HTMLButtonElement).disabled,
    ).toBe(true);

    // Non-réentrance : la garde doit tenir même si le DOM n'a pas encore
    // répercuté le disabled (fenêtre avant re-rendu). On retire l'attribut
    // pour que happy-dom délivre réellement le clic.
    save.removeAttribute("disabled");
    save.click();
    flushSync();
    expect(submitted).toHaveLength(1);

    resolveSubmit();
    await waitForCondition(
      () => !save.disabled && !quantityInput(target).disabled,
      "le formulaire se réactive après la résolution",
      100,
      flushSync,
    );
  });
});

describe("MaterielForm — rebut et validation", () => {
  beforeEach(resetMaterielState);

  afterEach(() => cleanupSvelte());

  it("quantité 0 valide en édition (rebut re-sauvable)", async () => {
    await seedAndInitialize(0, 0);
    const submitted: Array<{ quantity: number }> = [];
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues({ quantity: 0, repairQuantity: 0 }),
      onSubmit: (data: { quantity: number }) => submitted.push(data),
    });

    const save = getByText(
      target,
      "button",
      "Enregistrer",
    ) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    save.click();
    expect(submitted).toHaveLength(1);
    expect(submitted[0].quantity).toBe(0);
  });
});

describe("MaterielForm — rattachement au catalogue (édition)", () => {
  beforeEach(resetMaterielState);

  afterEach(() => cleanupSvelte());

  it("le détachement confirmé écrit catalogRef vide et masque le badge", async () => {
    await seedAndInitialize(0, 5);
    const updateSpy = vi.spyOn(materielStore, "updateMateriel");
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues({ catalogRef: "gastro-1-1" }),
    });

    expect(target.textContent).toContain("Catalogue : Gastro 1/1");
    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Retirer le rattachement"]',
      )!
      .click();
    flushSync();

    getByText(target, "button", "Retirer le rattachement").click();
    await waitForCondition(
      () => !target.textContent?.includes("Catalogue : Gastro 1/1"),
      "le badge disparaît après le détachement confirmé",
      100,
      flushSync,
    );
    expect(updateSpy).toHaveBeenCalledWith(TEST_MATERIEL_ID, {
      catalogRef: "",
    });
  });

  it("sans rattachement, aucun badge n'est rendu", () => {
    const target = mountSvelte(MaterielForm, {
      initialValues: makeInitialValues({ catalogRef: null }),
    });
    expect(
      target.querySelector('button[aria-label="Retirer le rattachement"]'),
    ).toBeNull();
    // L'aide au rebut reste visible : elle est le contrat d'édition.
    expect(target.textContent).toContain("0 = au rebut");
  });
});
