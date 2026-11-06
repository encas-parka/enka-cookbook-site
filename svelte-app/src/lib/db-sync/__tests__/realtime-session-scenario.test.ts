/**
 * Scénario de sortie — marche 1 : wipe du transport → réconciliation →
 * toutes les déclarations accusées, une livraison, badge serein.
 *
 * Le test se lit comme le récit du ticket : trois scopes déclarés (dont un
 * filtré), le transport est vidé, on réconcilie, le transport retrouve
 * exactement les mêmes cibles, un événement réel est livré une seule fois et
 * le superviseur se déclare vivant.
 */

import { describe, expect, it, vi } from "vitest";

import { RealtimeSupervisor } from "$lib/db-sync/realtime-supervisor";
import { createSessionRealtime } from "$lib/db-sync/session-realtime";
import { createFake, sdkKey } from "./harness/fake-sdk-realtime";

async function waitForSend(sdk: ReturnType<typeof createFake>["sdk"]) {
  await vi.waitFor(
    () => {
      expect(sdk.sends.length).toBe(1);
    },
    { interval: 1, timeout: 1_000 },
  );
}

describe("sortie de marche 1 — wipe, réconciliation, une livraison", () => {
  it("restaure toutes les déclarations, livre une fois, et reste vivant", async () => {
    const { sdk, client } = createFake();
    const session = createSessionRealtime(client);
    const supervisor: RealtimeSupervisor = session.supervisor;

    // Ouverture du signal de connexion (PB_CONNECT), puis déclarations.
    sdk.connect();
    await waitForSend(sdk);
    sdk.respond(204);

    const received: string[] = [];
    supervisor.declare({
      key: "events",
      topic: "events/*",
      onEvent: () => received.push("events"),
    });
    supervisor.declare({
      key: "event_materiel",
      topic: "event_materiel/*",
      filter: "eventId = 'e1'",
      onEvent: () => received.push("event_materiel"),
    });
    supervisor.declare({
      key: "products",
      topic: "products/*",
      onEvent: () => received.push("products"),
    });

    const firstBatch = supervisor.reconcile();
    await waitForSend(sdk);
    sdk.respond(204);
    await firstBatch;

    expect(supervisor.diagnostics().map((d) => d.state)).toEqual([
      "acked",
      "acked",
      "acked",
    ]);
    expect(supervisor.live).toBe(true);

    // Wipe du transport : chaque déclaration connue est retirée du SDK.
    const keys = supervisor.diagnostics().map((d) => d.key);
    await session.transport.withdraw(keys);
    expect(sdk.keys()).toEqual(["PB_CONNECT"]);

    // Une seule réconciliation restaure l'ensemble.
    const restored = supervisor.reconcile();
    await waitForSend(sdk);
    sdk.respond(204);
    await restored;

    expect(new Set(sdk.keys())).toEqual(
      new Set([
        "PB_CONNECT",
        "events/*",
        sdkKey("event_materiel/*", { filter: "eventId = 'e1'" }),
        "products/*",
      ]),
    );
    expect(supervisor.diagnostics().map((d) => d.state)).toEqual([
      "acked",
      "acked",
      "acked",
    ]);
    expect(supervisor.live).toBe(true);

    // Une livraison réelle par scope, une seule fois.
    sdk.deliver("events/*", { action: "create", record: { id: "e1" } });
    sdk.deliver(sdkKey("event_materiel/*", { filter: "eventId = 'e1'" }), {
      action: "create",
      record: { id: "m1" },
    });
    sdk.deliver("products/*", { action: "update", record: { id: "p1" } });

    expect(received).toEqual(["events", "event_materiel", "products"]);
  });
});
