/**
 * @vitest-environment jsdom
 */

/**
 * MaterielStore — write paths loan ↔ event_materiel (tickets 03 et 20).
 *
 * Seam : vrai store + vrai pb-sync + transport PB factice (sans réseau),
 * fake-indexeddb pour le vrai Dexie. Même machinerie que
 * products-store-create.test.ts.
 *
 * Contrat (ticket 20) : le prêt et sa projection event_materiel partent dans
 * UN lot multi-collections (une transaction serveur). Un échec ne laisse ni
 * prêt fantôme ni projection orpheline — il n'y a plus de compensation.
 *
 *  - createLoan avec event : prêt ET lignes event_materiel (header +
 *    allocation) créés ensemble, visibles sans refresh
 *  - createLoan resoumis avec la même intention : un seul prêt, une seule
 *    projection (réparation par relecture, jamais de doublon)
 *  - échec d'une création event_materiel : ni prêt ni projection (serveur et
 *    Dexie), l'échec reste à l'appelant
 *  - updateLoan : le prêt et la projection avancent ensemble ; un échec de
 *    projection annule le prêt et remonte `EventMaterielSyncError`
 *  - completeLoanWithReturn : stock, prêt et projection dans le même lot ;
 *    un échec restaure le stock
 *  - deleteLoan / refuseLoan / cancelLoan : nettoyage des projections et
 *    changement du prêt dans le même lot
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
import { currentFakePb, pbDate } from "./harness/stub-pb";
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

async function seedAndInitialize(): Promise<void> {
  currentFakePb().seed("materiel", [makeMaterielRecord()]);
  currentFakePb().seed("materiel_loan", []);
  await materielStore.initialize();
  await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
  // Amorçage : laisse le miroir du seed se propager avant le scénario.
  await waitForTick(5);
}

async function serverLoans(): Promise<Array<Record<string, unknown>>> {
  return pb.collection("materiel_loan").getFullList();
}

async function serverItems(): Promise<Array<Record<string, unknown>>> {
  return pb.collection("event_materiel").getFullList();
}

describe("MaterielStore — loan ↔ event_materiel (write paths)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await materielStore.destroy();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  it("createLoan avec event : prêt + lignes event_materiel créés serveur, visibles sans refresh", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());

    // Le prêt existe côté serveur (id PB natif) et porte l'event
    expect(loan.id).toMatch(/^[a-z0-9]{15}$/);
    const loans = await serverLoans();
    expect(loans).toHaveLength(1);
    expect(loans[0].eventId).toBe(TEST_EVENT_ID);
    expect(loans[0].borrowerUser).toBe(USER_ID);

    // La projection event_materiel est créée (header + allocation) SANS refresh
    const items = await serverItems();
    expect(items).toHaveLength(2);
    const header = items.find((i) => !i.groupId);
    const allocation = items.find((i) => i.groupId);
    expect(header?.status).toBe("to_find");
    expect(allocation?.status).toBe("confirmed");
    expect(allocation?.groupId).toBe(header?.id);
    expect(allocation?.loanId).toBe(loan.id);
    expect(allocation?.sourceMaterielId).toBe(TEST_MATERIEL_ID);

    await waitForCondition(
      () => eventMaterielStore.items.length === 2,
      "la projection locale de la création est propagée",
    );
    const localItems = eventMaterielStore.items;
    expect(localItems).toHaveLength(2);
    const alloc = localItems.find((i) => i.groupId);
    expect(alloc?.loanId).toBe(loan.id);

    expect(materielStore.error).toBeNull();
  });

  it("createLoan resoumis avec la même intention : un seul prêt, une seule projection", async () => {
    await seedAndInitialize();

    const intent = new IntentKey("t20:loan:retry");

    const first = await materielStore.createLoan(loanPayload(), intent);
    const second = await materielStore.createLoan(loanPayload(), intent);

    expect(second.id).toBe(first.id);
    expect(await serverLoans()).toHaveLength(1);
    // Le rejeu retrouve la projection du premier lot (même appariement) —
    // il ne la recrée pas.
    expect(await serverItems()).toHaveLength(2);
    await waitForCondition(
      () => eventMaterielStore.items.length === 2,
      "la projection du premier lot est propagée",
    );
    expect(eventMaterielStore.items).toHaveLength(2);
  });

  it("createLoan : échec event_materiel → ni prêt ni projection (atomicité)", async () => {
    await seedAndInitialize();
    // Le lot envoie le prêt puis la projection : l'échec de la seconde
    // collection annule la première.
    currentFakePb().failBatchAt("event_materiel", 0);

    await expect(
      materielStore.createLoan(loanPayload()),
    ).rejects.toBeInstanceOf(EventMaterielSyncError);

    // Observation bornée : l'atomicité se prouve par l'absence de prêt et de
    // projection des deux côtés — aucune propagation positive à attendre.
    await waitForTick(5);

    // Aucun prêt fantôme : ni serveur ni Dexie, et aucune projection.
    expect(await serverLoans()).toHaveLength(0);
    expect(await db.materielLoans.toArray()).toHaveLength(0);
    expect(await serverItems()).toHaveLength(0);
    expect(await db.eventMateriels.toArray()).toHaveLength(0);

    // L'échec reste à l'appelant (modal) — pas d'alerte globale sur les pages
    expect(materielStore.error).toBeNull();
  });

  it("updateLoan : prêt et projection avancent ensemble", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant l'update observé.
    await waitForTick(5);

    await materielStore.updateLoan(loan.id, {
      materiels: [{ ...LOAN_ITEM, quantity: 3 }],
    });
    await waitForCondition(
      () =>
        eventMaterielStore.items.find((item) => item.groupId)?.quantity === 3,
      "la projection mise à jour est propagée",
    );

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([{ ...LOAN_ITEM, quantity: 3 }]);

    const allocation = (await serverItems()).find((i) => i.groupId);
    expect(allocation?.quantity).toBe(3);
  });

  it("updateLoan : liste de matériels vidée → projection retirée", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    await waitForCondition(
      () =>
        materielStore.getLoanById(loan.id)?.eventId === TEST_EVENT_ID &&
        eventMaterielStore.items.length === 2,
      "le prêt et sa projection de la création sont propagés",
    );
    expect(await serverItems()).toHaveLength(2);

    await materielStore.updateLoan(loan.id, { materiels: [] });
    // Observation bornée : la projection retirée se prouve par des absences
    // (serveur et miroir) — aucune propagation positive à attendre.
    await waitForTick(5);

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([]);
    expect(await serverItems()).toHaveLength(0);
    expect(await db.eventMateriels.toArray()).toHaveLength(0);
  });

  it("updateLoan : échec de projection → prêt annulé, erreur typée, pas de pollution globale", async () => {
    await seedAndInitialize();

    // Prêt créé SANS event (aucune projection au create)
    const loan = await materielStore.createLoan({
      ...loanPayload(),
      eventId: null,
      eventName: null,
    });
    // Amorçage : laisse la création se poser avant l'échec injecté.
    await waitForTick(5);

    currentFakePb().failBatchAt("event_materiel", 0);

    let thrown: unknown = null;
    try {
      await materielStore.updateLoan(loan.id, {
        eventId: TEST_EVENT_ID,
        eventName: "T12 Harness Event",
        materiels: [LOAN_ITEM],
      });
    } catch (err) {
      thrown = err;
    }

    // Erreur typée : l'appelant porte le message métier
    expect(thrown).toBeInstanceOf(EventMaterielSyncError);

    // Observation bornée : le prêt annulé et l'absence de projection sont des
    // non-changements — aucune propagation positive à attendre.
    await waitForTick(5);

    // Le prêt N'EST PAS mis à jour : rien ne diverge de la projection.
    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.eventId).toBeNull();
    const localLoan = await db.materielLoans.get(loan.id);
    expect(localLoan?.eventId).toBeNull();
    expect(await serverItems()).toHaveLength(0);
    expect(await db.eventMateriels.toArray()).toHaveLength(0);

    // Rien de fuyant vers les pages loan/materiel
    expect(materielStore.error).toBeNull();
  });

  it("updateLoan : réponse perdue committée → miroir réconcilié, succès rendu", async () => {
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant la réponse perdue.
    await waitForTick(5);

    // Le prochain lot committe côté serveur mais sa réponse est perdue :
    // le client ne sait pas si l'écriture a eu lieu.
    currentFakePb().loseNextBatchResponse();

    await expect(
      materielStore.updateLoan(loan.id, {
        materiels: [{ ...LOAN_ITEM, quantity: 3 }],
      }),
    ).resolves.toBeUndefined();

    // Le serveur porte la modification ET le miroir la relit (pas de rollback
    // mensonger) ; la projection est réconciliée dans la même foulée.
    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([{ ...LOAN_ITEM, quantity: 3 }]);
    const local = await db.materielLoans.get(loan.id);
    expect((local?.materiels as MaterielLoanItem[])[0].quantity).toBe(3);

    const items = await serverItems();
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.groupId)?.quantity).toBe(3);
    await waitForCondition(
      () =>
        eventMaterielStore.items.find((item) => item.groupId)?.quantity === 3,
      "la projection réconciliée est propagée",
    );
    expect(eventMaterielStore.items.find((i) => i.groupId)?.quantity).toBe(3);
    expect(await db.eventMateriels.toArray()).toHaveLength(2);
    expect(materielStore.error).toBeNull();
  });

  it("updateLoan : réponse perdue sur changement d'event → anciennes projections purgées du miroir", async () => {
    const otherEventId = "t12event0000002";
    await seedAndInitialize();

    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant la réponse perdue.
    await waitForTick(5);

    currentFakePb().loseNextBatchResponse();

    await expect(
      materielStore.updateLoan(loan.id, {
        eventId: otherEventId,
        eventName: "Other event",
        materiels: [LOAN_ITEM],
      }),
    ).resolves.toBeUndefined();
    await waitForCondition(async () => {
      const local = await db.eventMateriels.toArray();
      return (
        local.length === 2 &&
        local.every((item) => item.eventId === otherEventId)
      );
    }, "le miroir suit la vérité serveur après la réponse perdue");

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.eventId).toBe(otherEventId);

    const items = await pb.collection("event_materiel").getFullList();
    expect(items.filter((i) => i.eventId === TEST_EVENT_ID)).toHaveLength(0);
    expect(items.filter((i) => i.eventId === otherEventId)).toHaveLength(2);

    // Le miroir suit la vérité serveur : les lignes de l'ancien event,
    // restaurées par le rollback, sont purgées par la réconciliation.
    const local = await db.eventMateriels.toArray();
    expect(local).toHaveLength(2);
    expect(local.every((i) => i.eventId === otherEventId)).toBe(true);
  });

  it("createLoan trop volumineux : message métier actionnable, aucun envoi", async () => {
    await seedAndInitialize();
    const materiels: MaterielLoanItem[] = Array.from(
      { length: 25 },
      (_, index) => ({
        materielId: `t12bulk${String(index).padStart(8, "0")}`,
        materielName: `Bulk-${String(index).padStart(2, "0")}`,
        quantity: 1,
      }),
    );

    let thrown: unknown = null;
    try {
      await materielStore.createLoan(loanPayload(materiels));
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(EventMaterielSyncError);
    expect((thrown as Error).message).toContain("trop de matériels");
    expect(((thrown as Error).cause as Error)?.name).toBe(
      "SyncBatchLimitError",
    );
    // Refusé AVANT l'envoi : jamais découpé, rien de committé.
    expect(await serverLoans()).toHaveLength(0);
    expect(await serverItems()).toHaveLength(0);
    expect(await db.materielLoans.toArray()).toHaveLength(0);
  });

  it("completeLoanWithReturn : stock, prêt et projection dans le même lot", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant le retour observé.
    await waitForTick(5);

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
  });

  it("completeLoanWithReturn : échec du prêt → le stock est restauré", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant l'échec injecté.
    await waitForTick(5);

    // Index 0 = mise à jour de stock, 1 = prêt, 2 = projection.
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

  it("deleteLoan : prêt et projections retirés dans le même lot", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    await waitForCondition(
      () =>
        materielStore.getLoanById(loan.id)?.eventId === TEST_EVENT_ID &&
        eventMaterielStore.items.length === 2,
      "le prêt et sa projection de la création sont propagés",
    );
    expect(await serverItems()).toHaveLength(2);

    await materielStore.deleteLoan(loan.id);
    // Observation bornée : le prêt et ses projections retirés se prouvent par
    // des absences — aucune propagation positive à attendre.
    await waitForTick(5);

    expect(await serverLoans()).toHaveLength(0);
    expect(await serverItems()).toHaveLength(0);
    expect(await db.eventMateriels.toArray()).toHaveLength(0);
  });

  it("deleteLoan : échec du delete → les projections sont restaurées, le prêt reste", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant l'échec injecté.
    await waitForTick(5);

    // Les retraits de projection occupent les premiers index ; le delete du
    // prêt est la dernière sous-requête.
    currentFakePb().failBatchAt("materiel_loan", 0);

    await expect(materielStore.deleteLoan(loan.id)).rejects.toBeInstanceOf(
      EventMaterielSyncError,
    );
    // L'appelant porte le message : `#error` reste hors contrat (ADR 0009 §4).
    expect(materielStore.error).toBeNull();
    // Observation bornée : la restauration des projections est un
    // non-changement — aucune propagation positive à attendre.
    await waitForTick(5);

    expect(await serverLoans()).toHaveLength(1);
    expect(await serverItems()).toHaveLength(2);
    expect(await db.eventMateriels.toArray()).toHaveLength(2);
  });

  it("refuseLoan : statut refusé et projections retirés ensemble", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant le refus observé.
    await waitForTick(5);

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
    expect(await serverItems()).toHaveLength(0);
    expect(await db.eventMateriels.toArray()).toHaveLength(0);
  });

  it("cancelLoan : échec de la mise à jour du prêt → projections conservées", async () => {
    await seedAndInitialize();
    const loan = await materielStore.createLoan(loanPayload());
    // Amorçage : laisse la création se poser avant l'échec injecté.
    await waitForTick(5);

    currentFakePb().failBatchAt("materiel_loan", 0);

    await expect(materielStore.cancelLoan(loan.id)).rejects.toBeInstanceOf(
      EventMaterielSyncError,
    );
    // Observation bornée : les projections conservées sont un non-changement
    // — aucune propagation positive à attendre.
    await waitForTick(5);

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.status).toBe("accepted");
    expect(await serverItems()).toHaveLength(2);
    expect(await db.eventMateriels.toArray()).toHaveLength(2);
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
