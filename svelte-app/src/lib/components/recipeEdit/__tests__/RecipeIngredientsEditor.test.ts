/**
 * @vitest-environment happy-dom
 */

/**
 * RecipeIngredientsEditor — l'ajout d'ingrédients à une recette (docs/svelte-app-testing.md, W/L).
 *
 * Seam : vrai composant + vrai recipeDataStore + stub-pb + fake-indexeddb.
 * L'effet de montage appelle `initialize()` si besoin — l'initPromise du
 * singleton est collante, le store est donc initialisé UNE fois par fichier
 * (test 1 l'épingle) et les tests suivants re-seedent la table Dexie
 * directement : le bridge liveQuery répercute le catalogue dans le store.
 *
 * Contrats épinglés :
 *  - le montage initialise le catalogue (chargement → recherche disponible)
 *  - la recherche fuzzy filtre, la sélection ouvre la modale d'ajout (quantité,
 *    unité, note) ; la validation insère la ligne RecipeIngredient (ref, nom,
 *    type, allergènes depuis le catalogue), referme le menu et rend le focus
 *    à la recherche vidée
 *  - la sélection au clavier (↓ puis Entrée) ouvre la même modale ; l'Entrée
 *    d'ouverture ne valide pas, Entrée dans la quantité valide même à 0
 *  - Échap / Annuler n'insèrent rien, gardent la saisie et rendent le focus
 *  - « unité » et « au goût » affichent un micro-conseil dans la modale
 *  - les lignes sont groupées par type et retirables
 *  - toute quantité non strictement positive signale le champ (input-warning)
 *  - la note est repliée derrière un bouton, visible quand elle existe, éditable
 *  - une note au plafond (54) ou au-delà signale qu'il faut passer par la préparation
 *  - « aucun résultat » propose de créer un ingrédient (prérempli du mot saisi)
 *  - disabled verrouille la recherche
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

// La modale de création enfant passe par ModalContainer → GlobalState
vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "test-user",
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
import { toastStub } from "$lib/test/toast-stub";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { db } from "$lib/db-sync/pb-sync";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeIngredientRecord,
  TEST_INGREDIENT_REF,
} from "$lib/stores/__tests__/harness/fixtures";
import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
import type { RecipeIngredient } from "$lib/types/recipes.types";
import RecipeIngredientsEditor from "../RecipeIngredientsEditor.svelte";
import { modalDialog, pressEscape } from "$lib/test/__tests__/modal-harness";
import { bindableProps } from "$lib/test/bindable-props.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
  getByText,
} from "$lib/test/mount-svelte";

const EAU_REF = TEST_INGREDIENT_REF;
const FARINE_REF = "f4rine0000000";

function seedCatalogue(): void {
  currentFakePb().reset();
  currentFakePb().seed("ingredients", [
    makeIngredientRecord({
      ref: EAU_REF,
      name: "Eau de source",
      type: "autres",
    }),
    makeIngredientRecord({
      id: "t12ingred002",
      ref: FARINE_REF,
      name: "Farine T55",
      type: "sec",
    }),
  ]);
}

/** Ligne RecipeIngredient telle que portée par recipes.ingredients. */
function makeRow(name: string, ref: string, type: string): RecipeIngredient {
  return {
    ref,
    name,
    originalQuantity: 0,
    originalUnit: "gr.",
    normalizedQuantity: 0,
    normalizedUnit: "gr.",
    comment: "",
    allergens: [],
    type,
  };
}

interface MountOptions {
  ingredients?: RecipeIngredient[];
  disabled?: boolean;
}

function mountEditor(options: MountOptions = {}) {
  const holder = bindableProps({
    ingredients: options.ingredients ?? [],
    disabled: options.disabled ?? false,
  }) as unknown as {
    ingredients: RecipeIngredient[];
    disabled: boolean;
  };
  const target = mountSvelte(RecipeIngredientsEditor, holder as never);
  return { target, holder };
}

function searchInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[role="combobox"]',
  );
  if (!input) throw new Error("Champ de recherche introuvable");
  return input;
}

function optionsList(target: HTMLElement): HTMLElement[] {
  return Array.from(target.querySelectorAll('[role="option"]'));
}

function dialogOf(target: HTMLElement, description: string): HTMLElement {
  const dialog = modalDialog(target);
  if (!dialog) throw new Error(`Modale d'ajout attendue : ${description}`);
  return dialog;
}

function dialogQuantityInput(dialog: HTMLElement): HTMLInputElement {
  const input = dialog.querySelector<HTMLInputElement>('input[type="number"]');
  if (!input) throw new Error("Champ quantité de la modale introuvable");
  return input;
}

function dialogUnitSelect(dialog: HTMLElement): HTMLSelectElement {
  const select = dialog.querySelector<HTMLSelectElement>("select");
  if (!select) throw new Error("Sélecteur d'unité de la modale introuvable");
  return select;
}

function dialogNoteInput(dialog: HTMLElement): HTMLInputElement {
  const input = dialog.querySelector<HTMLInputElement>(
    'input[placeholder="Ex: pour la sauce..."]',
  );
  if (!input) throw new Error("Champ note de la modale introuvable");
  return input;
}

/** Saisit une recherche, sélectionne le résultat unique et rend la modale. */
async function openQuantityModalFor(
  target: HTMLElement,
  query: string,
): Promise<HTMLElement> {
  setInputValue(searchInput(target), query);
  await waitForCondition(
    () => optionsList(target).length === 1,
    `la recherche filtre sur « ${query} »`,
    100,
    flushSync,
  );
  optionsList(target)[0].click();
  flushSync();
  return dialogOf(target, `sélection de ${query}`);
}

beforeEach(async () => {
  vi.restoreAllMocks();
  toastStub.reset();
  seedCatalogue();
  await clearDexie();
});
afterEach(() => cleanupSvelte());

describe("RecipeIngredientsEditor — initialisation du catalogue", () => {
  it("le montage initialise le store puis propose le catalogue au chevron", async () => {
    const { target } = mountEditor();
    expect(recipeDataStore.isInitialized).toBe(false);

    // Effet d'init : loading puis catalogue chargé depuis le serveur factice
    await waitForCondition(
      () => recipeDataStore.isInitialized,
      "le catalogue s'initialise au montage",
      100,
      flushSync,
    );

    const chevron = getByTextAttribute(
      target,
      "button",
      "aria-label",
      "Ouvrir le menu",
    );
    chevron.click();
    flushSync();

    await waitForCondition(
      () => optionsList(target).length === 2,
      "le menu déroulant liste le catalogue",
      100,
      flushSync,
    );
    expect(target.textContent).toContain("Eau de source");
    expect(target.textContent).toContain("Farine T55");
  });
});

describe("RecipeIngredientsEditor — ajout par recherche", () => {
  it("la recherche fuzzy filtre ; la sélection crée la ligne depuis le catalogue", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        ref: EAU_REF,
        name: "Eau de source",
        type: "autres",
      }),
      makeIngredientRecord({
        id: "t12ingred002",
        ref: FARINE_REF,
        name: "Farine T55",
        type: "sec",
      }),
    ]);
    const { target, holder } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.count >= 2,
      "le catalogue est répliqué dans le store",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "Eau");
    await waitForCondition(
      () => optionsList(target).length === 1,
      "la recherche filtre sur « Eau »",
      100,
      flushSync,
    );

    // Le badge de type accompagne le nom dans le résultat : sans lui, un
    // consommable et un aliment sont indiscernables à la sélection.
    expect(optionsList(target)[0].textContent).toContain("Autres");

    optionsList(target)[0].click();
    flushSync();

    // La sélection n'insère plus directement : elle ouvre la modale d'ajout
    expect(holder.ingredients).toHaveLength(0);
    const dialog = dialogOf(target, "sélection d'Eau de source");
    expect(dialog.textContent).toContain("Eau de source");
    const quantity = dialogQuantityInput(dialog);
    expect(document.activeElement).toBe(quantity);

    setInputValue(quantity, "250");
    setInputValue(dialogNoteInput(dialog), "pour la sauce");
    getByText(dialog, "button", "Ajouter").click();
    flushSync();

    expect(holder.ingredients).toHaveLength(1);
    expect(holder.ingredients[0].ref).toBe(EAU_REF);
    expect(holder.ingredients[0].name).toBe("Eau de source");
    expect(holder.ingredients[0].originalQuantity).toBe(250);
    expect(holder.ingredients[0].originalUnit).toBe("gr.");
    expect(holder.ingredients[0].comment).toBe("pour la sauce");
    expect(toastStub.success).toHaveBeenCalled();
    // La modale se referme, le menu aussi, et la recherche est vidée
    expect(modalDialog(target)).toBeNull();
    expect(optionsList(target)).toHaveLength(0);
    expect(searchInput(target).value).toBe("");
    expect(document.activeElement).toBe(searchInput(target));
  });

  it("la sélection au clavier (↓ puis Entrée) ouvre la modale ; l'Entrée suivante valide à quantité 0", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        ref: EAU_REF,
        name: "Eau de source",
        type: "autres",
      }),
    ]);
    const { target, holder } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.count >= 1,
      "le catalogue est répliqué dans le store",
      100,
      flushSync,
    );

    const input = searchInput(target);
    setInputValue(input, "Eau");
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    flushSync();

    // L'Entrée qui a ouvert la modale ne l'a pas validée
    expect(holder.ingredients).toHaveLength(0);
    const dialog = dialogOf(target, "sélection clavier");
    const quantity = dialogQuantityInput(dialog);
    expect(document.activeElement).toBe(quantity);

    quantity.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    flushSync();

    expect(holder.ingredients).toHaveLength(1);
    expect(holder.ingredients[0].ref).toBe(EAU_REF);
    expect(holder.ingredients[0].originalQuantity).toBe(0);
    expect(modalDialog(target)).toBeNull();
    expect(document.activeElement).toBe(searchInput(target));
  });

  it("au deuxième ajout, la quantité 0 est focalisée et sélectionnée", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        ref: EAU_REF,
        name: "Eau de source",
        type: "autres",
      }),
      makeIngredientRecord({
        id: "t12ingred002",
        ref: FARINE_REF,
        name: "Farine T55",
        type: "sec",
      }),
    ]);
    const { target, holder } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.count >= 2,
      "le catalogue est répliqué dans le store",
      100,
      flushSync,
    );

    const firstDialog = await openQuantityModalFor(target, "Eau");
    dialogQuantityInput(firstDialog).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    flushSync();
    expect(holder.ingredients).toHaveLength(1);

    // Le DOM simulé n'expose pas de sélection sur input[type=number] : on
    // vérifie que select() est bien appelé sur le champ du deuxième ajout.
    const selectSpy = vi.spyOn(HTMLInputElement.prototype, "select");
    const secondDialog = await openQuantityModalFor(target, "Farine");
    const quantity = dialogQuantityInput(secondDialog);
    expect(quantity.value).toBe("0");
    expect(document.activeElement).toBe(quantity);
    expect(selectSpy.mock.contexts).toContain(quantity);
  });

  it("la quantité refuse les lettres à la frappe et nettoie le collage", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        ref: EAU_REF,
        name: "Eau de source",
        type: "autres",
      }),
    ]);
    const { target } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.count >= 1,
      "le catalogue est répliqué dans le store",
      100,
      flushSync,
    );

    const dialog = await openQuantityModalFor(target, "Eau");
    const quantity = dialogQuantityInput(dialog);

    const letter = new KeyboardEvent("keydown", {
      key: "a",
      bubbles: true,
      cancelable: true,
    });
    expect(quantity.dispatchEvent(letter)).toBe(false);

    const exponent = new KeyboardEvent("keydown", {
      key: "e",
      bubbles: true,
      cancelable: true,
    });
    expect(quantity.dispatchEvent(exponent)).toBe(false);

    const digit = new KeyboardEvent("keydown", {
      key: "5",
      bubbles: true,
      cancelable: true,
    });
    expect(quantity.dispatchEvent(digit)).toBe(true);

    const paste = new Event("paste", {
      bubbles: true,
      cancelable: true,
    }) as ClipboardEvent;
    Object.defineProperty(paste, "clipboardData", {
      value: { getData: () => "1,5 kg" },
    });
    quantity.dispatchEvent(paste);
    flushSync();
    expect(quantity.value).toBe("1.5");
  });

  it("Échap annule sans insérer, garde la saisie et rouvre le menu filtré", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        ref: EAU_REF,
        name: "Eau de source",
        type: "autres",
      }),
    ]);
    const { target, holder } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.count >= 1,
      "le catalogue est répliqué dans le store",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "Eau");
    await waitForCondition(
      () => optionsList(target).length === 1,
      "la recherche filtre sur « Eau »",
      100,
      flushSync,
    );
    optionsList(target)[0].click();
    flushSync();
    const dialog = dialogOf(target, "sélection d'Eau de source");
    setInputValue(dialogQuantityInput(dialog), "200");

    pressEscape();

    expect(holder.ingredients).toHaveLength(0);
    expect(modalDialog(target)).toBeNull();
    expect(searchInput(target).value).toBe("Eau");
    expect(document.activeElement).toBe(searchInput(target));
    expect(optionsList(target)).toHaveLength(1);
  });

  it("le bouton Annuler referme sans insérer et rend le focus à la recherche", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        ref: EAU_REF,
        name: "Eau de source",
        type: "autres",
      }),
    ]);
    const { target, holder } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.count >= 1,
      "le catalogue est répliqué dans le store",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "Eau");
    await waitForCondition(
      () => optionsList(target).length === 1,
      "la recherche filtre sur « Eau »",
      100,
      flushSync,
    );
    optionsList(target)[0].click();
    flushSync();
    const dialog = dialogOf(target, "sélection d'Eau de source");
    expect(dialogQuantityInput(dialog).value).toBe("0");

    getByText(dialog, "button", "Annuler").click();
    flushSync();

    expect(holder.ingredients).toHaveLength(0);
    expect(modalDialog(target)).toBeNull();
    expect(searchInput(target).value).toBe("Eau");
    expect(document.activeElement).toBe(searchInput(target));
  });

  it("unité imprécise : micro-conseil à la sélection, « au goût » force la quantité à 1", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        ref: EAU_REF,
        name: "Eau de source",
        type: "autres",
      }),
    ]);
    const { target } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.count >= 1,
      "le catalogue est répliqué dans le store",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "Eau");
    await waitForCondition(
      () => optionsList(target).length === 1,
      "la recherche filtre sur « Eau »",
      100,
      flushSync,
    );
    optionsList(target)[0].click();
    flushSync();
    const dialog = dialogOf(target, "sélection d'Eau de source");
    const select = dialogUnitSelect(dialog);

    // Aucun conseil pour une unité chiffrable
    expect(dialog.textContent).not.toContain("Unité imprécise");

    setSelectValue(select, "unité");
    expect(dialog.textContent).toContain("Unité imprécise");

    setSelectValue(select, "au goût");
    expect(dialog.textContent).toContain("Au goût : ligne non chiffrée");
    const quantity = dialogQuantityInput(dialog);
    expect(quantity.value).toBe("1");
    expect(quantity.disabled).toBe(true);

    setSelectValue(select, "c. à soupe");
    expect(dialog.textContent).not.toContain("Unité imprécise");
    expect(dialog.textContent).not.toContain("ligne non chiffrée");
    setInputValue(quantity, "2");
    expect(dialog.textContent).toContain("≈ 30 ml");
  });
});

describe("RecipeIngredientsEditor — prévention des doublons", () => {
  it("« choux fleur » propose Chou-fleur et la sélection l'ajoute", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        id: "t12choufleur001",
        ref: "choufleur001",
        name: "Chou-fleur",
        type: "legumes",
      }),
    ]);
    const { target, holder } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.ingredients.some((i) => i.name === "Chou-fleur"),
      "Chou-fleur est répliqué dans le store",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "choux fleur");
    await waitForCondition(
      () => optionsList(target).length === 1,
      "« choux fleur » propose Chou-fleur",
      100,
      flushSync,
    );
    expect(optionsList(target)[0].textContent).toContain("Chou-fleur");

    optionsList(target)[0].click();
    flushSync();
    const dialog = dialogOf(target, "sélection de Chou-fleur");
    expect(holder.ingredients).toHaveLength(0);

    getByText(dialog, "button", "Ajouter").click();
    flushSync();

    expect(holder.ingredients).toHaveLength(1);
    expect(holder.ingredients[0].ref).toBe("choufleur001");
    expect(holder.ingredients[0].name).toBe("Chou-fleur");
  });

  it("les pluriels retrouvent les entrées du catalogue", async () => {
    await db.ingredients.bulkPut([
      makeIngredientRecord({
        id: "t12semoule00001",
        ref: "semoule00001",
        name: "Semoule moyenne (blé)",
        type: "sec",
      }),
      makeIngredientRecord({
        id: "t12oeuf00000001",
        ref: "oeuf00000001",
        name: "Oeuf",
        type: "animaux",
      }),
    ]);
    const { target } = mountEditor();
    await waitForCondition(
      () =>
        recipeDataStore.ingredients.some(
          (i) => i.name === "Semoule moyenne (blé)",
        ) && recipeDataStore.ingredients.some((i) => i.name === "Oeuf"),
      "les nouveaux ingrédients sont répliqués dans le store",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "semoules");
    await waitForCondition(
      () => target.textContent?.includes("Semoule moyenne (blé)") === true,
      "« semoules » propose la semoule du catalogue",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "oeufs");
    await waitForCondition(
      () =>
        optionsList(target).some((option) =>
          option.textContent?.includes("Oeuf"),
        ),
      "« oeufs » propose Oeuf",
      100,
      flushSync,
    );
    expect(optionsList(target)[0].textContent).toContain("Oeuf");
  });
});

describe("RecipeIngredientsEditor — lignes et retrait", () => {
  it("les ingrédients sont groupés par type et retirables", () => {
    const { target, holder } = mountEditor({
      ingredients: [
        makeRow("Eau de source", EAU_REF, "autres"),
        makeRow("Farine T55", FARINE_REF, "sec"),
      ],
    });

    // Groupes par type (libellés produits), un badge de compte par groupe
    expect(target.textContent).toContain("Autres");
    expect(target.textContent).toContain("Produits Sec");
    const removeButtons = target.querySelectorAll(
      'button[title="Supprimer cet ingrédient"]',
    );
    expect(removeButtons).toHaveLength(2);

    // Cibler la ligne « Farine T55 » plutôt qu'un index dépendant de l'ordre
    // des rayons, pour rester robuste à un changement d'ordre d'affichage.
    const farineButton = [...removeButtons].find((btn) =>
      btn
        .closest(".card")
        ?.textContent?.includes("Farine T55"),
    );
    if (!farineButton) throw new Error("Bouton Farine introuvable");
    farineButton.dispatchEvent(new Event("click", { bubbles: true }));
    flushSync();

    expect(holder.ingredients).toHaveLength(1);
    expect(holder.ingredients[0].ref).toBe(EAU_REF);
  });
});

describe("RecipeIngredientsEditor — alerte quantité", () => {
  it("input-warning sur toute quantité non strictement positive, pas sur une quantité valide", () => {
    const { target } = mountEditor({
      ingredients: [
        { ...makeRow("Eau de source", EAU_REF, "sec"), originalQuantity: 2 },
        { ...makeRow("Farine T55", FARINE_REF, "sec"), originalQuantity: 0 },
        { ...makeRow("Sel", "sel0000000001", "sec"), originalQuantity: -1 },
        {
          ...makeRow("Poivre", "poivre000001", "sec"),
          originalQuantity: undefined as unknown as number,
        },
      ],
    });

    const quantityLabels = Array.from(
      target.querySelectorAll<HTMLLabelElement>("label.input"),
    ).filter((label) => label.querySelector('input[type="number"]') !== null);

    expect(quantityLabels).toHaveLength(4);
    expect(quantityLabels[0].classList.contains("input-warning")).toBe(false);
    expect(quantityLabels[1].classList.contains("input-warning")).toBe(true);
    expect(quantityLabels[2].classList.contains("input-warning")).toBe(true);
    expect(quantityLabels[3].classList.contains("input-warning")).toBe(true);
  });
});

describe("RecipeIngredientsEditor — création depuis la recherche", () => {
  it("aucun résultat → proposer de créer, la modale s'ouvre préremplie du mot saisi", async () => {
    const { target } = mountEditor();
    await waitForCondition(
      () => recipeDataStore.isInitialized,
      "le catalogue est prêt",
      100,
      flushSync,
    );

    setInputValue(searchInput(target), "Xyzzynonexistant");
    await waitForCondition(
      () => target.textContent.includes("Aucun ingrédient trouvé"),
      "le message d'absence de résultat s'affiche",
      100,
      flushSync,
    );

    getByTextAttribute(
      target,
      "button",
      "type",
      "button",
      "Créer un nouvel ingrédient...",
    ).click();
    flushSync();

    const dialog = modalDialog(target);
    expect(dialog).not.toBeNull();
    const nameInput = dialog?.querySelector<HTMLInputElement>(
      "#ingredient-name-input",
    );
    expect(nameInput?.value).toBe("Xyzzynonexistant");
  });
});

describe("RecipeIngredientsEditor — lecture seule", () => {
  it("disabled verrouille la recherche et le menu", () => {
    const { target } = mountEditor({
      ingredients: [makeRow("Eau de source", EAU_REF, "autres")],
      disabled: true,
    });

    expect(searchInput(target).disabled).toBe(true);
    const chevron = getByTextAttribute(
      target,
      "button",
      "aria-label",
      "Ouvrir le menu",
    );
    chevron.click();
    flushSync();
    expect(optionsList(target)).toHaveLength(0);
  });
});

describe("RecipeIngredientsEditor — note repliée", () => {
  it("le bouton Note ouvre l'éditeur, la saisie écrit le commentaire, Échap referme", () => {
    const { target, holder } = mountEditor({
      ingredients: [makeRow("Farine T55", FARINE_REF, "sec")],
    });

    expect(noteInputs(target)).toHaveLength(0);
    const trigger = noteTriggers(target)[0];
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.textContent).toContain("Note");

    trigger.click();
    flushSync();

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const input = noteInputs(target)[0];
    expect(input).toBeDefined();
    expect(document.activeElement).toBe(input);

    setInputValue(input, "hors du feu");
    flushSync();
    expect(holder.ingredients[0].comment).toBe("hors du feu");
    expect(trigger.textContent).toContain("hors du feu");

    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    flushSync();
    expect(noteInputs(target)).toHaveLength(0);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("une note existante reste visible et s'édite préremplie", () => {
    const { target, holder } = mountEditor({
      ingredients: [
        {
          ...makeRow("Eau de source", EAU_REF, "sec"),
          comment: "pour la sauce",
        },
      ],
    });

    expect(target.textContent).toContain("pour la sauce");
    expect(noteInputs(target)).toHaveLength(0);

    noteTriggers(target)[0].click();
    flushSync();

    const input = noteInputs(target)[0];
    expect(input.value).toBe("pour la sauce");
    setInputValue(input, "pour la béchamel");
    flushSync();
    expect(holder.ingredients[0].comment).toBe("pour la béchamel");
  });

  it("disabled montre la note en texte, sans déclencheur ni éditeur", () => {
    const { target } = mountEditor({
      ingredients: [
        { ...makeRow("Eau de source", EAU_REF, "sec"), comment: "à part" },
      ],
      disabled: true,
    });

    expect(target.textContent).toContain("à part");
    expect(noteTriggers(target)).toHaveLength(0);
    expect(noteInputs(target)).toHaveLength(0);
  });

  it("signale une note au plafond ou au-delà (legacy)", () => {
    const { target } = mountEditor({
      ingredients: [makeRow("Farine T55", FARINE_REF, "sec")],
    });
    noteTriggers(target)[0].click();
    flushSync();

    const input = noteInputs(target)[0];
    const hint = () => target.querySelector('[role="status"]');

    setInputValue(input, "a".repeat(53));
    flushSync();
    expect(hint()).toBeNull();
    expect(input.getAttribute("aria-describedby")).toBeNull();

    setInputValue(input, "a".repeat(54));
    flushSync();
    expect(hint()?.textContent?.trim()).toBe(
      "C'est trop long, indique-le en prépa.",
    );
    expect(input.getAttribute("aria-describedby")).toBe(hint()?.id);

    setInputValue(input, "a".repeat(60));
    flushSync();
    expect(hint()).not.toBeNull();
  });
});

function noteTriggers(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[aria-expanded]"),
  );
}

function noteInputs(root: HTMLElement): HTMLInputElement[] {
  return Array.from(
    root.querySelectorAll<HTMLInputElement>(
      'input[placeholder="Ex: pour la sauce..."]',
    ),
  );
}

/** Premier élément du sélecteur portant l'attribut/valeur donnés. */
function getByTextAttribute(
  root: HTMLElement,
  selector: string,
  attribute: string,
  value: string,
  text?: string,
): HTMLElement {
  const el = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(
    (candidate) =>
      candidate.getAttribute(attribute) === value &&
      (text === undefined || candidate.textContent?.includes(text)),
  );
  if (!el) {
    throw new Error(
      `Aucun « ${selector} » avec ${attribute}="${value}"${text ? ` et le texte « ${text} »` : ""}`,
    );
  }
  return el;
}
