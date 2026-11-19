/**
 * Groupe de variantes (`recipe-variant-group.ts`) — domaine pur.
 *
 * Contrats épinglés : remontée à la racine via `rootRecipeId` puis collecte
 * bornée par `maxDepth` ; garde anti-cycle ; un id inconnu produit un groupe
 * vide. Visibilité : `filterGroupForViewer` retire les brouillons pour un
 * visiteur, jamais la racine ; `summarizeVariantGroup` exclut la recette
 * courante, trie par titre (fr) et compte les autres versions visibles.
 */

import { describe, it, expect } from "vitest";
import {
  collectVariantGroup,
  filterGroupForViewer,
  summarizeVariantGroup,
} from "../recipe-variant-group";
import { makeRecipeIndexEntry } from "$lib/stores/__tests__/harness/fixtures";
import type { RecipeIndexEntry } from "$lib/types/recipes.types";

const ROOT = "recipe00000001";
const V1 = "recipe00000002";
const V2 = "recipe00000003";
const V11 = "recipe00000004";

function entry(overrides: Partial<RecipeIndexEntry>): RecipeIndexEntry {
  return makeRecipeIndexEntry(overrides);
}

function index(entries: RecipeIndexEntry[]): Map<string, RecipeIndexEntry> {
  return new Map(entries.map((e) => [e.id, e]));
}

describe("collectVariantGroup — topologie", () => {
  it("racine isolée : groupe d'une entrée, isRoot", () => {
    const root = entry({ id: ROOT, rootRecipeId: null });

    const group = collectVariantGroup(index([root]), ROOT);

    expect(group.root?.id).toBe(ROOT);
    expect(group.variants.map((v) => v.id)).toEqual([ROOT]);
    expect(group.isRoot).toBe(true);
  });

  it("racine + variantes directes, la courante incluse", () => {
    const entries = [
      entry({ id: ROOT, rootRecipeId: null }),
      entry({ id: V1, rootRecipeId: ROOT }),
      entry({ id: V2, rootRecipeId: ROOT }),
    ];

    const group = collectVariantGroup(index(entries), V1);

    expect(group.root?.id).toBe(ROOT);
    expect(group.variants.map((v) => v.id).sort()).toEqual([ROOT, V1, V2]);
    expect(group.isRoot).toBe(false);
  });

  it("chaîne de variantes : seul le premier niveau d'enfants est agrégé (port du comportement historique du store)", () => {
    const entries = [
      entry({ id: ROOT, rootRecipeId: null }),
      entry({ id: V1, rootRecipeId: ROOT }),
      entry({ id: V11, rootRecipeId: V1 }),
    ];

    // Depuis la sous-variante : remontée à la racine OK, mais V11 elle-même
    // n'est agrégée (collecte = enfants directs de la racine seulement).
    const fromDeep = collectVariantGroup(index(entries), V11);
    expect(fromDeep.root?.id).toBe(ROOT);
    expect(fromDeep.variants.map((v) => v.id).sort()).toEqual([ROOT, V1]);

    // Depuis la racine : V11 manque aussi.
    const fromRoot = collectVariantGroup(index(entries), ROOT);
    expect(fromRoot.variants.map((v) => v.id).sort()).toEqual([ROOT, V1]);
  });

  it("id inconnu : groupe vide", () => {
    const entries = [entry({ id: ROOT, rootRecipeId: null })];

    const group = collectVariantGroup(index(entries), "inconnu");

    expect(group.root).toBeNull();
    expect(group.variants).toHaveLength(0);
    expect(group.isRoot).toBe(false);
  });

  it("cycle de rootRecipeId : termine sans boucler", () => {
    const entries = [
      entry({ id: ROOT, rootRecipeId: V1 }),
      entry({ id: V1, rootRecipeId: ROOT }),
    ];

    const group = collectVariantGroup(index(entries), ROOT);

    expect(group.variants.length).toBeGreaterThanOrEqual(1);
    expect(group.variants.some((v) => v.id === ROOT)).toBe(true);
  });
});

describe("filterGroupForViewer — visibilité des brouillons", () => {
  it("authentifié : groupe inchangé", () => {
    const entries = [
      entry({ id: ROOT, rootRecipeId: null }),
      entry({ id: V1, rootRecipeId: ROOT, draft: true }),
    ];
    const group = collectVariantGroup(index(entries), ROOT);

    const filtered = filterGroupForViewer(group, true);

    expect(filtered.variants.map((v) => v.id)).toEqual([ROOT, V1]);
  });

  it("visiteur : les brouillons sortent, la racine (même brouillon) reste", () => {
    const entries = [
      entry({ id: ROOT, rootRecipeId: null, draft: true }),
      entry({ id: V1, rootRecipeId: ROOT }),
      entry({ id: V2, rootRecipeId: ROOT, draft: true }),
    ];
    const group = collectVariantGroup(index(entries), ROOT);

    const filtered = filterGroupForViewer(group, false);

    expect(filtered.variants.map((v) => v.id)).toEqual([ROOT, V1]);
    expect(filtered.root?.id).toBe(ROOT);
  });
});

describe("summarizeVariantGroup — résumé du footer", () => {
  it("exclut la recette courante, trie par titre, compte", () => {
    const entries = [
      entry({ id: ROOT, rootRecipeId: null, title: "Tarte" }),
      entry({ id: V2, rootRecipeId: ROOT, title: "Tarte zesting" }),
      entry({ id: V1, rootRecipeId: ROOT, title: "Tarte allégée" }),
    ];

    const summary = summarizeVariantGroup(entries, V1, {
      isAuthenticated: true,
    });

    expect(summary.count).toBe(2);
    expect(summary.variants.map((v) => v.id)).toEqual([ROOT, V2]);
    expect(summary.root?.id).toBe(ROOT);
  });

  it("visiteur : les variantes en brouillon ne comptent pas", () => {
    const entries = [
      entry({ id: ROOT, rootRecipeId: null }),
      entry({ id: V1, rootRecipeId: ROOT }),
      entry({ id: V2, rootRecipeId: ROOT, draft: true }),
    ];

    const visitor = summarizeVariantGroup(entries, ROOT, {
      isAuthenticated: false,
    });

    expect(visitor.count).toBe(1);
    expect(visitor.variants.map((v) => v.id)).not.toContain(V2);
  });

  it("une recette sans groupe n'a pas de footer", () => {
    const entries = [entry({ id: ROOT, rootRecipeId: null })];

    const summary = summarizeVariantGroup(entries, ROOT, {
      isAuthenticated: true,
    });

    expect(summary.count).toBe(0);
    expect(summary.variants).toHaveLength(0);
  });
});
