/**
 * nutrition/import.ts — importe le seed de nutrition dans PocketBase.
 *
 * Prérequis : migration `1795500000_create_ingredient_nutrition.js` appliquée
 * (collection `ingredient_nutrition`, lecture publique, écriture serveur) et
 * catalogue `ingredients` déjà importé (le seed est filtré sur ses refs).
 *
 * Usage :
 *   bun run scripts_dev/nutrition/import.ts --dry-run
 *   bun run scripts_dev/nutrition/import.ts
 *   bun run scripts_dev/nutrition/import.ts --no-prune
 *   bun run scripts_dev/nutrition/import.ts --allow-remote
 *   bun run scripts_dev/nutrition/import.ts --url http://127.0.0.1:8090
 *
 * Le seed est la source de vérité pour les refs du catalogue : l'import crée
 * les lignes absentes, met à jour celles qui diffèrent, et supprime par défaut
 * les lignes mortes (ref absente du catalogue). Une ligne valide au catalogue
 * mais absente du seed est conservée (transfert de fusion). Cible locale
 * uniquement par défaut ; `--allow-remote` est requis pour toute autre cible.
 *
 * Idempotent : une seconde exécution ne produit aucun create/update/delete.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { filterSeedByCatalogue } from "../seed-filter.ts";
import { bodyOf, planImport, type ExistingNutritionRow } from "./import-lib.ts";
import type { SeedRow } from "./lib.ts";

const DIR = import.meta.dir;
const ENV_FILE = join(DIR, "..", ".env.local");
const SEED_PATH = join(DIR, "ingredient-nutrition.json");
const COLLECTION = "ingredient_nutrition";
const CATALOGUE_COLLECTION = "ingredients";

const BUSINESS_FIELDS = ["ref", "values", "source", "confidence"] as const;

// =============================================================================
// CONFIG
// =============================================================================

interface Options {
  dryRun: boolean;
  prune: boolean;
  allowRemote: boolean;
  url?: string;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    dryRun: false,
    prune: true,
    allowRemote: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--no-prune") options.prune = false;
    else if (arg === "--allow-remote") options.allowRemote = true;
    else if (arg === "--url") options.url = argv[++index];
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: bun run scripts_dev/nutrition/import.ts [--dry-run] [--no-prune] [--allow-remote] [--url URL]",
      );
      process.exit(0);
    } else {
      fail(`Option inconnue : ${arg}`);
    }
  }
  return options;
}

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const content = readFileSync(path, "utf-8");
  const env: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

let pbBaseUrl = "";
let pbToken = "";

function fail(message: string): never {
  console.error(`\nERREUR : ${message}\n`);
  process.exit(1);
}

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
    fail(`Auth superuser échouée (${res.status}) : ${await res.text()}`);
  }
  const data = (await res.json()) as { token: string };
  pbToken = data.token;
}

async function pbFetch(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${pbBaseUrl}${path}`, {
    ...init,
    headers: {
      ...(pbToken ? { Authorization: pbToken } : {}),
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `PB ${init.method ?? "GET"} ${path} → ${res.status} : ${text}`,
    );
  }
  return res.status === 204 ? null : res.json();
}

async function pbListAll<T>(collection: string, fields?: string): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const params = new URLSearchParams({
      page: String(page),
      perPage: "500",
    });
    if (fields) params.set("fields", fields);
    const data = await pbFetch(
      `/api/collections/${collection}/records?${params.toString()}`,
    );
    items.push(...((data.items ?? []) as T[]));
    totalPages = data.totalPages ?? 1;
    page++;
  } while (page <= totalPages);
  return items;
}

async function mapLimit<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const item = items[cursor++];
        await fn(item);
      }
    },
  );
  await Promise.all(workers);
}

// =============================================================================
// MAIN
// =============================================================================

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const env = readEnvFile(ENV_FILE);

  pbBaseUrl = (
    options.url ??
    process.env.PB_URL_OVERRIDE ??
    process.env.PB_URL ??
    env.PB_URL ??
    "http://127.0.0.1:8090"
  ).replace(/\/+$/, "");

  const localHosts = new Set(["127.0.0.1", "localhost", "::1"]);
  if (!localHosts.has(new URL(pbBaseUrl).hostname) && !options.allowRemote) {
    fail(
      `Cible non locale (${pbBaseUrl}). Refus par défaut ; utilise --allow-remote si c'est volontaire.`,
    );
  }

  const email = process.env.PB_ADMIN_EMAIL ?? env.PB_ADMIN_EMAIL;
  const password = process.env.PB_ADMIN_PASSWORD ?? env.PB_ADMIN_PASSWORD;
  if (!email || !password) {
    fail(
      "Identifiants superuser absents (PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD dans scripts_dev/.env.local ou l'environnement).",
    );
  }

  if (!existsSync(SEED_PATH)) fail(`Seed introuvable : ${SEED_PATH}`);
  const seed = JSON.parse(readFileSync(SEED_PATH, "utf-8")) as SeedRow[];
  if (!Array.isArray(seed) || seed.length === 0) {
    fail("Seed vide ou invalide — import annulé.");
  }

  const allowedSources = new Set(["ciqual", "off", "label", "manual"]);
  const allowedConfidence = new Set(["A", "B", "C"]);
  const seedByRef = new Map<string, SeedRow>();
  for (const row of seed) {
    if (!row.ref) fail(`Ligne sans ref : ${JSON.stringify(row)}`);
    if (seedByRef.has(row.ref)) fail(`Ref en double dans le seed : ${row.ref}`);
    if (!row.values || typeof row.values !== "object") {
      fail(`values absent pour ${row.ref}`);
    }
    if (!allowedSources.has(row.source)) {
      fail(`source invalide pour ${row.ref} : ${String(row.source)}`);
    }
    if (!allowedConfidence.has(row.confidence)) {
      fail(`confidence invalide pour ${row.ref} : ${String(row.confidence)}`);
    }
    seedByRef.set(row.ref, row);
  }

  console.log(`Cible      : ${pbBaseUrl}`);
  console.log(`Collection : ${COLLECTION}`);
  console.log(`Seed       : ${seed.length} lignes`);
  console.log(
    `Mode       : ${options.dryRun ? "dry-run (lecture seule)" : "écriture"}`,
  );
  console.log(`Prune      : ${options.prune ? "oui" : "non"}`);

  await pbAuth(email, password);

  let schema: any;
  try {
    schema = await pbFetch(`/api/collections/${COLLECTION}`);
  } catch (error) {
    fail(
      `Collection ${COLLECTION} inaccessible. Applique la migration 1795500000_create_ingredient_nutrition.js puis redémarre bun run dev:pb. Détail : ${(error as Error).message}`,
    );
  }
  const fieldNames = new Set<string>(
    ((schema.fields ?? []) as Array<{ name?: string }>)
      .map((field) => field.name)
      .filter((name): name is string => Boolean(name)),
  );
  const missingFields = BUSINESS_FIELDS.filter(
    (field) => !fieldNames.has(field),
  );
  if (missingFields.length > 0) {
    fail(
      `Schéma incomplet : ${missingFields.join(", ")}. Applique la migration puis redémarre bun run dev:pb.`,
    );
  }

  const catalogueRefs = await pbListAll<{ ref?: string }>(
    CATALOGUE_COLLECTION,
    "ref",
  ).then(
    (rows) =>
      new Set(
        rows
          .map((row) => row.ref)
          .filter(
            (ref): ref is string => typeof ref === "string" && ref !== "",
          ),
      ),
  );
  if (catalogueRefs.size === 0) {
    fail(
      `Catalogue ${CATALOGUE_COLLECTION} vide — importe d'abord les recettes/catalogue (phase C), puis les seeds.`,
    );
  }

  const { kept, skipped } = filterSeedByCatalogue(seed, catalogueRefs);
  if (skipped.length > 0) {
    const sample = skipped
      .slice(0, 5)
      .map((row) => row.ref)
      .join(", ");
    console.log(
      `Seed filtré : ${skipped.length} ligne(s) ignorée(s) — ref absente du catalogue (${sample}${skipped.length > 5 ? ", …" : ""})`,
    );
  }

  const existing = await pbListAll<ExistingNutritionRow>(COLLECTION);
  const plan = planImport(kept, existing, catalogueRefs, options.prune);
  const stale = options.prune ? plan.stale : [];
  const keptStale = options.prune ? 0 : plan.stale.length;

  console.log("");
  console.log(`À créer         : ${plan.creates.length}`);
  console.log(`À mettre à jour : ${plan.updates.length}`);
  console.log(`Inchangées      : ${plan.unchanged}`);
  console.log(
    `À supprimer     : ${stale.length}${keptStale > 0 ? ` (${keptStale} conservées par --no-prune)` : ""}`,
  );
  if (plan.outOfSeed.length > 0) {
    console.log(
      `Hors seed       : ${plan.outOfSeed.length} ligne(s) valide(s) au catalogue, conservée(s) (transfert de fusion)`,
    );
  }

  if (options.dryRun) {
    const sample = (refs: string[]) =>
      refs.slice(0, 5).join(", ") + (refs.length > 5 ? ", …" : "");
    if (plan.creates.length > 0) {
      console.log(
        `  créations : ${sample(plan.creates.map((row) => row.ref))}`,
      );
    }
    if (plan.updates.length > 0) {
      console.log(
        `  mises à jour : ${sample(plan.updates.map((entry) => entry.row.ref))}`,
      );
    }
    if (stale.length > 0) {
      console.log(`  suppressions : ${sample(stale.map((row) => row.ref))}`);
    }
    console.log("\nDry-run : aucune écriture effectuée.");
    return;
  }

  const failures: string[] = [];
  let created = 0;
  let updated = 0;
  let deleted = 0;

  await mapLimit(plan.creates, 8, async (row) => {
    try {
      await pbFetch(`/api/collections/${COLLECTION}/records`, {
        method: "POST",
        body: JSON.stringify(bodyOf(row)),
      });
      created++;
    } catch (error) {
      failures.push(`create ${row.ref} : ${(error as Error).message}`);
    }
  });

  await mapLimit(plan.updates, 8, async ({ row, id }) => {
    try {
      await pbFetch(`/api/collections/${COLLECTION}/records/${id}`, {
        method: "PATCH",
        body: JSON.stringify(bodyOf(row)),
      });
      updated++;
    } catch (error) {
      failures.push(`update ${row.ref} : ${(error as Error).message}`);
    }
  });

  await mapLimit(stale, 8, async (row) => {
    try {
      await pbFetch(`/api/collections/${COLLECTION}/records/${row.id}`, {
        method: "DELETE",
      });
      deleted++;
    } catch (error) {
      failures.push(`delete ${row.ref} : ${(error as Error).message}`);
    }
  });

  console.log("");
  console.log(
    `Écritures : ${created} créations, ${updated} mises à jour, ${deleted} suppressions, ${plan.unchanged} inchangées.`,
  );

  if (failures.length > 0) {
    for (const failure of failures.slice(0, 10)) console.error(`- ${failure}`);
    if (failures.length > 10) {
      console.error(`- … et ${failures.length - 10} autres échecs.`);
    }
    fail(`${failures.length} écriture(s) en échec.`);
  }

  const check = await pbFetch(
    `/api/collections/${COLLECTION}/records?perPage=1`,
  );
  console.log(`Collection : ${check.totalItems} lignes au total.`);

  if (check.totalItems !== plan.expected) {
    fail(
      `Écart après import : ${check.totalItems} lignes en base pour ${plan.expected} attendues.`,
    );
  }
}

await main();
