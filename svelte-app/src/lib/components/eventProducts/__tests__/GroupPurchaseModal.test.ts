/**
 * @vitest-environment happy-dom
 */

/**
 * GroupPurchaseModal — l'achat groupé des manques d'un groupe de produits
 * (docs/svelte-app-testing.md). Seam : vraie modale + vrai productsStore + stub-pb +
 * fake-indexeddb (patron EventMaterielModal.test).
 *
 * Contrats épinglés :
 *  - le titre compte les produits et la période ; chaque produit est
 *    proposé avec son manque en badge
 *  - la validation ferme D'ABORD (onClose), crée en fond un achat par
 *    manque déclaré rattaché à une facture FACTURE_*, plus la dépense
 *    quand un montant est saisi ; onSuccess confirme, clearSyncStatus
 *    est passé
 *  - décocher un produit le retire du lot : un seul achat, pas de dépense
 *  - « Annuler » ferme sans aucun write ni toast
 *  - un échec partiel affiche les lignes enregistrées et les manquantes,
 *    jamais un succès générique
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
    isMobile: false,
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
import { seedProductNeeds } from "$lib/stores/__tests__/harness/seed-dexie";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import { useFixtureClock } from "$lib/stores/__tests__/harness/fixture-clock";
import {
  makeEvent,
  makeNeedRow,
  makeProductRecord,
  TEST_EVENT_ID,
  TEST_PRODUCT_ID,
  TEST_PRODUCT2_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { eventsStore } from "$lib/stores/EventsStore.svelte";
import { productsStore } from "$lib/stores/ProductsStore.svelte";
import { ACTION_FALLBACK_MESSAGE } from "$lib/utils/sync-error-messages";
import type { EnrichedProduct } from "$lib/types/store.types";
import { pb } from "$lib/db-sync/pb-sync";
import GroupPurchaseModal from "../GroupPurchaseModal.svelte";
import {
  mountSvelte,
  cleanupSvelte,
  setInputValue,
  getByText,
  queryByText,
} from "$lib/test/mount-svelte";

/** Date de service future (jour seul, comme les clés `byDate`) — l'event ne doit PAS basculer en mode consultation. */
const EVENT_DATE = "2026-12-19";

async function resetState() {
  await resetTestState({
    stores: [productsStore],
    sessionStorage: true,
  });
  vi.mocked(eventsStore.getEventById).mockImplementation((id: string) =>
    id === TEST_EVENT_ID ? makeEvent({ date: [EVENT_DATE] }) : null,
  );
}

/**
 * Deux produits réels avec un besoin déclaré chacun (2 l. d'eau, 1 kg de
 * riz) : les manques alimentent le lot d'achat groupé.
 */
async function seedAndInit() {
  currentFakePb().seed("products", [
    makeProductRecord({ productName: "Eau" }),
    makeProductRecord({ id: TEST_PRODUCT2_ID, productName: "Riz" }),
  ]);
  await seedProductNeeds([
    makeNeedRow(),
    makeNeedRow({
      id: TEST_PRODUCT2_ID,
      ingredientRef: "riz",
      productName: "Riz",
      byDate: JSON.stringify({
        [EVENT_DATE]: {
          totalConsolidated: [{ q: 1, u: "kg" }],
          recipes: [],
          totalAssiettes: 5,
          recipeCount: 1,
        },
      }),
      totalNeededArray: JSON.stringify([{ q: 1, u: "kg" }]),
      nbRecipes: 1,
      totalAssiettes: 5,
    }),
  ]);
  await productsStore.initialize(TEST_EVENT_ID);
  await waitForTick(5);
}

function mountedProducts(): EnrichedProduct[] {
  const products = [TEST_PRODUCT_ID, TEST_PRODUCT2_ID]
    .map((id) => productsStore.getEnrichedProductById(id))
    .filter((p): p is EnrichedProduct => p !== null);
  if (products.length !== 2) {
    throw new Error("Les produits seedés ne sont pas enrichis dans le store");
  }
  return products;
}

function mountModal(
  products: EnrichedProduct[],
  handlers: { onClose: () => void; onSuccess?: () => void },
): HTMLElement {
  return mountSvelte(GroupPurchaseModal, { products, ...handlers });
}

/**
 * Badge produit du lot (BtnGroupCheck → CheckboxBadge) : un `label`
 * portant le nom + manque formaté, piloté par sa checkbox interne.
 */
function productToggle(target: HTMLElement, name: string): HTMLInputElement {
  const label = [...target.querySelectorAll("label")].find((l) =>
    l.textContent?.includes(name),
  );
  if (!label) throw new Error(`Badge produit « ${name} » introuvable`);
  const input = label.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!input) throw new Error(`Checkbox du badge « ${name} » introuvable`);
  return input;
}

function hasProductBadge(target: HTMLElement, name: string): boolean {
  return [...target.querySelectorAll("label")].some((l) =>
    l.textContent?.includes(name),
  );
}

beforeEach(() => {
  useFixtureClock();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GroupPurchaseModal — présentation du lot", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("le titre compte les produits, chaque badge porte le manque, le bouton annonce le lot", async () => {
    await seedAndInit();
    const target = mountModal(mountedProducts(), { onClose: () => {} });

    expect(target.textContent).toContain("Achat groupé (2 produits)");
    expect(hasProductBadge(target, "Eau")).toBe(true);
    expect(hasProductBadge(target, "Riz")).toBe(true);
    expect(target.textContent).toContain("2 produits");
  });

  it("sans produit, le lot affiche l'avertissement dédié", async () => {
    await seedAndInit();
    const target = mountModal([], { onClose: () => {} });
    expect(target.textContent).toContain(
      "Aucun besoin dans le groupe séléctionné",
    );
  });
});

describe("GroupPurchaseModal — validation du lot", () => {
  beforeEach(resetState);
  afterEach(() => cleanupSvelte());

  it("valider ferme d'abord, puis crée un achat par manque et la dépense facturée", async () => {
    await seedAndInit();
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    const target = mountModal(mountedProducts(), { onClose, onSuccess });

    const storeInput = target.querySelector<HTMLInputElement>(
      'input[placeholder="Magasin"]',
    )!;
    setInputValue(storeInput, "Carrefour");
    const priceInput = target.querySelector<HTMLInputElement>(
      'input[placeholder="0.00"]',
    )!;
    setInputValue(priceInput, "15.5");

    getByText(target, "button", "Annuler")
      .closest(".flex")!
      .querySelector<HTMLButtonElement>("button.btn-primary")!
      .click();
    // La fermeture part AVANT la création (traitement en fond)
    expect(onClose).toHaveBeenCalledTimes(1);

    await waitForCondition(
      () => toastStub.track.mock.calls.length > 0,
      "la création groupée est partie (toast track)",
      100,
      flushSync,
    );
    await waitForCondition(
      () => onSuccess.mock.calls.length > 0,
      "onSuccess confirme le succès du batch",
      100,
      flushSync,
    );

    // Un achat par manque déclaré (Eau 2 l., Riz 1 kg), tous deux rattachés
    // à la facture du lot.
    const purchases = (await pb
      .collection("purchases")
      .getFullList({})) as Record<string, unknown>[];
    const realPurchases = purchases.filter((p) => p.status !== "expense");
    const expenses = purchases.filter((p) => p.status === "expense");
    expect(realPurchases).toHaveLength(2);
    const byProduct = new Map(
      realPurchases.map((p) => [(p.products as string[])[0], p]),
    );
    expect(byProduct.get(TEST_PRODUCT_ID)?.quantity).toBe(2);
    expect(byProduct.get(TEST_PRODUCT_ID)?.unit).toBe("l");
    expect(byProduct.get(TEST_PRODUCT2_ID)?.quantity).toBe(1);
    expect(byProduct.get(TEST_PRODUCT2_ID)?.unit).toBe("kg");
    expect(realPurchases.every((p) => p.store === "Carrefour")).toBe(true);
    expect(
      realPurchases.every((p) => String(p.invoiceId).startsWith("FACTURE_")),
    ).toBe(true);
    expect(expenses).toHaveLength(1);
    expect(expenses[0].price).toBe(15.5);
    expect(expenses[0].invoiceTotal).toBe(15.5);
    expect(expenses[0].store).toBe("Carrefour");
    expect(expenses[0].invoiceId).toMatch(/^FACTURE_/);
  });

  it("décocher un produit le retire du lot (décompte du bouton, lot réduit)", async () => {
    await seedAndInit();
    const onClose = vi.fn();
    const onSuccess = vi.fn();
    const target = mountModal(mountedProducts(), { onClose, onSuccess });

    productToggle(target, "Riz").click();
    flushSync();
    expect(target.textContent).toContain("1 produit");
    expect(target.textContent).not.toContain("1 produits");

    getByText(target, "button", "Annuler")
      .closest(".flex")!
      .querySelector<HTMLButtonElement>("button.btn-primary")!
      .click();
    expect(onClose).toHaveBeenCalledTimes(1);

    await waitForCondition(
      () => onSuccess.mock.calls.length > 0,
      "onSuccess confirme le batch réduit",
      100,
      flushSync,
    );
    // Le produit décoché ne part pas : un seul achat (Eau), pas de dépense.
    const purchases = (await pb
      .collection("purchases")
      .getFullList({})) as Record<string, unknown>[];
    const realPurchases = purchases.filter((p) => p.status !== "expense");
    expect(realPurchases).toHaveLength(1);
    expect((realPurchases[0].products as string[])[0]).toBe(TEST_PRODUCT_ID);
    expect(purchases.some((p) => p.status === "expense")).toBe(false);
  });

  it("échec partiel : les compteurs sont affichés, jamais le détail technique", async () => {
    await seedAndInit();
    const onClose = vi.fn();
    const target = mountModal(mountedProducts(), { onClose });

    const createSpy = vi
      .spyOn(productsStore, "createGroupPurchase")
      .mockResolvedValue({
        success: false,
        totalProductsCreated: 0,
        totalPurchasesCreated: 1,
        totalExpensesCreated: 0,
        error: "Batch transaction failed.",
      });

    getByText(target, "button", "Annuler")
      .closest(".flex")!
      .querySelector<HTMLButtonElement>("button.btn-primary")!
      .click();

    await waitForCondition(
      () => toastStub.track.mock.calls.length > 0,
      "la création groupée est partie (toast track)",
      100,
      flushSync,
    );

    const options = toastStub.track.mock.calls[0][1];
    const resolver = options.error as (err: unknown) => string | undefined;
    const tracked = toastStub.track.mock.results[0].value as Promise<unknown>;
    let partial: unknown;
    try {
      await tracked;
    } catch (err) {
      partial = err;
    }

    expect(partial).toBeInstanceOf(Error);
    const partialMessage = (partial as Error).message;
    expect(partialMessage).toContain(
      "1 ligne(s) enregistrée(s), 1 manquante(s)",
    );
    // Le détail de `PartialBatchError` reste en console, pas dans le toast.
    expect(partialMessage).not.toContain("Batch transaction failed.");
    expect(resolver(partial)).toBe(partialMessage);
    // Une erreur non partielle passe par le traducteur d'action, jamais par
    // son texte brut.
    expect(resolver(new Error("boom"))).toBe(ACTION_FALLBACK_MESSAGE);

    createSpy.mockRestore();
  });

  it("« Annuler » ferme sans aucun write", async () => {
    await seedAndInit();
    const onClose = vi.fn();
    const target = mountModal(mountedProducts(), { onClose });

    getByText(target, "button", "Annuler").click();
    flushSync();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(toastStub.track).not.toHaveBeenCalled();
    const purchases = await pb.collection("purchases").getFullList({});
    expect(purchases).toHaveLength(0);
  });
});
