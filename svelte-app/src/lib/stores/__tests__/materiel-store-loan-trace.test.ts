/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielStore — traçabilité des acteurs sur `materiel_loan`.
 *
 * Seam : vrai store + vrai pb-sync + transport PB factice (sans réseau),
 * fake-indexeddb pour le vrai Dexie. Le fake n'exécute pas le hook serveur :
 * il prouve ce que le CLIENT pose (miroir optimiste) ; le hook re-force les
 * mêmes champs depuis la session (voir materiel-loan-trace.test.ts pour la
 * fusion pure côté serveur).
 *
 * Contrat :
 *  - un acteur différent de l'identité de référence laisse UNE entrée
 *    `modifications` (`amended`, ou `accepted` si le patch ne porte que le
 *    statut déclencheur), jamais le responsable lui-même, jamais deux fois
 *    sur la même voie (lot via `#stageLoanWrite`/`stageLoanUpdate`, mono via
 *    `updateLoan`, retrait event via `stageLoanUpdate` direct) ;
 *  - les transitions terminales ne journalisent pas : elles tamponnent
 *    `completedAt`/`completedBy*` (responsable inclus), avec le même instant
 *    que `returnedAt` sur le retour ;
 *  - `createLoan` naît sans entrée ni tampon ; identité de référence
 *    introuvable : abstention.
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
import { currentFakePb } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import { waitForCondition } from "./harness/wait-for-condition";
import {
  makeEventMaterielRecord,
  makeLoanRecord,
  makeMaterielRecord,
  TEST_EM_HEADER_ID,
  TEST_EVENT_ID,
  TEST_LOAN_ID,
  TEST_MATERIEL_ID,
  TEST_TEAM_ID,
} from "./harness/fixtures";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { pb } from "$lib/db-sync/pb-sync";
import type {
  MaterielLoanItem,
  MaterielLoanModification,
} from "$lib/types/materiel.types";
import type { MaterielLoan } from "$lib/types/pb";
import { todayInputDate } from "$lib/utils/date-helpers";

const USER_ID = "testuser12345678";
const OTHER_ID = "otheruser123456";

const SEED_ENTRY: MaterielLoanModification = {
  entryId: "seedentry000001",
  at: "2026-12-01T08:00:00.000Z",
  actorId: "thirdparty12345",
  actorName: "Tierce",
  action: "amended",
};

const LOAN_ITEM: MaterielLoanItem = {
  materielId: TEST_MATERIEL_ID,
  materielName: "Gastro 1/1",
  quantity: 2,
};

/** Prêt seedé dont l'identité de référence est un tiers (l'acteur courant diffère). */
function seededLoan(overrides: Partial<MaterielLoan> = {}): MaterielLoan {
  return makeLoanRecord({
    borrowerUser: OTHER_ID,
    createdBy: OTHER_ID,
    responsibleId: OTHER_ID,
    responsibleName: "other",
    status: "accepted",
    modifications: [SEED_ENTRY],
    materiels: [LOAN_ITEM],
    ...overrides,
  });
}

async function seedAndInitialize(loan: MaterielLoan): Promise<void> {
  currentFakePb().seed("materiel", [makeMaterielRecord()]);
  currentFakePb().seed("materiel_loan", [loan]);
  await materielStore.initialize();
  await waitForCondition(
    () => materielStore.getLoanById(TEST_LOAN_ID) !== undefined,
    "le prêt seedé est propagé au store",
  );
  await waitForTick(2);
}

async function serverLoan(): Promise<Record<string, unknown>> {
  return pb.collection("materiel_loan").getOne(TEST_LOAN_ID);
}

function modificationsOf(
  record: Record<string, unknown>,
): MaterielLoanModification[] {
  return record.modifications as MaterielLoanModification[];
}

/** Harnais event : prêt créé par l'acteur courant pour un responsable tiers. */
async function seedAndInitializeForEvent(): Promise<void> {
  currentFakePb().seed("materiel", [makeMaterielRecord()]);
  currentFakePb().seed("materiel_loan", []);
  await materielStore.initialize();
  await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
  await waitForTick(5);
}

async function createLoanForOtherResponsible() {
  const loan = await materielStore.createLoan({
    startDate: "2026-12-19",
    endDate: "2026-12-21",
    responsibleId: OTHER_ID,
    responsibleName: "other",
    ownerId: TEST_TEAM_ID,
    ownerName: "Team One",
    materiels: [LOAN_ITEM],
    status: "accepted",
    eventId: TEST_EVENT_ID,
    eventName: "T12 Harness Event",
  });
  await waitForCondition(
    () => materielStore.getLoanById(loan.id)?.eventId === TEST_EVENT_ID,
    "le prêt lié à l'événement est propagé",
  );
  return loan;
}

/** Projette une allocation côté serveur et la pousse par realtime (hook simulé). */
async function seedServerProjection(
  loanId: string,
  allocationId = "t12evem00000011",
): Promise<string> {
  const record = makeEventMaterielRecord({
    id: allocationId,
    eventId: TEST_EVENT_ID,
    name: LOAN_ITEM.materielName,
    quantity: LOAN_ITEM.quantity,
    status: "confirmed",
    groupId: TEST_EM_HEADER_ID,
    sourceMaterielId: TEST_MATERIEL_ID,
    loanId,
  });
  currentFakePb().putRecord("event_materiel", record);
  currentFakePb().emit("event_materiel", "create", record);
  await waitForCondition(
    () => eventMaterielStore.items.some((item) => item.id === allocationId),
    "l'allocation projetée par le serveur est propagée",
  );
  return allocationId;
}

describe("MaterielStore — journal modifications (voie mono)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await materielStore.destroy();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  it("acteur tiers : une entrée amended ajoutée, l'entrée seedée conservée", async () => {
    await seedAndInitialize(seededLoan());

    await materielStore.updateLoan(TEST_LOAN_ID, { notes: "Précision" });

    const server = await serverLoan();
    const entries = modificationsOf(server);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toEqual(SEED_ENTRY);
    expect(entries[1].entryId).toMatch(/^[a-z0-9]{15}$/);
    expect(entries[1].actorId).toBe(USER_ID);
    expect(entries[1].actorName).toBe("test-user");
    expect(entries[1].action).toBe("amended");
    expect(Number.isNaN(Date.parse(entries[1].at))).toBe(false);
  });

  it("acteur = identité de référence : aucune entrée", async () => {
    await seedAndInitialize(
      seededLoan({ responsibleId: USER_ID, responsibleName: "test-user" }),
    );

    await materielStore.updateLoan(TEST_LOAN_ID, { notes: "Précision" });

    expect(modificationsOf(await serverLoan())).toEqual([SEED_ENTRY]);
  });

  it("identité de référence introuvable (tout null) : abstention, pas d'entrée", async () => {
    await seedAndInitialize(
      seededLoan({
        responsibleId: null,
        borrowerUser: null,
        createdBy: null,
        modifications: [],
      }),
    );

    await materielStore.updateLoan(TEST_LOAN_ID, { notes: "Précision" });

    expect(modificationsOf(await serverLoan())).toEqual([]);
  });

  it("acceptation seule : action accepted ; acceptation + autre champ : amended", async () => {
    await seedAndInitialize(seededLoan({ status: "asked", modifications: [] }));

    await materielStore.acceptLoan(TEST_LOAN_ID);
    let entries = modificationsOf(await serverLoan());
    expect(entries).toHaveLength(1);
    expect(entries[0].action).toBe("accepted");

    await materielStore.updateLoan(TEST_LOAN_ID, {
      status: "accepted",
      notes: "Confirmé avec précision",
    });
    entries = modificationsOf(await serverLoan());
    expect(entries).toHaveLength(2);
    expect(entries[1].action).toBe("amended");
  });
});

describe("MaterielStore — tampon de clôture (voies mono et retour)", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await materielStore.destroy();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  it("annulation sans event : tampon complet, aucune entrée de journal", async () => {
    await seedAndInitialize(seededLoan());

    await materielStore.cancelLoan(TEST_LOAN_ID);

    const server = await serverLoan();
    expect(server.status).toBe("canceled");
    expect(typeof server.completedAt).toBe("string");
    expect(server.completedById).toBe(USER_ID);
    expect(server.completedByName).toBe("test-user");
    expect(modificationsOf(server)).toEqual([SEED_ENTRY]);
  });

  it("completeLoan : completedAt et returnedAt sont le même instant", async () => {
    await seedAndInitialize(seededLoan());

    await materielStore.completeLoan(TEST_LOAN_ID);

    const server = await serverLoan();
    expect(server.status).toBe("completed");
    expect(server.completedAt).toBe(server.returnedAt);
    expect(server.completedById).toBe(USER_ID);
    expect(server.completedByName).toBe("test-user");
    expect(modificationsOf(server)).toEqual([SEED_ENTRY]);
  });

  it("completeLoanWithReturn : même instant pour returnedAt et completedAt, journal inchangé", async () => {
    await seedAndInitialize(seededLoan());

    await materielStore.completeLoanWithReturn(TEST_LOAN_ID, {
      materiels: [LOAN_ITEM],
      returnNotes: "Retour complet",
    });

    const server = await serverLoan();
    expect(server.status).toBe("completed");
    expect(server.completedAt).toBe(server.returnedAt);
    expect(server.completedById).toBe(USER_ID);
    expect(server.completedByName).toBe("test-user");
    expect(modificationsOf(server)).toEqual([SEED_ENTRY]);
  });

  it("createLoan : modifications vide, tampon null, pas d'entrée de création", async () => {
    currentFakePb().seed("materiel", [makeMaterielRecord()]);
    currentFakePb().seed("materiel_loan", []);
    await materielStore.initialize();
    await waitForTick(2);

    const loan = await materielStore.createLoan({
      startDate: "2026-12-19",
      endDate: "2026-12-21",
      responsibleId: OTHER_ID,
      responsibleName: "other",
      ownerId: TEST_TEAM_ID,
      ownerName: "Team One",
      materiels: [LOAN_ITEM],
      status: "accepted",
    });

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.modifications).toEqual([]);
    expect(server.completedAt).toBeNull();
    expect(server.completedById).toBeNull();
    expect(server.completedByName).toBeNull();
  });
});

describe("MaterielStore — journal en lot (prêt lié à un événement) et retrait de ligne", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await materielStore.destroy();
    await eventMaterielStore.destroy();
    await clearDexie();
  });

  it("updateLoan en lot : exactement une entrée (anti-double-append #stageLoanWrite/stageLoanUpdate)", async () => {
    await seedAndInitializeForEvent();
    const loan = await createLoanForOtherResponsible();

    await materielStore.updateLoan(loan.id, {
      materiels: [{ ...LOAN_ITEM, quantity: 3 }],
    });

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    const entries = modificationsOf(server);
    expect(entries).toHaveLength(1);
    expect(entries[0].actorId).toBe(USER_ID);
    expect(entries[0].action).toBe("amended");
  });

  it("updateLoan en lot, réponse perdue committée : réconciliation par entryId, succès rendu", async () => {
    await seedAndInitializeForEvent();
    const loan = await createLoanForOtherResponsible();

    // Le prochain lot committe côté serveur mais sa réponse est perdue : la
    // réconciliation ne peut conclure que si le journal serveur porte
    // l'entryId attendu du payload.
    currentFakePb().loseNextBatchResponse();

    await expect(
      materielStore.updateLoan(loan.id, {
        materiels: [{ ...LOAN_ITEM, quantity: 3 }],
      }),
    ).resolves.toBeUndefined();

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([{ ...LOAN_ITEM, quantity: 3 }]);
    const entries = modificationsOf(server);
    expect(entries).toHaveLength(1);
    expect(entries[0].actorId).toBe(USER_ID);
  });

  it("refus avec event : tampon de clôture posé, aucune écriture client event_materiel", async () => {
    await seedAndInitializeForEvent();
    const loan = await createLoanForOtherResponsible();
    const allocationId = await seedServerProjection(loan.id);

    await materielStore.refuseLoan(loan.id);

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.status).toBe("refused");
    expect(typeof server.completedAt).toBe("string");
    expect(server.completedById).toBe(USER_ID);
    expect(server.completedByName).toBe("test-user");
    expect(modificationsOf(server)).toEqual([]);
    // La projection est retirée par le serveur : le client ne l'a pas touchée.
    const rows = await pb.collection("event_materiel").getFullList();
    expect(rows.find((item) => item.id === allocationId)).toBeDefined();
  });

  it("retrait d'une allocation event : le prêt perd la ligne, la projection reste au serveur", async () => {
    await seedAndInitializeForEvent();
    const loan = await createLoanForOtherResponsible();
    const allocationId = await seedServerProjection(loan.id);

    await eventMaterielStore.deleteItemAndRemoveFromLoan(allocationId);

    // Prêt résolu localement : aucune route, seule la mise à jour du prêt part.
    expect(
      currentFakePb().sendCalls.filter(
        (call) => call.path === "/api/enka/event-loan-reduce",
      ),
    ).toHaveLength(0);

    const server = await pb.collection("materiel_loan").getOne(loan.id);
    expect(server.materiels).toEqual([]);
    const entries = modificationsOf(server);
    expect(entries).toHaveLength(1);
    expect(entries[0].actorId).toBe(USER_ID);
    expect(entries[0].action).toBe("amended");

    // Ligne liée à un prêt : le client met à jour le prêt, le serveur retire
    // l'allocation et son header vide.
    const remaining = await pb.collection("event_materiel").getFullList();
    expect(remaining.find((item) => item.id === allocationId)).toBeDefined();
  });

  it("allocation d'un prêt étranger (absent de materielStore) : retrait routé, aucune écriture event_materiel", async () => {
    await seedAndInitializeForEvent();
    const foreignLoanId = "foreignloan0001";
    const allocationId = await seedServerProjection(foreignLoanId);

    await eventMaterielStore.deleteItemAndRemoveFromLoan(allocationId);

    const calls = currentFakePb().sendCalls.filter(
      (call) => call.path === "/api/enka/event-loan-reduce",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.options).toEqual({
      method: "POST",
      body: {
        eventId: TEST_EVENT_ID,
        loanId: foreignLoanId,
        items: [{ materielId: TEST_MATERIEL_ID, quantity: 0 }],
        clientToday: todayInputDate(),
      },
    });
    // Aucune écriture `event_materiel` côté client : la ligne reste au serveur,
    // le retrait réel est porté par la route.
    const rows = await pb.collection("event_materiel").getFullList();
    expect(rows.find((row) => row.id === allocationId)).toMatchObject({
      id: allocationId,
      quantity: LOAN_ITEM.quantity,
    });
  });

  it("échec de la route sur un prêt étranger : rejette et le lot manuel ne part pas", async () => {
    currentFakePb().seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        name: "Tables pliantes",
        quantity: 2,
      }),
      makeEventMaterielRecord({
        id: "t12evem00000012",
        name: "Tables pliantes",
        quantity: 1,
        status: "confirmed",
        groupId: TEST_EM_HEADER_ID,
        loanId: "foreignloan0001",
        sourceMaterielId: TEST_MATERIEL_ID,
      }),
    ]);
    await seedAndInitializeForEvent();
    await waitForCondition(
      () => eventMaterielStore.items.length === 2,
      "header et allocation étrangère chargés",
    );
    vi.spyOn(currentFakePb(), "send").mockRejectedValue(
      Object.assign(new Error("Bad Request"), {
        status: 400,
        response: { message: "Réduction refusée par le serveur (sonde)" },
      }),
    );

    await expect(
      eventMaterielStore.deleteItemAndRemoveFromLoan(TEST_EM_HEADER_ID),
    ).rejects.toThrow();

    const rows = await pb.collection("event_materiel").getFullList();
    expect(rows).toHaveLength(2);
  });

  it("allocation de prêt sans sourceMaterielId : erreur explicite, aucune écriture ni appel route", async () => {
    await seedAndInitializeForEvent();
    const record = makeEventMaterielRecord({
      id: "t12evem00000013",
      groupId: TEST_EM_HEADER_ID,
      loanId: "foreignloan0001",
      sourceMaterielId: null,
    });
    currentFakePb().putRecord("event_materiel", record);
    currentFakePb().emit("event_materiel", "create", record);
    await waitForCondition(
      () => eventMaterielStore.items.some((item) => item.id === record.id),
      "l'allocation sans matériel source est propagée",
    );

    await expect(
      eventMaterielStore.deleteItemAndRemoveFromLoan(record.id),
    ).rejects.toThrow("Allocation de prêt sans matériel source");

    expect(currentFakePb().sendCalls).toHaveLength(0);
    const rows = await pb.collection("event_materiel").getFullList();
    expect(rows.find((row) => row.id === record.id)).toBeDefined();
  });
});
