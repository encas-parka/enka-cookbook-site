/**
 * Route `event-loan-reduce` — logique pure partagée avec le JSVM
 * (`pocketbase/pb_hooks/lib/event-loan-reduce.js`), chargée par le handler
 * `event-loan-reduce.pb.js`. Le test importe le module réel : pas de copie.
 *
 * Couvre la validation décroissante (hausse, inconnu, non-entier, doublon
 * stocké), le prédicat participant (réplique de la règle `event_materiel`
 * vivante `?~`), le jour client borné ±1, la phase éditable minimale
 * (miroir de `canEditItems`, statut vide inclus), la transformation des
 * items (retrait à 0, liste vidée conservée), le plan de projections
 * (header partiel conservé) et l'entryId de journal à hasard injecté
 * (retry pur sur collision). Le chargement des lignes de l'événement
 * (findAllRecords natif côté handler) ne se simule pas en unitaire :
 * il est prouvé par la sonde réelle de la route.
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
  };
  isValidDay: (value: unknown) => boolean;
  resolveClientToday: (clientToday: unknown, serverToday: string) => string;
  ENTRY_ID_LENGTH: number;
  ENTRY_ID_ALPHABET: string;
  generateEntryId: (
    generate: () => string,
    knownIds: Record<string, boolean> | null,
  ) => string;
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

  it("doublon de materiel dans les materiels STOCKÉS : refus explicite (pas « le dernier gagne »)", () => {
    const incoherent = [
      { materielId: "mat-a", quantity: 5 },
      { materielId: "mat-a", quantity: 2 },
    ];
    expect(
      mod.validateReduction([{ materielId: "mat-a", quantity: 1 }], incoherent),
    ).toEqual({
      ok: false,
      code: "materiel_doublon",
      message: mod.MESSAGES.pretIncoherent,
    });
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

  it("items non ciblés intacts ; parse tolère le tableau parsé (getString) et la chaîne JSON", () => {
    const items = mod.applyReduction(LOAN_ITEMS, [
      { materielId: "mat-a", quantity: 5 },
    ]);
    expect(items).toEqual(LOAN_ITEMS);
    expect(mod.parseLoanItems(JSON.stringify(LOAN_ITEMS))).toEqual(LOAN_ITEMS);
    expect(mod.parseLoanItems(LOAN_ITEMS)).toEqual(LOAN_ITEMS);
    expect(mod.parseLoanItems(null)).toEqual([]);
  });
});

describe("isEventParticipant — prédicat event_materiel vivant (?~ any-element)", () => {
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

  it("statut vide : éditable comme asked (phase asked côté loan-lifecycle), même à dates passées", () => {
    expect(
      mod.isLoanEditableForReduction(
        loan({
          status: "",
          startDate: "2026-12-01",
          endDate: "2026-12-02",
        }),
        TODAY,
      ),
    ).toBe(true);
    // …mais un retour posé sort toujours du flux.
    expect(
      mod.isLoanEditableForReduction(
        loan({ status: "", returnedAt: "2026-12-10 09:00:00.000Z" }),
        TODAY,
      ),
    ).toBe(false);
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

describe("resolveClientToday — jour local client borné à ±1 jour du jour UTC serveur", () => {
  const SERVER = "2026-12-11";

  it("absent, invalide ou non-chaîne : repli sur le jour UTC serveur", () => {
    for (const bad of [
      undefined,
      null,
      "",
      "11/12/2026",
      "2026-13-01",
      "2026-02-30",
      20261211,
    ]) {
      expect(mod.resolveClientToday(bad, SERVER)).toBe(SERVER);
    }
    expect(mod.isValidDay("2026-02-29")).toBe(false); // 2026 non bissextile
    expect(mod.isValidDay("2024-02-29")).toBe(true);
  });

  it("dans la fenêtre ±1 jour : le jour client est accepté tel quel", () => {
    expect(mod.resolveClientToday("2026-12-11", SERVER)).toBe("2026-12-11");
    expect(mod.resolveClientToday("2026-12-10", SERVER)).toBe("2026-12-10");
    expect(mod.resolveClientToday("2026-12-12", SERVER)).toBe("2026-12-12");
  });

  it("à ±2 jours ou plus : ramené au jour UTC serveur (un mensonge ne gagne qu'un jour de bord)", () => {
    expect(mod.resolveClientToday("2026-12-09", SERVER)).toBe(SERVER);
    expect(mod.resolveClientToday("2026-12-13", SERVER)).toBe(SERVER);
    expect(mod.resolveClientToday("2020-01-01", SERVER)).toBe(SERVER);
  });

  it("bord de minuit, client en retard (UTC−) : le prêt figé côté UI locale l'est aussi côté serveur", () => {
    // Serveur UTC déjà le 11, client local encore le 10 : un prêt accepté
    // démarré le 10 est éditable le jour de début NON échu — avec le seul
    // jour UTC serveur il serait refusé (start < today) alors que l'UI
    // locale l'affiche encore éditable.
    const loan = {
      status: "accepted",
      startDate: "2026-12-10",
      endDate: "2026-12-20",
      returnedAt: "",
    };
    const resolved = mod.resolveClientToday("2026-12-10", SERVER);
    expect(mod.isLoanEditableForReduction(loan, resolved)).toBe(true);
    expect(mod.isLoanEditableForReduction(loan, SERVER)).toBe(false);
  });

  it("bord de minuit, client en avance (UTC+) : le prêt déjà échu côté UI locale l'est aussi côté serveur", () => {
    // Client local déjà le 12 : prêt démarré le 11 avec promesse au 11 —
    // échu pour le client, encore éditable au seul jour UTC serveur.
    const loan = {
      status: "accepted",
      startDate: "2026-12-11",
      endDate: "2026-12-11",
      returnedAt: "",
    };
    const resolved = mod.resolveClientToday("2026-12-12", SERVER);
    expect(mod.isLoanEditableForReduction(loan, resolved)).toBe(false);
    expect(mod.isLoanEditableForReduction(loan, SERVER)).toBe(true);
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
  });

  it("cible partielle : allocation mise à jour, header auto conservé tel quel", () => {
    const plan = mod.planProjectionUpdates(rows, "loan-1", [
      { materielId: "mat-a", quantity: 2 },
    ]);
    expect(plan.updates).toEqual([{ id: "alloc-a", quantity: 2 }]);
    expect(plan.deleteIds).toEqual([]);
  });

  it("header manuel : l'allocation part, le header reste intact", () => {
    const plan = mod.planProjectionUpdates(rows, "loan-1", [
      { materielId: "mat-b", quantity: 0 },
    ]);
    expect(plan).toEqual({ deleteIds: ["alloc-b"], updates: [] });
  });

  it("header auto encore référencé par un apport manuel : CONSERVÉ tel quel — loanId inchangé, ni supprimé ni détaché", () => {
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
    // Le plan ne contient aucune écriture sur header-auto : le handler ne
    // le supprime pas et ne vide pas son loanId — il survit tel quel.
    expect(plan).toEqual({ deleteIds: ["alloc-a"], updates: [] });
  });

  it("header auto encore référencé par une AUTRE allocation du même prêt : conservé tel quel", () => {
    const withSibling = [
      ...rows,
      {
        id: "alloc-bis",
        loanId: "loan-1",
        groupId: "header-auto",
        sourceMaterielId: "mat-b",
        quantity: 4,
      },
    ];
    const plan = mod.planProjectionUpdates(withSibling, "loan-1", [
      { materielId: "mat-a", quantity: 0 },
    ]);
    expect(plan).toEqual({ deleteIds: ["alloc-a"], updates: [] });
  });
});

describe("generateEntryId — hasard injecté, retry pur sur collision", () => {
  it("sans collision : le premier généré est retourné, un seul appel", () => {
    let calls = 0;
    const id = mod.generateEntryId(
      () => {
        calls++;
        return "abc123abc123abc";
      },
      { autre: true },
    );
    expect(id).toBe("abc123abc123abc");
    expect(calls).toBe(1);
  });

  it("collision avec le journal stocké : régénère jusqu'à un id libre", () => {
    const sequence = ["deja-la", "deja-la", "frais-1"];
    let calls = 0;
    const id = mod.generateEntryId(() => sequence[calls++], {
      "deja-la": true,
    });
    expect(id).toBe("frais-1");
    expect(calls).toBe(3);
  });

  it("knownIds absent ou vide : aucun retry", () => {
    expect(mod.generateEntryId(() => "x1", null)).toBe("x1");
    expect(mod.generateEntryId(() => "x2", {})).toBe("x2");
  });

  it("format délégué au générateur natif : 15 caractères [a-z0-9] (bornes exportées)", () => {
    // Le wrapper JSVM appelle $security.pseudorandomStringWithAlphabet(
    // ENTRY_ID_LENGTH, ENTRY_ID_ALPHABET) : ces bornes portent le contrat
    // de format attendu par le journal (ids PB du client, 15 × [a-z0-9]).
    expect(mod.ENTRY_ID_LENGTH).toBe(15);
    expect(mod.ENTRY_ID_ALPHABET).toMatch(/^[a-z0-9]+$/);
    expect(new Set(mod.ENTRY_ID_ALPHABET).size).toBe(
      mod.ENTRY_ID_ALPHABET.length,
    );
    expect(mod.ENTRY_ID_ALPHABET.length).toBe(36);
  });
});
