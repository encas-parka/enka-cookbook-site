/**
 * @vitest-environment happy-dom
 */

/**
 * SyncFreshnessBanner — bannière de fraîcheur (ADR 0009 — fraîcheur des données).
 *
 * Contrat : elle suit la dernière observation — verdict de passe ou issue de
 * lecture. Elle apparaît sur une passe incomplète ou un échec de transport
 * d'une lecture, si une synchro complète a déjà eu lieu (sinon « Dernière
 * synchro » n'aurait rien à dire) ; elle affiche l'heure de cette dernière
 * synchro et disparaît à la passe complète suivante ou à une lecture réussie.
 * L'horodatage n'avance jamais sur une lecture de page. Elle ne dit rien de la
 * connectivité (rôle de la StatusBar).
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { flushSync } from "svelte";
import { mountSvelte, cleanupSvelte } from "$lib/test/mount-svelte";
import { db } from "$lib/db-sync/pb-sync";
import { syncFreshnessStore } from "$lib/stores/SyncFreshnessStore.svelte";
import SyncFreshnessBanner from "../SyncFreshnessBanner.svelte";

const SYNCED_AT = new Date(2026, 10, 3, 12, 34).getTime();

describe("SyncFreshnessBanner — fraîcheur des données", () => {
  beforeEach(async () => {
    syncFreshnessStore.reset();
    await db.syncMeta.clear();
  });

  afterEach(() => cleanupSvelte());

  it("rendue seulement après une synchro réussie puis une passe incomplète", () => {
    const target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent?.trim()).toBe("");

    // Première passe incomplète : rien à dater, pas de bannière.
    syncFreshnessStore.recordPass("incomplete", null);
    flushSync();
    expect(target.textContent?.trim()).toBe("");

    // Une synchro complète a eu lieu, puis une passe échoue.
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    flushSync();
    expect(target.textContent?.trim()).toBe("");

    syncFreshnessStore.recordPass("incomplete", SYNCED_AT);
    flushSync();
    expect(target.textContent).toContain(
      "Données du cache — dernière synchro : 12:34",
    );
  });

  it("disparaît dès qu'une passe réussit", () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    syncFreshnessStore.recordPass("incomplete", SYNCED_AT);
    const target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent).toContain("dernière synchro");

    syncFreshnessStore.recordPass("complete", Date.now());
    flushSync();

    expect(target.textContent?.trim()).toBe("");
  });

  it("apparaît sur un échec de lecture et se referme sur une lecture réussie", async () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    const target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent?.trim()).toBe("");

    await syncFreshnessStore.recordRead("transport-failure");
    flushSync();
    expect(target.textContent).toContain(
      "Données du cache — dernière synchro : 12:34",
    );

    await syncFreshnessStore.recordRead("ok");
    flushSync();
    expect(target.textContent?.trim()).toBe("");
    expect(syncFreshnessStore.lastSyncAt).toBe(SYNCED_AT);
  });

  it("une passe complète referme la bannière ouverte par une lecture", async () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    await syncFreshnessStore.recordRead("transport-failure");
    const target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent).toContain("dernière synchro");

    syncFreshnessStore.recordPass("complete", Date.now());
    flushSync();

    expect(target.textContent?.trim()).toBe("");
  });

  it("un resync garde la bannière levée : le verdict de passe gagne sur les succès intermédiaires", async () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    const target = mountSvelte(SyncFreshnessBanner);

    await syncFreshnessStore.recordRead("transport-failure");
    await syncFreshnessStore.recordRead("ok");
    // Sans le verdict, le dernier `ok` aurait refermé la bannière.
    syncFreshnessStore.recordPass("incomplete", SYNCED_AT);
    flushSync();

    expect(target.textContent).toContain("dernière synchro : 12:34");
  });

  it("un boot hors ligne restaure l'horodatage depuis le cache", async () => {
    await db.syncMeta.put({
      collectionId: "events",
      lastSync: "2026-11-03 12:34:00.000Z",
    });

    await syncFreshnessStore.recordPassWithCache("incomplete", null);
    const target = mountSvelte(SyncFreshnessBanner);

    const parsed = new Date("2026-11-03T12:34:00.000Z");
    const hh = String(parsed.getHours()).padStart(2, "0");
    const mm = String(parsed.getMinutes()).padStart(2, "0");
    expect(target.textContent).toContain(`dernière synchro : ${hh}:${mm}`);
  });

  it("un échec de lecture au cold boot restaure l'horodatage depuis le cache", async () => {
    await db.syncMeta.put({
      collectionId: "events",
      lastSync: "2026-11-03 12:34:00.000Z",
    });

    await syncFreshnessStore.recordRead("transport-failure");
    const target = mountSvelte(SyncFreshnessBanner);

    const parsed = new Date("2026-11-03T12:34:00.000Z");
    const hh = String(parsed.getHours()).padStart(2, "0");
    const mm = String(parsed.getMinutes()).padStart(2, "0");
    expect(target.textContent).toContain(`dernière synchro : ${hh}:${mm}`);
  });

  it("sans cache datable, une passe incomplète reste silencieuse", async () => {
    await syncFreshnessStore.recordPassWithCache("incomplete", null);

    const target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent?.trim()).toBe("");
    expect(syncFreshnessStore.isStale).toBe(false);
  });

  it("sans cache datable, un échec de lecture reste silencieux", async () => {
    await syncFreshnessStore.recordRead("transport-failure");

    const target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent?.trim()).toBe("");
    expect(syncFreshnessStore.isStale).toBe(false);
  });

  it("un refus de permission ou d'auth ne fabrique pas une fraîcheur périmée", () => {
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    syncFreshnessStore.recordPass("forbidden", SYNCED_AT);
    let target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent?.trim()).toBe("");
    cleanupSvelte();

    syncFreshnessStore.reset();
    syncFreshnessStore.recordPass("complete", SYNCED_AT);
    syncFreshnessStore.recordPass("refused", SYNCED_AT);
    target = mountSvelte(SyncFreshnessBanner);
    expect(target.textContent?.trim()).toBe("");
  });
});
