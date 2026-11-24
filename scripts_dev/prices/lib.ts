// scripts_dev/prices/lib.ts — règles partagées du build prix v1.1.
//
// Supprimer quand : le seed prix est importé et le protocole v1 remplacé.
// Obsolète si : source, schéma, agrégation ou seuils de confiance changent.

import { createHash } from "node:crypto";
import { createReadStream, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";

export const PROTOCOL_VERSION = "1.2.0";
export const SOURCE = "open-prices";
export const DUMPS_BASE_URL = "https://prices.openfoodfacts.org/data";

export type Unit = "kg" | "l" | "unit";
export type Regime = "PRODUCT" | "CATEGORY";
export type Quality = "conventional" | "organic";
export type Confidence = "A" | "B" | "C" | "D";
export type UnpricedReason =
  "composite" | "no-category" | "non-food" | "duplicate" | "insufficient-data";

export type DumpKind = "prices" | "products" | "locations";

export const DUMP_URLS: Record<DumpKind, string> = {
  prices: `${DUMPS_BASE_URL}/prices.jsonl.gz`,
  products: `${DUMPS_BASE_URL}/products.jsonl.gz`,
  locations: `${DUMPS_BASE_URL}/locations.jsonl.gz`,
};

/** Nom de fichier local du dump, stable entre deux runs. */
export function dumpFilename(kind: DumpKind, snapshotDate: string): string {
  switch (kind) {
    case "prices":
      return `open-prices-${snapshotDate}.jsonl.gz`;
    case "products":
      return `open-prices-${snapshotDate}-products.jsonl.gz`;
    case "locations":
      return `open-prices-${snapshotDate}-locations.jsonl.gz`;
  }
}

export interface DumpFileMeta {
  url: string;
  filename: string;
  sha256: string;
  bytes: number;
}

export interface DumpsMeta {
  snapshotDate: string;
  fetchedAt: string;
  files: Record<DumpKind, DumpFileMeta>;
}

export interface DumpPrice {
  id: number;
  type: string;
  product: number | null;
  location: number | null;
  category_tag: string | null;
  labels_tags: string[] | null;
  price: string | number;
  price_per: string | null;
  price_is_discounted: boolean;
  currency: string;
  date: string | null;
  duplicate_of: number | null;
}

export interface DumpProduct {
  id: number;
  code: string | null;
  product_name: string | null;
  product_quantity: number | null;
  product_quantity_unit: string | null;
  quantity: string | null;
  labels_tags: string[] | null;
  categories_tags: string[] | null;
}

export interface DumpLocation {
  id: number;
  osm_address_country_code: string | null;
}

export interface CatalogueEntry {
  u: string;
  n: string;
  t: string;
  pF?: boolean;
  a?: string[];
}

interface BaseCurationItem {
  ref: string;
  name: string;
  type: string;
  pF?: boolean;
  note?: string;
}

export interface PricedItem extends BaseCurationItem {
  regime: Regime;
  categoryTag: string;
  excludeTags?: string[];
  unit: Unit;
  sanity?: [number, number];
  minQuantity?: number;
  eggPack?: boolean;
  minUnitCount?: number;
  maxUnitCount?: number;
}

export interface UnpricedItem extends BaseCurationItem {
  regime: "unpriced";
  reason: UnpricedReason;
}

export type CurationItem = PricedItem | UnpricedItem;

export interface Curation {
  protocolVersion: string;
  country: string;
  currency: string;
  periodMonths: number;
  minSample: number;
  /**
   * Plancher de publication d'une ligne de qualité : en dessous, aucune
   * ligne. Entre ce plancher et `minSample`, la ligne est publiée en
   * confiance D (estimation indicative).
   * Défaut : 2.
   */
  minPublishSample?: number;
  capPerProduct: number;
  items: CurationItem[];
}

export interface SeedRow {
  ref: string;
  country: string;
  currency: string;
  quality: Quality;
  pricePer: Unit;
  median: number;
  p10: number;
  p90: number;
  sampleCount: number;
  productCount: number | null;
  storeCount: number;
  periodFrom: string;
  periodTo: string;
  confidence: Confidence;
  source: typeof SOURCE;
  sourceRef: string;
  snapshotDate: string;
  computedAt: string;
  protocolVersion: string;
}

/** Prix normalisé dans l'unité curée de l'ingrédient. */
export interface PriceRecord {
  /** Id du prix dans le dump : départage déterministe des ex æquo. */
  id: number;
  value: number;
  date: string;
  /** Code EAN (ou `id:<n>` de repli) ; null en régime CATEGORY. */
  productKey: string | null;
  locationId: number;
}

export type CapGroup = "product" | "store";

export interface ReadStats {
  total: number;
  fr: number;
  currency: number;
  window: number;
  matched: number;
}

export interface RefDiagnostics {
  matched: number;
  excludedTag: number;
  excludedQuantity: number;
  excludedUnit: number;
  excludedSanity: number;
  conventional: number;
  organic: number;
}

export interface QualityResult {
  quality: Quality;
  sampleCount: number;
  productCount: number | null;
  storeCount: number;
  median: number;
  p10: number;
  p90: number;
  /** Médiane avant cap, pour l'audit du protocole. */
  allMedian: number;
  allCount: number;
  /** Médiane d'une observation par produit (ou par magasin), base de stabilité. */
  oneMedian: number;
  stable: boolean;
  /** Part des prix du groupe le plus observé, avant cap. */
  topShare: number;
  periodFrom: string;
  periodTo: string;
  confidence: Confidence;
}

export interface RefResult {
  item: PricedItem;
  diagnostics: RefDiagnostics;
  /** Vide si aucun échantillon capé n'atteint le seuil, même en repli qualité. */
  qualities: QualityResult[];
}

export interface AggregateResult {
  refs: RefResult[];
  read: ReadStats;
}

export interface Issue {
  level: "error" | "warning";
  message: string;
}

export async function* readJsonlGz<T>(path: string): AsyncGenerator<T> {
  const rl = createInterface({
    input: createReadStream(path).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    yield JSON.parse(line) as T;
  }
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

/** Fenêtre glissante de `months` mois se terminant le jour du snapshot. */
export function periodWindow(
  snapshotDate: string,
  months: number,
): { from: string; to: string } {
  const end = new Date(`${snapshotDate}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) {
    throw new Error(`Date de snapshot invalide : ${snapshotDate}`);
  }
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() - months);
  const lastDay = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0),
  ).getUTCDate();
  end.setUTCDate(Math.min(day, lastDay));
  return { from: end.toISOString().slice(0, 10), to: snapshotDate };
}

function normUnit(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function toBase(
  amount: number,
  unit: string,
): { amount: number; unit: "kg" | "l" } | null {
  switch (unit) {
    case "g":
      return { amount: amount / 1000, unit: "kg" };
    case "mg":
      return { amount: amount / 1_000_000, unit: "kg" };
    case "kg":
      return { amount, unit: "kg" };
    case "ml":
      return { amount: amount / 1000, unit: "l" };
    case "cl":
      return { amount: amount / 100, unit: "l" };
    case "l":
      return { amount, unit: "l" };
    default:
      return null;
  }
}

/**
 * Quantité de l'emballage en kg ou l.
 * Priorité à `product_quantity` + unité, repli sur `quantity` textuel
 * (`320 g`, `2 x 500 g`, `1,5 l`).
 */
export function parseMassOrVolume(
  product: DumpProduct,
): { amount: number; unit: "kg" | "l" } | null {
  const pq = Number(product.product_quantity ?? 0);
  const pqu = normUnit(product.product_quantity_unit);
  if (pq > 0) {
    const base = toBase(pq, pqu);
    if (base) return base;
  }

  const q = (product.quantity ?? "").trim();
  if (!q) return null;

  const multi = q.match(
    /(\d+)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|mg|l|ml|cl)\b/i,
  );
  if (multi) {
    const count = Number(multi[1]);
    const per = Number(multi[2].replace(",", "."));
    const base = toBase(per, multi[3].toLowerCase());
    if (base) return { amount: count * base.amount, unit: base.unit };
  }

  const simple = q.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|mg|l|ml|cl)\b/i);
  if (simple) {
    const amount = Number(simple[1].replace(",", "."));
    return toBase(amount, simple[2].toLowerCase());
  }

  return null;
}

/**
 * Nombre d'œufs d'une boîte.
 * `product_quantity` vaut souvent 0 sur les œufs : le compte vient de
 * `quantity` (`12 pcs`, `10 œufs`, `6 x 60 g`) ou du nom, sinon du poids
 * (~55 g par œuf).
 */
export function parseEggCount(product: DumpProduct): number | null {
  const texts = [product.quantity, product.product_name].filter(
    (x): x is string => Boolean(x && x.trim()),
  );

  for (const text of texts) {
    const multi = text.match(/(\d+)\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:g|kg)\b/i);
    if (multi) return Number(multi[1]);
    const named = text.match(/(\d+)\s*(?:gros\s+)?(?:œufs?|oeufs?)\b/i);
    if (named) return Number(named[1]);
    const packed = text.match(/(\d+)\s*(?:pcs|pi[eè]ces?|unit[eé]s?)\b/i);
    if (packed) return Number(packed[1]);
    const times = text.match(/\bx\s*(\d+)\b/i);
    if (times) return Number(times[1]);
  }

  const pq = Number(product.product_quantity ?? 0);
  const pqu = normUnit(product.product_quantity_unit);
  if (pq > 0 && pqu === "g") {
    const count = Math.round(pq / 55);
    if (count >= 1) return count;
  }

  return null;
}

const DEFAULT_SANITY_BY_TYPE: Record<string, [number, number]> = {
  epices: [0.5, 5000],
  animaux: [1, 200],
  lof: [0.2, 80],
  frais: [0.2, 100],
  legumes: [0.1, 100],
  sec: [0.1, 80],
  sucres: [0.1, 50],
  autres: [0.1, 500],
};

const DEFAULT_UNIT_SANITY: [number, number] = [0.01, 100];
const FALLBACK_SANITY: [number, number] = [0.05, 200];

export function sanityBounds(item: PricedItem): [number, number] {
  if (item.sanity) return item.sanity;
  if (item.unit === "unit") return DEFAULT_UNIT_SANITY;
  return DEFAULT_SANITY_BY_TYPE[item.type] ?? FALLBACK_SANITY;
}

/**
 * Format minimal retenu pour un ingrédient : un petit format coûte plus cher
 * au kg et fausse la borne haute. Les épices et le vrac n'ont pas de plancher.
 */
export function minQuantityFor(item: PricedItem): number {
  if (item.minQuantity !== undefined) return item.minQuantity;
  if (item.unit === "unit") return 0;
  if (item.type === "epices") return 0;
  if (item.pF) return 0;
  return 0.25;
}

export function parsePack(
  product: DumpProduct,
  item: PricedItem,
): { amount: number; unit: Unit } | null {
  if (item.unit === "unit") {
    if (!item.eggPack) return null;
    const count = parseEggCount(product);
    if (!count) return null;
    if (item.minUnitCount !== undefined && count < item.minUnitCount) {
      return null;
    }
    if (item.maxUnitCount !== undefined && count > item.maxUnitCount) {
      return null;
    }
    return { amount: count, unit: "unit" };
  }

  const parsed = parseMassOrVolume(product);
  if (!parsed || parsed.unit !== item.unit) return null;
  const floor = minQuantityFor(item);
  if (floor > 0 && parsed.amount < floor) return null;
  return parsed;
}

const ORGANIC_TAGS = new Set([
  "en:organic",
  "en:eu-organic",
  "en:organic-eggs",
]);

export function isOrganicTags(
  tags: readonly string[] | null | undefined,
): boolean {
  if (!tags) return false;
  return tags.some((tag) => ORGANIC_TAGS.has(tag) || tag.startsWith("fr:ab-"));
}

export function hasExcludedTag(
  categories: readonly string[],
  excludeTags: readonly string[] | undefined,
): boolean {
  if (!excludeTags || excludeTags.length === 0) return false;
  return excludeTags.some((tag) => categories.includes(tag));
}

export function unitFromPricePer(
  value: string | null | undefined,
): Unit | null {
  switch ((value ?? "").trim().toUpperCase()) {
    case "KILOGRAM":
      return "kg";
    case "LITER":
      return "l";
    case "UNIT":
      return "unit";
    default:
      return null;
  }
}

export function isPlausible(value: number, item: PricedItem): boolean {
  const [min, max] = sanityBounds(item);
  return Number.isFinite(value) && value >= min && value <= max;
}

/** Quantile interpolé sur un tableau déjà trié. */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  return next !== undefined
    ? sorted[base] + rest * (next - sorted[base])
    : sorted[base];
}

export function median(values: readonly number[]): number {
  return quantile(
    [...values].sort((a, b) => a - b),
    0.5,
  );
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function compareRecords(a: PriceRecord, b: PriceRecord): number {
  return a.date.localeCompare(b.date) || a.id - b.id;
}

/**
 * Déduplication `(produit ou catégorie, magasin, date)` : on garde le prix
 * d'id le plus faible (soumission la plus ancienne), choix déterministe.
 */
export function dedupeRecords(records: readonly PriceRecord[]): PriceRecord[] {
  const byKey = new Map<string, PriceRecord>();
  for (const record of records) {
    const key = `${record.productKey ?? ""}|${record.locationId}|${record.date}`;
    const previous = byKey.get(key);
    if (!previous || record.id < previous.id) byKey.set(key, record);
  }
  return [...byKey.values()];
}

function groupKeyOf(record: PriceRecord, group: CapGroup): string {
  return group === "product"
    ? (record.productKey ?? `id:${record.id}`)
    : String(record.locationId);
}

/**
 * Cap par groupe (produit pour PRODUCT, magasin pour CATEGORY), avec un
 * échantillonnage régulier dans le temps : les groupes sous le cap sont
 * conservés intégralement ; au-delà, on prend `cap` prix régulièrement
 * espacés sur la période.
 */
export function capRecords(
  records: readonly PriceRecord[],
  cap: number,
  group: CapGroup,
): PriceRecord[] {
  if (cap < 2) throw new Error(`capPerProduct doit être >= 2 (reçu ${cap})`);
  const byGroup = new Map<string, PriceRecord[]>();
  for (const record of records) {
    const key = groupKeyOf(record, group);
    const list = byGroup.get(key) ?? [];
    list.push(record);
    byGroup.set(key, list);
  }

  const out: PriceRecord[] = [];
  for (const list of byGroup.values()) {
    list.sort(compareRecords);
    if (list.length <= cap) {
      out.push(...list);
      continue;
    }
    const step = (list.length - 1) / (cap - 1);
    for (let i = 0; i < cap; i++) out.push(list[Math.round(i * step)]);
  }
  return out;
}

export interface Stats {
  n: number;
  median: number;
  p10: number;
  p90: number;
  from: string;
  to: string;
}

interface QualityCandidate {
  quality: Quality;
  deduped: PriceRecord[];
  all: Stats;
  capped: Stats;
  oneMedian: number;
  stable: boolean;
  productCount: number | null;
  storeCount: number;
}

export function stats(records: readonly PriceRecord[]): Stats | null {
  if (records.length === 0) return null;
  const values = records.map((r) => r.value).sort((a, b) => a - b);
  const dates = records.map((r) => r.date).sort();
  return {
    n: values.length,
    median: round2(quantile(values, 0.5)),
    p10: round2(quantile(values, 0.1)),
    p90: round2(quantile(values, 0.9)),
    from: dates[0],
    to: dates[dates.length - 1],
  };
}

/** Médiane des médianes par groupe : une observation par produit (ou magasin). */
export function oneMedianPerGroup(
  records: readonly PriceRecord[],
  group: CapGroup,
): number | null {
  const byGroup = new Map<string, number[]>();
  for (const record of records) {
    const key = groupKeyOf(record, group);
    const list = byGroup.get(key) ?? [];
    list.push(record.value);
    byGroup.set(key, list);
  }
  if (byGroup.size === 0) return null;
  const medians = [...byGroup.values()].map((values) => median(values));
  return round2(median(medians));
}

/** Seuil de stabilité : écart relatif > 20 % entre cap et une obs./groupe. */
export function isStable(
  cappedMedian: number,
  oneMedian: number,
  threshold = 0.2,
): boolean {
  if (!Number.isFinite(cappedMedian) || !Number.isFinite(oneMedian)) {
    return false;
  }
  if (oneMedian <= 0) return false;
  return Math.abs(cappedMedian - oneMedian) / oneMedian <= threshold;
}

export function computeConfidence(args: {
  regime: Regime;
  sampleCount: number;
  productCount: number | null;
  storeCount: number;
  stable: boolean;
  /** Seuil des grades A/B/C ; sous ce seuil, la ligne est en D. */
  minSample: number;
  /** Plancher de publication : en dessous, aucune ligne. */
  minPublishSample: number;
}): Confidence | null {
  const {
    regime,
    sampleCount,
    productCount,
    storeCount,
    stable,
    minSample,
    minPublishSample,
  } = args;
  if (sampleCount < minPublishSample) return null;
  if (sampleCount < minSample) return "D";

  const products = productCount ?? 0;
  const enoughProducts = (floor: number) =>
    regime === "CATEGORY" || products >= floor;

  let level: Confidence;
  if (sampleCount >= 50 && storeCount >= 10 && enoughProducts(10)) {
    level = "A";
  } else if (sampleCount >= 20 && storeCount >= 5 && enoughProducts(5)) {
    level = "B";
  } else {
    level = "C";
  }

  if (!stable && level === "A") return "B";
  if (!stable && level === "B") return "C";
  return level;
}

/** Plancher de publication d'une ligne de qualité (défaut 2). */
export function minPublishSampleOf(
  curation: Pick<Curation, "minPublishSample">,
): number {
  return curation.minPublishSample ?? 2;
}

export function productKeyOf(product: DumpProduct): string {
  const code = product.code?.trim();
  return code ? code : `id:${product.id}`;
}

function countDistinct<T>(
  items: readonly T[],
  key: (item: T) => string | null,
): number {
  const set = new Set<string>();
  for (const item of items) {
    const value = key(item);
    if (value !== null) set.add(value);
  }
  return set.size;
}

function dominantShare(
  records: readonly PriceRecord[],
  group: CapGroup,
): number {
  if (records.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const record of records) {
    const key = groupKeyOf(record, group);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Math.max(...counts.values()) / records.length;
}

export interface AggregateInput {
  prices: Iterable<DumpPrice> | AsyncIterable<DumpPrice>;
  products: Map<number, DumpProduct>;
  frLocations: Set<number>;
  curation: Curation;
  window: { from: string; to: string };
}

interface Bucket {
  conventional: PriceRecord[];
  organic: PriceRecord[];
}

function emptyDiagnostics(): RefDiagnostics {
  return {
    matched: 0,
    excludedTag: 0,
    excludedQuantity: 0,
    excludedUnit: 0,
    excludedSanity: 0,
    conventional: 0,
    organic: 0,
  };
}

export async function aggregate(
  input: AggregateInput,
): Promise<AggregateResult> {
  const { curation, window } = input;

  const byTagProduct = new Map<string, PricedItem[]>();
  const byTagCategory = new Map<string, PricedItem[]>();
  const buckets = new Map<string, Bucket>();
  const diagnostics = new Map<string, RefDiagnostics>();

  for (const item of curation.items) {
    if (item.regime === "unpriced") continue;
    buckets.set(item.ref, { conventional: [], organic: [] });
    diagnostics.set(item.ref, emptyDiagnostics());
    const index = item.regime === "PRODUCT" ? byTagProduct : byTagCategory;
    const list = index.get(item.categoryTag) ?? [];
    list.push(item);
    index.set(item.categoryTag, list);
  }

  const read: ReadStats = {
    total: 0,
    fr: 0,
    currency: 0,
    window: 0,
    matched: 0,
  };

  for await (const price of input.prices) {
    read.total++;
    if (price.type !== "PRODUCT" && price.type !== "CATEGORY") continue;

    const locationId = price.location;
    if (locationId === null || locationId === undefined) continue;
    if (!input.frLocations.has(locationId)) continue;
    read.fr++;

    if (price.currency !== curation.currency) continue;
    read.currency++;

    const date = price.date;
    if (!date || date < window.from || date > window.to) continue;
    if (price.duplicate_of !== null && price.duplicate_of !== undefined) {
      continue;
    }
    if (price.price_is_discounted === true) continue;
    read.window++;

    if (price.type === "PRODUCT") {
      const product =
        price.product === null ? undefined : input.products.get(price.product);
      if (!product) continue;
      const categories = product.categories_tags ?? [];

      const matchedItems = new Set<PricedItem>();
      for (const category of categories) {
        for (const item of byTagProduct.get(category) ?? []) {
          matchedItems.add(item);
        }
      }
      if (matchedItems.size === 0) continue;
      read.matched++;

      const organic =
        isOrganicTags(product.labels_tags) ||
        isOrganicTags(product.categories_tags);

      for (const item of matchedItems) {
        const diag = diagnostics.get(item.ref)!;
        diag.matched++;

        if (hasExcludedTag(categories, item.excludeTags)) {
          diag.excludedTag++;
          continue;
        }
        const pack = parsePack(product, item);
        if (!pack) {
          diag.excludedQuantity++;
          continue;
        }
        const value = Number(price.price) / pack.amount;
        if (!isPlausible(value, item)) {
          diag.excludedSanity++;
          continue;
        }

        const bucket = buckets.get(item.ref)!;
        const record: PriceRecord = {
          id: price.id,
          value,
          date,
          productKey: productKeyOf(product),
          locationId,
        };
        if (organic) {
          bucket.organic.push(record);
          diag.organic++;
        } else {
          bucket.conventional.push(record);
          diag.conventional++;
        }
      }
      continue;
    }

    const categoryTag = price.category_tag;
    if (!categoryTag) continue;
    const items = byTagCategory.get(categoryTag);
    if (!items) continue;
    read.matched++;

    const unit = unitFromPricePer(price.price_per);
    const organic = isOrganicTags(price.labels_tags);

    for (const item of items) {
      const diag = diagnostics.get(item.ref)!;
      diag.matched++;

      if (unit !== item.unit) {
        diag.excludedUnit++;
        continue;
      }
      // `price` est déjà exprimé par `price_per` : ne pas diviser par
      // `receipt_quantity`, qui est la quantité achetée.
      const value = Number(price.price);
      if (!isPlausible(value, item)) {
        diag.excludedSanity++;
        continue;
      }

      const bucket = buckets.get(item.ref)!;
      const record: PriceRecord = {
        id: price.id,
        value,
        date,
        productKey: null,
        locationId,
      };
      if (organic) {
        bucket.organic.push(record);
        diag.organic++;
      } else {
        bucket.conventional.push(record);
        diag.conventional++;
      }
    }
  }

  const refs: RefResult[] = [];
  for (const item of curation.items) {
    if (item.regime === "unpriced") continue;
    const bucket = buckets.get(item.ref)!;
    const group: CapGroup = item.regime === "PRODUCT" ? "product" : "store";
    const candidates: QualityCandidate[] = [];

    for (const quality of ["conventional", "organic"] as const) {
      const raw = bucket[quality];
      if (raw.length === 0) continue;

      const deduped = dedupeRecords(raw);
      const all = stats(deduped);
      const capped = stats(capRecords(deduped, curation.capPerProduct, group));
      const oneMedian = oneMedianPerGroup(deduped, group);
      if (!all || !capped || oneMedian === null) continue;

      candidates.push({
        quality,
        deduped,
        all,
        capped,
        oneMedian,
        stable: isStable(capped.median, oneMedian),
        productCount:
          group === "product"
            ? countDistinct(deduped, (record) => record.productKey)
            : null,
        storeCount: countDistinct(deduped, (record) =>
          record.locationId === null ? null : String(record.locationId),
        ),
      });
    }

    const minPublish = minPublishSampleOf(curation);
    const qualities: QualityResult[] = [];
    for (const candidate of candidates) {
      const confidence = computeConfidence({
        regime: item.regime,
        sampleCount: candidate.capped.n,
        productCount: candidate.productCount,
        storeCount: candidate.storeCount,
        stable: candidate.stable,
        minSample: curation.minSample,
        minPublishSample: minPublish,
      });
      if (!confidence) continue;

      qualities.push({
        quality: candidate.quality,
        sampleCount: candidate.capped.n,
        productCount: candidate.productCount,
        storeCount: candidate.storeCount,
        median: candidate.capped.median,
        p10: candidate.capped.p10,
        p90: candidate.capped.p90,
        allMedian: candidate.all.median,
        allCount: candidate.all.n,
        oneMedian: candidate.oneMedian,
        stable: candidate.stable,
        topShare: dominantShare(candidate.deduped, group),
        periodFrom: candidate.capped.from,
        periodTo: candidate.capped.to,
        confidence,
      });
    }

    refs.push({ item, diagnostics: diagnostics.get(item.ref)!, qualities });
  }

  return { refs, read };
}

/** Refs d'ingrédients utilisées dans les recettes Hugo (frontmatter). */
export function readRecipeRefs(
  contentDir: string,
): Map<string, { count: number; name: string }> {
  const used = new Map<string, { count: number; name: string }>();
  let entries: string[];
  try {
    entries = readdirSync(contentDir);
  } catch {
    return used;
  }

  for (const entry of entries) {
    const md = join(contentDir, entry, "index.md");
    let raw: string;
    try {
      if (!statSync(md).isFile()) continue;
      raw = readFileSync(md, "utf-8");
    } catch {
      continue;
    }
    const frontmatter = /^---\n([\s\S]*?)\n---/.exec(raw)?.[1] ?? "";
    let current = "";
    for (const line of frontmatter.split("\n")) {
      const uuid = /^\s*-\s*uuid:\s*(\S+)/.exec(line);
      if (uuid) {
        // Certaines recettes portent `uuid: ''` : ne pas fabriquer une ref vide.
        current = uuid[1].trim().replace(/^["']|["']$/g, "");
        continue;
      }
      const name = /^\s*name:\s*(.+)$/.exec(line);
      if (name && current) {
        const existing = used.get(current) ?? {
          count: 0,
          name: name[1].trim(),
        };
        existing.count++;
        existing.name = name[1].trim();
        used.set(current, existing);
        current = "";
      }
    }
  }
  return used;
}

const REGIMES = new Set(["PRODUCT", "CATEGORY", "unpriced"]);
const UNITS = new Set(["kg", "l", "unit"]);
const REASONS = new Set([
  "composite",
  "no-category",
  "non-food",
  "duplicate",
  "insufficient-data",
]);

export function validateCuration(
  curation: Curation,
  catalogueRefs: Set<string>,
  coverage: "warning" | "error" | "off" = "warning",
): Issue[] {
  const issues: Issue[] = [];
  const error = (message: string) => issues.push({ level: "error", message });
  const warning = (message: string) =>
    issues.push({ level: "warning", message });

  if (curation.protocolVersion !== PROTOCOL_VERSION) {
    error(`protocolVersion ${curation.protocolVersion} != ${PROTOCOL_VERSION}`);
  }
  if (!curation.country) error("country vide");
  if (!curation.currency) error("currency vide");
  if (!Number.isInteger(curation.periodMonths) || curation.periodMonths <= 0) {
    error("periodMonths doit être un entier > 0");
  }
  if (!Number.isInteger(curation.minSample) || curation.minSample < 2) {
    error("minSample doit être un entier >= 2");
  }
  if (curation.minPublishSample !== undefined) {
    if (
      !Number.isInteger(curation.minPublishSample) ||
      curation.minPublishSample < 2 ||
      curation.minPublishSample > curation.minSample
    ) {
      error("minPublishSample doit être un entier entre 2 et minSample");
    }
  }
  if (!Number.isInteger(curation.capPerProduct) || curation.capPerProduct < 2) {
    error("capPerProduct doit être un entier >= 2");
  }
  if (!Array.isArray(curation.items) || curation.items.length === 0) {
    error("items vide");
    return issues;
  }

  const seen = new Set<string>();
  for (const item of curation.items) {
    const where = item.ref || "(ref vide)";
    if (!item.ref) error("item sans ref");
    if (seen.has(item.ref)) error(`${where}: ref en double`);
    seen.add(item.ref);
    if (!catalogueRefs.has(item.ref)) {
      error(`${where}: ref absente du catalogue`);
    }
    if (!item.name) error(`${where}: name vide`);
    if (!REGIMES.has(item.regime)) {
      error(`${where}: regime invalide (${item.regime})`);
      continue;
    }

    if (item.regime === "unpriced") {
      if (!REASONS.has(item.reason)) {
        error(`${where}: raison inconnue (${item.reason})`);
      }
      continue;
    }

    if (!item.categoryTag || !item.categoryTag.includes(":")) {
      error(`${where}: categoryTag OFF manquant`);
    }
    if (!UNITS.has(item.unit)) {
      error(`${where}: unité invalide (${item.unit})`);
    }
    if (item.regime === "PRODUCT" && item.unit === "unit" && !item.eggPack) {
      error(
        `${where}: unit=unit exige eggPack en PRODUCT (parsing du conditionnement)`,
      );
    }
    if (item.eggPack && item.unit !== "unit") {
      error(`${where}: eggPack exige unit=unit`);
    }
    if (item.sanity) {
      const [low, high] = item.sanity;
      if (
        !Number.isFinite(low) ||
        !Number.isFinite(high) ||
        low <= 0 ||
        high <= low
      ) {
        error(`${where}: sanity invalide`);
      }
    }
    if (
      item.minQuantity !== undefined &&
      (!Number.isFinite(item.minQuantity) || item.minQuantity < 0)
    ) {
      error(`${where}: minQuantity invalide`);
    }
    if (
      item.minUnitCount !== undefined &&
      item.maxUnitCount !== undefined &&
      item.minUnitCount > item.maxUnitCount
    ) {
      error(`${where}: minUnitCount > maxUnitCount`);
    }
    if (item.regime === "CATEGORY" && item.excludeTags?.length) {
      warning(
        `${where}: excludeTags ignoré en CATEGORY (le prix ne porte pas de catégories produit)`,
      );
    }
    if (item.regime === "CATEGORY" && item.minQuantity !== undefined) {
      warning(
        `${where}: minQuantity ignoré en CATEGORY (le prix n'a pas de quantité produit)`,
      );
    }
  }

  const missing = [...catalogueRefs].filter((ref) => !seen.has(ref));
  if (missing.length > 0 && coverage !== "off") {
    const message = `${missing.length} refs du catalogue sans entrée de curation`;
    if (coverage === "error") error(message);
    else warning(message);
  }

  return issues;
}

export interface SeedValidationOptions {
  curation: Curation;
  catalogueRefs: Set<string>;
  meta?: DumpsMeta;
  window?: { from: string; to: string };
}

export function validateSeed(
  seed: readonly SeedRow[],
  options: SeedValidationOptions,
): Issue[] {
  const issues: Issue[] = [];
  const error = (message: string) => issues.push({ level: "error", message });

  const pricedItems = new Map<string, PricedItem>();
  for (const item of options.curation.items) {
    if (item.regime !== "unpriced") pricedItems.set(item.ref, item);
  }

  const seen = new Set<string>();
  const minPublish = minPublishSampleOf(options.curation);
  for (const row of seed) {
    const where = `${row.ref}/${row.quality}`;
    const item = pricedItems.get(row.ref);
    if (!item) {
      error(`${where}: ref non curée comme priced`);
      continue;
    }

    const key = `${row.ref}|${row.country}|${row.quality}`;
    if (seen.has(key)) error(`${where}: ligne en double`);
    seen.add(key);

    if (!options.catalogueRefs.has(row.ref)) {
      error(`${where}: ref absente du catalogue`);
    }
    if (row.country !== options.curation.country) {
      error(`${where}: country ${row.country} != ${options.curation.country}`);
    }
    if (row.currency !== options.curation.currency) {
      error(
        `${where}: currency ${row.currency} != ${options.curation.currency}`,
      );
    }
    if (row.quality !== "conventional" && row.quality !== "organic") {
      error(`${where}: quality invalide`);
    }
    if (row.pricePer !== item.unit) {
      error(`${where}: pricePer ${row.pricePer} != unit ${item.unit}`);
    }
    if (!Number.isFinite(row.median) || row.median <= 0) {
      error(`${where}: median invalide`);
    }
    if (!(row.p10 <= row.median && row.median <= row.p90)) {
      error(`${where}: p10 <= median <= p90 violé`);
    }
    if (!Number.isInteger(row.sampleCount) || row.sampleCount < minPublish) {
      error(`${where}: sampleCount < ${minPublish} (plancher de publication)`);
    }
    if (
      row.confidence === "D" &&
      row.sampleCount >= options.curation.minSample
    ) {
      error(`${where}: D exige n < minSample`);
    }
    if (
      row.confidence !== "D" &&
      row.sampleCount < options.curation.minSample
    ) {
      error(`${where}: ${row.confidence} exige n >= minSample`);
    }

    if (item.regime === "PRODUCT") {
      if (
        row.productCount === null ||
        !Number.isInteger(row.productCount) ||
        row.productCount < 1
      ) {
        error(`${where}: productCount requis en PRODUCT`);
      }
    } else if (row.productCount !== null) {
      error(`${where}: productCount doit être null en CATEGORY`);
    }

    if (!Number.isInteger(row.storeCount) || row.storeCount < 1) {
      error(`${where}: storeCount invalide`);
    }
    if (row.periodFrom > row.periodTo) {
      error(`${where}: periodFrom > periodTo`);
    }
    if (
      options.window &&
      (row.periodFrom < options.window.from || row.periodTo > options.window.to)
    ) {
      error(
        `${where}: période hors fenêtre ${options.window.from} → ${options.window.to}`,
      );
    }
    if (options.meta && row.snapshotDate !== options.meta.snapshotDate) {
      error(
        `${where}: snapshotDate ${row.snapshotDate} != ${options.meta.snapshotDate}`,
      );
    }
    if (row.source !== SOURCE) {
      error(`${where}: source ${row.source} != ${SOURCE}`);
    }
    if (row.protocolVersion !== options.curation.protocolVersion) {
      error(`${where}: protocolVersion incohérente`);
    }
    if (!row.sourceRef.includes(row.snapshotDate)) {
      error(`${where}: sourceRef ne cite pas la date du snapshot`);
    }

    if (row.confidence === "A") {
      if (row.sampleCount < 50) error(`${where}: A exige n >= 50`);
      if (row.storeCount < 10) error(`${where}: A exige >= 10 magasins`);
      if (item.regime === "PRODUCT" && (row.productCount ?? 0) < 10) {
        error(`${where}: A exige >= 10 produits`);
      }
    } else if (row.confidence === "B") {
      if (row.sampleCount < 20) error(`${where}: B exige n >= 20`);
      if (row.storeCount < 5) error(`${where}: B exige >= 5 magasins`);
      if (item.regime === "PRODUCT" && (row.productCount ?? 0) < 5) {
        error(`${where}: B exige >= 5 produits`);
      }
    } else if (row.confidence !== "C" && row.confidence !== "D") {
      error(`${where}: confidence invalide (${row.confidence})`);
    }
  }

  return issues;
}
