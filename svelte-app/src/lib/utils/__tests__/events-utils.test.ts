import { describe, it, expect, vi } from "vitest";
import {
  getEventDates,
  isEventEditClosed,
  resolveEventListScope,
} from "../events.utils";
import type { EnrichedEvent } from "../../types/events.d";

// La chaîne d'imports d'events.utils (safe-operation) tire le service runes,
// non compilé par vitest — même mock que productEnrichment.test.ts
vi.mock("$lib/services/toast.service.svelte", () => ({
  toastService: { track: vi.fn() },
}));

describe("getEventDates", () => {
  it("retourne les dates stockées dans le JSON `date` (triées, dédupliquées)", () => {
    const result = getEventDates({
      date: [
        "2026-10-14T20:00:00.000Z",
        "2026-10-12T12:00:00.000Z",
        "2026-10-14T20:00:00.000Z",
      ],
      meals: [],
    });
    expect(result).toEqual([
      "2026-10-12T12:00:00.000Z",
      "2026-10-14T20:00:00.000Z",
    ]);
  });

  it("retombe sur les dates des repas quand `date` est vide", () => {
    const result = getEventDates({
      date: null,
      meals: [
        { date: "2026-11-01T19:00:00.000Z" },
        { date: "2026-10-30T12:00:00.000Z" },
      ],
    });
    expect(result).toEqual([
      "2026-10-30T12:00:00.000Z",
      "2026-11-01T19:00:00.000Z",
    ]);
  });

  it("retombe sur les repas quand `date` est absent ou non-tableau", () => {
    expect(
      getEventDates({ meals: [{ date: "2026-12-24T20:00:00.000Z" }] }),
    ).toEqual(["2026-12-24T20:00:00.000Z"]);
    expect(getEventDates({ date: "n'est pas un tableau", meals: [] })).toEqual(
      [],
    );
  });

  it("ignore les dates de repas vides", () => {
    const result = getEventDates({
      date: null,
      meals: [{ date: "" }, { date: "2026-10-20T12:00:00.000Z" }],
    });
    expect(result).toEqual(["2026-10-20T12:00:00.000Z"]);
  });

  it("retourne un tableau vide sans date ni repas", () => {
    expect(getEventDates({ date: null, meals: [] })).toEqual([]);
    expect(getEventDates({})).toEqual([]);
  });
});

describe("resolveEventListScope", () => {
  const makeEvent = (id: string, teams?: string[]): EnrichedEvent =>
    ({ id, teams }) as unknown as EnrichedEvent;
  const pastEvents = [
    makeEvent("e1", ["team-a"]),
    makeEvent("e2", ["team-b"]),
    makeEvent("e3", ["team-a", "team-b"]),
    makeEvent("e4"), // sans teams (invitations individuelles)
  ];

  it("sans param (null ou vide) : tous les événements, ordre préservé", () => {
    expect(resolveEventListScope(pastEvents, null, () => true)).toEqual({
      kind: "all",
      events: pastEvents,
    });
    expect(resolveEventListScope(pastEvents, "", () => false).kind).toBe("all");
  });

  it("équipe connue : seuls ses événements, ordre du store préservé", () => {
    const scope = resolveEventListScope(pastEvents, "team-a", () => true);
    expect(scope).toEqual({
      kind: "team",
      teamId: "team-a",
      events: [pastEvents[0], pastEvents[2]],
    });
  });

  it("équipe sans événement passé : périmètre valide, liste vide (pas invalid)", () => {
    const scope = resolveEventListScope(pastEvents, "team-c", () => true);
    expect(scope).toEqual({ kind: "team", teamId: "team-c", events: [] });
  });

  it("équipe inconnue ou non autorisée : invalid (couvre les deux, indiscernables côté client)", () => {
    const scope = resolveEventListScope(pastEvents, "ghost", () => false);
    expect(scope).toEqual({ kind: "invalid", teamId: "ghost" });
  });
});

describe("isEventEditClosed", () => {
  const event = { dateEnd: "2026-12-20" };

  it("jour de fin, lendemain : encore ouvert", () => {
    expect(isEventEditClosed(event, "2026-12-20")).toBe(false);
    expect(isEventEditClosed(event, "2026-12-21")).toBe(false);
  });

  it("surlendemain et au-delà : clôturé", () => {
    expect(isEventEditClosed(event, "2026-12-22")).toBe(true);
    expect(isEventEditClosed(event, "2026-12-25")).toBe(true);
  });

  it("avant la date de fin : ouvert", () => {
    expect(isEventEditClosed(event, "2026-12-19")).toBe(false);
  });

  it("sans dateEnd : jamais clôturé", () => {
    expect(isEventEditClosed({ dateEnd: null }, "2030-01-01")).toBe(false);
  });

  it("lit le jour local d'un datetime PocketBase", () => {
    const pbEvent = { dateEnd: "2026-12-20 00:00:00.000Z" };
    expect(isEventEditClosed(pbEvent, "2026-12-21")).toBe(false);
    expect(isEventEditClosed(pbEvent, "2026-12-22")).toBe(true);
  });
});
