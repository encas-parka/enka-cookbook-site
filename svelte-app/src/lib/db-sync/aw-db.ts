/**
 * aw-sync — EnkaPB Dexie Schema
 *
 * Central IndexedDB schema for the entire cookbook app.
 * Uses PocketBase conventions: primary key = `id`, timestamps = `updated`, `created`.
 *
 * The old AppDB (PocketBase) is preserved in `./db.ts` until the planning module
 * is migrated separately.
 *
 * @module aw-sync/db
 */

import Dexie, { type Table } from "dexie";
import type {
  Main,
  Products,
  Purchases,
  Recettes,
  Materiel,
  MaterielLoan,
  EventMateriel,
  Teamdocs,
  Locks,
  EventTodoRecord,
  ShareLinks,
} from "$lib/types/pb";
import type { PbDoc } from "./aw-types";
import type {
  IngredientsRecord,
  CategoriesRecord,
  TeamsRecord,
  UsersRecord,
} from "$lib/types/pb-generated";
import type {
  CachedIngredientNutrition,
  CachedIngredientPrice,
} from "$lib/types/ingredient-estimates";
import type { CachedMaterielCatalog } from "$lib/types/materiel-catalog-cache";

/**
 * Ligne brute de la collection `teams`, telle que le moteur de sync la met
 * en cache : `members`/`owners` restent des ids, `expand.members` porte les
 * utilisateurs résolus (noms affichés). `expand` est un champ de cache
 * uniquement — il n'est jamais construit par une écriture, donc jamais
 * envoyé à PocketBase.
 */
export type TeamsRow = TeamsRecord & {
  expand?: { members?: UsersRecord[] };
  /** Révision locale d'une écriture optimiste (ADR 0009 — révision locale _rev). */
  _rev?: number;
};

// =============================================================================
// STATIC DATA TYPES (Hugo)
// =============================================================================

/** Key-value row for Hugo static data (ingredients, recipe-info). */
export interface RecipeDataRow {
  key: string;
  data: unknown;
}

/** Key-value row for Hugo reference catalog (ingredients, recipe-info, metadata). */
export interface CatalogRow {
  key: string;
  data: unknown;
}

/**
 * Calculated product needs scoped to an event.
 * Persisted from event.meals → recipes → ingredients aggregation.
 * NOT from Hugo SSG — the name is historical.
 */
export interface ProductNeedRow {
  /** Composite ID: {productNameSlug}_{eventIdShort} — same as EnrichedProduct.id */
  id: string;
  /** Event ID (for Dexie indexing/scoping) */
  mainId: string;
  /** Ingredient ref (from recipe ingredient) */
  ingredientRef: string;
  /** Product display name */
  productName: string;
  /** Product type (e.g. "cremerie", "boucherie") */
  productType: string;
  /** Needs refrigeration */
  pF: boolean;
  /** Needs freezing */
  pS: boolean;
  /** Quantities needed per date (JSON-serialized Record<string, ByDateEntry>) */
  byDate: string;
  /** Total needed across all dates (JSON-serialized NumericQuantity[]) */
  totalNeededArray: string;
  /** Number of recipes using this product */
  nbRecipes: number;
  /** Total portions/servings */
  totalAssiettes: number;
  /** Display info per date (JSON-serialized Record<string, DateDisplayInfo>) */
  dateDisplayInfo: string;
  /** Timestamp for bridge change detection */
  updated: string;
  /** Creation timestamp */
  created: string;
}

// =============================================================================
// SYNC METADATA
// =============================================================================

/** Tracks the last successful delta sync per collection. */
export interface SyncMetaRow {
  collectionId: string;
  lastSync: string | null;
}

// =============================================================================
// JOIN LINKS CACHE
// =============================================================================

/** Cache des liens d'invitation déjà utilisés (linkId → eventId) */
export interface JoinLinkRow {
  linkId: string;
  eventId: string;
  joinedAt: string;
}

// =============================================================================
// TOMBSTONES (deletions)
// =============================================================================

/**
 * Tombstone locale — miroir de la collection serveur `deletions` (ADR 0006).
 * Chaque hard delete serveur inscrit une ligne ; le canal
 * `deletions` purge la ligne cible de sa table locale. Le canal ne fait que
 * ça : les stores continuent de lire leur table Dexie inchangée. Les
 * tombstones restent en table (miroir du serveur, purgées par le cron à 90 j
 * et par `purgeLocal` aux transitions d'identité) — les vider localement
 * ferait repartir le fallback « delta vide + local vide → full fetch » à
 * chaque revalidation.
 */
export interface DeletionRecord extends PbDoc {
  /** Collection PocketBase d'origine (`events`, `products`, …). */
  targetCollection: string;
  /** Id de la ligne supprimée côté serveur. */
  targetId: string;
  /** Transporteurs de grant figés au delete (règle API serveur). */
  users?: string[];
  teams?: string[];
  event?: string;
  publicData?: boolean;
}

// =============================================================================
// ENKA PB
// =============================================================================

/**
 * Nom de la base de l'ère PocketBase, distinct du nom Appwrite (`EnkaDB`) :
 * le cutover invalide ainsi tout cache hérité, sans dépendre du refus de
 * changement de clé primaire par Dexie (`$id` → `id`, Dexie v6).
 */
const DB_NAME = "EnkaPB";

export class EnkaPB extends Dexie {
  // --- Appwrite collections ---
  events!: Table<Main, string>;
  products!: Table<Products, string>;
  purchases!: Table<Purchases, string>;
  recipes!: Table<Recettes, string>;
  materiels!: Table<Materiel, string>;
  materielLoans!: Table<MaterielLoan, string>;
  eventMateriels!: Table<EventMateriel, string>;
  teamdocs!: Table<Teamdocs, string>;
  locks!: Table<Locks, string>;
  eventTodos!: Table<EventTodoRecord, string>;
  shareLinks!: Table<ShareLinks, string>;

  // --- Hugo static data ---
  recipeData!: Table<RecipeDataRow, string>;

  // --- Calculated product needs (from event.meals → recipes → ingredients) ---
  productNeeds!: Table<ProductNeedRow, string>;

  // --- Hugo reference catalog (ingredients, recipe-info) ---
  catalog!: Table<CatalogRow, string>;

  // --- Sync metadata ---
  syncMeta!: Table<SyncMetaRow, string>;

  // --- Join links cache ---
  joinLinks!: Table<JoinLinkRow, string>;

  // --- Teams (miroir brut PocketBase, `expand.members` en cache) ---
  teams!: Table<TeamsRow, string>;

  // --- Ingredients & Categories (pb-sync, remplace Hugo JSON) ---
  ingredients!: Table<IngredientsRecord, string>;
  categories!: Table<CategoriesRecord, string>;

  // --- Cache public de référence (hors moteur de sync) ---
  // Clé métier : `ref` pour la nutrition (une ligne par ref), `ref+quality`
  // pour les prix (une ligne par ref × qualité). Jamais purgé aux transitions
  // d'identité : aucune participante `purgeLocal` ne les déclare.
  ingredientNutrition!: Table<CachedIngredientNutrition, string>;
  ingredientPrices!: Table<CachedIngredientPrice, [string, string]>;
  materielCatalog!: Table<CachedMaterielCatalog, string>;

  // --- Tombstones deletes (ADR 0006) ---
  deletions!: Table<DeletionRecord, string>;

  constructor() {
    super(DB_NAME);

    // Dexie index syntax: "primaryKey, index1, index2, *multiEntryIndex"
    // id is the PocketBase primary key — used as Dexie outbound key.
    this.version(1).stores({
      events: "$id, status, createdBy, dateStart",
      products: "$id, mainId, productHugoUuid, store, status",
      purchases: "$id, mainId, *products, status, store",
      recipes: "$id, status, typeR, createdBy, lockedBy",
      materiels: "$id, type, status, owner, deleted",
      materielLoans: "$id, status, ownerId, eventId, startDate, endDate",
      eventMateriels: "$id, eventId, type, status, groupId",
      teamdocs: "$id, teamId, eventId, status",
      locks: "$id, userId, expiresAt",
      eventTodos: "$id, eventId, status, taskOn, priority",
      shareLinks: "$id, target_id, link_type, isActive",
      recipeData: "key",
      hugoProducts: "$id, mainId",
      syncMeta: "collectionId",
    });

    // v2: add catalog table for Hugo reference data
    this.version(2).stores({
      catalog: "key",
    });

    // v3: rename hugoProducts → productNeeds with richer schema
    this.version(3).stores({
      hugoProducts: null, // Drop old table
      productNeeds: "$id, mainId",
    });

    // v4: add joinLinks cache for share link optimization
    this.version(4).stores({
      joinLinks: "linkId",
    });

    // v5: add nativeTeams cache for Appwrite Teams API
    this.version(5).stores({
      nativeTeams: "$id",
    });

    // v6: rename PK from $id → id (PocketBase native field names)
    this.version(6).stores({
      events: "id, status, createdBy, dateStart",
      products: "id, mainId, productHugoUuid, store, status",
      purchases: "id, mainId, *products, status, store",
      recipes: "id, status, typeR, createdBy, lockedBy",
      materiels: "id, type, status, owner, deleted",
      materielLoans: "id, status, ownerId, eventId, startDate, endDate",
      eventMateriels: "id, eventId, type, status, groupId",
      teamdocs: "id, teamId, eventId, status",
      locks: "id, userId, expiresAt",
      eventTodos: "id, eventId, status, taskOn, priority",
      shareLinks: "id, target_id, link_type, isActive",
      recipeData: "key",
      productNeeds: "id, mainId",
      syncMeta: "collectionId",
      nativeTeams: "id",
      joinLinks: "linkId",
      catalog: "key",
    });

    // v7: add 'updated' index for delta sync + rename mainId → eventId (products/purchases)
    this.version(7).stores({
      events: "id, updated, status, createdBy, dateStart",
      products: "id, updated, eventId, productHugoUuid, store, status",
      purchases: "id, updated, eventId, *products, status, store",
      recipes: "id, updated, status, typeR, createdBy, lockedBy",
      materiels: "id, updated, type, status, owner, deleted",
      materielLoans:
        "id, updated, status, ownerId, eventId, startDate, endDate",
      eventMateriels: "id, updated, eventId, type, status, groupId",
      teamdocs: "id, updated, teamId, eventId, status",
      locks: "id, updated, userId, expiresAt",
      eventTodos: "id, updated, eventId, status, taskOn, priority",
      shareLinks: "id, updated, target_id, link_type, isActive",
      recipeData: "key",
      productNeeds: "id, updated, mainId",
      syncMeta: "collectionId",
      nativeTeams: "id, updated",
      joinLinks: "linkId",
      catalog: "key",
    });

    // v8: add ingredients + categories tables for pb-sync (remplace Hugo JSON)
    this.version(8).stores({
      events: "id, updated, status, createdBy, dateStart",
      products: "id, updated, eventId, productHugoUuid, store, status",
      purchases: "id, updated, eventId, *products, status, store",
      recipes: "id, updated, status, typeR, createdBy, lockedBy",
      materiels: "id, updated, type, status, owner, deleted",
      materielLoans:
        "id, updated, status, ownerId, eventId, startDate, endDate",
      eventMateriels: "id, updated, eventId, type, status, groupId",
      teamdocs: "id, updated, teamId, eventId, status",
      locks: "id, updated, userId, expiresAt",
      eventTodos: "id, updated, eventId, status, taskOn, priority",
      shareLinks: "id, updated, target_id, link_type, isActive",
      recipeData: "key",
      productNeeds: "id, updated, mainId",
      syncMeta: "collectionId",
      nativeTeams: "id, updated",
      joinLinks: "linkId",
      catalog: "key",
      ingredients: "id, updated, name, type",
      categories: "id, updated, name, type",
    });

    // v9: rename productHugoUuid → ingredientRef (field rename in PB schema)
    // Dexie will recreate the products index with the new name.
    this.version(9).stores({
      products: "id, updated, eventId, ingredientRef, store, status",
    });

    // v10: delta-sync cursors move to persisted syncMeta rows (scoped cursors).
    // No schema change — bumping the version marks the cursor-semantics change:
    // clients reopen every scope with no cursor, so the next online sync
    // performs one full fetch per scope, healing partial caches left behind
    // by the old table-derived cursor.
    this.version(10).stores({});

    // v11: table `deletions` — tombstones deletes serveur (ADR 0006, spec
    // §8.1). Canal lib-internal : purge des lignes cibles à la réception.
    this.version(11).stores({
      deletions: "id, targetCollection, targetId, updated",
    });

    // v12: `teams` rejoint le moteur comme les autres collections — miroir
    // brut (record + `expand.members`), reconstruit par le premier full.
    // `nativeTeams` (forme enrichie persistée) disparaît sans transfert :
    // c'était un cache jetable.
    this.version(12).stores({
      teams: "id, updated",
      nativeTeams: null,
    });

    // v13: cache public de référence nutrition/prix, hors moteur de sync.
    // `ref` est la clé métier de la nutrition ; `[ref+quality]` celle des
    // prix. `updated` reste indexé pour la fraîcheur et un éventuel nettoyage.
    this.version(13).stores({
      ingredientNutrition: "ref, updated",
      ingredientPrices: "[ref+quality], ref, quality, updated",
    });

    // v14: cache public du catalogue materiel (ADR 0022), hors moteur de
    // sync comme nutrition/prix. `slug` est la cle metier ; `ref` y reste
    // un id PocketBase, resolu en slug par le service a la lecture.
    this.version(14).stores({
      materielCatalog: "slug, updated",
    });
  }
}

// =============================================================================
// SINGLETON
// =============================================================================

export const db = new EnkaPB();

// =============================================================================
// OPEN DÉFENSIF (portage du pattern oupla `ensureDbReady`)
// =============================================================================

let readyPromise: Promise<void> | null = null;

/**
 * Ouvre la base IndexedDB avec un reset défensif sur erreur d'open/migration.
 * Mémoïsé : plusieurs appels partagent le même `readyPromise`. À appeler au
 * boot client AVANT la première opération DB.
 *
 * Cas couvert : une base locale incompatible (version IndexedDB supérieure à
 * celle déclarée — ex. bump manuel pour forcer un wipe, ou schéma d'une autre
 * app sur le même origin). Sans cette garde, Dexie lève VersionError et TOUTES
 * les opérations (liveQuery des bridges comprises) échouent en silence côté
 * stores : la sync écrit, les lecteurs ne voient jamais les rows.
 *
 * Stratégie : si `open()` échoue, on drop la base — ce ne sont que des caches
 * de PocketBase, source de vérité serveur — puis on rouvre. Si le reopen
 * échoue aussi, on propage (IndexedDB corrompu au-delà du schéma applicatif).
 */
export function ensureDbReady(): Promise<void> {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    // SSR / environnements sans IndexedDB : rien à faire (jamais d'accès DB).
    if (typeof indexedDB === "undefined") return;

    try {
      await db.open();
      // Sanity check : Dexie déclare ses tables indépendamment des stores
      // réellement présents. Une base « ouverte » mais incohérente (version
      // montée manuellement, stores absents) doit déclencher le reset — sinon
      // les opérations échouent en silence (NotFoundError) et les bridges
      // liveQuery restent vides malgré une sync apparemment OK.
      const probe = db.tables[0];
      if (probe) await probe.limit(1).toArray();
    } catch (err) {
      console.error("[aw-db] Open failed, attempting full reset:", err);
      try {
        await db.delete();
      } catch (deleteErr) {
        console.error("[aw-db] Reset (delete) also failed:", deleteErr);
      }
      await db.open();
      console.warn(
        "[aw-db] Database reset successful — local cache rebuilt from scratch.",
      );
    }
  })();
  return readyPromise;
}

// =============================================================================
// CLEANUP OLD CACHES
// =============================================================================

/**
 * Bases d'une ère précédente supprimées par nom exact : un match par préfixe
 * pourrait emporter la base courante, qui partage le même radical.
 */
const LEGACY_DB_NAMES = ["EnkaDB"];

const OLD_DB_PREFIXES = [
  "products-cache",
  "events-cache",
  "recipes-cache",
  "materiel-cache",
  "event-materiel-cache",
  "recipe-data-cache",
];

/**
 * Deletes caches from previous eras on first launch: the Appwrite-era
 * `EnkaDB` (the PocketBase-era base is `EnkaPB`) and the per-store databases
 * that predate the unified schema. Safe to call multiple times — no-op if the
 * old caches don't exist or are already gone.
 */
export async function cleanupLegacyCaches(): Promise<void> {
  if (typeof indexedDB === "undefined" || !("databases" in indexedDB)) return;

  try {
    const databases = await indexedDB.databases();
    for (const info of databases) {
      const name = info.name;
      if (
        name &&
        (LEGACY_DB_NAMES.includes(name) ||
          OLD_DB_PREFIXES.some((prefix) => name.startsWith(prefix)))
      ) {
        indexedDB.deleteDatabase(name);
        console.log(`[aw-sync] Legacy cache deleted: ${name}`);
      }
    }
  } catch {
    // Non-blocking — old caches may be locked or unavailable
  }
}
