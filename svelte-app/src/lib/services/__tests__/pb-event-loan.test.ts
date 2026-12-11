/**
 * @vitest-environment happy-dom
 */

/**
 * `pb-event-loan` — contrat du payload de la route `event-loan-reduce`.
 *
 * Le service dérive `clientToday` = jour LOCAL courant (`todayInputDate`,
 * jamais la tranche UTC d'un ISO) au moment de l'envoi : la route calcule
 * la phase éditable sur ce jour borné à ±1 jour de son jour UTC. Un
 * `clientToday` explicite de l'appelant est relayé tel quel.
 */

vi.mock("pocketbase", async () => {
  const { FakePocketBase } =
    await import("../../stores/__tests__/harness/stub-pb");
  return { default: FakePocketBase };
});

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { currentFakePb } from "../../stores/__tests__/harness/stub-pb";
import { reduceEventLoan } from "$lib/services/pb-event-loan";

beforeEach(() => {
  currentFakePb().reset();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("pb-event-loan — payload clientToday", () => {
  it("sans clientToday explicite : envoie le jour LOCAL courant (00h30 locale, pas la veille UTC)", async () => {
    // 00h30 locale le 11 = encore le 10 côté UTC en Europe/Paris : une
    // dérivation par `toISOString().slice(0, 10)` enverrait « 2026-12-10 ».
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 11, 0, 30));

    await reduceEventLoan({
      eventId: "event-1",
      loanId: "loan-1",
      items: [{ materielId: "mat-a", quantity: 0 }],
    });

    expect(currentFakePb().sendCalls).toEqual([
      {
        path: "/api/enka/event-loan-reduce",
        options: {
          method: "POST",
          body: {
            eventId: "event-1",
            loanId: "loan-1",
            items: [{ materielId: "mat-a", quantity: 0 }],
            clientToday: "2026-12-11",
          },
        },
      },
    ]);
  });

  it("clientToday explicite : relayé tel quel", async () => {
    await reduceEventLoan({
      eventId: "event-1",
      loanId: "loan-1",
      items: [{ materielId: "mat-a", quantity: 2 }],
      clientToday: "2026-12-10",
    });

    const [call] = currentFakePb().sendCalls;
    expect(call?.path).toBe("/api/enka/event-loan-reduce");
    expect(call?.options?.body).toMatchObject({
      clientToday: "2026-12-10",
      items: [{ materielId: "mat-a", quantity: 2 }],
    });
  });
});
