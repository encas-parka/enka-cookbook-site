/**
 * Coherence du schema `team_contact_requests` (et de la cascade de suppression
 * des equipes) sur l'etat FINAL des migrations, rejouees dans un `vm` avec un
 * app factice (meme patron que `team-pages-schema-coherence.test.ts`) :
 * aucune base, aucun serveur.
 */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../../../../pocketbase/pb_migrations", import.meta.url),
);
const CASCADE_HOOK = fileURLToPath(
  new URL(
    "../../../../../pocketbase/pb_hooks/cascade-delete-teams.pb.js",
    import.meta.url,
  ),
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

describe("team_contact_requests — coherence du schema", () => {
  const app = applyMigrations();
  const requests = app.findCollectionByNameOrId("team_contact_requests");

  it("regles API : lecture membres, create null, update partiel garde, delete owners", () => {
    expect(requests.listRule).toBe(
      '@request.auth.id != "" && team.members ~ @request.auth.id',
    );
    expect(requests.viewRule).toBe(
      '@request.auth.id != "" && team.members ~ @request.auth.id',
    );
    expect(requests.createRule).toBeNull();
    expect(requests.deleteRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );

    const updateRule = String(requests.updateRule);
    expect(updateRule).toContain("team.members ~ @request.auth.id");
    expect(updateRule).toContain("@request.body.team:changed = false");
    expect(updateRule).toContain("@request.body.senderName:changed = false");
    expect(updateRule).toContain("@request.body.senderEmail:changed = false");
    expect(updateRule).toContain("@request.body.message:changed = false");
    expect(updateRule).toContain("@request.body.replies:changed = false");
    expect(updateRule).toContain(
      '@request.body.status = status || (@request.body.status = "read" && status = "new") || (@request.body.status = "archived" && status != "archived")',
    );
  });

  it("index (team, updated)", () => {
    const indexes = ((requests.indexes as string[] | undefined) || []).join(
      "\n",
    );
    expect(indexes).toContain(
      "CREATE INDEX `idx_team_contact_requests_team_updated` ON `team_contact_requests` (`team`, `updated`)",
    );
  });

  it("champs du contrat spec § 4.2", () => {
    const team = requests.fields.getByName("team");
    expect(team.type).toBe("relation");
    expect(team.collectionId).toBe("pbc_1568971955");
    expect(team.maxSelect).toBe(1);
    expect(team.required).toBe(true);

    const senderName = requests.fields.getByName("senderName");
    expect(senderName.type).toBe("text");
    expect(senderName.required).toBe(true);
    expect(senderName.max).toBe(100);

    const senderEmail = requests.fields.getByName("senderEmail");
    expect(senderEmail.type).toBe("email");
    expect(senderEmail.required).toBe(true);

    const message = requests.fields.getByName("message");
    expect(message.type).toBe("text");
    expect(message.required).toBe(true);
    expect(message.max).toBe(4000);

    const status = requests.fields.getByName("status");
    expect(status.type).toBe("select");
    expect(status.required).toBe(true);
    expect(status.maxSelect).toBe(1);
    expect(status.values).toEqual(["new", "read", "answered", "archived"]);

    const replies = requests.fields.getByName("replies");
    expect(replies.type).toBe("json");
    expect(replies.required).toBe(false);

    const created = requests.fields.getByName("created");
    expect(created.type).toBe("autodate");
    expect(created.onCreate).toBe(true);
    expect(created.onUpdate).toBe(false);

    const updated = requests.fields.getByName("updated");
    expect(updated.type).toBe("autodate");
    expect(updated.onCreate).toBe(true);
    expect(updated.onUpdate).toBe(true);
  });

  it("la cascade de suppression des equipes purge team_contact_requests", () => {
    const source = readFileSync(CASCADE_HOOK, "utf8");
    expect(source).toContain('"team_contact_requests"');
    expect(source).toContain("team = {:teamId}");
    expect(source).not.toContain("TODO");
  });
});

describe("users.notifyContactRequests — opt-in des demandes de contact", () => {
  const app = applyMigrations();
  const users = app.findCollectionByNameOrId("users");

  it("champ bool optionnel, absent des enregistrements anterieurs (defaut faux)", () => {
    const field = users.fields.getByName("notifyContactRequests");
    expect(field.type).toBe("bool");
    expect(field.required).toBe(false);
  });
});
