/**
 * Route `event-loan-reduce` — logique pure partagée avec le JSVM
 * (`pocketbase/pb_hooks/lib/event-loan-reduce.js`), chargée par le handler
 * `event-loan-reduce.pb.js`. Le test importe le module réel : pas de copie.
 *
 * Couvre la validation décroissante (hausse, inconnu, non-entier), le
 * prédicat participant (réplique de la règle `event_materiel` du snapshot),
 * la phase éditable minimale (miroir de `canEditItems`), la transformation
 * des items (retrait à 0, liste vidée conservée) et le plan de projections.
 */

import { describe, it, expect } from "vitest";

import * as reduce from "../../../../../pocketbase/pb_hooks/lib/event-loan-reduce.js";

interface Target {
  materielId: string;
  quantity: number;
  currentQuantity?: number;
}

interface ReduceModule {
  MESSAGES: Record<string, string>;
  parseLoanItems: (raw: unknown) => Array<Record<string, unknown>>;
  validateReduction: (
    items: unknown,
    loanItems: Array<Record<string, unknown>>,
  ) => {
    ok: boolean;
    targets?: Target[];
    changed?: boolean;
    code?: string;
    message?: string;
  };
  applyReduction: (
    loanItems: Array<Record<string, unknown>>,
    targets: Target[],
  ) => Array<Record<string, unknown>>;
  isEventParticipant: (facts: {
    userId: string;
    createdBy: string;
    guestUsers: string[];
    teamsMembers: string[][];
  }) => boolean;
  isLoanEditableForReduction: (
    loan: {
      status: string;
      startDate: string;
      endDate: string;
      returnedAt: string;
    },
    today: string,
  ) => boolean;
  planProjectionUpdates: (
    rows: Array<Record<string, unknown>>,
    loanId: string,
    targets: Target[],
  ) => {
    deleteIds: string[];
    updates: Array<{ id: string; quantity: number }>;
    detachIds: string[];
  };
  randomEntryId: (random: () => number) => string;
}

const mod = reduce as unknown as ReduceModule;

const LOAN_ITEMS = [
  { materielId: "mat-a", materielName: "Gastro", quantity: 5 },
  { materielId: "mat-b", materielName: "Verres", quantity: 3, lostQuantity: 0 },
];

describe("validateReduction — décroissance seule", () => {
  it("baisse partielle et retrait à 0 sont acceptés, changed=true", () => {
    const result = mod.validateReduction(
      [
        { materielId: "mat-a", quantity: 2 },
        { materielId: "mat-b", quantity: 0 },
      ],
      LOAN_ITEMS,
    );
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.targets).toEqual([
      { materielId: "mat-a", quantity: 2, currentQuantity: 5 },
      { materielId: "mat-b", quantity: 0, currentQuantity: 3 },
    ]);
  });

  it("égalité partout : no-op accepté (rejeu), changed=false", () => {
    const result = mod.validateReduction(
      [{ materielId: "mat-a", quantity: 5 }],
      LOAN_ITEMS,
    );
    expect(result).toMatchObject({ ok: true, changed: false });
  });

  it("hausse : refus global", () => {
    const result = mod.validateReduction(
      [{ materielId: "mat-a", quantity: 6 }],
      LOAN_ITEMS,
    );
    expect(result).toEqual({
      ok: false,
      code: "hausse_interdite",
      message: mod.MESSAGES.hausseInterdite,
    });
  });

  it("materiel absent du prêt : refus explicite", () => {
    const result = mod.validateReduction(
      [{ materielId: "mat-z", quantity: 0 }],
      LOAN_ITEMS,
    );
    expect(result).toMatchObject({ ok: false, code: "materiel_inconnu" });
  });

  it("quantités non entières, négatives ou non numériques : refus", () => {
    for (const quantity of [1.5, -1, Number.NaN, "2", null, undefined]) {
      const result = mod.validateReduction(
        [{ materielId: "mat-a", quantity }],
        LOAN_ITEMS,
      );
      expect(result).toMatchObject({
        ok: false,
        code: "payload_invalide",
      });
    }
  });

  it("items vide, absent ou non-tableau : refus", () => {
    for (const items of [[], null, undefined, { materielId: "mat-a" }]) {
      expect(mod.validateReduction(items, LOAN_ITEMS)).toMatchObject({
        ok: false,
        code: "items_vides",
      });
    }
  });

  it("doublon de materiel dans le payload : refus", () => {
    expect(
      mod.validateReduction(
        [
          { materielId: "mat-a", quantity: 1 },
          { materielId: "mat-a", quantity: 2 },
        ],
        LOAN_ITEMS,
      ),
    ).toMatchObject({ ok: false, code: "payload_invalide" });
  });
});

describe("applyReduction — transformation, prêt vidé conservé", () => {
  it("quantité cible posée, item retiré à 0, autres champs préservés", () => {
    expect(
      mod.applyReduction(LOAN_ITEMS, [
        { materielId: "mat-a", quantity: 2 },
        { materielId: "mat-b", quantity: 0 },
      ]),
    ).toEqual([{ materielId: "mat-a", materielName: "Gastro", quantity: 2 }]);
  });

  it("tous les items à 0 : liste vide (le prêt reste, statut inchangé côté handler)", () => {
    expect(
      mod.applyReduction(LOAN_ITEMS, [
        { materielId: "mat-a", quantity: 0 },
        { materielId: "mat-b", quantity: 0 },
      ]),
    ).toEqual([]);
  });

  it("items non ciblés intacts ; parse tolère chaîne JSON et octets", () => {
    const items = mod.applyReduction(LOAN_ITEMS, [
      { materielId: "mat-a", quantity: 5 },
    ]);
    expect(items).toEqual(LOAN_ITEMS);
    expect(mod.parseLoanItems(JSON.stringify(LOAN_ITEMS))).toEqual(LOAN_ITEMS);
    const bytes = Array.from(
      new TextEncoder().encode(JSON.stringify(LOAN_ITEMS)),
    );
    expect(mod.parseLoanItems(bytes)).toEqual(LOAN_ITEMS);
    expect(mod.parseLoanItems(null)).toEqual([]);
  });
});

describe("isEventParticipant — prédicat event_materiel du snapshot", () => {
  const base = {
    userId: "user-1",
    createdBy: "creator",
    guestUsers: ["guest-1"],
    teamsMembers: [["member-1"], ["member-2", "user-1"]],
  };

  it("membre d'une team liée : oui", () => {
    expect(mod.isEventParticipant(base)).toBe(true);
  });

  it("guestUser : oui", () => {
    expect(
      mod.isEventParticipant({ ...base, userId: "guest-1", teamsMembers: [] }),
    ).toBe(true);
  });

  it("créateur de l'event : oui", () => {
    expect(
      mod.isEventParticipant({ ...base, userId: "creator", teamsMembers: [] }),
    ).toBe(true);
  });

  it("étranger à toutes les branches : non", () => {
    expect(
      mod.isEventParticipant({
        userId: "outsider",
        createdBy: "creator",
        guestUsers: ["guest-1"],
        teamsMembers: [["member-1"]],
      }),
    ).toBe(false);
  });
});

describe("isLoanEditableForReduction — phase éditable minimale", () => {
  const TODAY = "2026-12-11";
  const loan = (overrides: Partial<Record<string, string>> = {}) => ({
    status: "accepted",
    startDate: "2026-12-19",
    endDate: "2026-12-21",
    returnedAt: "",
    ...overrides,
  });

  it("asked : éditable même à dates passées (phase en attente)", () => {
    expect(
      mod.isLoanEditableForReduction(
        loan({
          status: "asked",
          startDate: "2026-12-01",
          endDate: "2026-12-02",
        }),
        TODAY,
      ),
    ).toBe(true);
  });

  it("accepted à venir : éditable ; jour de début non échu : éditable", () => {
    expect(mod.isLoanEditableForReduction(loan(), TODAY)).toBe(true);
    expect(
      mod.isLoanEditableForReduction(loan({ startDate: TODAY }), TODAY),
    ).toBe(true);
  });

  it("accepted démarré avant aujourd'hui : refusé", () => {
    expect(
      mod.isLoanEditableForReduction(loan({ startDate: "2026-12-10" }), TODAY),
    ).toBe(false);
  });

  it("accepted échu (fin dépassée, début aujourd'hui incohérent) : refusé", () => {
    expect(
      mod.isLoanEditableForReduction(
        loan({ startDate: TODAY, endDate: "2026-12-10" }),
        TODAY,
      ),
    ).toBe(false);
  });

  it("accepted sans début : éditable tant que non échu, refusé ensuite", () => {
    expect(mod.isLoanEditableForReduction(loan({ startDate: "" }), TODAY)).toBe(
      true,
    );
    expect(
      mod.isLoanEditableForReduction(
        loan({ startDate: "", endDate: "2026-12-10" }),
        TODAY,
      ),
    ).toBe(false);
  });

  it("statuts terminaux et returnedAt posé : refusés", () => {
    for (const status of [
      "completed",
      "canceled",
      "refused",
      "returned",
      "archived",
    ]) {
      expect(mod.isLoanEditableForReduction(loan({ status }), TODAY)).toBe(
        false,
      );
    }
    expect(
      mod.isLoanEditableForReduction(
        loan({ returnedAt: "2026-12-10 09:00:00.000Z" }),
        TODAY,
      ),
    ).toBe(false);
  });
});

describe("planProjectionUpdates — allocations et headers", () => {
  const rows = [
    // Header auto-créé par le prêt (loanId porté), allocation mat-a.
    {
      id: "header-auto",
      loanId: "loan-1",
      groupId: "",
      sourceMaterielId: "",
      quantity: 5,
    },
    {
      id: "alloc-a",
      loanId: "loan-1",
      groupId: "header-auto",
      sourceMaterielId: "mat-a",
      quantity: 5,
    },
    // Header manuel partagé : allocation mat-b du prêt + apport manuel.
    {
      id: "header-manuel",
      loanId: "",
      groupId: "",
      sourceMaterielId: "",
      quantity: 4,
    },
    {
      id: "alloc-b",
      loanId: "loan-1",
      groupId: "header-manuel",
      sourceMaterielId: "mat-b",
      quantity: 3,
    },
    {
      id: "alloc-manuel",
      loanId: "",
      groupId: "header-manuel",
      sourceMaterielId: "",
      quantity: 1,
    },
    // Allocation d'un autre prêt sur le même materiel : intouchée.
    {
      id: "alloc-autre",
      loanId: "loan-2",
      groupId: "header-manuel",
      sourceMaterielId: "mat-a",
      quantity: 2,
    },
  ];

  it("cible 0 : allocation supprimée ; header auto devenu vide supprimé", () => {
    const plan = mod.planProjectionUpdates(rows, "loan-1", [
      { materielId: "mat-a", quantity: 0 },
    ]);
    expect(plan.deleteIds).toEqual(
      expect.arrayContaining(["alloc-a", "header-auto"]),
    );
    expect(plan.updates).toEqual([]);
    expect(plan.detachIds).toEqual([]);
  });

  it("cible partielle : allocation mise à jour, header auto conservé tel quel", () => {
    const plan = mod.planProjectionUpdates(rows, "loan-1", [
      { materielId: "mat-a", quantity: 2 },
    ]);
    expect(plan.updates).toEqual([{ id: "alloc-a", quantity: 2 }]);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.detachIds).toEqual([]);
  });

  it("header manuel : l'allocation part, le header reste (ni delete ni detach)", () => {
    const plan = mod.planProjectionUpdates(rows, "loan-1", [
      { materielId: "mat-b", quantity: 0 },
    ]);
    expect(plan.deleteIds).toEqual(["alloc-b"]);
    expect(plan.detachIds).toEqual([]);
  });

  it("header auto encore référencé par un autre apport : détaché, pas supprimé", () => {
    const withManual = [
      ...rows,
      {
        id: "alloc-manuel-auto",
        loanId: "",
        groupId: "header-auto",
        sourceMaterielId: "",
        quantity: 1,
      },
    ];
    const plan = mod.planProjectionUpdates(withManual, "loan-1", [
      { materielId: "mat-a", quantity: 0 },
    ]);
    expect(plan.deleteIds).toEqual(["alloc-a"]);
    expect(plan.detachIds).toEqual(["header-auto"]);
  });

  it("randomEntryId : 15 caractères [a-z0-9], déterministe sous random stubbé", () => {
    expect(mod.randomEntryId(() => 0)).toBe("aaaaaaaaaaaaaaa");
    expect(mod.randomEntryId(() => 0.999999)).toBe("999999999999999");
    expect(mod.randomEntryId(Math.random)).toMatch(/^[a-z0-9]{15}$/);
  });
});
