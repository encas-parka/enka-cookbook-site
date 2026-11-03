/**
 * T14 probe — références faibles de `event_materiel` contre une instance PB.
 *
 * Vérifie au seam HTTP que `sourceMaterielId` et `loanId` ne sont plus des
 * relations mais des champs texte (ADR 0010) :
 *   1. le schéma des deux champs vaut `type: "text"` (plus de `collectionId`) ;
 *   2. une projection pointant vers un matériel et un prêt existants est
 *      acceptée et les valeurs reviennent à l'identique (l'import remappe les
 *      refIds en ids PB — mêmes chaînes que celles écrites par l'app) ;
 *   3. un identifiant orphelin (aucun record cible) est accepté : la cible peut
 *      avoir disparu, la projection garde son snapshot. En relation, PocketBase
 *      rejetait cette écriture en 400.
 *
 * Les deux projections de contrôle sont supprimées en fin de passe (bloc
 * finally) : sur une instance saine la sonde laisse la base dans son état
 * d'origine et rejoue sans effet de bord. Le DELETE passe par l'API : si les
 * hooks de tombstone de l'instance échouent (`createTombstone is not defined`),
 * la suppression des collections syncées répond 400 — viser une instance
 * jetable (`--hooksDir` vide) ; à défaut, deux lignes « T14 probe … » restent.
 *
 * Credentials: `scripts_dev/.env.local` (PB_URL, PB_ADMIN_EMAIL,
 * PB_ADMIN_PASSWORD). `PB_URL` dans l'environnement prend le pas — pratique
 * pour viser une instance jetable migrée (copie de pb_data) plutôt que la base
 * de dev partagée.
 *
 * Usage: bun run scripts_dev/probe-t14-weak-refs.ts
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTS_DIR = import.meta.dir;
const ENV_FILE = join(SCRIPTS_DIR, ".env.local");
const TIMEOUT_MS = 8000;

const ORPHAN_MATERIEL_ID = "t14orphanmateri";
const ORPHAN_LOAN_ID = "t14orphanloanid";

interface Env {
  base: string;
  adminEmail: string;
  adminPassword: string;
}

function loadEnv(): Env {
  if (!existsSync(ENV_FILE)) {
    console.error(`Missing ${ENV_FILE} — add PB_URL / PB_ADMIN_* there.`);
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
  const base = (process.env.PB_URL || env.PB_URL || "").replace(/\/$/, "");
  if (!base) {
    console.error(`Missing PB_URL in ${ENV_FILE} (or in the environment)`);
    process.exit(1);
  }
  return {
    base,
    adminEmail: env.PB_ADMIN_EMAIL,
    adminPassword: env.PB_ADMIN_PASSWORD,
  };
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
    // non-JSON body — keep null
  }
  return { status: res.status, json };
}

const failures: string[] = [];

function verdict(ok: boolean, tag: string, detail: string): void {
  console.log(`VERDICT ${tag}: ${ok ? "ok" : "FAIL"} — ${detail}`);
  if (!ok) failures.push(tag);
}

async function main(): Promise<void> {
  const env = loadEnv();
  console.log(`# T14 probe against ${env.base}`);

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
    console.error(
      `Admin auth failed (${admin.status}) — check PB_ADMIN_* in .env.local`,
    );
    process.exit(1);
  }
  const token = admin.json.token as string;

  // 1. Schéma : les deux champs sont du texte, sans collection cible.
  const collection = await pbFetch(
    env.base,
    "/api/collections/event_materiel",
    { token },
  );
  if (collection.status !== 200) {
    console.error(`event_materiel schema unavailable (${collection.status})`);
    process.exit(1);
  }
  for (const name of ["sourceMaterielId", "loanId"]) {
    const field = (collection.json.fields ?? []).find(
      (f: any) => f.name === name,
    );
    const ok = field?.type === "text" && !field?.collectionId;
    verdict(
      ok,
      `schema.${name}`,
      ok
        ? "type=text"
        : `type=${field?.type ?? "absent"} collectionId=${field?.collectionId ?? ""}`,
    );
  }

  // 2. Cibles existantes : un event (obligatoire, relation requise), un
  //    matériel et un prêt réels pour le contrôle de fidélité.
  const events = await pbFetch(
    env.base,
    "/api/collections/events/records?perPage=1&sort=-created",
    { token },
  );
  const eventId = events.json?.items?.[0]?.id as string | undefined;
  if (!eventId) {
    console.error("No event in the target database — cannot exercise the API");
    process.exit(1);
  }
  const materiel = await pbFetch(
    env.base,
    "/api/collections/materiel/records?perPage=1",
    { token },
  );
  const materielId = materiel.json?.items?.[0]?.id as string | undefined;
  const loans = await pbFetch(
    env.base,
    "/api/collections/materiel_loan/records?perPage=1",
    { token },
  );
  const loanId = loans.json?.items?.[0]?.id as string | undefined;
  verdict(
    !!materielId && !!loanId,
    "fixtures",
    `event=${eventId} materiel=${materielId ?? "none"} loan=${loanId ?? "none"}`,
  );

  const created: string[] = [];
  try {
    // 3. Projection pointant vers un matériel et un prêt existants.
    const linked = await pbFetch(
      env.base,
      "/api/collections/event_materiel/records",
      {
        method: "POST",
        token,
        body: {
          eventId,
          name: "T14 probe lien",
          type: "other",
          status: "to_find",
          quantity: 1,
          sourceMaterielId: materielId,
          loanId,
        },
      },
    );
    if (linked.status === 200) created.push(linked.json.id);
    verdict(
      linked.status === 200 &&
        linked.json.sourceMaterielId === materielId &&
        linked.json.loanId === loanId,
      "create.existing-targets",
      `status=${linked.status} sourceMaterielId=${linked.json?.sourceMaterielId} loanId=${linked.json?.loanId}`,
    );

    // 4. Projection dont les ids de provenance n'existent nulle part.
    const orphan = await pbFetch(
      env.base,
      "/api/collections/event_materiel/records",
      {
        method: "POST",
        token,
        body: {
          eventId,
          name: "T14 probe orphelin",
          type: "other",
          status: "to_find",
          quantity: 1,
          sourceMaterielId: ORPHAN_MATERIEL_ID,
          loanId: ORPHAN_LOAN_ID,
        },
      },
    );
    if (orphan.status === 200) created.push(orphan.json.id);
    verdict(
      orphan.status === 200 &&
        orphan.json.sourceMaterielId === ORPHAN_MATERIEL_ID &&
        orphan.json.loanId === ORPHAN_LOAN_ID,
      "create.orphan-ids",
      `status=${orphan.status} sourceMaterielId=${orphan.json?.sourceMaterielId} loanId=${orphan.json?.loanId}`,
    );
  } finally {
    for (const id of created) {
      const del = await pbFetch(
        env.base,
        `/api/collections/event_materiel/records/${id}`,
        { method: "DELETE", token },
      );
      console.log(
        `cleanup event_materiel ${id}: ${del.status} ${del.status === 200 ? "" : JSON.stringify(del.json)}`,
      );
    }
  }

  if (failures.length > 0) {
    console.error(
      `\n${failures.length} verdict(s) FAIL: ${failures.join(", ")}`,
    );
    process.exit(1);
  }
  console.log("\nAll verdicts ok.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
