/**
 * @vitest-environment happy-dom
 */

/**
 * SyncFreshnessStore — la bannière suit la dernière observation de lecture.
 *
 * Contrat :
 *  - un échec de transport de `runFetch` lève `isStale`, une lecture réussie
 *    l'éteint sans avancer l'horodatage (dernière passe complète) ;
 *  - au cold boot hors ligne, l'horodatage manquant est replié sur le curseur
 *    `syncMeta` de la session précédente ;
 *  - toute observation plus récente invalide une lecture de cache en vol — le
 *    verdict de passe, écrit après `allSettled`, dit le dernier mot.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { db } from "$lib/db-sync/pb-sync";
import { syncFreshnessStore } from "$lib/stores/SyncFreshnessStore.svelte";

const SYNCED_AT = new Date(2026, 10, 3, 12, 34).getTime();
const CACHED_AT = "2026-11-03 12:34:00.000Z";
const CACHED_MS = new Date("2026-11-03T12:34:00.000Z").getTime();

describe("SyncFreshnessStore — observations de lecture", () => {
  beforeEach(async () => {
    syncFreshnessStore.reset();
    await db.syncMeta.clear();
  });

  it("un échec de transport lève la bannière avec l'horodatage connu", async () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    expect(syncFreshnessStore.isStale).toBe(false);

    await syncFreshnessStore.recordRead("transport-failure");

    expect(syncFreshnessStore.isStale).toBe(true);
    expect(syncFreshnessStore.lastSyncAt).toBe(SYNCED_AT);
  });

  it("une lecture réussie l'éteint sans avancer l'horodatage", async () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    await syncFreshnessStore.recordRead("transport-failure");

    await syncFreshnessStore.recordRead("ok");

    expect(syncFreshnessStore.isStale).toBe(false);
    expect(syncFreshnessStore.lastSyncAt).toBe(SYNCED_AT);
  });

  it("un cold boot hors ligne restaure l'horodatage depuis syncMeta", async () => {
    await db.syncMeta.put({ collectionId: "events", lastSync: CACHED_AT });

    await syncFreshnessStore.recordRead("transport-failure");

    expect(syncFreshnessStore.lastSyncAt).toBe(CACHED_MS);
    expect(syncFreshnessStore.isStale).toBe(true);
  });

  it("choisit le curseur le plus récent et ignore les lignes non datables", async () => {
    await db.syncMeta.bulkPut([
      { collectionId: "events", lastSync: "2026-11-02 08:00:00.000Z" },
      { collectionId: "products:e1", lastSync: CACHED_AT },
      { collectionId: "recipes", lastSync: null },
    ]);

    await syncFreshnessStore.recordRead("transport-failure");

    expect(syncFreshnessStore.lastSyncAt).toBe(CACHED_MS);
  });

  it("sans cache datable, l'échec reste silencieux", async () => {
    await syncFreshnessStore.recordRead("transport-failure");

    expect(syncFreshnessStore.lastSyncAt).toBeNull();
    expect(syncFreshnessStore.isStale).toBe(false);
  });

  it("une lecture plus récente invalide le repli de cache en vol", async () => {
    await db.syncMeta.put({ collectionId: "events", lastSync: CACHED_AT });

    const failure = syncFreshnessStore.recordRead("transport-failure");
    void syncFreshnessStore.recordRead("ok");
    await failure;

    expect(syncFreshnessStore.lastSyncAt).toBeNull();
    expect(syncFreshnessStore.isStale).toBe(false);
  });

  it("reset invalide le repli de cache en vol", async () => {
    await db.syncMeta.put({ collectionId: "events", lastSync: CACHED_AT });

    const failure = syncFreshnessStore.recordRead("transport-failure");
    syncFreshnessStore.reset();
    await failure;

    expect(syncFreshnessStore.lastSyncAt).toBeNull();
    expect(syncFreshnessStore.isStale).toBe(false);
  });

  it("le verdict de passe écrit après les fetches gagne sur les succès intermédiaires", async () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);

    // Ordre d'un resync : chaque participant règle sa lecture, puis
    // l'orchestrateur écrit le verdict. L'échec d'un participant ne doit pas
    // être masqué par les succès des autres.
    void syncFreshnessStore.recordRead("ok");
    void syncFreshnessStore.recordRead("ok");
    await syncFreshnessStore.recordRead("transport-failure");
    syncFreshnessStore.recordPass("incomplete", SYNCED_AT);

    expect(syncFreshnessStore.isStale).toBe(true);
    expect(syncFreshnessStore.lastSyncAt).toBe(SYNCED_AT);
  });

  it("une passe complète postérieure referme la bannière ouverte par une lecture", async () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    await syncFreshnessStore.recordRead("transport-failure");

    syncFreshnessStore.recordPass("complete", SYNCED_AT + 60_000);

    expect(syncFreshnessStore.isStale).toBe(false);
    expect(syncFreshnessStore.lastSyncAt).toBe(SYNCED_AT + 60_000);
  });
});
