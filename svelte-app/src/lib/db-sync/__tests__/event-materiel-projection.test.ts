/**
 * Planificateur pur de projection `event_materiel`
 * (`pocketbase/pb_hooks/lib/event-materiel-projection.js`) — importé comme
 * module réel (pas de copie) : parité `derivePbId` avec `pb-id.ts`, vecteurs
 * de score d'appariement, départage déterministe, dérivation du statut
 * d'allocation depuis le prêt, header auto-créé partagé conservé avec son
 * `loanId`, préservation de `who`/`where`/`notes`, modes
 * `upsert`/`reduce`/`remove`.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { derivePbId as tsDerivePbId } from "$lib/utils/pb-id";

import * as projectionModule from "../../../../../pocketbase/pb_hooks/lib/event-materiel-projection.js";

interface Row {
  id: string;
  eventId?: string;
  name?: string;
  quantity?: number;
  type?: string;
  status?: string;
  groupId?: string | null;
  specs?: unknown;
  deleted?: boolean;
  who?: string | null;
  where?: string | null;
  fromTeamName?: string | null;
  sourceMaterielId?: string | null;
  loanId?: string | null;
  notes?: string | null;
  createdBy?: string;
  [key: string]: unknown;
}

interface CatalogueItem {
  id: string;
  name: string;
  type?: string;
  location?: string;
  quantity?: number;
  repairQuantity?: number;
}

interface Update {
  id: string;
  fields: Record<string, unknown>;
}

interface Plan {
  creates: Row[];
  updates: Update[];
  deleteIds: string[];
}

interface PlanInput {
  mode?: "upsert" | "reduce" | "remove";
  loan?: Record<string, unknown>;
  actorId?: string;
  materiels?: Array<{
    materielId: string;
    materielName: string;
    quantity: number;
  }>;
  catalogue?: CatalogueItem[];
  rows?: Row[];
  targets?: Array<{ materielId: string; quantity: number }>;
  loanIds?: string[];
}

interface ProjectionModule {
  derivePbId: (key: string) => string;
  scoreHeaderName: (name: string, headerName: string) => number;
  matchHeaderByName: (name: string, headers: Row[]) => Row | null;
  planProjection: (input: PlanInput) => Plan;
}

const mod = projectionModule as unknown as ProjectionModule;

const EV = "ev1";
const EV_OTHER = "ev2";

const LOAN = {
  id: "loan1",
  status: "accepted",
  eventId: EV,
  ownerName: "Team A",
  responsibleName: "Alice",
};

function makeHeader(
  id: string,
  name: string,
  overrides: Partial<Row> = {},
): Row {
  return {
    id,
    eventId: EV,
    name,
    quantity: 1,
    type: "other",
    status: "to_find",
    groupId: null,
    specs: null,
    deleted: false,
    who: null,
    where: null,
    fromTeamName: null,
    sourceMaterielId: null,
    loanId: null,
    notes: null,
    createdBy: "seed",
    ...overrides,
  };
}

function makeAllocation(
  id: string,
  headerId: string,
  materielId: string,
  overrides: Partial<Row> = {},
): Row {
  return {
    id,
    eventId: EV,
    name: "Table pliante",
    quantity: 2,
    type: "manual",
    status: "confirmed",
    groupId: headerId,
    specs: null,
    deleted: false,
    who: "Bob",
    where: "Cuisine",
    fromTeamName: "Team A",
    sourceMaterielId: materielId,
    loanId: "loan1",
    notes: "note existante",
    createdBy: "seed",
    ...overrides,
  };
}

const CATALOGUE_M1: CatalogueItem[] = [
  {
    id: "m1",
    name: "Table pliante",
    type: "manual",
    location: "Salle",
    quantity: 5,
    repairQuantity: 0,
  },
];

const ALLOCATION_KEYS = [
  "createdBy",
  "deleted",
  "eventId",
  "fromTeamName",
  "groupId",
  "id",
  "loanId",
  "name",
  "notes",
  "quantity",
  "sourceMaterielId",
  "specs",
  "status",
  "type",
  "where",
  "who",
];

describe("derivePbId — parité avec pb-id.ts", () => {
  it("mêmes ids sur une liste de clés fixe (accents et préfixes dérivés inclus)", () => {
    const keys = [
      "",
      "a",
      "clé accentuée",
      "loan-header:loan1:table pliante",
      "loan-header:loan1:gastro 1/1",
      "loan-allocation:loan1:m1",
      "loan-allocation:loanA:maté",
      "Table pliante — 12",
    ];
    for (const key of keys) {
      expect(mod.derivePbId(key)).toBe(tsDerivePbId(key));
    }
  });

  it("format PocketBase strict (15 caractères [a-z0-9])", () => {
    expect(mod.derivePbId("loan-header:loan1:table pliante")).toMatch(
      /^[a-z0-9]{15}$/,
    );
    expect(mod.derivePbId("loan-allocation:loan1:m1")).toMatch(
      /^[a-z0-9]{15}$/,
    );
  });
});

describe("scoreHeaderName — vecteurs fixes de l'appariement", () => {
  it("exact 100 (normalisé casse et espaces)", () => {
    expect(mod.scoreHeaderName("Table", "  table  ")).toBe(100);
  });

  it("inclusion du nom dans le header : 80", () => {
    expect(mod.scoreHeaderName("table", "table pliante")).toBe(80);
  });

  it("inclusion inverse (header dans la recherche) : 70", () => {
    expect(mod.scoreHeaderName("table pliante bois", "table pliante")).toBe(70);
  });

  it("recouvrement de mots : 60", () => {
    expect(mod.scoreHeaderName("planche chene2", "planche1 chene")).toBe(60);
  });

  it("seuil 50 accepté, sous le seuil rejeté", () => {
    const name = "un deux trois quatre cinq";
    expect(
      mod.scoreHeaderName(name, "un1 deux1 trois1 quatre1 cinq1 six"),
    ).toBeCloseTo(50, 5);
    expect(
      mod.scoreHeaderName(name, "un1 deux1 trois1 quatre1 sept six"),
    ).toBeCloseTo(40, 5);
  });
});

describe("planProjection — création en mode upsert", () => {
  it("crée header auto (to_find) + allocation (statut dérivé), champs conformes", () => {
    const plan = mod.planProjection({
      mode: "upsert",
      loan: {
        id: "loan1",
        status: "asked",
        eventId: EV,
        ownerName: "Team A",
        responsibleName: "Alice",
      },
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
      rows: [],
    });
    const headerId = tsDerivePbId("loan-header:loan1:table pliante");
    const allocationId = tsDerivePbId("loan-allocation:loan1:m1");
    expect(plan.creates).toEqual([
      {
        id: headerId,
        eventId: EV,
        name: "Table pliante",
        quantity: 2,
        type: "manual",
        status: "to_find",
        groupId: null,
        specs: null,
        deleted: false,
        who: null,
        where: null,
        fromTeamName: null,
        sourceMaterielId: null,
        loanId: "loan1",
        notes: null,
        createdBy: "actor1",
      },
      {
        id: allocationId,
        eventId: EV,
        name: "Table pliante",
        quantity: 2,
        type: "manual",
        status: "to_check",
        groupId: headerId,
        specs: null,
        deleted: false,
        who: "Alice",
        where: "Salle",
        fromTeamName: "Team A",
        sourceMaterielId: "m1",
        loanId: "loan1",
        notes: null,
        createdBy: "actor1",
      },
    ]);
    expect(Object.keys(plan.creates[1]).sort()).toEqual(ALLOCATION_KEYS);
    expect(plan.updates).toEqual([]);
    expect(plan.deleteIds).toEqual([]);
  });

  it("fallbacks : type || other et location || null (catalogue vide ou incomplet)", () => {
    for (const catalogue of [
      [] as CatalogueItem[],
      [{ id: "m2", name: "Chaises", type: "", location: "" }],
    ]) {
      const plan = mod.planProjection({
        mode: "upsert",
        loan: {
          id: "loan1",
          status: "accepted",
          eventId: EV,
          ownerName: "Team A",
          responsibleName: "Alice",
        },
        actorId: "actor1",
        materiels: [{ materielId: "m2", materielName: "Chaises", quantity: 3 }],
        catalogue,
        rows: [],
      });
      const header = plan.creates.find((row) => !row.groupId);
      const allocation = plan.creates.find((row) => row.groupId);
      expect(header?.type).toBe("other");
      expect(header?.quantity).toBe(3);
      expect(allocation?.type).toBe("other");
      expect(allocation?.where).toBeNull();
      expect(allocation?.status).toBe("confirmed");
    }
  });

  it("rejeu idempotent : rejouer sur les lignes créées ne produit plus rien", () => {
    const input: PlanInput = {
      mode: "upsert",
      loan: {
        id: "loan1",
        status: "asked",
        eventId: EV,
        ownerName: "Team A",
        responsibleName: "Alice",
      },
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
      rows: [],
    };
    const first = mod.planProjection(input);
    const second = mod.planProjection({ ...input, rows: first.creates });
    expect(second).toEqual({ creates: [], updates: [], deleteIds: [] });
  });
});

describe("planProjection — statut d'allocation dérivé du prêt", () => {
  it("table de statuts : asked/vide → to_check, accepted/terminaux conservés → confirmed", () => {
    const cases: Array<[string, string]> = [
      ["", "to_check"],
      ["asked", "to_check"],
      ["accepted", "confirmed"],
      ["completed", "confirmed"],
      ["returned", "confirmed"],
      ["archived", "confirmed"],
    ];
    for (const [loanStatus, expected] of cases) {
      const plan = mod.planProjection({
        mode: "upsert",
        loan: {
          id: "loan1",
          status: loanStatus,
          eventId: EV,
          ownerName: "Team A",
          responsibleName: "Alice",
        },
        actorId: "actor1",
        materiels: [
          { materielId: "m1", materielName: "Table pliante", quantity: 1 },
        ],
        catalogue: CATALOGUE_M1,
        rows: [],
      });
      const allocation = plan.creates.find((row) => row.groupId);
      expect(allocation?.status).toBe(expected);
      expect(allocation?.status).not.toBe("to_find");
    }
  });

  it("canceled/refused en mode upsert : allocations retirées (traitement remove)", () => {
    for (const loanStatus of ["canceled", "refused"]) {
      const rows = [
        makeHeader("h1", "Table pliante", { loanId: "loan1" }),
        makeAllocation("a1", "h1", "m1"),
      ];
      const plan = mod.planProjection({
        mode: "upsert",
        loan: {
          id: "loan1",
          status: loanStatus,
          eventId: EV,
          ownerName: "Team A",
          responsibleName: "Alice",
        },
        actorId: "actor1",
        materiels: [
          { materielId: "m1", materielName: "Table pliante", quantity: 2 },
        ],
        catalogue: CATALOGUE_M1,
        rows,
      });
      expect(plan.creates).toEqual([]);
      expect(plan.updates).toEqual([]);
      expect(plan.deleteIds).toEqual(["a1", "h1"]);
    }
  });

  it("met à jour le statut de l'allocation existante à chaque planification", () => {
    const toAccepted = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
      rows: [
        makeHeader("h1", "Table pliante", {
          loanId: "loan1",
          status: "to_find",
        }),
        makeAllocation("a1", "h1", "m1", { status: "to_check", quantity: 2 }),
      ],
    });
    expect(toAccepted.updates).toEqual([
      { id: "a1", fields: { status: "confirmed" } },
    ]);
    expect(toAccepted.creates).toEqual([]);
    expect(toAccepted.deleteIds).toEqual([]);

    const toAsked = mod.planProjection({
      mode: "upsert",
      loan: { ...LOAN, status: "asked" },
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
      rows: [
        makeHeader("h1", "Table pliante", {
          loanId: "loan1",
          status: "to_find",
        }),
        makeAllocation("a1", "h1", "m1", { status: "confirmed", quantity: 2 }),
      ],
    });
    expect(toAsked.updates).toEqual([
      { id: "a1", fields: { status: "to_check" } },
    ]);
  });

  it("plan vide quand rien ne change (même quantité, même statut)", () => {
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
      rows: [
        makeHeader("h1", "Table pliante", { loanId: "loan1" }),
        makeAllocation("a1", "h1", "m1", { status: "confirmed", quantity: 2 }),
      ],
    });
    expect(plan).toEqual({ creates: [], updates: [], deleteIds: [] });
  });
});

describe("planProjection — ligne existante : who/where/notes préservés", () => {
  it("seuls quantity et status sont mis à jour", () => {
    const rows = [
      makeHeader("h1", "Table pliante", { loanId: "loan1" }),
      makeAllocation("a1", "h1", "m1", {
        quantity: 2,
        status: "confirmed",
        who: "Bob",
        where: "Cuisine",
        notes: "note existante",
      }),
    ];
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 4 },
      ],
      catalogue: CATALOGUE_M1,
      rows,
    });
    expect(plan.creates).toEqual([]);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.updates).toEqual([{ id: "a1", fields: { quantity: 4 } }]);
    expect(Object.keys(plan.updates[0].fields).sort()).toEqual(["quantity"]);
    expect(rows[1].who).toBe("Bob");
    expect(rows[1].where).toBe("Cuisine");
    expect(rows[1].notes).toBe("note existante");
  });
});

describe("planProjection — header auto-créé (partagé, manuel, balayage)", () => {
  it("item retiré : allocation supprimée et header auto vidé supprimé ; header restant conservé", () => {
    const rows = [
      makeHeader("h1", "Table pliante", { loanId: "loan1" }),
      makeHeader("h2", "Chaises", { loanId: "loan1" }),
      makeAllocation("a1", "h1", "m1"),
      makeAllocation("a2", "h2", "m2", { name: "Chaises", quantity: 2 }),
    ];
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [{ materielId: "m2", materielName: "Chaises", quantity: 2 }],
      catalogue: [],
      rows,
    });
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.deleteIds).toEqual(["a1", "h1"]);
  });

  it("header partagé encore référencé : conservé avec loanId inchangé", () => {
    const rows = [
      makeHeader("h1", "Table pliante", { loanId: "loan1" }),
      makeAllocation("a1", "h1", "m1", { loanId: "loan1" }),
      makeAllocation("a2", "h1", "m2", { loanId: "loan2" }),
    ];
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [],
      catalogue: [],
      rows,
    });
    expect(plan.deleteIds).toEqual(["a1"]);
    expect(plan.updates).toEqual([]);
    expect(plan.creates).toEqual([]);
  });

  it("header manuel (loanId vide) jamais supprimé, même vide ou après retrait du prêt", () => {
    const rows = [
      makeHeader("mempty", "Besoin manuel vide", { loanId: null }),
      makeHeader("mempty2", "Besoin manuel vide 2", { loanId: "" }),
      makeHeader("mh", "Table pliante", { loanId: null }),
      makeAllocation("a1", "mh", "m1", { loanId: "loan1" }),
    ];
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [],
      catalogue: [],
      rows,
    });
    expect(plan.deleteIds).toEqual(["a1"]);
    expect(plan.deleteIds).not.toContain("mempty");
    expect(plan.deleteIds).not.toContain("mempty2");
    expect(plan.deleteIds).not.toContain("mh");
  });

  it("chaque plan balaie les headers auto-créés vides de rows", () => {
    const rows = [
      makeHeader("hempty", "Orphelin", { loanId: "loanOther" }),
      makeHeader("mempty", "Manuel vide", { loanId: null }),
    ];
    const upsert = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 1 },
      ],
      catalogue: CATALOGUE_M1,
      rows,
    });
    expect(upsert.deleteIds).toEqual(["hempty"]);

    const reduce = mod.planProjection({
      mode: "reduce",
      loan: LOAN,
      rows,
      targets: [],
    });
    expect(reduce.deleteIds).toEqual(["hempty"]);

    const remove = mod.planProjection({
      mode: "remove",
      rows,
      loanIds: ["loanAbsent"],
    });
    expect(remove.deleteIds).toEqual(["hempty"]);
  });
});

describe("planProjection — mode reduce", () => {
  it("baisse seule sur les cibles, statut re-dérivé du prêt sur les lignes mises à jour", () => {
    const rows = [
      makeHeader("h1", "Table pliante", { loanId: "loan1" }),
      makeHeader("h2", "Chaises", { loanId: "loan1" }),
      makeAllocation("a1", "h1", "m1", { quantity: 3, status: "to_check" }),
      makeAllocation("a2", "h2", "m2", { quantity: 2, status: "confirmed" }),
    ];
    const plan = mod.planProjection({
      mode: "reduce",
      loan: LOAN,
      rows,
      targets: [{ materielId: "m1", quantity: 1 }],
    });
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([
      { id: "a1", fields: { quantity: 1, status: "confirmed" } },
    ]);
    expect(plan.deleteIds).toEqual([]);
  });

  it("quantité 0 : allocation supprimée et header auto vidé supprimé", () => {
    const rows = [
      makeHeader("h1", "Table pliante", { loanId: "loan1" }),
      makeAllocation("a1", "h1", "m1", { quantity: 3 }),
      makeHeader("h2", "Chaises", { loanId: "loan1" }),
      makeAllocation("a2", "h2", "m2", { quantity: 2 }),
    ];
    const plan = mod.planProjection({
      mode: "reduce",
      loan: LOAN,
      rows,
      targets: [{ materielId: "m1", quantity: 0 }],
    });
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.deleteIds).toEqual(["a1", "h1"]);
  });

  it("header partagé conservé quand une allocation subsiste ; statut to_check si prêt asked", () => {
    const rows = [
      makeHeader("h1", "Table pliante", { loanId: "loan1" }),
      makeAllocation("a1", "h1", "m1", { loanId: "loan1", quantity: 2 }),
      makeAllocation("a2", "h1", "m2", { loanId: "loan2", quantity: 1 }),
    ];
    const removeAllocation = mod.planProjection({
      mode: "reduce",
      loan: LOAN,
      rows,
      targets: [{ materielId: "m1", quantity: 0 }],
    });
    expect(removeAllocation.deleteIds).toEqual(["a1"]);
    expect(removeAllocation.updates).toEqual([]);

    const asked = mod.planProjection({
      mode: "reduce",
      loan: { ...LOAN, status: "asked" },
      rows: [
        makeHeader("h1", "Table pliante", { loanId: "loan1" }),
        makeAllocation("a1", "h1", "m1", {
          loanId: "loan1",
          quantity: 2,
          status: "confirmed",
        }),
      ],
      targets: [{ materielId: "m1", quantity: 2 }],
    });
    expect(asked.updates).toEqual([
      { id: "a1", fields: { status: "to_check" } },
    ]);
  });

  it("cible sans allocation existante : aucun plan", () => {
    const plan = mod.planProjection({
      mode: "reduce",
      loan: LOAN,
      rows: [],
      targets: [{ materielId: "m1", quantity: 0 }],
    });
    expect(plan).toEqual({ creates: [], updates: [], deleteIds: [] });
  });
});

describe("planProjection — mode remove (loanIds multiples, périmètre fourni)", () => {
  const rows = [
    makeHeader("h1", "Table pliante", { loanId: "l1" }),
    makeAllocation("a1", "h1", "m1", { loanId: "l1" }),
    makeHeader("hshared", "Chaises", { loanId: "l1" }),
    makeAllocation("ashared1", "hshared", "m2", { loanId: "l1" }),
    makeAllocation("a3", "hshared", "m3", { loanId: "l3" }),
    makeHeader("h2", "Banc", { loanId: "l2", eventId: EV_OTHER }),
    makeAllocation("a2", "h2", "m4", { loanId: "l2", eventId: EV_OTHER }),
    makeHeader("h3", "Besoin manuel", { loanId: null }),
    makeAllocation("a4", "h3", "m5", { loanId: "l4" }),
    makeHeader("hempty", "Orphelin", { loanId: "lOther" }),
    makeHeader("mempty", "Manuel vide", { loanId: null }),
  ];

  it("retire les allocations des loanIds présents dans rows, header auto-créé partagé conservé, aucune création", () => {
    const plan = mod.planProjection({
      mode: "remove",
      rows,
      loanIds: ["l1", "l2"],
    });
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.deleteIds).toEqual([
      "a1",
      "a2",
      "ashared1",
      "h1",
      "h2",
      "hempty",
    ]);
    expect(plan.deleteIds).not.toContain("hshared");
    expect(plan.deleteIds).not.toContain("a3");
    expect(plan.deleteIds).not.toContain("h3");
    expect(plan.deleteIds).not.toContain("a4");
    expect(plan.deleteIds).not.toContain("mempty");
  });

  it("périmètre de lignes fourni : seules les lignes présentes sont retirées", () => {
    const plan = mod.planProjection({
      mode: "remove",
      rows: rows.filter((row) => row.eventId === EV),
      loanIds: ["l1", "l2"],
    });
    expect(plan.deleteIds).toEqual(["a1", "ashared1", "h1", "hempty"]);
    expect(plan.deleteIds).not.toContain("a2");
    expect(plan.deleteIds).not.toContain("h2");
  });

  it("loanIds vide : seul le balayage des headers auto-créés vides opère", () => {
    const plan = mod.planProjection({ mode: "remove", rows, loanIds: [] });
    expect(plan.deleteIds).toEqual(["hempty"]);
  });
});

describe("planProjection — appariement déterministe (score, départage, pool)", () => {
  it("header existant exact : réutilisé, aucun header créé", () => {
    const rows = [makeHeader("htable", "Table pliante", { loanId: null })];
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
      rows,
    });
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0].groupId).toBe("htable");
    expect(plan.creates[0].id).toBe(tsDerivePbId("loan-allocation:loan1:m1"));
  });

  it("meilleur score gagne (inclusion 80 > inclusion inverse 70)", () => {
    const rows = [
      makeHeader("htable", "Table", { loanId: null }),
      makeHeader("htablebois", "Table pliante bois", { loanId: null }),
    ];
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
      rows,
    });
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0].groupId).toBe("htablebois");
  });

  it("seuil 50 accepté : header réutilisé ; sous le seuil : nouveau header créé", () => {
    const name = "un deux trois quatre cinq";
    const accepted = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [{ materielId: "m1", materielName: name, quantity: 1 }],
      catalogue: [],
      rows: [
        makeHeader("hboundary", "un1 deux1 trois1 quatre1 cinq1 six", {
          loanId: null,
        }),
      ],
    });
    expect(accepted.creates).toHaveLength(1);
    expect(accepted.creates[0].groupId).toBe("hboundary");
    expect(accepted.deleteIds).toEqual([]);

    const rejected = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [{ materielId: "m1", materielName: name, quantity: 1 }],
      catalogue: [],
      rows: [
        makeHeader("hlow", "un1 deux1 trois1 quatre1 sept six", {
          loanId: null,
        }),
      ],
    });
    const newHeaderId = tsDerivePbId(`loan-header:loan1:${name}`);
    expect(rejected.creates).toHaveLength(2);
    expect(rejected.creates[0].id).toBe(newHeaderId);
    expect(rejected.creates[0].groupId).toBeNull();
    expect(rejected.creates[1].groupId).toBe(newHeaderId);
    expect(rejected.deleteIds).toEqual([]);
  });

  it("égalité de score : départage par id croissant, indépendant de l'ordre des lignes", () => {
    const headerA = makeHeader("aaaaaaaaaaaaaaa", "Table pliante", {
      loanId: null,
    });
    const headerB = makeHeader("hhhhhhhhhhhhhhh", "Table pliante", {
      loanId: null,
    });
    const input: PlanInput = {
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
      ],
      catalogue: CATALOGUE_M1,
    };
    const forward = mod.planProjection({ ...input, rows: [headerA, headerB] });
    const reversed = mod.planProjection({ ...input, rows: [headerB, headerA] });
    expect(forward).toEqual(reversed);
    expect(forward.creates).toHaveLength(1);
    expect(forward.creates[0].groupId).toBe("aaaaaaaaaaaaaaa");
  });

  it("le pool inclut les headers créés dans le même plan", () => {
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
        { materielId: "m2", materielName: "Table pliante bois", quantity: 1 },
      ],
      catalogue: [],
      rows: [],
    });
    const headerId = tsDerivePbId("loan-header:loan1:table pliante");
    const headers = plan.creates.filter((row) => !row.groupId);
    const allocations = plan.creates.filter((row) => row.groupId);
    expect(headers).toHaveLength(1);
    expect(headers[0].id).toBe(headerId);
    expect(allocations).toHaveLength(2);
    expect(allocations.every((row) => row.groupId === headerId)).toBe(true);
  });

  it("deux items de même nom normalisé partagent le header créé", () => {
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 2 },
        { materielId: "m2", materielName: "  table PLIANTE ", quantity: 1 },
      ],
      catalogue: [],
      rows: [],
    });
    const headers = plan.creates.filter((row) => !row.groupId);
    const allocations = plan.creates.filter((row) => row.groupId);
    expect(headers).toHaveLength(1);
    expect(allocations).toHaveLength(2);
    expect(allocations.every((row) => row.groupId === headers[0].id)).toBe(
      true,
    );
  });

  it("plan upsert indépendant de l'ordre des lignes (mises à jour et suppressions)", () => {
    const rows = [
      makeHeader("h1", "Table pliante", { loanId: "loan1" }),
      makeAllocation("a1", "h1", "m1", { quantity: 3, status: "confirmed" }),
      makeHeader("h2", "Chaises", { loanId: "loan1" }),
      makeAllocation("a2", "h2", "m2", { quantity: 2, status: "confirmed" }),
      makeHeader("hempty", "Orphelin", { loanId: "loanOther" }),
    ];
    const input: PlanInput = {
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [
        { materielId: "m1", materielName: "Table pliante", quantity: 5 },
      ],
      catalogue: CATALOGUE_M1,
    };
    const forward = mod.planProjection({ ...input, rows });
    const reversed = mod.planProjection({
      ...input,
      rows: rows.slice().reverse(),
    });
    expect(forward).toEqual(reversed);
    expect(forward.updates).toEqual([{ id: "a1", fields: { quantity: 5 } }]);
    expect(forward.deleteIds).toEqual(["a2", "h2", "hempty"]);
  });
});

describe("planProjection — changement d'événement et pureté", () => {
  it("upsert : allocation restante hors événement cible retirée (header auto vidé supprimé)", () => {
    const rows = [
      makeHeader("hold", "Table pliante", {
        loanId: "loan1",
        eventId: EV_OTHER,
      }),
      makeAllocation("aold", "hold", "m1", {
        loanId: "loan1",
        eventId: EV_OTHER,
      }),
    ];
    const plan = mod.planProjection({
      mode: "upsert",
      loan: LOAN,
      actorId: "actor1",
      materiels: [],
      catalogue: [],
      rows,
    });
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.deleteIds).toEqual(["aold", "hold"]);
  });

  it("lib pure autonome : aucun require ni $app", () => {
    const source = readFileSync(
      fileURLToPath(
        new URL(
          "../../../../../pocketbase/pb_hooks/lib/event-materiel-projection.js",
          import.meta.url,
        ),
      ),
      "utf8",
    );
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/\brequire\s*\(/);
    expect(code).not.toContain("$app");
  });
});
