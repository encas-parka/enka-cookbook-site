/**
 * @vitest-environment happy-dom
 */

/**
 * TeamdocsStore — l'observation Dexie est armée par `loadCache()`, jamais à
 * l'instanciation.
 *
 * Au boot, le store est instancié avant la purge d'identité ; un pont vivant
 * dès le constructeur exposerait les documents de l'identité précédente
 * (docs/svelte-app.md § Pattern store, ADR 0009 — observation Dexie avant le réseau). L'observation est
 * idempotente et `destroy()` la rend de nouveau armable.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userboot0000001",
    userName: "boot-user",
    userTeams: [],
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { waitForCondition } from "./harness/wait-for-condition";
import { waitForTick } from "./harness/wait-for-tick";
import { makeTeamdocsRecord, T1 } from "./harness/fixtures";
import { TeamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

const LEAKED_DOC_ID = "docboot00000001";

function bootDoc(id: string) {
  return makeTeamdocsRecord({
    id,
    updated: pbDate(T1),
  });
}

describe("TeamdocsStore — observation au boot", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await db.teamdocs.clear();
  });

  it("un store neuf ne lit pas le cache Dexie avant loadCache", async () => {
    // Cache laissé par un boot précédent (autre identité en production),
    // avant la purge d'identité de l'orchestrateur.
    await db.teamdocs.put(bootDoc(LEAKED_DOC_ID));
    await waitForTick(5);

    const store = new TeamdocsStore();
    expect(store.documents).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.documents.length === 1,
      "loadCache arme l'observation du cache",
    );
    expect(store.getDocumentById(LEAKED_DOC_ID)).toBeDefined();

    await store.destroy();
  });

  it("boot complet : purge → loadCache → syncInitial peuple la vue", async () => {
    const bootId = "docboot00000002";
    currentFakePb().seed("teamdocs", [bootDoc(bootId)]);

    const store = new TeamdocsStore();
    await store.purgeLocal();
    await store.loadCache();
    await store.syncInitial();

    await waitForCondition(
      () => store.documents.length === 1,
      "la vue est peuplée par la phase réseau du boot",
    );
    expect(store.getDocumentById(bootId)).toBeDefined();

    await store.destroy();
  });

  it("destroy rend l'observation de nouveau armable", async () => {
    await db.teamdocs.put(bootDoc(LEAKED_DOC_ID));

    const store = new TeamdocsStore();
    await store.loadCache();
    await waitForCondition(
      () => store.documents.length === 1,
      "première observation armée",
    );

    await store.destroy();
    expect(store.documents).toEqual([]);

    await db.teamdocs.put(bootDoc(LEAKED_DOC_ID));
    expect(store.documents).toEqual([]);

    await store.loadCache();
    await waitForCondition(
      () => store.documents.length === 1,
      "une nouvelle observation est armée après destroy",
    );

    await store.destroy();
  });
});
