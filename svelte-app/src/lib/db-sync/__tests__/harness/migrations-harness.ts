/**
 * Harnais des tests de coherence de schema : rejoue toutes les migrations
 * `pocketbase/pb_migrations` dans un `vm` sur un app PocketBase factice
 * (collections et champs en memoire) — aucune base, aucun serveur.
 */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

export const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../../../../../pocketbase/pb_migrations", import.meta.url),
);

export interface RawField {
  name: string;
  type?: string;
  values?: string[];
  maxSelect?: number;
  max?: number;
  min?: number;
  pattern?: string;
  required?: boolean;
  collectionId?: string;
  onCreate?: boolean;
  onUpdate?: boolean;
  [key: string]: unknown;
}

export class FakeField {
  [key: string]: unknown;
  constructor(data: RawField) {
    Object.assign(this, data);
  }
}

export class FakeFields extends Array<FakeField> {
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

export class FakeCollection {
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

export function applyMigrations() {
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
    /** Aucune donnee en base : le replay de schema ignore les backfills. */
    findAllRecords() {
      return [];
    },
    findRecordById(_collection: string, id: string) {
      throw new Error(`Record introuvable: ${id}`);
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
        EmailField: FakeField,
        AutodateField: FakeField,
        console,
      },
      { filename: file },
    );
  }
  for (const up of ups) up(app);
  return app;
}
