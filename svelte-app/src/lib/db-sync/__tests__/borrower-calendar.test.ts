/**
 * Jour calendaire emprunteur (`lib/borrower-calendar.js`) — lib autonome
 * dupliquée de `lib/event-loan-reduce.js` : le test de parité importe les
 * deux modules réels et vérifie qu'ils tranchent identiquement sur les mêmes
 * fixtures (même jour, ±1 jour, hors fenêtre, absent, invalide, jour serveur
 * invalide). `parseValidDay`, analyse unique des dates injectée dans les
 * décisions emprunteur, est testée sur son contrat propre.
 */

import { describe, it, expect } from "vitest";

import * as calendarModule from "../../../../../pocketbase/pb_hooks/lib/borrower-calendar.js";
import * as reduceModule from "../../../../../pocketbase/pb_hooks/lib/event-loan-reduce.js";

interface CalendarModule {
  parseValidDay: (value: unknown) => string;
  isValidDay: (value: unknown) => boolean;
  resolveClientToday: (clientToday: unknown, serverToday: string) => string;
}

interface ReduceModule {
  isValidDay: (value: unknown) => boolean;
  resolveClientToday: (clientToday: unknown, serverToday: string) => string;
}

const calendar = calendarModule as unknown as CalendarModule;
const reduce = reduceModule as unknown as ReduceModule;

const SERVER_TODAY = "2026-12-25";

const RESOLUTION_FIXTURES: Array<{
  label: string;
  clientToday: unknown;
  serverToday: string;
  expected?: string;
}> = [
  {
    label: "même jour",
    clientToday: "2026-12-25",
    serverToday: SERVER_TODAY,
    expected: "2026-12-25",
  },
  {
    label: "veille acceptée (-1)",
    clientToday: "2026-12-24",
    serverToday: SERVER_TODAY,
    expected: "2026-12-24",
  },
  {
    label: "lendemain accepté (+1)",
    clientToday: "2026-12-26",
    serverToday: SERVER_TODAY,
    expected: "2026-12-26",
  },
  {
    label: "hors fenêtre (-2) → repli",
    clientToday: "2026-12-23",
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "hors fenêtre (+2) → repli",
    clientToday: "2026-12-27",
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "absent → repli",
    clientToday: undefined,
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "null → repli",
    clientToday: null,
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "chaîne vide → repli",
    clientToday: "",
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "format invalide → repli",
    clientToday: "25/12/2026",
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "jour inexistant → repli",
    clientToday: "2026-02-30",
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "date-heure non jour → repli",
    clientToday: "2026-12-25T10:00:00Z",
    serverToday: SERVER_TODAY,
    expected: SERVER_TODAY,
  },
  {
    label: "bascule d'année (-1)",
    clientToday: "2025-12-31",
    serverToday: "2026-01-01",
    expected: "2025-12-31",
  },
  {
    label: "bascule d'année (+1)",
    clientToday: "2027-01-01",
    serverToday: "2026-12-31",
    expected: "2027-01-01",
  },
  {
    label: "année bissextile",
    clientToday: "2028-02-29",
    serverToday: "2028-02-28",
    expected: "2028-02-29",
  },
  {
    label: "jour serveur invalide → renvoie tel quel",
    clientToday: "2026-12-25",
    serverToday: "",
  },
  {
    label: "jour serveur invalide non vide",
    clientToday: "2026-12-25",
    serverToday: "n/a",
  },
];

describe("borrower-calendar — parité avec event-loan-reduce.js", () => {
  it("resolveClientToday : résultats identiques sur toutes les fixtures", () => {
    for (const fixture of RESOLUTION_FIXTURES) {
      const ours = calendar.resolveClientToday(
        fixture.clientToday,
        fixture.serverToday,
      );
      const reference = reduce.resolveClientToday(
        fixture.clientToday,
        fixture.serverToday,
      );
      expect(ours, fixture.label).toBe(reference);
      if (fixture.expected !== undefined) {
        expect(ours, fixture.label).toBe(fixture.expected);
      }
    }
  });

  it("parseValidDay : accepte les formes soumises et minuit UTC, refuse le reste", () => {
    expect(calendar.parseValidDay("2027-01-10")).toBe("2027-01-10");
    expect(calendar.parseValidDay("2027-01-10 00:00:00.000Z")).toBe(
      "2027-01-10",
    );
    expect(calendar.parseValidDay("2027-01-10T00:00:00.000Z")).toBe(
      "2027-01-10",
    );
    expect(calendar.parseValidDay("2028-02-29")).toBe("2028-02-29");
    expect(calendar.parseValidDay("2026-02-29")).toBe("");
    expect(calendar.parseValidDay("2026-02-30")).toBe("");
    expect(calendar.parseValidDay("2026-1-1")).toBe("");
    expect(calendar.parseValidDay("2027-01-10 10:00:00.000Z")).toBe("");
    expect(calendar.parseValidDay("2027-01-10T10:00:00.000Z")).toBe("");
    expect(calendar.parseValidDay("10/01/2027")).toBe("");
    expect(calendar.parseValidDay("")).toBe("");
    expect(calendar.parseValidDay(null)).toBe("");
    expect(calendar.parseValidDay(undefined)).toBe("");
    expect(calendar.parseValidDay(123)).toBe("");
  });

  it("isValidDay : même validation calendaire", () => {
    const values: unknown[] = [
      "2026-12-25",
      "2026-02-30",
      "2026-02-29",
      "2028-02-29",
      "2026-13-01",
      "2026-1-1",
      "2026-12-25 00:00:00.000Z",
      "",
      null,
      123,
    ];
    for (const value of values) {
      expect(calendar.isValidDay(value), String(value)).toBe(
        reduce.isValidDay(value),
      );
    }
  });
});
