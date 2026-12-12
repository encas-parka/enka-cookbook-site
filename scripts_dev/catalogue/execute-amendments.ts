/**
 * catalogue/execute-amendments.ts — Exécuteur idempotent des opérations
 * catalogue de la procédure de maintenance (classe merge/fix/add/repoint/
 * rename/rule/recipe-line/recipe-lines/delete de scripts_dev/nutrition/
 * catalogue-amendments.json).
 *
 * Usage :
 *   bun run scripts_dev/catalogue/execute-amendments.ts                     # dry-run, ops accepted
 *   bun run scripts_dev/catalogue/execute-amendments.ts --only=cat-0100     # subset
 *   bun run scripts_dev/catalogue/execute-amendments.ts --include-proposed --only=cat-0148  # dry-run d'ops proposed
 *   bun run scripts_dev/catalogue/execute-amendments.ts --apply             # écrit
 *   bun run scripts_dev/catalogue/execute-amendments.ts --apply --all-events
 *   bun run scripts_dev/catalogue/execute-amendments.ts --report=/tmp/revue.md  # autre chemin de rapport
 *
 * Sortie : la console donne le compte par nature, les totaux d'écritures et
 * les points de décision (divergences, blocages) ; le détail op par op — cible,
 * avant → après, rayon, raison complète — va dans un rapport Markdown
 * (scripts_dev/runs/amendments-<mode>.md, chemin fixe donc comparable d'un run
 * à l'autre). Rendu : catalogue/amendment-report.ts (module pur, testé).
 *
 * Garanties :
 *   - Écritures via l'API PocketBase superuser uniquement : `updated` auto-daté
 *     (delta-fetch des clients), tombstones `publicData` sur les deletes
 *     d'ingrédients, `recipe_revisions` ignore le superuser.
 *   - Dry-run par défaut ; garde anti-collision : une op qui produirait un
 *     doublon de nom normalisé (casse/accents ignorés) est refusée à
 *     l'application — le piège D18/cat-0009 est structurel.
 *   - Idempotent : une ligne déjà canonique n'est pas réécrite.
 *   - Journal d'exécution : scripts_dev/catalogue/journal/<ts>-amendments.json
 *     (before par record) → annulation rejouable.
 *   - Nutrition/prix : transfert vers la canonique si elle n'a pas la ligne ;
 *     suppression si strictement identique ; DIVERGENCE = signalée, jamais
 *     écrite automatiquement (l'humain tranche).
 *   - add : crée une entrée avec id déterministe hash15(ref). Idempotent :
 *     une ref déjà présente n'est jamais écrasée (utiliser fix).
 *   - products : repointés pour les events en cours/à venir (statuts
 *     proposition/confirmed, dateEnd >= aujourd'hui, non supprimés) ;
 *     --all-events élargit ; productName (mot de l'utilisateur) jamais touché.
 *
 * Requiert : scripts_dev/.env.local et PocketBase démarré (bun run dev:pb).
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join, resolve } from "path";
import {
  buildAmendmentReport,
  type ReportAction,
  type ReportOp,
  type ReportRef,
} from "./amendment-report.ts";

const ENV_FILE = join(import.meta.dir, "../.env.local");
const OPS_FILE = join(
  import.meta.dir,
  "../nutrition/catalogue-amendments.json",
);
const JOURNAL_DIR = join(import.meta.dir, "journal");
const REPORT_DIR = join(import.meta.dir, "../runs");

const APPLY = process.argv.includes("--apply");
const ALL_EVENTS = process.argv.includes("--all-events");
const INCLUDE_PROPOSED = process.argv.includes("--include-proposed");
if (INCLUDE_PROPOSED && APPLY) {
  console.error(
    "❌ --include-proposed est réservé au dry-run : retirer --apply.",
  );
  process.exit(1);
}
const onlyArg = process.argv.find((a) => a.startsWith("--only="));
const ONLY = onlyArg
  ? onlyArg
      .slice(7)
      .split(",")
      .map((s) => s.trim())
  : null;
const reportArg = process.argv.find((a) => a.startsWith("--report="));
const REPORT_PATH = reportArg
  ? resolve(reportArg.slice(9))
  : join(
      REPORT_DIR,
      `amendments-${APPLY ? "apply" : "dry-run"}${ALL_EVENTS ? "-all-events" : ""}${ONLY ? "-only" : ""}.md`,
    );

// --- Types (format catalogue : n/t/pF/pS/a) ---

interface SetFields {
  n?: string;
  t?: string;
  pF?: boolean;
  pS?: boolean;
  a?: string[];
}
interface BaseOp {
  id: string;
  status: string;
  reason?: string;
  evidence?: string;
  foundIn?: string;
}
interface OpFix extends BaseOp {
  op: "fix";
  ref: string;
  set: SetFields;
  propagate?: boolean;
}
interface OpAdd extends BaseOp {
  op: "add";
  ref: string | null;
  record: SetFields;
}
interface OpMerge extends BaseOp {
  op: "merge";
  canonical: string;
  absorbed: string[];
  set?: SetFields;
  /** Divergence nutrition/prix : "keep-canonical" = conserver les valeurs de
   *  la canonique et supprimer les lignes de l'absorbée (décision humaine
   *  enregistrée dans l'op — sans elle, une divergence bloque l'apply). */
  nutritionPolicy?: "keep-canonical";
}
interface OpRepoint extends BaseOp {
  op: "repoint";
  from: string;
  to: string;
  /** Filtre optionnel : ne repointer que les lignes des recettes dont le
   *  titre figure dans la liste (égalité exacte). Cas des refs ambiguës
   *  (même ref, deux produits réels). Les products ne suivent pas — aucun
   *  lien structurant recette → product ; comportement conservateur,
   *  signalé dans le résumé. */
  onlyRecipes?: string[];
}
interface OpRename extends BaseOp {
  op: "rename";
  ref: string;
  set: SetFields;
  propagate?: boolean;
}
type RefreshField = "name" | "type" | "pF" | "pS" | "allergens";
interface OpRule extends BaseOp {
  op: "rule";
  rule: "normalize-spaces" | "refresh-derived" | "map-allergen";
  refs?: string[];
  from?: string;
  to?: string;
  /** refresh-derived seulement : sous-ensemble de champs dérivés à comparer/
   *  réécrire (défaut : tous). `ref` est toujours écrit — c'est la clé de
   *  jointure, pas une donnée dérivable. */
  fields?: RefreshField[];
}
interface RecipeLineMatch {
  ref?: string;
  name?: string;
  comment?: string;
  originalQuantity?: number;
  originalUnit?: string;
}
interface RecipeLineSet {
  ref?: string;
  name?: string;
  type?: string;
  pF?: boolean;
  pS?: boolean;
  allergens?: string[];
  /** "" efface le commentaire (la clé est conservée). */
  comment?: string;
}
interface OpRecipeLine extends BaseOp {
  op: "recipe-line";
  /** id (slug) de la recette — stable, préféré au titre. */
  recipe: string;
  match: RecipeLineMatch;
  set: RecipeLineSet;
}
/** Ligne créée par un split : la ref et les quantités portent le contrat,
 *  name/type/pF/pS/allergens sont recopiés du catalogue au moment du plan. */
interface ReplacementLine {
  ref: string;
  originalQuantity: number;
  normalizedQuantity: number;
  originalUnit: string;
  normalizedUnit: string;
  comment?: string;
}
interface OpRecipeLines extends BaseOp {
  op: "recipe-lines";
  recipe: string;
  match: RecipeLineMatch;
  replaceWith: ReplacementLine[];
}
/** Retrait sec : aucune canonique n'absorbe l'entrée (contrairement à merge). */
interface OpDelete extends BaseOp {
  op: "delete";
  ref: string;
}
type Op =
  | OpFix
  | OpAdd
  | OpMerge
  | OpRepoint
  | OpRename
  | OpRule
  | OpRecipeLine
  | OpRecipeLines
  | OpDelete;

interface IngredientRec {
  id: string;
  ref: string;
  name: string;
  type: string;
  pF: boolean;
  pS: boolean;
  allergens: string[];
}

// --- Normalisation des noms (même logique que catalogue-audit.ts ; la
// primitive partagée app vivra dans svelte-app au chantier prévention) ---

function normalize(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .toLowerCase()
    .replace(/[’'\-.,;:!?\(\)\[\]\/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// --- Env + PB HTTP (même convention que 3-import-pb.ts) ---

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
  pbToken = (await res.json()).token;
  console.log(`   🔑 Authenticated as superuser (${pbBaseUrl})`);
}

async function pbList<T>(
  collection: string,
  fields: string,
  perPage = 200,
): Promise<T[]> {
  const out: T[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const res = await fetch(
      `${pbBaseUrl}/api/collections/${collection}/records?perPage=${perPage}&page=${page}&sort=id&fields=${fields}`,
      { headers: { Authorization: pbToken } },
    );
    if (!res.ok)
      throw new Error(
        `PB list ${collection} failed (${res.status}): ${await res.text()}`,
      );
    const body = await res.json();
    totalPages = body.totalPages;
    out.push(...body.items);
    page++;
  }
  return out;
}

async function pbPatch(
  collection: string,
  id: string,
  patch: unknown,
): Promise<void> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/${collection}/records/${id}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: pbToken },
      body: JSON.stringify(patch),
    },
  );
  if (!res.ok)
    throw new Error(
      `PATCH ${collection}/${id} failed (${res.status}): ${await res.text()}`,
    );
}

async function pbCreate(collection: string, body: unknown): Promise<any> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/${collection}/records`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: pbToken },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok)
    throw new Error(
      `POST ${collection} failed (${res.status}): ${await res.text()}`,
    );
  return res.json();
}

async function pbDelete(collection: string, id: string): Promise<boolean> {
  const res = await fetch(
    `${pbBaseUrl}/api/collections/${collection}/records/${id}`,
    {
      method: "DELETE",
      headers: { Authorization: pbToken },
    },
  );
  if (res.status === 404) return false; // déjà supprimé — pas une écriture
  if (!res.ok) {
    throw new Error(
      `DELETE ${collection}/${id} failed (${res.status}): ${await res.text()}`,
    );
  }
  return true;
}

// --- État en mémoire ---

interface RecipeState {
  id: string;
  title: string;
  raw: unknown;
  items: Record<string, unknown>[]; // référence mutuelle dans raw (array ou {items})
}

interface JournalEntry {
  kind: string;
  id: string;
  ref?: string;
  detail?: string;
  before: unknown;
  /** Renseigné pour les créations (rollback = delete par id). */
  after?: unknown;
}

interface PlanAction {
  kind:
    | "ingredient-create"
    | "ingredient-update"
    | "ingredient-delete"
    | "recipe-update"
    | "nutrition-transfer"
    | "nutrition-delete"
    | "prices-transfer"
    | "prices-delete"
    | "product-update";
  opId: string;
  collection: string;
  id: string;
  ref?: string;
  /** Libellé lisible de la cible quand `id` en est un identifiant technique
   *  (titre de recette pour un `recipe-update`). */
  label?: string;
  patch?: unknown;
  delete?: boolean;
  detail: string;
  before: unknown;
}

const plan: PlanAction[] = [];
const journal: JournalEntry[] = [];
const divergences: string[] = [];
const warnings: string[] = [];
const fatals: string[] = [];

function mapCatalogToPb(set: SetFields): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (set.n !== undefined) patch.name = set.n;
  if (set.t !== undefined) patch.type = set.t;
  if (set.pF !== undefined) patch.pF = set.pF;
  if (set.pS !== undefined) patch.pS = set.pS;
  if (set.a !== undefined) patch.allergens = set.a;
  return patch;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value as object).sort();
  return `{${keys
    .map(
      (k) =>
        `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`,
    )
    .join(",")}}`;
}

/** Prédicat partagé par `recipe-line` et `recipe-lines` : name/comment sont
 *  comparés après trim, les autres champs par sérialisation stable. */
function matchesRecipeLine(
  line: Record<string, unknown>,
  match: Record<string, unknown>,
): boolean {
  return Object.entries(match).every(([key, want]) => {
    if (key === "name" || key === "comment") {
      const lv =
        typeof line[key] === "string" ? (line[key] as string).trim() : "";
      const wv = typeof want === "string" ? want.trim() : want;
      return lv === wv;
    }
    return stableStringify(line[key]) === stableStringify(want);
  });
}

/** Types acceptés par le select `ingredients.type` (migration snapshot). */
const INGREDIENT_TYPES = new Set([
  "legumes",
  "sec",
  "epices",
  "lof",
  "autres",
  "sucres",
  "animaux",
  "frais",
  "non-alimentaire",
]);

/**
 * Id PB déterministe d'une création : même convention que `3-import-pb.ts`
 * (SHA-256 tronqué à 15 caractères hex). Un rejeu réutilise le même id, donc
 * l'op reste idempotente et un import ultérieur de la même ref convergerait.
 */
function hash15(refId: string): string {
  const hex = new Bun.CryptoHasher("sha256").update(refId).digest("hex");
  return hex.slice(0, 15);
}

async function main() {
  const env = loadEnv();
  pbBaseUrl =
    process.env.PB_URL_OVERRIDE || env.PB_URL || "http://127.0.0.1:8090";
  if (!env.PB_ADMIN_EMAIL || !env.PB_ADMIN_PASSWORD) {
    console.error(
      "❌ Missing PB_ADMIN_EMAIL or PB_ADMIN_PASSWORD in .env.local",
    );
    process.exit(1);
  }
  console.log(
    `   🎯 Target: ${pbBaseUrl} — mode: ${APPLY ? "APPLY" : "dry-run"}${ONLY ? ` (only: ${ONLY.join(",")})` : ""}${ALL_EVENTS ? " (all-events)" : ""}`,
  );
  await pbAuth(env.PB_ADMIN_EMAIL, env.PB_ADMIN_PASSWORD);

  if (!existsSync(OPS_FILE)) {
    console.error(`❌ Missing ${OPS_FILE}`);
    process.exit(1);
  }
  const opsFile = JSON.parse(readFileSync(OPS_FILE, "utf-8")) as {
    operations: Op[];
  };
  let selected = opsFile.operations.filter(
    (o) =>
      o.status === "accepted" || (INCLUDE_PROPOSED && o.status === "proposed"),
  );
  const proposedCount = opsFile.operations.filter(
    (o) => o.status === "proposed",
  ).length;
  if (ONLY) selected = selected.filter((o) => ONLY.includes(o.id));
  console.log(
    `   📋 Ops selected: ${selected.length}${ONLY ? ` (filtré sur ${ONLY.length})` : ""} — ${
      INCLUDE_PROPOSED
        ? `proposed disponibles: ${proposedCount}`
        : `ignored (proposed): ${proposedCount}`
    }\n`,
  );

  // --- Chargement de l'état ---
  const ingredients = await pbList<IngredientRec>(
    "ingredients",
    "id,ref,name,type,pF,pS,allergens",
    500,
  );
  const byRef = new Map<string, IngredientRec>();
  for (const ing of ingredients) byRef.set(ing.ref, ing);
  // Libellés d'avant les ops : le rapport de revue doit montrer l'état tel que
  // le mainteneur le connaît, pas l'état muté au fil du plan.
  const nameBefore = new Map<string, string>();
  for (const ing of ingredients) nameBefore.set(ing.ref, ing.name);

  const recipeRecords = await pbList<{
    id: string;
    title: string;
    ingredients: unknown;
  }>("recipes", "id,title,ingredients");
  const recipes: RecipeState[] = [];
  for (const rec of recipeRecords) {
    let value: unknown;
    try {
      value =
        typeof rec.ingredients === "string"
          ? JSON.parse(rec.ingredients)
          : rec.ingredients;
    } catch {
      warnings.push(`recette ${rec.id} : ingredients JSON cassé — ignorée`);
      continue;
    }
    const items = Array.isArray(value)
      ? value
      : (value as { items?: unknown[] })?.items;
    if (!Array.isArray(items)) continue;
    recipes.push({
      id: rec.id,
      title: rec.title,
      raw: value,
      items: items as Record<string, unknown>[],
    });
  }

  const events = await pbList<{
    id: string;
    title: string;
    status: string;
    dateEnd: string;
  }>("events", "id,title,status,dateEnd", 500);
  const today = new Date().toISOString().slice(0, 10);
  const isOngoing = (ev: { status: string; dateEnd: string }) => {
    if (ALL_EVENTS) return true;
    if (ev.status !== "proposition" && ev.status !== "confirmed") return false;
    const end = typeof ev.dateEnd === "string" ? ev.dateEnd.slice(0, 10) : "";
    return end === "" || end >= today;
  };
  const ongoingEventIds = new Set(events.filter(isOngoing).map((e) => e.id));

  const products = await pbList<{
    id: string;
    eventId: string;
    ingredientRef: string;
    productName: string;
    productType: string;
    pF: boolean;
    pS: boolean;
    deleted: boolean;
    mergeReason: string;
  }>(
    "products",
    "id,eventId,ingredientRef,productName,productType,pF,pS,deleted,mergeReason",
    500,
  );

  const nutrition = await pbList<{
    id: string;
    ref: string;
    values: unknown;
    source: string;
    confidence: string;
  }>("ingredient_nutrition", "id,ref,values,source,confidence", 500);
  const prices = await pbList<{
    id: string;
    ref: string;
    country: string;
    quality: string;
    median: number;
    pricePer: string;
  }>("ingredient_prices", "id,ref,country,quality,median,pricePer", 500);

  // --- Application des ops au plan ---

  // cible finale d'une ref (état après set), pour réécrire les lignes
  const targetState = (ref: string) => byRef.get(ref);

  function rewriteRecipesFor(
    opId: string,
    refMap: Map<string, { targetRef: string; refresh: boolean }>,
    onlyRecipes?: string[],
    fields?: RefreshField[],
  ): { recipes: number; lines: number } {
    let recipesTouched = 0;
    let linesTouched = 0;
    for (const rec of recipes) {
      if (onlyRecipes && !onlyRecipes.includes(rec.title)) continue;
      let changed = 0;
      for (const line of rec.items) {
        const ref = typeof line.ref === "string" ? line.ref : "";
        const mapping = refMap.get(ref);
        if (!mapping) continue;
        const target = targetState(mapping.targetRef);
        if (!target) {
          warnings.push(
            `op ${opId} : cible ${mapping.targetRef} introuvable au catalogue`,
          );
          continue;
        }
        const all: Record<string, unknown> = {
          ref: target.ref,
          name: target.name,
          type: target.type,
          pF: target.pF,
          pS: target.pS,
          allergens: target.allergens ?? [],
        };
        const want: Record<string, unknown> = { ref: all.ref };
        for (const k of fields ?? ["name", "type", "pF", "pS", "allergens"])
          want[k] = all[k];
        let touched = false;
        for (const [k, v] of Object.entries(want)) {
          if (stableStringify(line[k]) !== stableStringify(v)) {
            line[k] = v;
            touched = true;
          }
        }
        if (touched) changed++;
      }
      if (changed > 0) {
        recipesTouched++;
        linesTouched += changed;
        const value = Array.isArray(rec.raw)
          ? rec.items
          : { ...(rec.raw as object), items: rec.items };
        plan.push({
          kind: "recipe-update",
          opId,
          collection: "recipes",
          id: rec.id,
          label: rec.title,
          patch: { ingredients: value },
          detail: `${rec.title} (${changed} ligne(s))`,
          before: rec.raw,
        });
      }
    }
    return { recipes: recipesTouched, lines: linesTouched };
  }

  function handleNutritionPrices(
    opId: string,
    canonical: string,
    absorbedRef: string,
    policy?: "keep-canonical",
  ) {
    const canonNut = nutrition.filter((n) => n.ref === canonical);
    const absorbedNut = nutrition.filter((n) => n.ref === absorbedRef);
    for (const row of absorbedNut) {
      if (canonNut.length === 0) {
        plan.push({
          kind: "nutrition-transfer",
          opId,
          collection: "ingredient_nutrition",
          id: row.id,
          patch: { ref: canonical },
          detail: `transfert nutrition ${absorbedRef} → ${canonical}`,
          before: { ref: row.ref, values: row.values },
        });
      } else {
        const identical = canonNut.some(
          (c) => stableStringify(c.values) === stableStringify(row.values),
        );
        if (identical) {
          plan.push({
            kind: "nutrition-delete",
            opId,
            collection: "ingredient_nutrition",
            id: row.id,
            delete: true,
            detail: `nutrition ${absorbedRef} identique à la canonique — suppression`,
            before: { ref: row.ref, values: row.values },
          });
        } else if (policy === "keep-canonical") {
          plan.push({
            kind: "nutrition-delete",
            opId,
            collection: "ingredient_nutrition",
            id: row.id,
            delete: true,
            detail: `nutrition ${absorbedRef} divergente — décision mainteneur : valeurs de la canonique conservées, suppression de la ligne absorbée`,
            before: { ref: row.ref, values: row.values },
          });
        } else {
          divergences.push(
            `op ${opId} : nutrition divergente ${absorbedRef} vs ${canonical} (valeurs différentes) — aucune écriture automatique`,
          );
        }
      }
    }

    const canonPrices = new Map(
      prices
        .filter((p) => p.ref === canonical)
        .map((p) => [`${p.country}|${p.quality}`, p]),
    );
    for (const row of prices.filter((p) => p.ref === absorbedRef)) {
      const key = `${row.country}|${row.quality}`;
      const twin = canonPrices.get(key);
      if (!twin) {
        plan.push({
          kind: "prices-transfer",
          opId,
          collection: "ingredient_prices",
          id: row.id,
          patch: { ref: canonical },
          detail: `transfert prix ${absorbedRef} → ${canonical} (${key})`,
          before: {
            ref: row.ref,
            country: row.country,
            quality: row.quality,
            median: row.median,
          },
        });
      } else if (twin.median === row.median && twin.pricePer === row.pricePer) {
        plan.push({
          kind: "prices-delete",
          opId,
          collection: "ingredient_prices",
          id: row.id,
          delete: true,
          detail: `prix ${absorbedRef} identique à la canonique (${key}) — suppression`,
          before: {
            ref: row.ref,
            country: row.country,
            quality: row.quality,
            median: row.median,
          },
        });
      } else if (policy === "keep-canonical") {
        plan.push({
          kind: "prices-delete",
          opId,
          collection: "ingredient_prices",
          id: row.id,
          delete: true,
          detail: `prix ${absorbedRef} divergent (${key}) — décision mainteneur : valeurs de la canonique conservées, suppression`,
          before: {
            ref: row.ref,
            country: row.country,
            quality: row.quality,
            median: row.median,
          },
        });
      } else {
        divergences.push(
          `op ${opId} : prix divergents ${absorbedRef} vs ${canonical} (${key}) — aucune écriture automatique`,
        );
      }
    }
  }

  function handleProducts(opId: string, fromRef: string, toRef: string) {
    const target = targetState(toRef);
    const affected = products.filter(
      (p) =>
        p.ingredientRef === fromRef &&
        !p.deleted &&
        ongoingEventIds.has(p.eventId),
    );
    for (const p of affected) {
      const patch: Record<string, unknown> = { ingredientRef: toRef };
      if (target) {
        patch.productType = target.type;
        patch.pF = target.pF;
        patch.pS = target.pS;
      }
      patch.mergeReason = `${opId}: ${fromRef} → ${toRef}`;
      plan.push({
        kind: "product-update",
        opId,
        collection: "products",
        id: p.id,
        patch,
        detail: `product ${p.id} (event ${p.eventId}) : ${fromRef} → ${toRef}`,
        before: {
          ingredientRef: p.ingredientRef,
          productType: p.productType,
          pF: p.pF,
          pS: p.pS,
          mergeReason: p.mergeReason,
        },
      });
    }
    const skipped = products.filter(
      (p) =>
        p.ingredientRef === fromRef &&
        !p.deleted &&
        !ongoingEventIds.has(p.eventId),
    ).length;
    if (skipped > 0) {
      warnings.push(
        `op ${opId} : ${skipped} product(s) ${fromRef} hors scope events (passés/annulés) — non touchés`,
      );
    }
  }

  const perOpReport: { op: Op; summary: string[] }[] = [];

  for (const op of selected) {
    const summary: string[] = [];
    const actionsBefore = plan.length;

    if (op.op === "fix" || op.op === "rename") {
      const target = byRef.get(op.ref);
      if (!target) {
        warnings.push(
          `op ${op.id} : ref ${op.ref} introuvable au catalogue — ignorée`,
        );
        perOpReport.push({ op, summary: ["⚠️ ref introuvable"] });
        continue;
      }
      const patch = mapCatalogToPb(op.set);
      const before: Record<string, unknown> = {};
      for (const k of Object.keys(patch))
        before[k] = (target as unknown as Record<string, unknown>)[k];
      const identical = Object.keys(patch).every(
        (k) => stableStringify(before[k]) === stableStringify(patch[k]),
      );
      if (!identical) {
        plan.push({
          kind: "ingredient-update",
          opId: op.id,
          collection: "ingredients",
          id: target.id,
          ref: op.ref,
          patch,
          detail: `${op.ref} « ${target.name} » → ${JSON.stringify(op.set)}`,
          before,
        });
        Object.assign(target, patch as Partial<IngredientRec>);
      }
      const propagate = op.propagate === true;
      if (propagate) {
        // Même ingrédient déjà aligné, la propagation ne réécrit que les
        // lignes réellement divergentes du snapshot canonique.
        const refMap = new Map([
          [op.ref, { targetRef: op.ref, refresh: true }],
        ]);
        const r = rewriteRecipesFor(op.id, refMap);
        summary.push(
          `ingredient update + propagation dérivés : ${r.recipes} recette(s), ${r.lines} ligne(s)`,
        );
      } else if (identical) {
        summary.push("déjà aligné — aucune écriture");
      } else {
        summary.push(
          `ingredient update (sans propagation : ${Object.keys(patch).join(", ")})`,
        );
      }
    }

    if (op.op === "add") {
      if (!op.ref) {
        fatals.push(
          `op ${op.id} : add sans ref — la ref doit être posée à l'acceptation`,
        );
        perOpReport.push({ op, summary: ["🛑 add sans ref"] });
        continue;
      }
      if (!op.record.n || !op.record.t) {
        fatals.push(
          `op ${op.id} : add ${op.ref} — les champs n (nom) et t (type) sont requis`,
        );
        perOpReport.push({ op, summary: ["🛑 add incomplet (n/t)"] });
        continue;
      }
      if (!INGREDIENT_TYPES.has(op.record.t)) {
        fatals.push(
          `op ${op.id} : add ${op.ref} — type inconnu « ${op.record.t} »`,
        );
        perOpReport.push({ op, summary: ["🛑 type inconnu"] });
        continue;
      }

      const fields = mapCatalogToPb(op.record);
      const current = byRef.get(op.ref);
      if (current) {
        // Idempotence : un add déjà appliqué ne réécrit rien si le contenu
        // correspond. Un contenu différent n'est pas écrasé — `fix` est l'outil.
        const identical = Object.keys(fields).every(
          (key) =>
            stableStringify(
              (current as unknown as Record<string, unknown>)[key],
            ) === stableStringify(fields[key]),
        );
        if (!identical) {
          warnings.push(
            `op ${op.id} : ${op.ref} existe déjà avec un contenu différent — add ignorée (utiliser fix)`,
          );
        }
        summary.push(
          identical
            ? "déjà présent — aucune écriture"
            : "déjà présent, contenu divergent — add ignorée",
        );
      } else {
        const id = hash15(op.ref);
        const collision =
          ingredients.some((ing) => ing.id === id) ||
          plan.some((action) => action.id === id);
        if (collision) {
          fatals.push(
            `op ${op.id} : collision d'id ${id} pour ${op.ref} — add refusée`,
          );
          perOpReport.push({ op, summary: ["🛑 collision d'id"] });
          continue;
        }
        const created: IngredientRec = {
          id,
          ref: op.ref,
          name: op.record.n,
          type: op.record.t,
          pF: op.record.pF ?? false,
          pS: op.record.pS ?? false,
          allergens: op.record.a ?? [],
        };
        plan.push({
          kind: "ingredient-create",
          opId: op.id,
          collection: "ingredients",
          id,
          ref: op.ref,
          patch: fields,
          detail: `création ${op.ref} « ${created.name} » (${created.type})`,
          before: null,
        });
        // Enregistré en mémoire pour que les ops suivantes (ex. repoint vers
        // cette ref) la trouvent comme une entrée du catalogue.
        byRef.set(op.ref, created);
        summary.push(`création ${op.ref} « ${created.name} »`);
      }
    }

    if (op.op === "merge") {
      const canonical = byRef.get(op.canonical);
      if (!canonical) {
        warnings.push(
          `op ${op.id} : canonique ${op.canonical} introuvable — ignorée`,
        );
        perOpReport.push({ op, summary: ["⚠️ canonique introuvable"] });
        continue;
      }
      if (op.set) {
        const patch = mapCatalogToPb(op.set);
        const rec = canonical as unknown as Record<string, unknown>;
        const before: Record<string, unknown> = {};
        for (const k of Object.keys(patch)) before[k] = rec[k];
        const identical = Object.keys(patch).every(
          (k) => stableStringify(rec[k]) === stableStringify(patch[k]),
        );
        if (!identical) {
          plan.push({
            kind: "ingredient-update",
            opId: op.id,
            collection: "ingredients",
            id: canonical.id,
            ref: op.canonical,
            patch,
            detail: `${op.canonical} « ${canonical.name} » → ${JSON.stringify(op.set)}`,
            before,
          });
          Object.assign(canonical, patch as Partial<IngredientRec>);
        }
      }
      // La propagation inclut la canonique elle-même : les lignes déjà sur la
      // ref canonique reçoivent le nom final (affichage uniforme, politique
      // actée) et les dérivés rafraîchis. La refMap ne porte QUE la réécriture
      // des lignes ; les deletes/nutrition/prices/products itèrent sur les
      // absorbées réellement trouvées, jamais sur la canonique.
      const refMap = new Map<string, { targetRef: string; refresh: boolean }>([
        [op.canonical, { targetRef: op.canonical, refresh: true }],
      ]);
      const absorbedFound: string[] = [];
      for (const absorbed of op.absorbed) {
        if (absorbed === op.canonical) {
          fatals.push(
            `op ${op.id} : l'absorbée ${absorbed} est aussi la canonique — opération invalide`,
          );
          continue;
        }
        if (!byRef.has(absorbed)) {
          warnings.push(
            `op ${op.id} : absorbée ${absorbed} introuvable — ignorée`,
          );
          continue;
        }
        refMap.set(absorbed, { targetRef: op.canonical, refresh: true });
        absorbedFound.push(absorbed);
      }
      const r = rewriteRecipesFor(op.id, refMap);
      summary.push(
        `recipes : ${r.recipes} recette(s), ${r.lines} ligne(s) réécrites`,
      );
      for (const absorbed of absorbedFound) {
        const ing = byRef.get(absorbed)!;
        plan.push({
          kind: "ingredient-delete",
          opId: op.id,
          collection: "ingredients",
          id: ing.id,
          ref: absorbed,
          delete: true,
          detail: `suppression ${absorbed} « ${ing.name} » (absorbée par ${op.canonical}) → tombstone`,
          before: { ...ing },
        });
        handleNutritionPrices(
          op.id,
          op.canonical,
          absorbed,
          op.nutritionPolicy,
        );
        handleProducts(op.id, absorbed, op.canonical);
      }
      summary.push(
        `ingredients : ${refMap.size > 0 ? "update(s)" : "aucun update"} + ${absorbedFound.length} delete(s) → tombstones`,
      );
    }

    if (op.op === "repoint") {
      if (!byRef.has(op.to)) {
        warnings.push(`op ${op.id} : cible ${op.to} introuvable — ignorée`);
        perOpReport.push({ op, summary: ["⚠️ cible introuvable"] });
        continue;
      }
      const refMap = new Map([[op.from, { targetRef: op.to, refresh: true }]]);
      const r = rewriteRecipesFor(op.id, refMap, op.onlyRecipes);
      if (op.onlyRecipes) {
        summary.push(
          `recipes filtré : ${r.recipes} recette(s), ${r.lines} ligne(s) réécrites vers ${op.to} — products non repointés (filtre actif)`,
        );
      } else {
        handleProducts(op.id, op.from, op.to);
        summary.push(
          `recipes : ${r.recipes} recette(s), ${r.lines} ligne(s) réécrites + products repointés`,
        );
      }
    }

    if (op.op === "recipe-line") {
      const rec = recipes.find((r) => r.id === op.recipe);
      if (!rec) {
        warnings.push(
          `op ${op.id} : recette ${op.recipe} introuvable — ignorée`,
        );
        perOpReport.push({ op, summary: ["⚠️ recette introuvable"] });
        continue;
      }
      if (
        !Object.keys(op.match ?? {}).length ||
        !Object.keys(op.set ?? {}).length
      ) {
        fatals.push(`op ${op.id} : recipe-line exige match et set non vides`);
        perOpReport.push({ op, summary: ["🛑 match/set vide"] });
        continue;
      }
      const matches = rec.items.filter((l) =>
        matchesRecipeLine(l, op.match as Record<string, unknown>),
      );
      if (matches.length === 0) {
        // Idempotence : la ligne porte-t-elle déjà l'état cible (match + set) ?
        const target = {
          ...(op.match as Record<string, unknown>),
          ...(op.set as Record<string, unknown>),
        };
        const already = rec.items.filter((l) =>
          matchesRecipeLine(l, target as Record<string, unknown>),
        );
        if (already.length === 1) {
          summary.push("déjà appliqué — aucune écriture");
        } else {
          warnings.push(
            `op ${op.id} : aucune ligne ne correspond dans ${rec.title} — ignorée`,
          );
        }
        perOpReport.push({ op, summary });
        continue;
      }
      if (matches.length > 1) {
        fatals.push(
          `op ${op.id} : ${matches.length} lignes correspondent dans ${rec.title} — prédicat non unique`,
        );
        perOpReport.push({
          op,
          summary: [`🛑 ${matches.length} lignes correspondent`],
        });
        continue;
      }
      const line = matches[0];
      const before = JSON.parse(
        JSON.stringify(
          Array.isArray(rec.raw)
            ? rec.items
            : { ...(rec.raw as object), items: rec.items },
        ),
      );
      const patch: Record<string, unknown> = {
        ...(op.set as Record<string, unknown>),
      };
      if (patch.ref !== undefined && patch.ref !== line.ref) {
        const targetIng = byRef.get(String(patch.ref));
        if (!targetIng) {
          fatals.push(
            `op ${op.id} : cible ${patch.ref} introuvable au catalogue`,
          );
          perOpReport.push({ op, summary: ["🛑 cible introuvable"] });
          continue;
        }
        if (patch.name === undefined) patch.name = targetIng.name;
        if (patch.type === undefined) patch.type = targetIng.type;
        if (patch.pF === undefined) patch.pF = targetIng.pF;
        if (patch.pS === undefined) patch.pS = targetIng.pS;
        if (patch.allergens === undefined)
          patch.allergens = (targetIng.allergens ?? []) as unknown;
      }
      let touched = 0;
      for (const [k, v] of Object.entries(patch)) {
        if (stableStringify(line[k]) !== stableStringify(v)) {
          line[k] = v;
          touched++;
        }
      }
      if (touched === 0) {
        summary.push("déjà aligné — aucune écriture");
        perOpReport.push({ op, summary });
        continue;
      }
      const value = Array.isArray(rec.raw)
        ? rec.items
        : { ...(rec.raw as object), items: rec.items };
      plan.push({
        kind: "recipe-update",
        opId: op.id,
        collection: "recipes",
        id: rec.id,
        label: rec.title,
        patch: { ingredients: value },
        detail: `${rec.title} (${touched} champ(s) : ${Object.keys(op.set).join(", ")})`,
        before,
      });
      summary.push(
        `ligne modifiée (${touched} champ(s)) → ${JSON.stringify(op.set)}`,
      );
      perOpReport.push({ op, summary });
      continue;
    }

    if (op.op === "recipe-lines") {
      const rec = recipes.find((r) => r.id === op.recipe);
      if (!rec) {
        warnings.push(
          `op ${op.id} : recette ${op.recipe} introuvable — ignorée`,
        );
        perOpReport.push({ op, summary: ["⚠️ recette introuvable"] });
        continue;
      }
      if (
        !Object.keys(op.match ?? {}).length ||
        !Array.isArray(op.replaceWith) ||
        op.replaceWith.length === 0
      ) {
        fatals.push(
          `op ${op.id} : recipe-lines exige match et replaceWith non vides`,
        );
        perOpReport.push({ op, summary: ["🛑 match/replaceWith vide"] });
        continue;
      }
      const matches = rec.items.filter((l) =>
        matchesRecipeLine(l, op.match as Record<string, unknown>),
      );
      const present = new Set(
        rec.items.map((l) => (typeof l.ref === "string" ? l.ref : "")),
      );
      if (matches.length === 0) {
        // Idempotence : toutes les refs cibles sont déjà dans la recette ?
        const already = op.replaceWith.every((l) => present.has(l.ref));
        if (already) summary.push("déjà appliqué — aucune écriture");
        else
          warnings.push(
            `op ${op.id} : aucune ligne ne correspond dans ${rec.title} — ignorée`,
          );
        perOpReport.push({ op, summary });
        continue;
      }
      if (matches.length > 1) {
        fatals.push(
          `op ${op.id} : ${matches.length} lignes correspondent dans ${rec.title} — prédicat non unique`,
        );
        perOpReport.push({
          op,
          summary: [`🛑 ${matches.length} lignes correspondent`],
        });
        continue;
      }

      const newLines: Record<string, unknown>[] = [];
      let invalid = false;
      for (const spec of op.replaceWith) {
        const target = byRef.get(spec.ref);
        if (!target) {
          fatals.push(
            `op ${op.id} : cible ${spec.ref} introuvable au catalogue`,
          );
          invalid = true;
          continue;
        }
        if (present.has(spec.ref)) {
          fatals.push(
            `op ${op.id} : ${spec.ref} déjà présente dans ${rec.title} — doublon refusé`,
          );
          invalid = true;
          continue;
        }
        newLines.push({
          ref: target.ref,
          name: target.name,
          originalQuantity: spec.originalQuantity,
          originalUnit: spec.originalUnit,
          normalizedQuantity: spec.normalizedQuantity,
          normalizedUnit: spec.normalizedUnit,
          comment: spec.comment ?? "",
          allergens: target.allergens ?? [],
          type: target.type,
          pF: target.pF,
          pS: target.pS,
        });
      }
      if (invalid) {
        perOpReport.push({ op, summary });
        continue;
      }

      const index = rec.items.indexOf(matches[0]);
      const before = JSON.parse(
        JSON.stringify(
          Array.isArray(rec.raw)
            ? rec.items
            : { ...(rec.raw as object), items: rec.items },
        ),
      );
      rec.items.splice(index, 1, ...newLines);
      const value = Array.isArray(rec.raw)
        ? rec.items
        : { ...(rec.raw as object), items: rec.items };
      plan.push({
        kind: "recipe-update",
        opId: op.id,
        collection: "recipes",
        id: rec.id,
        label: rec.title,
        patch: { ingredients: value },
        detail: `${rec.title} : ligne ${String(op.match.ref ?? "")} → [${op.replaceWith
          .map((l) => l.ref)
          .join(", ")}]`,
        before,
      });
      summary.push(
        `ligne remplacée par ${newLines.length} ligne(s) → [${op.replaceWith
          .map((l) => l.ref)
          .join(", ")}]`,
      );
      perOpReport.push({ op, summary });
      continue;
    }

    if (op.op === "delete") {
      const target = byRef.get(op.ref);
      if (!target) {
        summary.push("déjà supprimé — aucune écriture");
        perOpReport.push({ op, summary });
        continue;
      }
      // Une suppression sèche ne doit pas casser un usage vivant :
      // nutrition/prix et products d'events en cours resteraient orphelins.
      // Convention identique à handleProducts : les events passés ne sont pas
      // touchés, leur productName garde le sens de l'achat (décision mainteneur).
      const linkedData =
        nutrition.some((n) => n.ref === op.ref) ||
        prices.some((p) => p.ref === op.ref) ||
        products.some(
          (p) =>
            p.ingredientRef === op.ref &&
            !p.deleted &&
            ongoingEventIds.has(p.eventId),
        );
      if (linkedData) {
        fatals.push(
          `op ${op.id} : ${op.ref} porte nutrition/prix/product en event en cours — suppression sèche refusée (utiliser merge)`,
        );
        summary.push("🛑 données liées — suppression refusée");
        perOpReport.push({ op, summary });
        continue;
      }
      const pastLinked = products.filter(
        (p) =>
          p.ingredientRef === op.ref &&
          !p.deleted &&
          !ongoingEventIds.has(p.eventId),
      ).length;
      if (pastLinked > 0) {
        warnings.push(
          `op ${op.id} : ${pastLinked} product(s) ${op.ref} en event(s) passé(s) — non touchés, ingredientRef devient orphelin (productName conservé)`,
        );
        summary.push(`${pastLinked} product(s) passé(s) laissé(s) en place`);
      }
      plan.push({
        kind: "ingredient-delete",
        opId: op.id,
        collection: "ingredients",
        id: target.id,
        ref: op.ref,
        delete: true,
        detail: `suppression sèche ${op.ref} « ${target.name} » → tombstone`,
        before: { ...target },
      });
      summary.push(`suppression ${op.ref} « ${target.name} » → tombstone`);
      perOpReport.push({ op, summary });
      continue;
    }

    if (op.op === "rule") {
      if (op.rule === "normalize-spaces") {
        let fixed = 0;
        for (const ing of byRef.values()) {
          const clean = ing.name.replace(/\s+/g, " ").trim();
          if (clean !== ing.name) {
            plan.push({
              kind: "ingredient-update",
              opId: op.id,
              collection: "ingredients",
              id: ing.id,
              ref: ing.ref,
              patch: { name: clean },
              detail: `${ing.ref} « ${JSON.stringify(ing.name)} » → « ${JSON.stringify(clean)} »`,
              before: { name: ing.name },
            });
            ing.name = clean;
            fixed++;
          }
        }
        summary.push(`noms nettoyés (espaces) : ${fixed}`);
      }
      if (op.rule === "refresh-derived") {
        const refs =
          op.refs ??
          [
            ...new Set(
              recipes.flatMap((r) => r.items.map((l) => String(l.ref ?? ""))),
            ),
          ].filter(Boolean);
        const refMap = new Map(
          refs.map((ref) => [ref, { targetRef: ref, refresh: true }]),
        );
        const r = rewriteRecipesFor(op.id, refMap, undefined, op.fields);
        summary.push(
          `refresh dérivés${op.fields ? ` (${op.fields.join(", ")})` : ""} : ${r.recipes} recette(s), ${r.lines} ligne(s)`,
        );
      }
      if (op.rule === "map-allergen") {
        const { from, to } = op;
        if (!from || !to) {
          warnings.push(
            `op ${op.id} : règle map-allergen sans from/to — ignorée`,
          );
        } else {
          // Narrowing explicite : TS ne conserve pas celui des propriétés
          // optionnelles à l'intérieur du callback.
          const touched: string[] = [];
          for (const ing of byRef.values()) {
            const a = ing.allergens ?? [];
            if (!a.includes(from)) continue;
            const newA = a.map((x) => (x === from ? to : x));
            plan.push({
              kind: "ingredient-update",
              opId: op.id,
              collection: "ingredients",
              id: ing.id,
              ref: ing.ref,
              patch: { allergens: newA },
              detail: `${ing.ref} « ${ing.name} » allergènes ${JSON.stringify(a)} → ${JSON.stringify(newA)}`,
              before: { allergens: a },
            });
            ing.allergens = newA;
            touched.push(ing.ref);
          }
          const refMap = new Map(
            touched.map((r) => [r, { targetRef: r, refresh: true }]),
          );
          const r = rewriteRecipesFor(op.id, refMap);
          summary.push(
            `allergène « ${op.from} » → « ${op.to} » : ${touched.length} entrée(s), ${r.recipes} recette(s), ${r.lines} ligne(s)`,
          );
        }
      }
    }

    perOpReport.push({
      op,
      summary:
        plan.length === actionsBefore
          ? summary.length
            ? summary
            : ["aucune écriture (déjà appliquée)"]
          : summary,
    });
  }

  // --- Garde anti-collision (noms normalisés après ops) ---
  // Ne bloquent que les collisions impliquant une ref dont le nom est modifié
  // par les ops sélectionnées. Les doublons préexistants non touchés sont du
  // backlog (session des canoniques) : information, pas blocage. Les refs
  // supprimées par les ops sont exclues du calcul.

  const nameChangedRefs = new Set<string>();
  const deletedRefSet = new Set<string>();
  for (const a of plan) {
    if (a.kind === "ingredient-update" && a.ref) nameChangedRefs.add(a.ref);
    if (a.kind === "ingredient-create" && a.ref) nameChangedRefs.add(a.ref);
    if (a.kind === "ingredient-delete" && a.ref) deletedRefSet.add(a.ref);
  }

  const nameGroups = new Map<string, { ref: string; label: string }[]>();
  for (const ing of byRef.values()) {
    if (deletedRefSet.has(ing.ref)) continue;
    const key = normalize(ing.name);
    const group = nameGroups.get(key) ?? [];
    group.push({ ref: ing.ref, label: `${ing.ref} « ${ing.name} »` });
    nameGroups.set(key, group);
  }
  const blocking: { ref: string; label: string }[][] = [];
  const preexisting: { ref: string; label: string }[][] = [];
  for (const group of nameGroups.values()) {
    if (group.length <= 1) continue;
    if (group.some((m) => nameChangedRefs.has(m.ref))) blocking.push(group);
    else preexisting.push(group);
  }

  // --- Rapport ---

  // --- Rapport : console resserrée (décisions et totaux), détail au document ---

  const actionsByOp = new Map<string, ReportAction[]>();
  for (const action of plan) {
    const list = actionsByOp.get(action.opId) ?? [];
    list.push({
      kind: action.kind,
      ref: action.ref,
      id: action.id,
      label: action.label,
      patch: action.patch,
      before: action.before,
      detail: action.detail,
    });
    actionsByOp.set(action.opId, list);
  }

  const byKind = new Map<string, number>();
  for (const a of plan) byKind.set(a.kind, (byKind.get(a.kind) ?? 0) + 1);

  const opsWithWrites = perOpReport.filter(
    (e) => (actionsByOp.get(e.op.id) ?? []).length > 0,
  ).length;
  const opsByType = new Map<string, number>();
  for (const { op } of perOpReport)
    opsByType.set(op.op, (opsByType.get(op.op) ?? 0) + 1);

  console.log(
    `📋 Plan : ${perOpReport.length} opération(s) — ${opsWithWrites} avec écritures, ${perOpReport.length - opsWithWrites} déjà alignée(s)`,
  );
  console.log(
    `   ${[...opsByType.entries()].map(([type, n]) => `${type} ${n}`).join(" · ")}`,
  );
  console.log("\n📊 Total des écritures prévues :");
  for (const [kind, count] of [...byKind.entries()].sort())
    console.log(`   ${kind}: ${count}`);
  if (plan.length === 0) console.log("   (aucune — tout est déjà appliqué)");

  const preexistingDupCount = preexisting.length;
  if (preexisting.length > 0) {
    console.log(
      `\nℹ️  Doublons de nom normalisé préexistants (backlog session des canoniques, hors ops sélectionnées) : ${preexisting.length}`,
    );
    for (const group of preexisting)
      console.log(`   ${group.map((m) => m.label).join("  ⚡  ")}`);
  }

  if (blocking.length > 0) {
    console.log(
      "\n🚫 GARDE ANTI-COLLISION — doublons créés par les ops sélectionnées :",
    );
    for (const group of blocking)
      console.log(`   ${group.map((m) => m.label).join("  ⚡  ")}`);
    console.log(
      "\n   L'application est REFUSÉE : résoudre les collisions (fusion D18 pour cat-0009) avant tout apply.",
    );
  }

  if (divergences.length > 0) {
    console.log("\n⚠️  Divergences (aucune écriture automatique) :");
    for (const d of divergences) console.log(`   ${d}`);
  }
  // Les lignes « products hors scope » sont un bruit de volume (une par
  // product) : le rapport les liste toutes, la console les compte.
  const scopeNoise = warnings.filter((w) => w.includes("hors scope events"));
  const signalWarnings = warnings.filter(
    (w) => !w.includes("hors scope events"),
  );
  if (signalWarnings.length > 0) {
    console.log("\n⚠️  Avertissements :");
    for (const w of signalWarnings) console.log(`   ${w}`);
  }
  if (scopeNoise.length > 0)
    console.log(
      `\nℹ️  ${scopeNoise.length} product(s) hors scope events (passés/annulés) — non touchés, détail dans le rapport`,
    );

  // Garde anti-récidive (incident du 26-11 13:16) : aucun delete ne doit
  // viser une canonique de merge ni une cible de repoint sélectionnée.
  const protectedRefs = new Set<string>();
  for (const o of selected) {
    if (o.op === "merge") protectedRefs.add(o.canonical);
    if (o.op === "repoint") protectedRefs.add(o.to);
    if (o.op === "recipe-line" && o.set.ref) protectedRefs.add(o.set.ref);
    if (o.op === "add" && o.ref) protectedRefs.add(o.ref);
  }
  for (const a of plan) {
    if (a.kind === "ingredient-delete" && a.ref && protectedRefs.has(a.ref)) {
      fatals.push(
        `plan invalide : delete de ${a.ref} (canonique/cible d'une op sélectionnée) par ${a.opId}`,
      );
    }
  }

  const blocked = blocking.length > 0 || fatals.length > 0;
  if (fatals.length > 0) {
    console.log("\n🛑 ERREURS FATALES DU PLAN :");
    for (const f of fatals) console.log(`   ${f}`);
    console.log("\n   L'application est REFUSÉE.");
  }

  // --- Document de revue (rendu : catalogue/amendment-report.ts) ---

  const reportRef = (ref: string | undefined | null): ReportRef | null => {
    if (!ref) return null;
    // Une ref déjà supprimée par une op antérieure (rejeu) n'a plus de
    // libellé : la ref seule reste juste, « (inconnu) » serait faux.
    return { ref, label: nameBefore.get(ref) ?? byRef.get(ref)?.name ?? "" };
  };
  const inlineJson = (value: unknown) => `\`${JSON.stringify(value)}\``;

  /** Résolution d'une op JSON en identité lisible (refs nommées, état d'avant). */
  function describeOp(op: Op): Omit<ReportOp, "notes"> {
    const base = {
      id: op.id,
      type: op.op,
      status: op.status,
      reason: op.reason,
      evidence: op.evidence,
      foundIn: op.foundIn,
    };
    switch (op.op) {
      case "merge":
        return {
          ...base,
          sources: op.absorbed
            .map((ref) => reportRef(ref))
            .filter((ref): ref is ReportRef => ref !== null),
          target: reportRef(op.canonical),
        };
      case "repoint":
        return {
          ...base,
          sources: [reportRef(op.from)].filter(
            (ref): ref is ReportRef => ref !== null,
          ),
          target: reportRef(op.to),
        };
      case "add":
        return {
          ...base,
          sources: [],
          target: op.ref ? { ref: op.ref, label: op.record.n ?? "" } : null,
        };
      case "recipe-line": {
        const match = reportRef(op.match.ref);
        return {
          ...base,
          sources: match ? [match] : [],
          target: reportRef(op.set.ref),
          subtitle: `recette \`${op.recipe}\` — ${inlineJson(op.match)} → ${inlineJson(op.set)}`,
        };
      }
      case "recipe-lines": {
        const match = reportRef(op.match.ref);
        return {
          ...base,
          sources: match ? [match] : [],
          target: null,
          subtitle: `recette \`${op.recipe}\` — ${inlineJson(op.match)} → [${op.replaceWith
            .map((l) => l.ref)
            .join(", ")}]`,
        };
      }
      case "delete":
        return {
          ...base,
          sources: [],
          target: reportRef(op.ref),
        };
      case "rule":
        return {
          ...base,
          sources: [],
          target: null,
          subtitle: [
            op.rule,
            op.from !== undefined && op.to !== undefined
              ? `${inlineJson(op.from)} → ${inlineJson(op.to)}`
              : "",
            op.fields ? `champs : ${op.fields.join(", ")}` : "",
          ]
            .filter(Boolean)
            .join(" · "),
        };
      default:
        return { ...base, sources: [], target: reportRef(op.ref) };
    }
  }

  const scope: string[] = [];
  if (ALL_EVENTS) scope.push("all-events");
  if (ONLY) scope.push(`only: ${ONLY.join(",")}`);
  if (INCLUDE_PROPOSED) scope.push("include-proposed");

  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(
    REPORT_PATH,
    buildAmendmentReport({
      target: pbBaseUrl,
      mode: APPLY ? "apply" : "dry-run",
      scope,
      selectedCount: selected.length,
      ignoredProposed: INCLUDE_PROPOSED ? 0 : proposedCount,
      generatedAt: new Date().toISOString(),
      ops: perOpReport.map(({ op, summary }) => ({
        op: { ...describeOp(op), notes: summary },
        actions: actionsByOp.get(op.id) ?? [],
      })),
      writesByKind: [...byKind.entries()].sort(),
      warnings,
      divergences,
      blocking: blocking.map((group) => group.map((m) => m.label)),
      preexisting: preexisting.map((group) => group.map((m) => m.label)),
      fatals,
    }),
  );
  console.log(`\n📝 Rapport de revue : ${REPORT_PATH}`);

  const blockedApply = blocked;
  if (!APPLY) {
    console.log(
      blockedApply
        ? "\n✅ Dry-run terminé — apply BLOQUÉ (garde anti-collision ou erreurs fatales)."
        : "\n✅ Dry-run terminé — relancer avec --apply pour écrire.",
    );
    if (blockedApply) process.exitCode = 1;
    return;
  }

  if (blockedApply) {
    console.log("\n❌ Apply refusé (garde anti-collision ou erreurs fatales).");
    process.exit(1);
  }
  if (divergences.length > 0) {
    console.log(
      "\n❌ Apply refusé : des divergences nutrition/prix demandent une décision humaine.",
    );
    process.exit(1);
  }

  // --- Apply ---

  let written = 0;
  const t0 = Date.now();
  const order = [
    "ingredient-create",
    "ingredient-update",
    "recipe-update",
    "nutrition-transfer",
    "prices-transfer",
    "product-update",
    "nutrition-delete",
    "prices-delete",
    "ingredient-delete",
  ];
  const sorted = [...plan].sort(
    (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind),
  );
  for (const action of sorted) {
    const before: Record<string, unknown> = {
      kind: action.kind,
      id: action.id,
      detail: action.detail,
    };
    if (action.kind === "ingredient-create") {
      if (!action.ref) {
        throw new Error(
          `create ${action.id} sans ref — plan invalide (le champ ref est requis à la création)`,
        );
      }
      await pbCreate(action.collection, {
        id: action.id,
        ref: action.ref,
        ...(action.patch as Record<string, unknown>),
      });
    } else if (action.delete) {
      await pbDelete(action.collection, action.id);
    } else if (action.patch) {
      await pbPatch(action.collection, action.id, action.patch);
    }
    written++;
    journal.push({
      kind: action.kind,
      id: action.id,
      ref: action.ref,
      detail: action.detail,
      before: action.before,
      after:
        action.kind === "ingredient-create"
          ? { ...(action.patch as Record<string, unknown>), ref: action.ref }
          : undefined,
    });
  }
  console.log(`\n✍️  ${written} écriture(s) en ${Date.now() - t0} ms`);

  mkdirSync(JOURNAL_DIR, { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const journalFile = join(JOURNAL_DIR, `${ts}-amendments.json`);
  writeFileSync(
    journalFile,
    JSON.stringify(
      {
        ops: selected.map((o) => o.id),
        target: pbBaseUrl,
        written,
        entries: journal,
      },
      null,
      2,
    ),
  );
  console.log(`📓 Journal : ${journalFile}`);

  // --- Post-checks ---

  const ingsAfter = await pbList<IngredientRec>(
    "ingredients",
    "id,ref,name",
    500,
  );
  const refsAfter = new Set(ingsAfter.map((i) => i.ref));
  const deletedRefs = new Set(
    journal.filter((j) => j.kind === "ingredient-delete").map((j) => j.id),
  );
  const stillThere = [...deletedRefs].filter((id) =>
    ingsAfter.some((i) => i.id === id),
  );
  console.log(
    `\n🔍 Post-check : ingredients supprimés absents = ${deletedRefs.size > 0 && stillThere.length === 0 ? "oui" : `non (${stillThere.join(", ")})`}`,
  );

  const createdIds = new Set(
    journal
      .filter((entry) => entry.kind === "ingredient-create")
      .map((entry) => entry.id),
  );
  if (createdIds.size > 0) {
    const missing = [...createdIds].filter(
      (id) => !ingsAfter.some((ing) => ing.id === id),
    );
    console.log(
      `🔍 Post-check : ingredients créés présents = ${missing.length === 0 ? "oui" : `non (${missing.join(", ")})`}`,
    );
    if (missing.length > 0) process.exitCode = 1;
  }

  const groupsAfter = new Map<string, number>();
  for (const ing of ingsAfter) {
    const key = normalize(ing.name);
    groupsAfter.set(key, (groupsAfter.get(key) ?? 0) + 1);
  }
  const dupAfter = [...groupsAfter.entries()].filter(([, n]) => n > 1);
  console.log(
    `🔍 Post-check : doublons de nom normalisé = ${dupAfter.length} (préexistants : ${preexistingDupCount})`,
  );
  if (dupAfter.length > preexistingDupCount) process.exitCode = 1;
}

main().catch((err) => {
  console.error("❌", err);
  process.exit(1);
});
