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
  ENTRY_ID_MAX_LENGTH: number;
  BUSINESS_FIELDS: string[];
  parseModifications: (raw: unknown) => TraceEntry[];
  isTerminalStatus: (status: unknown) => boolean;
  referenceIdentity: (loan: unknown) => string | null;
  deriveModificationAction: (
    stored: Record<string, unknown>,
    submitted: Record<string, unknown>,
  ) => "accepted" | "amended" | null;
  isValidEntryId: (entryId: unknown) => boolean;
  mergeModifications: (
    stored: unknown,
    submitted: unknown,
    actor: { id: string; name: string },
    nowIso: string,
    derivedAction?: string | null,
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

  it("accepte le tableau parsé (via getString côté handler) et la chaîne JSON, filtre les non-objets", () => {
    const stored = [entry(), "junk", 42, null];
    expect(mod.parseModifications(JSON.stringify(stored))).toEqual([entry()]);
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
      mod.mergeModifications([first, second], submitted, ACTOR, NOW, "amended"),
    ).toEqual([first, second]);
  });

  it("rejeu du même entryId déjà stocké : pas de doublon, même avec une action dérivée", () => {
    const stored = [entry({ entryId: "replay00000001" })];
    const submitted = [
      entry({ entryId: "replay00000001", action: "accepted" }),
    ];
    expect(
      mod.mergeModifications(stored, submitted, ACTOR, NOW, "amended"),
    ).toEqual(stored);
  });

  it("une entrée nouvelle est reconstruite : acteur de session, horodatage serveur, action DÉRIVÉE (l'action soumise est ignorée)", () => {
    const submitted = [
      entry({
        entryId: "new00000000001",
        actorId: "tiers",
        actorName: "Usurpé",
        at: "1999-01-01T00:00:00.000Z",
        // accepted fantôme : le serveur dérive amended, jamais la valeur client.
        action: "accepted",
      }),
    ];
    expect(
      mod.mergeModifications([], submitted, ACTOR, NOW, "amended"),
    ).toEqual([
      {
        entryId: "new00000000001",
        at: NOW,
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "amended",
      },
    ]);
  });

  it("event_reduced client jamais stocké tel quel : seule l'action dérivée serveur fait foi", () => {
    const submitted = [
      entry({ entryId: "a000000000001", action: "event_reduced" }),
      entry({ entryId: "a000000000002", action: "nimporte-quoi" }),
      { entryId: "a000000000003" },
    ];
    // Chemin API (hook) : dérivée = amended → l'entrée client event_reduced
    // est reconstruite en amended, et une seule entrée est appendée.
    expect(
      mod
        .mergeModifications([], submitted, ACTOR, NOW, "amended")
        .map((e) => [e.entryId, e.action]),
    ).toEqual([["a000000000001", "amended"]]);
    // Chemin interne route de réduction : event_reduced posé explicitement.
    expect(
      mod.mergeModifications([], submitted, ACTOR, NOW, "event_reduced"),
    ).toMatchObject([{ entryId: "a000000000001", action: "event_reduced" }]);
  });

  it("aucune action dérivée (null, absente ou inconnue) : zéro append, même avec des entrées soumises", () => {
    const stored = [entry()];
    const submitted = [entry({ entryId: "new000000000009" })];
    for (const derived of [null, undefined, "nimporte-quoi"]) {
      expect(
        mod.mergeModifications(stored, submitted, ACTOR, NOW, derived),
      ).toEqual(stored);
    }
  });

  it("au plus UNE entrée par requête : la première entrée nouvelle valide, les suivantes ignorées", () => {
    const merged = mod.mergeModifications(
      [],
      [
        entry({ entryId: "" }),
        entry({ entryId: "firstnew0000001", actorName: "Premier" }),
        entry({ entryId: "secondnew000001", actorName: "Second" }),
      ],
      ACTOR,
      NOW,
      "accepted",
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      entryId: "firstnew0000001",
      action: "accepted",
    });
  });

  it("entryId borné : non-vide, chaîne, ≤ ENTRY_ID_MAX_LENGTH (64) — au-delà ou non-chaîne, l'entrée est écartée", () => {
    expect(mod.isValidEntryId("x".repeat(64))).toBe(true);
    expect(mod.isValidEntryId("x".repeat(65))).toBe(false);
    expect(mod.isValidEntryId("")).toBe(false);
    expect(mod.isValidEntryId(42)).toBe(false);
    expect(mod.isValidEntryId(null)).toBe(false);

    const merged = mod.mergeModifications(
      [],
      [
        entry({ entryId: "x".repeat(65) }),
        entry({ entryId: "valid0000000001" }),
      ],
      ACTOR,
      NOW,
      "amended",
    );
    expect(merged.map((e) => e.entryId)).toEqual(["valid0000000001"]);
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
      "amended",
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].entryId).toBe("dup0000000001");
    expect(merged[0].actorName).toBe(ACTOR.name);
  });

  it("ancien client (modifications absent/null soumis) : le journal stocké est inchangé", () => {
    const stored = [entry()];
    expect(mod.mergeModifications(stored, null, ACTOR, NOW, "amended")).toEqual(
      stored,
    );
    expect(
      mod.mergeModifications(stored, undefined, ACTOR, NOW, "amended"),
    ).toEqual(stored);
  });

  it("les entrées stockées livrées en texte JSON (getString) sont relues avant fusion", () => {
    const stored = [entry()];
    const merged = mod.mergeModifications(
      JSON.stringify(stored),
      [entry({ entryId: "new000000000002" })],
      ACTOR,
      NOW,
      "amended",
    );
    expect(merged).toHaveLength(2);
    expect(merged[0]).toEqual(stored[0]);
    expect(merged[1].entryId).toBe("new000000000002");
  });
});

describe("deriveModificationAction — action dérivée de la transition, hors modifications", () => {
  const base = {
    status: "asked",
    notes: "avant",
    materiels: [{ materielId: "mat-a", quantity: 2 }],
  };

  it("aucun changement métier : null (entrée fictive soumise = zéro append)", () => {
    expect(mod.deriveModificationAction(base, { ...base })).toBeNull();
    // Seul `modifications` diffère (et les champs système) : toujours null.
    expect(
      mod.deriveModificationAction(base, {
        ...base,
        modifications: [{ entryId: "fake00000000001" }],
        updated: "2026-12-11 12:00:00.000Z",
      }),
    ).toBeNull();
  });

  it("seul le passage à accepted : accepted (depuis asked comme depuis le statut vide)", () => {
    expect(
      mod.deriveModificationAction(base, { ...base, status: "accepted" }),
    ).toBe("accepted");
    expect(
      mod.deriveModificationAction(
        { ...base, status: "" },
        { ...base, status: "accepted" },
      ),
    ).toBe("accepted");
  });

  it("accepted fantôme rejeté en amended : autre champ changé, ou statut déjà accepted", () => {
    // Notes changées, statut inchangé : ce que le client appelle à tort accepted.
    expect(
      mod.deriveModificationAction(base, { ...base, notes: "après" }),
    ).toBe("amended");
    // Acceptation + autre champ dans le même patch : amended (miroir client).
    expect(
      mod.deriveModificationAction(base, {
        ...base,
        status: "accepted",
        notes: "après",
      }),
    ).toBe("amended");
    // Déjà accepted, statut inchangé.
    expect(
      mod.deriveModificationAction(
        { ...base, status: "accepted" },
        { ...base, status: "accepted", notes: "après" },
      ),
    ).toBe("amended");
  });

  it("materiels : quantité changée = amended ; ordre des clés JSON sans effet ; ordre des items significatif", () => {
    expect(
      mod.deriveModificationAction(base, {
        ...base,
        materiels: [{ materielId: "mat-a", quantity: 3 }],
      }),
    ).toBe("amended");
    expect(
      mod.deriveModificationAction(base, {
        ...base,
        materiels: [{ quantity: 2, materielId: "mat-a" }],
      }),
    ).toBeNull();
    const two = {
      ...base,
      materiels: [
        { materielId: "mat-a", quantity: 2 },
        { materielId: "mat-b", quantity: 1 },
      ],
    };
    expect(
      mod.deriveModificationAction(two, {
        ...two,
        materiels: [...two.materiels].reverse(),
      }),
    ).toBe("amended");
  });

  it("transition terminale seule : amended (le client légitime ne soumet alors aucune entrée)", () => {
    expect(
      mod.deriveModificationAction(base, { ...base, status: "completed" }),
    ).toBe("amended");
  });

  it("BUSINESS_FIELDS couvre les champs métier et exclut modifications/id/created/updated", () => {
    expect(mod.BUSINESS_FIELDS).toContain("materiels");
    expect(mod.BUSINESS_FIELDS).toContain("status");
    for (const excluded of ["modifications", "id", "created", "updated"]) {
      expect(mod.BUSINESS_FIELDS).not.toContain(excluded);
    }
    expect(mod.ENTRY_ID_MAX_LENGTH).toBe(64);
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
