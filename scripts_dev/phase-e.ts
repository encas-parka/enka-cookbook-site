/**
 * phase-e.ts — Orchestrateur de la phase E (maintenance post-import).
 *
 * Rôle : enchaîner, dans l'ordre imposé, les quatre étapes de maintenance qui
 * font volontairement diverger la base des sources — clé unique des lignes de
 * recette (règle 0), seeds prix, seeds nutrition, amendements catalogue —
 * contre une cible PocketBase locale, et laisser une trace par étape.
 *
 * Usage :
 *   bun run scripts_dev/phase-e.ts --pb-dir=/tmp/enka-cutover/pb_data
 *   bun run scripts_dev/phase-e.ts --pb-dir=... --apply-seeds --apply-amendments
 *   bun run scripts_dev/phase-e.ts --pb-dir=... --provision-superuser --apply-seeds --apply-amendments
 *
 * Par défaut **tout est en dry-run** ; chaque écriture demande son drapeau.
 * L'outil démarre et arrête lui-même l'instance (bind 127.0.0.1) : il refuse de
 * travailler si un PocketBase écoute déjà sur le port visé, donc il ne peut
 * pas écrire sur une cible distante ni sur une instance qu'il n'a pas lancée.
 *
 * Ce qu'il ne fait pas : schéma et migrations (phase A), import Appwrite et
 * Hugo (phases B–D), verdicts de `validate-migration` (phase D), choix du
 * périmètre des amendements (le dry-run de contrôle final est `--all-events`).
 *
 * Séquences et raisons de l'ordre : scripts_dev/doc_migrationPb.md § Phase E.
 * Le rapport de revue des amendements est écrit séparément par
 * `execute-amendments.ts` dans scripts_dev/runs/amendments-<mode>.md.
 */
import { spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dir, "..");
const ENV_FILE = join(import.meta.dir, ".env.local");

function valued(flag: string): string | null {
  const arg = process.argv.find((a) => a.startsWith(`${flag}=`));
  return arg ? arg.slice(flag.length + 1) : null;
}

const HELP = process.argv.includes("--help") || process.argv.includes("-h");
const PB_DIR = valued("--pb-dir");
const PB_BIN = valued("--pb-bin") ?? "pocketbase/pocketbase";
const PORT = valued("--port") ?? "8091";
const MIGRATIONS_DIR = valued("--migrations-dir") ?? "pocketbase/pb_migrations";
const HOOKS_DIR = valued("--hooks-dir") ?? "pocketbase/pb_hooks";
const LOGS_DIR = valued("--logs-dir");
const PROVISION = process.argv.includes("--provision-superuser");
const APPLY_SEEDS = process.argv.includes("--apply-seeds");
const APPLY_AMENDMENTS = process.argv.includes("--apply-amendments");

const TARGET = `http://127.0.0.1:${PORT}`;

if (HELP || !PB_DIR) {
  console.log(`Phase E — maintenance post-import sur une cible PocketBase locale

Usage : bun run scripts_dev/phase-e.ts --pb-dir=<pb_data> [options]

  --pb-dir=<path>          pb_data de la cible (requis)
  --pb-bin=<path>          binaire PocketBase (défaut : ${PB_BIN})
  --port=<n>               port local (défaut : ${PORT})
  --migrations-dir=<path>  (défaut : ${MIGRATIONS_DIR})
  --hooks-dir=<path>       (défaut : ${HOOKS_DIR})
  --logs-dir=<path>        (défaut : scripts_dev/runs/phase-e-<horodatage>)
  --provision-superuser    crée le superuser depuis scripts_dev/.env.local
  --apply-seeds            écrit seeds prix puis nutrition (sinon dry-run seul)
  --apply-amendments       écrit les amendements en --all-events, puis rejoue
                           un dry-run de contrôle (idempotence)
  --help                   cet écran

Sans drapeau d'écriture, la phase E est entièrement en dry-run.
Ordre imposé et justifications : scripts_dev/doc_migrationPb.md § Phase E.`);
  process.exit(HELP ? 0 : 1);
}

// Lecture synchrone simple : le fichier est petit et l'outil est séquentiel.
const env: Record<string, string> = {};
{
  if (!existsSync(ENV_FILE)) {
    console.error(`❌ Missing ${ENV_FILE}`);
    process.exit(1);
  }
  const raw = await Bun.file(ENV_FILE).text();
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
}

const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
const logsDir = resolve(
  LOGS_DIR ?? join(REPO, "scripts_dev/runs/phase-e", stamp),
);
mkdirSync(logsDir, { recursive: true });

const childEnv = { ...process.env, ...env, PB_URL_OVERRIDE: TARGET };

async function healthy(): Promise<boolean> {
  try {
    const res = await fetch(`${TARGET}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitUp(ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await healthy()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

const failures: string[] = [];
const done: string[] = [];

function logStep(label: string, out: string): string {
  const file = join(logsDir, `${label}.log`);
  writeFileSync(file, out);
  return file;
}

/** Étape = un script de scripts_dev, exécuté avec le même env que la cible. */
function runStep(label: string, args: string[]): boolean {
  const res = Bun.spawnSync([process.execPath, ...args], {
    cwd: REPO,
    env: childEnv,
  });
  const out = res.stdout.toString() + res.stderr.toString();
  const file = logStep(label, out);
  const ok = res.exitCode === 0;
  const lines = out.trimEnd().split("\n");
  console.log(
    `\n===== ${label} — ${ok ? "ok" : "ÉCHEC"} (exit=${res.exitCode}) — ${file} =====`,
  );
  console.log(lines.slice(ok ? -8 : -20).join("\n"));
  if (ok) done.push(label);
  else failures.push(label);
  return ok;
}

function provisionSuperuser(): boolean {
  const email = env.PB_ADMIN_EMAIL;
  const password = env.PB_ADMIN_PASSWORD;
  if (!email || !password) {
    console.error(
      "❌ .env.local : PB_ADMIN_EMAIL et PB_ADMIN_PASSWORD requis pour --provision-superuser",
    );
    return false;
  }
  // Identifiants en argv du binaire PocketBase (pas de shell, pas d'historique) :
  // `superuser upsert` ne les accepte pas autrement.
  const res = Bun.spawnSync(
    [
      PB_BIN,
      "superuser",
      "upsert",
      email,
      password,
      `--dir=${PB_DIR}`,
      `--migrationsDir=${MIGRATIONS_DIR}`,
      `--hooksDir=${HOOKS_DIR}`,
    ],
    { cwd: REPO },
  );
  const out =
    res.stdout.toString() + res.stderr.toString() + `\nexit=${res.exitCode}\n`;
  const file = logStep("0-provision-superuser", out);
  const ok = res.exitCode === 0;
  console.log(
    `\n===== 0-provision-superuser — ${ok ? "ok" : "ÉCHEC"} (exit=${res.exitCode}) — ${file} =====`,
  );
  if (!ok) failures.push("0-provision-superuser");
  return ok;
}

const fd = openSync(join(logsDir, "pocketbase.log"), "a");
const pb = spawn(
  PB_BIN,
  [
    "serve",
    `--http=127.0.0.1:${PORT}`,
    `--dir=${PB_DIR}`,
    `--migrationsDir=${MIGRATIONS_DIR}`,
    `--hooksDir=${HOOKS_DIR}`,
  ],
  { cwd: REPO, stdio: ["ignore", fd, fd] },
);

function stop(): void {
  try {
    pb.kill("SIGTERM");
  } catch {
    // déjà mort
  }
  closeSync(fd);
}

console.log(`Phase E — cible ${TARGET} (${PB_DIR})`);
console.log(
  `   seeds : ${APPLY_SEEDS ? "écriture" : "dry-run seul"} · amendements : ${APPLY_AMENDMENTS ? "écriture + contrôle" : "dry-run seul"}`,
);
console.log(`   logs  : ${logsDir}`);

try {
  if (await healthy()) {
    console.error(
      `\n❌ Un PocketBase écoute déjà sur ${TARGET} : arrêter l'instance avant de lancer la phase E.`,
    );
    stop();
    process.exit(1);
  }

  if (PROVISION && !provisionSuperuser()) {
    console.error("\n❌ Provisionnement du superuser impossible — arrêt.");
    stop();
    process.exit(1);
  }

  if (!(await waitUp(30_000))) {
    console.error(
      `\n❌ PocketBase n'a pas démarré — voir ${join(logsDir, "pocketbase.log")}`,
    );
    stop();
    process.exit(1);
  }
  console.log("   ✅ PocketBase est sain.");

  // 1. Règle 0 : `uuid` → `ref`. Idempotente, toujours appliquée — les étapes
  //    suivantes lisent `ref` et ignoreraient les lignes encore en `uuid`.
  let ok = runStep("1-normalize-keys", [
    "scripts_dev/catalogue/normalize-recipe-keys.ts",
    "--apply",
  ]);

  if (ok && APPLY_SEEDS) {
    ok = runStep("2-prices-dry", ["scripts_dev/prices/import.ts", "--dry-run"]);
    if (ok) ok = runStep("3-prices-apply", ["scripts_dev/prices/import.ts"]);
    if (ok)
      ok = runStep("4-nutrition-dry", [
        "scripts_dev/nutrition/import.ts",
        "--dry-run",
      ]);
    if (ok)
      ok = runStep("5-nutrition-apply", ["scripts_dev/nutrition/import.ts"]);
  }

  // Ordre imposé : les seeds avant les amendements — un merge transfère les
  // lignes prix/nutrition des refs absorbées, qui doivent donc exister.
  if (ok) {
    ok = runStep("6-amendments-dry", [
      "scripts_dev/catalogue/execute-amendments.ts",
    ]);
  }
  if (ok && APPLY_AMENDMENTS) {
    ok = runStep("7-amendments-apply", [
      "scripts_dev/catalogue/execute-amendments.ts",
      "--apply",
      "--all-events",
    ]);
  }
  // Contrôle final : le dry-run doit annoncer zéro écriture.
  if (ok) {
    runStep("8-amendments-dry-all-events", [
      "scripts_dev/catalogue/execute-amendments.ts",
      "--all-events",
    ]);
  }
} finally {
  stop();
}

console.log(`\nPocketBase arrêté — logs : ${logsDir}`);
if (failures.length > 0) {
  console.error(
    `❌ Phase E interrompue à l'étape ${failures[0]} (${failures.length} échec(s)).`,
  );
  process.exit(1);
}
console.log(
  `✅ Phase E terminée — ${done.length} étape(s) : ${done.join(", ")}`,
);
