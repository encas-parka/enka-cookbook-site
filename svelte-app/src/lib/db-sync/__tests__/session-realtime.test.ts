/**
 * session-realtime — le foyer de l'instance temps réel de session.
 *
 * Le noyau est pur ; ce module est le câblage qui l'assemble à l'adaptateur et
 * expose l'instance. La fabrique est testée isolément : un faux SDK scriptable
 * prouve que `reconcile` soumet au transport, que `onSettled` relaie l'issue
 * du lot et que `reset` retire les déclarations.
 */

import { describe, expect, it, vi } from "vitest";

import { createSessionRealtime } from "$lib/db-sync/session-realtime";
import { createFake } from "./harness/fake-sdk-realtime";

async function waitForSend(sdk: ReturnType<typeof createFake>["sdk"]) {
  await vi.waitFor(
    () => {
      expect(sdk.sends.length).toBe(1);
    },
    { interval: 1, timeout: 1_000 },
  );
}

/** Ouvre le transport : l'envoi de connexion (PB_CONNECT) est acquitté. */
async function openSignal(sdk: ReturnType<typeof createFake>["sdk"]) {
  sdk.connect();
  await waitForSend(sdk);
  sdk.respond(204);
}

describe("session-realtime — foyer de l'instance", () => {
  it("la fabrique est isolée : déclaration → envoi → accusé, issue observée", async () => {
    const { sdk, client } = createFake();
    const session = createSessionRealtime(client);
    await openSignal(sdk);

    const settled = vi.fn();
    session.onSettled(settled);

    session.supervisor.declare({
      key: "events_1",
      topic: "events/*",
      onEvent: () => {},
    });
    const submission = session.reconcile();
    await waitForSend(sdk);
    sdk.respond(204);
    await submission;

    expect(sdk.keys()).toEqual(["PB_CONNECT", "events/*"]);
    expect(session.diagnostics()).toEqual([
      expect.objectContaining({ key: "events_1", state: "acked" }),
    ]);
    expect(session.supervisor.live).toBe(true);
    expect(settled).toHaveBeenCalledWith(
      [expect.objectContaining({ key: "events_1" })],
      { status: "accepted", topics: ["PB_CONNECT", "events/*"] },
      undefined,
    );
  });

  it("reset retire les déclarations du transport", async () => {
    const { sdk, client } = createFake();
    const session = createSessionRealtime(client);
    await openSignal(sdk);

    session.supervisor.declare({ key: "events_1", topic: "events/*" });
    const submission = session.reconcile();
    await waitForSend(sdk);
    sdk.respond(204);
    await submission;
    expect(sdk.keys()).toEqual(["PB_CONNECT", "events/*"]);

    await session.reset("logout");

    // Le signal PB_CONNECT de l'adaptateur est la seule entrée restante.
    expect(sdk.keys()).toEqual(["PB_CONNECT"]);
    expect(session.diagnostics()).toEqual([]);
  });
});
