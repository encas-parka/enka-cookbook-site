/**
 * cleanup-pb.ts — Purge migrated data from PocketBase for re-testing
 *
 * Usage:
 *   bun run scripts_dev/cleanup-pb.ts [--target=migrated|all] [--yes]
 *   bun run scripts_dev/cleanup-pb.ts --stale-tombstones-only [--dry-run] [--yes]
 *
 * Modes:
 *   --target=migrated (default): Delete only records from migration-map.json
 *   --target=all: Delete ALL records from ALL collections
 *                 (including static data: ingredients, categories)
 *   --stale-tombstones-only: repair the `deletions` journal — delete only the
 *                 tombstones whose target record still exists. Records are
 *                 untouched. `--dry-run` reports without deleting.
 *   --yes: skip the interactive confirmation (required for non-interactive
 *          runs — the orchestrator migrate.ts always passes it)
 *
 * Reset contract: after deleting the collections, the script also empties
 * `deletions`. The delete hooks fire on every purged record and a re-import
 * recreates the same deterministic ids; a surviving tombstone would make
 * clients purge live rows (ADR 0006).
 *
 * Target selection (env, same convention as 3-import-pb.ts):
 *   PB_URL_OVERRIDE — base URL of the PB instance to purge; falls back to
 *                     .env.local PB_URL, then http://127.0.0.1:8090
 *
 * Requires:
 *   - scripts_dev/.env.local with PB_URL, PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD
 *   - scripts_dev/migration-map.json (for migrated mode)
 *   - PocketBase running locally
 */
import { readFileSync, existsSync, readdirSync, unlinkSync } from "fs";
import { join } from "path";

// --- Config ---
const ENV_FILE = join(import.meta.dir, ".env.local");
const MAP_FILE = join(import.meta.dir, "migration-map.json");

// Collections in reverse dependency order (delete referencing collections first)
const DYNAMIC_COLLECTIONS = [
  "recipe_reviews", // ← référencent recipes et users
  "recipe_stats", // ← référencent recipes
  "locks",
  "share_links",
  "event_todos",
  "teamdocs",
  "materiel_loan",
  "event_materiel",
  "purchases",
  "products",
  "events",
  "materiel",
  "teams",
  "users",
  "recipes", // ← Imported from Hugo markdown via migrate-recipes.ts
] as const;

// Static collections (NEVER delete)
const STATIC_COLLECTIONS = ["ingredients", "categories"];

// --- Env loading ---

function loadEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    console.error(`❌ Missing ${ENV_FILE}`);
    process.exit(1);
  }
  const content = readFileSync(ENV_FILE, "utf-8");
  const env: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key) env[key] = val;
  }
  return env;
}

// --- PB HTTP helpers ---

let pbToken = "";
let pbBaseUrl = "";

async function pbAuth(email: string, password: string): Promise<void> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/_superusers/auth-with-password`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: email, password }),
    },
  );

  if (!res.ok) {
    throw new Error(`PB auth failed (${res.status}): ${await res.text()}`);
  }

  const data = await res.json();
  pbToken = data.token;
}

async function pbListAll(collection: string): Promise<any[]> {
  const all: any[] = [];
  let page = 1;
  const perPage = 500;

  while (true) {
    const res = await fetch(
      `${pbBaseUrl}/api/collections/${collection}/records?page=${page}&perPage=${perPage}`,
      { headers: { Authorization: pbToken } },
    );

    if (!res.ok) {
      if (res.status === 404) return []; // Collection doesn't exist
      throw new Error(`PB list ${collection} failed: ${await res.text()}`);
    }

    const data = await res.json();
    const items = data.items || [];
    all.push(...items);

    // PocketBase exposes totalItems (not total): a wrong key stops pagination
    // after the first page without any error.
    const total = data.totalItems ?? data.total ?? 0;
    if (all.length >= total || items.length < perPage) break;
    page++;
  }

  return all;
}

async function pbDelete(collection: string, id: string): Promise<boolean> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/${collection}/records/${id}`,
    {
      method: "DELETE",
      headers: { Authorization: pbToken },
    },
  );
  return res.ok;
}

// --- Cleanup modes ---

/**
 * Vide le journal `deletions` APRÈS la purge des collections : les hooks
 * `onRecordAfterDeleteSuccess` viennent d'y écrire une tombstone par record
 * supprimé (cascades comprises). Un ré-import recrée les mêmes ids
 * déterministes ; sans ce nettoyage, chaque record vivant porte une
 * tombstone et le client purge sa copie locale à la session suivante.
 * Un échec doit faire échouer le reset : un journal incomplet est pire qu'un
 * journal vide au moment de ré-importer.
 */
async function cleanupDeletions(): Promise<void> {
  console.log("\n🪦 Clearing deletions (tombstones emitted by this purge)...");
  let totalDeleted = 0;
  let totalFailed = 0;

  while (true) {
    const records = await pbListAll("deletions");
    if (records.length === 0) break;

    let passDeleted = 0;
    for (const record of records) {
      const ok = await pbDelete("deletions", record.id);
      if (ok) {
        totalDeleted++;
        passDeleted++;
      } else {
        totalFailed++;
      }
    }
    // Un échec systématique relisterait les mêmes rows à l'infini : échouer.
    if (passDeleted === 0) break;
  }

  console.log(
    `   🗑️  deletions: ${totalDeleted} tombstone(s) deleted${totalFailed ? `, ${totalFailed} failed` : ""}`,
  );
  if (totalFailed > 0) {
    throw new Error(
      `${totalFailed} tombstone deletion(s) failed — deletions is not empty`,
    );
  }
}

/**
 * Mode réparation : supprime les tombstones dont la cible existe encore.
 * Une tombstone et un record vivant de même id sont contradictoires — le
 * client purgerait la ligne à chaque session. Les tombstones dont la cible a
 * réellement disparu sont conservées.
 */
async function purgeStaleTombstones(dryRun = false): Promise<void> {
  console.log(
    dryRun
      ? "\n🔎 Dry run: counting tombstones whose target still exists...\n"
      : "\n🩹 Repair: purging tombstones whose target still exists...\n",
  );

  const liveIdsByCollection = new Map<string, Set<string>>();
  for (const collection of [...DYNAMIC_COLLECTIONS, ...STATIC_COLLECTIONS]) {
    const records = await pbListAll(collection);
    liveIdsByCollection.set(
      collection,
      new Set(records.map((record) => record.id)),
    );
  }

  const tombstones = await pbListAll("deletions");
  const deletedByCollection = new Map<string, number>();
  let deleted = 0;
  let kept = 0;
  let failed = 0;

  for (const tombstone of tombstones) {
    const liveIds = liveIdsByCollection.get(tombstone.targetCollection);
    if (!liveIds?.has(tombstone.targetId)) {
      kept++;
      continue;
    }
    if (!dryRun && !(await pbDelete("deletions", tombstone.id))) {
      failed++;
      continue;
    }
    deleted++;
    deletedByCollection.set(
      tombstone.targetCollection,
      (deletedByCollection.get(tombstone.targetCollection) ?? 0) + 1,
    );
  }

  for (const [collection, count] of [...deletedByCollection.entries()].sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    console.log(
      `   ${dryRun ? "🔎" : "🗑️"}  ${collection}: ${count} stale tombstone(s) ${dryRun ? "would be deleted" : "deleted"}`,
    );
  }
  console.log(
    `\n   ${dryRun ? "would delete" : "deleted"} ${deleted} stale tombstone(s) · ${kept} kept (target absent)${failed ? ` · ${failed} failed` : ""}`,
  );
  if (failed > 0) {
    throw new Error(`${failed} tombstone deletion(s) failed`);
  }
}

async function cleanImportDir(): Promise<void> {
  const importDir = join(import.meta.dir, "pb-import");
  console.log("\n📁 Cleaning pb-import/ directory...");
  try {
    const files = readdirSync(importDir).filter((f) => f.endsWith(".json"));
    for (const f of files) {
      unlinkSync(join(importDir, f));
    }
    console.log(`   🗑️  Deleted ${files.length} JSON files from pb-import/`);
  } catch {
    console.log("   ⏭️  pb-import/ directory not found or empty");
  }
}

async function cleanupAll(includeStatic = false): Promise<void> {
  const collections = includeStatic
    ? [...DYNAMIC_COLLECTIONS, ...STATIC_COLLECTIONS]
    : [...DYNAMIC_COLLECTIONS];

  console.log(
    `🗑️  Mode: ALL — Deleting all records from ${collections.length} collections\n`,
  );
  if (!includeStatic) {
    console.log(
      `   ⚠️  Static collections (${STATIC_COLLECTIONS.join(", ")}) will be preserved.\n`,
    );
  } else {
    console.log(
      `   🧨 Static collections (${STATIC_COLLECTIONS.join(", ")}) will also be purged.\n`,
    );
  }

  for (const collection of collections) {
    try {
      let totalDeleted = 0;
      let totalFailed = 0;

      while (true) {
        const records = await pbListAll(collection);
        if (records.length === 0) break;

        for (const record of records) {
          const ok = await pbDelete(collection, record.id);
          if (ok) totalDeleted++;
          else totalFailed++;
        }
      }

      if (totalDeleted > 0 || totalFailed > 0) {
        console.log(
          `   🗑️  ${collection}: ${totalDeleted} deleted${totalFailed ? `, ${totalFailed} failed` : ""}`,
        );
      } else {
        console.log(`   ⏭️  ${collection}: empty`);
      }
    } catch (err: any) {
      console.log(`   ❌ ${collection}: ${err.message?.slice(0, 150)}`);
    }
  }

  // The delete hooks have just written a tombstone per deleted record. A
  // re-import recreates the same deterministic ids, so the journal must not
  // survive the reset.
  await cleanupDeletions();

  // Clean pb-import/ directory
  await cleanImportDir();

  // Clean migration-map.json
  try {
    unlinkSync(MAP_FILE);
    console.log("   🗑️  Deleted migration-map.json");
  } catch {
    // File doesn't exist, that's fine
  }
}

async function cleanupMigrated(): Promise<void> {
  console.log(
    "🗑️  Mode: MIGRATED — Deleting only records from migration-map.json\n",
  );

  if (!existsSync(MAP_FILE)) {
    console.error(`❌ Missing ${MAP_FILE}. Run 2-transform-data.ts first.`);
    process.exit(1);
  }

  const migrationMap = JSON.parse(readFileSync(MAP_FILE, "utf-8"));

  // Build a map: collection → Set of appwriteIds
  // We need to find records by _appwriteId or by matching PB IDs
  // Strategy: list all records, match by any identifier

  // First, build lookup of all refIds → collection
  const refIdToCollection = new Map<string, string>();
  for (const [collection, entries] of Object.entries(migrationMap)) {
    if (collection === "_meta") continue;
    if (typeof entries !== "object" || entries === null) continue;
    for (const [awId, data] of Object.entries(entries as Record<string, any>)) {
      if (data?.refId) {
        refIdToCollection.set(data.refId, collection);
      }
    }
  }

  console.log(`   Found ${refIdToCollection.size} refIds in migration map\n`);

  // For each collection in reverse order, find and delete migrated records
  for (const collection of DYNAMIC_COLLECTIONS) {
    try {
      let totalDeleted = 0;
      let totalFailed = 0;

      while (true) {
        const records = await pbListAll(collection);
        if (records.length === 0) break;

        for (const record of records) {
          const ok = await pbDelete(collection, record.id);
          if (ok) totalDeleted++;
          else totalFailed++;
        }
      }

      if (totalDeleted > 0 || totalFailed > 0) {
        console.log(
          `   🗑️  ${collection}: ${totalDeleted} deleted${totalFailed ? `, ${totalFailed} failed` : ""}`,
        );
      } else {
        console.log(`   ⏭️  ${collection}: empty`);
      }
    } catch (err: any) {
      console.log(`   ❌ ${collection}: ${err.message?.slice(0, 150)}`);
    }
  }

  // Same reset contract as cleanupAll: the deletes above just emitted
  // tombstones for ids the next import will recreate.
  await cleanupDeletions();

  // Clean pb-import/ directory
  await cleanImportDir();

  // Clean migration-map.json
  try {
    unlinkSync(MAP_FILE);
    console.log("   🗑️  Deleted migration-map.json");
  } catch {
    // File doesn't exist, that's fine
  }
}

// --- Main ---

async function main() {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`🧹 cleanup-pb.ts — Purge PocketBase data`);
  console.log(`${"=".repeat(60)}\n`);

  // Parse args
  const args = process.argv.slice(2);
  const staleTombstonesOnly = args.includes("--stale-tombstones-only");
  const dryRun = args.includes("--dry-run");
  const targetArg = args.find((a) => a.startsWith("--target="));
  const target = targetArg ? targetArg.split("=")[1] : "migrated";
  const assumeYes = args.includes("--yes");

  if (staleTombstonesOnly && targetArg) {
    console.error(
      "❌ --stale-tombstones-only cannot be combined with --target.",
    );
    process.exit(1);
  }

  if (dryRun && !staleTombstonesOnly) {
    console.error(
      "❌ --dry-run is only supported with --stale-tombstones-only.",
    );
    process.exit(1);
  }

  if (target !== "migrated" && target !== "all") {
    console.error(`Invalid --target: ${target}. Use "migrated" or "all".`);
    process.exit(1);
  }

  // Load env — PB_URL_OVERRIDE retargets the instance to purge (disposable
  // instance / orchestrator), same convention as 3-import-pb.ts
  const env = loadEnv();
  pbBaseUrl = (
    process.env.PB_URL_OVERRIDE ||
    env.PB_URL ||
    "http://127.0.0.1:8090"
  ).replace(/\/+$/, "");
  console.log(`   🎯 Target: ${pbBaseUrl}`);
  const adminEmail = env.PB_ADMIN_EMAIL;
  const adminPassword = env.PB_ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    console.error(
      "❌ Missing PB_ADMIN_EMAIL or PB_ADMIN_PASSWORD in .env.local",
    );
    process.exit(1);
  }

  // Auth
  console.log("🔗 Connecting to PocketBase...");
  try {
    await pbAuth(adminEmail, adminPassword);
    console.log(`   🔑 Authenticated as superuser\n`);
  } catch (err: any) {
    console.error(`❌ Auth failed: ${err.message}`);
    process.exit(1);
  }

  // Confirmation — the 08-10 incident (accidental import, ~2477 duplicates)
  // charges this gate: no purge without an explicit yes, except --yes
  if (!assumeYes && !(staleTombstonesOnly && dryRun)) {
    const scope = staleTombstonesOnly
      ? "tombstones whose target record still exists (repair mode — records untouched)"
      : target === "all"
        ? `ALL records from ${DYNAMIC_COLLECTIONS.length + STATIC_COLLECTIONS.length} collections (including static: ${STATIC_COLLECTIONS.join(", ")})`
        : `all dynamic data from ${DYNAMIC_COLLECTIONS.length} collections (static preserved: ${STATIC_COLLECTIONS.join(", ")})`;
    console.log(`\n⚠️  About to purge ${scope}`);
    console.log(
      staleTombstonesOnly
        ? `   on ${pbBaseUrl}.`
        : `   on ${pbBaseUrl}, plus pb-import/*.json and migration-map.json.`,
    );
    if (!process.stdin.isTTY) {
      console.error(
        `\n❌ Non-interactive run: pass --yes to skip the confirmation.`,
      );
      process.exit(1);
    }
    const { createInterface } = await import("node:readline/promises");
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const answer = (await rl.question(`   Type "yes" to continue: `))
      .trim()
      .toLowerCase();
    rl.close();
    if (answer !== "yes" && answer !== "y") {
      console.log(`\n⏭️  Aborted — nothing was deleted.`);
      process.exit(1);
    }
    console.log();
  }

  if (staleTombstonesOnly) {
    await purgeStaleTombstones(dryRun);
    console.log(`\n${"=".repeat(60)}`);
    console.log(
      dryRun
        ? `🔎 Dry run complete — nothing was deleted.\n`
        : `✅ Tombstone repair complete.\n`,
    );
    return;
  }

  if (target === "all") {
    await cleanupAll(true);
  } else {
    // For migrated mode, since we can't identify individual migrated records
    // without _appwriteId stored in PB, we delete all dynamic collection data.
    // This is equivalent to cleanupAll but documents the intent.
    console.log(
      "   ℹ️  Note: migrated mode deletes all dynamic collection data",
    );
    console.log("   (records don't store migration metadata in PB).\n");
    await cleanupAll(false);
  }

  console.log(`\n${"=".repeat(60)}`);
  console.log(`✅ Cleanup complete. PocketBase is ready for a fresh import.`);
  console.log(`   Run: bun run scripts_dev/3-import-pb.ts\n`);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("Fatal:", err);
    process.exit(1);
  });
}
