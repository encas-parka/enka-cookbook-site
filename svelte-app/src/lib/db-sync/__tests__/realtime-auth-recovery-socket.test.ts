/**
 * @vitest-environment happy-dom
 */

/**
 * Récupération `auth-mismatch` — la socket doit être recyclée.
 *
 * Fait serveur (ADR 0007, Contexte) : PocketBase lie l'auth du client à son
 * `clientId` au premier subscribe et refuse en `403 isSameAuth` toute
 * re-soumission du même `clientId` avec une autre auth. Rejouer sur la même
 * socket ne peut donc pas aboutir.
 *
 * Le faux SDK de cette suite modélise la liaison (`bindAuth`) : un envoi dont
 * le `clientId` est lié à une autre auth est refusé `403`, sans déconnexion ;
 * un `clientId` neuf est accepté. Scénario : lot refusé `403` →
 * `reset("auth-mismatch")` → **socket recyclée**, lot accepté, `live` vrai.
 * Sans recyclage, le rejeu repart sur le même `clientId` et reçoit le même
 * `403`.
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
import {
  closeSessionRealtime,
  getSessionRealtime,
  reconcileSessionRealtime,
  resetSessionRealtime,
} from "$lib/db-sync/session-realtime";
import type { Main } from "$lib/types/pb";
import { clearDexie } from "../../stores/__tests__/harness/seed-dexie";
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

/** Acquitte les envois jusqu'à ce que `work` soit terminé. */
async function settle(work: Promise<unknown>): Promise<void> {
  let done = false;
  void work.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  for (let i = 0; i < 20 && !done; i++) {
    await waitForTick(1);
    while (sdk.sends.length > 0) {
      sdk.respond(204);
      await waitForTick(1);
    }
  }
  await work;
}

async function drain(): Promise<void> {
  await waitForTick(2);
  while (sdk.sends.length > 0) {
    sdk.respond(204);
    await waitForTick(1);
  }
}

const eventsKey = "events/*";

describe("récupération auth-mismatch — recyclage de la socket", () => {
  beforeEach(async () => {
    await clearDexie();
    closeSessionRealtime();
    await resetSessionRealtime("logout");
    sdk.subscribeCalls.length = 0;
    sdk.sends.length = 0;
    sdk.wipe();
    sdk.isConnected = false;
    sdk.bindAuth("A");

    // Ouvre la session : PB_CONNECT est souscrit puis la socket se connecte.
    getSessionRealtime();
    await drain();
  });

  it("un 403 sur la socket établie est résolu par un clientId neuf", async () => {
    const collection = createSyncCollection<Main>(fakePb, db.events, "events");
    collection.subscribe();
    await drain();
    expect(getSessionRealtime().supervisor.live).toBe(true);
    const firstClientId = sdk.clientId;
    expect(firstClientId).not.toBe("");

    // Le SDK a perdu la carte des écouteurs (wipe/reconnexion) et l'auth du
    // client a changé : la re-soumission part sur la MÊME socket.
    sdk.wipe();
    sdk.authBinding!.auth = "B";
    await settle(reconcileSessionRealtime());
    expect(getSessionRealtime().supervisor.live).toBe(false);
    expect(
      getSessionRealtime()
        .diagnostics()
        .map((diagnostic) => diagnostic.state),
    ).toEqual(["unacked"]);

    // La récupération : reset d'identité puis rejeu. Avec recyclage, la
    // socket est libérée, PB_CONNECT ré-armé, et le lot part sur un clientId
    // neuf lié à l'auth courante.
    await settle(resetSessionRealtime("auth-mismatch"));

    expect(sdk.clientId).not.toBe("");
    expect(getSessionRealtime().supervisor.live).toBe(true);
    expect(
      getSessionRealtime()
        .diagnostics()
        .map((diagnostic) => diagnostic.state),
    ).toEqual(["acked"]);
    expect(sdk.clientId).not.toBe(firstClientId);
    expect(collection.isLive()).toBe(true);
    expect(sdk.listenerCount(eventsKey)).toBe(1);
    expect(sdk.listenerCount("PB_CONNECT")).toBe(1);

    // Le rejeu est bien parti avec le clientId neuf.
    const freshSend = sdk.lastSentSubscriptions;
    expect(freshSend).toContain(eventsKey);
  });
});
