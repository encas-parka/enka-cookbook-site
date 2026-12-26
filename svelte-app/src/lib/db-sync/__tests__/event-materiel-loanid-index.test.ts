/**
 * Migration `idx_event_materiel_loanId` : index présent après le rejeu complet
 * des migrations (`applyMigrations`, base neuve) et `down` vérifié par rejeu
 * local du callback de migration sur une collection factice (le harnais
 * n'expose que `up` et n'est pas modifié).
 */

import { readdirSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { applyMigrations, MIGRATIONS_DIR } from "./harness/migrations-harness";

const INDEX =
  "CREATE INDEX `idx_event_materiel_loanId` ON `event_materiel` (`loanId`)";
const EVENT_INDEX =
  "CREATE INDEX `idx_event_materiel_eventId_updated` ON `event_materiel` (`eventId`, `updated`)";

const MIGRATION_SUFFIX = "_event_materiel_loanid_index.js";

interface FakeCollection {
  indexes: string[];
}

function loadMigrationCallbacks() {
  const file = readdirSync(MIGRATIONS_DIR).find((name) =>
    name.endsWith(MIGRATION_SUFFIX),
  );
  if (!file) throw new Error(`Migration ${MIGRATION_SUFFIX} introuvable`);
  const source = readFileSync(`${MIGRATIONS_DIR}/${file}`, "utf8");
  let up: ((app: unknown) => void) | null = null;
  let down: ((app: unknown) => void) | null = null;
  runInNewContext(
    source,
    {
      migrate: (
        upCallback: (app: unknown) => void,
        downCallback: (app: unknown) => void,
      ) => {
        up = upCallback;
        down = downCallback;
      },
    },
    { filename: file },
  );
  if (!up || !down) {
    throw new Error("Callbacks migrate introuvables dans la migration");
  }
  return { up, down };
}

describe("migration idx_event_materiel_loanId", () => {
  it("index présent après applyMigrations sur base neuve", () => {
    const app = applyMigrations();
    const collection = app.findCollectionByNameOrId("event_materiel");
    const indexes = (collection.indexes as string[] | undefined) || [];
    expect(indexes).toContain(INDEX);
    expect(indexes).toContain(EVENT_INDEX);
  });

  it("down retire l'index sans toucher aux autres ; up l'ajoute de façon idempotente", () => {
    const { up, down } = loadMigrationCallbacks();
    const collection: FakeCollection = { indexes: [EVENT_INDEX, INDEX] };
    const saves: string[][] = [];
    const app = {
      findCollectionByNameOrId: (_name: string) => collection,
      save: (saved: FakeCollection) => {
        saves.push([...saved.indexes]);
      },
    };

    down(app);
    expect(collection.indexes).toEqual([EVENT_INDEX]);
    expect(saves).toEqual([[EVENT_INDEX]]);

    up(app);
    expect(collection.indexes).toEqual([EVENT_INDEX, INDEX]);

    up(app);
    expect(collection.indexes).toEqual([EVENT_INDEX, INDEX]);
  });
});
