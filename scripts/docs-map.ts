#!/usr/bin/env bun
// docs-map — live inventory of the durable docs. Computed from disk on every
// run; never committed as a file (an index restating the listing is a cache
// that rots). Installed by agent-project-settings as scripts/docs-map.ts.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = process.cwd();
const LOCAL_DIRS = new Set(["docs/audit", "docs/local"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith(".md")) out.push(p);
  }
  return out;
}

function headings(file: string): string[] {
  const out: string[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.startsWith("# ")) out.push(line);
    else if (line.startsWith("## ")) out.push("  " + line);
  }
  return out;
}

const files: string[] = [];
for (const rootDoc of ["GLOSSARY.md", "CONTEXT.md"]) {
  try {
    statSync(join(ROOT, rootDoc));
    files.push(join(ROOT, rootDoc));
    break; // migrated or legacy name — one glossary
  } catch {
    /* absent */
  }
}
try {
  files.push(...walk(join(ROOT, "docs")));
} catch {
  console.log("docs/ absent — rien à inventorier.");
}

let local = 0;
let heavy = 0;
for (const file of files.sort()) {
  const rel = relative(ROOT, file);
  const relPosix = rel.split(sep).join("/");
  const lines = readFileSync(file, "utf8").split("\n").length;
  const isLocal = LOCAL_DIRS.has(
    relPosix.split(sep).join("/").split("/").slice(0, 2).join("/"),
  );
  if (isLocal) local++;
  const flag =
    lines > 100
      ? ` ⚠ ${lines} l. > 100 — grep les # d'abord`
      : ` (${lines} l.)`;
  if (lines > 100) heavy++;
  console.log(`${rel}${isLocal ? " [LOCAL, gitignoré]" : ""}${flag}`);
  for (const h of headings(file)) console.log(`  ${h}`);
}
console.log(
  `\n${files.length} fichiers · ${local} locaux · ${heavy} > 100 lignes`,
);
