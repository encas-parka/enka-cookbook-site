/**
 * @vitest-environment happy-dom
 */

/**
 * Scénario de sortie — marche 1 : un **vrai wipe** du transport, une
 * réconciliation, toutes les déclarations accusées, une livraison, la
 * vivacité du participant de collection.
 *
 * Le wipe est celui du SDK (`sdk.wipe()`, équivalent `pb.realtime.unsubscribe()`
 * sans topic) : il vide la map d'écouteurs sans prévenir l'adaptateur. Le test
 * prouve que la divergence est détectée (ré-inscription, pas un accusé à
 * vide), qu'un événement réel arrive une seule fois dans Dexie, et que
 * `isLive()` de la collection — pas seulement le noyau — le constate.
 */

vi.mock("$lib/db-sync/pb", async () => {
  const { FakeRealtime } = await import("./harness/fake-sdk-realtime");
  const sdk = new FakeRealtime();
  (globalThis as Record<string, unknown>).__pbSdk = sdk;
  return {
    pb: {
      realtime: sdk,
      filter: (template: string, vars: Record<string, unknown>) =>
        template.replace(/\{:\w+\}/g, (token) => {
          const key = token.slice(2, -1);
          return `'${String(vars[key])}'`;
        }),
    },
  };
});

import type PocketBase from "pocketbase";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSyncCollection, db } from "$lib/db-sync/pb-sync";
import { SessionOrchestrator } from "$lib/db-sync/session-orchestrator";
import { SyncRegistry } from "$lib/db-sync/registry";
import {
  getSessionRealtime,
  reconcileSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import type { Main } from "$lib/types/pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
import { makeEvent } from "../../stores/__tests__/harness/fixtures";
import { waitForTick } from "../../stores/__tests__/harness/wait-for-tick";
import { FakeRealtime } from "./harness/fake-sdk-realtime";

const sdk = (globalThis as Record<string, unknown>).__pbSdk as FakeRealtime;

const fakePb = {
  realtime: sdk,
  filter: (template: string, vars: Record<string, unknown>) =>
    template.replace(/\{:\w+\}/g, (token) => {
      const key = token.slice(2, -1);
      return `'${String(vars[key])}'`;
    }),
} as unknown as PocketBase;

/** Laisse partir les lots et les acquitte. */
async function drainSends(): Promise<void> {
  await waitForTick(2);
  while (sdk.sends.length > 0) {
    sdk.respond(204);
    await waitForTick(1);
  }
}

describe("sortie de marche 1 — wipe SDK, réconciliation, une livraison", () => {
  beforeEach(async () => {
    await clearDexie();
    await resetSessionRealtime("logout");
    sdk.wipe();
    sdk.sends.length = 0;
    sdk.subscribeCalls.length = 0;
    sdk.isConnected = true;
    // Construit le foyer et arme son signal de connexion.
    getSessionRealtime();
    await drainSends();
  });

  it("restaure les déclarations, livre une fois, statut connecté", async () => {
    const collection = createSyncCollection<Main>(fakePb, db.events, "events");
    collection.subscribe();
    collection.ensureSubscribed({ record: "t00event0000002" });
    await drainSends();

    const supervisor = getSessionRealtime().supervisor;
    expect(supervisor.diagnostics()).toHaveLength(2);
    expect(supervisor.diagnostics().map((d) => d.state)).toEqual([
      "acked",
      "acked",
    ]);
    expect(supervisor.live).toBe(true);
    expect(collection.isLive()).toBe(true);

    // VRAI wipe : la map d'écouteurs du SDK disparaît, l'adaptateur l'ignore.
    sdk.wipe();
    expect(sdk.keys()).toEqual([]);

    const restored = reconcileSessionRealtime();
    await drainSends();
    await restored;

    // Les deux déclarations sont de nouveau dans la map et accusées ; le
    // signal de connexion de l'adaptateur a été ré-armé (le wipe avait
    // emporté son handle), sans second écouteur. Chaque topic de données porte
    // exactement un écouteur — un `Set` de clés masquerait un doublon.
    expect(new Set(sdk.keys())).toEqual(
      new Set(["PB_CONNECT", "events/*", "events/t00event0000002"]),
    );
    expect(sdk.listenerCount("PB_CONNECT")).toBe(1);
    expect(sdk.listenerCount("events/*")).toBe(1);
    expect(sdk.listenerCount("events/t00event0000002")).toBe(1);
    expect(supervisor.diagnostics().map((d) => d.state)).toEqual([
      "acked",
      "acked",
    ]);
    expect(supervisor.live).toBe(true);
    expect(collection.isLive()).toBe(true);

    // Le verdict de statut du superviseur est atteignable bout en bout : un
    // resync complet lit `live` et écrit `connected`.
    const statuses: string[] = [];
    const registry = new SyncRegistry();
    registry.register({
      id: "events",
      scope: "auth-scoped",
      syncRevalidate: async () => {},
    });
    const orchestrator = new SessionOrchestrator(
      {
        onStatus: (status) => statuses.push(status),
        isAuthenticated: () => true,
        isAuthExpired: () => false,
        refreshAuthToken: async () => {},
        onAuthError: () => {},
        ensureRealtimeSignals: async () => {},
      },
      registry,
    );
    await orchestrator.performResync(false, "visibility");
    expect(statuses).toEqual(["connected"]);

    // Un événement réel est livré — une seule fois (un écouteur en double
    // écrirait deux fois dans Dexie).
    const put = vi.spyOn(db.events, "put");
    try {
      sdk.deliver("events/*", {
        action: "create",
        record: makeEvent({ id: "t99event00000001" }),
      });
      await waitForTick(3);

      expect(put).toHaveBeenCalledTimes(1);
      expect(await db.events.count()).toBe(1);
      expect((await db.events.get("t99event00000001"))?.id).toBe(
        "t99event00000001",
      );
    } finally {
      put.mockRestore();
    }
  });
});
