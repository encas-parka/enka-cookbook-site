/**
 * catalogue/normalize-recipe-keys.ts — Règle bulk 0 de la procédure de
 * maintenance du catalogue : renommer la clé `uuid` en `ref` dans les lignes
 * d'ingrédients de toutes les recettes PB.
 *
 * Contexte : les recettes importées depuis Hugo portent encore la clé `uuid`
 * (le frontmatter Hugo nommait ainsi la ref catalogue). L'app lit `ref || uuid`
 * (parseRecipeIngredient), mais la procédure de maintenance (fusion de refs)
 * exige une seule clé. Cf. .scratch/tracker/26-11-24_catalogue-cleanup-gaps/
 * procedure.md §4.
 *
 * Usage :
 *   bun run scripts_dev/catalogue/normalize-recipe-keys.ts            # dry-run
 *   bun run scripts_dev/catalogue/normalize-recipe-keys.ts --apply    # écrit
 *   bun run scripts_dev/catalogue/normalize-recipe-keys.ts --apply --limit=2
 *
 * Sécurité :
 *   - Dry-run par défaut ; `--apply` requis pour écrire.
 *   - Écritures via l'API PocketBase (superuser) : `updated` auto-daté,
 *     realtime, `recipe_revisions` ignore le superuser. Jamais de SQLite direct.
 *   - Idempotent : une recette sans ligne `uuid` n'est pas réécrite.
 *   - Journal d'exécution : scripts_dev/catalogue/journal/<ts>-rule0.json
 *     (before par recette) → annulation rejouable.
 *   - Ligne portant `ref` ET `uuid` : `ref` gagne, `uuid` supprimé, compté
 *     comme anomalie "both".
 *
 * Requiert : scripts_dev/.env.local (PB_URL, PB_ADMIN_EMAIL, PB_ADMIN_PASSWORD)
 * et PocketBase démarré (bun run dev:pb).
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";

const ENV_FILE = join(import.meta.dir, "../.env.local");
const JOURNAL_DIR = join(import.meta.dir, "journal");

const APPLY = process.argv.includes("--apply");
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const LIMIT = limitArg ? Number(limitArg.split("=")[1]) : Infinity;
const PB_URL_OVERRIDE = process.env.PB_URL_OVERRIDE;

// --- Env (même convention que 3-import-pb.ts) ---

function loadEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    console.error(`❌ Missing ${ENV_FILE}`);
    process.exit(1);
  }
  const env: Record<string, string> = {};
  for (const line of readFileSync(ENV_FILE, "utf-8").split("\n")) {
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

// --- PB HTTP helpers (fetch, sans SDK — même famille que le pipeline) ---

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
  if (!res.ok)
    throw new Error(`PB auth failed (${res.status}): ${await res.text()}`);
  const data = await res.json();
  pbToken = data.token;
  console.log(`   🔑 Authenticated as superuser (${pbBaseUrl})`);
}

async function pbListPage(page: number): Promise<{
  items: { id: string; title: string; ingredients: unknown }[];
  totalPages: number;
}> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/recipes/records?perPage=200&page=${page}&sort=id&fields=id,title,ingredients`,
    { headers: { Authorization: pbToken } },
  );
  if (!res.ok)
    throw new Error(`PB list failed (${res.status}): ${await res.text()}`);
  return res.json();
}

async function pbPatch(id: string, ingredients: unknown): Promise<void> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/recipes/records/${id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: pbToken },
      body: JSON.stringify({ ingredients }),
    },
  );
  if (!res.ok)
    throw new Error(`PATCH ${id} failed (${res.status}): ${await res.text()}`);
}

// --- Transformation d'une ligne : uuid → ref, ordre des clés préservé ---

function normalizeLine(line: Record<string, unknown>): {
  line: Record<string, unknown>;
  renamed: boolean;
  both: boolean;
} {
  const hasRef = typeof line.ref === "string" && line.ref.length > 0;
  const hasUuid = typeof line.uuid === "string" && line.uuid.length > 0;
  if (!hasUuid) return { line, renamed: false, both: false };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(line)) {
    if (key === "uuid") {
      if (hasRef) continue; // anomalie "both" : ref gagne
      out.ref = value;
    } else {
      out[key] = value;
    }
  }
  return { line: out, renamed: true, both: hasRef };
}

function normalizeIngredients(raw: unknown): {
  value: unknown;
  renamed: number;
  both: number;
} | null {
  if (raw == null) return null;
  let value: unknown;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null; // JSON cassé : laissé tel quel, signalé par l'appelant
  }
  const items = Array.isArray(value)
    ? value
    : (value as { items?: unknown[] })?.items;
  if (!Array.isArray(items)) return null;

  let renamed = 0;
  let both = 0;
  const newItems = items.map((it) => {
    if (typeof it !== "object" || it === null || Array.isArray(it)) return it;
    const r = normalizeLine(it as Record<string, unknown>);
    if (r.renamed) renamed++;
    if (r.both) both++;
    return r.line;
  });
  if (renamed === 0 && both === 0) return null;
  const newValue = Array.isArray(value)
    ? newItems
    : { ...(value as object), items: newItems };
  return { value: newValue, renamed, both };
}

// --- Main ---

interface JournalEntry {
  id: string;
  title: string;
  before: unknown;
  after: unknown;
}

async function main() {
  const env = loadEnv();
  pbBaseUrl = PB_URL_OVERRIDE || env.PB_URL || "http://127.0.0.1:8090";
  if (!env.PB_ADMIN_EMAIL || !env.PB_ADMIN_PASSWORD) {
    console.error(
      "❌ Missing PB_ADMIN_EMAIL or PB_ADMIN_PASSWORD in .env.local",
    );
    process.exit(1);
  }
  console.log(
    `   🎯 Target: ${pbBaseUrl} — mode: ${APPLY ? "APPLY" : "dry-run"}${LIMIT !== Infinity ? ` (limit=${LIMIT})` : ""}`,
  );
  await pbAuth(env.PB_ADMIN_EMAIL, env.PB_ADMIN_PASSWORD);

  const stats = {
    recipesScanned: 0,
    brokenIngredientsJson: 0,
    recipesToWrite: 0,
    linesRenamed: 0,
    linesWithBoth: 0,
  };
  const journal: JournalEntry[] = [];
  const samples: { id: string; title: string; lines: number }[] = [];

  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const res = await pbListPage(page);
    totalPages = res.totalPages;
    for (const rec of res.items) {
      stats.recipesScanned++;
      const r = normalizeIngredients(rec.ingredients);
      if (r === null) {
        if (typeof rec.ingredients === "string") {
          try {
            JSON.parse(rec.ingredients);
          } catch {
            stats.brokenIngredientsJson++;
          }
        }
        continue;
      }
      stats.linesRenamed += r.renamed;
      stats.linesWithBoth += r.both;
      stats.recipesToWrite++;
      if (samples.length < 5)
        samples.push({ id: rec.id, title: rec.title, lines: r.renamed });
      journal.push({
        id: rec.id,
        title: rec.title,
        before: rec.ingredients,
        after: r.value,
      });
    }
    page++;
  }

  console.log("\n📊 Règle 0 — uuid → ref");
  console.log(`   recettes scannées          : ${stats.recipesScanned}`);
  console.log(`   ingredients JSON cassé     : ${stats.brokenIngredientsJson}`);
  console.log(`   recettes à réécrire        : ${stats.recipesToWrite}`);
  console.log(`   lignes renommées           : ${stats.linesRenamed}`);
  console.log(`   lignes ref+uuid ("both")   : ${stats.linesWithBoth}`);
  console.log("   échantillon :");
  for (const s of samples)
    console.log(`     - ${s.id} « ${s.title} » (${s.lines} ligne(s))`);

  if (!APPLY) {
    console.log("\n✅ Dry-run terminé — relancer avec --apply pour écrire.");
    return;
  }

  const batch = journal.slice(0, LIMIT);

  let written = 0;
  let journalFile = "";
  if (batch.length > 0) {
    const t0 = Date.now();
    for (const entry of batch) {
      await pbPatch(entry.id, entry.after);
      written++;
      if (written % 50 === 0) console.log(`   … ${written}/${batch.length}`);
    }
    console.log(
      `\n✍️  ${written} recette(s) réécrite(s) en ${Date.now() - t0} ms`,
    );

    // Journal (before par recette → annulation rejouable)
    mkdirSync(JOURNAL_DIR, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    journalFile = join(JOURNAL_DIR, `${ts}-rule0.json`);
    writeFileSync(
      journalFile,
      JSON.stringify(
        {
          rule: "rule0-uuid-to-ref",
          target: pbBaseUrl,
          written,
          entries: batch,
        },
        null,
        2,
      ),
    );
    console.log(`📓 Journal : ${journalFile}`);
  } else {
    console.log("\n✅ Rien à écrire (idempotent).");
  }

  // Post-check : plus aucune ligne uuid ?
  let remaining = 0;
  page = 1;
  totalPages = 1;
  while (page <= totalPages) {
    const res = await pbListPage(page);
    totalPages = res.totalPages;
    for (const rec of res.items) {
      try {
        const v =
          typeof rec.ingredients === "string"
            ? JSON.parse(rec.ingredients)
            : rec.ingredients;
        const items = Array.isArray(v)
          ? v
          : (v as { items?: unknown[] })?.items;
        if (Array.isArray(items)) {
          remaining += items.filter(
            (it) =>
              typeof it === "object" &&
              it !== null &&
              typeof (it as Record<string, unknown>).uuid === "string" &&
              ((it as Record<string, unknown>).uuid as string).length > 0,
          ).length;
        }
      } catch {
        /* déjà compté au scan */
      }
    }
    page++;
  }
  console.log(`🔍 Post-check : ${remaining} ligne(s) uuid restante(s)`);
  if (remaining > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error("❌", err);
  process.exit(1);
});
