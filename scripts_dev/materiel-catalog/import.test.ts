import { describe, expect, it } from "bun:test";
import { planSeed, type ExistingCatalogRow } from "./import.ts";
import type { CatalogItem } from "../../svelte-app/src/lib/constants/materiel-catalog.ts";

const gamelle: CatalogItem = {
  slug: "gamelle",
  name: "Gamelle",
  type: "cooking",
  ref: null,
  aliases: ["marmite"],
};
const inox: CatalogItem = {
  slug: "gamelle-inox-50l",
  name: "Gamelle Inox 50L",
  type: "cooking",
  ref: "gamelle",
};

describe("materiel-catalog/import — planSeed", () => {
  it("base vide : tout est à créer, rien à supprimer", () => {
    const plan = planSeed([gamelle, inox], [], new Map());
    expect(plan.creates.map((i) => i.slug)).toEqual([
      "gamelle",
      "gamelle-inox-50l",
    ]);
    expect(plan.updates).toEqual([]);
    expect(plan.stale).toEqual([]);
  });

  it("seconde passe identique : aucun create/update/delete (idempotent)", () => {
    const existing: ExistingCatalogRow[] = [
      {
        id: "pb-main",
        slug: "gamelle",
        name: "Gamelle",
        type: "cooking",
        aliases: ["marmite"],
        ref: "",
      },
      {
        id: "pb-var",
        slug: "gamelle-inox-50l",
        name: "Gamelle Inox 50L",
        type: "cooking",
        aliases: [],
        ref: "pb-main",
      },
    ];
    const plan = planSeed(
      [gamelle, inox],
      existing,
      new Map([["gamelle", "pb-main"]]),
    );
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.stale).toEqual([]);
    expect(plan.unchanged).toBe(2);
  });

  it("renommage à slug constant : un update, jamais un delete+create", () => {
    const renamed = { ...gamelle, name: "Grande Gamelle" };
    const existing: ExistingCatalogRow[] = [
      {
        id: "pb-main",
        slug: "gamelle",
        name: "Gamelle",
        type: "cooking",
        aliases: ["marmite"],
        ref: "",
      },
    ];
    const plan = planSeed(
      [renamed],
      existing,
      new Map([["gamelle", "pb-main"]]),
    );
    expect(plan.updates).toEqual([{ item: renamed, id: "pb-main" }]);
    expect(plan.stale).toEqual([]);
  });

  it("les lignes mortes partent variantes d'abord", () => {
    const existing: ExistingCatalogRow[] = [
      {
        id: "pb-main",
        slug: "ancien-main",
        name: "Ancien",
        type: "other",
        ref: "",
      },
      {
        id: "pb-var",
        slug: "ancienne-variante",
        name: "Ancienne",
        type: "other",
        ref: "pb-main",
      },
    ];
    const plan = planSeed([gamelle], existing, new Map());
    expect(plan.stale.map((r) => r.slug)).toEqual([
      "ancienne-variante",
      "ancien-main",
    ]);
  });
});
