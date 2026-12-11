/**
 * Cohérence des ontologies de groupes entre `users.groupes` et
 * `mailings.groups`, vérifiée sur l'état FINAL des migrations (source de
 * vérité) et sur les types générés.
 *
 * Les migrations sont exécutées dans un `vm` avec un app et des champs
 * factices : aucune base, aucun serveur PocketBase. Un changement de choix
 * dans l'Admin UI génère une migration de suivi — ce test échoue si les deux
 * sélecteurs divergent (valeurs ou nombre max) ou si les types générés sont
 * périmés.
 */

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

import {
  MailingsGroupsOptions,
  UsersGroupesOptions,
} from "$lib/types/pb-generated";

const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../../../../pocketbase/pb_migrations", import.meta.url),
);

interface RawField {
  name: string;
  type?: string;
  values?: string[];
  maxSelect?: number;
  hidden?: boolean;
  system?: boolean;
  [key: string]: unknown;
}

class FakeField {
  [key: string]: unknown;
  constructor(data: RawField) {
    Object.assign(this, data);
  }
  getName(): string {
    return String(this.name);
  }
  type(): string | undefined {
    return this.type as string | undefined;
  }
  getSystem(): boolean {
    return this.system === true;
  }
}

class FakeFields extends Array<FakeField> {
  // PocketBase remplace un champ existant par id (ou par nom sans id) avant
  // de le déplacer — c'est ainsi que les migrations générées par l'Admin UI
  // modifient un sélecteur en place.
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
        JSONField: FakeField,
        RelationField: FakeField,
        console,
      },
      { filename: file },
    );
  }
  for (const up of ups) up(app);
  return app;
}

describe("mailings — cohérence du schéma des groupes", () => {
  const app = applyMigrations();
  const users = app
    .findCollectionByNameOrId("users")
    .fields.getByName("groupes");
  const mailings = app
    .findCollectionByNameOrId("mailings")
    .fields.getByName("groups");

  it("users.groupes et mailings.groupes portent les mêmes choix et la même cardinalité", () => {
    expect(Array.isArray(users.values)).toBe(true);
    expect(users.values && users.values.length).toBeGreaterThan(0);
    expect(users.values).toEqual(mailings.values);
    expect(users.maxSelect).toBe(mailings.maxSelect);
  });

  it("le champ users.groupes reste Hidden et les types générés suivent le schéma", () => {
    expect(users.hidden).toBe(true);
    expect(Object.values(UsersGroupesOptions)).toEqual(users.values);
    expect(Object.values(MailingsGroupsOptions)).toEqual(mailings.values);
  });

  it("les champs au rôle non évident portent un texte d'aide", () => {
    const documented = [
      ["users", "groupes"],
      ["users", "mailingOptOut"],
      ["mailings", "audience"],
      ["mailings", "groups"],
      ["mailings", "status"],
      ["mailings", "dispatched"],
      ["mailings", "dispatchCount"],
      ["mailings", "audienceSnapshot"],
      ["mailings", "results"],
      ["mailings", "lastError"],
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
