/**
 * Coherence du schema `team_pages` (et de la cascade de suppression des
 * equipes) sur l'etat FINAL des migrations, rejouees dans un `vm` avec un
 * app factice (meme patron que `mailings-schema-coherence.test.ts`) : aucune
 * base, aucun serveur.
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

const REGION_SLUGS = [
  "auvergne-rhone-alpes",
  "bourgogne-franche-comte",
  "bretagne",
  "centre-val-de-loire",
  "corse",
  "grand-est",
  "hauts-de-france",
  "ile-de-france",
  "normandie",
  "nouvelle-aquitaine",
  "occitanie",
  "pays-de-la-loire",
  "provence-alpes-cote-d-azur",
  "guadeloupe",
  "guyane",
  "martinique",
  "mayotte",
  "la-reunion",
];

describe("team_pages — coherence du schema", () => {
  const app = applyMigrations();
  const pages = app.findCollectionByNameOrId("team_pages");

  it("regles API : owners seuls, slug et equipe figes en update, delete null", () => {
    expect(pages.listRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );
    expect(pages.viewRule).toBe(
      '@request.auth.id != "" && team.owners ~ @request.auth.id',
    );
    expect(pages.createRule).toBe(
      '@request.auth.id != "" && @request.body.team.owners ~ @request.auth.id',
    );
    const updateRule = String(pages.updateRule);
    expect(updateRule).toContain("team.owners ~ @request.auth.id");
    expect(updateRule).toContain("@request.body.slug:changed = false");
    expect(updateRule).toContain("@request.body.team:changed = false");
    expect(pages.deleteRule).toBeNull();
  });

  it("index uniques team et slug", () => {
    const indexes = ((pages.indexes as string[] | undefined) || []).join("\n");
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_pages_team` ON `team_pages` (`team`)",
    );
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_pages_slug` ON `team_pages` (`slug`)",
    );
  });

  it("champs du contrat spec § 4.1", () => {
    const team = pages.fields.getByName("team");
    expect(team.type).toBe("relation");
    expect(team.collectionId).toBe("pbc_1568971955");
    expect(team.maxSelect).toBe(1);
    expect(team.required).toBe(true);

    const slug = pages.fields.getByName("slug");
    expect(slug.type).toBe("text");
    expect(slug.required).toBe(true);
    expect(slug.max).toBe(60);
    expect(slug.pattern).toBe("^[a-z0-9]+(-[a-z0-9]+)*$");

    expect(pages.fields.getByName("published").type).toBe("bool");

    const summary = pages.fields.getByName("summary");
    expect(summary.type).toBe("text");
    expect(summary.max).toBe(350);

    const body = pages.fields.getByName("body");
    expect(body.type).toBe("text");
    expect(body.max).toBe(2000);

    expect(pages.fields.getByName("contactEmail").type).toBe("email");
    expect(pages.fields.getByName("contactFormEnabled").type).toBe("bool");

    const region = pages.fields.getByName("region");
    expect(region.type).toBe("select");
    expect(region.maxSelect).toBe(1);
    expect(region.values).toEqual(REGION_SLUGS);

    const created = pages.fields.getByName("created");
    expect(created.type).toBe("autodate");
    expect(created.onCreate).toBe(true);
    expect(created.onUpdate).toBe(false);

    const updated = pages.fields.getByName("updated");
    expect(updated.type).toBe("autodate");
    expect(updated.onCreate).toBe(true);
    expect(updated.onUpdate).toBe(true);
  });

  it("la cascade de suppression des equipes purge team_pages", () => {
    const source = readFileSync(CASCADE_HOOK, "utf8");
    expect(source).toContain('"team_pages"');
    expect(source).toContain("team = {:teamId}");
    expect(source).not.toContain("TODO");
  });
});
