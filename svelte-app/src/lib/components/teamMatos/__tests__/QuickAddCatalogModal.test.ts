/**
 * @vitest-environment happy-dom
 */

/**
 * QuickAddCatalogModal — voie unique de création d'inventaire
 * (docs/svelte-app-testing.md). Seam : vraie modale + vrai MaterielStore +
 * stub-pb + fake-indexeddb ; les assertions portent sur les écritures PB et
 * l'état dérivé affiché (badge de rattachement), jamais sur le style.
 *
 * Contrats épinglés :
 *  - une création catalogue emporte lieu et description choisis, avec le
 *    type par défaut de l'entrée de catalogue ;
 *  - une création hors catalogue infère son slug depuis le nom, et le
 *    détachement confirmé écrit "" (pas de dérivation par le store) ;
 *  - un nom exact (catalogue ou inventaire) n'offre pas la création, un alias
 *    exact l'offre ;
 *  - un item déjà possédé ne voit que sa quantité : rien n'est écrasé, et 0
 *    ne supprime rien ;
 *  - le filtre Inventorié ne garde que les items possédés — rangées
 *    catalogue et lignes custom inventoriées (nom ou rattachement) — et
 *    les groupes catalogue, repliables en desktop, sont dépliés par défaut.
 */

vi.mock("$lib/services/toast.service.svelte", async () => {
  const { mockToastService } = await import("$lib/test/toast-stub");
  return mockToastService();
});

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "testuser12345678",
    isAuthenticated: true,
    isDesktop: true,
    isMobile: false,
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
import { pb } from "$lib/db-sync/pb-sync";
import { resetTestState } from "$lib/stores/__tests__/harness/reset";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeMaterielRecord,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import QuickAddCatalogModal from "../QuickAddCatalogModal.svelte";
import {
  cleanupSvelte,
  getByText,
  mountSvelte,
  setInputValue,
} from "$lib/test/mount-svelte";

// Budget propre au fichier : sous la suite complète (pool threads), les cas
// de création et le filtre Inventorié (montage + recherches catalogue
// synchrones) passent de ~1,8 s isolé à ~6,1 s (mesuré 12-2026) ; le watchdog
// de 5 s coupait un corps pourtant synchrone. Même borne que
// AddMaterielNeedsModal.
vi.setConfig({ testTimeout: 12_000 });

type StoredMateriel = Record<string, unknown> & { quantity: number };

async function seedAndInit(records: object[] = []): Promise<void> {
  currentFakePb().seed("materiel", records);
  currentFakePb().seed("materiel_loan", []);
  await materielStore.initialize();
  await waitForTick(5);
}

function mountModal(onClose: () => void = vi.fn()): HTMLElement {
  return mountSvelte(QuickAddCatalogModal, {
    isOpen: true,
    onClose,
    teamId: TEST_TEAM_ID,
    teamName: "Équipe test",
  });
}

function searchInput(target: HTMLElement): HTMLInputElement {
  const input = target.querySelector<HTMLInputElement>(
    'input[aria-label="Rechercher dans le catalogue"]',
  );
  if (!input) throw new Error("Recherche introuvable");
  return input;
}

/** Checkbox de filtre libellée (barre sous la recherche), ex. « Inventorié ». */
function filterToggle(target: HTMLElement, label: string): HTMLInputElement {
  const el = Array.from(target.querySelectorAll("label")).find((l) =>
    l.textContent?.includes(label),
  );
  const input = el?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!input) throw new Error(`Toggle « ${label} » introuvable`);
  return input;
}

function findRow(target: HTMLElement, name: string): HTMLElement {
  const label = Array.from(target.querySelectorAll("span")).find(
    (span) => span.textContent?.trim() === name,
  );
  const row = label?.closest("div.rounded-lg") as HTMLElement | null;
  if (!row) throw new Error(`Ligne introuvable : ${name}`);
  return row;
}

function quantityInput(row: HTMLElement): HTMLInputElement {
  const input = row.querySelector<HTMLInputElement>(
    'input[aria-label="Quantité"]',
  );
  if (!input) throw new Error("Quantité introuvable");
  return input;
}

async function storedMateriels(): Promise<StoredMateriel[]> {
  return (await pb.collection("materiel").getFullList()) as StoredMateriel[];
}

describe("QuickAddCatalogModal — créations", () => {
  beforeEach(async () => {
    await resetTestState({ stores: [materielStore] });
    await seedAndInit([
      makeMaterielRecord({ name: "Ancien trépied", location: "Réserve" }),
    ]);
  });

  afterEach(() => cleanupSvelte());

  it("création catalogue : lieu et description choisis écrits avec le slug, type du catalogue par défaut", async () => {
    const target = mountModal();
    setInputValue(quantityInput(findRow(target, "Gamelle Inox 50L")), "2");
    flushSync();

    // La sous-ligne n'apparaît que sur une création.
    const row = findRow(target, "Gamelle Inox 50L");
    const description = row.querySelector<HTMLInputElement>(
      'input[placeholder="Décrivez le matériel..."]',
    )!;
    setInputValue(description, "Grosses gamelles");
    // Le lieu peut venir d'une suggestion dérivée de l'inventaire de l'équipe.
    getByText(row, "button", "Réserve").click();
    // Aucun champ Type dans le détail : le type écrit est celui du catalogue.
    expect(row.querySelector('select[aria-label="Type"]')).toBeNull();

    getByText(target, "button", "Enregistrer").click();
    await waitForCondition(
      async () => (await storedMateriels()).length === 2,
      "la création catalogue est écrite",
      100,
      flushSync,
    );
    const created = (await storedMateriels()).find(
      (record) => record.name === "Gamelle Inox 50L",
    );
    expect(created).toMatchObject({
      quantity: 2,
      description: "Grosses gamelles",
      location: "Réserve",
      type: "cooking",
      catalogRef: "gamelle-inox-50l",
    });
  });

  it("création hors catalogue : nom libre, slug inféré et type pré-rempli", async () => {
    const target = mountModal();
    setInputValue(searchInput(target), "Réfrigérateur Bleu");
    flushSync();
    const create = target.querySelector<HTMLButtonElement>(
      '[data-action="create-custom"]',
    );
    expect(create).toBeTruthy();
    create!.click();
    flushSync();

    const row = target.querySelector<HTMLElement>(
      '[data-line-id="custom:refrigerateur bleu"]',
    );
    expect(row).toBeTruthy();
    expect(row!.textContent).toContain("Catalogue : Frigo");

    getByText(target, "button", "Enregistrer").click();
    await waitForCondition(
      async () => (await storedMateriels()).length === 2,
      "la création hors catalogue est écrite",
      100,
      flushSync,
    );
    const created = (await storedMateriels()).find(
      (record) => record.name === "Réfrigérateur Bleu",
    );
    expect(created).toMatchObject({
      quantity: 1,
      catalogRef: "frigo",
      type: "electronic",
    });
  });

  it("détachement confirmé : catalogRef vide écrit à la création", async () => {
    const target = mountModal();
    setInputValue(searchInput(target), "Réfrigérateur Bleu");
    flushSync();
    target
      .querySelector<HTMLButtonElement>('[data-action="create-custom"]')!
      .click();
    flushSync();

    const row = target.querySelector<HTMLElement>(
      '[data-line-id="custom:refrigerateur bleu"]',
    )!;
    expect(row.textContent).toContain("Catalogue : Frigo");
    row
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Retirer le rattachement"]',
      )!
      .click();
    flushSync();
    const confirm = getByText(target, "button", "Retirer le rattachement");
    expect(confirm).toBeTruthy();
    confirm.click();
    flushSync();
    expect(row.textContent).not.toContain("Catalogue : Frigo");

    getByText(target, "button", "Enregistrer").click();
    await waitForCondition(
      async () => (await storedMateriels()).length === 2,
      "la création détachée est écrite",
      100,
      flushSync,
    );
    const created = (await storedMateriels()).find(
      (record) => record.name === "Réfrigérateur Bleu",
    );
    // Sans le "" explicite, le store dériverait un slug du nom exact — ici
    // aucun nom catalogue ne correspond, mais le contrat reste le même.
    expect(created?.catalogRef).toBe("");
  });

  it("recherche « four » : les fours catalogue seulement, jamais le besoin générique Four", () => {
    const target = mountModal();
    setInputValue(searchInput(target), "four");
    flushSync();

    expect(findRow(target, "Four Domestique")).toBeTruthy();
    const names = Array.from(target.querySelectorAll("span")).map((span) =>
      span.textContent?.trim(),
    );
    expect(names).not.toContain("Four");
  });

  it("bouton Créer : absent sur nom exact catalogue ou inventaire, présent sur alias exact", () => {
    const target = mountModal();
    const createButton = () =>
      target.querySelector('[data-action="create-custom"]');

    setInputValue(searchInput(target), "Gamelle");
    flushSync();
    expect(createButton()).toBeNull();

    // « réfrigérateur » est un alias de Frigo, pas son nom : la création
    // reste offerte pour qui veut nommer l'item ainsi.
    setInputValue(searchInput(target), "Réfrigérateur");
    flushSync();
    expect(createButton()).toBeTruthy();

    setInputValue(searchInput(target), "Ancien trépied");
    flushSync();
    expect(createButton()).toBeNull();
  });
});

describe("QuickAddCatalogModal — items déjà possédés", () => {
  beforeEach(async () => {
    await resetTestState({ stores: [materielStore] });
    await seedAndInit([
      makeMaterielRecord({
        name: "Gamelle Inox 50L",
        quantity: 1,
        description: "Description d'origine",
        location: "Cave d'origine",
        type: "cooking",
        catalogRef: "gamelle-inox-50l",
      }),
    ]);
  });

  afterEach(() => cleanupSvelte());

  it("seule la quantité est mise à jour : lieu, description et type intacts", async () => {
    const target = mountModal();
    const row = findRow(target, "Gamelle Inox 50L");
    expect(
      row.querySelector('input[placeholder="Décrivez le matériel..."]'),
    ).toBeNull();

    setInputValue(quantityInput(row), "3");
    getByText(target, "button", "Enregistrer").click();
    await waitForCondition(
      async () => (await storedMateriels())[0]?.quantity === 3,
      "la quantité de l'item existant est mise à jour",
      100,
      flushSync,
    );
    const records = await storedMateriels();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      description: "Description d'origine",
      location: "Cave d'origine",
      type: "cooking",
      catalogRef: "gamelle-inox-50l",
    });
  });

  it("quantité ramenée à 0 : ni suppression, ni mise à jour", async () => {
    const onClose = vi.fn();
    const target = mountModal(onClose);
    setInputValue(quantityInput(findRow(target, "Gamelle Inox 50L")), "0");
    getByText(target, "button", "Enregistrer").click();
    flushSync();
    expect(onClose).toHaveBeenCalled();
    const records = await storedMateriels();
    expect(records).toHaveLength(1);
    expect(records[0]?.quantity).toBe(1);
  });

  it("filtre Inventorié : catalogue possédé seul, ligne custom inventoriée gardée", () => {
    const target = mountModal();
    const createFromSearch = (name: string) => {
      setInputValue(searchInput(target), name);
      flushSync();
      target
        .querySelector<HTMLButtonElement>('[data-action="create-custom"]')!
        .click();
      flushSync();
    };
    const customNames = () =>
      Array.from(
        target.querySelectorAll<HTMLInputElement>(
          'input[aria-label="Nom du matériel"]',
        ),
      ).map((i) => i.value);

    createFromSearch("Truc improvisé");
    createFromSearch("Bidule neuf");
    // Renommée vers un nom déjà inventorié, la seconde ligne le devient.
    const renamed = Array.from(
      target.querySelectorAll<HTMLInputElement>(
        'input[aria-label="Nom du matériel"]',
      ),
    ).find((i) => i.value === "Bidule neuf")!;
    setInputValue(renamed, "Gamelle Inox 50L");
    flushSync();
    expect(customNames()).toContain("Truc improvisé");

    filterToggle(target, "Inventorié").click();
    flushSync();
    expect(filterToggle(target, "Inventorié").checked).toBe(true);
    // Catalogue : seul l'item possédé survit au filtre.
    expect(findRow(target, "Gamelle Inox 50L")).toBeTruthy();
    expect(target.textContent).not.toContain("Gamelle Inox 20L");
    // Custom : la renommée inventoriée reste, l'improvisée est masquée.
    expect(customNames()).toEqual(["Gamelle Inox 50L"]);

    filterToggle(target, "Inventorié").click();
    flushSync();
    expect(filterToggle(target, "Inventorié").checked).toBe(false);
    expect(target.textContent).toContain("Gamelle Inox 20L");
    expect(customNames()).toContain("Truc improvisé");
  });

  it("groupe catalogue desktop : déplié par défaut, repliable au clic sur l'en-tête", () => {
    const target = mountModal();
    const header = Array.from(target.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Cuisine"),
    );
    expect(header).toBeTruthy();
    expect(findRow(target, "Gamelle Inox 50L")).toBeTruthy();

    header!.click();
    flushSync();
    expect(target.textContent).not.toContain("Gamelle Inox 50L");

    header!.click();
    flushSync();
    expect(findRow(target, "Gamelle Inox 50L")).toBeTruthy();
  });
});
