/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielModal — suppression refusée (docs/svelte-app-testing.md).
 *
 * Seam : vraie modale + vrai MaterielStore + stub-pb + fake-indexeddb. Le
 * refus est un `RecordReferencedError` (hook serveur : prêt encore actif),
 * injecté sur `materielStore.deleteMateriel`.
 *
 * Contrats épinglés :
 *  - le toast reçoit un résolveur qui rend le message métier, et retombe sur
 *    le libellé générique pour une erreur non classée ;
 *  - la modale reste ouverte après le refus (l'utilisateur peut terminer le
 *    prêt sans re-ouvrir l'écran) ;
 *  - aucune exception non gérée ne fuit du handler de clic.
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
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { waitForTick } from "$lib/stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "$lib/stores/__tests__/harness/wait-for-condition";
import {
  makeMaterielRecord,
  TEST_MATERIEL_ID,
  TEST_TEAM_ID,
} from "$lib/stores/__tests__/harness/fixtures";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import {
  RecordConflictError,
  RecordReferencedError,
} from "$lib/db-sync/pb-sync";
import { cleanupSvelte, getByText, mountSvelte } from "$lib/test/mount-svelte";
import { modalDialog } from "$lib/test/__tests__/modal-harness";
import MaterielModal from "../MaterielModal.svelte";

async function seedAndInit(): Promise<void> {
  currentFakePb().reset();
  await materielStore.destroy();
  await clearDexie();
  currentFakePb().seed("materiel", [makeMaterielRecord()]);
  await materielStore.initialize();
  await waitForTick(5);
}

function mountModal(onClose: () => void): HTMLElement {
  return mountSvelte(MaterielModal, {
    isOpen: true,
    onClose,
    teamId: TEST_TEAM_ID,
    teamName: "Équipe test",
    availableLocations: [],
    materielId: TEST_MATERIEL_ID,
  });
}

describe("MaterielModal — enregistrement refusé", () => {
  beforeEach(async () => {
    toastStub.reset();
    vi.restoreAllMocks();
    await seedAndInit();
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("affiche le message métier d'un conflit, jamais le texte typé anglais", async () => {
    const conflict = new RecordConflictError({
      collectionId: "materiel",
      recordId: TEST_MATERIEL_ID,
      status: 409,
    });
    const updateSpy = vi
      .spyOn(materielStore, "updateMateriel")
      .mockRejectedValue(conflict);

    const target = mountModal(vi.fn());
    await waitForCondition(
      () => target.textContent?.includes("Enregistrer") === true,
      "le formulaire est rendu",
      100,
      flushSync,
    );

    getByText(target, "button", "Enregistrer").click();

    await waitForCondition(
      () =>
        target.textContent?.includes("Ce matériel entre en conflit") === true,
      "le message métier du conflit est rendu",
      100,
      flushSync,
    );
    expect(target.textContent).toContain(
      "Ce matériel entre en conflit avec un enregistrement existant.",
    );
    expect(target.textContent).not.toContain(
      "conflicts with an existing record",
    );
    expect(updateSpy).toHaveBeenCalledWith(
      TEST_MATERIEL_ID,
      expect.objectContaining({ name: expect.any(String) }),
    );
  });
});

describe("MaterielModal — suppression refusée", () => {
  beforeEach(async () => {
    toastStub.reset();
    vi.restoreAllMocks();
    await seedAndInit();
  });

  afterEach(() => {
    cleanupSvelte();
  });

  it("affiche le message métier et garde la modale ouverte", async () => {
    const onClose = vi.fn();
    const rejection = new RecordReferencedError({
      collectionId: "materiel",
      recordId: TEST_MATERIEL_ID,
      status: 400,
    });
    const deleteSpy = vi
      .spyOn(materielStore, "deleteMateriel")
      .mockRejectedValue(rejection);

    const target = mountModal(onClose);
    await waitForCondition(
      () => target.querySelector('button[title="Supprimer"]') !== null,
      "le bouton Supprimer est rendu",
      100,
      flushSync,
    );

    target
      .querySelector<HTMLButtonElement>('button[title="Supprimer"]')!
      .click();
    flushSync();

    // Confirmation : le bouton du ConfirmModal est le dernier « Supprimer ».
    const confirmButtons = [...target.querySelectorAll("button")].filter(
      (button) => button.textContent?.trim() === "Supprimer",
    );
    expect(confirmButtons.length).toBeGreaterThanOrEqual(2);
    confirmButtons[confirmButtons.length - 1]!.click();

    await waitForCondition(
      () => toastStub.track.mock.calls.length > 0,
      "la suppression est partie (toast track)",
      100,
      flushSync,
    );

    const options = toastStub.track.mock.calls[0]![1];
    const resolver = options.error as (err: unknown) => string | undefined;
    expect(deleteSpy).toHaveBeenCalledWith(TEST_MATERIEL_ID);
    expect(resolver(rejection)).toContain("encore prêté");
    // Une cause que le domaine ne reconnaît pas retourne undefined : le
    // service applique alors sa traduction d'action (`describeActionError`).
    expect(resolver(new Error("boom"))).toBeUndefined();

    // Refus : la modale reste ouverte pour que l'utilisateur corrige.
    expect(onClose).not.toHaveBeenCalled();
    await waitForCondition(
      () => modalDialog(target) !== null,
      "la modale reste ouverte",
      100,
      flushSync,
    );
  });
});
