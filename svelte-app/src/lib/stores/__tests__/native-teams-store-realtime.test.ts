/**
 * @vitest-environment jsdom
 */

/**
 * NativeTeamsStore — déclaration realtime du topic `teams` (participant sans
 * collection `createSyncCollection`).
 *
 * Le handle d'abonnement EST l'état « enregistrée ». Un `setupRealtime` qui
 * se résout après un reset/teardown doit refermer son handle tardif au lieu
 * de l'assigner : sinon le teardown ne ferme plus le listener vivant et
 * `realtimeActive` ment sur un transport mort (ADR 0007 §1).
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    isAuthenticated: true,
    userId: "userteams00001",
    userName: "team-user",
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb } from "./harness/stub-pb";
import { nativeTeamsStore } from "$lib/stores/NativeTeamsStore.svelte";
import { syncRegistry } from "$lib/db-sync/pb-sync";

describe("NativeTeamsStore — reset pendant l'établissement", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await nativeTeamsStore.destroy();
  });

  it("referme le handle tardif sans l'assigner et laisse la garde libérée", async () => {
    const fake = currentFakePb();
    const originalCollection = fake.collection;
    let release!: (unsub: () => Promise<void>) => void;
    const handle = vi.fn(async () => {});
    fake.collection = function (name: string) {
      if (name !== "teams") return originalCollection.call(fake, name);
      return {
        subscribe: () =>
          new Promise<() => Promise<void>>((resolve) => {
            release = resolve;
          }),
      } as unknown as ReturnType<typeof originalCollection>;
    } as typeof fake.collection;

    const participant = syncRegistry.get("teams")!;
    try {
      const attempt = nativeTeamsStore.setupRealtime();
      expect(participant.realtimeActive).toBe(false);

      participant.resetRealtime!();
      release(handle);
      await attempt;

      expect(handle).toHaveBeenCalledTimes(1);
      expect(participant.realtimeActive).toBe(false);
    } finally {
      fake.collection = originalCollection;
    }
  });

  it("setupRealtime ré-arme après un reset (déclaration ré-armable)", async () => {
    const participant = syncRegistry.get("teams")!;

    await nativeTeamsStore.setupRealtime();
    expect(participant.realtimeActive).toBe(true);

    participant.resetRealtime!();
    expect(participant.realtimeActive).toBe(false);

    await participant.setupRealtime!();
    expect(participant.realtimeActive).toBe(true);
  });
});
