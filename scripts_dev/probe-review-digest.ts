/**
 * Probe du résumé quotidien — cron `review_digest` contre une instance PB
 * jetable.
 *
 * Prouve le branchement runtime, pas la seule logique pure :
 *   - le cron `review_digest` est enregistré (`GET /api/crons`, 07:00) ;
 *   - sans `ENKA_REVIEW_DIGEST_ENABLED=1`, le déclenchement réel du cron ne
 *     fait rien (curseur intact, aucun log du runner) ;
 *   - avec le flag, le handler exécute le runner : ici sans adresse
 *     d'expédition (vidée sur la copie), l'échec du sender laisse le curseur
 *     intact et produit un log ;
 *   - le runner, appelé avec un faux mailer, groupe les avis par recette,
 *     exclut ceux de l'auteur, avance le curseur sur succès et sur absence
 *     d'avis, ne l'avance pas sur `{ ok: false }` ni sur exception, traite un
 *     curseur absent comme le début du run, et inclut un avis créé le jour
 *     même du curseur (frontière de date PB « espace » vs ISO « T »).
 *
 * SÉCURITÉ DES DONNÉES : le probe copie `pocketbase/pb_data` dans un
 * répertoire temporaire, y désactive la préférence de tous les comptes
 * existants, vide l'adresse d'expédition, puis démarre sa propre instance sur
 * le port 8091. Il REFUSE de tourner si le port 8090 répond (copie d'une base
 * en écriture) ou si 8091 est déjà pris. Aucun SMTP réel, aucun email réel :
 * les scénarios d'envoi passent par un faux mailer dans un hook de probe
 * temporaire (jamais committé) ; le scénario « flag présent » échoue avant le
 * client mail (sender vide).
 *
 *   bun run scripts_dev/probe-review-digest.ts
 *
 * Credentials : `scripts_dev/.env.local` (jamais en dur).
 */

import { Database } from "bun:sqlite";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPTS_DIR = import.meta.dir;
const ROOT = join(SCRIPTS_DIR, "..");
const ENV_FILE = join(SCRIPTS_DIR, ".env.local");
const PB_BIN = join(ROOT, "pocketbase", "pocketbase");
const PB_DATA = join(ROOT, "pocketbase", "pb_data");
const PB_HOOKS = join(ROOT, "pocketbase", "pb_hooks");
const PB_MIGRATIONS = join(ROOT, "pocketbase", "pb_migrations");

const PORT = 8091;
const BASE = `http://127.0.0.1:${PORT}`;
const DEV_URL = "http://127.0.0.1:8090";
const TIMEOUT_MS = 8000;

interface Env {
  adminEmail: string;
  adminPassword: string;
}

interface Failure {
  tag: string;
  detail: string;
}

interface RunSummary {
  enabled: boolean;
  runStart: string;
  users: number;
  emailsSent: number;
  failures: number;
}

interface OutboxEmail {
  to: string;
  subject: string;
  html: string;
}

interface FakeRun {
  result: RunSummary;
  outbox: OutboxEmail[];
}

interface RunningPb {
  proc: ReturnType<typeof Bun.spawn>;
  fd: number;
  logPath: string;
}

function loadCredentials(): Env {
  if (!existsSync(ENV_FILE)) {
    console.error(`Missing ${ENV_FILE} — add PB_ADMIN_* there.`);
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
  return {
    adminEmail: env.PB_ADMIN_EMAIL,
    adminPassword: env.PB_ADMIN_PASSWORD,
  };
}

async function pbFetch(
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${BASE}${path}`, {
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
    // 204 / non-JSON body
  }
  return { status: res.status, json };
}

async function isHealthy(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/health`, {
      signal: AbortSignal.timeout(1000),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

function check(
  failures: Failure[],
  tag: string,
  ok: boolean,
  detail: string,
): void {
  console.log(`VERDICT ${tag}: ${ok ? "ok" : "FAIL"} — ${detail}`);
  if (!ok) failures.push({ tag, detail });
}

function instant(value: string | undefined): number {
  if (!value) return NaN;
  return Date.parse(String(value).replace(" ", "T"));
}

function sameInstant(a: string | undefined, b: string): boolean {
  const first = instant(a);
  const second = instant(b);
  return !isNaN(first) && !isNaN(second) && Math.abs(first - second) < 1000;
}

function formatInstant(value: number | string): string {
  return new Date(value).toISOString();
}

async function waitForLog(
  token: string,
  needle: string,
  threshold: number,
  timeoutMs: number,
): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  let count = 0;
  while (Date.now() < deadline) {
    count = await countLogs(token, needle);
    if (count > threshold) return count;
    await Bun.sleep(250);
  }
  return count;
}

async function countLogs(token: string, needle: string): Promise<number> {
  const res = await pbFetch(
    `/api/logs?perPage=100&filter=${encodeURIComponent(
      `message ~ "${needle}"`,
    )}`,
    { token },
  );
  if (res.status !== 200) return -1;
  return (res.json?.items ?? []).length;
}

function startPb(
  temp: { dataDir: string; hooksDir: string; root: string },
  extraEnv: Record<string, string>,
): RunningPb {
  const logPath = join(temp.root, "pb-server.log");
  const fd = openSync(logPath, "a");
  const proc = Bun.spawn(
    [
      PB_BIN,
      "serve",
      `--dir=${temp.dataDir}`,
      `--hooksDir=${temp.hooksDir}`,
      `--migrationsDir=${PB_MIGRATIONS}`,
      `--http=127.0.0.1:${PORT}`,
    ],
    {
      env: { ...process.env, ...extraEnv },
      stdout: fd,
      stderr: fd,
    },
  );
  return { proc, fd, logPath };
}

async function waitForHealth(running: RunningPb): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (running.proc.exitCode !== null) {
      throw new Error(
        `PB a quitté au démarrage (code ${running.proc.exitCode}) — voir ${running.logPath}`,
      );
    }
    if (await isHealthy(BASE)) return;
    await Bun.sleep(150);
  }
  throw new Error(`PB n'a pas répondu sur ${BASE} — voir ${running.logPath}`);
}

async function stopPb(running: RunningPb): Promise<void> {
  if (running.proc.exitCode === null) {
    running.proc.kill();
    await running.proc.exited;
  }
  closeSync(running.fd);
}

const PROBE_HOOK = `/// <reference path="../pb_data/types.d.ts" />

routerAdd(
  "POST",
  "/api/enka/probe-review-digest",
  function (e) {
    var runner = require(__hooks + "/lib/review-digest-runner.js");
    var digest = require(__hooks + "/lib/review-digest.js");
    var body = e.requestInfo().body || {};
    var mode = body.mode || "ok";
    var outbox = [];
    var fakeMailer = {
      sendEmail: function (opts) {
        if (mode === "throw") {
          throw new Error("SMTP factice indisponible");
        }
        if (mode === "fail") {
          return { ok: false, error: "refus factice" };
        }
        outbox.push({ to: opts.to, subject: opts.subject, html: opts.html });
        return { ok: true };
      },
    };
    var result = runner.runReviewDigest({
      app: $app,
      mailer: fakeMailer,
      digest: digest,
      baseUrl: body.baseUrl || "https://probe.invalid",
      now: body.now || new Date().toISOString(),
      enabled: body.enabled !== false,
    });
    return e.json(200, { result: result, outbox: outbox });
  },
  $apis.requireSuperuserAuth(),
);
`;

async function main(): Promise<void> {
  const credentials = loadCredentials();
  const failures: Failure[] = [];
  const suffix = Date.now().toString(36);
  console.log(`# Review digest probe (suffix ${suffix})`);

  if (!existsSync(join(PB_DATA, "data.db"))) {
    console.error(
      `Missing ${PB_DATA}/data.db — start PB once to initialize it.`,
    );
    process.exit(1);
  }
  if (!existsSync(PB_BIN)) {
    console.error(`Missing PocketBase binary at ${PB_BIN}`);
    process.exit(1);
  }
  if (await isHealthy(DEV_URL)) {
    console.error(
      "Refusing to run while the dev base answers on :8090 — stop it before copying pb_data.",
    );
    process.exit(1);
  }
  if (await isHealthy(BASE)) {
    console.error(`Refusing to run: ${BASE} already answers.`);
    process.exit(1);
  }

  const root = mkdtempSync(join(tmpdir(), "enka-pb-digest-"));
  const dataDir = join(root, "pb_data");
  const hooksDir = join(root, "pb_hooks");
  const temp = { root, dataDir, hooksDir };

  cpSync(PB_DATA, dataDir, { recursive: true });
  cpSync(PB_HOOKS, hooksDir, { recursive: true });
  writeFileSync(
    join(hooksDir, "zz-probe-review-digest.pb.js"),
    PROBE_HOOK,
    "utf8",
  );

  // Isolation : la copie ne doit notifier aucun compte existant, et aucune
  // adresse d'expédition ne doit subsister — le scénario « flag présent »
  // échoue ainsi avant tout client mail, sans aucun email réel possible.
  const copyDb = new Database(join(dataDir, "data.db"));
  copyDb.query("update users set notifyRecipeReviews = 0").run();
  const settingsRow = copyDb
    .query("select value from _params where id = 'settings'")
    .get() as { value: Uint8Array } | null;
  if (!settingsRow) {
    copyDb.close();
    throw new Error("Settings introuvables dans la copie de pb_data.");
  }
  const copySettings = JSON.parse(
    Buffer.from(settingsRow.value).toString("utf8"),
  );
  copySettings.meta.senderAddress = "";
  copyDb
    .query("update _params set value = ? where id = 'settings'")
    .run(new Uint8Array(Buffer.from(JSON.stringify(copySettings), "utf8")));
  copyDb.close();

  let running = startPb(temp, {});
  const created = { users: [] as string[], recipes: [] as string[] };

  try {
    await waitForHealth(running);
    console.log(`# Instance jetable sur ${BASE} (copie ${root})`);

    const admin = await pbFetch(
      "/api/collections/_superusers/auth-with-password",
      {
        method: "POST",
        body: {
          identity: credentials.adminEmail,
          password: credentials.adminPassword,
        },
      },
    );
    if (admin.status !== 200) {
      console.error(`Admin auth failed (${admin.status})`);
      return;
    }
    let adminToken = admin.json.token as string;

    // Vérification de l'isolation : plus aucune adresse d'expédition.
    const settings = await pbFetch("/api/settings", { token: adminToken });
    check(
      failures,
      "smtp-sender-cleared",
      settings.status === 200 && settings.json?.meta?.senderAddress === "",
      `GET /api/settings → ${settings.status}, senderAddress=${JSON.stringify(settings.json?.meta?.senderAddress)}`,
    );
    if (settings.status !== 200 || settings.json?.meta?.senderAddress !== "") {
      throw new Error("senderAddress non vidée — arrêt avant tout run.");
    }

    async function createRecord(
      collection: string,
      body: Record<string, unknown>,
    ): Promise<any> {
      const res = await pbFetch(`/api/collections/${collection}/records`, {
        method: "POST",
        token: adminToken,
        body,
      });
      if (res.status !== 200) {
        throw new Error(
          `create ${collection} → ${res.status} ${JSON.stringify(res.json).slice(0, 300)}`,
        );
      }
      return res.json;
    }

    async function updateRecord(
      collection: string,
      id: string,
      body: Record<string, unknown>,
    ): Promise<any> {
      const res = await pbFetch(
        `/api/collections/${collection}/records/${id}`,
        {
          method: "PATCH",
          token: adminToken,
          body,
        },
      );
      if (res.status !== 200) {
        throw new Error(
          `patch ${collection}/${id} → ${res.status} ${JSON.stringify(res.json).slice(0, 300)}`,
        );
      }
      return res.json;
    }

    async function getUser(id: string): Promise<any> {
      const res = await pbFetch(`/api/collections/users/records/${id}`, {
        token: adminToken,
      });
      if (res.status !== 200) {
        throw new Error(`get user ${id} → ${res.status}`);
      }
      return res.json;
    }

    async function createUser(opts: {
      email: string;
      notify: boolean;
      cursor?: string;
    }): Promise<any> {
      const password = `Probe-${suffix}-Digest!`;
      const body: Record<string, unknown> = {
        email: opts.email,
        password,
        passwordConfirm: password,
        name: `Probe ${opts.email}`,
        verified: true,
        notifyRecipeReviews: opts.notify,
      };
      if (opts.cursor !== undefined) {
        body.recipeReviewsNotifiedAt = opts.cursor;
      }
      const record = await createRecord("users", body);
      created.users.push(record.id);
      return record;
    }

    async function createRecipe(title: string, ownerId: string): Promise<any> {
      const record = await createRecord("recipes", {
        title,
        createdBy: ownerId,
        draft: false,
        auteur: "Probe digest",
      });
      created.recipes.push(record.id);
      return record;
    }

    async function createReview(
      recipeId: string,
      authorId: string,
      opts: { rating?: number; comment?: string } = {},
    ): Promise<any> {
      return createRecord("recipe_reviews", {
        recipe: recipeId,
        createdBy: authorId,
        rating: opts.rating ?? 0,
        comment: opts.comment ?? "",
      });
    }

    async function runFake(
      mode: "ok" | "fail" | "throw",
      extra: Record<string, unknown> = {},
    ): Promise<FakeRun> {
      const res = await pbFetch("/api/enka/probe-review-digest", {
        method: "POST",
        token: adminToken,
        body: { mode, ...extra },
      });
      if (res.status !== 200) {
        throw new Error(
          `probe route → ${res.status} ${JSON.stringify(res.json).slice(0, 300)}`,
        );
      }
      return res.json as FakeRun;
    }

    async function runRealCron(): Promise<number> {
      const res = await pbFetch("/api/crons/review_digest", {
        method: "POST",
        token: adminToken,
      });
      return res.status;
    }

    const oldCursor = "2026-01-01 00:00:00.000Z";
    const reviewer = await createUser({
      email: `probe-digest-reviewer-${suffix}@example.invalid`,
      notify: false,
    });
    const otherReviewer = await createUser({
      email: `probe-digest-reviewer2-${suffix}@example.invalid`,
      notify: false,
    });

    // --- 1. Cron enregistré ---------------------------------------------
    const crons = await pbFetch("/api/crons", { token: adminToken });
    const job = (crons.json ?? []).find(
      (entry: any) => entry.id === "review_digest",
    );
    check(
      failures,
      "cron-registered",
      crons.status === 200 && job?.expression === "0 7 * * *",
      `GET /api/crons → ${crons.status}, review_digest=${JSON.stringify(job)}`,
    );

    // --- 2. Flag absent : le cron réel ne fait rien ----------------------
    const ownerOff = await createUser({
      email: `probe-digest-flagoff-${suffix}@example.invalid`,
      notify: true,
      cursor: oldCursor,
    });
    const recipeOff = await createRecipe("Probe flag absent", ownerOff.id);
    await createReview(recipeOff.id, reviewer.id, {
      rating: 4,
      comment: "Avis flag absent",
    });

    const logsBefore = await countLogs(adminToken, "review digest");
    const cronStatus = await runRealCron();
    await Bun.sleep(800);
    const logsAfter = await countLogs(adminToken, "review digest");
    const ownerOffAfter = await getUser(ownerOff.id);
    check(
      failures,
      "flag-absent-cron-noop",
      cronStatus === 204 &&
        sameInstant(ownerOffAfter.recipeReviewsNotifiedAt, oldCursor) &&
        logsBefore >= 0 &&
        logsAfter === logsBefore,
      `POST /api/crons/review_digest → ${cronStatus}, curseur=${ownerOffAfter.recipeReviewsNotifiedAt}, logs digest ${logsBefore}→${logsAfter}`,
    );
    // Rend le compte inerte pour les scénarios suivants.
    await updateRecord("users", ownerOff.id, { notifyRecipeReviews: false });

    // --- 3. Un seul email groupé par recette -----------------------------
    const ownerDigest = await createUser({
      email: `probe-digest-group-${suffix}@example.invalid`,
      notify: true,
      cursor: oldCursor,
    });
    const recipeA = await createRecipe("Probe soupe du soir", ownerDigest.id);
    const recipeB = await createRecipe(
      "Probe tarte aux pommes",
      ownerDigest.id,
    );
    await createReview(recipeA.id, reviewer.id, {
      rating: 5,
      comment: "Délicieux",
    });
    await createReview(recipeB.id, otherReviewer.id, { comment: "Parfait" });
    await createReview(recipeA.id, ownerDigest.id, {
      comment: "Mon propre avis",
    });

    const grouped = await runFake("ok");
    const groupedUser = await getUser(ownerDigest.id);
    check(
      failures,
      "fake-one-grouped-email",
      grouped.outbox.length === 1 &&
        grouped.outbox[0].to.includes("probe-digest-group-") &&
        grouped.outbox[0].subject === "2 nouveaux avis sur vos recettes" &&
        grouped.outbox[0].html.includes("Probe soupe du soir") &&
        grouped.outbox[0].html.includes("Probe tarte aux pommes") &&
        grouped.outbox[0].html.includes("Délicieux") &&
        grouped.outbox[0].html.includes("Parfait") &&
        !grouped.outbox[0].html.includes("Mon propre avis") &&
        sameInstant(
          groupedUser.recipeReviewsNotifiedAt,
          grouped.result.runStart,
        ),
      `outbox=${grouped.outbox.length}, sujet=${JSON.stringify(grouped.outbox[0]?.subject)}, curseur=${groupedUser.recipeReviewsNotifiedAt}`,
    );

    // --- 4. Frontière de date : un avis du jour même est inclus ----------
    // Curseur au minuit UTC courant : sans normalisation « T » → « espace »,
    // la comparaison texte exclurait à tort tous les avis du jour.
    const midnight = new Date();
    midnight.setUTCHours(0, 0, 0, 0);
    await updateRecord("users", ownerDigest.id, {
      recipeReviewsNotifiedAt: midnight.toISOString(),
    });
    const sameDay = await runFake("ok");
    check(
      failures,
      "same-day-boundary",
      sameDay.outbox.length === 1 &&
        sameDay.outbox[0].html.includes("Délicieux"),
      `outbox=${sameDay.outbox.length} (curseur minuit UTC ${midnight.toISOString()})`,
    );

    // --- 5. Échec du mailer : `{ ok: false }` ---------------------------
    await updateRecord("users", ownerDigest.id, {
      recipeReviewsNotifiedAt: oldCursor,
    });
    const failed = await runFake("fail");
    const failedUser = await getUser(ownerDigest.id);
    check(
      failures,
      "mailer-ok-false-keeps-cursor",
      failed.outbox.length === 0 &&
        failed.result.failures >= 1 &&
        sameInstant(failedUser.recipeReviewsNotifiedAt, oldCursor),
      `outbox=${failed.outbox.length}, failures=${failed.result.failures}, curseur=${failedUser.recipeReviewsNotifiedAt}`,
    );

    // --- 6. Exception du mailer (getSenderAddress) ----------------------
    const thrown = await runFake("throw");
    const thrownUser = await getUser(ownerDigest.id);
    check(
      failures,
      "mailer-throw-keeps-cursor",
      thrown.outbox.length === 0 &&
        thrown.result.failures >= 1 &&
        sameInstant(thrownUser.recipeReviewsNotifiedAt, oldCursor),
      `outbox=${thrown.outbox.length}, failures=${thrown.result.failures}, curseur=${thrownUser.recipeReviewsNotifiedAt}`,
    );

    // --- 7. Préférence désactivée : curseur avancé sans email -----------
    // Le compte du scénario d'échec est encore éligible (curseur intact) :
    // le désactiver pour que l'outbox ne mesure que le compte préférence off.
    await updateRecord("users", ownerDigest.id, {
      notifyRecipeReviews: false,
    });
    const ownerPrefOff = await createUser({
      email: `probe-digest-prefoff-${suffix}@example.invalid`,
      notify: false,
      cursor: oldCursor,
    });
    const recipePrefOff = await createRecipe(
      "Probe préférence off",
      ownerPrefOff.id,
    );
    await createReview(recipePrefOff.id, reviewer.id, { rating: 3 });
    const prefOffRun = await runFake("ok");
    const prefOffUser = await getUser(ownerPrefOff.id);
    check(
      failures,
      "preference-off-advances-cursor",
      prefOffRun.outbox.length === 0 &&
        sameInstant(
          prefOffUser.recipeReviewsNotifiedAt,
          prefOffRun.result.runStart,
        ),
      `outbox=${prefOffRun.outbox.length}, curseur=${prefOffUser.recipeReviewsNotifiedAt}`,
    );

    // --- 8. Aucun avis : curseur avancé ---------------------------------
    const ownerNoReviews = await createUser({
      email: `probe-digest-noreview-${suffix}@example.invalid`,
      notify: true,
      cursor: oldCursor,
    });
    const noReviewRun = await runFake("ok");
    const noReviewUser = await getUser(ownerNoReviews.id);
    check(
      failures,
      "no-reviews-advances-cursor",
      noReviewRun.outbox.length === 0 &&
        sameInstant(
          noReviewUser.recipeReviewsNotifiedAt,
          noReviewRun.result.runStart,
        ),
      `outbox=${noReviewRun.outbox.length}, curseur=${noReviewUser.recipeReviewsNotifiedAt}`,
    );

    // --- 9. Curseur absent : traité comme début de run ------------------
    const ownerNoCursor = await createUser({
      email: `probe-digest-nocursor-${suffix}@example.invalid`,
      notify: true,
    });
    const recipeNoCursor = await createRecipe(
      "Probe curseur absent",
      ownerNoCursor.id,
    );
    await createReview(recipeNoCursor.id, reviewer.id, { rating: 5 });
    const futureNow = new Date(Date.now() + 3600_000).toISOString();
    const noCursorRun = await runFake("ok", { now: futureNow });
    const noCursorUser = await getUser(ownerNoCursor.id);
    check(
      failures,
      "missing-cursor-no-catchup",
      noCursorRun.outbox.length === 0 &&
        noCursorRun.result.runStart === futureNow &&
        sameInstant(noCursorUser.recipeReviewsNotifiedAt, futureNow),
      `outbox=${noCursorRun.outbox.length}, runStart=${noCursorRun.result.runStart}, curseur=${noCursorUser.recipeReviewsNotifiedAt}`,
    );

    // --- 10. Avis de l'auteur exclus ------------------------------------
    const ownerSelf = await createUser({
      email: `probe-digest-self-${suffix}@example.invalid`,
      notify: true,
      cursor: oldCursor,
    });
    const recipeSelf = await createRecipe(
      "Probe avis de l'auteur",
      ownerSelf.id,
    );
    await createReview(recipeSelf.id, ownerSelf.id, {
      rating: 5,
      comment: "Mon avis",
    });
    const selfRun = await runFake("ok");
    const selfUser = await getUser(ownerSelf.id);
    check(
      failures,
      "author-review-excluded",
      selfRun.outbox.length === 0 &&
        sameInstant(selfUser.recipeReviewsNotifiedAt, selfRun.result.runStart),
      `outbox=${selfRun.outbox.length}, curseur=${selfUser.recipeReviewsNotifiedAt}`,
    );

    // --- 11. Flag présent : le handler exécute le runner ----------------
    await stopPb(running);
    running = startPb(temp, { ENKA_REVIEW_DIGEST_ENABLED: "1" });
    await waitForHealth(running);
    const adminAgain = await pbFetch(
      "/api/collections/_superusers/auth-with-password",
      {
        method: "POST",
        body: {
          identity: credentials.adminEmail,
          password: credentials.adminPassword,
        },
      },
    );
    if (adminAgain.status !== 200) {
      throw new Error(`Admin auth (flag=1) → ${adminAgain.status}`);
    }
    adminToken = adminAgain.json.token as string;

    const ownerFlagOn = await createUser({
      email: `probe-digest-flagon-${suffix}@example.invalid`,
      notify: true,
      cursor: oldCursor,
    });
    const recipeFlagOn = await createRecipe(
      "Probe flag présent",
      ownerFlagOn.id,
    );
    await createReview(recipeFlagOn.id, reviewer.id, {
      rating: 4,
      comment: "Avis flag présent",
    });

    const failuresBefore = await countLogs(
      adminToken,
      "review digest: envoi echoue",
    );
    const flagOnCron = await runRealCron();
    const logged = await waitForLog(
      adminToken,
      "review digest: envoi echoue",
      failuresBefore,
      10000,
    );
    const flagOnUser = await getUser(ownerFlagOn.id);
    check(
      failures,
      "flag-present-runs-and-failure-keeps-cursor",
      flagOnCron === 204 &&
        logged > failuresBefore &&
        sameInstant(flagOnUser.recipeReviewsNotifiedAt, oldCursor),
      `POST /api/crons/review_digest → ${flagOnCron}, logs d'échec ${failuresBefore}→${logged}, curseur=${flagOnUser.recipeReviewsNotifiedAt} (sender vidé)`,
    );
  } finally {
    await stopPb(running);
    if (failures.length === 0) {
      rmSync(root, { recursive: true, force: true });
    } else {
      console.log(`# Copie conservée pour inspection : ${root}`);
    }
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} FAIL`);
    for (const failure of failures) {
      console.error(`- ${failure.tag}: ${failure.detail}`);
    }
    process.exit(1);
  }
  console.log("\nVerdict global : ok");
}

await main();
