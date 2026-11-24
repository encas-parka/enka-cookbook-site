// scripts_dev/prices/tag-search.ts — index des tags OFF et recherche pour la curation.
//
// Usage:
//   bun run scripts_dev/prices/tag-search.ts --rebuild
//   bun run scripts_dev/prices/tag-search.ts "farine" [--product|--category] [--limit 20]
//   bun run scripts_dev/prices/tag-search.ts --tag en:common-wheat-flours
//
// L'index est calculé depuis les dumps figés par dumps.json et mis en cache
// dans .scratch/analysis/price-tag-index.json (gitignoré, reconstructible).
//
// Il sert à choisir un `categoryTag` et une unité sans deviner : nombre de
// prix FR/EUR sur 24 mois, produits/magasins, bio, unités dérivées, exemples
// de produits et co-tags (pour les exclusions de multi-attribution).

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  dumpFilename,
  isOrganicTags,
  parseEggCount,
  parseMassOrVolume,
  periodWindow,
  readJsonlGz,
  type DumpKind,
  type DumpLocation,
  type DumpPrice,
  type DumpProduct,
  type DumpsMeta,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const META_PATH = join(DIR, "dumps.json");
const INDEX_PATH = join(ROOT, ".scratch/analysis/price-tag-index.json");
const DATA_DIR = "/tmp";
const PERIOD_MONTHS = 24;

interface Sample {
  name: string;
  quantity: string | null;
}

interface CoTag {
  tag: string;
  products: number;
}

interface ProductTagInfo {
  prices: number;
  products: number;
  organic: number;
  units: Record<string, number>;
  samples: Sample[];
  coTags: CoTag[];
}

interface CategoryTagInfo {
  prices: number;
  organic: number;
  stores: number;
  units: Record<string, number>;
}

interface TagIndex {
  snapshotDate: string;
  from: string;
  to: string;
  productTags: Record<string, ProductTagInfo>;
  categoryTags: Record<string, CategoryTagInfo>;
}

function packLabel(product: DumpProduct): string | null {
  const quantity = product.quantity?.trim();
  if (quantity) return quantity;
  const pq = Number(product.product_quantity ?? 0);
  if (pq > 0) {
    const unit = product.product_quantity_unit?.trim() ?? "";
    return `${pq} ${unit}`.trim();
  }
  return null;
}

function derivedUnit(product: DumpProduct): "kg" | "l" | "unit" | "unknown" {
  const categories = product.categories_tags ?? [];
  const isEgg = categories.some(
    (tag) => tag === "en:chicken-eggs" || tag === "en:eggs",
  );
  if (isEgg && parseEggCount(product)) return "unit";
  const mass = parseMassOrVolume(product);
  return mass ? mass.unit : "unknown";
}

async function buildIndex(): Promise<TagIndex> {
  const meta = JSON.parse(readFileSync(META_PATH, "utf8")) as DumpsMeta;
  const window = periodWindow(meta.snapshotDate, PERIOD_MONTHS);

  const paths = {} as Record<DumpKind, string>;
  for (const kind of ["prices", "products", "locations"] as const) {
    const file = meta.files[kind];
    const path = join(DATA_DIR, file.filename);
    if (!existsSync(path)) {
      throw new Error(
        `Dump ${kind} manquant : ${path}. Lancer fetch-dumps.ts --snapshot ${meta.snapshotDate}.`,
      );
    }
    paths[kind] = path;
  }

  const frLocations = new Set<number>();
  for await (const location of readJsonlGz<DumpLocation>(paths.locations)) {
    if (location.osm_address_country_code === "FR")
      frLocations.add(location.id);
  }

  const products = new Map<number, DumpProduct>();
  for await (const product of readJsonlGz<DumpProduct>(paths.products)) {
    products.set(product.id, product);
  }

  const pricesPerProduct = new Map<number, number>();
  const categoryTags: Record<string, CategoryTagInfo> = {};
  const categoryStores = new Map<string, Set<number>>();

  for await (const price of readJsonlGz<DumpPrice>(paths.prices)) {
    if (price.currency !== "EUR") continue;
    if (price.location === null || !frLocations.has(price.location)) continue;
    if (!price.date || price.date < window.from || price.date > window.to) {
      continue;
    }
    if (price.duplicate_of !== null || price.price_is_discounted) continue;

    if (price.type === "CATEGORY") {
      const tag = price.category_tag;
      if (!tag) continue;
      const info = (categoryTags[tag] ??= {
        prices: 0,
        organic: 0,
        stores: 0,
        units: {},
      });
      info.prices++;
      if (isOrganicTags(price.labels_tags)) info.organic++;
      const unit = price.price_per ?? "null";
      info.units[unit] = (info.units[unit] ?? 0) + 1;
      const stores = categoryStores.get(tag) ?? new Set<number>();
      stores.add(price.location);
      categoryStores.set(tag, stores);
      continue;
    }

    if (price.type === "PRODUCT" && price.product !== null) {
      pricesPerProduct.set(
        price.product,
        (pricesPerProduct.get(price.product) ?? 0) + 1,
      );
    }
  }

  for (const [tag, stores] of categoryStores) {
    categoryTags[tag].stores = stores.size;
  }

  const productTags: Record<string, ProductTagInfo> = {};
  const coTags = new Map<string, Map<string, number>>();

  for (const [productId, priceCount] of pricesPerProduct) {
    const product = products.get(productId);
    if (!product) continue;
    const tags = [...new Set(product.categories_tags ?? [])];
    if (tags.length === 0) continue;

    const organic =
      isOrganicTags(product.labels_tags) ||
      isOrganicTags(product.categories_tags);
    const unit = derivedUnit(product);
    const quantity = packLabel(product);

    for (const tag of tags) {
      const info = (productTags[tag] ??= {
        prices: 0,
        products: 0,
        organic: 0,
        units: {},
        samples: [],
        coTags: [],
      });
      info.prices += priceCount;
      info.products++;
      if (organic) info.organic += priceCount;
      info.units[unit] = (info.units[unit] ?? 0) + priceCount;
      const name = product.product_name?.trim();
      if (
        name &&
        info.samples.length < 5 &&
        !info.samples.some((sample) => sample.name === name)
      ) {
        info.samples.push({ name, quantity });
      }

      const co = coTags.get(tag) ?? new Map<string, number>();
      for (const other of tags) {
        if (other !== tag) co.set(other, (co.get(other) ?? 0) + 1);
      }
      coTags.set(tag, co);
    }
  }

  for (const [tag, co] of coTags) {
    productTags[tag].coTags = [...co.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([coTag, count]) => ({ tag: coTag, products: count }));
  }

  const byPrices = <T extends { prices: number }>(record: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(record).sort((a, b) => b[1].prices - a[1].prices),
    );

  const index: TagIndex = {
    snapshotDate: meta.snapshotDate,
    from: window.from,
    to: window.to,
    productTags: byPrices(productTags),
    categoryTags: byPrices(categoryTags),
  };

  mkdirSync(dirname(INDEX_PATH), { recursive: true });
  await Bun.write(INDEX_PATH, JSON.stringify(index));
  console.log(
    `Index écrit : ${INDEX_PATH} — ${Object.keys(productTags).length} tags PRODUCT, ${Object.keys(categoryTags).length} tags CATEGORY.`,
  );
  return index;
}

function fmtUnits(units: Record<string, number>): string {
  return Object.entries(units)
    .sort((a, b) => b[1] - a[1])
    .map(([unit, count]) => `${unit}:${count}`)
    .join(", ");
}

function printProductTag(tag: string, info: ProductTagInfo): void {
  console.log(
    `PRODUCT  ${tag}  prix=${info.prices} produits=${info.products} bio=${info.organic} unités=${fmtUnits(info.units)}`,
  );
  if (info.samples.length > 0) {
    console.log(
      `  ex. ${info.samples
        .map(
          (sample) =>
            `${sample.name}${sample.quantity ? ` (${sample.quantity})` : ""}`,
        )
        .join(" ; ")}`,
    );
  }
  if (info.coTags.length > 0) {
    console.log(
      `  co-tags: ${info.coTags.map((co) => `${co.tag}(${co.products})`).join(", ")}`,
    );
  }
}

function printCategoryTag(tag: string, info: CategoryTagInfo): void {
  console.log(
    `CATEGORY ${tag}  prix=${info.prices} magasins=${info.stores} bio=${info.organic} unités=${fmtUnits(info.units)}`,
  );
}

function printTag(index: TagIndex, tag: string): void {
  const product = index.productTags[tag];
  const category = index.categoryTags[tag];
  if (!product && !category) {
    console.log(`Tag inconnu dans l'index : ${tag}`);
    return;
  }
  if (product) printProductTag(tag, product);
  if (category) printCategoryTag(tag, category);
}

interface Options {
  query?: string;
  tag?: string;
  regime: "all" | "product" | "category";
  limit: number;
  rebuild: boolean;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { regime: "all", limit: 20, rebuild: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    switch (arg) {
      case "--rebuild":
        options.rebuild = true;
        break;
      case "--product":
        options.regime = "product";
        break;
      case "--category":
        options.regime = "category";
        break;
      case "--tag":
        options.tag = argv[++index];
        break;
      case "--limit":
        options.limit = Number(argv[++index]);
        break;
      case "--help":
        console.log(
          'Usage: bun run scripts_dev/prices/tag-search.ts "<mot>" [--product|--category] [--limit N] [--rebuild] | --tag en:tag',
        );
        process.exit(0);
        break;
      default:
        if (!options.query) options.query = arg;
        else throw new Error(`Argument inconnu : ${arg}`);
    }
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
const index = await (options.rebuild || !existsSync(INDEX_PATH)
  ? buildIndex()
  : Promise.resolve(JSON.parse(readFileSync(INDEX_PATH, "utf8")) as TagIndex));

if (options.tag) {
  printTag(index, options.tag);
} else if (!options.query) {
  console.log(
    `Index ${index.snapshotDate} · ${index.from} → ${index.to} · ` +
      `${Object.keys(index.productTags).length} tags PRODUCT · ${Object.keys(index.categoryTags).length} tags CATEGORY`,
  );
} else {
  const query = options.query.toLowerCase();
  const rows: Array<
    | { kind: "PRODUCT"; tag: string; info: ProductTagInfo; nameMatch: boolean }
    | {
        kind: "CATEGORY";
        tag: string;
        info: CategoryTagInfo;
        nameMatch: boolean;
      }
  > = [];

  if (options.regime !== "category") {
    for (const [tag, info] of Object.entries(index.productTags)) {
      const nameMatch = tag.toLowerCase().includes(query);
      if (
        nameMatch ||
        info.samples.some((sample) => sample.name.toLowerCase().includes(query))
      ) {
        rows.push({ kind: "PRODUCT", tag, info, nameMatch });
      }
    }
  }
  if (options.regime !== "product") {
    for (const [tag, info] of Object.entries(index.categoryTags)) {
      if (tag.toLowerCase().includes(query)) {
        rows.push({ kind: "CATEGORY", tag, info, nameMatch: true });
      }
    }
  }

  rows.sort(
    (a, b) =>
      Number(b.nameMatch) - Number(a.nameMatch) ||
      b.info.prices - a.info.prices,
  );
  if (rows.length === 0) {
    console.log(
      `Aucun tag pour « ${options.query} ». Essayer la traduction anglaise ou --rebuild.`,
    );
  }
  for (const row of rows.slice(0, options.limit)) {
    if (row.kind === "PRODUCT") printProductTag(row.tag, row.info);
    else printCategoryTag(row.tag, row.info);
  }
  if (rows.length > options.limit) {
    console.log(`… ${rows.length - options.limit} autres résultats.`);
  }
}
