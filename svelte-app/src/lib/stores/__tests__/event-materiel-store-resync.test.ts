/**
 * @vitest-environment jsdom
 */

/**
 * EventMaterielStore.syncRevalidate — révalidation scoppée au resync (C2).
 *
 * Pins the contract: while an event page is open, a network return catches
 * up the active event's rows WITHOUT reload (scoped delta honoring the
 * scoped cursor — rows added by other participants during the outage land
 * in the reactive items the page renders from); with no active event the
 * method is a SILENT no-op (no request, no warning) — the resync fires
 * app-wide and "no event open" is the normal state, not an error.
 *
 * Exercises the real chain: FakePocketBase transport → runFetch delta →
 * Dexie upsert → bridgeToMapFiltered liveQuery → SvelteMap.
 */

vi.mock("$lib/stores/GlobalState.svelte", () => ({
  globalState: {
    userName: "test-user",
    userId: "test-user",
    isAuthenticated: true,
  },
}));

vi.mock("pocketbase", async () => {
  const { FakePocketBase } = await import("./harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, vi } from "vitest";
import { currentFakePb, pbDate } from "./harness/stub-pb";
import { clearDexie } from "./harness/seed-dexie";
import { waitForTick } from "./harness/wait-for-tick";
import {
  makeEventMaterielRecord,
  TEST_EM_HEADER_ID,
  TEST_EVENT_ID,
} from "./harness/fixtures";
import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
import { db } from "$lib/db-sync/pb-sync";

/** Second event — scope-leak probe (never opened by the store). */
const OTHER_EVENT_ID = "t07event0000002";

// Fixed PB datetimes — the delta cursor is the whole contract.
const T0 = pbDate(new Date("2026-06-08T10:00:00.000Z"));
const T1 = pbDate(new Date("2026-06-08T11:30:00.000Z"));

/**
 * `vi.spyOn(console, …)` ne capture pas les appels émis depuis les modules
 * transformés (vite-node) — wrap manuel, lui, voit tout.
 */
function captureConsole(method: "log" | "warn"): {
  lines: string[];
  restore(): void;
} {
  const lines: string[] = [];
  const orig = console[method].bind(console);
  console[method] = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
    orig(...args);
  };
  return {
    lines,
    restore: () => {
      console[method] = orig;
    },
  };
}

describe("EventMaterielStore.syncRevalidate — sans event actif", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("no-op silencieux : aucune requête émise, aucun avertissement", async () => {
    // Singleton vierge : aucun initializeForEvent n'a posé de scope.
    const fakePb = currentFakePb();
    const collectionSpy = vi.spyOn(fakePb, "collection");
    const warns = captureConsole("warn");

    await eventMaterielStore.syncRevalidate();

    expect(collectionSpy).not.toHaveBeenCalled();
    expect(warns.lines).toEqual([]);

    collectionSpy.mockRestore();
    warns.restore();
  });
});

describe("EventMaterielStore.syncRevalidate — event actif", () => {
  beforeEach(async () => {
    currentFakePb().reset();
    await clearDexie();
  });

  it("rattrape sans reload les rows manquées de l'event actif, sans toucher aux autres events", async () => {
    const fakePb = currentFakePb();

    // État de départ : un header de l'event actif, vu à l'ouverture de la
    // page (initialFetch pose le curseur scoppé à T0).
    fakePb.seed("event_materiel", [
      makeEventMaterielRecord({
        id: TEST_EM_HEADER_ID,
        eventId: TEST_EVENT_ID,
        updated: T0,
      }),
    ]);
    await eventMaterielStore.initializeForEvent(TEST_EVENT_ID);
    await waitForTick(5); // liveQuery → bridge → SvelteMap (async)
    expect(eventMaterielStore.items.length).toBe(1);

    // Pendant la coupure (SSE mort, pas de push) : un autre participant
    // apporte une row sur l'event actif ; un tiers en apporte une sur un
    // AUTRE event — le fetch scoppé ne doit ramener que la première.
    fakePb.putRecord(
      "event_materiel",
      makeEventMaterielRecord({
        id: "t07evem00000002",
        eventId: TEST_EVENT_ID,
        updated: T1,
        name: "Apport autre participant",
      }),
    );
    fakePb.putRecord(
      "event_materiel",
      makeEventMaterielRecord({
        id: "t07evem00000003",
        eventId: OTHER_EVENT_ID,
        updated: T1,
        name: "Row d'un autre event",
      }),
    );

    const logs = captureConsole("log");
    await eventMaterielStore.syncRevalidate();
    await waitForTick(5); // liveQuery → bridge → SvelteMap (async)
    logs.restore();

    // La row manquée est visible dans les items que rend la page…
    const names = eventMaterielStore.items.map((i) => i.name).sort();
    expect(names).toEqual(["Apport autre participant", "Tables pliantes"]);
    // …et le scope ne fuit pas : la row de l'autre event n'est jamais venue.
    expect(await db.eventMateriels.get("t07evem00000003")).toBeUndefined();
    expect(await db.eventMateriels.get("t07evem00000002")).toBeDefined();

    // Le fetch delta scoppé est passé par runFetch (format du log d'acceptance).
    expect(logs.lines).toContainEqual(
      expect.stringMatching(
        new RegExp(
          `^\\[pb-sync\\] event_materiel:${TEST_EVENT_ID}: fetching with filter=`,
        ),
      ),
    );
  });
});
