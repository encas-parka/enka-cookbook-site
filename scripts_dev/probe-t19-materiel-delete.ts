/**
 * T19 probe — garde de suppression du matériel contre une instance PB jetable.
 *
 * Vérifie le branchement réel du hook `onRecordDeleteRequest` (pas seulement
 * la fonction de décision) :
 *   - refus actif : un matériel référencé par un prêt `asked` → 400, record
 *     toujours présent, aucune tombstone ;
 *   - passage : un matériel référencé par un prêt `completed` → 204,
 *     tombstone `materiel` produite, projection `event_materiel` conservée
 *     avec son `sourceMaterielId` (référence faible) ;
 *   - rangement : un parent `storeIn` → 204, enfant conservé et détaché
 *     (`storeIn` vidé) ;
 *   - prêt actif vs détachement : le refus gagne, l'enfant reste attaché.
 *
 * SÉCURITÉ DES DONNÉES : la sonde crée et supprime des records. Elle REFUSE
 * de tourner sans URL explicite (`PB_PROBE_URL` ou `--url=`) et refuse le
 * port 8090 (base dev). Copier `pb_data` dans un répertoire jetable, démarrer
 * une instance sur un autre port :
 *
 *   cp -r pocketbase/pb_data /tmp/orchestrate/pb-t19
 *   pocketbase/pocketbase serve --dir=/tmp/orchestrate/pb-t19 \
 *     --hooksDir=pocketbase/pb_hooks --migrationsDir=pocketbase/pb_migrations \
 *     --http=127.0.0.1:8091
 *   PB_PROBE_URL=http://127.0.0.1:8091 \
 *     bun run scripts_dev/probe-t19-materiel-delete.ts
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

async function countTombstones(
  base: string,
  token: string,
  targetId: string,
): Promise<number> {
  const res = await pbFetch(
    base,
    `/api/collections/deletions/records?filter=targetId='${targetId}'&perPage=50`,
    { token },
  );
  if (res.status !== 200) return -1;
  return (res.json?.items ?? []).length;
}

async function main(): Promise<void> {
  const credentials = loadCredentials();
  const env: Env = { ...credentials, base: resolveBase() };
  const failures: Failure[] = [];
  const suffix = Date.now().toString(36);
  console.log(`# T19 probe against ${env.base} (suffix ${suffix})`);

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
      body: {
        identity: env.adminEmail,
        password: env.adminPassword,
      },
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
      {
        method: "POST",
        token: adminToken,
        body,
      },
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
    const id = res.json.id as string;
    if (track) track.list.push(id);
    return res.json as Record<string, any>;
  }

  try {
    // --- Fixtures -------------------------------------------------------
    const activeMateriel = await createRecord(
      "materiel",
      {
        name: `T19 active ${suffix}`,
        type: "other",
        quantity: 1,
        createdBy: userId,
      },
      { list: created.materiel },
    );
    const pastMateriel = await createRecord(
      "materiel",
      {
        name: `T19 past ${suffix}`,
        type: "other",
        quantity: 1,
        createdBy: userId,
      },
      { list: created.materiel },
    );
    const parentMateriel = await createRecord(
      "materiel",
      {
        name: `T19 storage ${suffix}`,
        type: "other",
        quantity: 1,
        createdBy: userId,
      },
      { list: created.materiel },
    );
    if (!activeMateriel || !pastMateriel || !parentMateriel) return;

    const childMateriel = await createRecord(
      "materiel",
      {
        name: `T19 child ${suffix}`,
        type: "other",
        quantity: 1,
        createdBy: userId,
        storeIn: parentMateriel.id,
      },
      { list: created.materiel },
    );
    if (!childMateriel) return;

    const activeLoan = await createRecord(
      "materiel_loan",
      {
        status: "asked",
        startDate: new Date().toISOString().slice(0, 10),
        endDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        responsibleId: userId,
        borrowerUser: userId,
        createdBy: userId,
        materiels: [
          {
            materielId: activeMateriel.id,
            materielName: activeMateriel.name,
            quantity: 1,
          },
        ],
      },
      { list: created.loans },
    );
    const pastLoan = await createRecord(
      "materiel_loan",
      {
        status: "completed",
        startDate: new Date().toISOString().slice(0, 10),
        endDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        responsibleId: userId,
        borrowerUser: userId,
        createdBy: userId,
        materiels: [
          {
            materielId: pastMateriel.id,
            materielName: pastMateriel.name,
            quantity: 1,
          },
        ],
      },
      { list: created.loans },
    );
    if (!activeLoan || !pastLoan) return;

    const event = await createRecord(
      "events",
      {
        name: `T19 event ${suffix}`,
        dateStart: new Date().toISOString(),
        dateEnd: new Date(Date.now() + 86400000).toISOString(),
        status: "confirmed",
        createdBy: userId,
      },
      { list: created.events },
    );
    if (!event) return;

    const projection = await createRecord(
      "event_materiel",
      {
        eventId: event.id,
        name: pastMateriel.name,
        quantity: 1,
        type: "other",
        status: "to_find",
        sourceMaterielId: pastMateriel.id,
        loanId: pastLoan.id,
        createdBy: userId,
      },
      { list: created.eventMateriel },
    );
    if (!projection) return;

    // --- 1. Prêt actif : refus, record intact, aucune tombstone ---------
    const refused = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${activeMateriel.id}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "refuse-active-loan",
      refused.status === 400,
      `DELETE → ${refused.status} (attendu 400)`,
    );
    const stillThere = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${activeMateriel.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "refused-record-intact",
      stillThere.status === 200,
      `GET → ${stillThere.status} (attendu 200)`,
    );
    check(
      failures,
      "refused-no-tombstone",
      (await countTombstones(env.base, adminToken, activeMateriel.id)) === 0,
      "aucune tombstone pour le refus",
    );

    // --- 2. Prêt terminé : delete, tombstone, projection conservée ------
    const deletedPast = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${pastMateriel.id}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "delete-completed-loan",
      deletedPast.status === 204,
      `DELETE → ${deletedPast.status} (attendu 204)`,
    );
    const gone = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${pastMateriel.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "deleted-record-absent",
      gone.status === 404,
      `GET → ${gone.status} (attendu 404)`,
    );
    check(
      failures,
      "tombstone-produced",
      (await countTombstones(env.base, adminToken, pastMateriel.id)) === 1,
      "une tombstone materiel produite",
    );
    const projectionAfter = await pbFetch(
      env.base,
      `/api/collections/event_materiel/records/${projection.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "projection-snapshot-kept",
      projectionAfter.status === 200 &&
        projectionAfter.json?.sourceMaterielId === pastMateriel.id,
      `projection ${projectionAfter.status}, sourceMaterielId=${projectionAfter.json?.sourceMaterielId}`,
    );

    // --- 3. Rangement : parent supprimé, enfant détaché -----------------
    const deletedParent = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${parentMateriel.id}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "delete-storage-parent",
      deletedParent.status === 204,
      `DELETE → ${deletedParent.status} (attendu 204)`,
    );
    const childAfter = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${childMateriel.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "storage-child-detached",
      childAfter.status === 200 && (childAfter.json?.storeIn ?? "") === "",
      `enfant ${childAfter.status}, storeIn="${childAfter.json?.storeIn ?? ""}"`,
    );

    // --- 4. Le refus prime sur le détachement ----------------------------
    // L'enfant redevient un rangement du matériel prêté : retenter le delete
    // doit refuser SANS détacher l'enfant (le refus précède le détachement).
    await pbFetch(
      env.base,
      `/api/collections/materiel/records/${childMateriel.id}`,
      {
        method: "PATCH",
        token: adminToken,
        body: { storeIn: activeMateriel.id },
      },
    );
    const refusedAgain = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${activeMateriel.id}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "refusal-precedes-detach",
      refusedAgain.status === 400,
      `DELETE avec prêt actif et enfant rangé → ${refusedAgain.status} (attendu 400)`,
    );
    const childStillAttached = await pbFetch(
      env.base,
      `/api/collections/materiel/records/${childMateriel.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "child-kept-attached-on-refusal",
      childStillAttached.status === 200 &&
        childStillAttached.json?.storeIn === activeMateriel.id,
      `enfant storeIn="${childStillAttached.json?.storeIn ?? ""}" (attendu ${activeMateriel.id})`,
    );
  } finally {
    // --- Cleanup (admin) ------------------------------------------------
    for (const id of created.eventMateriel) {
      await pbFetch(env.base, `/api/collections/event_materiel/records/${id}`, {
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
    for (const id of created.loans) {
      await pbFetch(env.base, `/api/collections/materiel_loan/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    // Les enfants d'abord : un enfant rangé dans le matériel actif bloquerait
    // son delete (relation `storeIn`) même après le refus du prêt.
    for (const id of [...created.materiel].reverse()) {
      await pbFetch(env.base, `/api/collections/materiel/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    // Purger les tombstones produites par la sonde elle-même pour laisser la
    // copie jetable dans l'état où elle l'a trouvée.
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
      ? "VERDICT global: ok — hook actif, tombstone produite, rangement détaché, projections conservées"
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
