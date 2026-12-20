/**
 * @vitest-environment happy-dom
 */

/**
 * AddProductModal — la création produit hors recettes (docs/svelte-app-testing.md).
 * Seam : vraie modale + vrai productsStore + stub-pb + fake-indexeddb
 * (patron EventMaterielModal.test + products-store-create.test).
 *
 * Contrats épinglés :
 *  - le submit crée le produit au serveur (updatedBy posé par le store) et
 *    ferme la modale
 *  - le submit à vide toaste l'erreur de validation, affiche les messages
 *    sous les champs et n'écrit rien
 *  - « Ajouter et créer un nouveau » crée sans fermer : nom/quantité/
 *    drapeaux réinitialisés, type conservé (enchaînement de saisie)
 *  - la quantité déclarée va en specs normalisée (besoin hors recettes),
 *    aucun achat n'est créé
 *  - le doublon (event, nom) remonte en erreur métier dans l'alert et le
 *    toast, la modale reste ouverte pour correction
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "test-user",
    isAuthenticated: true,
  },
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } =
    await import("$lib/stores/__tests__/harness/mock-events-store");
  return mockEventsStoreModule({
    getEventById: vi.fn(),
    initialize: vi.fn(),
  });
});

vi.mock("$lib/stores/RecipesStore.svelte", () => ({
  recipesStore: {
    syncReady: Promise.resolve(),
    getRecipeUpdatedAt: vi.fn(),
    getRecipesByUuidsBulk: vi.fn(async () => new Map()),
    getRecipeByUuid: vi.fn(async () => null),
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
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeEvent,
  makeProductRecord,
  TEST_EVENT_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { productsStore } from "$lib/stores/ProductsStore.svelte";
import { pb } from "$lib/db-sync/pb-sync";
import AddProductModal from "../AddProductModal.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  setSelectValue,
  getByText,
} from "$lib/test/mount-svelte";
import { modalDialog } from "$lib/test/__tests__/modal-harness";
import { bindableProps } from "$lib/test/bindable-props.svelte";

/**
 * Date de service future, calculée relativement à maintenant — l'event ne
 * doit PAS basculer en mode consultation (`isEventPassed` compare la dernière
 * date à l'horloge réelle : une date figée finit par expirer).
 */
const EVENT_DATE = new Date(
  Date.now() + 30 * 24 * 60 * 60 * 1000,
).toISOString();

async function resetState() {
  const fakePb = await resetTestState({
    stores: [productsStore],
    sessionStorage: true,
  });
  // Unicité (event, nom) : le chemin de création est testé sous elle.
  fakePb?.defineUniqueIndexes({
    products: [["eventId", "productName"]],
  });
  vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
    id === TEST_EVENT_ID ? makeEvent({ date: [EVENT_DATE] }) : null,
  );
}

async function initStore() {
  await productsStore.initialize(TEST_EVENT_ID);
  await waitForTick(3);
}

/**
 * Modale avec `open` réactif (prop `$bindable` du composant) : la
 * fermeture interne fait disparaître le dialogue, comme depuis la page.
 */
function mountModal(): {
  target: HTMLElement;
  holder: Record<string, unknown>;
} {
  const holder = bindableProps({ open: true }) as Record<string, unknown>;
  const target = mountSvelte(AddProductModal, holder as never);
  if (!modalDialog(target)) throw new Error("La modale ne s'est pas rendue");
  return { target, holder };
}

function submitForm(target: HTMLElement): void {
  const form = target.querySelector("form");
  if (!form) throw new Error("Formulaire introuvable");
  // Contraintes HTML : aucun champ required ici, mais le dispatch direct
  // reste le canal sûr (piège requestSubmit, rapport lot 3).
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  flushSync();
}

function nameInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>("#product-name");
  if (!input) throw new Error("Champ nom introuvable");
  return input;
}

function typeInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>("#product-type");
  if (!input) throw new Error("Champ type introuvable");
  return input;
}

function quantityInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[placeholder="Quantité"]',
  );
  if (!input) throw new Error("Champ quantité introuvable");
  return input;
}

function unitSelect(target: HTMLElement): HTMLSelectElement {
  const select = target.querySelector<HTMLSelectElement>("select");
  if (!select) throw new Error("Select d'unité introuvable");
  return select;
}

function storeInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[placeholder="Magasin"]',
  );
  if (!input) throw new Error("Champ magasin introuvable");
  return input;
}

/** Tous les records produits côté serveur (polling au besoin). */
async function serverProducts(): Promise<Record<string, unknown>[]> {
  for (let i = 0; i < 100; i++) {
    const all = await pb.collection("products").getFullList({});
    if (all.length > 0) return all as Record<string, unknown>[];
    await waitForTick(1);
    flushSync();
  }
  return [];
}

describe("AddProductModal — création", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("le submit crée le produit au serveur (updatedBy posé) et ferme la modale", async () => {
    await initStore();
    const { target, holder } = mountModal();

    setInputValue(nameInput(target), "Huile d'olive");
    setInputValue(typeInput(target), "épicerie");
    submitForm(target);

    await waitForCondition(
      () => modalDialog(target) === null,
      "la modale se ferme après la création",
      100,
      flushSync,
    );
    expect(holder.open).toBe(false);

    const [record] = await serverProducts();
    expect(record.productName).toBe("Huile d'olive");
    expect(record.productType).toBe("épicerie");
    expect(record.eventId).toBe(TEST_EVENT_ID);
    // La création pose `updatedBy` (l'utilisateur courant, fourni par le
    // store)
    expect(record.updatedBy).toBe("test-user");
    expect(JSON.parse(record.specs as string)).toEqual({
      pF: false,
      pS: false,
    });
    expect(toastStub.success).toHaveBeenCalledWith(
      'Produit "Huile d\'olive" ajouté',
    );
  });

  it("le magasin saisi part en objet store natif (pas une chaîne JSON)", async () => {
    await initStore();
    const { target } = mountModal();

    setInputValue(nameInput(target), "Huile d'olive");
    setInputValue(typeInput(target), "épicerie");
    setInputValue(storeInput(target), "Épicerie du coin");
    submitForm(target);

    await waitForCondition(
      () => modalDialog(target) === null,
      "la modale se ferme après la création",
      100,
      flushSync,
    );

    const [record] = await serverProducts();
    expect(record.store).toEqual({ storeName: "Épicerie du coin" });
    expect(typeof record.store).not.toBe("string");
  });

  it("resoumission après rechargement : la clé persistée réconcilie au lieu de dupliquer", async () => {
    await initStore();

    // Première tentative aboutie côté serveur, réponse perdue : la clé est
    // restée en sessionStorage et le record existe sous son id.
    const key = "t17product00001";
    const scope = `add-product:${TEST_EVENT_ID}`;
    sessionStorage.setItem(
      `enka:intent:${encodeURIComponent(scope)}:default`,
      key,
    );
    currentFakePb().seed("products", [
      makeProductRecord({ id: key, productName: "Huile d'olive" }),
    ]);

    const { target } = mountModal();
    setInputValue(nameInput(target), "Huile d'olive");
    setInputValue(typeInput(target), "épicerie");
    submitForm(target);

    await waitForCondition(
      () => modalDialog(target) === null,
      "la modale se ferme après réconciliation",
      100,
      flushSync,
    );

    const records = await serverProducts();
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(key);
    // Succès : l'intention est effacée, la prochaine création repart d'une clé neuve.
    expect(sessionStorage.length).toBe(0);
  });

  it("le submit à vide toaste l'erreur de validation, affiche les messages et n'écrit rien", async () => {
    await initStore();
    const { target } = mountModal();

    submitForm(target);

    expect(toastStub.error).toHaveBeenCalledWith(
      "Veuillez remplir les champs obligatoires",
    );
    expect(target.textContent).toContain("Le nom du produit est requis");
    expect(target.textContent).toContain("Le type/catégorie est requis");
    expect(modalDialog(target)).not.toBeNull();
    expect(await serverProducts()).toHaveLength(0);
  });
});

describe("AddProductModal — suggestions", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("une suggestion de magasin écrit le champ et se désactive une fois choisie", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: "t03prodstore00001",
        store: { storeName: "Épicerie du coin" } as never,
      }),
    ]);
    await initStore();
    const { target } = mountModal();

    const suggestion = () =>
      Array.from(target.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.trim() === "Épicerie du coin",
      );

    const chip = suggestion();
    if (!chip) throw new Error("Suggestion de magasin introuvable");
    expect(chip.disabled).toBe(false);

    chip.click();
    flushSync();

    expect(storeInput(target).value).toBe("Épicerie du coin");
    // La valeur courante est proposée désactivée : re-cliquer ne fait rien.
    expect(suggestion()?.disabled).toBe(true);
  });

  it("pendant la soumission, toutes les puces de type sont désactivées", async () => {
    currentFakePb().seed("products", [
      makeProductRecord({
        id: "t03prodload00001",
        productName: "Poivre",
        productType: "épicerie",
      }),
      makeProductRecord({
        id: "t03prodload00002",
        productName: "Jus",
        productType: "boissons",
      }),
    ]);
    await initStore();
    // La création reste en vol : `loading` verrouille les puces le temps du
    // write (même forme qu'un réseau lent, sans dépendre du stub de fetch).
    vi.spyOn(productsStore, "createProduct").mockReturnValue(
      new Promise<never>(() => {}),
    );

    const { target } = mountModal();
    const chip = (label: string) =>
      Array.from(target.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.trim() === label,
      );

    // Le type saisi ne correspond à aucune suggestion : la désactivation
    // observée ne peut venir que du `disabled` global du parent.
    setInputValue(nameInput(target), "Huile d'olive");
    setInputValue(typeInput(target), "divers");
    expect(chip("épicerie")?.disabled).toBe(false);
    expect(chip("boissons")?.disabled).toBe(false);

    submitForm(target);

    expect(chip("épicerie")?.disabled).toBe(true);
    expect(chip("boissons")?.disabled).toBe(true);
  });

  it("le parent passe Infinity : plus de 15 types restent tous proposés", async () => {
    const types = Array.from(
      { length: 20 },
      (_, index) => `type-${String(index + 1).padStart(2, "0")}`,
    );
    currentFakePb().seed(
      "products",
      types.map((productType, index) =>
        makeProductRecord({
          id: `t03prodinf${String(index + 1).padStart(5, "0")}`,
          productName: `Produit ${index + 1}`,
          productType,
        }),
      ),
    );
    await initStore();
    const { target } = mountModal();

    const typeChips = Array.from(
      target.querySelectorAll<HTMLButtonElement>("button"),
    ).filter((button) => /^type-\d{2}$/.test(button.textContent?.trim() ?? ""));

    // `maxSuggestions={Infinity}` : le plafond par défaut (15) ne s'applique pas.
    expect(typeChips).toHaveLength(20);
    expect(typeChips.map((button) => button.textContent?.trim())).toContain(
      "type-20",
    );
  });
});

describe("AddProductModal — enchaînement et besoin déclaré", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("« Ajouter et créer un nouveau » crée sans fermer : nom vidé, type conservé", async () => {
    await initStore();
    const { target } = mountModal();

    setInputValue(nameInput(target), "Coca");
    setInputValue(typeInput(target), "Boissons");
    getByText(target, "button", "Ajouter et créer un nouveau").click();
    flushSync();

    await waitForCondition(
      () => toastStub.success.mock.calls.length > 0,
      "le premier produit est créé",
      100,
      flushSync,
    );
    // La modale reste rendue, prête pour la saisie suivante
    expect(modalDialog(target)).not.toBeNull();
    expect(nameInput(target).value).toBe("");
    expect(typeInput(target).value).toBe("Boissons");

    // Le second produit de la série se crée dans le même flot
    setInputValue(nameInput(target), "Fanta");
    getByText(target, "button", "Ajouter et créer un nouveau").click();
    await waitForCondition(
      () => toastStub.success.mock.calls.length === 2,
      "le second produit est créé",
      100,
      flushSync,
    );
    const records = await serverProducts();
    expect(records).toHaveLength(2);
    expect(records.map((r) => r.productName).sort()).toEqual(["Coca", "Fanta"]);
  });

  it("la quantité déclarée va en specs normalisée (besoin hors recettes), aucun achat créé", async () => {
    await initStore();
    const { target } = mountModal();

    setInputValue(nameInput(target), "Jus d'orange");
    setInputValue(typeInput(target), "Boissons");
    setInputValue(quantityInput(target), "500");
    setSelectValue(unitSelect(target), "gr.");
    submitForm(target);

    await waitForCondition(
      () => modalDialog(target) === null,
      "la modale se ferme après la création",
      100,
      flushSync,
    );
    const [record] = await serverProducts();
    // Le besoin déclaré est stocké en specs (unité de base), il ne crée
    // PAS un achat
    expect(JSON.parse(record.specs as string)).toEqual({
      quantity: { q: 500, u: "gr." },
      pF: false,
      pS: false,
    });
    const purchases = await pb.collection("purchases").getFullList({});
    expect(purchases).toHaveLength(0);
  });

  it("un doublon (event, nom) remonte en erreur métier et garde la modale ouverte", async () => {
    await initStore();
    const { target, holder } = mountModal();

    setInputValue(nameInput(target), "Huile d'olive");
    setInputValue(typeInput(target), "épicerie");
    submitForm(target);
    await waitForCondition(
      () => modalDialog(target) === null,
      "la première création ferme la modale",
      100,
      flushSync,
    );

    // Réouverture : le formulaire a été réinitialisé à la fermeture
    holder.open = true;
    flushSync();
    expect(nameInput(target).value).toBe("");
    setInputValue(nameInput(target), "Huile d'olive");
    setInputValue(typeInput(target), "épicerie");
    submitForm(target);

    await waitForCondition(
      () => target.textContent.includes("existe déjà dans cet événement"),
      "l'erreur métier de doublon est affichée",
      100,
      flushSync,
    );
    expect(toastStub.error).toHaveBeenCalled();
    expect(modalDialog(target)).not.toBeNull();
    const records = await serverProducts();
    expect(records).toHaveLength(1);
  });
});
