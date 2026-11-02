/**
 * purge-soft-deleted.ts — Hard-delete rows still carrying soft-delete markers
 * (ticket 12, ADR 0006).
 *
 * Usage:
 *   bun run scripts_dev/purge-soft-deleted.ts [--yes]
 *
 * Cibles :
 *   - `materiel` : rows où `deleted = true` (unification materiels — delete =
 *     hard + tombstone). Les prêts portent un snapshot `materielName`, donc le
 *     hard delete est safe côté relations (retour undefined-safe).
 *   - `recipes` : rows où `status = "deleted"` (unification recipes — le
 *     fallback « Recette inconnue » est équivalent côté UI).
 *
 * Rejouable sans effet : sans rows ciblées, le script ne supprime rien.
 * Chaque delete déclenche le hook serveur `tombstones.pb.js` (ticket 11) :
 * les clients reçoivent la tombstone et purgent leur miroir local.
 *
 * Prérequis :
 *   - scripts_dev/.env.local avec PB_URL, PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD
 *   - PocketBase local en cours d'exécution
 */
import { readFileSync, existsSync } from "fs";
import { join } from "path";

const ENV_FILE = join(import.meta.dir, ".env.local");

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
  const data = (await res.json()) as { token: string };
  pbToken = data.token;
}

async function pbListAll(collection: string, filter?: string): Promise<any[]> {
  const all: any[] = [];
  let page = 1;
  while (true) {
    const params = new URLSearchParams({
      page: String(page),
      perPage: "200",
    });
    if (filter) params.set("filter", filter);
    const res = await fetch(
      `${pbBaseUrl}/api/collections/${collection}/records?${params.toString()}`,
      { headers: { Authorization: pbToken } },
    );
    if (res.status === 404) return []; // Collection n'existe pas
    if (!res.ok) {
      throw new Error(
        `PB list failed for ${collection} (${res.status}): ${await res.text()}`,
      );
    }
    const data = (await res.json()) as { items: any[] };
    all.push(...data.items);
    if (data.items.length < 200) break;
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
  if (res.ok) return true;
  if (res.status === 404) return true; // Déjà supprimé
  console.error(
    `   ❌ delete ${collection}/${id} (${res.status}): ${(await res.text()).slice(0, 150)}`,
  );
  return false;
}

async function purge(collection: string, filter: string): Promise<void> {
  const records = await pbListAll(collection, filter);
  if (records.length === 0) {
    console.log(`   ⏭️  ${collection}: aucune row ciblée`);
    return;
  }
  let deleted = 0;
  let failed = 0;
  for (const record of records) {
    const ok = await pbDelete(collection, record.id);
    if (ok) deleted++;
    else failed++;
  }
  console.log(
    `   🗑️  ${collection}: ${deleted} supprimée(s)${failed ? `, ${failed} échec(s)` : ""}`,
  );
}

async function main() {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`🧹 purge-soft-deleted.ts — hard-delete des marqueurs soft`);
  console.log(`${"=".repeat(60)}\n`);

  const args = process.argv.slice(2);
  const assumeYes = args.includes("--yes");

  const env = loadEnv();
  pbBaseUrl =
    process.env.PB_URL_OVERRIDE || env.PB_URL || "http://127.0.0.1:8090";

  await pbAuth(env.PB_ADMIN_EMAIL, env.PB_ADMIN_PASSWORD);

  console.log(`   PB: ${pbBaseUrl}\n`);
  console.log(
    "   Cibles : materiel.deleted = true ; recipes.status = 'deleted'\n",
  );

  if (!assumeYes) {
    console.log(
      "   ⚠️  Cette opération supprime DÉFINITIVEMENT les rows ciblées (tombstones propagées).",
    );
    console.log("   Relance avec --yes pour confirmer.\n");
    return;
  }

  // 1. materiel — rows soft-deleted
  await purge("materiel", "deleted = true");

  // 2. recipes — rows status "deleted"
  await purge("recipes", 'status = "deleted"');

  console.log(`\n${"=".repeat(60)}`);
  console.log(`✅ Purge terminée. Les tombstones sont émises par les hooks.`);
  console.log(`${"=".repeat(60)}\n`);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error("Fatal:", err);
    process.exit(1);
  });
}
