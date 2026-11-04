/**
 * Décision du hook de suppression d'un matériel — logique pure partagée
 * avec le JSVM (`pocketbase/pb_hooks/lib/materiel-delete-guard.js`).
 *
 * Le test importe le module réel chargé par `require()` dans le handler :
 * pas de copie TS, le test et le serveur tranchent avec le même code.
 */

import { describe, it, expect } from "vitest";

import * as guard from "../../../../../pocketbase/pb_hooks/lib/materiel-delete-guard.js";

const MATERIEL_ID = "t19materiel0001";
const OTHER_ID = "t19materiel0002";

interface LoanInput {
  id: string;
  status: string | null;
  materiels: unknown;
}

function loan(overrides: Partial<LoanInput> = {}): LoanInput {
  return {
    id: "t19loan00000001",
    status: "asked",
    materiels: [{ materielId: MATERIEL_ID, materielName: "X", quantity: 1 }],
    ...overrides,
  };
}

function decide(
  loans: LoanInput[],
  children: Array<{ id: string }> = [],
): { action: string; loanId?: string; childIds?: string[] } {
  return (
    guard as unknown as {
      decideMaterielDelete: (input: {
        materielId: string;
        loans: LoanInput[];
        children: Array<{ id: string }>;
      }) => { action: string; loanId?: string; childIds?: string[] };
    }
  ).decideMaterielDelete({
    materielId: MATERIEL_ID,
    loans,
    children,
  });
}

describe("decideMaterielDelete — prêt actif", () => {
  it("refuse quand un prêt `asked` référence le matériel", () => {
    expect(decide([loan()])).toEqual({
      action: "refuse",
      loanId: "t19loan00000001",
    });
  });

  it("refuse aussi pour `accepted`, JSON sérialisé en chaîne", () => {
    expect(
      decide([
        loan({
          status: "accepted",
          materiels: JSON.stringify([
            { materielId: MATERIEL_ID, materielName: "X", quantity: 2 },
          ]),
        }),
      ]),
    ).toEqual({ action: "refuse", loanId: "t19loan00000001" });
  });

  it("refuse aussi quand le JSVM livre les octets de la chaîne JSON", () => {
    // Mesuré sur PB 0.37.5 : `record.get("materiels")` expose
    // `types.JSONRaw` comme un `[]uint8` (nombres), pas comme un objet.
    const bytes = Array.from(
      new TextEncoder().encode(
        JSON.stringify([{ materielId: MATERIEL_ID, quantity: 1 }]),
      ),
    );
    expect(decide([loan({ materiels: bytes })])).toEqual({
      action: "refuse",
      loanId: "t19loan00000001",
    });
  });

  it("accepte les items réduits à un id brut", () => {
    expect(decide([loan({ materiels: [MATERIEL_ID] })])).toEqual({
      action: "refuse",
      loanId: "t19loan00000001",
    });
  });

  it("ignore un prêt actif qui vise un autre matériel", () => {
    expect(
      decide([loan({ materiels: [{ materielId: OTHER_ID, quantity: 1 }] })]),
    ).toEqual({ action: "pass" });
  });

  it("ignore un JSON illisible plutôt que de bloquer la suppression", () => {
    expect(decide([loan({ materiels: "{pas du json" })])).toEqual({
      action: "pass",
    });
  });
});

describe("decideMaterielDelete — prêt non actif", () => {
  for (const status of ["completed", "refused", "canceled"] as const) {
    it(`laisse passer un prêt ${status}`, () => {
      expect(decide([loan({ status })])).toEqual({ action: "pass" });
    });
  }

  it("laisse passer un prêt sans statut connu", () => {
    expect(decide([loan({ status: null })])).toEqual({ action: "pass" });
    expect(decide([loan({ status: "unexpected" })])).toEqual({
      action: "pass",
    });
  });
});

describe("decideMaterielDelete — enfants rangés", () => {
  it("détache les enfants quand aucun prêt actif ne bloque", () => {
    expect(
      decide([loan({ status: "completed" })], [{ id: "t19child0000001" }]),
    ).toEqual({
      action: "detach",
      childIds: ["t19child0000001"],
    });
  });

  it("le refus d'un prêt actif prime sur le détachement", () => {
    expect(decide([loan()], [{ id: "t19child0000001" }])).toEqual({
      action: "refuse",
      loanId: "t19loan00000001",
    });
  });
});
