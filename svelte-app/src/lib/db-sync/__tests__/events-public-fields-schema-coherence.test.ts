/**
 * Coherence du schema `events` — opt-in `listedPublicly` et quatre champs
 * publics distincts (etat FINAL des migrations rejouees dans un `vm` avec un
 * app factice, meme patron que `team-pages-schema-coherence.test.ts`) :
 * aucune base, aucun serveur.
 */

import { readFileSync, readdirSync } from "node:fs";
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
  max?: number;
  min?: number;
  pattern?: string;
  required?: boolean;
  collectionId?: string;
  onCreate?: boolean;
  onUpdate?: boolean;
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

describe("events — champs publics du contrat D-07", () => {
  const app = applyMigrations();
  const events = app.findCollectionByNameOrId("events");

  it("ajoute listedPublicly et les quatre champs publics, tous optionnels", () => {
    const listed = events.fields.getByName("listedPublicly");
    expect(listed.type).toBe("bool");
    expect(listed.required).toBe(false);

    const description = events.fields.getByName("publicDescription");
    expect(description.type).toBe("text");
    expect(description.required).toBe(false);
    expect(description.max).toBe(2000);

    const dateStart = events.fields.getByName("publicDateStart");
    expect(dateStart.type).toBe("date");
    expect(dateStart.required).toBe(false);

    const dateEnd = events.fields.getByName("publicDateEnd");
    expect(dateEnd.type).toBe("date");
    expect(dateEnd.required).toBe(false);

    const location = events.fields.getByName("publicLocation");
    expect(location.type).toBe("text");
    expect(location.required).toBe(false);
    expect(location.max).toBe(200);
  });

  it("ne modifie aucune regle API d'events", () => {
    expect(events.listRule).toBe(
      '@request.auth.id != "" && (teams.members ?~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)',
    );
    expect(events.viewRule).toBe(
      '@request.auth.id != "" && (teams.members ?~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)',
    );
    expect(events.updateRule).toBe(
      '@request.auth.id != "" && (teams.members ?~ @request.auth.id || guestUsers ~ @request.auth.id || createdBy = @request.auth.id)',
    );
    expect(String(events.createRule)).toContain("@request.body.createdBy");
    expect(String(events.deleteRule)).toContain("createdBy = @request.auth.id");
  });
});
