import { afterAll, describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runBuild } from "./build.ts";
import {
  dumpFilename,
  PROTOCOL_VERSION,
  type CatalogueEntry,
  type Curation,
  type DumpsMeta,
} from "./lib.ts";

const ROOT = mkdtempSync(join(tmpdir(), "enka-prices-test-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

function writeGz(path: string, rows: unknown[]): void {
  writeFileSync(
    path,
    gzipSync(`${rows.map((row) => JSON.stringify(row)).join("\n")}\n`),
  );
}

const SNAPSHOT = "2026-11-23";

describe("runBuild", () => {
  test("dump synthétique → seed et rapport", async () => {
    const dataDir = join(ROOT, "dumps");
    const outDir = join(ROOT, "out");
    const contentDir = join(ROOT, "content", "recipe");
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });
    mkdirSync(join(contentDir, "recette-test"), { recursive: true });

    const locations = [{ id: 10, osm_address_country_code: "FR" }];
    const products = [
      {
        id: 1,
        code: "111",
        product_name: "Farine test",
        product_quantity: 500,
        product_quantity_unit: "g",
        quantity: null,
        labels_tags: [],
        categories_tags: ["en:common-wheat-flours"],
      },
      {
        id: 2,
        code: "222",
        product_name: "Farine test 1 kg",
        product_quantity: 1,
        product_quantity_unit: "kg",
        quantity: null,
        labels_tags: [],
        categories_tags: ["en:common-wheat-flours"],
      },
    ];
    const prices: unknown[] = [];
    let id = 1;
    for (const [product, unitPrice] of [
      [1, 2],
      [2, 4],
    ] as const) {
      for (let day = 1; day <= 6; day++) {
        prices.push({
          id: id++,
          type: "PRODUCT",
          product,
          location: 10,
          category_tag: null,
          labels_tags: null,
          price: String(unitPrice),
          price_per: null,
          price_is_discounted: false,
          currency: "EUR",
          date: `2025-06-0${day}`,
          duplicate_of: null,
        });
      }
    }

    writeGz(join(dataDir, dumpFilename("locations", SNAPSHOT)), locations);
    writeGz(join(dataDir, dumpFilename("products", SNAPSHOT)), products);
    writeGz(join(dataDir, dumpFilename("prices", SNAPSHOT)), prices);

    const meta: DumpsMeta = {
      snapshotDate: SNAPSHOT,
      fetchedAt: "2026-11-24T00:00:00.000Z",
      files: {
        prices: {
          url: "https://example.test/prices.jsonl.gz",
          filename: dumpFilename("prices", SNAPSHOT),
          sha256: "test",
          bytes: 0,
        },
        products: {
          url: "https://example.test/products.jsonl.gz",
          filename: dumpFilename("products", SNAPSHOT),
          sha256: "test",
          bytes: 0,
        },
        locations: {
          url: "https://example.test/locations.jsonl.gz",
          filename: dumpFilename("locations", SNAPSHOT),
          sha256: "test",
          bytes: 0,
        },
      },
    };
    const metaPath = join(ROOT, "dumps.json");
    writeFileSync(metaPath, JSON.stringify(meta));

    const curation: Curation = {
      protocolVersion: PROTOCOL_VERSION,
      country: "FR",
      currency: "EUR",
      periodMonths: 24,
      minSample: 10,
      capPerProduct: 5,
      items: [
        {
          ref: "2av6w8",
          name: "Farine de blé",
          type: "lof",
          regime: "PRODUCT",
          categoryTag: "en:common-wheat-flours",
          unit: "kg",
          sanity: [0.3, 5],
          minQuantity: 0.5,
        },
      ],
    };
    const curationPath = join(ROOT, "curation.json");
    writeFileSync(curationPath, JSON.stringify(curation));

    const catalogue: CatalogueEntry[] = [
      { u: "2av6w8", n: "Farine de blé", t: "lof" },
    ];
    const cataloguePath = join(ROOT, "ingredients.json");
    writeFileSync(cataloguePath, JSON.stringify(catalogue));

    writeFileSync(
      join(contentDir, "recette-test", "index.md"),
      [
        "---",
        "ingredients:",
        "  - uuid: orphan-ref",
        "    name: Ingrédient orphelin",
        "---",
        "",
        "Contenu.",
        "",
      ].join("\n"),
    );

    const result = await runBuild({
      dataDir,
      outDir,
      curationPath,
      metaPath,
      cataloguePath,
      contentDir,
      verifyHashes: false,
      computedAt: "2026-11-24T00:00:00.000Z",
    });

    expect(result.seed).toHaveLength(1);
    expect(result.seed[0]).toMatchObject({
      ref: "2av6w8",
      quality: "conventional",
      pricePer: "kg",
      median: 4,
      p10: 4,
      p90: 4,
      sampleCount: 10,
      productCount: 2,
      storeCount: 1,
      confidence: "C",
      snapshotDate: SNAPSHOT,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(result.coverage).toEqual({
      catalogue: 1,
      curation: 1,
      priced: 1,
      unpriced: 0,
      missingCatalogue: 0,
      orphans: 1,
      seedRows: 1,
    });

    const report = readFileSync(result.reportPath, "utf8");
    expect(report).toContain("Refs orphelines");
    expect(report).toContain("`orphan-ref`");
    expect(report).toContain("| `2av6w8` | Farine de blé |");

    const seed = JSON.parse(readFileSync(result.seedPath, "utf8")) as Array<
      Record<string, unknown>
    >;
    expect(seed).toHaveLength(1);
    expect(seed[0].sourceRef).toContain(SNAPSHOT);
  });
});
