/**
 * @vitest-environment happy-dom
 */

/**
 * MaterielStore — disponibilité avec fin effective (cycle de vie des emprunts).
 *
 * Seam : vrai store + vrai pb-sync + transport PB factice, fake-indexeddb.
 * Couvre :
 *  - un prêt échu non rendu bloque toute période future (unbounded) ;
 *  - une date annoncée future repousse la libération et laisse réserver après ;
 *  - un retour enregistré libère le jour même ;
 *  - annulé / refusé / rendu sans returnedAt ne bloquent pas ;
 *  - un asked échu ne bloque que sa propre période ;
 *  - `updateLoan` persiste `expectedReturnDate` (champ optionnel).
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
import { currentFakePb, type FakePocketBase } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import {
  makeLoanRecord,
  makeMaterielRecord,
  TEST_LOAN_ID,
  TEST_MATERIEL_ID,
  TEST_TEAM_ID,
} from "./harness/fixtures";
import { materielStore } from "$lib/stores/MaterielStore.svelte";
import { pb } from "$lib/db-sync/pb-sync";
import type { Materiel, MaterielLoan } from "$lib/types/pb";

/** Journée de référence des scénarios : 15 juin 2026, midi local. */
const NOW = new Date("2026-06-15T12:00:00");

function loanFor(overrides: Partial<MaterielLoan> = {}): MaterielLoan {
  return makeLoanRecord({
    startDate: "2026-06-01",
    endDate: "2026-06-05",
    materiels: [
      { materielId: TEST_MATERIEL_ID, materielName: "Gastro 1/1", quantity: 3 },
    ],
    ...overrides,
  });
}

async function seedAndInitialize(
  materiels: Materiel[] = [makeMaterielRecord({ quantity: 5 })],
  loans: MaterielLoan[] = [],
): Promise<void> {
  currentFakePb().seed("materiel", materiels);
  currentFakePb().seed("materiel_loan", loans);
  await materielStore.initialize();
  await waitForTick(5);
}

function availableFor(start: string, end: string): number | undefined {
  return materielStore
    .getAvailableMaterielsForPeriod(TEST_TEAM_ID, start, end, undefined, NOW)
    .find((m) => m.id === TEST_MATERIEL_ID)?.availableForPeriod;
}

describe("MaterielStore — disponibilité avec fin effective", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    vi.restoreAllMocks();
    await materielStore.destroy();
    await clearDexie();
  });

  it("prêt échu non rendu : toute période future est bloquée", async () => {
    await seedAndInitialize(undefined, [loanFor()]);
    expect(availableFor("2027-01-01", "2027-01-05")).toBe(2);
  });

  it("date annoncée future : la libération est repoussée à cette date", async () => {
    await seedAndInitialize(undefined, [
      loanFor({ expectedReturnDate: "2026-06-20" }),
    ]);
    // Bloqué jusqu'au 20 inclus.
    expect(availableFor("2026-06-20", "2026-06-21")).toBe(2);
    // Disponible le lendemain.
    expect(availableFor("2026-06-21", "2026-06-22")).toBe(5);
    // Et sur une période future lointaine.
    expect(availableFor("2027-01-01", "2027-01-05")).toBe(5);
  });

  it("retour enregistré aujourd'hui : le matériel est disponible le jour même", async () => {
    await seedAndInitialize(undefined, [
      loanFor({
        status: "completed",
        returnedAt: "2026-06-15T08:00:00.000Z",
      }),
    ]);
    expect(availableFor("2026-06-15", "2026-06-16")).toBe(5);
  });

  it("annulé / refusé : aucun blocage", async () => {
    await seedAndInitialize(undefined, [
      loanFor({ id: "canceledloan001", status: "canceled" }),
      loanFor({ id: "refusedloan001", status: "refused" }),
    ]);
    expect(availableFor("2027-01-01", "2027-01-05")).toBe(5);
  });

  it("prêt rendu sans returnedAt : aucun blocage (archive sans date de retour)", async () => {
    await seedAndInitialize(undefined, [
      loanFor({ status: "completed", returnedAt: null }),
    ]);
    expect(availableFor("2027-01-01", "2027-01-05")).toBe(5);
  });

  it("asked échu : il ne bloque que sa période", async () => {
    await seedAndInitialize(undefined, [loanFor({ status: "asked" })]);
    expect(availableFor("2026-06-02", "2026-06-03")).toBe(2);
    expect(availableFor("2027-01-01", "2027-01-05")).toBe(5);
  });

  it("excludeLoanId libère la quantité du prêt exclu sur la période", async () => {
    const items = [
      {
        materielId: TEST_MATERIEL_ID,
        materielName: "Gastro 1/1",
        quantity: 2,
      },
    ];
    const own = loanFor({
      id: "ownloan00000001",
      status: "asked",
      startDate: "2026-06-10",
      endDate: "2026-06-14",
      materiels: items,
    });
    const other = loanFor({
      id: "otherloan000001",
      status: "asked",
      startDate: "2026-06-11",
      endDate: "2026-06-13",
      materiels: items,
    });
    await seedAndInitialize(undefined, [own, other]);
    const available = (excludeLoanId?: string) =>
      materielStore
        .getAvailableMaterielsForPeriod(
          TEST_TEAM_ID,
          "2026-06-12",
          "2026-06-14",
          excludeLoanId,
          NOW,
        )
        .find((m) => m.id === TEST_MATERIEL_ID)?.availableForPeriod;
    expect(available()).toBe(1);
    expect(available("ownloan00000001")).toBe(3);
    expect(available("otherloan000001")).toBe(3);
  });

  it("updateLoan persiste expectedReturnDate et rouvre la disponibilité future", async () => {
    await seedAndInitialize(undefined, [loanFor()]);
    expect(availableFor("2027-01-01", "2027-01-05")).toBe(2);

    await materielStore.updateLoan(TEST_LOAN_ID, {
      expectedReturnDate: "2026-06-20",
    });
    await waitForTick(5);

    const server = await pb.collection("materiel_loan").getOne(TEST_LOAN_ID);
    expect(server.expectedReturnDate).toBe("2026-06-20");
    expect(availableFor("2027-01-01", "2027-01-05")).toBe(5);
  });
});
