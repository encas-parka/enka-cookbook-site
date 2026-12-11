/**
 * Cohérence du schéma `materiel_catalog` (ADR 0022) sur l'état FINAL des
 * migrations, rejouées dans un `vm` avec un app factice (même patron que
 * `mailings-schema-coherence.test.ts`) : collection auto-référente en
 * lecture publique / écriture superuser, `catalogRef` sur `materiel` et
 * `event_materiel`. Aucune base, aucun serveur.
 */

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../../../../pocketbase/pb_migrations", import.meta.url),
);

interface RawField {
  name: string;
  type?: string;
  values?: string[];
  maxSelect?: number;
  required?: boolean;
  collectionId?: string;
  cascadeDelete?: boolean;
  help?: string;
  [key: string]: unknown;
}

class FakeField {
  [key: string]: unknown;
  constructor(data: RawField) {
    Object.assign(this, data);
  }
}

class FakeFields extends Array<FakeField> {
  private indexOfField(field: FakeField): number {
    let index = field.id
      ? this.findIndex((candidate) => candidate.id === field.id)
      : -1;
    if (index < 0) {
      index = this.findIndex((candidate) => candidate.name === field.name);
    }
    return index;
  }
  add(...fields: FakeField[]): void {
    for (const field of fields) {
      const index = this.indexOfField(field);
      if (index >= 0) this[index] = field;
      else this.push(field);
    }
  }
  addAt(index: number, field: FakeField): void {
    const existing = this.indexOfField(field);
    if (existing >= 0) this.splice(existing, 1);
    this.splice(Math.max(0, Math.min(index, this.length)), 0, field);
  }
  removeByName(name: string): void {
    const index = this.findIndex((field) => field.name === name);
    if (index >= 0) this.splice(index, 1);
  }
  getByName(name: string): FakeField {
    const field = this.find((f) => f.name === name);
    if (!field) throw new Error(`Champ introuvable: ${name}`);
    return field;
  }
}

class FakeCollection {
  [key: string]: unknown;
  id?: string;
  name?: string;
  fields: FakeFields;
  constructor(data: Record<string, unknown> = {}) {
    Object.assign(this, data);
    this.fields = new FakeFields(
      ...((data.fields as RawField[] | undefined) || []).map((field) =>
        field instanceof FakeField ? field : new FakeField(field),
      ),
    );
  }
}

function applyMigrations() {
  const byKey = new Map<string, FakeCollection>();
  const register = (collection: FakeCollection) => {
    if (collection.id) byKey.set(collection.id, collection);
    if (collection.name) byKey.set(collection.name, collection);
  };
  const app = {
    findCollectionByNameOrId(key: string) {
      const collection = byKey.get(key);
      if (!collection) throw new Error(`Collection introuvable: ${key}`);
      return collection;
    },
    save(collection: FakeCollection) {
      register(collection);
    },
    delete(collection: FakeCollection) {
      if (collection.id) byKey.delete(collection.id);
      if (collection.name) byKey.delete(collection.name);
    },
    importCollections(snapshot: Record<string, unknown>[]) {
      for (const raw of snapshot) register(new FakeCollection(raw));
    },
  };

  const ups: Array<(app: typeof app) => void> = [];
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".js"))
    .sort();
  for (const file of files) {
    const source = readFileSync(`${MIGRATIONS_DIR}/${file}`, "utf8");
    runInNewContext(
      source,
      {
        migrate: (up: (app: typeof app) => void) => ups.push(up),
        Collection: FakeCollection,
        Field: FakeField,
        SelectField: FakeField,
        BoolField: FakeField,
        TextField: FakeField,
        EditorField: FakeField,
        NumberField: FakeField,
        JSONField: FakeField,
        DateField: FakeField,
        RelationField: FakeField,
        console,
      },
      { filename: file },
    );
  }
  for (const up of ups) up(app);
  return app;
}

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
