/**
 * Traçabilité des acteurs sur `materiel_loan` — logique pure partagée avec
 * le JSVM (`pocketbase/pb_hooks/lib/materiel-loan-trace.js`), chargée par le
 * handler du hook `materiel-loan-trace.pb.js`.
 *
 * Le test importe le module réel : pas de copie TS, le test et le serveur
 * tranchent avec le même code. Couvre la fusion append-only (stocké intact,
 * entrées nouvelles reconstruites avec l'acteur de session forcé) et la
 * décision de tampon de clôture (stamp/keep/clear).
 */

import { describe, it, expect } from "vitest";

import * as trace from "../../../../../pocketbase/pb_hooks/lib/materiel-loan-trace.js";

interface TraceEntry {
  entryId: string;
  at: string;
  actorId: string;
  actorName: string;
  action: string;
}

interface TraceModule {
  parseModifications: (raw: unknown) => TraceEntry[];
  isTerminalStatus: (status: unknown) => boolean;
  referenceIdentity: (loan: unknown) => string | null;
  mergeModifications: (
    stored: unknown,
    submitted: unknown,
    actor: { id: string; name: string },
    nowIso: string,
  ) => TraceEntry[];
  decideLoanClosure: (input: {
    storedStatus: string;
    requestedStatus: string;
  }) => string;
}

const mod = trace as unknown as TraceModule;

const NOW = "2026-12-11T10:00:00.000Z";
const ACTOR = { id: "session-user-1", name: "Session User" };

function entry(overrides: Partial<TraceEntry> = {}): TraceEntry {
  return {
    entryId: "entry000000001",
    at: "2026-12-10T08:00:00.000Z",
    actorId: "original-actor",
    actorName: "Original",
    action: "amended",
    ...overrides,
  };
}

describe("parseModifications — formes JSVM et anciens clients", () => {
  it("null, absent et non-tableau valent [] (le stocké sera réarmé)", () => {
    expect(mod.parseModifications(null)).toEqual([]);
    expect(mod.parseModifications(undefined)).toEqual([]);
    expect(mod.parseModifications("")).toEqual([]);
    expect(mod.parseModifications({ entryId: "x" })).toEqual([]);
    expect(mod.parseModifications("{pas du json")).toEqual([]);
  });

  it("accepte la chaîne JSON et le tableau d'octets, filtre les non-objets", () => {
    const stored = [entry(), "junk", 42, null];
    expect(mod.parseModifications(JSON.stringify(stored))).toEqual([entry()]);
    const bytes = Array.from(
      new TextEncoder().encode(JSON.stringify([entry()])),
    );
    expect(mod.parseModifications(bytes)).toEqual([entry()]);
    expect(mod.parseModifications(stored)).toEqual([entry()]);
  });
});

describe("mergeModifications — journal append-only, acteur forcé", () => {
  it("le stocké survit intact à la suppression, au réordonnancement et à la réécriture", () => {
    const first = entry({ entryId: "stored0000001", actorName: "Alice" });
    const second = entry({
      entryId: "stored0000002",
      actorName: "Bob",
      action: "accepted",
    });
    const submitted = [
      // Réécriture fabriquée de la première entrée : ignorée.
      { ...second, actorName: "Falsifié" },
      { ...first, actorId: "tiers", actorName: "Falsifié", at: "1999-01-01" },
    ];
    expect(
      mod.mergeModifications([first, second], submitted, ACTOR, NOW),
    ).toEqual([first, second]);
  });

  it("une entrée nouvelle est reconstruite : acteur de session, horodatage serveur, action validée", () => {
    const submitted = [
      entry({
        entryId: "new00000000001",
        actorId: "tiers",
        actorName: "Usurpé",
        at: "1999-01-01T00:00:00.000Z",
        action: "accepted",
      }),
    ];
    expect(mod.mergeModifications([], submitted, ACTOR, NOW)).toEqual([
      {
        entryId: "new00000000001",
        at: NOW,
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "accepted",
      },
    ]);
  });

  it("action inconnue ou absente retombe sur amended ; event_reduced est conservé", () => {
    const merged = mod.mergeModifications(
      [],
      [
        entry({ entryId: "a000000000001", action: "nimporte-quoi" }),
        entry({ entryId: "a000000000002", action: "event_reduced" }),
        { entryId: "a000000000003" },
      ],
      ACTOR,
      NOW,
    );
    expect(merged.map((e) => e.action)).toEqual([
      "amended",
      "event_reduced",
      "amended",
    ]);
  });

  it("sans entryId stable : écartée ; doublon d'entryId nouvelle : une seule fois", () => {
    const merged = mod.mergeModifications(
      [],
      [
        entry({ entryId: "" }),
        { actorId: "tiers", action: "amended" },
        entry({ entryId: "dup0000000001", actorName: "Premier" }),
        entry({ entryId: "dup0000000001", actorName: "Second" }),
      ],
      ACTOR,
      NOW,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].entryId).toBe("dup0000000001");
    expect(merged[0].actorName).toBe(ACTOR.name);
  });

  it("ancien client (modifications absent/null soumis) : le journal stocké est inchangé", () => {
    const stored = [entry()];
    expect(mod.mergeModifications(stored, null, ACTOR, NOW)).toEqual(stored);
    expect(mod.mergeModifications(stored, undefined, ACTOR, NOW)).toEqual(
      stored,
    );
  });

  it("les entrées stockées livrées en octets JSVM sont relues avant fusion", () => {
    const stored = [entry()];
    const bytes = Array.from(new TextEncoder().encode(JSON.stringify(stored)));
    const merged = mod.mergeModifications(
      bytes,
      [entry({ entryId: "new000000000002" })],
      ACTOR,
      NOW,
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]).toEqual(stored[0]);
    expect(merged[1].entryId).toBe("new000000000002");
  });
});

describe("decideLoanClosure — stamp, keep, clear", () => {
  it.each([
    ["asked", "completed"],
    ["accepted", "completed"],
    ["asked", "refused"],
    ["accepted", "canceled"],
    ["asked", "returned"],
    ["accepted", "archived"],
    ["", "completed"],
  ] as const)("transition %s → %s : stamp", (stored, requested) => {
    expect(
      mod.decideLoanClosure({
        storedStatus: stored,
        requestedStatus: requested,
      }),
    ).toBe("stamp");
  });

  it.each([
    ["completed", "completed"],
    ["canceled", "canceled"],
    ["refused", "refused"],
    ["completed", "canceled"],
    ["returned", "archived"],
  ] as const)(
    "déjà clos %s → %s : keep (tampon stocké réarmé, jamais réattribué)",
    (stored, requested) => {
      expect(
        mod.decideLoanClosure({
          storedStatus: stored,
          requestedStatus: requested,
        }),
      ).toBe("keep");
    },
  );

  it.each([
    ["completed", "accepted"],
    ["canceled", "asked"],
    ["accepted", "accepted"],
    ["asked", "asked"],
    ["", ""],
  ] as const)("ouvert ou réouvert %s → %s : clear", (stored, requested) => {
    expect(
      mod.decideLoanClosure({
        storedStatus: stored,
        requestedStatus: requested,
      }),
    ).toBe("clear");
  });
});

describe("referenceIdentity et isTerminalStatus", () => {
  it("la chaîne responsible → borrower → createdBy, sinon null", () => {
    expect(
      mod.referenceIdentity({
        responsibleId: "r",
        borrowerUser: "b",
        createdBy: "c",
      }),
    ).toBe("r");
    expect(
      mod.referenceIdentity({
        responsibleId: "",
        borrowerUser: "b",
        createdBy: "c",
      }),
    ).toBe("b");
    expect(mod.referenceIdentity({ createdBy: "c" })).toBe("c");
    expect(mod.referenceIdentity({})).toBeNull();
    expect(mod.referenceIdentity(null)).toBeNull();
  });

  it("les terminaux historiques returned/archived comptent comme terminaux", () => {
    for (const status of [
      "completed",
      "canceled",
      "refused",
      "returned",
      "archived",
    ]) {
      expect(mod.isTerminalStatus(status)).toBe(true);
    }
    expect(mod.isTerminalStatus("accepted")).toBe(false);
    expect(mod.isTerminalStatus("")).toBe(false);
  });
});
