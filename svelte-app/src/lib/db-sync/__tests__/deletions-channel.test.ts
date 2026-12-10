/**
 * @vitest-environment happy-dom
 */

/**
 * Canal `deletions` — tombstones deletes serveur (ADR 0006).
 *
 * Seam : vrai canal + vrai Dexie (fake-indexeddb) + transport PB factice.
 * Contrats épinglés :
 *  - purge delta (fetch initial/revalidation) et purge SSE (événement reçu) ;
 *  - mapping complet targetCollection → table Dexie (11 collections +
 *    share_links) ;
 *  - tolérance : collection inconnue / notifications → no-op, jamais throw ;
 *  - la tombstone reçue en direct passe par le superviseur de session
 *    (déclaration `deletions/*`), miroir puis purge de la cible ;
 *  - purge d'identité : table `deletions` vidée, voie de données fermée ; la
 *    déclaration appartient à la session et un reset la retire ;
 *  - les tombstones restent en table (miroir) après purge de la cible.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "../../stores/__tests__/harness/stub-pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import { waitForCondition } from "../../stores/__tests__/harness/wait-for-condition";
import {
  createDeletionsChannel,
  type DeletionsChannel,
} from "$lib/db-sync/deletions-channel";
import {
  getSessionRealtime,
  peekSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import { db, type PassOutcome } from "$lib/db-sync/pb-sync";
import type { DeletionRecord } from "$lib/db-sync/aw-db";

/** La session porte-t-elle la déclaration `deletions` ? (état, pas socket) */
function deletionsDeclared(): boolean {
  return peekSessionRealtime()?.has("deletions") ?? false;
}

/** Timestamp PB canonique, décalé pour un ordre lexical stable. */
function pbStamp(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString().replace("T", " ");
}

let stoneCounter = 0;

/** Tombstone PB-shaped (id 15 chars, created/updated) pour le fake. */
function makeTombstone(
  overrides: Partial<DeletionRecord> = {},
): DeletionRecord {
  stoneCounter++;
  const stamp = pbStamp(stoneCounter);
  return {
    id: `stone${String(stoneCounter).padStart(10, "0")}`,
    created: stamp,
    updated: stamp,
    targetCollection: "products",
    targetId: "product00000001",
    ...overrides,
  };
}

/** Seed direct dans une table Dexie par nom (typé lâche pour le mapping). */
async function putRow(
  tableName: string,
  row: Record<string, unknown>,
): Promise<void> {
  await db.table(tableName).put(row);
}

async function rowExists(tableName: string, id: string): Promise<boolean> {
  return (await db.table(tableName).get(id)) !== undefined;
}

describe("canal deletions", () => {
  let channel: DeletionsChannel;
  let outcomes: PassOutcome[];

  beforeEach(async () => {
    await resetSessionRealtime("logout");
    currentFakePb().reset();
    await clearDexie();
    await db.deletions.clear();
    stoneCounter = 0;
    outcomes = [];
    channel = createDeletionsChannel(undefined, undefined, {
      onPassOutcome: (outcome) => outcomes.push(outcome),
    });
  });

  it("purge delta — tombstone récupérée au fetch initial purge la cible", async () => {
    await putRow("products", { id: "product00000001" });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000001",
    });
    currentFakePb().seed("deletions", [stone]);

    await channel.syncInitial();

    expect(await rowExists("products", "product00000001")).toBe(false);
    // Miroir conservé : la tombstone reste en table (le cron serveur la purge).
    expect(await db.deletions.get(stone.id)).toBeDefined();
  });

  it("purge delta — revalidation récupère une nouvelle tombstone et purge", async () => {
    const first = makeTombstone({
      targetCollection: "products",
      targetId: "product00000001",
      updated: pbStamp(0),
    });
    currentFakePb().seed("deletions", [first]);
    await channel.syncInitial();

    await putRow("products", { id: "product00000002" });
    const second = makeTombstone({
      targetCollection: "products",
      targetId: "product00000002",
      updated: pbStamp(60_000),
    });
    currentFakePb().putRecord("deletions", second);

    await channel.syncRevalidate();

    expect(await rowExists("products", "product00000002")).toBe(false);
    expect(await db.deletions.get(second.id)).toBeDefined();
  });

  it("purge SSE — une tombstone reçue en direct purge la cible, via le superviseur", async () => {
    await putRow("products", { id: "product00000003" });
    await channel.loadCache();
    await waitForCondition(
      () =>
        deletionsDeclared() &&
        getSessionRealtime()
          .diagnostics()
          .some(
            (diagnostic) =>
              diagnostic.key === "deletions" && diagnostic.state === "acked",
          ),
      "la déclaration deletions est accusée",
    );

    // La cible est déclarée à la session (topic fixe, clé stable) et accusée.
    const declaration = getSessionRealtime()
      .diagnostics()
      .find((diagnostic) => diagnostic.key === "deletions");
    expect(declaration).toMatchObject({
      topic: "deletions/*",
      state: "acked",
    });
    expect(deletionsDeclared()).toBe(true);

    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000003",
    });
    currentFakePb().emit("deletions", "create", stone);
    await waitForCondition(
      async () =>
        (await db.deletions.get(stone.id)) !== undefined &&
        (await rowExists("products", "product00000003")) === false,
      "la tombstone reçue en direct purge la cible",
    );

    expect(await rowExists("products", "product00000003")).toBe(false);
    // Le miroir garde la tombstone : une réponse de fetch en vol la lit dans
    // sa transaction d'écriture et renonce à réinsérer la cible. Le cron
    // serveur (SSE delete) ou `purgeLocal` le retirent plus tard.
    expect(await db.deletions.get(stone.id)).toBeDefined();
  });

  it("livraison tardive pendant purgeLocal — ni miroir ni purge de la cible", async () => {
    await putRow("products", { id: "product00000011" });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000011",
    });

    // La purge d'identité s'intercale entre le miroir et la consommation.
    const originalPut = db.deletions.put.bind(db.deletions);
    const spy = vi
      .spyOn(db.deletions, "put")
      .mockImplementation(async (row) => {
        const key = await originalPut(row);
        await channel.purgeLocal();
        return key;
      });

    try {
      await channel.loadCache();
      currentFakePb().emit("deletions", "create", stone);
      await waitForCondition(
        () => outcomes.includes("abandoned"),
        "l'abandon de la tombstone est observé",
      );
    } finally {
      spy.mockRestore();
    }

    // La seconde vérification coupe la livraison : la cible de l'identité
    // sortante n'est pas purgée, et le miroir reste vide après la purge.
    expect(await rowExists("products", "product00000011")).toBe(true);
    expect(await db.deletions.get(stone.id)).toBeUndefined();
    // Le canal aligne son époque sur la barrière : l'abandon est une issue
    // locale, pas un second compteur ni un échec de tombstone.
    expect(outcomes).toContain("abandoned");
  });

  it("purge intercalée avant le miroir : ni tombstone résiduelle ni purge de cible", async () => {
    await putRow("products", { id: "product00000012" });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000012",
    });
    await channel.loadCache();
    await waitForCondition(
      () =>
        deletionsDeclared() &&
        getSessionRealtime()
          .diagnostics()
          .some(
            (diagnostic) =>
              diagnostic.key === "deletions" && diagnostic.state === "acked",
          ),
      "la déclaration deletions est accusée",
    );

    // La purge s'intercale entre la revérification et l'écriture du miroir :
    // la tombstone de l'identité sortante ne doit pas survivre dans le cache.
    const originalPut = db.deletions.put.bind(db.deletions);
    const spy = vi
      .spyOn(db.deletions, "put")
      .mockImplementation(async (row) => {
        await channel.purgeLocal();
        return originalPut(row);
      });

    try {
      currentFakePb().emit("deletions", "create", stone);
      await waitForCondition(
        () => outcomes.includes("abandoned"),
        "l'abandon de la tombstone est observé",
      );
    } finally {
      spy.mockRestore();
    }

    expect(await rowExists("products", "product00000012")).toBe(true);
    expect(await db.deletions.get(stone.id)).toBeUndefined();
  });

  it("livraison en vol au changement d'identité — la cible de la nouvelle identité survit", async () => {
    const targetId = "product00000014";
    await putRow("products", { id: targetId });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId,
    });

    // Le miroir est écrit, puis la livraison est retenue AVANT la purge de la
    // cible : c'est exactement la fenêtre où l'ancienne génération ne voyait
    // qu'un booléen rouvert par la session suivante.
    const originalPut = db.deletions.put.bind(db.deletions);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spy = vi
      .spyOn(db.deletions, "put")
      .mockImplementation(async (row) => {
        const key = await originalPut(row);
        await gate;
        return key;
      });

    try {
      await channel.loadCache();
      // Amorçage : la déclaration doit être posée avant l'emit.
      await waitForTick(2);
      currentFakePb().emit("deletions", "create", stone);
      // Laisse la livraison atteindre le miroir (put bloqué) avant la purge.
      await waitForTick(2);

      // Logout d'identité : voie fermée, miroir et déclaration retirés.
      await channel.purgeLocal();
      await resetSessionRealtime("logout");
      expect(deletionsDeclared()).toBe(false);

      // Login B : la même déclaration est réinstallée et la voie rouverte.
      await channel.loadCache();
      await waitForCondition(
        () => deletionsDeclared(),
        "la déclaration de la session B est posée",
      );
      expect(deletionsDeclared()).toBe(true);

      // B possède une ligne au même id : elle vient d'un autre grant.
      await putRow("products", { id: targetId });
      release();
      // Observation bornée : la tombstone de A ne doit ni purger la cible de B
      // ni réapparaître dans le miroir.
      await waitForTick(5);
    } finally {
      spy.mockRestore();
    }

    // La tombstone de A ne purge pas la cible de B, et son miroir a été
    // emporté par la purge d'identité.
    expect(await rowExists("products", targetId)).toBe(true);
    expect(await db.deletions.get(stone.id)).toBeUndefined();
  });

  it("tolérance — notifications et collection inconnue sont des no-op sans throw", async () => {
    const notifStone = makeTombstone({
      targetCollection: "notifications",
      targetId: "notif0000000001",
    });
    const unknownStone = makeTombstone({
      targetCollection: "collection_inconnue",
      targetId: "whatever0000001",
    });
    await db.deletions.put(notifStone);
    await db.deletions.put(unknownStone);

    // Aucune table client pour ces cibles : drain no-op, jamais de throw.
    await expect(channel.drain()).resolves.toBeUndefined();
    // Les tombstones restent en miroir (pas de table cible à purger).
    expect(await db.deletions.get(notifStone.id)).toBeDefined();
    expect(await db.deletions.get(unknownStone.id)).toBeDefined();
  });

  it("mapping complet — chaque targetCollection purge la bonne table Dexie", async () => {
    const mapping: Array<[string, string]> = [
      ["events", "events"],
      ["materiel", "materiels"],
      ["materiel_loan", "materielLoans"],
      ["products", "products"],
      ["purchases", "purchases"],
      ["recipes", "recipes"],
      ["teamdocs", "teamdocs"],
      ["event_materiel", "eventMateriels"],
      ["event_todos", "eventTodos"],
      ["ingredients", "ingredients"],
      ["categories", "categories"],
      ["share_links", "shareLinks"],
    ];

    for (const [targetCollection, tableName] of mapping) {
      const id = `map-${targetCollection}`;
      await putRow(tableName, { id });
      await db.deletions.put(makeTombstone({ targetCollection, targetId: id }));
    }

    await channel.drain();

    for (const [targetCollection, tableName] of mapping) {
      expect(
        await rowExists(tableName, `map-${targetCollection}`),
        `${targetCollection} → ${tableName}`,
      ).toBe(false);
    }
  });

  it("reset de session — la déclaration est retirée, une livraison tardive est sans effet", async () => {
    await putRow("products", { id: "product00000012" });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000012",
    });

    await channel.loadCache();
    await waitForCondition(
      () => deletionsDeclared(),
      "la déclaration deletions est posée",
    );
    expect(deletionsDeclared()).toBe(true);

    await resetSessionRealtime("logout");

    // Reset : la déclaration quitte le superviseur et le transport.
    expect(deletionsDeclared()).toBe(false);
    expect(
      getSessionRealtime()
        .diagnostics()
        .some((diagnostic) => diagnostic.key === "deletions"),
    ).toBe(false);

    // Livraison tardive : plus d'écouteur, ni miroir ni cible touchés.
    currentFakePb().emit("deletions", "create", stone);
    // Observation bornée : la livraison tardive doit rester sans effet.
    await waitForTick(5);

    expect(await rowExists("products", "product00000012")).toBe(true);
    expect(await db.deletions.get(stone.id)).toBeUndefined();
  });

  it("purge d'identité — vide la table deletions et ferme la voie de données", async () => {
    await channel.loadCache();
    await waitForCondition(
      () => deletionsDeclared(),
      "la déclaration deletions est posée",
    );
    expect(deletionsDeclared()).toBe(true);

    // Des tombstones présentes avant la purge sont effacées avec la table.
    await db.deletions.put(makeTombstone());
    await db.deletions.put(makeTombstone());

    await channel.purgeLocal();

    expect(await db.deletions.count()).toBe(0);
    // La déclaration appartient à la session : la purge ne la retire pas.
    expect(deletionsDeclared()).toBe(true);

    // Une tombstone livrée après la purge n'écrit ni miroir ni cible.
    await putRow("products", { id: "product00000013" });
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000013",
    });
    currentFakePb().emit("deletions", "create", stone);
    // Observation bornée : la voie fermée doit rester sans effet sur la cible
    // comme sur le miroir.
    await waitForTick(5);

    expect(await rowExists("products", "product00000013")).toBe(true);
    expect(await db.deletions.get(stone.id)).toBeUndefined();

    await resetSessionRealtime("logout");
    expect(deletionsDeclared()).toBe(false);
  });

  it("SSE delete (cron serveur) — retire le miroir local sans toucher la cible", async () => {
    await putRow("products", { id: "product00000004" });
    await channel.loadCache();
    const stone = makeTombstone({
      targetCollection: "products",
      targetId: "product00000004",
    });
    // Le miroir arrive APRÈS l'ouverture de la portée : `loadCache` ne l'a pas
    // déjà consommé, l'événement SSE est bien la cause du retrait.
    await db.deletions.put(stone);

    currentFakePb().emit("deletions", "delete", stone);
    // Observation bornée : le retrait du miroir est une absence.
    await waitForTick(5);

    expect(await db.deletions.get(stone.id)).toBeUndefined();
    // La cible n'est pas purgée par une suppression de tombstone.
    expect(await rowExists("products", "product00000004")).toBe(true);
  });

  it("purge en échec une fois — la tombstone est rejouée au drain suivant", async () => {
    await putRow("products", { id: "product00000009" });
    await db.deletions.put(
      makeTombstone({
        targetCollection: "products",
        targetId: "product00000009",
      }),
    );

    const originalDelete = db.products.delete.bind(db.products);
    let calls = 0;
    const spy = vi.spyOn(db.products, "delete").mockImplementation((id) => {
      calls++;
      if (calls === 1) {
        return Promise.reject(new Error("dexie boom")) as ReturnType<
          typeof originalDelete
        >;
      }
      return originalDelete(id);
    });

    try {
      await channel.drain();
      expect(calls).toBe(1);
      // La cible survit au premier échec : la tombstone n'est pas consommée.
      expect(await rowExists("products", "product00000009")).toBe(true);

      await channel.drain();
      expect(calls).toBe(2);
      expect(await rowExists("products", "product00000009")).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it("cible en échec permanent — tentatives bornées, le drain ne boucle pas", async () => {
    await putRow("products", { id: "product00000010" });
    await db.deletions.put(
      makeTombstone({
        targetCollection: "products",
        targetId: "product00000010",
      }),
    );

    let calls = 0;
    const spy = vi.spyOn(db.products, "delete").mockImplementation(() => {
      calls++;
      return Promise.reject(new Error("cible corrompue")) as ReturnType<
        typeof db.products.delete
      >;
    });

    try {
      // Chaque drain retente une fois ; après le plafond, la tombstone est
      // abandonnée pour la session au lieu d'être rejouée indéfiniment.
      await channel.drain();
      await channel.drain();
      await channel.drain();
      const afterCap = calls;
      await channel.drain();

      expect(afterCap).toBe(3);
      expect(calls).toBe(3);
      expect(await rowExists("products", "product00000010")).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("loadCache — rejoue les tombstones locales au boot", async () => {
    await putRow("events", { id: "event0000000001" });
    await db.deletions.put(
      makeTombstone({
        targetCollection: "events",
        targetId: "event0000000001",
      }),
    );

    await channel.loadCache();

    expect(await rowExists("events", "event0000000001")).toBe(false);
  });
});
