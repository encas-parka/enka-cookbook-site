/**
 * Cohérence du schéma `materiel_catalog` (ADR 0022) sur l'état FINAL des
 * migrations, rejouées dans un `vm` par le harnais partagé
 * (`harness/migrations-harness.ts`) : collection auto-référente en lecture
 * publique / écriture superuser, `catalogRef` sur `materiel` et
 * `event_materiel`. Aucune base, aucun serveur.
 */

import { describe, expect, it } from "vitest";

import { applyMigrations } from "./harness/migrations-harness";

describe("materiel_catalog — cohérence du schéma (ADR 0022)", () => {
  const app = applyMigrations();
  const catalog = app.findCollectionByNameOrId("materiel_catalog");

  it("lecture publique, écriture superuser uniquement", () => {
    expect(catalog.listRule).toBe("");
    expect(catalog.viewRule).toBe("");
    expect(catalog.createRule).toBeNull();
    expect(catalog.updateRule).toBeNull();
    expect(catalog.deleteRule).toBeNull();
  });

  it("slug requis et unique (index), name/type requis, aliases json", () => {
    expect(catalog.fields.getByName("slug").required).toBe(true);
    expect(catalog.fields.getByName("name").required).toBe(true);
    expect(catalog.fields.getByName("type").values).toEqual([
      "electronic",
      "manual",
      "other",
      "tools",
      "dish",
      "cooking",
      "gaz",
      "hygiene",
    ]);
    expect(catalog.fields.getByName("aliases").type).toBe("json");
    const indexes = catalog.indexes as string[];
    expect(
      indexes.some((sql) => sql.includes("UNIQUE") && sql.includes("`slug`")),
    ).toBe(true);
  });

  it("ref est une relation simple optionnelle vers la collection elle-même", () => {
    const ref = catalog.fields.getByName("ref");
    expect(ref.type).toBe("relation");
    expect(ref.maxSelect).toBe(1);
    expect(ref.required).toBe(false);
    expect(ref.collectionId).toBe(catalog.id);
  });

  it("catalogRef est posé sur materiel et event_materiel, sans backfill imposé", () => {
    for (const name of ["materiel", "event_materiel"]) {
      const field = app
        .findCollectionByNameOrId(name)
        .fields.getByName("catalogRef");
      expect(field.type).toBe("text");
      expect(field.required).toBe(false);
    }
  });

  it("les champs au rôle non évident portent un texte d'aide", () => {
    const documented: Array<[string, string]> = [
      ["materiel_catalog", "slug"],
      ["materiel_catalog", "name"],
      ["materiel_catalog", "type"],
      ["materiel_catalog", "aliases"],
      ["materiel_catalog", "ref"],
      ["materiel", "catalogRef"],
      ["event_materiel", "catalogRef"],
    ];
    for (const [collection, field] of documented) {
      const annotated = app
        .findCollectionByNameOrId(collection)
        .fields.getByName(field);
      expect(
        typeof annotated.help === "string" && annotated.help.trim().length > 0,
        `${collection}.${field} sans texte d'aide`,
      ).toBe(true);
    }
  });
});
