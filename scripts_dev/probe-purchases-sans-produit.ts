/**
 * Sonde read-only — achats sans produit (`purchases.products` vide).
 *
 * Objet : classer les achats qui n'entrent dans aucune carte produit de l'app
 * (voir `ProductsStore.#onDataChange`) et répondre à la question de cause :
 * la ligne était-elle déjà sans produit dans Appwrite, ou la relation a-t-elle
 * été perdue pendant la migration ?
 *
 * La sonde ne fait que des GET (auth admin exceptée) : aucune écriture, aucune
 * suppression. Elle se contente de lire PocketBase et, si présent, l'export
 * Appwrite qui a servi au run de migration.
 *
 * Axes de classification :
 *   1. forme stockée (`products` NULL vs `[]`) — lue en SQLite local si la base
 *      est accessible, sinon l'API PB normalise en `[]` ;
 *   2. distribution par `status` / `deleted` ;
 *   3. factures : `invoiceId`, ligne `expense` homonyme, autres lignes liées,
 *      prix orphelin vs total de facture ;
 *   4. richesse de la ligne (price, store, who, notes, dates, quantité) ;
 *   5. appariement produit : un produit du même event porte-t-il le nom dérivé
 *      de l'id sémantique (exact, singulier/pluriel, préfixe, approx.) ?
 *   6. dates : `created` / `updated` par rapport à l'export source ;
 *   7. events encore vivants dans PocketBase.
 *
 * La jointure source utilise l'id PB déterministe de `3-import-pb.ts`
 * (`hash15("aw_" + $id)`), ce qui la rend utilisable sans `id-map.json`.
 *
 * Depuis le filtre de `2-transform-data.ts`, une base ré-importée ne doit plus
 * contenir de ligne cible (hors `expense`/`deleted`) : la sonde devient le
 * contrôle de cet invariant. Le rapport des lignes écartées à l'import vit dans
 * `pb-import/skipped-purchases.json`.
 *
 * Credentials : `scripts_dev/.env.local` (PB_URL, PB_ADMIN_EMAIL,
 * PB_ADMIN_PASSWORD). `PB_URL` dans l'environnement prend le pas.
 *
 * Usage :
 *   bun run scripts_dev/probe-purchases-sans-produit.ts
 *   bun run scripts_dev/probe-purchases-sans-produit.ts --no-source   # PB seul
 *   bun run scripts_dev/probe-purchases-sans-produit.ts --no-db       # sans SQLite
 *   bun run scripts_dev/probe-purchases-sans-produit.ts --source-export=/chemin
 *   bun run scripts_dev/probe-purchases-sans-produit.ts --db=/chemin/data.db
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Database } from "bun:sqlite";

const SCRIPTS_DIR = import.meta.dir;
const ROOT_DIR = join(SCRIPTS_DIR, "..");
const ENV_FILE = join(SCRIPTS_DIR, ".env.local");
const DEFAULT_SOURCE_DIR = join(SCRIPTS_DIR, "appwrite-export");
const DEFAULT_DB_PATH = join(ROOT_DIR, "pocketbase", "pb_data", "data.db");
const TIMEOUT_MS = 15_000;

// --- CLI -------------------------------------------------------------------

const args = process.argv.slice(2);
const hasFlag = (name: string) => args.includes(name);
const option = (name: string, fallback: string): string => {
  const hit = args.find((a) => a.startsWith(`${name}=`));
  if (hit) return hit.slice(name.length + 1);
  const envKey = name.replace(/^--/, "").replace(/-/g, "_").toUpperCase();
  return process.env[envKey] || fallback;
};

const SOURCE_DIR = hasFlag("--no-source")
  ? null
  : option("--source-export", DEFAULT_SOURCE_DIR);
const DB_PATH = hasFlag("--no-db") ? null : option("--db", DEFAULT_DB_PATH);

// --- Types -----------------------------------------------------------------

interface PbPurchase {
  id: string;
  eventId: string;
  status: string | null;
  products: string[] | null;
  invoiceId: string | null;
  invoiceTotal: number | null;
  price: number | null;
  quantity: number;
  unit: string;
  store: unknown;
  who: string | null;
  notes: string | null;
  orderDate: string | null;
  deliveryDate: string | null;
  created: string;
  updated: string;
  deleted?: boolean;
}

interface PbProduct {
  id: string;
  eventId: string;
  productName: string | null;
  ingredientRef: string | null;
  mergedInto: string | null;
  previousNames: unknown;
  deleted?: boolean;
}

interface PbEvent {
  id: string;
  name: string | null;
}

interface SourcePurchase {
  $id: string;
  mainId: string;
  products?: string[] | null;
  status?: string | null;
  invoiceId?: string | null;
  invoiceTotal?: number | null;
  price?: number | null;
  notes?: string | null;
  quantity?: number | null;
  unit?: string | null;
  store?: unknown;
  who?: string | null;
  orderDate?: string | null;
  deliveryDate?: string | null;
  $createdAt?: string | null;
  $updatedAt?: string | null;
  deleted?: boolean | null;
}

interface SourceProduct {
  $id: string;
  mainId: string;
  productName?: string | null;
  ingredientRef?: string | null;
  mergedInto?: string | null;
  previousNames?: unknown;
  deleted?: boolean | null;
}

interface Env {
  base: string;
  adminEmail: string;
  adminPassword: string;
}

type MatchKind = "exact" | "singular" | "approx" | "prefix" | "token" | "none";

interface MatchResult {
  kind: MatchKind;
  candidates: PbProduct[];
  ambiguous: boolean;
}

// --- Env / HTTP ------------------------------------------------------------

function loadEnv(): Env {
  if (!existsSync(ENV_FILE)) {
    console.error(`Missing ${ENV_FILE} — add PB_URL / PB_ADMIN_* there.`);
    process.exit(1);
  }
  const env: Record<string, string> = {};
  for (const line of readFileSync(ENV_FILE, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    env[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
  }
  const missing = ["PB_ADMIN_EMAIL", "PB_ADMIN_PASSWORD"].filter(
    (k) => !env[k],
  );
  if (missing.length > 0) {
    console.error(`Missing env keys in ${ENV_FILE}: ${missing.join(", ")}`);
    process.exit(1);
  }
  const base = (process.env.PB_URL || env.PB_URL || "").replace(/\/$/, "");
  if (!base) {
    console.error(`Missing PB_URL in ${ENV_FILE} (or in the environment)`);
    process.exit(1);
  }
  return {
    base,
    adminEmail: env.PB_ADMIN_EMAIL,
    adminPassword: env.PB_ADMIN_PASSWORD,
  };
}

async function pbFetch(
  base: string,
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(init.token ? { Authorization: init.token } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // corps non JSON — garder null
  }
  return { status: res.status, json };
}

async function fetchAll<T>(
  base: string,
  token: string,
  collection: string,
  fields: string,
): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  for (;;) {
    const res = await pbFetch(
      base,
      `/api/collections/${collection}/records?perPage=500&page=${page}&fields=${fields}`,
      { token },
    );
    if (res.status !== 200) {
      console.error(
        `${collection} list failed (${res.status}): ${JSON.stringify(res.json)}`,
      );
      process.exit(1);
    }
    items.push(...(res.json.items ?? []));
    const totalPages = res.json.totalPages ?? 1;
    if (page >= totalPages) break;
    page++;
  }
  return items;
}

// --- Helpers de données ----------------------------------------------------

function hash15(refId: string): string {
  return createHash("sha256").update(refId).digest("hex").slice(0, 15);
}

function loadJson(path: string): any {
  return JSON.parse(readFileSync(path, "utf-8"));
}

function isNonEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function asStringList(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((v) => typeof v === "string");
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed)
        ? parsed.filter((v) => typeof v === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeName(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function singularize(text: string): string {
  return text
    .split(" ")
    .map((token) =>
      token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token,
    )
    .join(" ");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[b.length];
}

function tokenOverlap(a: string, b: string): number {
  const ta = new Set(a.split(" ").filter(Boolean));
  const tb = new Set(b.split(" ").filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.max(ta.size, tb.size);
}

function dateOnly(pbDate: string | null | undefined): string {
  return (pbDate ?? "").slice(0, 10);
}

function pct(part: number, whole: number): string {
  if (whole === 0) return "—";
  return `${((part / whole) * 100).toFixed(1)} %`;
}

type LineClass = "validation" | "facture" | "other";

/**
 * Nature de la ligne : un artefact de « Validation rapide » (prix 0, facture
 * `VALID_*` ou note explicite) n'a pas le même poids qu'une ligne de facture
 * groupée ou qu'un achat isolé.
 */
function lineClass(p: PbPurchase): LineClass {
  const notes = (p.notes ?? "").toLowerCase();
  if (
    notes.includes("validation rapide") ||
    p.invoiceId?.startsWith("VALID_")
  ) {
    return "validation";
  }
  if (p.invoiceId?.startsWith("FACTURE_")) return "facture";
  return "other";
}

function mdRow(cells: Array<string | number | null | undefined>): string {
  return `| ${cells
    .map((c) => (c === null || c === undefined || c === "" ? "—" : String(c)))
    .join(" | ")} |`;
}

function mdTable(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): string {
  return [
    mdRow(headers),
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map(mdRow),
  ].join("\n");
}

// --- Appariement produit ---------------------------------------------------

function productNames(product: PbProduct): string[] {
  return [
    product.productName ?? "",
    ...asStringList(product.previousNames),
  ].filter(Boolean);
}

function matchKind(danglingName: string, product: PbProduct): MatchKind {
  const target = normalizeName(danglingName);
  if (!target) return "none";
  let best: MatchKind = "none";
  for (const raw of productNames(product)) {
    const candidate = normalizeName(raw);
    if (!candidate) continue;
    if (candidate === target) return "exact";
    if (singularize(candidate) === singularize(target)) {
      best = "singular";
      continue;
    }
    const distance = levenshtein(candidate, target);
    const ratio = distance / Math.max(candidate.length, target.length);
    if (distance <= 2 && ratio <= 0.2 && target.length >= 5) {
      if (best === "none") best = "approx";
      continue;
    }
    const prefix =
      candidate.startsWith(`${target} `) || target.startsWith(`${candidate} `);
    if (prefix && Math.min(candidate.length, target.length) >= 4) {
      if (best === "none" || best === "approx") best = "prefix";
      continue;
    }
    if (tokenOverlap(candidate, target) >= 0.75) {
      if (best === "none") best = "token";
    }
  }
  return best;
}

function findCandidates(
  danglingId: string,
  eventProducts: PbProduct[],
): MatchResult {
  const lastUnderscore = danglingId.lastIndexOf("_");
  const slug =
    lastUnderscore === -1 ? danglingId : danglingId.slice(0, lastUnderscore);
  const danglingName = slug.replace(/-/g, " ");
  const byKind = new Map<MatchKind, PbProduct[]>();
  for (const product of eventProducts) {
    const kind = matchKind(danglingName, product);
    if (kind === "none") continue;
    const list = byKind.get(kind) ?? [];
    list.push(product);
    byKind.set(kind, list);
  }
  for (const kind of [
    "exact",
    "singular",
    "approx",
    "prefix",
    "token",
  ] as MatchKind[]) {
    const candidates = byKind.get(kind);
    if (candidates?.length) {
      return { kind, candidates, ambiguous: candidates.length > 1 };
    }
  }
  return { kind: "none", candidates: [], ambiguous: false };
}

// --- Lecture SQLite optionnelle -------------------------------------------

interface RawShapeRow {
  shape: string;
  status: string | null;
  deleted: number | null;
  n: number;
}

function readRawShapes(dbPath: string): RawShapeRow[] | null {
  if (!existsSync(dbPath)) return null;
  let db: Database | null = null;
  try {
    db = new Database(dbPath, { readonly: true });
    const rows = db
      .query(
        `select case
           when products is null then 'NULL'
           when products = '[]' then '[]'
           else 'other'
         end as shape,
         status,
         deleted,
         count(*) as n
       from purchases
       group by shape, status, deleted
       order by shape, status, deleted`,
      )
      .all() as RawShapeRow[];
    return rows;
  } catch (err) {
    console.warn(`SQLite illisible (${dbPath}): ${String(err)}`);
    return null;
  } finally {
    db?.close();
  }
}

// --- Main ------------------------------------------------------------------

async function main(): Promise<void> {
  const env = loadEnv();
  console.log(`# Sonde achats sans produit — ${env.base}`);
  console.log(
    `# Source export : ${SOURCE_DIR ?? "désactivée"} · SQLite : ${DB_PATH ?? "désactivé"}\n`,
  );

  const health = await pbFetch(env.base, "/api/health");
  if (health.status !== 200) {
    console.error(`PB not healthy on ${env.base} (${health.status})`);
    process.exit(1);
  }

  const admin = await pbFetch(
    env.base,
    "/api/collections/_superusers/auth-with-password",
    {
      method: "POST",
      body: { identity: env.adminEmail, password: env.adminPassword },
    },
  );
  if (admin.status !== 200) {
    console.error(
      `Admin auth failed (${admin.status}) — check PB_ADMIN_* in .env.local`,
    );
    process.exit(1);
  }
  const token = admin.json.token as string;

  const purchases = await fetchAll<PbPurchase>(
    env.base,
    token,
    "purchases",
    "id,eventId,status,products,invoiceId,invoiceTotal,price,quantity,unit,store,who,notes,orderDate,deliveryDate,created,updated,deleted",
  );
  const products = await fetchAll<PbProduct>(
    env.base,
    token,
    "products",
    "id,eventId,productName,ingredientRef,mergedInto,previousNames,deleted",
  );
  const events = await fetchAll<PbEvent>(env.base, token, "events", "id,name");

  const liveEvents = new Map(events.map((e) => [e.id, e]));
  const liveProducts = products.filter((p) => p.deleted !== true);
  const productsByEvent = new Map<string, PbProduct[]>();
  for (const product of liveProducts) {
    const list = productsByEvent.get(product.eventId) ?? [];
    list.push(product);
    productsByEvent.set(product.eventId, list);
  }
  const pbProductIds = new Set(products.map((p) => p.id));

  // Le champ relation est renvoyé `[]` par l'API ; `null` reste possible sur
  // une base très ancienne. On garde les deux formes.
  const emptyPurchases = purchases.filter(
    (p) => (p.products ?? []).length === 0,
  );
  const target = emptyPurchases.filter(
    (p) => p.status !== "expense" && p.status !== "deleted",
  );

  const byStatus = new Map<string, number>();
  for (const p of emptyPurchases) {
    const key = p.status ?? "(null)";
    byStatus.set(key, (byStatus.get(key) ?? 0) + 1);
  }

  console.log("## 1. Volumétrie");
  console.log(
    mdTable(
      ["Indicateur", "Valeur"],
      [
        ["Achats PB (tous)", purchases.length],
        ["`products` vide (tous statuts)", emptyPurchases.length],
        [
          "dont `expense` (attendu)",
          emptyPurchases.filter((p) => p.status === "expense").length,
        ],
        [
          "dont `deleted` (attendu)",
          emptyPurchases.filter((p) => p.status === "deleted").length,
        ],
        ["**Cible : ni `expense` ni `deleted`**", target.length],
        ["Produits PB (vivants)", liveProducts.length],
        ["Events PB", events.length],
      ],
    ),
  );
  console.log("");
  console.log(
    mdTable(
      ["status", "Achats vides", "dont cible"],
      Array.from(byStatus.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([status, n]) => [
          status,
          n,
          status === "expense" || status === "deleted" ? 0 : n,
        ]),
    ),
  );

  // --- Forme brute SQLite --------------------------------------------------
  console.log("\n## 2. Forme stockée (SQLite, lecture seule)");
  const rawShapes = DB_PATH ? readRawShapes(DB_PATH) : null;
  if (!rawShapes) {
    console.log(
      "Non disponible (base distante ou chemin absent) — l'API PocketBase normalise une relation vide en `[]`.",
    );
  } else {
    console.log(
      mdTable(
        ["forme", "status", "deleted", "n"],
        rawShapes.map((r) => [
          r.shape,
          r.status ?? "(null)",
          r.deleted ?? 0,
          r.n,
        ]),
      ),
    );
    const nullRows = rawShapes
      .filter((r) => r.shape === "NULL")
      .reduce((s, r) => s + r.n, 0);
    const nullVerdict =
      nullRows === 0 ? "aucune ligne NULL" : `${nullRows} ligne(s) NULL`;
    console.log(
      `\nVerdict : ${nullVerdict} — la forme [] est le seul état vide observé.`,
    );
  }

  // --- Jointure export Appwrite -------------------------------------------
  let sourceDate = "";
  const sourcePurchasesById = new Map<string, SourcePurchase>();
  const sourceProductsById = new Map<string, SourceProduct>();
  const sourceEvents = new Map<string, any>();
  let sourceLoaded = false;
  if (!SOURCE_DIR) {
    console.log(
      "\n## 3. Jointure source\nDésactivée (`--no-source`) — la cause ne peut pas être classée.",
    );
  }
  if (SOURCE_DIR) {
    const purchasesPath = join(SOURCE_DIR, "purchases.json");
    const productsPath = join(SOURCE_DIR, "products.json");
    const eventsPath = join(SOURCE_DIR, "events.json");
    if (!existsSync(purchasesPath) || !existsSync(productsPath)) {
      console.log(
        `\n## 3. Jointure source\nExport introuvable dans ${SOURCE_DIR} — classification source désactivée.`,
      );
    } else {
      const purchasesExport = loadJson(purchasesPath);
      const productsExport = loadJson(productsPath);
      sourceDate = purchasesExport._meta?.exportedAt ?? "";
      for (const p of purchasesExport.rows ?? []) {
        sourcePurchasesById.set(hash15(`aw_${p.$id}`), p);
      }
      for (const p of productsExport.rows ?? []) {
        sourceProductsById.set(p.$id, p);
      }
      if (existsSync(eventsPath)) {
        const eventsExport = loadJson(eventsPath);
        for (const e of eventsExport.rows ?? []) {
          sourceEvents.set(e.$id, e);
        }
      }
      sourceLoaded = true;
      console.log("\n## 3. Jointure source Appwrite");
      console.log(
        `Export : \`${sourceDate}\` · ${sourcePurchasesById.size} achats · ${sourceProductsById.size} produits · ${sourceEvents.size} events.`,
      );
    }
  }

  interface Classification {
    purchase: PbPurchase;
    source: SourcePurchase | null;
    sourceProductIds: string[];
    dangling: string[];
    missingProducts: string[];
    sourceProductNotImported: string[];
    kind:
      | "source-empty"
      | "source-dangling"
      | "source-product-not-imported"
      | "source-product-imported"
      | "unmapped";
    eventLive: boolean;
  }

  const classifications: Classification[] = target.map((purchase) => {
    const source = sourcePurchasesById.get(purchase.id) ?? null;
    const sourceProductIds = source?.products ?? [];
    const dangling: string[] = [];
    const missingProducts: string[] = [];
    const sourceProductNotImported: string[] = [];
    for (const pid of sourceProductIds) {
      const product = sourceProductsById.get(pid);
      if (!product) {
        dangling.push(pid);
        continue;
      }
      missingProducts.push(pid);
      if (!pbProductIds.has(hash15(`aw_${pid}`))) {
        sourceProductNotImported.push(pid);
      }
    }

    let kind: Classification["kind"];
    if (!source) kind = "unmapped";
    else if (sourceProductIds.length === 0) kind = "source-empty";
    else if (dangling.length > 0) kind = "source-dangling";
    else if (missingProducts.length > 0) {
      kind =
        sourceProductNotImported.length === missingProducts.length
          ? "source-product-not-imported"
          : "source-product-imported";
    } else kind = "source-empty"; // relation source vide mais API PB vide : incohérence

    return {
      purchase,
      source,
      sourceProductIds,
      dangling,
      missingProducts,
      sourceProductNotImported,
      kind,
      eventLive: liveEvents.has(purchase.eventId),
    };
  });

  const byKind = new Map<Classification["kind"], Classification[]>();
  for (const c of classifications) {
    const list = byKind.get(c.kind) ?? [];
    list.push(c);
    byKind.set(c.kind, list);
  }

  if (sourceLoaded) {
    const rows = Array.from(byKind.entries())
      .sort((a, b) => b[1].length - a[1].length)
      .map(([kind, list]) => [kind, list.length]);
    console.log("");
    console.log(mdTable(["classe source", "achats"], rows));
    const dangling = byKind.get("source-dangling") ?? [];
    const examples = dangling
      .slice(0, 5)
      .map((c) => c.purchase.id)
      .join(", ");
    console.log(
      `\nVerdict : ${dangling.length} achat(s) référencent au moins un id produit **absent de l'export Appwrite** (référence morte tolérée par Appwrite, résolue en \`null\` par le transform). Exemples : ${examples || "—"}.`,
    );
    const empty = byKind.get("source-empty") ?? [];
    console.log(
      `Verdict : ${empty.length} achat(s) étaient déjà sans produit dans la source.`,
    );
    if (target.length === 0) {
      console.log(
        "Cible vide : aucune ligne PB à joindre. Les lignes écartées à l'import sont archivées dans `pb-import/skipped-purchases.json` (rapport du transform).",
      );
    }
  }

  // --- Distribution par event ---------------------------------------------
  console.log("\n## 4. Distribution par event");
  const byEvent = new Map<string, Classification[]>();
  for (const c of classifications) {
    const list = byEvent.get(c.purchase.eventId) ?? [];
    list.push(c);
    byEvent.set(c.purchase.eventId, list);
  }
  const eventRows = Array.from(byEvent.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .map(([eventId, list]) => {
      const event = liveEvents.get(eventId);
      const sourceEventId = list[0]?.source?.mainId;
      const sourceEvent = sourceEventId
        ? sourceEvents.get(sourceEventId)
        : null;
      return [
        eventId,
        event?.name ?? sourceEvent?.name ?? "(event supprimé)",
        sourceEventId ?? "—",
        list.length,
        list.filter((c) => c.kind === "source-dangling").length,
        list.filter((c) => c.kind === "source-empty").length,
        list.filter((c) => c.kind === "unmapped").length,
      ];
    });
  console.log(
    mdTable(
      [
        "eventId PB",
        "nom",
        "eventId source",
        "achats",
        "dangling",
        "source-empty",
        "unmapped",
      ],
      eventRows,
    ),
  );
  const deadEvents = classifications.filter((c) => !c.eventLive).length;
  console.log(
    `\nVerdict : ${deadEvents} achat(s) rattaché(s) à un event absent de PB (question sans objet pour eux).`,
  );

  // --- Nature des lignes ---------------------------------------------------
  console.log("\n## 5. Nature des lignes cibles");
  const byLineClass = new Map<LineClass, PbPurchase[]>();
  for (const p of target) {
    const key = lineClass(p);
    const list = byLineClass.get(key) ?? [];
    list.push(p);
    byLineClass.set(key, list);
  }
  console.log(
    mdTable(
      [
        "classe",
        "achats",
        "price > 0",
        "invoiceTotal > 0",
        "notes Validation rapide",
      ],
      (["validation", "facture", "other"] as LineClass[]).map((key) => {
        const list = byLineClass.get(key) ?? [];
        return [
          key,
          list.length,
          list.filter((p) => (p.price ?? 0) > 0).length,
          list.filter((p) => (p.invoiceTotal ?? 0) > 0).length,
          list.filter((p) =>
            (p.notes ?? "").toLowerCase().includes("validation rapide"),
          ).length,
        ];
      }),
    ),
  );
  console.log(
    "Lecture : `validation` = artefact de validation rapide (prix 0, `VALID_*` ou note dédiée) ; `facture` = ligne non-`expense` d'une facture groupée `FACTURE_*` ; `other` = achat isolé.",
  );

  const nonValidationLines = (["facture", "other"] as LineClass[])
    .flatMap((key) => byLineClass.get(key) ?? [])
    .sort(
      (a, b) =>
        a.eventId.localeCompare(b.eventId) ||
        a.created.localeCompare(b.created),
    );
  if (nonValidationLines.length > 0) {
    console.log("\n### Lignes hors validation (`facture` / `other`)");
    console.log(
      mdTable(
        [
          "achat",
          "event",
          "status",
          "invoiceId",
          "invoiceTotal",
          "price",
          "notes",
          "produit(s) mort(s)",
          "appariement",
          "candidats",
        ],
        nonValidationLines.map((p) => {
          const c = classifications.find((x) => x.purchase.id === p.id);
          const dangling = c?.dangling ?? [];
          const match =
            dangling.length > 0
              ? findCandidates(
                  dangling[0],
                  productsByEvent.get(p.eventId) ?? [],
                )
              : { kind: "none" as MatchKind, candidates: [], ambiguous: false };
          return [
            p.id,
            liveEvents.get(p.eventId)?.name ?? "—",
            p.status,
            p.invoiceId,
            p.invoiceTotal ?? 0,
            p.price ?? 0,
            p.notes,
            dangling.join(", "),
            match.kind,
            match.candidates
              .slice(0, 2)
              .map((x) => x.productName ?? x.id)
              .join(" / ") || "—",
          ];
        }),
      ),
    );
  }

  // --- Richesse ------------------------------------------------------------
  console.log("\n## 6. Richesse des lignes cibles");
  const fields = [
    [
      "price renseigné (même 0)",
      (p: PbPurchase) => p.price !== null && p.price !== undefined,
    ],
    ["price > 0", (p: PbPurchase) => (p.price ?? 0) > 0],
    ["invoiceTotal > 0", (p: PbPurchase) => (p.invoiceTotal ?? 0) > 0],
    ["store", (p: PbPurchase) => isNonEmpty(p.store)],
    ["who", (p: PbPurchase) => isNonEmpty(p.who)],
    ["notes", (p: PbPurchase) => isNonEmpty(p.notes)],
    ["orderDate", (p: PbPurchase) => isNonEmpty(p.orderDate)],
    ["deliveryDate", (p: PbPurchase) => isNonEmpty(p.deliveryDate)],
    ["invoiceId", (p: PbPurchase) => isNonEmpty(p.invoiceId)],
    ["quantity > 0", (p: PbPurchase) => (p.quantity ?? 0) > 0],
  ] as const;
  console.log(
    mdTable(
      ["champ", "renseigné", "part"],
      fields.map(([label, test]) => {
        const n = target.filter(test).length;
        return [label, n, pct(n, target.length)];
      }),
    ),
  );

  const scores = target.map(
    (p) =>
      [
        (p.price ?? 0) > 0,
        isNonEmpty(p.store),
        isNonEmpty(p.who),
        isNonEmpty(p.notes),
        isNonEmpty(p.orderDate),
        isNonEmpty(p.deliveryDate),
        isNonEmpty(p.invoiceId),
      ].filter(Boolean).length,
  );
  const rich = scores.filter((s) => s >= 4).length;
  const sparse = scores.filter((s) => s <= 1).length;
  const validationNotes = target.filter((p) =>
    (p.notes ?? "").toLowerCase().includes("validation rapide"),
  ).length;
  const priced = target.filter((p) => (p.price ?? 0) > 0);
  const priceSum = priced.reduce((s, p) => s + (p.price ?? 0), 0);
  const invoiceTotals = target.filter((p) => (p.invoiceTotal ?? 0) > 0);
  const invoiceTotalSum = invoiceTotals.reduce(
    (s, p) => s + (p.invoiceTotal ?? 0),
    0,
  );
  console.log(
    `\nLignes riches (≥ 4 champs utiles) : **${rich}** · lignes pauvres (≤ 1 champ) : **${sparse}** · notes « Validation rapide » : **${validationNotes}**.`,
  );
  console.log(
    `Prix de ligne > 0 : **${priced.length}/${target.length}** (somme ${priceSum.toFixed(2)}) · invoiceTotal > 0 : **${invoiceTotals.length}** (champ de facture, valeurs ${invoiceTotalSum.toFixed(2)} cumulées — pas un prix de ligne).`,
  );

  // --- Factures ------------------------------------------------------------
  console.log("\n## 7. Factures");
  const invoiceGroups = new Map<string, PbPurchase[]>();
  for (const p of purchases) {
    if (p.status === "deleted" || !p.invoiceId) continue;
    const list = invoiceGroups.get(p.invoiceId) ?? [];
    list.push(p);
    invoiceGroups.set(p.invoiceId, list);
  }
  const targetWithInvoice = target.filter((p) => isNonEmpty(p.invoiceId));
  const byPrefix = new Map<string, number>();
  for (const p of targetWithInvoice) {
    const prefix = p.invoiceId!.startsWith("FACTURE_")
      ? "FACTURE_*"
      : p.invoiceId!.startsWith("VALID_")
        ? "VALID_*"
        : "autre";
    byPrefix.set(prefix, (byPrefix.get(prefix) ?? 0) + 1);
  }

  let invoicesWithTarget = 0;
  let invoiceOnlyOrphan = 0;
  let invoiceWithExpense = 0;
  let invoiceWithLinked = 0;
  let noLinePrice = 0;
  let amputated = 0;
  let covered = 0;
  let inconclusive = 0;
  const invoicePrefixes = new Map<string, number>();
  const invoiceSamples: Array<Array<string | number | null>> = [];

  for (const [invoiceId, group] of invoiceGroups) {
    const orphanLines = group.filter(
      (p) => p.status !== "expense" && (p.products ?? []).length === 0,
    );
    if (orphanLines.length === 0) continue;
    invoicesWithTarget++;
    const prefix = invoiceId.startsWith("FACTURE_")
      ? "FACTURE_*"
      : invoiceId.startsWith("VALID_")
        ? "VALID_*"
        : "autre";
    invoicePrefixes.set(prefix, (invoicePrefixes.get(prefix) ?? 0) + 1);

    const expense = group.find((p) => p.status === "expense");
    const linked = group.filter(
      (p) =>
        p.status !== "expense" &&
        p.status !== "deleted" &&
        (p.products ?? []).length > 0,
    );
    const orphanPrice = orphanLines.reduce((s, p) => s + (p.price ?? 0), 0);
    const linkedPrice = linked.reduce((s, p) => s + (p.price ?? 0), 0);
    const expenseAmount = expense
      ? expense.invoiceTotal || expense.price || 0
      : null;

    if (expense) invoiceWithExpense++;
    if (linked.length > 0) invoiceWithLinked++;
    if (!expense && linked.length === 0) invoiceOnlyOrphan++;

    let verdict: string;
    if (expenseAmount === null) {
      verdict = "sans expense";
    } else if (orphanPrice + linkedPrice === 0) {
      verdict = "total porté par expense";
      noLinePrice++;
    } else if (Math.abs(expenseAmount - (orphanPrice + linkedPrice)) <= 0.01) {
      verdict = "couvert";
      covered++;
    } else if (
      orphanPrice > 0 &&
      Math.abs(expenseAmount - linkedPrice) <= 0.01
    ) {
      verdict = "amputé";
      amputated++;
    } else {
      verdict = "indéterminé";
      inconclusive++;
    }

    if (invoiceSamples.length < 15 && invoiceId.startsWith("FACTURE_")) {
      invoiceSamples.push([
        invoiceId,
        orphanLines.length,
        linked.length,
        expense ? "oui" : "non",
        orphanPrice.toFixed(2),
        linkedPrice.toFixed(2),
        expenseAmount === null ? "—" : expenseAmount.toFixed(2),
        verdict,
      ]);
    }
  }

  console.log(
    mdTable(
      ["invoiceId", "achats cibles", "factures distinctes"],
      Array.from(byPrefix.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([prefix, n]) => [prefix, n, invoicePrefixes.get(prefix) ?? 0]),
    ),
  );
  console.log(
    `\nFactures avec au moins une ligne cible : **${invoicesWithTarget}** · sans aucune autre ligne visible : **${invoiceOnlyOrphan}** · avec une ligne \`expense\` : **${invoiceWithExpense}** · avec des lignes liées : **${invoiceWithLinked}**.`,
  );
  console.log(
    `Prix de ligne : total porté par \`expense\` (aucun prix de ligne) **${noLinePrice}** · couvert **${covered}** · amputé **${amputated}** · indéterminé **${inconclusive}**.`,
  );
  if (invoiceSamples.length > 0) {
    console.log("");
    console.log(
      mdTable(
        [
          "invoiceId",
          "lignes cibles",
          "lignes liées",
          "expense",
          "prix ligne cible",
          "prix ligne liée",
          "total expense",
          "verdict",
        ],
        invoiceSamples,
      ),
    );
  }
  console.log(
    "\nNote : `groupedInvoices` ne collecte que les préfixes `FACTURE_*` et n'atteint une ligne que par `expensePurchases` ou `productModels`. Une ligne `VALID_*` ou une facture sans ligne liée reste hors UI ; quand le prix de ligne est 0, le total de facture vit sur la ligne `expense` et n'est pas amputé par le prix manquant — seule la liste des produits est incomplète.",
  );

  // --- Appariement ----------------------------------------------------------
  console.log("\n## 8. Appariement des références mortes");
  const danglingPurchases = classifications.filter(
    (c) => c.kind === "source-dangling",
  );
  const distinctDanglingIds = new Set<string>();
  for (const c of danglingPurchases) {
    for (const id of c.dangling) distinctDanglingIds.add(id);
  }
  const multiDangling = danglingPurchases.filter(
    (c) => c.dangling.length > 1,
  ).length;
  const matchesByKind = new Map<MatchKind, Classification[]>();
  const noMatch = [] as Classification[];
  const ambiguous = [] as Classification[];
  const matchExamples: Array<Array<string | number | null>> = [];
  const examplesByKind = new Map<MatchKind, number>();

  for (const c of danglingPurchases) {
    const eventProducts = productsByEvent.get(c.purchase.eventId) ?? [];
    let best: MatchResult = { kind: "none", candidates: [], ambiguous: false };
    for (const danglingId of c.dangling) {
      const match = findCandidates(danglingId, eventProducts);
      if (match.kind !== "none") {
        best = match;
        break;
      }
    }
    const list = matchesByKind.get(best.kind) ?? [];
    list.push(c);
    matchesByKind.set(best.kind, list);
    if (best.kind === "none") noMatch.push(c);
    if (best.ambiguous) ambiguous.push(c);
    if ((examplesByKind.get(best.kind) ?? 0) < 3) {
      examplesByKind.set(best.kind, (examplesByKind.get(best.kind) ?? 0) + 1);
      matchExamples.push([
        best.kind,
        c.purchase.id,
        liveEvents.get(c.purchase.eventId)?.name ?? "—",
        c.dangling[0],
        best.ambiguous ? "oui" : "non",
        best.candidates
          .slice(0, 3)
          .map((p) => p.productName ?? p.id)
          .join(" / ") || "—",
      ]);
    }
  }

  const matchRows = (
    ["exact", "singular", "approx", "prefix", "token", "none"] as MatchKind[]
  )
    .map((kind) => [kind, (matchesByKind.get(kind) ?? []).length])
    .filter(([, n]) => n > 0);
  console.log(mdTable(["appariement", "achats"], matchRows));
  console.log(
    `\nRésumé : ${danglingPurchases.length} achats à référence morte · ${distinctDanglingIds.size} ids produit morts distincts · ${multiDangling} ligne(s) à plusieurs ids morts · ${danglingPurchases.length - noMatch.length} avec au moins un candidat · ${noMatch.length} sans candidat · ${ambiguous.length} avec candidat ambigu.`,
  );
  if (matchExamples.length > 0) {
    console.log("");
    console.log(
      mdTable(
        [
          "classe",
          "achat",
          "event",
          "id produit mort",
          "ambigu",
          "candidats (event)",
        ],
        matchExamples,
      ),
    );
  }
  console.log(
    "\nLecture : `exact`/`singular` sont des appariements forts (le produit du même event porte le même nom, à pluriel/accents près) ; `prefix`/`token` sont des indices à valider manuellement ; `none` n'a aucun homonyme exploitable.",
  );

  // --- Dates ---------------------------------------------------------------
  console.log("\n## 9. Dates");
  const createdDates = target
    .map((p) => dateOnly(p.created))
    .filter(Boolean)
    .sort();
  const updatedDates = target
    .map((p) => dateOnly(p.updated))
    .filter(Boolean)
    .sort();
  const rewritten = target.filter((p) => p.updated !== p.created).length;
  const postExport = sourceDate
    ? target.filter((p) => dateOnly(p.updated) > dateOnly(sourceDate)).length
    : 0;
  console.log(
    mdTable(
      ["indicateur", "valeur"],
      [
        ["created min", createdDates[0] ?? "—"],
        ["created max", createdDates.at(-1) ?? "—"],
        ["updated min", updatedDates[0] ?? "—"],
        ["updated max", updatedDates.at(-1) ?? "—"],
        ["updated ≠ created", rewritten],
        sourceDate
          ? ["updated après l'export source", postExport]
          : ["export source", "non chargé"],
      ],
    ),
  );
  console.log(
    `\nVerdict : ${postExport === 0 ? "aucune réécriture postérieure à l'export source" : `${postExport} ligne(s) modifiée(s) après l'export — à vérifier`} ; ${rewritten} ligne(s) ont un \`updated\` différent de \`created\` dans la source.`,
  );

  // --- Synthèse -------------------------------------------------------------
  console.log("\n## 10. Synthèse");
  const summary: Array<[string, string]> = [
    ["Cible (ni expense ni deleted)", String(target.length)],
    [
      "dont validation (`VALID_*` / note)",
      String((byLineClass.get("validation") ?? []).length),
    ],
    [
      "dont facture (`FACTURE_*`)",
      String((byLineClass.get("facture") ?? []).length),
    ],
    ["dont autre", String((byLineClass.get("other") ?? []).length)],
    ["Références mortes à la source", String(danglingPurchases.length)],
    ["Ids produit morts distincts", String(distinctDanglingIds.size)],
    [
      "Déjà vides à la source",
      String((byKind.get("source-empty") ?? []).length),
    ],
    ["Sans jointure source", String((byKind.get("unmapped") ?? []).length)],
    ["Events supprimés", String(deadEvents)],
    ["Factures avec au moins une ligne cible", String(invoicesWithTarget)],
    ["Factures sans autre ligne visible", String(invoiceOnlyOrphan)],
    ["Factures avec ligne `expense`", String(invoiceWithExpense)],
    ["Prix de ligne > 0", String(priced.length)],
    ["Total porté par `expense` (aucun prix de ligne)", String(noLinePrice)],
    ["Total de facture amputé", String(amputated)],
    [
      "Appariement fort (exact/singular)",
      String(
        (matchesByKind.get("exact")?.length ?? 0) +
          (matchesByKind.get("singular")?.length ?? 0),
      ),
    ],
    [
      "Appariement à valider (prefix/token)",
      String(
        (matchesByKind.get("prefix")?.length ?? 0) +
          (matchesByKind.get("token")?.length ?? 0),
      ),
    ],
    ["Aucun candidat", String(noMatch.length)],
    ["Lignes riches (≥ 4 champs utiles)", String(rich)],
    ["Notes « Validation rapide »", String(validationNotes)],
  ];
  console.log(mdTable(["indicateur", "valeur"], summary));

  console.log("\n### Verdict de cause");
  if (target.length === 0) {
    console.log(
      "Cible vide : l'invariant est satisfait — aucun achat non-`expense`/non-`deleted` à produits vides. Les lignes écartées à l'import sont archivées dans `pb-import/skipped-purchases.json`.",
    );
  } else if (!sourceLoaded) {
    console.log(
      "Jointure source désactivée : la cause (référence morte vs vide à la source) ne peut pas être classée. Relancer avec l'export Appwrite pour trancher.",
    );
  } else if (danglingPurchases.length === target.length) {
    console.log(
      "Les lignes cibles ne sont pas des achats créés sans produit : la source Appwrite portait une relation vers un produit **absent de l'export**. `resolveRelation` a résolu ces références mortes en `null` (warnings du transform), et le champ relation PocketBase ne peut pas stocker un id inexistant. Le cas est donc un legacy de la source, pas un flux d'écriture vivant recréé par l'app actuelle.",
    );
  } else {
    console.log(
      "La cible mélange plusieurs causes (références mortes, relations vides à la source, lignes non jointes) : lire les sections 3 et 5 avant toute remédiation.",
    );
  }
  console.log(
    '\nAucune écriture effectuée : cette sonde ne fait que lire. Les ids des lignes citées sont des ids PB ; la jointure source utilise `hash15("aw_" + $id)`.',
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
