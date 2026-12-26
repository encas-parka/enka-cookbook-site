/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielStore — cycles de prêt sans écriture client `event_materiel`.
 *
 * Seam : vrai store + vrai pb-sync + transport PB factice (sans réseau),
 * fake-indexeddb pour le vrai Dexie. La projection `event_materiel` d'un prêt
 * lié est écrite par le serveur (hook de requête, dans la transaction du
 * prêt) et arrive au client par le delta / SSE : le client n'écrit que
 * `materiel_loan` (et `materiel` au retour).
 *
 * Contrats épinglés :
 *  - création, mise à jour d'items, changement d'événement, retour,
 *    refus/annulation, suppression : aucune écriture `event_materiel` (ni
 *    collection directe, ni lot) ;
 *  - le JSON `materiels` du prêt reste la source ;
 *  - réponse perdue : intention de création ou relecture serveur retrouve
 *    l'état committé ;
 *  - échec d'un lot : ni stock ni prêt à moitié appliqués.
 */

// Mocks MUST be declared before importing the store under test
// (Vitest hoists `vi.mock` calls to the top of the file).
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
import { currentFakePb, pbDate, type FakePocketBase } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import {
  makeLoanRecord,
  makeMaterielRecord,
  TEST_EVENT_ID,
  TEST_MATERIEL_ID,
  TEST_TEAM_ID,
} from "./harness/fixtures";
import {
  materielStore,
  EventMaterielSyncError,
} from "$lib/stores/MaterielStore.svelte";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { IntentKey } from "$lib/db-sync/intent-key";
import { db, pb } from "$lib/db-sync/pb-sync";
import type { MaterielLoanItem } from "$lib/types/materiel.types";

const USER_ID = "testuser12345678";

const LOAN_PERIOD = {
  startDate: "2026-12-19",
  endDate: "2026-12-21",
};

const LOAN_ITEM: MaterielLoanItem = {
  materielId: TEST_MATERIEL_ID,
  materielName: "Gastro 1/1",
  quantity: 2,
};

function loanPayload(materiels: MaterielLoanItem[] = [LOAN_ITEM]) {
  return {
    ...LOAN_PERIOD,
    responsibleId: USER_ID,
    responsibleName: "test-user",
    ownerId: TEST_TEAM_ID,
    ownerName: "Team One",
    materiels,
    status: "accepted" as const,
    eventId: TEST_EVENT_ID,
    eventName: "T12 Harness Event",
  };
}

/**
 * Capte toute écriture `event_materiel` émise par le client — collection
 * directe ET lot multi-collections (`createSyncBatch` passe par `createBatch`).
 */
function trackEventMaterielWrites(fakePb: FakePocketBase): {
  writes: Array<{ via: "collection" | "batch"; op: string }>;
} {
  const writes: Array<{ via: "collection" | "batch"; op: string }> = [];

  const originalCollection = fakePb.collection.bind(fakePb);
  vi.spyOn(fakePb, "collection").mockImplementation(((name: string) => {
    const col = originalCollection(name);
    if (name !== "event_materiel") return col;
    return {
      ...col,
      create: async (data: Record<string, unknown>) => {
        writes.push({ via: "collection", op: "create" });
        return col.create(data);
      },
      update: async (id: string, data: Record<string, unknown>) => {
        writes.push({ via: "collection", op: "update" });
        return col.update(id, data);
      },
      delete: async (id: string) => {
        writes.push({ via: "collection", op: "delete" });
        return col.delete(id);
      },
    };
  }) as typeof fakePb.collection);

  const originalCreateBatch = fakePb.createBatch.bind(fakePb);
  vi.spyOn(fakePb, "createBatch").mockImplementation(() => {
    const batch = originalCreateBatch();
    const originalBatchCollection = batch.collection.bind(batch);
    batch.collection = ((name: string) => {
      const sub = originalBatchCollection(name);
      if (name !== "event_materiel") return sub;
      return {
        ...sub,
        create: (data: Record<string, unknown> = {}) => {
          writes.push({ via: "batch", op: "create" });
          return sub.create(data);
        },
        update: (id: string, data: Record<string, unknown> = {}) => {
          writes.push({ via: "batch", op: "update" });
          return sub.update(id, data);
        },
        upsert: (data: Record<string, unknown> = {}) => {
          writes.push({ via: "batch", op: "upsert" });
          return sub.upsert(data);
        },
        delete: (id: string) => {
          writes.push({ via: "batch", op: "delete" });
          return sub.delete(id);
        },
      };
    }) as typeof batch.collection;
    return batch;
  });

  return { writes };
}

async function seedAndInitialize(): Promise<void> {
  currentFakePb().seed("materiel", [makeMaterielRecord()]);
  currentFakePb().seed("materiel_loan", []);
  currentFakePb().seed("event_materiel", []);
  await materielStore.initialize();
  await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
  // Amorçage : laisse le miroir du seed se propager avant le scénario.
  await waitForTick(5);
}

/** Précondition d'action : l'état consommé par le store, pas un simple délai. */
async function waitForLocalLoan(loanId: string): Promise<void> {
  await waitForCondition(
    () => materielStore.getLoanById(loanId) !== undefined,
    "le prêt local est propagé",
  );
}

async function serverLoans(): Promise<Array<Record<string, unknown>>> {
  return pb.collection("materiel_loan").getFullList();
}

async function serverItems(): Promise<Array<Record<string, unknown>>> {
  return pb.collection("event_materiel").getFullList();
}

describe("MaterielStore — cycles de prêt sans écriture client event_materiel", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await materielStore.destroy();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  it("createLoan avec event : prêt créé, JSON materiels source, aucune écriture event_materiel", async () => {
    await seedAndInitialize();
    const { writes } = trackEventMaterielWrites(currentFakePb());

    const loan = await materielStore.createLoan(loanPayload());

    expect(loan.id).toMatch(/^[a-z0-9]{15}$/);
    const loans = await serverLoans();
    expect(loans).toHaveLength(1);
    expect(loans[0].eventId).toBe(TEST_EVENT_ID);
    expect(loans[0].borrowerUser).toBe(USER_ID);
    expect(loans[0].materiels).toEqual([LOAN_ITEM]);
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
    expect(materielStore.error).toBeNull();
  });

  it("createLoan resoumis avec la même intention : un seul prêt, aucune écriture event_materiel", async () => {
    await seedAndInitialize();
    const { writes } = trackEventMaterielWrites(currentFakePb());

    const intent = new IntentKey("t20:loan:retry");

    const first = await materielStore.createLoan(loanPayload(), intent);
    const second = await materielStore.createLoan(loanPayload(), intent);

    expect(second.id).toBe(first.id);
    expect(await serverLoans()).toHaveLength(1);
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("createLoan : échec serveur → aucun prêt committé, erreur remontée", async () => {
    await seedAndInitialize();
    currentFakePb().failBatchAt("materiel_loan", 0);

    await expect(materielStore.createLoan(loanPayload())).rejects.toThrow(
      /Batch transaction failed/,
    );

    // Observation bornée : l'absence de prêt est un non-changement — aucune
    // propagation positive à attendre.
    await waitForTick(5);

    expect(await serverLoans()).toHaveLength(0);
    expect(await db.materielLoans.toArray()).toHaveLength(0);
    // L'échec reste à l'appelant (modal) — pas d'alerte globale sur les pages
    expect(materielStore.error).toBeNull();
  });

  it("updateLoan : mise à jour d'items → prêt à jour, aucune écriture event_materiel", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    await materielStore.updateLoan(loan.id, {
      materiels: [{ ...LOAN_ITEM, quantity: 3 }],
    });
    await waitForCondition(
      () =>
        materielStore.getLoanById(loan.id)?.materielItems[0]?.quantity === 3,
      "le prêt mis à jour est propagé",
    );

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([{ ...LOAN_ITEM, quantity: 3 }]);
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("updateLoan : liste de matériels vidée → JSON vidé, aucune écriture event_materiel", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    await materielStore.updateLoan(loan.id, { materiels: [] });
    await waitForCondition(
      () => materielStore.getLoanById(loan.id)?.materielItems.length === 0,
      "le prêt vidé est propagé",
    );

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([]);
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("updateLoan : changement d'événement → seule la ligne materiel_loan est écrite", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const otherEventId = "t12event0000002";
    const { writes } = trackEventMaterielWrites(currentFakePb());

    await materielStore.updateLoan(loan.id, {
      eventId: otherEventId,
      eventName: "Other event",
      materiels: [LOAN_ITEM],
    });
    await waitForCondition(
      () => materielStore.getLoanById(loan.id)?.eventId === otherEventId,
      "le nouveau lien est propagé",
    );

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.eventId).toBe(otherEventId);
    expect(server.eventName).toBe("Other event");
    expect(writes).toEqual([]);
  });

  it("updateLoan : échec du lot → prêt intact, erreur typée, pas de pollution globale", async () => {
    await seedAndInitialize();

    // Prêt créé SANS event
    const loan = await materielStore.createLoan({
      ...loanPayload(),
      eventId: null,
      eventName: null,
    });
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    currentFakePb().failBatchAt("materiel_loan", 0);

    await expect(
      materielStore.updateLoan(loan.id, {
        eventId: TEST_EVENT_ID,
        eventName: "T12 Harness Event",
        materiels: [LOAN_ITEM],
      }),
    ).rejects.toBeInstanceOf(EventMaterielSyncError);

    // Observation bornée : le prêt annulé est un non-changement — aucune
    // propagation positive à attendre.
    await waitForTick(5);

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.eventId).toBeNull();
    const localLoan = await db.materielLoans.get(loan.id);
    expect(localLoan?.eventId).toBeNull();
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);

    // Rien de fuyant vers les pages loan/materiel
    expect(materielStore.error).toBeNull();
  });

  it("updateLoan : réponse perdue committée → miroir du prêt réconcilié, succès rendu", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    // Le prochain lot committe côté serveur mais sa réponse est perdue :
    // le client ne sait pas si l'écriture a eu lieu.
    currentFakePb().loseNextBatchResponse();

    await expect(
      materielStore.updateLoan(loan.id, {
        materiels: [{ ...LOAN_ITEM, quantity: 3 }],
      }),
    ).resolves.toBeUndefined();

    // Le serveur porte la modification ET le miroir la relit (pas de rollback
    // mensonger).
    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([{ ...LOAN_ITEM, quantity: 3 }]);
    const local = await db.materielLoans.get(loan.id);
    expect((local?.materiels as MaterielLoanItem[])[0].quantity).toBe(3);
    expect(writes).toEqual([]);
    expect(materielStore.error).toBeNull();
  });

  it("updateLoan : réponse perdue sur changement d'événement → le miroir du prêt suit le serveur", async () => {
    const otherEventId = "t12event0000002";
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    currentFakePb().loseNextBatchResponse();

    await expect(
      materielStore.updateLoan(loan.id, {
        eventId: otherEventId,
        eventName: "Other event",
        materiels: [LOAN_ITEM],
      }),
    ).resolves.toBeUndefined();
    await waitForCondition(
      () => materielStore.getLoanById(loan.id)?.eventId === otherEventId,
      "le miroir suit la vérité serveur après la réponse perdue",
    );

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.eventId).toBe(otherEventId);
    const local = await db.materielLoans.get(loan.id);
    expect(local?.eventId).toBe(otherEventId);
    expect(writes).toEqual([]);
  });

  it("createLoan avec 25 matériels : un seul enregistrement, aucune écriture event_materiel", async () => {
    await seedAndInitialize();
    const { writes } = trackEventMaterielWrites(currentFakePb());
    const materiels: MaterielLoanItem[] = Array.from(
      { length: 25 },
      (_, index) => ({
        materielId: `t12bulk${String(index).padStart(8, "0")}`,
        materielName: `Bulk-${String(index).padStart(2, "0")}`,
        quantity: 1,
      }),
    );

    const loan = await materielStore.createLoan(loanPayload(materiels));

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual(materiels);
    expect(writes).toEqual([]);
  });

  it("completeLoanWithReturn : stock et prêt dans le même lot, aucune écriture event_materiel", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    await materielStore.completeLoanWithReturn(loan.id, {
      materiels: [{ ...LOAN_ITEM, lostQuantity: 1, brokenQuantity: 1 }],
      returnNotes: "Un perdu, un cassé",
    });
    await waitForCondition(async () => {
      const stock = await db.materiels.get(TEST_MATERIEL_ID);
      return stock?.quantity === 4 && stock?.repairQuantity === 1;
    }, "le stock local reflète le retour");

    const stock = await db.materiels.get(TEST_MATERIEL_ID);
    expect(stock?.quantity).toBe(4);
    expect(stock?.repairQuantity).toBe(1);

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.status).toBe("completed");
    expect(server.returnNotes).toBe("Un perdu, un cassé");
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("completeLoanWithReturn : échec du prêt → le stock est restauré", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);

    // Index 0 = mise à jour de stock, 1 = prêt.
    currentFakePb().failBatchAt("materiel_loan", 0);

    await expect(
      materielStore.completeLoanWithReturn(loan.id, {
        materiels: [{ ...LOAN_ITEM, lostQuantity: 1 }],
      }),
    ).rejects.toBeInstanceOf(EventMaterielSyncError);

    const stock = await db.materiels.get(TEST_MATERIEL_ID);
    expect(stock?.quantity).toBe(5);
    // Le fixture ne porte pas repairQuantity : le snapshot restauré n'en a pas.
    expect(stock?.repairQuantity ?? 0).toBe(0);
    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.status).toBe("accepted");
  });

  it("deleteLoan : prêt supprimé, aucune écriture event_materiel", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    await materielStore.deleteLoan(loan.id);
    // Observation bornée : le prêt supprimé se prouve par une absence — aucune
    // propagation positive à attendre.
    await waitForTick(5);

    expect(await serverLoans()).toHaveLength(0);
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("deleteLoan : échec du delete → le prêt reste", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    currentFakePb().failBatchAt("materiel_loan", 0);

    await expect(materielStore.deleteLoan(loan.id)).rejects.toBeInstanceOf(
      EventMaterielSyncError,
    );
    // L'appelant porte le message : `#error` reste hors contrat (ADR 0009 — canal par information).
    expect(materielStore.error).toBeNull();
    // Observation bornée : la restauration du prêt est un non-changement —
    // aucune propagation positive à attendre.
    await waitForTick(5);

    expect(await serverLoans()).toHaveLength(1);
    expect(await db.materielLoans.toArray()).toHaveLength(1);
    expect(writes).toEqual([]);
  });

  it("refuseLoan : statut refusé, aucune écriture event_materiel", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    await materielStore.refuseLoan(loan.id);
    await waitForCondition(
      () =>
        currentFakePb()
          .records("materiel_loan")
          .find((record) => record.id === loan.id)?.status === "refused",
      "le prêt est refusé côté serveur",
    );

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.status).toBe("refused");
    expect(server.completedById).toBe(USER_ID);
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("cancelLoan : statut annulé, aucune écriture event_materiel", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    await waitForLocalLoan(loan.id);
    const { writes } = trackEventMaterielWrites(currentFakePb());

    await materielStore.cancelLoan(loan.id);
    await waitForCondition(
      () =>
        currentFakePb()
          .records("materiel_loan")
          .find((record) => record.id === loan.id)?.status === "canceled",
      "le prêt est annulé côté serveur",
    );

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.status).toBe("canceled");
    expect(server.completedById).toBe(USER_ID);
    expect(await serverItems()).toHaveLength(0);
    expect(writes).toEqual([]);
  });

  it("fraîcheur : syncRevalidate ramène les prêts serveur dans le socle des conflits", async () => {
    await seedAndInitialize();

    let avail = materielStore
      .getAvailableMaterielsForPeriod(TEST_TEAM_ID, "2026-12-18", "2026-12-22")
      .find((m) => m.id === TEST_MATERIEL_ID);
    expect(avail?.availableForPeriod).toBe(5);

    // Un autre user réserve 3 pièces côté serveur (autre device) — updated
    // frais pour franchir le curseur delta
    currentFakePb().putRecord(
      "materiel_loan",
      makeLoanRecord({ updated: pbDate(new Date(Date.now() + 60_000)) }),
    );

    // Stale tant que pas de resync — c'est le modal qui le déclenche à l'ouverture
    avail = materielStore
      .getAvailableMaterielsForPeriod(TEST_TEAM_ID, "2026-12-18", "2026-12-22")
      .find((m) => m.id === TEST_MATERIEL_ID);
    expect(avail?.availableForPeriod).toBe(5);

    await materielStore.syncRevalidate();
    await waitForCondition(
      () =>
        materielStore
          .getAvailableMaterielsForPeriod(
            TEST_TEAM_ID,
            "2026-12-18",
            "2026-12-22",
          )
          .find((m) => m.id === TEST_MATERIEL_ID)?.availableForPeriod === 2,
      "la revalidation ramène le prêt serveur dans le socle",
    );
    avail = materielStore
      .getAvailableMaterielsForPeriod(TEST_TEAM_ID, "2026-12-18", "2026-12-22")
      .find((m) => m.id === TEST_MATERIEL_ID);
    expect(avail?.availableForPeriod).toBe(2);
  });
});
