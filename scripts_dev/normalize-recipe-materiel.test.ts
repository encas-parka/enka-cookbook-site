import { describe, expect, test } from "bun:test";
import { MATERIEL_CATALOG } from "../svelte-app/src/lib/constants/materiel-catalog.ts";
import { MATERIEL_GENERIC_NEEDS } from "../svelte-app/src/lib/constants/materiel-generic-needs.ts";
import { normalizeMaterielName } from "../svelte-app/src/lib/utils/materiel-catalog-graph.ts";
import {
  RECIPE_MATERIEL_NAME_MAPPING,
  normalizeRecipeMateriel,
  resolveRecipeMaterielName,
  type RecipeRecord,
} from "./normalize-recipe-materiel.ts";

function recipeWithMateriel(id: string, materiel: unknown): RecipeRecord {
  return { id, materiel };
}

describe("resolveRecipeMaterielName", () => {
  test("nom normalisé exact : nom canonique et slug", () => {
    expect(resolveRecipeMaterielName("Frigo")).toEqual({
      ref: "frigo",
      name: "Frigo",
    });
    expect(resolveRecipeMaterielName("Gastro 1/1 (10cm)")).toEqual({
      ref: "gastro-1-1-10cm",
      name: "Gastro 1/1 (10cm)",
    });
    expect(resolveRecipeMaterielName("Essoreuse à salade")).toEqual({
      ref: "essoreuse-a-salade",
      name: "Essoreuse à Salade",
    });
  });

  test("alias exact : rattachement et nom canonique", () => {
    expect(resolveRecipeMaterielName("Robot-coupe")).toEqual({
      ref: "robocoupe",
      name: "Robocoupe",
    });
    expect(resolveRecipeMaterielName("Marmitte")).toEqual({
      ref: "gamelle",
      name: "Gamelle",
    });
    expect(resolveRecipeMaterielName("Bruleur")).toEqual({
      ref: "trepied-gaz",
      name: "Trépied Gaz",
    });
    expect(resolveRecipeMaterielName("Plat Paela")).toEqual({
      ref: "plat-paella",
      name: "Plat Paella",
    });
  });

  test("mapping déclaratif de la curation", () => {
    const cases: [string, string, string][] = [
      ["Giraffe (Bras Mixeur)", "mixer-plongeant", "Mixer Plongeant"],
      ["Gastro 1/1 (Normaux)", "gastro-1-1-5cm", "Gastro 1/1 (5cm)"],
      ["Gastro 1/1 (Fins)", "gastro-1-1-5cm", "Gastro 1/1 (5cm)"],
      ["Gastro 1/1 (Profond)", "gastro-1-1-20cm", "Gastro 1/1 (20cm)"],
      ["Gastro Perforé 1/1 (Profonds)", "passoire", "Passoire"],
      ["Ramequins", "ramequin", "Ramequin"],
      ["Plateaux", "plateau", "Plateau"],
      ["Rice Cooker", "ricecooker", "Ricecooker"],
    ];
    for (const [input, ref, name] of cases) {
      expect(resolveRecipeMaterielName(input)).toEqual({ ref, name });
    }
  });

  test("besoin générique : Four et Friteuse", () => {
    expect(resolveRecipeMaterielName("Four")).toEqual({
      ref: "four",
      name: "Four",
    });
    expect(resolveRecipeMaterielName("Friteuse")).toEqual({
      ref: "friteuse",
      name: "Friteuse",
    });
  });

  test("nom inconnu : non résolu", () => {
    expect(resolveRecipeMaterielName("Mystère absolu")).toBeNull();
    expect(resolveRecipeMaterielName("")).toBeNull();
  });
});

describe("RECIPE_MATERIEL_NAME_MAPPING", () => {
  const slugs = new Set([
    ...MATERIEL_CATALOG.map((item) => item.slug),
    ...MATERIEL_GENERIC_NEEDS.map((need) => need.slug),
  ]);

  test("clés déjà normalisées et cibles existantes", () => {
    for (const [key, slug] of Object.entries(RECIPE_MATERIEL_NAME_MAPPING)) {
      expect(normalizeMaterielName(key)).toBe(key);
      expect(slugs.has(slug)).toBe(true);
    }
  });

  test("chaque entrée de la table résout vers sa cible", () => {
    for (const [key, slug] of Object.entries(RECIPE_MATERIEL_NAME_MAPPING)) {
      const resolved = resolveRecipeMaterielName(key);
      expect(resolved?.ref).toBe(slug);
      expect(resolved?.name).toBe(
        [...MATERIEL_CATALOG, ...MATERIEL_GENERIC_NEEDS].find(
          (entry) => entry.slug === slug,
        )?.name,
      );
    }
  });
});

describe("normalizeRecipeMateriel", () => {
  test("convertit string[] → { ref, name }[]", () => {
    const recipes: RecipeRecord[] = [
      recipeWithMateriel("tarte", ["Frigo", "Marmitte", "Four", "Inconnu"]),
    ];
    const report = normalizeRecipeMateriel(recipes);

    expect(report.changed).toBe(true);
    expect(report.items).toBe(4);
    expect(report.recipes).toEqual([{ recipe: "tarte", items: 4 }]);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toHaveLength(1);
    expect(report.warnings[0]).toContain("Inconnu");

    expect(recipes[0].materiel).toEqual([
      { ref: "frigo", name: "Frigo" },
      { ref: "gamelle", name: "Gamelle" },
      { ref: "four", name: "Four" },
      { ref: "", name: "Inconnu" },
    ]);
  });

  test("warnings dédupliqués par nom non résolu", () => {
    const recipes: RecipeRecord[] = [
      recipeWithMateriel("a", ["Inconnu"]),
      recipeWithMateriel("b", ["Inconnu", "Autre inconnu"]),
    ];
    const report = normalizeRecipeMateriel(recipes);

    expect(report.items).toBe(3);
    expect(report.warnings).toHaveLength(2);
    expect(report.warnings[0]).toContain("« Inconnu »");
    expect(report.warnings[0]).toContain("2 occurrence(s)");
    expect(report.warnings[1]).toContain("« Autre inconnu »");
  });

  test("idempotent : un second passage ne change rien", () => {
    const recipes: RecipeRecord[] = [
      recipeWithMateriel("tarte", ["Frigo", "Marmitte", "Inconnu"]),
    ];
    normalizeRecipeMateriel(recipes);
    const snapshot = JSON.stringify(recipes);

    const second = normalizeRecipeMateriel(recipes);
    expect(second.changed).toBe(false);
    expect(second.items).toBe(0);
    expect(second.recipes).toEqual([]);
    expect(second.warnings).toEqual([]);
    expect(JSON.stringify(recipes)).toBe(snapshot);
  });

  test("laisse intact un item déjà objet et un tableau mixte", () => {
    const existing = { ref: "frigo", name: "Frigo" };
    const recipes: RecipeRecord[] = [
      recipeWithMateriel("mixte", [existing, "Marmitte"]),
    ];
    const report = normalizeRecipeMateriel(recipes);

    expect(report.items).toBe(1);
    expect(recipes[0].materiel).toEqual([
      existing,
      { ref: "gamelle", name: "Gamelle" },
    ]);
  });

  test("ignore les recettes sans tableau materiel", () => {
    const recipes: RecipeRecord[] = [
      { id: "vide", materiel: [] },
      { id: "absent" },
      recipeWithMateriel("nulle", null),
    ];
    const report = normalizeRecipeMateriel(recipes);

    expect(report.changed).toBe(false);
    expect(report.items).toBe(0);
    expect(recipes[0].materiel).toEqual([]);
  });
});
