/**
 * `pb-materiel-catalog` — cache public du catalogue matériel (ADR 0022).
 *
 * Seam : vrai service + VRAIE table Dexie (fake-indexeddb global) + faux
 * transport PocketBase (`stub-pb`). Aucun réseau, aucun store.
 *
 * Contrats épinglés :
 *  - lecture cache-first sans réseau, résolutions des `ref` en slugs ;
 *  - projection stricte des champs (demandés et stockés) ;
 *  - fetch en échec : cache intact, jamais de valeur fabriquée ;
 *  - réconciliation complète : un slug absent de la réponse est purgé ;
 *  - survie à la purge d'identité (aucune participante `purgeLocal`).
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("$lib/stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "$lib/stores/__tests__/harness/stub-pb";
import { clearDexie } from "$lib/stores/__tests__/harness/seed-dexie";
import { db, SessionOrchestrator, syncRegistry } from "$lib/db-sync/pb-sync";
import {
  clearMaterielCatalogCache,
  fetchAndCacheMaterielCatalog,
  readCachedMaterielCatalog,
} from "$lib/services/pb-materiel-catalog";

const CATALOG = "materiel_catalog";
const UPDATED = "2026-12-11 10:00:00.000Z";

function catalogRow(
  slug: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `pb-${slug}`,
    slug,
    name: slug,
    type: "cooking",
    aliases: [],
    ref: "",
    updated: UPDATED,
    created: UPDATED,
    ...overrides,
  };
}

beforeEach(async () => {
  const fake = currentFakePb();
  vi.restoreAllMocks();
  fake.reset();
  await clearMaterielCatalogCache();
  await clearDexie();
});

describe("pb-materiel-catalog — cache public", () => {
  it("cache vide : liste vide, lecture sans aucun fetch", async () => {
    expect(await readCachedMaterielCatalog()).toEqual([]);
    expect(currentFakePb().fetchCalls(CATALOG)).toHaveLength(0);
  });

  it("fetch puis cache : les ref (ids PB) sont résolus en slugs", async () => {
    const fake = currentFakePb();
    fake.seed(CATALOG, [
      catalogRow("gamelle", { name: "Gamelle", aliases: ["marmite"] }),
      catalogRow("gamelle-inox-50l", {
        name: "Gamelle Inox 50L",
        ref: "pb-gamelle",
      }),
    ]);

    const fetched = await fetchAndCacheMaterielCatalog();
    expect(fetched).toEqual([
      {
        slug: "gamelle",
        name: "Gamelle",
        type: "cooking",
        ref: null,
        aliases: ["marmite"],
      },
      {
        slug: "gamelle-inox-50l",
        name: "Gamelle Inox 50L",
        type: "cooking",
        ref: "gamelle",
      },
    ]);

    // Lecture cache-first : aucun fetch supplémentaire.
    const callsAfterFetch = currentFakePb().fetchCalls(CATALOG).length;
    expect(await readCachedMaterielCatalog()).toEqual(fetched);
    expect(currentFakePb().fetchCalls(CATALOG)).toHaveLength(callsAfterFetch);
  });

  it("projection stricte : seuls les champs du cache sont demandés et stockés", async () => {
    const fake = currentFakePb();
    fake.seed(CATALOG, [
      catalogRow("gamelle", {
        name: "Gamelle",
        expand: { ref: { slug: "x" } },
      }),
    ]);

    await fetchAndCacheMaterielCatalog();

    const [row] = await db.materielCatalog.toArray();
    expect(Object.keys(row).sort()).toEqual(
      ["aliases", "id", "name", "ref", "slug", "type", "updated"].sort(),
    );
  });

  it("fetch en échec : cache intact et catalogue courant retourné", async () => {
    const fake = currentFakePb();
    fake.seed(CATALOG, [catalogRow("gamelle", { name: "Gamelle" })]);
    const before = await fetchAndCacheMaterielCatalog();

    fake.failNextFetch(CATALOG, new Error("transport down"));
    const after = await fetchAndCacheMaterielCatalog();

    expect(after).toEqual(before);
    expect(await db.materielCatalog.count()).toBeGreaterThan(0);
  });

  it("réconciliation complète : un slug absent de la réponse est purgé", async () => {
    const fake = currentFakePb();
    fake.seed(CATALOG, [
      catalogRow("gamelle", { name: "Gamelle" }),
      catalogRow("ancien", { name: "Ancien" }),
    ]);
    await fetchAndCacheMaterielCatalog();
    expect(await db.materielCatalog.count()).toBe(2);

    fake.seed(CATALOG, [catalogRow("gamelle", { name: "Gamelle" })]);
    await fetchAndCacheMaterielCatalog();

    const rows = await db.materielCatalog.toArray();
    expect(rows.map((row) => row.slug)).toEqual(["gamelle"]);
  });

  it("purge les participants déclarés, jamais le cache catalogue", async () => {
    await db.catalog.put({ key: "probe", data: { value: 1 } });
    await db.materielCatalog.bulkPut([
      {
        slug: "gamelle",
        id: "pb-gamelle",
        name: "Gamelle",
        type: "cooking",
        aliases: [],
        ref: "",
        updated: UPDATED,
      },
    ]);

    syncRegistry.register({
      id: "test-purge-probe-catalogue",
      scope: "auth-scoped",
      purgeLocal: async () => {
        await db.catalog.clear();
      },
    });

    const orchestrator = new SessionOrchestrator(
      {
        onStatus: () => {},
        ensureRealtimeSignals: async () => {},
        isAuthenticated: () => true,
        isAuthExpired: () => false,
        refreshAuthToken: async () => {},
        onAuthError: () => {},
      },
      syncRegistry,
    );

    await orchestrator.purgeIdentity();

    expect(await db.catalog.count()).toBe(0);
    expect(await db.materielCatalog.count()).toBe(1);
  });
});
