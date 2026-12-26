/**
 * Déclaration de retour emprunteur (`borrower-loan-return`) — validation et
 * plan de stock purs partagés avec le JSVM
 * (`pocketbase/pb_hooks/lib/borrower-loan-edit.js`).
 *
 * Les tests importent le module réel chargé par `require()` dans le handler,
 * ainsi que la lib de traçabilité réelle pour la fusion du journal et le
 * tampon de clôture.
 */

import { describe, it, expect } from "vitest";

import * as editModule from "../../../../../pocketbase/pb_hooks/lib/borrower-loan-edit.js";
import * as traceModule from "../../../../../pocketbase/pb_hooks/lib/materiel-loan-trace.js";

interface StockUpdate {
  id: string;
  quantity: number;
  repairQuantity: number;
}

interface RefuseDecision {
  action: "refuse";
  code: "forbidden" | "bad_request";
  message: string;
}

interface ReturnDecision {
  action: "return";
  fields: Record<string, unknown>;
  stockUpdates: StockUpdate[];
}

type ReturnResult = { action: "noop" } | ReturnDecision | RefuseDecision;

interface EditModule {
  MESSAGES: Record<string, string>;
  NOTES_MAX_LENGTH: number;
  validateReturnPayload: (body: unknown) =>
    | {
        ok: true;
        loanId: string;
        entryId: string;
        returnItems: unknown[];
        returnNotes: string;
      }
    | { ok: false; message: string };
  canReturnLoan: (
    loan: Record<string, unknown>,
    borrowerStatus: string,
    allowBorrowerReturn: unknown,
  ) => boolean;
  decideBorrowerLoanReturn: (input: Record<string, unknown>) => ReturnResult;
}

interface TraceModule {
  mergeModifications: (
    storedRaw: unknown,
    submittedRaw: unknown,
    actor: { id: string; name: string } | null,
    nowIso: string,
    derivedAction: string | null,
  ) => Array<Record<string, unknown>>;
  decideLoanClosure: (input: {
    storedStatus?: string;
    requestedStatus?: string;
  }) => "stamp" | "keep" | "clear";
  closureFields: (
    closure: unknown,
    input: {
      loan?: Record<string, unknown>;
      actor?: { id?: string; name?: string };
      nowIso?: string;
    },
  ) => Record<string, string>;
}

const edit = editModule as unknown as EditModule;
const trace = traceModule as unknown as TraceModule;

const NOW_ISO = "2026-11-12T10:00:00.000Z";
const ACTOR = { id: "borrower0000001", name: "Emprunteur Sonde" };

const STOCKS = [
  { id: "mat_ballon", name: "Ballon courant", quantity: 10, repairQuantity: 0 },
  { id: "mat_tente", name: "Tente courante", quantity: 2, repairQuantity: 1 },
];

function makeLoan(overrides: Record<string, unknown> = {}) {
  return {
    id: "loan000000001",
    status: "accepted",
    ownerId: "team000000001",
    borrowerUser: ACTOR.id,
    startDate: "2026-11-14",
    endDate: "2026-11-16",
    expectedReturnDate: "",
    returnedAt: "",
    materiels: [
      { materielId: "mat_ballon", materielName: "Ballon ancien", quantity: 3 },
      { materielId: "mat_tente", materielName: "Tente ancienne", quantity: 2 },
    ],
    notes: "Note initiale",
    returnNotes: "",
    completedAt: "",
    completedById: "",
    completedByName: "",
    modifications: [],
    ...overrides,
  };
}

function returnFacts(overrides: Record<string, unknown> = {}) {
  return {
    loan: makeLoan(),
    borrowerStatus: "active",
    allowBorrowerReturn: true,
    nowIso: NOW_ISO,
    actor: ACTOR,
    entryId: "return00000001",
    returnItems: [
      { materielId: "mat_ballon", lostQuantity: 1, brokenQuantity: 0 },
      { materielId: "mat_tente" },
    ],
    returnNotes: "Retour complet",
    stocks: STOCKS,
    mergeModifications: trace.mergeModifications,
    decideLoanClosure: trace.decideLoanClosure,
    closureFields: trace.closureFields,
    ...overrides,
  };
}

function refuseOf(result: ReturnResult): RefuseDecision {
  if (result.action !== "refuse") {
    throw new Error(`attendu refuse, reçu ${result.action}`);
  }
  return result;
}

function returnOf(result: ReturnResult): ReturnDecision {
  if (result.action !== "return") {
    throw new Error(`attendu return, reçu ${result.action}`);
  }
  return result;
}

describe("validateReturnPayload", () => {
  it("exige loanId et entryId (borné à 64 caractères)", () => {
    expect(edit.validateReturnPayload({})).toEqual({
      ok: false,
      message: edit.MESSAGES.loanIdRequired,
    });
    expect(edit.validateReturnPayload({ loanId: "loan1", return: [] })).toEqual(
      { ok: false, message: edit.MESSAGES.entryIdRequired },
    );
    expect(
      edit.validateReturnPayload({
        loanId: "loan1",
        entryId: "a".repeat(65),
        return: [],
      }),
    ).toEqual({ ok: false, message: edit.MESSAGES.entryIdRequired });
  });

  it("exige un tableau return et borne returnNotes à 500 points de code", () => {
    expect(
      edit.validateReturnPayload({ loanId: "loan1", entryId: "entry1" }),
    ).toEqual({ ok: false, message: edit.MESSAGES.invalidReturnDeclaration });
    expect(
      edit.validateReturnPayload({
        loanId: "loan1",
        entryId: "entry1",
        return: "pas un tableau",
      }),
    ).toEqual({ ok: false, message: edit.MESSAGES.invalidReturnDeclaration });
    expect(
      edit.validateReturnPayload({
        loanId: "loan1",
        entryId: "entry1",
        return: [],
        returnNotes: 42,
      }),
    ).toEqual({ ok: false, message: edit.MESSAGES.invalidReturnNotes });
    expect(
      edit.validateReturnPayload({
        loanId: "loan1",
        entryId: "entry1",
        return: [],
        returnNotes: "a".repeat(501),
      }),
    ).toEqual({ ok: false, message: edit.MESSAGES.returnNotesTooLong });
    expect(
      edit.validateReturnPayload({
        loanId: " loan1 ",
        entryId: " entry1 ",
        return: [{ materielId: "mat_ballon", lostQuantity: 1 }],
        returnNotes: "a".repeat(500),
      }),
    ).toEqual({
      ok: true,
      loanId: "loan1",
      entryId: "entry1",
      returnItems: [{ materielId: "mat_ballon", lostQuantity: 1 }],
      returnNotes: "a".repeat(500),
    });
  });

  it("returnNotes absent vaut chaîne vide", () => {
    expect(
      edit.validateReturnPayload({
        loanId: "loan1",
        entryId: "entry1",
        return: [],
      }),
    ).toEqual({
      ok: true,
      loanId: "loan1",
      entryId: "entry1",
      returnItems: [],
      returnNotes: "",
    });
  });
});

describe("canReturnLoan", () => {
  it("actif ou révoqué, accepted non retourné, réglage actif requis", () => {
    expect(edit.canReturnLoan(makeLoan(), "active", true)).toBe(true);
    expect(edit.canReturnLoan(makeLoan(), "revoked", true)).toBe(true);
    expect(edit.canReturnLoan(makeLoan(), "active", false)).toBe(false);
    expect(edit.canReturnLoan(makeLoan(), "", true)).toBe(false);
    expect(
      edit.canReturnLoan(makeLoan({ status: "asked" }), "active", true),
    ).toBe(false);
    expect(
      edit.canReturnLoan(
        makeLoan({ returnedAt: "2026-11-11T09:00:00.000Z" }),
        "active",
        true,
      ),
    ).toBe(false);
  });
});

describe("decideBorrowerLoanReturn — autorisation et idempotence", () => {
  it("emprunteur absent : 403 Accès emprunteur requis.", () => {
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(returnFacts({ borrowerStatus: "" })),
      ),
    ).toEqual({
      action: "refuse",
      code: "forbidden",
      message: "Accès emprunteur requis.",
    });
  });

  it("prêt d'un autre emprunteur : même 403", () => {
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({
            loan: makeLoan({ borrowerUser: "autre-user00001" }),
          }),
        ),
      ),
    ).toMatchObject({
      code: "forbidden",
      message: "Accès emprunteur requis.",
    });
  });

  it("réglage désactivé : 403 message stable (actif comme révoqué)", () => {
    for (const borrowerStatus of ["active", "revoked"]) {
      expect(
        refuseOf(
          edit.decideBorrowerLoanReturn(
            returnFacts({ borrowerStatus, allowBorrowerReturn: false }),
          ),
        ),
      ).toEqual({
        action: "refuse",
        code: "forbidden",
        message: "Réglage de retour emprunteur désactivé pour cette équipe.",
      });
    }
  });

  it("entryId requis", () => {
    expect(
      refuseOf(edit.decideBorrowerLoanReturn(returnFacts({ entryId: "  " }))),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.entryIdRequired,
    });
  });

  it("entryId journalisé + prêt completed : no-op sans plan de stock", () => {
    const loan = makeLoan({
      status: "completed",
      returnedAt: NOW_ISO,
      modifications: [
        {
          entryId: "return00000001",
          at: NOW_ISO,
          actorId: ACTOR.id,
          actorName: ACTOR.name,
          action: "amended",
        },
      ],
    });
    expect(
      edit.decideBorrowerLoanReturn(returnFacts({ loan, returnItems: [] })),
    ).toEqual({ action: "noop" });
  });

  it("entryId journalisé dans un autre état : 400", () => {
    const mods = [
      {
        entryId: "return00000001",
        at: NOW_ISO,
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "amended",
      },
    ];
    for (const status of ["accepted", "canceled"]) {
      expect(
        refuseOf(
          edit.decideBorrowerLoanReturn(
            returnFacts({ loan: makeLoan({ status, modifications: mods }) }),
          ),
        ),
      ).toEqual({
        action: "refuse",
        code: "bad_request",
        message: edit.MESSAGES.entryAlreadyUsed,
      });
    }
  });

  it("prêt terminal ou retourné sans entryId : 400 « Prêt déjà clos. »", () => {
    for (const loan of [
      makeLoan({ status: "completed", returnedAt: NOW_ISO }),
      makeLoan({ status: "canceled" }),
      makeLoan({ status: "accepted", returnedAt: NOW_ISO }),
    ]) {
      expect(
        refuseOf(edit.decideBorrowerLoanReturn(returnFacts({ loan }))),
      ).toEqual({
        action: "refuse",
        code: "bad_request",
        message: "Prêt déjà clos.",
      });
    }
  });

  it("prêt non accepted (asked) : 400", () => {
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({ loan: makeLoan({ status: "asked" }) }),
        ),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.notReturnable,
    });
  });
});

describe("decideBorrowerLoanReturn — validation de la déclaration", () => {
  it("item manquant, inconnu, en double ou déclaration non tableau : 400", () => {
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({
            returnItems: [{ materielId: "mat_ballon", lostQuantity: 0 }],
          }),
        ),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.missingReturnItem,
    });
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({
            returnItems: [
              { materielId: "mat_ballon" },
              { materielId: "mat_tente" },
              { materielId: "mat_inconnu" },
            ],
          }),
        ),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.unknownReturnItem,
    });
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({
            returnItems: [
              { materielId: "mat_ballon" },
              { materielId: "mat_ballon" },
              { materielId: "mat_tente" },
            ],
          }),
        ),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.duplicateReturnItem,
    });
    for (const returnItems of [null, "x", {}, [null]]) {
      expect(
        refuseOf(edit.decideBorrowerLoanReturn(returnFacts({ returnItems }))),
      ).toEqual({
        action: "refuse",
        code: "bad_request",
        message: edit.MESSAGES.invalidReturnDeclaration,
      });
    }
  });

  it("quantités : entiers ≥ 0 seulement, somme ≤ quantité prêtée", () => {
    const items = (decl: Record<string, unknown>) => [
      { materielId: "mat_ballon", ...decl },
      { materielId: "mat_tente" },
    ];
    for (const decl of [
      { lostQuantity: -1 },
      { brokenQuantity: -2 },
      { lostQuantity: 1.5 },
      { brokenQuantity: "1" },
      { lostQuantity: null },
    ]) {
      expect(
        refuseOf(
          edit.decideBorrowerLoanReturn(
            returnFacts({ returnItems: items(decl) }),
          ),
        ),
      ).toMatchObject({ code: "bad_request" });
    }
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({
            returnItems: items({ lostQuantity: 2, brokenQuantity: 2 }),
          }),
        ),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message:
        "Quantité déclarée supérieure à la quantité prêtée pour Ballon ancien.",
    });
    // Somme égale à la quantité prêtée : acceptée.
    expect(
      returnOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({
            returnItems: items({ lostQuantity: 2, brokenQuantity: 1 }),
          }),
        ),
      ).action,
    ).toBe("return");
  });

  it("returnNotes : non chaîne ou > 500 refusés", () => {
    expect(
      refuseOf(edit.decideBorrowerLoanReturn(returnFacts({ returnNotes: 42 }))),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.invalidReturnNotes,
    });
    expect(
      refuseOf(
        edit.decideBorrowerLoanReturn(
          returnFacts({ returnNotes: "a".repeat(501) }),
        ),
      ),
    ).toEqual({
      action: "refuse",
      code: "bad_request",
      message: edit.MESSAGES.returnNotesTooLong,
    });
  });
});

describe("decideBorrowerLoanReturn — plan de stock et clôture", () => {
  it("retour réussi : stock relatif, réparation incrémentée, clôture tamponnée, journal amended", () => {
    const loan = makeLoan({
      modifications: [
        {
          entryId: "entry-existante",
          at: "2026-11-01T08:00:00.000Z",
          actorId: "owner00000000001",
          actorName: "Responsable",
          action: "accepted",
        },
      ],
    });
    const result = returnOf(
      edit.decideBorrowerLoanReturn(
        returnFacts({
          loan,
          entryId: "return-nouvelle",
          returnItems: [
            { materielId: "mat_ballon", lostQuantity: 1, brokenQuantity: 2 },
            { materielId: "mat_tente", brokenQuantity: 1 },
          ],
          returnNotes: "Une perte, trois à réparer",
        }),
      ),
    );
    expect(result.stockUpdates).toEqual([
      { id: "mat_ballon", quantity: 9, repairQuantity: 2 },
      { id: "mat_tente", quantity: 2, repairQuantity: 2 },
    ]);
    expect(result.fields.status).toBe("completed");
    expect(result.fields.returnedAt).toBe(NOW_ISO);
    expect(result.fields.completedAt).toBe(NOW_ISO);
    expect(result.fields.completedById).toBe(ACTOR.id);
    expect(result.fields.completedByName).toBe(ACTOR.name);
    expect(result.fields.returnNotes).toBe("Une perte, trois à réparer");
    expect(JSON.parse(result.fields.materiels as string)).toEqual([
      {
        materielId: "mat_ballon",
        materielName: "Ballon ancien",
        quantity: 3,
        lostQuantity: 1,
        brokenQuantity: 2,
      },
      {
        materielId: "mat_tente",
        materielName: "Tente ancienne",
        quantity: 2,
        lostQuantity: 0,
        brokenQuantity: 1,
      },
    ]);
    expect(JSON.parse(result.fields.modifications as string)).toEqual([
      {
        entryId: "entry-existante",
        at: "2026-11-01T08:00:00.000Z",
        actorId: "owner00000000001",
        actorName: "Responsable",
        action: "accepted",
      },
      {
        entryId: "return-nouvelle",
        at: NOW_ISO,
        actorId: ACTOR.id,
        actorName: ACTOR.name,
        action: "amended",
      },
    ]);
  });

  it("aucune écriture de stock pour un item sans perte ni casse", () => {
    const result = returnOf(edit.decideBorrowerLoanReturn(returnFacts()));
    expect(result.stockUpdates).toEqual([
      { id: "mat_ballon", quantity: 9, repairQuantity: 0 },
    ]);
    expect(JSON.parse(result.fields.materiels as string)).toEqual([
      {
        materielId: "mat_ballon",
        materielName: "Ballon ancien",
        quantity: 3,
        lostQuantity: 1,
        brokenQuantity: 0,
      },
      {
        materielId: "mat_tente",
        materielName: "Tente ancienne",
        quantity: 2,
        lostQuantity: 0,
        brokenQuantity: 0,
      },
    ]);
  });

  it("perte supérieure au stock frais : refus 400 nommant le matériel", () => {
    const result = refuseOf(
      edit.decideBorrowerLoanReturn(
        returnFacts({
          returnItems: [
            { materielId: "mat_ballon", lostQuantity: 3 },
            { materielId: "mat_tente" },
          ],
          stocks: [
            {
              id: "mat_ballon",
              name: "Ballon courant",
              quantity: 2,
              repairQuantity: 0,
            },
            {
              id: "mat_tente",
              name: "Tente courante",
              quantity: 2,
              repairQuantity: 1,
            },
          ],
        }),
      ),
    );
    expect(result).toEqual({
      action: "refuse",
      code: "bad_request",
      message: "Déclaration supérieure au stock pour Ballon courant.",
    });
  });

  it("perte égale au stock frais : acceptée, stock décrémenté à zéro", () => {
    const result = returnOf(
      edit.decideBorrowerLoanReturn(
        returnFacts({
          returnItems: [
            { materielId: "mat_ballon", lostQuantity: 3 },
            { materielId: "mat_tente" },
          ],
          stocks: [
            {
              id: "mat_ballon",
              name: "Ballon courant",
              quantity: 3,
              repairQuantity: 1,
            },
          ],
        }),
      ),
    );
    expect(result.stockUpdates).toEqual([
      { id: "mat_ballon", quantity: 0, repairQuantity: 1 },
    ]);
  });

  it("stock frais absent : perte refusée avec le nom de l'item, casse seule sans écriture", () => {
    const missingLost = refuseOf(
      edit.decideBorrowerLoanReturn(
        returnFacts({
          stocks: [],
          returnItems: [
            { materielId: "mat_ballon", lostQuantity: 1 },
            { materielId: "mat_tente" },
          ],
        }),
      ),
    );
    expect(missingLost).toEqual({
      action: "refuse",
      code: "bad_request",
      message: "Déclaration supérieure au stock pour Ballon ancien.",
    });

    const brokenOnly = returnOf(
      edit.decideBorrowerLoanReturn(
        returnFacts({
          stocks: [],
          returnItems: [
            { materielId: "mat_ballon" },
            { materielId: "mat_tente", brokenQuantity: 1 },
          ],
        }),
      ),
    );
    expect(brokenOnly.stockUpdates).toEqual([]);
  });

  it("révoqué autorisé avec le réglage actif", () => {
    const result = returnOf(
      edit.decideBorrowerLoanReturn(returnFacts({ borrowerStatus: "revoked" })),
    );
    expect(result.fields.status).toBe("completed");
  });

  it("closureFields injecté obligatoire", () => {
    const facts: Record<string, unknown> = returnFacts();
    delete facts.closureFields;
    expect(() => edit.decideBorrowerLoanReturn(facts)).toThrow(/closureFields/);
  });
});
