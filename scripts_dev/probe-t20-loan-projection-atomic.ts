/**
 * T20 probe — atomicité serveur du lot « prêt + projection ».
 *
 * Vérifie sur une instance PocketBase **jetable** (hooks et règles réels) que
 * `POST /api/batch` est bien une transaction unique pour les deux collections
 * que `MaterielStore` écrit ensemble :
 *   - succès : le prêt `materiel_loan` et sa ligne `event_materiel` sont créés
 *     par le même lot, la projection porte ses références faibles
 *     (`loanId` / `sourceMaterielId`) ;
 *   - échec : une seconde sous-requête invalide (`event_materiel.eventId`
 *     inexistant) annule la création du prêt — aucun prêt fantôme ;
 *   - le lot suivant reste sain (la transaction précédente n'a rien laissé).
 *
 * SÉCURITÉ DES DONNÉES : la sonde crée et supprime des records. Elle REFUSE
 * de tourner sans URL explicite (`PB_PROBE_URL` ou `--url=`) et refuse le
 * port 8090 (base dev). Copier `pb_data` dans un répertoire jetable, démarrer
 * une instance sur un autre port :
 *
 *   cp -r pocketbase/pb_data /tmp/orchestrate/pb-t20
 *   pocketbase/pocketbase serve --dir=/tmp/orchestrate/pb-t20 \
 *     --hooksDir=pocketbase/pb_hooks --migrationsDir=pocketbase/pb_migrations \
 *     --http=127.0.0.1:8092
 *   PB_PROBE_URL=http://127.0.0.1:8092 \
 *     bun run scripts_dev/probe-t20-loan-projection-atomic.ts
 *
 * Credentials : `scripts_dev/.env.local` (jamais en dur).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTS_DIR = import.meta.dir;
const ENV_FILE = join(SCRIPTS_DIR, ".env.local");
const TIMEOUT_MS = 8000;

interface Env {
  base: string;
  adminEmail: string;
  adminPassword: string;
  userEmail: string;
  userPassword: string;
}

function loadCredentials(): Omit<Env, "base"> {
  if (!existsSync(ENV_FILE)) {
    console.error(`Missing ${ENV_FILE} — add PB_ADMIN_* / PB_USER_* there.`);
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
  const missing = [
    "PB_ADMIN_EMAIL",
    "PB_ADMIN_PASSWORD",
    "PB_USER_EMAIL",
    "PB_USER_PASSWORD",
  ].filter((k) => !env[k]);
  if (missing.length > 0) {
    console.error(`Missing env keys in ${ENV_FILE}: ${missing.join(", ")}`);
    process.exit(1);
  }
  return {
    adminEmail: env.PB_ADMIN_EMAIL,
    adminPassword: env.PB_ADMIN_PASSWORD,
    userEmail: env.PB_USER_EMAIL,
    userPassword: env.PB_USER_PASSWORD,
  };
}

function resolveBase(): string {
  const flag = process.argv.find((arg) => arg.startsWith("--url="));
  const raw = flag ? flag.slice("--url=".length) : process.env.PB_PROBE_URL;
  if (!raw) {
    console.error(
      "Refusing to run without an explicit disposable URL. Pass PB_PROBE_URL or --url=.",
    );
    process.exit(1);
  }
  const base = raw.replace(/\/$/, "");
  if (base.endsWith(":8090")) {
    console.error(
      "Refusing the dev base (port 8090). Run against a disposable copy of pb_data.",
    );
    process.exit(1);
  }
  return base;
}

async function pbFetch(
  base: string,
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${base}${path}`, {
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

interface Failure {
  tag: string;
  detail: string;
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

/** Id PB valide (15 chars [a-z0-9]) unique pour la sonde. */
function probeId(prefix: string, suffix: string): string {
  return `${prefix}${suffix}`.slice(0, 15).padEnd(15, "0");
}

async function main(): Promise<void> {
  const credentials = loadCredentials();
  const env: Env = { ...credentials, base: resolveBase() };
  const failures: Failure[] = [];
  const suffix = Date.now().toString(36).slice(-8);
  console.log(`# T20 probe against ${env.base} (suffix ${suffix})`);

  const health = await pbFetch(env.base, "/api/health");
  if (health.status !== 200) {
    console.error(`PB not healthy on ${env.base} (${health.status})`);
    process.exit(1);
  }

  const admin = await pbFetch(
    env.base,
    "/api/collections/_superusers/auth-with-password",
    {
      method: "POST",
      body: { identity: env.adminEmail, password: env.adminPassword },
    },
  );
  if (admin.status !== 200) {
    console.error(`Admin auth failed (${admin.status})`);
    process.exit(1);
  }
  const adminToken = admin.json.token as string;

  const user = await pbFetch(
    env.base,
    "/api/collections/users/auth-with-password",
    {
      method: "POST",
      body: { identity: env.userEmail, password: env.userPassword },
    },
  );
  if (user.status !== 200) {
    console.error(`User auth failed (${user.status})`);
    process.exit(1);
  }
  const userId = user.json.record.id as string;
  const userToken = user.json.token as string;

  const created = {
    materiel: [] as string[],
    loans: [] as string[],
    eventMateriel: [] as string[],
    events: [] as string[],
  };

  async function createRecord(
    collection: string,
    body: Record<string, unknown>,
    track?: { list: string[] },
  ): Promise<Record<string, any> | null> {
    const res = await pbFetch(
      env.base,
      `/api/collections/${collection}/records`,
      { method: "POST", token: adminToken, body },
    );
    if (res.status !== 200) {
      check(
        failures,
        `create-${collection}`,
        false,
        `${res.status} ${JSON.stringify(res.json).slice(0, 200)}`,
      );
      return null;
    }
    if (track) track.list.push(res.json.id as string);
    return res.json as Record<string, any>;
  }

  /** Batch request in the wire format documented for `POST /api/batch`. */
  function batchRequest(
    requests: Array<{
      method: string;
      url: string;
      body?: Record<string, unknown>;
    }>,
  ): Promise<{ status: number; json: any }> {
    return pbFetch(env.base, "/api/batch", {
      method: "POST",
      token: userToken,
      body: { requests },
    });
  }

  try {
    // --- Fixtures -------------------------------------------------------
    const materiel = await createRecord(
      "materiel",
      {
        name: `T20 material ${suffix}`,
        type: "other",
        quantity: 2,
        createdBy: userId,
      },
      { list: created.materiel },
    );
    const event = await createRecord(
      "events",
      {
        name: `T20 event ${suffix}`,
        dateStart: new Date().toISOString(),
        dateEnd: new Date(Date.now() + 86400000).toISOString(),
        status: "confirmed",
        createdBy: userId,
      },
      { list: created.events },
    );
    if (!materiel || !event) return;

    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    const loanBody = (loanId: string) => ({
      id: loanId,
      startDate: today,
      endDate: tomorrow,
      responsibleId: userId,
      responsibleName: "T20 probe",
      ownerId: "",
      ownerName: "",
      materiels: [
        {
          materielId: materiel.id,
          materielName: materiel.name,
          quantity: 2,
        },
      ],
      status: "accepted",
      borrowerUser: userId,
      createdBy: userId,
      eventId: event.id,
      eventName: event.name,
    });

    const projectionBody = (
      projectionId: string,
      loanId: string,
      eventId: string,
    ) => ({
      id: projectionId,
      eventId,
      name: materiel.name,
      quantity: 2,
      type: "other",
      status: "confirmed",
      loanId,
      sourceMaterielId: materiel.id,
      createdBy: userId,
    });

    // --- 1. Lot heureux : prêt + projection ------------------------------
    const okLoanId = probeId("t20okloan", suffix);
    const okProjectionId = probeId("t20okproj", suffix);
    const ok = await batchRequest([
      {
        method: "POST",
        url: "/api/collections/materiel_loan/records",
        body: loanBody(okLoanId),
      },
      {
        method: "POST",
        url: "/api/collections/event_materiel/records",
        body: projectionBody(okProjectionId, okLoanId, event.id),
      },
    ]);
    created.loans.push(okLoanId);
    created.eventMateriel.push(okProjectionId);
    check(
      failures,
      "batch-commit",
      ok.status === 200,
      `POST /api/batch → ${ok.status} (attendu 200)`,
    );
    const committedLoan = await pbFetch(
      env.base,
      `/api/collections/materiel_loan/records/${okLoanId}`,
      { token: adminToken },
    );
    check(
      failures,
      "loan-committed",
      committedLoan.status === 200,
      `GET prêt → ${committedLoan.status} (attendu 200)`,
    );
    const committedProjection = await pbFetch(
      env.base,
      `/api/collections/event_materiel/records/${okProjectionId}`,
      { token: adminToken },
    );
    check(
      failures,
      "projection-committed",
      committedProjection.status === 200 &&
        committedProjection.json?.loanId === okLoanId &&
        committedProjection.json?.sourceMaterielId === materiel.id,
      `projection ${committedProjection.status}, loanId=${committedProjection.json?.loanId}`,
    );

    // --- 2. Lot en échec : la projection invalide annule le prêt ---------
    const failedLoanId = probeId("t20kolan", suffix);
    const failedProjectionId = probeId("t20koproj", suffix);
    const missingEventId = probeId("t20noevent", suffix);
    const failed = await batchRequest([
      {
        method: "POST",
        url: "/api/collections/materiel_loan/records",
        body: loanBody(failedLoanId),
      },
      {
        method: "POST",
        url: "/api/collections/event_materiel/records",
        body: projectionBody(failedProjectionId, failedLoanId, missingEventId),
      },
    ]);
    check(
      failures,
      "batch-rollback-status",
      failed.status === 400,
      `POST /api/batch invalide → ${failed.status} (attendu 400)`,
    );
    const ghostLoan = await pbFetch(
      env.base,
      `/api/collections/materiel_loan/records/${failedLoanId}`,
      { token: adminToken },
    );
    check(
      failures,
      "no-ghost-loan",
      ghostLoan.status === 404,
      `GET prêt annulé → ${ghostLoan.status} (attendu 404)`,
    );
    const ghostProjection = await pbFetch(
      env.base,
      `/api/collections/event_materiel/records/${failedProjectionId}`,
      { token: adminToken },
    );
    check(
      failures,
      "no-orphan-projection",
      ghostProjection.status === 404,
      `GET projection annulée → ${ghostProjection.status} (attendu 404)`,
    );

    // --- 3. Le lot suivant reste sain -----------------------------------
    const nextLoanId = probeId("t20nextloan", suffix);
    const nextProjectionId = probeId("t20nextproj", suffix);
    const next = await batchRequest([
      {
        method: "POST",
        url: "/api/collections/materiel_loan/records",
        body: loanBody(nextLoanId),
      },
      {
        method: "POST",
        url: "/api/collections/event_materiel/records",
        body: projectionBody(nextProjectionId, nextLoanId, event.id),
      },
    ]);
    created.loans.push(nextLoanId);
    created.eventMateriel.push(nextProjectionId);
    check(
      failures,
      "next-batch-healthy",
      next.status === 200,
      `lot suivant → ${next.status} (attendu 200)`,
    );
    check(
      failures,
      "first-batch-intact",
      (
        await pbFetch(
          env.base,
          `/api/collections/materiel_loan/records/${okLoanId}`,
          { token: adminToken },
        )
      ).status === 200,
      "le lot en échec n'a pas touché le lot précédent",
    );
  } finally {
    // --- Cleanup (admin) ------------------------------------------------
    for (const id of created.eventMateriel) {
      await pbFetch(env.base, `/api/collections/event_materiel/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.loans) {
      await pbFetch(env.base, `/api/collections/materiel_loan/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.events) {
      await pbFetch(env.base, `/api/collections/events/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.materiel) {
      await pbFetch(env.base, `/api/collections/materiel/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    const cleanupIds = new Set([
      ...created.materiel,
      ...created.loans,
      ...created.eventMateriel,
      ...created.events,
    ]);
    for (const id of cleanupIds) {
      const tombstones = await pbFetch(
        env.base,
        `/api/collections/deletions/records?filter=targetId='${id}'&perPage=50`,
        { token: adminToken },
      );
      for (const item of tombstones.json?.items ?? []) {
        await pbFetch(
          env.base,
          `/api/collections/deletions/records/${item.id}`,
          { method: "DELETE", token: adminToken },
        );
      }
    }
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — lot prêt+projection transactionnel, aucun prêt fantôme, projection liée"
      : `VERDICT global: FAIL — ${failures.length} vérification(s) en échec`,
  );
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAILED ${failure.tag}: ${failure.detail}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`probe failed: ${err}`);
  process.exit(1);
});
