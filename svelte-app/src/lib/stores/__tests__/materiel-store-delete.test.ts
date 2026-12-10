/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielStore — suppression refusée par le serveur.
 *
 * Seam : vrai store + vrai pb-sync + transport PB factice (sans réseau),
 * fake-indexeddb pour le vrai Dexie. Le 400 est injecté sur `delete` de la
 * collection `materiel`, comme le renvoie le hook `onRecordDeleteRequest`
 * quand un prêt actif référence encore le matériel.
 *
 * Contrats épinglés :
 *  - l'erreur remonte typée (RecordReferencedError), pas un rejet brut ;
 *  - `#error` global reste null : l'échec appartient à la modale, pas aux
 *    pages matériel/prêts ;
 *  - l'état local revient au serveur (row restaurée, matériel toujours
 *    visible après le tick du liveQuery) ;
 *  - le message utilisateur est décidé côté app (resolveMaterielDeleteError).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "testuser12345678",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { makeMaterielRecord, TEST_MATERIEL_ID } from "./harness/fixtures";
import {
  materielStore,
  resolveMaterielDeleteError,
} from "$lib/stores/MaterielStore.svelte";
import { RecordReferencedError } from "$lib/db-sync/pb-sync";

interface ServerRejection extends Error {
  status: number;
  response: unknown;
}

/** Forme d'un refus PB : 400 sans erreur de champ (hook de garde). */
function referencedRejection(): ServerRejection {
  const err = new Error(
    "Ce matériel est encore prêté (emprunt actif).",
  ) as ServerRejection;
  err.status = 400;
  err.response = {
    code: 400,
    message: "Failed to delete record.",
    data: {},
  };
  return err;
}

/** Rejette le delete de la collection `materiel` (les autres appels passent). */
function rejectMaterielDeletes(error: Error): void {
  const fake = currentFakePb();
  const original = fake.collection.bind(fake);
  vi.spyOn(fake, "collection").mockImplementation(((name: string) => {
    const collection = original(name);
    if (name !== "materiel") return collection;
    return {
      ...collection,
      delete: vi.fn().mockRejectedValue(error),
    };
  }) as typeof fake.collection);
}

describe("MaterielStore — suppression refusée", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await materielStore.destroy();
    await clearDexie();
  });

  it("400 sur delete → erreur typée, #error null, matériel restauré", async () => {
    currentFakePb().seed("materiel", [makeMaterielRecord()]);
    await materielStore.initialize();
    await waitForTick(5);

    rejectMaterielDeletes(referencedRejection());

    const failure = materielStore.deleteMateriel(TEST_MATERIEL_ID);
    await expect(failure).rejects.toBeInstanceOf(RecordReferencedError);
    await expect(failure).rejects.toMatchObject({
      collectionId: "materiel",
      recordId: TEST_MATERIEL_ID,
      status: 400,
    });

    // L'erreur ne doit pas devenir l'alerte globale des pages.
    expect(materielStore.error).toBeNull();

    // Rollback optimiste : la ligne locale et le serveur gardent le matériel.
    expect(
      await currentFakePb().collection("materiel").getOne(TEST_MATERIEL_ID),
    ).toBeDefined();
    await waitForTick(5);
    expect(materielStore.getMaterielById(TEST_MATERIEL_ID)).toBeDefined();
  });

  it("delete accepté → le matériel disparaît localement", async () => {
    currentFakePb().seed("materiel", [makeMaterielRecord()]);
    await materielStore.initialize();
    await waitForTick(5);

    await materielStore.deleteMateriel(TEST_MATERIEL_ID);
    await waitForTick(5);

    expect(materielStore.error).toBeNull();
    expect(materielStore.getMaterielById(TEST_MATERIEL_ID)).toBeUndefined();
  });
});

describe("resolveMaterielDeleteError — message métier", () => {
  it("traduit un refus de référence en message compréhensible", () => {
    const message = resolveMaterielDeleteError(
      new RecordReferencedError({
        collectionId: "materiel",
        recordId: TEST_MATERIEL_ID,
        status: 400,
      }),
    );
    expect(message).toContain("encore prêté");
    expect(message).toContain("emprunt");
  });

  it("laisse les erreurs non classées au libellé générique", () => {
    expect(resolveMaterielDeleteError(new Error("boom"))).toBeUndefined();
  });
});
