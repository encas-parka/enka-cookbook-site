/**
 * import.ts — projette le catalogue matériel versionné dans PocketBase.
 *
 * Source de vérité : `svelte-app/src/lib/constants/materiel-catalog.ts`
 * (`MATERIEL_CATALOG`, modèle main+variantes, ADR 0022). Ce script est la
 * seule voie d'écriture de la collection `materiel_catalog` (lecture
 * publique, écriture superuser/seed uniquement — patron
 * `ingredient_prices`).
 *
 * Usage :
 *   bun run scripts_dev/materiel-catalog/import.ts --dry-run
 *   bun run scripts_dev/materiel-catalog/import.ts
 *   bun run scripts_dev/materiel-catalog/import.ts --no-prune
 *   bun run scripts_dev/materiel-catalog/import.ts --allow-remote
 *   bun run scripts_dev/materiel-catalog/import.ts --url http://127.0.0.1:8090
 *
 * Rejouable et idempotent : upsert par `slug` (mains d'abord, puis les
 * variantes avec leur `ref` résolu en id PocketBase), suppression des
 * lignes mortes par défaut (variantes avant mains). Une seconde passe
 * n'écrit rien. Cible locale uniquement sauf `--allow-remote`.
 *
 * Ce script ne touche jamais aux inventaires existants (`materiel`,
 * `event_materiel`) : le backfill `catalogRef` est consigné en doc
 * future, jamais exécuté ici.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MATERIEL_CATALOG } from "../../svelte-app/src/lib/constants/materiel-catalog.ts";
import type { CatalogItem } from "../../svelte-app/src/lib/constants/materiel-catalog.ts";

const DIR = import.meta.dir;
const ENV_FILE = join(DIR, "..", ".env.local");
const COLLECTION = "materiel_catalog";

const REQUIRED_FIELDS = ["slug", "name", "type", "aliases", "ref"] as const;

export interface ExistingCatalogRow {
  id: string;
  slug: string;
  name: string;
  type: string;
  aliases?: unknown;
  ref?: string | null;
}

export interface SeedPlan {
  creates: CatalogItem[];
  updates: Array<{ item: CatalogItem; id: string }>;
  unchanged: number;
  /** Lignes PB absentes de la source, variantes d'abord (ordre de suppression sûr). */
  stale: ExistingCatalogRow[];
}

function normalizeAliases(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === "string");
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function sameAliases(a: readonly string[] | undefined, b: unknown): boolean {
  const left = [...(a ?? [])];
  const right = normalizeAliases(b);
  return left.length === right.length && left.every((v, i) => v === right[i]);
}

/**
 * Plan pur de projection source → base. `ref` n'est comparé que pour les
 * variantes dont le main existe déjà en base (id connu) ; sinon la
 * variante est créée/mise à jour en passe 2 avec le `ref` résolu.
 */
export function planSeed(
  source: readonly CatalogItem[],
  existing: readonly ExistingCatalogRow[],
  mainIdBySlug: ReadonlyMap<string, string>,
): SeedPlan {
  const existingBySlug = new Map(existing.map((row) => [row.slug, row]));
  const sourceSlugs = new Set(source.map((item) => item.slug));

  const creates: CatalogItem[] = [];
  const updates: Array<{ item: CatalogItem; id: string }> = [];
  let unchanged = 0;

  for (const item of source) {
    const current = existingBySlug.get(item.slug);
    if (!current) {
      creates.push(item);
      continue;
    }
    const refDiffers =
      item.ref !== null &&
      mainIdBySlug.has(item.ref) &&
      (current.ref ?? "") !== mainIdBySlug.get(item.ref);
    const staleRef = item.ref === null && Boolean(current.ref);
    if (
      current.name !== item.name ||
      current.type !== item.type ||
      !sameAliases(item.aliases, current.aliases) ||
      refDiffers ||
      staleRef
    ) {
      updates.push({ item, id: current.id });
    } else {
      unchanged++;
    }
  }

  const stale = existing
    .filter((row) => !sourceSlugs.has(row.slug))
    .sort((a, b) => {
      const aVariant = Boolean(a.ref) ? 0 : 1;
      const bVariant = Boolean(b.ref) ? 0 : 1;
      return aVariant - bVariant || a.slug.localeCompare(b.slug);
    });

  return { creates, updates, unchanged, stale };
}

// =============================================================================
// CONFIG / TRANSPORT (patron scripts_dev/prices/import.ts)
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
        "Usage: bun run scripts_dev/materiel-catalog/import.ts [--dry-run] [--no-prune] [--allow-remote] [--url URL]",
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

async function pbListAll(collection: string): Promise<any[]> {
  const items: any[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const params = new URLSearchParams({ page: String(page), perPage: "500" });
    const data = await pbFetch(
      `/api/collections/${collection}/records?${params.toString()}`,
    );
    items.push(...(data.items ?? []));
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
        await fn(items[cursor++]);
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

  // Source : intégrité vérifiée avant toute écriture.
  const slugs = new Set<string>();
  for (const item of MATERIEL_CATALOG) {
    if (slugs.has(item.slug))
      fail(`Slug en double dans la source : ${item.slug}`);
    slugs.add(item.slug);
  }
  for (const item of MATERIEL_CATALOG) {
    if (item.ref !== null && !slugs.has(item.ref)) {
      fail(`ref inconnu dans la source : ${item.slug} → ${item.ref}`);
    }
  }

  console.log(`Cible      : ${pbBaseUrl}`);
  console.log(`Collection : ${COLLECTION}`);
  console.log(
    `Source     : ${MATERIEL_CATALOG.length} entrées (materiel-catalog.ts)`,
  );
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
      `Collection ${COLLECTION} inaccessible. Applique la migration 1796920000 puis redémarre bun run dev:pb. Détail : ${(error as Error).message}`,
    );
  }
  const fieldNames = new Set<string>(
    ((schema.fields ?? []) as Array<{ name?: string }>)
      .map((field) => field.name)
      .filter((name): name is string => Boolean(name)),
  );
  const missingFields = REQUIRED_FIELDS.filter((f) => !fieldNames.has(f));
  if (missingFields.length > 0) {
    fail(
      `Schéma incomplet : ${missingFields.join(", ")}. Applique la migration 1796920000 puis redémarre bun run dev:pb.`,
    );
  }

  const existing = (await pbListAll(COLLECTION)) as ExistingCatalogRow[];
  const mainIdBySlug = new Map<string, string>(
    existing.filter((row) => !row.ref).map((row) => [row.slug, row.id]),
  );
  const plan = planSeed(MATERIEL_CATALOG, existing, mainIdBySlug);
  const stale = options.prune ? plan.stale : [];

  console.log("");
  console.log(`À créer    : ${plan.creates.length}`);
  console.log(`À mettre à jour : ${plan.updates.length}`);
  console.log(`Inchangées : ${plan.unchanged}`);
  console.log(
    `À supprimer : ${stale.length}${options.prune ? "" : ` (${plan.stale.length} conservées par --no-prune)`}`,
  );

  if (options.dryRun) {
    console.log("\nDry-run : aucune écriture effectuée.");
    return;
  }

  const idBySlug = new Map<string, string>(
    existing.map((row) => [row.slug, row.id]),
  );
  const failures: string[] = [];
  let created = 0;
  let updated = 0;
  let deleted = 0;

  const bodyOf = (item: CatalogItem, refId: string | null) => ({
    slug: item.slug,
    name: item.name,
    type: item.type,
    aliases: item.aliases ?? [],
    ref: refId ?? "",
  });

  const upsert = async (item: CatalogItem, id: string | undefined) => {
    const refId = item.ref ? (idBySlug.get(item.ref) ?? null) : null;
    if (item.ref && !refId) {
      throw new Error(`main "${item.ref}" sans id résolu pour "${item.slug}"`);
    }
    if (id) {
      await pbFetch(`/api/collections/${COLLECTION}/records/${id}`, {
        method: "PATCH",
        body: JSON.stringify(bodyOf(item, refId)),
      });
      updated++;
    } else {
      const record = await pbFetch(`/api/collections/${COLLECTION}/records`, {
        method: "POST",
        body: JSON.stringify(bodyOf(item, refId)),
      });
      idBySlug.set(item.slug, record.id);
      created++;
    }
  };

  // Passe 1 : mains et standalone (ref vide), pour que leurs ids existent.
  const mains = MATERIEL_CATALOG.filter((item) => item.ref === null);
  const variants = MATERIEL_CATALOG.filter((item) => item.ref !== null);
  const inPlan = (item: CatalogItem) =>
    plan.creates.includes(item) ||
    plan.updates.some((entry) => entry.item === item);
  const updateIdOf = (item: CatalogItem) =>
    plan.updates.find((entry) => entry.item === item)?.id;

  await mapLimit(mains.filter(inPlan), 8, async (item) => {
    try {
      await upsert(item, updateIdOf(item));
    } catch (error) {
      failures.push(`upsert main ${item.slug} : ${(error as Error).message}`);
    }
  });
  // Passe 2 : variantes, ref résolu sur les ids de la passe 1.
  await mapLimit(variants.filter(inPlan), 8, async (item) => {
    try {
      await upsert(item, updateIdOf(item));
    } catch (error) {
      failures.push(
        `upsert variante ${item.slug} : ${(error as Error).message}`,
      );
    }
  });
  await mapLimit(stale, 8, async (row) => {
    try {
      await pbFetch(`/api/collections/${COLLECTION}/records/${row.id}`, {
        method: "DELETE",
      });
      deleted++;
    } catch (error) {
      failures.push(`delete ${row.slug} : ${(error as Error).message}`);
    }
  });

  console.log("");
  console.log(
    `Écritures : ${created} créations, ${updated} mises à jour, ${deleted} suppressions, ${plan.unchanged} inchangées.`,
  );
  if (failures.length > 0) {
    for (const failure of failures.slice(0, 10)) console.error(`- ${failure}`);
    if (failures.length > 10)
      console.error(`- … et ${failures.length - 10} autres échecs.`);
    fail(`${failures.length} écriture(s) en échec.`);
  }

  const check = await pbFetch(
    `/api/collections/${COLLECTION}/records?perPage=1`,
  );
  const expected =
    MATERIEL_CATALOG.length + (options.prune ? 0 : plan.stale.length);
  console.log(`Collection : ${check.totalItems} lignes au total.`);
  if (check.totalItems !== expected) {
    fail(
      `Écart après import : ${check.totalItems} lignes en base pour ${expected} attendues.`,
    );
  }
}

if (import.meta.main) {
  await main();
}
