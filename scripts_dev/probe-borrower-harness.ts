/**
 * Harnais partagé des sondes PocketBase « Emprunteurs d'équipe » (gelé après
 * le ticket 01 — les scripts de sonde 02 à 07 le consomment).
 *
 * Fournit :
 *   - une instance PocketBase **jetable** : copie de `pb_data`,
 *     `pb_migrations` et `pb_hooks` dans un répertoire temporaire, démarrage
 *     sur un port dédié (18099 par défaut), arrêt et suppression ;
 *   - le compte admin (`scripts_dev/.env.local`, jamais en dur) ;
 *   - des comptes de sonde authentifiés (`users`) : `owner`, `member`,
 *     `borrower` (ligne `team_borrowers` active), `revoked` (ligne révoquée),
 *     `outsider` (ni membre ni emprunteur) ;
 *   - une équipe de référence (`team`) avec `owner` et `member`, son
 *     catalogue matériel (`materials.ballon`, `materials.tente` avec 1 en
 *     réparation, `materials.casse` au stock exploitable nul) et les lignes
 *     emprunteur des acteurs ;
 *   - des helpers de requête et de fixtures (`request`, `fixture`,
 *     `createUser`, `createTeam`, `createMateriel`, `createBorrowerLine`,
 *     `createBorrowerSettings`, `createLoan`, `getRecord`, `deleteRecord`,
 *     `listRecords`) ;
 *   - `check(failures, tag, ok, detail)` pour les verdicts uniformes.
 *
 * Sécurité des données : l'instance est isolée (copie temporaire), refuse de
 * démarrer si la base dev 8090 répond (copie cohérente) ou si le port de sonde
 * est déjà occupé, et supprime son répertoire à l'arrêt sauf `keepTemp`.
 * Les hooks de la copie peuvent être augmentés via `extraHooks` (nom de
 * fichier → source), notamment pour prouver un rollback.
 */

import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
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
const SERVER_LOG = "/tmp/agents/probe-borrower-pb.log";
const DEFAULT_PORT = 18099;
const DEV_URL = "http://127.0.0.1:8090";
const TIMEOUT_MS = 15000;

export interface ProbeResponse {
  status: number;
  headers: Headers;
  text: string;
  json: any;
}

export interface ProbeRequestInit {
  method?: string;
  token?: string;
  json?: unknown;
  headers?: Record<string, string>;
}

export interface ProbeActor {
  id: string;
  email: string;
  name: string;
  password: string;
  token: string;
}

export interface ProbeTeam {
  id: string;
  name: string;
}

export interface ProbeMateriel {
  id: string;
  name: string;
  quantity: number;
  repairQuantity: number;
}

export interface ProbeDirs {
  root: string;
  dataDir: string;
  hooksDir: string;
  migrationsDir: string;
}

export interface BorrowerProbeOptions {
  /** Port HTTP de l'instance jetable (18099 par défaut). */
  port?: number;
  /** Suffixe unique des fixtures (défaut : horodatage base 36). */
  suffix?: string;
  /** Hooks supplémentaires écrits dans la copie des hooks (nom → source). */
  extraHooks?: Record<string, string>;
  /** Variables d'environnement supplémentaires transmises à PocketBase. */
  env?: Record<string, string>;
  /** Conserver le répertoire temporaire à l'arrêt (débogage). */
  keepTemp?: boolean;
  /** Ne pas refuser si la base dev 8090 répond (défaut : false). */
  allowDevRunning?: boolean;
}

export interface BorrowerProbeContext {
  base: string;
  suffix: string;
  password: string;
  adminToken: string;
  adminEmail: string;
  dirs: ProbeDirs;
  logFile: string;
  actors: {
    owner: ProbeActor;
    member: ProbeActor;
    borrower: ProbeActor;
    revoked: ProbeActor;
    outsider: ProbeActor;
  };
  team: ProbeTeam;
  materials: {
    ballon: ProbeMateriel;
    tente: ProbeMateriel;
    casse: ProbeMateriel;
  };
  request: (path: string, init?: ProbeRequestInit) => Promise<ProbeResponse>;
  adminRequest: (
    path: string,
    init?: Omit<ProbeRequestInit, "token">,
  ) => Promise<ProbeResponse>;
  fixture: (
    collection: string,
    body: Record<string, unknown>,
    token?: string,
  ) => Promise<Record<string, any>>;
  createRecord: (
    collection: string,
    body: Record<string, unknown>,
    token?: string,
  ) => Promise<ProbeResponse>;
  getRecord: (
    collection: string,
    id: string,
    token?: string,
  ) => Promise<ProbeResponse>;
  deleteRecord: (
    collection: string,
    id: string,
    token?: string,
  ) => Promise<ProbeResponse>;
  listRecords: (
    collection: string,
    query?: {
      filter?: string;
      sort?: string;
      perPage?: number;
      token?: string;
    },
  ) => Promise<ProbeResponse>;
  createUser: (
    label: string,
    options?: { name?: string; authenticate?: boolean; email?: string },
  ) => Promise<ProbeActor>;
  createTeam: (input: {
    name: string;
    owners: string[];
    members: string[];
  }) => Promise<ProbeTeam>;
  createMateriel: (input: {
    name: string;
    teamId: string;
    quantity?: number;
    repairQuantity?: number;
    type?: string;
  }) => Promise<ProbeMateriel>;
  createBorrowerLine: (input: {
    team: string;
    user: string;
    status?: "active" | "revoked";
    source?: "link" | "invitation";
    invitedBy?: string;
    revokedAt?: string;
    revokedBy?: string;
  }) => Promise<Record<string, any>>;
  createBorrowerSettings: (input: {
    team: string;
    token?: string;
    linkEnabled?: boolean;
    allowBorrowerReturn?: boolean;
    rotatedAt?: string;
  }) => Promise<Record<string, any>>;
  createLoan: (
    input: Record<string, unknown>,
    token?: string,
  ) => Promise<Record<string, any>>;
  stop: () => Promise<void>;
}

export interface CheckFailure {
  tag: string;
  detail: string;
}

export function check(
  failures: CheckFailure[],
  tag: string,
  ok: boolean,
  detail: string,
): void {
  console.log(`VERDICT ${tag}: ${ok ? "ok" : "FAIL"} — ${detail}`);
  if (!ok) failures.push({ tag, detail });
}

interface Credentials {
  adminEmail: string;
  adminPassword: string;
}

function loadCredentials(): Credentials {
  if (!existsSync(ENV_FILE)) {
    throw new Error(`Missing ${ENV_FILE} — add PB_ADMIN_* there.`);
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
    (key) => !env[key],
  );
  if (missing.length > 0) {
    throw new Error(`Missing env keys in ${ENV_FILE}: ${missing.join(", ")}`);
  }
  return {
    adminEmail: env.PB_ADMIN_EMAIL,
    adminPassword: env.PB_ADMIN_PASSWORD,
  };
}

async function isHealthy(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/health`, {
      signal: AbortSignal.timeout(800),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

function buildRequest(base: string) {
  return async function request(
    path: string,
    init: ProbeRequestInit = {},
  ): Promise<ProbeResponse> {
    const headers: Record<string, string> = { ...(init.headers || {}) };
    if (init.token) headers.Authorization = init.token;
    let body: string | undefined;
    if (init.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(init.json);
    }
    const res = await fetch(`${base}${path}`, {
      method: init.method ?? "GET",
      headers,
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      // 204 / texte non JSON
    }
    return { status: res.status, headers: res.headers, text, json };
  };
}

function randomToken(suffix: string, salt = "1"): string {
  return `probetoken${salt}${suffix}`
    .replace(/[^a-zA-Z0-9]/g, "")
    .padEnd(48, "0");
}

/**
 * Démarre une instance PocketBase jetable et pose les fixtures de base des
 * sondes Emprunteurs d'équipe. Toujours entourer d'un `try/finally` avec
 * `await ctx.stop()`.
 */
export async function createBorrowerProbe(
  options: BorrowerProbeOptions = {},
): Promise<BorrowerProbeContext> {
  const credentials = loadCredentials();
  const port = options.port ?? DEFAULT_PORT;
  const base = `http://127.0.0.1:${port}`;
  const suffix = options.suffix ?? Date.now().toString(36);
  const password = `probe-borrower-${suffix}`;

  if (!options.allowDevRunning && (await isHealthy(DEV_URL))) {
    throw new Error(
      `Refus : ${DEV_URL} répond (instance dev potentiellement en écriture).`,
    );
  }
  if (await isHealthy(base)) {
    throw new Error(`Refus : ${base} déjà occupé.`);
  }
  if (!existsSync(PB_BIN)) {
    throw new Error(`Binaire PocketBase introuvable : ${PB_BIN}`);
  }

  mkdirSync("/tmp/agents", { recursive: true });
  writeFileSync(SERVER_LOG, "");

  const tempRoot = mkdtempSync(join(tmpdir(), "enka-pb-borrower-"));
  const dirs: ProbeDirs = {
    root: tempRoot,
    dataDir: join(tempRoot, "pb_data"),
    migrationsDir: join(tempRoot, "pb_migrations"),
    hooksDir: join(tempRoot, "pb_hooks"),
  };
  cpSync(PB_DATA, dirs.dataDir, { recursive: true });
  cpSync(PB_MIGRATIONS, dirs.migrationsDir, { recursive: true });
  cpSync(PB_HOOKS, dirs.hooksDir, { recursive: true });
  for (const [name, source] of Object.entries(options.extraHooks ?? {})) {
    writeFileSync(join(dirs.hooksDir, name), source);
  }

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.ENKA_CONTACT_MAIL_DRY_RUN = "1";
  for (const [key, value] of Object.entries(options.env ?? {})) {
    env[key] = value;
  }

  const fd = openSync(SERVER_LOG, "a");
  const proc = Bun.spawn(
    [
      PB_BIN,
      "serve",
      `--dir=${dirs.dataDir}`,
      `--hooksDir=${dirs.hooksDir}`,
      `--migrationsDir=${dirs.migrationsDir}`,
      `--http=127.0.0.1:${port}`,
    ],
    { env, stdout: fd, stderr: fd },
  );

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    if (proc.exitCode === null) {
      proc.kill();
      await proc.exited;
    }
    closeSync(fd);
    if (!options.keepTemp) {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  };

  try {
    let healthy = false;
    for (let i = 0; i < 100; i++) {
      if (proc.exitCode !== null) {
        throw new Error(
          `PB a quitté au démarrage (code ${proc.exitCode}) — voir ${SERVER_LOG}`,
        );
      }
      if (await isHealthy(base)) {
        healthy = true;
        break;
      }
      await Bun.sleep(150);
    }
    if (!healthy) {
      throw new Error(`PB n'a pas répondu sur ${base} — voir ${SERVER_LOG}`);
    }

    const request = buildRequest(base);

    const adminAuth = await request(
      "/api/collections/_superusers/auth-with-password",
      {
        method: "POST",
        json: {
          identity: credentials.adminEmail,
          password: credentials.adminPassword,
        },
      },
    );
    if (adminAuth.status !== 200) {
      throw new Error(
        `Auth admin impossible (${adminAuth.status}): ${adminAuth.text.slice(0, 200)}`,
      );
    }
    const adminToken = adminAuth.json.token as string;

    const adminRequest = (
      path: string,
      init: Omit<ProbeRequestInit, "token"> = {},
    ) => request(path, { ...init, token: adminToken });

    const createRecord = (
      collection: string,
      body: Record<string, unknown>,
      token: string = adminToken,
    ) =>
      request(`/api/collections/${collection}/records`, {
        method: "POST",
        token,
        json: body,
      });

    const fixture = async (
      collection: string,
      body: Record<string, unknown>,
      token: string = adminToken,
    ): Promise<Record<string, any>> => {
      const res = await createRecord(collection, body, token);
      if (res.status !== 200 && res.status !== 201) {
        throw new Error(
          `Fixture ${collection} impossible (${res.status}): ${res.text.slice(0, 300)}`,
        );
      }
      return res.json as Record<string, any>;
    };

    const getRecord = (
      collection: string,
      id: string,
      token: string = adminToken,
    ) => request(`/api/collections/${collection}/records/${id}`, { token });

    const deleteRecord = (
      collection: string,
      id: string,
      token: string = adminToken,
    ) =>
      request(`/api/collections/${collection}/records/${id}`, {
        method: "DELETE",
        token,
      });

    const listRecords = (
      collection: string,
      query: {
        filter?: string;
        sort?: string;
        perPage?: number;
        token?: string;
      } = {},
    ) => {
      const params = new URLSearchParams();
      if (query.filter) params.set("filter", query.filter);
      if (query.sort) params.set("sort", query.sort);
      if (query.perPage !== undefined)
        params.set("perPage", String(query.perPage));
      const suffixQuery = params.toString() ? `?${params.toString()}` : "";
      return request(`/api/collections/${collection}/records${suffixQuery}`, {
        token: query.token ?? adminToken,
      });
    };

    async function authActor(email: string, pass: string) {
      let lastStatus = 0;
      for (let attempt = 0; attempt < 6; attempt++) {
        const res = await request("/api/collections/users/auth-with-password", {
          method: "POST",
          json: { identity: email, password: pass },
        });
        if (res.status === 200) return res.json;
        lastStatus = res.status;
        if (res.status === 429) {
          await Bun.sleep(3300);
          continue;
        }
        throw new Error(
          `Auth ${email} impossible (${res.status}): ${res.text.slice(0, 200)}`,
        );
      }
      throw new Error(`Auth ${email} : rate-limit persistant (${lastStatus})`);
    }

    const createUser = async (
      label: string,
      userOptions: {
        name?: string;
        authenticate?: boolean;
        email?: string;
      } = {},
    ): Promise<ProbeActor> => {
      const email =
        userOptions.email ?? `probe-borrower-${label}-${suffix}@example.test`;
      const name = userOptions.name ?? `Probe ${label} ${suffix}`;
      const created = await createRecord("users", {
        email,
        password,
        passwordConfirm: password,
        name,
        emailVisibility: false,
      });
      if (created.status !== 200 && created.status !== 201) {
        throw new Error(
          `Création utilisateur ${label} impossible (${created.status}): ${created.text.slice(0, 200)}`,
        );
      }
      const id = created.json.id as string;
      const authenticate = userOptions.authenticate !== false;
      const token = authenticate
        ? ((await authActor(email, password)).token as string)
        : "";
      return { id, email, name, password, token };
    };

    const createTeam = async (input: {
      name: string;
      owners: string[];
      members: string[];
    }): Promise<ProbeTeam> => {
      const created = await fixture("teams", {
        name: input.name,
        owners: input.owners,
        members: input.members,
      });
      return { id: created.id as string, name: created.name as string };
    };

    const createMateriel = async (input: {
      name: string;
      teamId: string;
      quantity?: number;
      repairQuantity?: number;
      type?: string;
    }): Promise<ProbeMateriel> => {
      const quantity = input.quantity ?? 1;
      const repairQuantity = input.repairQuantity ?? 0;
      const created = await fixture("materiel", {
        name: input.name,
        teamId: input.teamId,
        type: input.type ?? "other",
        quantity,
        repairQuantity,
      });
      return {
        id: created.id as string,
        name: created.name as string,
        quantity,
        repairQuantity,
      };
    };

    const createBorrowerLine = (input: {
      team: string;
      user: string;
      status?: "active" | "revoked";
      source?: "link" | "invitation";
      invitedBy?: string;
      revokedAt?: string;
      revokedBy?: string;
    }) => {
      const body: Record<string, unknown> = {
        team: input.team,
        user: input.user,
        status: input.status ?? "active",
        source: input.source ?? "link",
      };
      if (input.invitedBy) body.invitedBy = input.invitedBy;
      if (input.revokedAt) body.revokedAt = input.revokedAt;
      if (input.revokedBy) body.revokedBy = input.revokedBy;
      return fixture("team_borrowers", body);
    };

    const createBorrowerSettings = (input: {
      team: string;
      token?: string;
      linkEnabled?: boolean;
      allowBorrowerReturn?: boolean;
      rotatedAt?: string;
    }) => {
      const body: Record<string, unknown> = {
        team: input.team,
        token: input.token ?? randomToken(suffix),
        linkEnabled: input.linkEnabled ?? true,
        allowBorrowerReturn: input.allowBorrowerReturn ?? false,
      };
      if (input.rotatedAt) body.rotatedAt = input.rotatedAt;
      return fixture("team_borrower_settings", body);
    };

    const createLoan = (
      input: Record<string, unknown>,
      token: string = adminToken,
    ) => fixture("materiel_loan", input, token);

    // --- Comptes de sonde ------------------------------------------------
    const owner = await createUser("owner");
    const member = await createUser("member");
    const borrower = await createUser("borrower");
    const revoked = await createUser("revoked");
    const outsider = await createUser("outsider");

    // --- Équipe de référence, catalogue, lignes emprunteur ---------------
    const team = await createTeam({
      name: `Equipe sonde ${suffix}`,
      owners: [owner.id],
      members: [owner.id, member.id],
    });
    const ballon = await createMateriel({
      name: `Ballon sonde ${suffix}`,
      teamId: team.id,
      quantity: 10,
      repairQuantity: 0,
    });
    const tente = await createMateriel({
      name: `Tente sonde ${suffix}`,
      teamId: team.id,
      quantity: 4,
      repairQuantity: 1,
    });
    const casse = await createMateriel({
      name: `Toboggan casse sonde ${suffix}`,
      teamId: team.id,
      quantity: 1,
      repairQuantity: 1,
    });
    await createBorrowerLine({
      team: team.id,
      user: borrower.id,
      status: "active",
      source: "link",
    });
    await createBorrowerLine({
      team: team.id,
      user: revoked.id,
      status: "revoked",
      source: "link",
      revokedAt: new Date().toISOString(),
      revokedBy: owner.id,
    });

    return {
      base,
      suffix,
      password,
      adminToken,
      adminEmail: credentials.adminEmail,
      dirs,
      logFile: SERVER_LOG,
      actors: { owner, member, borrower, revoked, outsider },
      team,
      materials: { ballon, tente, casse },
      request,
      adminRequest,
      fixture,
      createRecord,
      getRecord,
      deleteRecord,
      listRecords,
      createUser,
      createTeam,
      createMateriel,
      createBorrowerLine,
      createBorrowerSettings,
      createLoan,
      stop,
    };
  } catch (err) {
    await stop();
    throw err;
  }
}
