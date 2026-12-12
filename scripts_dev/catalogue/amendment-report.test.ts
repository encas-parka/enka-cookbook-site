import { describe, expect, test } from "bun:test";
import {
  buildAmendmentReport,
  deltas,
  formatValue,
  writesByNature,
  type ReportAction,
  type ReportInput,
  type ReportOp,
} from "./amendment-report.ts";

function action(overrides: Partial<ReportAction> = {}): ReportAction {
  return {
    kind: "ingredient-update",
    ref: "aaaaaa",
    id: "pb1",
    patch: { name: "Chou-fleur" },
    before: { name: "choux fleur" },
    detail: 'aaaaaa « choux fleur » → {"n":"Chou-fleur"}',
    ...overrides,
  };
}

function op(overrides: Partial<ReportOp> = {}): ReportOp {
  return {
    id: "cat-0001",
    type: "fix",
    status: "accepted",
    sources: [],
    target: { ref: "aaaaaa", label: "choux fleur" },
    notes: [],
    ...overrides,
  };
}

function input(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    target: "http://127.0.0.1:8091",
    mode: "dry-run",
    scope: ["all-events"],
    selectedCount: 1,
    ignoredProposed: 0,
    generatedAt: "2026-11-27T16:20:00.000Z",
    ops: [{ op: op(), actions: [action()] }],
    writesByKind: [["ingredient-update", 1]],
    warnings: [],
    divergences: [],
    blocking: [],
    preexisting: [],
    fatals: [],
    ...overrides,
  };
}

describe("formatValue", () => {
  test("rend les scalaires entre backticks", () => {
    expect(formatValue("frais")).toBe("`frais`");
    expect(formatValue(true)).toBe("`true`");
    expect(formatValue(3)).toBe("`3`");
  });

  test("rend une chaîne vide et un absent sans ambiguïté", () => {
    expect(formatValue("")).toBe('`""`');
    expect(formatValue(null)).toBe("—");
    expect(formatValue(undefined)).toBe("—");
  });

  test("rend les tableaux à plat", () => {
    expect(formatValue([])).toBe("`[]`");
    expect(formatValue(["Gluten", "Oeuf"])).toBe("`[Gluten, Oeuf]`");
  });
});

describe("deltas", () => {
  test("expose avant → après par champ", () => {
    const [delta] = deltas([
      action({
        patch: { name: "Crème fleurette", pF: true },
        before: { name: "Crème florete", pF: false },
      }),
    ]);
    expect(delta).toEqual({
      subject: "aaaaaa",
      field: "name",
      before: "`Crème florete`",
      after: "`Crème fleurette`",
    });
  });

  test("une création n'a pas d'état antérieur", () => {
    const out = deltas([
      action({
        kind: "ingredient-create",
        ref: "oignsg",
        patch: { name: "Oignon (surgelé)", type: "legumes" },
        before: null,
      }),
    ]);
    expect(out.map((d) => [d.field, d.before, d.after])).toEqual([
      ["name", "(absent)", "`Oignon (surgelé)`"],
      ["type", "(absent)", "`legumes`"],
    ]);
  });

  test("ignore un couple identique et les écritures sans métadonnées", () => {
    expect(
      deltas([
        action({ patch: { name: "idem" }, before: { name: "idem" } }),
        action({
          kind: "recipe-update",
          ref: undefined,
          patch: {},
          before: {},
        }),
      ]),
    ).toEqual([]);
  });
});

describe("writesByNature", () => {
  test("groupe par nature et nomme les objets supprimés", () => {
    const out = writesByNature([
      action({ kind: "ingredient-update" }),
      action({
        kind: "ingredient-delete",
        ref: "ncnvtt",
        before: { name: "choux fleur" },
      }),
      action({ kind: "recipe-update", ref: undefined, id: "gratin-chou" }),
      action({ kind: "recipe-update", ref: undefined, id: "chou-rouge" }),
    ]);
    expect(out.map((w) => [w.kind, w.subjects])).toEqual([
      ["ingredient-update", ["`aaaaaa`"]],
      ["ingredient-delete", ["`ncnvtt` « choux fleur »"]],
      ["recipe-update", ["`gratin-chou`", "`chou-rouge`"]],
    ]);
    expect(out[1].label).toBe("suppression (tombstone)");
  });

  test("préfère le titre de recette à son slug", () => {
    const [group] = writesByNature([
      action({
        kind: "recipe-update",
        ref: undefined,
        id: "chorba-agneau-bo-v2_9opwp49wzltj",
        label: "Chorba agneau bœuf v2",
      }),
    ]);
    expect(group.subjects).toEqual(["`Chorba agneau bœuf v2`"]);
  });

  test("résume une liste longue dans le rendu", () => {
    const recipes = Array.from({ length: 12 }, (_, i) =>
      action({ kind: "recipe-update", ref: undefined, id: `r${i}` }),
    );
    const report = buildAmendmentReport(
      input({ ops: [{ op: op(), actions: recipes }] }),
    );
    expect(report).toContain("… +2 autre(s)");
    expect(report).not.toContain("`r11`");
  });
});

describe("buildAmendmentReport", () => {
  test("décrit l'en-tête, la légende et la cible", () => {
    const report = buildAmendmentReport(input());
    expect(report).toContain("# Revue des amendements catalogue — dry-run");
    expect(report).toContain("- Cible : `http://127.0.0.1:8091`");
    expect(report).toContain("- Périmètre : `all-events`");
    expect(report).toContain("`pF` = à conserver au frais");
    expect(report.endsWith("\n")).toBe(true);
    expect(report).not.toMatch(/\n{3,}/);
  });

  test("titre une fusion par absorbée → canonique et montre le delta", () => {
    const report = buildAmendmentReport(
      input({
        ops: [
          {
            op: op({
              id: "cat-0168",
              type: "merge",
              sources: [{ ref: "7fwepk", label: "pois chiche secs" }],
              target: { ref: "9m3qo9", label: "Pois chiche (sec)" },
              reason: "Flexion du même produit.",
            }),
            actions: [
              action({
                kind: "ingredient-delete",
                ref: "7fwepk",
                before: { name: "pois chiche secs" },
                patch: undefined,
              }),
              action({ kind: "recipe-update", ref: undefined, id: "houmous" }),
            ],
          },
        ],
      }),
    );
    expect(report).toContain(
      "### cat-0168 · `7fwepk` « pois chiche secs » → `9m3qo9` « Pois chiche (sec) »",
    );
    expect(report).toContain("- **Raison** : Flexion du même produit.");
    expect(report).toContain("| Fusions (`merge`) | 1 | 1 | 0 |");
    expect(report).toContain("  - suppression (tombstone) × 1");
  });

  test("une op sans écriture est condensée en annexe de groupe", () => {
    const report = buildAmendmentReport(
      input({
        ops: [
          {
            op: op({ notes: ["déjà aligné — aucune écriture"] }),
            actions: [],
          },
        ],
        writesByKind: [],
      }),
    );
    expect(report).toContain("### Sans écriture (1)");
    expect(report).toContain("— **déjà aligné**");
    expect(report).toContain(
      "| Corrections de métadonnées (`fix`) | 1 | 0 | 1 |",
    );
  });

  test("regroupe les avertissements par opération", () => {
    const report = buildAmendmentReport(
      input({
        warnings: [
          "op cat-0127 : cible 0ue6i6 introuvable au catalogue",
          "op cat-0127 : cible bwkn34 introuvable au catalogue",
          "recette perdue : ingredients JSON cassé — ignorée",
        ],
      }),
    );
    expect(report).toContain("## Avertissements (3)");
    expect(report).toContain("- `cat-0127`");
    expect(report).toContain("  - cible 0ue6i6 introuvable au catalogue");
    expect(report).toContain("- Hors opération");
  });

  test("les annexes de blocage n'apparaissent que si elles portent du contenu", () => {
    const clean = buildAmendmentReport(input());
    expect(clean).not.toContain("Garde anti-collision");
    expect(clean).not.toContain("Erreurs fatales");

    const blocked = buildAmendmentReport(
      input({
        blocking: [["`aaaaaa` « a »", "`bbbbbb` « b »"]],
        fatals: ["delete protégé"],
      }),
    );
    expect(blocked).toContain("Garde anti-collision — apply refusé");
    expect(blocked).toContain("`aaaaaa` « a » ⚡ `bbbbbb` « b »");
    expect(blocked).toContain("Erreurs fatales du plan — apply refusé");
  });

  test("une ref sans libellé (absorbée déjà supprimée) reste nommée par sa ref", () => {
    const report = buildAmendmentReport(
      input({
        ops: [
          {
            op: op({
              type: "merge",
              sources: [{ ref: "owsv5m", label: "" }],
              target: { ref: "vwdomu", label: "Échalote" },
            }),
            actions: [],
          },
        ],
        writesByKind: [],
      }),
    );
    expect(report).toContain("- cat-0001 · `owsv5m` → `vwdomu` « Échalote »");
    expect(report).not.toContain("(inconnu)");
  });

  test("les écritures de nutrition et de prix se lisent une par ligne, sans préfixe", () => {
    const report = buildAmendmentReport(
      input({
        ops: [
          {
            op: op(),
            actions: [
              action({
                kind: "nutrition-delete",
                ref: undefined,
                patch: undefined,
                before: { ref: "7fwepk" },
                detail:
                  "nutrition 7fwepk identique à la canonique — suppression",
              }),
              action({
                kind: "prices-delete",
                ref: undefined,
                patch: undefined,
                before: { ref: "7fwepk" },
                detail:
                  "prix 7fwepk identique à la canonique (FR|organic) — suppression",
              }),
            ],
          },
        ],
      }),
    );
    expect(report).toContain(
      "  - nutrition 7fwepk identique à la canonique — suppression",
    );
    expect(report).toContain(
      "  - prix 7fwepk identique à la canonique (FR|organic) — suppression",
    );
    expect(report).not.toContain("nutrition supprimée ×");
  });

  test("le mode apply se distingue du dry-run", () => {
    expect(buildAmendmentReport(input({ mode: "apply" }))).toContain(
      "- Mode : écriture (rapport du plan appliqué)",
    );
    expect(buildAmendmentReport(input())).toContain(
      "- Mode : `dry-run` — aucune écriture",
    );
  });

  test("les splits de ligne et suppressions sèches ont leur propre groupe", () => {
    const report = buildAmendmentReport(
      input({
        ops: [
          {
            op: op({
              id: "cat-0239",
              type: "recipe-lines",
              sources: [{ ref: "kjh2pu", label: "cumin, piment, sel, poivre" }],
              target: null,
              subtitle:
                'recette `taboule-vert-au-millet_fejhsf81-l-t` — {"ref":"kjh2pu"} → [dc8855, fmc1dm, 2juq3x, 2pps90]',
            }),
            actions: [
              action({
                kind: "recipe-update",
                id: "taboule-vert-au-millet_fejhsf81-l-t",
                ref: undefined,
                patch: {},
                before: {},
              }),
            ],
          },
          {
            op: op({
              id: "cat-0243",
              type: "delete",
              sources: [],
              target: { ref: "kjh2pu", label: "cumin, piment, sel, poivre" },
            }),
            actions: [
              action({
                kind: "ingredient-delete",
                ref: "kjh2pu",
                patch: undefined,
                before: { name: "cumin, piment, sel, poivre" },
              }),
            ],
          },
        ],
      }),
    );
    expect(report).toContain(
      "| Lignes de recette remplacées (`recipe-lines`) | 1 | 1 | 0 |",
    );
    expect(report).toContain("| Suppressions sèches (`delete`) | 1 | 1 | 0 |");
    expect(report).toContain(
      "## Lignes de recette remplacées (`recipe-lines`) — 1",
    );
  });
});
