/**
 * check-cycles — cycles d'import du SPA, composants `.svelte` compris.
 *
 * Ce que les autres outils ne font pas : `madge` et `dpdm` n'ont pas de parseur
 * Svelte (ils listent les `.svelte` sans en lire les imports), et une analyse
 * purement TS rate les arêtes des 198 composants. Ici le compilateur Svelte
 * fournit l'AST, et le même Tarjan traite les deux familles de fichiers.
 *
 * SÉMANTIQUE DES ARÊTES — à ne pas « simplifier » :
 * - `import()` DYNAMIQUE EXCLU. `routes.ts` charge ses pages en lazy ; compter
 *   ces arêtes fabrique une SCC fantôme de 135 fichiers (`routes → pages →
 *   router → routes`). Une détection de modules morts devra au contraire les
 *   inclure : les deux jeux d'arêtes coexisteront le jour où elle arrivera.
 * - `import type` / `export type` et toute cible `.d.ts` sont tagués
 *   `type-only` : effacés à la compilation, ils ne peuvent pas provoquer de
 *   TDZ. Une SCC n'est `type-only` que si TOUTES ses arêtes internes le sont.
 *   Le classement est pessimiste : un import de type implicite (symbole `type`
 *   importé sans mot-clé) reste classé `runtime`.
 *
 * DÉCISION GATÉE : seules les SCC `runtime` absentes de la baseline font
 * échouer la commande. La baseline est un fichier à RELIRE, pas un cache :
 * chaque entrée porte sa justification. Une entrée devenue inutile est
 * signalée, jamais auto-supprimée.
 *
 * Usage :
 *   bun scripts/check-cycles.ts              # gate (code de sortie 1 si nouveau cycle)
 *   bun scripts/check-cycles.ts --json       # sortie machine
 *   bun scripts/check-cycles.ts --print-baseline   # JSON à coller dans la baseline
 *   bun scripts/check-cycles.ts --root <dir> # autre racine (fixtures)
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "svelte/compiler";

export type EdgeKind = "runtime" | "type-only";

interface Spec {
  /** Spécificateur brut, ex. `$lib/router` ou `./guards`. */
  spec: string;
  /** Position de la chaîne dans la source — sert au classement type-only. */
  pos: number;
}

interface Edge {
  to: string;
  kind: EdgeKind;
}

export interface Scc {
  /** Chemins relatifs à la racine analysée, triés. */
  members: string[];
  kind: EdgeKind;
}

export interface GraphReport {
  root: string;
  fileCount: number;
  svelteCount: number;
  edgeCount: number;
  sccs: Scc[];
}

// ---------------------------------------------------------------------------
// Alias — lus depuis `vite.config.ts`, jamais écrits en dur ici
// ---------------------------------------------------------------------------

export function readAliases(appDir: string): Map<string, string> {
  const configPath = join(appDir, "vite.config.ts");
  const source = readFileSync(configPath, "utf8");
  const aliases = new Map<string, string>();
  const re =
    /["']?([\w$@./-]+)["']?\s*:\s*path\.resolve\(\s*__dirname\s*,\s*["']([^"']+)["']\s*\)/g;
  for (const m of source.matchAll(re)) aliases.set(m[1], resolve(appDir, m[2]));
  if (aliases.size === 0) {
    throw new Error(
      `Aucun alias lu dans ${configPath} — la résolution des imports serait muette. ` +
        "Adapter le motif de readAliases() si la config a changé de forme.",
    );
  }
  return aliases;
}

// ---------------------------------------------------------------------------
// Extraction des imports
// ---------------------------------------------------------------------------

function walkAst(node: unknown, visit: (n: Record<string, any>) => void): void {
  if (!node || typeof node !== "object") return;
  const n = node as Record<string, any>;
  visit(n);
  for (const key of Object.keys(n)) {
    const value = n[key];
    if (Array.isArray(value)) value.forEach((child) => walkAst(child, visit));
    else if (value && typeof value === "object") walkAst(value, visit);
  }
}

const DECLARATION_TYPES = new Set([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
]);

function collectSpecs(n: Record<string, any>, out: Spec[]): void {
  if (!DECLARATION_TYPES.has(n.type)) return;
  if (n.source && typeof n.source.value === "string") {
    out.push({
      spec: n.source.value,
      pos: typeof n.source.start === "number" ? n.source.start : 0,
    });
  }
}

function svelteSpecs(code: string): Spec[] {
  const parsed = parse(code) as unknown as Record<string, any>;
  const ast = (parsed.ast ?? parsed) as Record<string, any>;
  const out: Spec[] = [];
  for (const block of [ast.instance, ast.module]) {
    if (block) walkAst(block, (n) => collectSpecs(n, out));
  }
  return out;
}

function tsSpecs(code: string): Spec[] {
  const out: Spec[] = [];
  // `from "x"` couvre import/export nommés, y compris multi-lignes.
  for (const m of code.matchAll(/\bfrom\s*["']([^"']+)["']/g)) {
    out.push({ spec: m[1], pos: m.index ?? 0 });
  }
  // Import à effet de bord : `import "x"` (pas de `from`).
  for (const m of code.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) {
    out.push({ spec: m[1], pos: m.index ?? 0 });
  }
  return out;
}

/**
 * Classement pessimiste : `type-only` seulement si la déclaration porte
 * explicitement `import type` / `export type`. Un import de type implicite
 * reste `runtime`.
 */
function isTypeOnlyStatement(code: string, pos: number): boolean {
  const window = code.slice(Math.max(0, pos - 800), pos);
  const start = Math.max(
    window.lastIndexOf("\nimport "),
    window.lastIndexOf("\nexport "),
  );
  const statement = start >= 0 ? window.slice(start) : window;
  return /^\s*\n?(?:import|export)\s+type\b/.test(statement);
}

// ---------------------------------------------------------------------------
// Résolution
// ---------------------------------------------------------------------------

function resolveSpecifier(
  from: string,
  spec: string,
  aliases: Map<string, string>,
): string | null {
  let base: string | null = null;
  for (const [alias, target] of aliases) {
    if (spec === alias) base = target;
    else if (spec.startsWith(alias + "/"))
      base = join(target, spec.slice(alias.length + 1));
    if (base) break;
  }
  if (!base && spec.startsWith(".")) base = resolve(dirname(from), spec);
  if (!base) return null; // paquet externe ($app/*, svelte, pocketbase…)

  for (const candidate of [
    base,
    base + ".ts",
    base + ".svelte",
    join(base, "index.ts"),
    // Les déclarations comptent : un cycle qui ne passe que par des `.d.ts` est
    // effacé à la compilation, mais le voir est ce qui permet de le classer
    // `type-only` au lieu de le confondre avec un cycle runtime.
    base + ".d.ts",
    join(base, "index.d.ts"),
  ]) {
    try {
      // `statSync().isFile()` est le prédicat juste. `Bun.file(p).size` ne
      // l'est pas : sur un répertoire il renvoie la taille de l'entrée (70
      // pour `lib/router`), et résoudre vers un dossier fait disparaître les
      // cycles qui passent par son `index.ts`.
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // candidat suivant
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Analyse
// ---------------------------------------------------------------------------

function collectFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) collectFiles(path, out);
    else if (/\.(svelte|ts)$/.test(entry)) out.push(path);
  }
  return out;
}

function tarjan(graph: Map<string, Edge[]>): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const sccs: string[][] = [];
  let counter = 0;

  function connect(v: string): void {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const edge of graph.get(v) ?? []) {
      if (!index.has(edge.to)) {
        connect(edge.to);
        low.set(v, Math.min(low.get(v) ?? 0, low.get(edge.to) ?? 0));
      } else if (onStack.has(edge.to)) {
        low.set(v, Math.min(low.get(v) ?? 0, index.get(edge.to) ?? 0));
      }
    }
    if (low.get(v) === index.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop() as string;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1) sccs.push(scc);
    }
  }

  for (const file of graph.keys()) if (!index.has(file)) connect(file);
  return sccs;
}

export function analyze(
  root: string,
  aliases: Map<string, string>,
): GraphReport {
  const rootAbs = resolve(root);
  const files = collectFiles(rootAbs).map((f) => resolve(f));
  const graph = new Map<string, Edge[]>();
  let edgeCount = 0;

  for (const file of files) {
    const code = readFileSync(file, "utf8");
    const specs =
      extname(file) === ".svelte" ? svelteSpecs(code) : tsSpecs(code);
    const edges: Edge[] = [];
    for (const { spec, pos } of specs) {
      const target = resolveSpecifier(file, spec, aliases);
      if (!target) continue;
      const kind: EdgeKind =
        target.endsWith(".d.ts") || isTypeOnlyStatement(code, pos)
          ? "type-only"
          : "runtime";
      edges.push({ to: target, kind });
      edgeCount += 1;
    }
    graph.set(file, edges);
  }

  const sccs: Scc[] = tarjan(graph).map((members) => {
    const set = new Set(members);
    let runtime = false;
    for (const member of members) {
      for (const edge of graph.get(member) ?? []) {
        if (set.has(edge.to) && edge.kind === "runtime") runtime = true;
      }
    }
    return {
      members: members.map((m) => relative(rootAbs, m)).sort(),
      kind: runtime ? "runtime" : "type-only",
    };
  });

  return {
    root: relative(process.cwd(), rootAbs) || ".",
    fileCount: files.length,
    svelteCount: files.filter((f) => f.endsWith(".svelte")).length,
    edgeCount,
    sccs: sccs.sort((a, b) => b.members.length - a.members.length),
  };
}

// ---------------------------------------------------------------------------
// Baseline
// ---------------------------------------------------------------------------

export interface BaselineEntry {
  cycle: string[];
  reason: string;
}

export interface Baseline {
  tolerated: BaselineEntry[];
}

export function signature(members: string[]): string {
  return [...members].sort().join("\n");
}

export function loadBaseline(path: string): Baseline {
  if (!statSync(path, { throwIfNoEntry: false })?.isFile())
    return { tolerated: [] };
  const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<Baseline>;
  return { tolerated: raw.tolerated ?? [] };
}

export interface GateResult {
  newCycles: Scc[];
  toleratedCount: number;
  staleEntries: BaselineEntry[];
  typeOnly: Scc[];
}

export function gate(report: GraphReport, baseline: Baseline): GateResult {
  const runtime = report.sccs.filter((s) => s.kind === "runtime");
  const typeOnly = report.sccs.filter((s) => s.kind === "type-only");
  const known = new Map(
    baseline.tolerated.map((entry) => [signature(entry.cycle), entry]),
  );
  const newCycles = runtime.filter((s) => !known.has(signature(s.members)));
  const liveSignatures = new Set(runtime.map((s) => signature(s.members)));
  const staleEntries = baseline.tolerated.filter(
    (entry) => !liveSignatures.has(signature(entry.cycle)),
  );
  return {
    newCycles,
    toleratedCount: runtime.length - newCycles.length,
    staleEntries,
    typeOnly,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(SCRIPT_DIR, "..");
const BASELINE_PATH = join(SCRIPT_DIR, "cycles-baseline.json");

function printScc(cycle: Scc): void {
  console.log(`  ${cycle.members.length} fichier(s) :`);
  for (const member of cycle.members) console.log(`    ${member}`);
}

function main(argv: string[]): number {
  const asJson = argv.includes("--json");
  const printBaseline = argv.includes("--print-baseline");
  const rootFlag = argv.indexOf("--root");
  const root =
    rootFlag >= 0 && argv[rootFlag + 1]
      ? argv[rootFlag + 1]
      : join(APP_DIR, "src");

  const aliases = readAliases(APP_DIR);
  const report = analyze(root, aliases);
  const baseline = loadBaseline(BASELINE_PATH);
  const result = gate(report, baseline);

  if (printBaseline) {
    const entries = report.sccs
      .filter((s) => s.kind === "runtime")
      .map((s) => ({
        cycle: s.members,
        reason: "TODO — justifier la tolérance",
      }));
    console.log(JSON.stringify({ tolerated: entries }, null, 2));
    return 0;
  }

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          report,
          gate: { newCycles: result.newCycles, typeOnly: result.typeOnly },
        },
        null,
        2,
      ),
    );
    return result.newCycles.length > 0 ? 1 : 0;
  }

  console.log(
    `Cycles — ${report.fileCount} fichiers (${report.svelteCount} .svelte), ${report.edgeCount} arêtes, ${report.sccs.length} SCC`,
  );

  if (result.newCycles.length > 0) {
    console.log(
      `\nNOUVEAUX CYCLES RUNTIME (${result.newCycles.length}) — à casser ou à justifier en baseline :`,
    );
    for (const cycle of result.newCycles) printScc(cycle);
  } else {
    console.log(
      `\nAucun nouveau cycle runtime (${result.toleratedCount} toléré(s) en baseline).`,
    );
  }

  if (result.typeOnly.length > 0) {
    console.log(
      `\nCycles type-only (${result.typeOnly.length}) — effacés à la compilation, non gatés :`,
    );
    for (const cycle of result.typeOnly) printScc(cycle);
  }

  if (result.staleEntries.length > 0) {
    console.log(
      `\nBaseline à nettoyer (${result.staleEntries.length}) — cycles cassés, entrées à supprimer :`,
    );
    for (const entry of result.staleEntries)
      console.log(`  ${entry.cycle.join(" + ")}`);
  }

  return result.newCycles.length > 0 ? 1 : 0;
}

// Garde d'exécution Node-compatible (`import.meta.main` est une extension Bun,
// absente des types node utilisés par tsconfig.node.json).
const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
