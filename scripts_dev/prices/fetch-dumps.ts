// scripts_dev/prices/fetch-dumps.ts — télécharge et fige les dumps Open Prices.
//
// Usage:
//   bun run scripts_dev/prices/fetch-dumps.ts [--snapshot YYYY-MM-DD]
//                                             [--out /tmp] [--meta path]
//                                             [--force] [--verify-only]
//
// Les dumps ne sont jamais commités : seules leurs URL, date et sha256 le sont,
// dans dumps.json. Un snapshot figé rend le build rejouable.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DUMP_URLS,
  dumpFilename,
  sha256File,
  type DumpFileMeta,
  type DumpKind,
  type DumpsMeta,
} from "./lib.ts";

const DIR = fileURLToPath(new URL(".", import.meta.url));
const KINDS: DumpKind[] = ["prices", "products", "locations"];

interface Options {
  snapshot: string;
  outDir: string;
  metaPath: string;
  force: boolean;
  verifyOnly: boolean;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    snapshot: new Date().toISOString().slice(0, 10),
    outDir: "/tmp",
    metaPath: join(DIR, "dumps.json"),
    force: false,
    verifyOnly: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    switch (arg) {
      case "--snapshot":
        options.snapshot = argv[++index];
        break;
      case "--out":
        options.outDir = argv[++index];
        break;
      case "--meta":
        options.metaPath = argv[++index];
        break;
      case "--force":
        options.force = true;
        break;
      case "--verify-only":
        options.verifyOnly = true;
        break;
      case "--help":
        console.log(
          "Usage: bun run scripts_dev/prices/fetch-dumps.ts [--snapshot YYYY-MM-DD] [--out dir] [--meta path] [--force] [--verify-only]",
        );
        process.exit(0);
        break;
      default:
        throw new Error(`Argument inconnu : ${arg}`);
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(options.snapshot)) {
    throw new Error(
      `Snapshot invalide : ${options.snapshot} (attendu YYYY-MM-DD)`,
    );
  }
  return options;
}

async function assertGzip(path: string): Promise<void> {
  const head = new Uint8Array(await Bun.file(path).slice(0, 2).arrayBuffer());
  if (head[0] !== 0x1f || head[1] !== 0x8b) {
    throw new Error(`${path} n'est pas un fichier gzip`);
  }
}

async function download(url: string, path: string): Promise<void> {
  console.log(`  ↓ ${url}`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} → HTTP ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error(`${url} → réponse vide`);
  await Bun.write(path, bytes);
  await assertGzip(path);
}

function readExistingMeta(
  metaPath: string,
  snapshot: string,
): DumpsMeta | null {
  if (!existsSync(metaPath)) return null;
  try {
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as DumpsMeta;
    return meta.snapshotDate === snapshot ? meta : null;
  } catch {
    return null;
  }
}

const options = parseArgs(process.argv.slice(2));
console.log(
  `Snapshot ${options.snapshot} → ${options.outDir}${options.verifyOnly ? " (vérification seule)" : ""}`,
);

const files = {} as Record<DumpKind, DumpFileMeta>;

for (const kind of KINDS) {
  const filename = dumpFilename(kind, options.snapshot);
  const path = join(options.outDir, filename);
  const url = DUMP_URLS[kind];

  if (!existsSync(path)) {
    if (options.verifyOnly) {
      throw new Error(
        `Dump absent : ${path}. Relancer sans --verify-only pour le télécharger.`,
      );
    }
    await download(url, path);
  } else if (options.force && !options.verifyOnly) {
    await download(url, path);
  } else {
    console.log(`  = ${path} (déjà présent)`);
    await assertGzip(path);
  }

  const bytes = Bun.file(path).size;
  const sha256 = await sha256File(path);
  files[kind] = { url, filename, sha256, bytes };
}

const previous = readExistingMeta(options.metaPath, options.snapshot);
const meta: DumpsMeta = {
  snapshotDate: options.snapshot,
  fetchedAt: previous?.fetchedAt ?? new Date().toISOString(),
  files,
};

await Bun.write(options.metaPath, `${JSON.stringify(meta, null, 2)}\n`);

console.log("\nDumps figés :");
for (const kind of KINDS) {
  const file = files[kind];
  console.log(
    `  ${kind.padEnd(9)} ${file.filename}  ${(file.bytes / 1024 / 1024).toFixed(1)} Mo  sha256=${file.sha256}`,
  );
}
console.log(`\nMétadonnées : ${options.metaPath}`);
