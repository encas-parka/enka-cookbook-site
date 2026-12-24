/**
 * Sonde runtime — pages publiques d'equipes (T1 : lecture, annuaire, sitemap).
 *
 * Prouve le branchement reel des hooks, gabarits et routes livres :
 *   - migration `team_pages` appliquee (champs, regles, index uniques) ;
 *   - `onRecordCreateRequest` : slug force serveur (slug client ignore,
 *     reserves suffixes, collisions `-2`/`-3`, repli `equipe`, troncature 60,
 *     stable apres renommage), `published = false` force,
 *     `contactFormEnabled` par defaut vrai sauf faux explicite ;
 *   - `onRecordValidate` : publication sans region refusee, formulaire actif
 *     sans `contactEmail` valide refuse, formulaire desactive sans email
 *     accepte, bornes summary/body, slug et equipe immuables (hook) ;
 *   - regles API owners seuls (create/update/list/view/delete) ;
 *   - page publiee : 200 HTML complet (title, meta, canonical, OG, Twitter,
 *     JSON-LD Organization, contenu, formulaire, aucun contactEmail), en-tetes
 *     CSP/nosniff/Referrer/Content-Type/Cache-Control, aucun Set-Cookie ;
 *   - page avec `contactFormEnabled = false` : pas de section Nous contacter,
 *     `/contact` (GET/POST) et `/merci` en 404 (GET via attrape-tout ; POST
 *     mesure et note pour T3) ;
 *   - annuaire : liste, filtre region (`noindex, follow` + canonical
 *     auto-referent), region inconnue = liste complete, etats vides ;
 *   - sitemap absolu, lastmod = max reel (page/equipe), echappe ;
 *   - 404 HTML `no-store` + `X-Robots-Tag: noindex` (slug inconnu, non
 *     publie, sous-chemin, slash final mesure sans redirection) ;
 *   - echec ferme `ENKA_BASE_URL` / `ENKA_PUBLIC_CONTACT_EMAIL` -> 500 + log ;
 *   - suppression d'equipe -> cascade `team_pages`.
 *
 * SÉCURITÉ DES DONNÉES : la sonde copie `pb_data` ET `pb_migrations` (et
 * `pb_hooks`) dans un répertoire jetable, pointe `--migrationsDir` sur la
 * copie et demarre sa propre instance sur le port 18099. Elle refuse de
 * tourner si le port dev 8090 répond ou si 18099 est déjà pris. Credentials
 * admin lus dans `scripts_dev/.env.local` (jamais en dur).
 *
 * Variables d'environnement injectées à la commande de sonde (et transmises à
 * l'instance PocketBase démarree) :
 *   ENKA_BASE_URL=... ENKA_PUBLIC_CONTACT_EMAIL=... ENKA_CONTACT_MAIL_DRY_RUN=1 \
 *     bun run scripts_dev/probe-team-pages.ts
 *
 * Les cas « variable absente » relancent l'instance sans la variable concernee.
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
const SERVER_LOG = "/tmp/agents/probe-team-pages-pb.log";

const PORT = 18099;
const BASE = `http://127.0.0.1:${PORT}`;
const DEV_URL = "http://127.0.0.1:8090";
const TIMEOUT_MS = 15000;
const CSP =
  "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

interface Credentials {
  adminEmail: string;
  adminPassword: string;
}

interface Resp {
  status: number;
  headers: Headers;
  text: string;
  json: any;
}

interface Failure {
  tag: string;
  detail: string;
}

interface RunningPb {
  proc: ReturnType<typeof Bun.spawn>;
  fd: number;
}

function loadCredentials(): Credentials {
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
    adminEmail: env.PB_ADMIN_EMAIL!,
    adminPassword: env.PB_ADMIN_PASSWORD!,
  };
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

function startPb(
  dirs: { dataDir: string; hooksDir: string; migrationsDir: string },
  skip: { base?: boolean; contact?: boolean } = {},
): RunningPb {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.ENKA_CONTACT_MAIL_DRY_RUN = "1";
  if (skip.base) delete env.ENKA_BASE_URL;
  if (skip.contact) delete env.ENKA_PUBLIC_CONTACT_EMAIL;

  const fd = openSync(SERVER_LOG, "a");
  const proc = Bun.spawn(
    [
      PB_BIN,
      "serve",
      `--dir=${dirs.dataDir}`,
      `--hooksDir=${dirs.hooksDir}`,
      `--migrationsDir=${dirs.migrationsDir}`,
      `--http=127.0.0.1:${PORT}`,
    ],
    { env, stdout: fd, stderr: fd },
  );
  return { proc, fd };
}

async function waitForHealth(running: RunningPb): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (running.proc.exitCode !== null) {
      throw new Error(
        `PB a quitte au demarrage (code ${running.proc.exitCode}) — voir ${SERVER_LOG}`,
      );
    }
    if (await isHealthy(BASE)) return;
    await Bun.sleep(150);
  }
  throw new Error(`PB n'a pas repondu sur ${BASE} — voir ${SERVER_LOG}`);
}

async function stopPb(running: RunningPb): Promise<void> {
  if (running.proc.exitCode === null) {
    running.proc.kill();
    await running.proc.exited;
  }
  closeSync(running.fd);
  await Bun.sleep(150);
}

async function request(
  path: string,
  init: {
    method?: string;
    token?: string;
    json?: unknown;
    form?: Record<string, string>;
    headers?: Record<string, string>;
  } = {},
): Promise<Resp> {
  const headers: Record<string, string> = { ...(init.headers || {}) };
  if (init.token) headers.Authorization = init.token;
  let body: string | undefined;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  }
  if (init.form !== undefined) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(init.form).toString();
  }
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? "GET",
    headers,
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // reponse HTML, XML ou vide
  }
  return { status: res.status, headers: res.headers, text, json };
}

function header(res: Resp, name: string): string {
  return res.headers.get(name) ?? "";
}

function expectedSlugDateTime(value: string): string {
  return new Date(String(value).replace(" ", "T")).toISOString();
}

async function main(): Promise<void> {
  const credentials = loadCredentials();
  const baseUrlEnv = process.env.ENKA_BASE_URL || "";
  const contactEmailEnv = process.env.ENKA_PUBLIC_CONTACT_EMAIL || "";
  if (!baseUrlEnv || !contactEmailEnv) {
    console.error(
      "Passer ENKA_BASE_URL et ENKA_PUBLIC_CONTACT_EMAIL a la commande de sonde (ex. ENKA_BASE_URL=https://probe.invalid ENKA_PUBLIC_CONTACT_EMAIL=contact@exemple.test ENKA_CONTACT_MAIL_DRY_RUN=1 bun run scripts_dev/probe-team-pages.ts).",
    );
    process.exit(1);
  }

  if (await isHealthy(DEV_URL)) {
    console.error(
      `Refus : ${DEV_URL} repond (instance dev potentiellement en ecriture).`,
    );
    process.exit(1);
  }
  if (await isHealthy(BASE)) {
    console.error(`Refus : ${BASE} deja occupe.`);
    process.exit(1);
  }
  if (!existsSync(PB_BIN)) {
    console.error(`Binaire PocketBase introuvable: ${PB_BIN}`);
    process.exit(1);
  }

  mkdirSync("/tmp/agents", { recursive: true });
  writeFileSync(SERVER_LOG, "");

  const tempRoot = mkdtempSync(join(tmpdir(), "enka-pb-team-pages-"));
  const dirs = {
    dataDir: join(tempRoot, "pb_data"),
    migrationsDir: join(tempRoot, "pb_migrations"),
    hooksDir: join(tempRoot, "pb_hooks"),
  };
  cpSync(PB_DATA, dirs.dataDir, { recursive: true });
  cpSync(PB_MIGRATIONS, dirs.migrationsDir, { recursive: true });
  cpSync(PB_HOOKS, dirs.hooksDir, { recursive: true });

  const failures: Failure[] = [];
  const suffix = Date.now().toString(36);
  const password = `probe-pass-${suffix}`;
  let running = startPb(dirs);

  try {
    await waitForHealth(running);
    console.log(`# probe pages publiques contre ${BASE} (suffix ${suffix})`);

    // --- Auth admin + comptes de sonde -----------------------------------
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
      console.error(`Admin auth failed (${adminAuth.status})`);
      process.exit(1);
    }
    const adminToken = adminAuth.json.token as string;

    async function createActor(label: string) {
      const email = `probe-${label}-${suffix}@example.test`;
      const created = await request("/api/collections/users/records", {
        method: "POST",
        token: adminToken,
        json: {
          email,
          password,
          passwordConfirm: password,
          name: `Probe ${label}`,
          emailVisibility: false,
        },
      });
      if (created.status !== 200 && created.status !== 201) {
        throw new Error(
          `Creation utilisateur ${label} impossible: ${created.status} ${created.text.slice(0, 200)}`,
        );
      }
      const auth = await request("/api/collections/users/auth-with-password", {
        method: "POST",
        json: { identity: email, password },
      });
      if (auth.status !== 200) {
        throw new Error(
          `Auth utilisateur ${label} impossible: ${auth.status} ${auth.text.slice(0, 200)}`,
        );
      }
      return {
        id: auth.json.record.id as string,
        token: auth.json.token as string,
        email,
      };
    }

    const owner = await createActor("owner");
    const other = await createActor("other");
    // Rate-limit `*:auth` local (2 requêtes / 3 s) : la 3ᵉ auth attend.
    await Bun.sleep(3300);
    const member = await createActor("member");

    async function createTeam(
      name: string,
      city: string,
      teamOwners: string[],
      members: string[],
    ) {
      const res = await request("/api/collections/teams/records", {
        method: "POST",
        token: adminToken,
        json: { name, city, owners: teamOwners, members },
      });
      if (res.status !== 200 && res.status !== 201) {
        throw new Error(
          `Creation equipe "${name}" impossible: ${res.status} ${res.text.slice(0, 200)}`,
        );
      }
      return res.json as Record<string, any>;
    }

    // --- 1. Schema applique ------------------------------------------------
    const schema = await request("/api/collections/team_pages", {
      token: adminToken,
    });
    const fieldNames = ((schema.json?.fields ?? []) as any[]).map(
      (f) => f.name,
    );
    const indexStrings = JSON.stringify(schema.json?.indexes ?? []);
    check(
      failures,
      "schema-team-pages",
      schema.status === 200 &&
        fieldNames.includes("slug") &&
        fieldNames.includes("region") &&
        fieldNames.includes("contactFormEnabled") &&
        fieldNames.includes("created") &&
        fieldNames.includes("updated") &&
        indexStrings.includes("idx_team_pages_team") &&
        indexStrings.includes("idx_team_pages_slug"),
      `champs=${fieldNames.join(",")} index uniques presents=${indexStrings.includes("idx_team_pages_slug") && indexStrings.includes("idx_team_pages_team")}`,
    );

    // --- 2. Fixtures equipes ----------------------------------------------
    const teamA = await createTeam(
      "Cantine du Port Élégance",
      "Rennes",
      [owner.id],
      [owner.id, member.id],
    );
    const teamOtherRegion = await createTeam(
      "Cantine de Metz",
      "Metz",
      [owner.id],
      [owner.id],
    );
    const teamReservedContact = await createTeam(
      "Contact",
      "Lyon",
      [owner.id],
      [owner.id],
    );
    const teamReservedMerci = await createTeam(
      "Merci",
      "Nantes",
      [owner.id],
      [owner.id],
    );
    const teamDuplicate = await createTeam(
      "Cantine du Port Élégance",
      "Vannes",
      [owner.id],
      [owner.id],
    );
    const teamFallback = await createTeam("!!!", "", [owner.id], [owner.id]);
    const teamTruncated = await createTeam(
      "Cantine solidaire des quartiers nord de la ville avec un nom vraiment tres tres long pour tester la troncature",
      "Lille",
      [owner.id],
      [owner.id],
    );
    const teamDraft = await createTeam(
      "Brouillon Secret",
      "Paris",
      [owner.id],
      [owner.id],
    );
    const teamRename = await createTeam(
      "Équipe Renommée",
      "Rennes",
      [owner.id],
      [owner.id],
    );
    const teamCascade = await createTeam(
      "Equipe Cascade",
      "Caen",
      [owner.id],
      [owner.id],
    );
    const teamFormOff = await createTeam(
      "Sans Formulaire",
      "Brest",
      [owner.id],
      [owner.id],
    );
    const teamXss = await createTeam(
      `<script>alert("team")</script> & Cie`,
      `<img src=x onerror=alert(1)>`,
      [owner.id],
      [owner.id],
    );

    async function createPageRaw(
      body: Record<string, unknown>,
      token: string = owner.token,
    ): Promise<Resp> {
      return request("/api/collections/team_pages/records", {
        method: "POST",
        token,
        json: body,
      });
    }

    function createdRecord(res: Resp, tag: string): Record<string, any> | null {
      if (res.status !== 200 && res.status !== 201) {
        check(
          failures,
          tag,
          false,
          `creation ${res.status} ${res.text.slice(0, 200)}`,
        );
        return null;
      }
      return res.json as Record<string, any>;
    }

    // --- 3. onRecordCreateRequest + slug -----------------------------------
    const pageARes = await createPageRaw({
      team: teamA.id,
      slug: "slug-client-ignore",
      published: true,
    });
    const pageA = createdRecord(pageARes, "create-page-a");
    check(
      failures,
      "create-slug-force-client-ignore",
      !!pageA && pageA.slug === "cantine-du-port-elegance",
      `slug=${pageA?.slug} (attendu cantine-du-port-elegance, client "slug-client-ignore" ignore)`,
    );
    check(
      failures,
      "create-published-force-false",
      !!pageA && pageA.published === false,
      `published=${pageA?.published} (attendu false)`,
    );
    check(
      failures,
      "create-contactform-default-true",
      !!pageA && pageA.contactFormEnabled === true,
      `contactFormEnabled=${pageA?.contactFormEnabled} (attendu true par defaut)`,
    );

    const pageOtherRes = await createPageRaw({ team: teamOtherRegion.id });
    const pageOther = createdRecord(pageOtherRes, "create-page-other");
    check(
      failures,
      "create-slug-normalise",
      pageOther?.slug === "cantine-de-metz",
      `slug=${pageOther?.slug}`,
    );

    const pageReservedContactRes = await createPageRaw({
      team: teamReservedContact.id,
    });
    const pageReservedContact = createdRecord(
      pageReservedContactRes,
      "create-page-reserved-contact",
    );
    check(
      failures,
      "slug-reserved-contact-suffixe",
      pageReservedContact?.slug === "contact-2",
      `slug=${pageReservedContact?.slug} (attendu contact-2)`,
    );

    const pageReservedMerciRes = await createPageRaw({
      team: teamReservedMerci.id,
    });
    const pageReservedMerci = createdRecord(
      pageReservedMerciRes,
      "create-page-reserved-merci",
    );
    check(
      failures,
      "slug-reserved-merci-suffixe",
      pageReservedMerci?.slug === "merci-2",
      `slug=${pageReservedMerci?.slug} (attendu merci-2)`,
    );

    const pageDuplicateRes = await createPageRaw({
      team: teamDuplicate.id,
    });
    const pageDuplicate = createdRecord(
      pageDuplicateRes,
      "create-page-duplicate",
    );
    check(
      failures,
      "slug-collision-suffixe-2",
      pageDuplicate?.slug === "cantine-du-port-elegance-2",
      `slug=${pageDuplicate?.slug} (attendu cantine-du-port-elegance-2)`,
    );

    const pageFallbackRes = await createPageRaw({ team: teamFallback.id });
    const pageFallback = createdRecord(pageFallbackRes, "create-page-fallback");
    check(
      failures,
      "slug-repli-equipe",
      pageFallback?.slug === "equipe",
      `slug=${pageFallback?.slug} (attendu equipe)`,
    );

    const pageTruncatedRes = await createPageRaw({ team: teamTruncated.id });
    const pageTruncated = createdRecord(
      pageTruncatedRes,
      "create-page-truncated",
    );
    check(
      failures,
      "slug-troncature-60",
      typeof pageTruncated?.slug === "string" &&
        pageTruncated.slug.length <= 60 &&
        !pageTruncated.slug.endsWith("-") &&
        pageTruncated.slug.startsWith("cantine-solidaire"),
      `slug=${pageTruncated?.slug} (longueur ${pageTruncated?.slug?.length})`,
    );

    const pageDraftRes = await createPageRaw({ team: teamDraft.id });
    const pageDraft = createdRecord(pageDraftRes, "create-page-draft");
    check(
      failures,
      "create-page-draft",
      pageDraft?.slug === "brouillon-secret" && pageDraft?.published === false,
      `slug=${pageDraft?.slug} published=${pageDraft?.published}`,
    );

    const pageRenameRes = await createPageRaw({ team: teamRename.id });
    const pageRename = createdRecord(pageRenameRes, "create-page-rename");
    const renameSlug = pageRename?.slug as string;
    const teamRenameRes = await request(
      `/api/collections/teams/records/${teamRename.id}`,
      {
        method: "PATCH",
        token: owner.token,
        json: { name: "Nom Totalement Change" },
      },
    );
    const pageRenameAfter = await request(
      `/api/collections/team_pages/records/${pageRename?.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "slug-stable-apres-renommage",
      teamRenameRes.status === 200 &&
        renameSlug === "equipe-renommee" &&
        pageRenameAfter.json?.slug === renameSlug,
      `slug avant=${renameSlug} apres renommage=${pageRenameAfter.json?.slug} (PATCH team ${teamRenameRes.status})`,
    );

    const pageCascadeRes = await createPageRaw({ team: teamCascade.id });
    const pageCascade = createdRecord(pageCascadeRes, "create-page-cascade");
    check(
      failures,
      "create-page-cascade",
      pageCascade?.slug === "equipe-cascade",
      `slug=${pageCascade?.slug}`,
    );

    const pageFormOffRes = await createPageRaw({
      team: teamFormOff.id,
      contactFormEnabled: false,
    });
    const pageFormOff = createdRecord(pageFormOffRes, "create-page-form-off");
    check(
      failures,
      "create-contactform-explicit-false",
      pageFormOff?.contactFormEnabled === false,
      `contactFormEnabled=${pageFormOff?.contactFormEnabled} (attendu false)`,
    );

    const pageXssRes = await createPageRaw({ team: teamXss.id });
    const pageXss = createdRecord(pageXssRes, "create-page-xss");
    check(
      failures,
      "create-page-xss",
      !!pageXss && typeof pageXss.slug === "string" && pageXss.slug.length > 0,
      `slug=${pageXss?.slug}`,
    );

    // --- 4. Regles API owners seuls ---------------------------------------
    if (pageA) {
      const otherCreate = await createPageRaw({ team: teamA.id }, other.token);
      check(
        failures,
        "rule-create-non-owner-refuse",
        otherCreate.status === 403 || otherCreate.status === 400,
        `create non-owner -> ${otherCreate.status} ${otherCreate.text.slice(0, 120)}`,
      );

      const otherList = await request(
        `/api/collections/team_pages/records?perPage=50&filter=${encodeURIComponent(`team='${teamA.id}'`)}`,
        { token: other.token },
      );
      check(
        failures,
        "rule-list-non-owner-vide",
        otherList.status === 200 && (otherList.json?.items ?? []).length === 0,
        `list non-owner -> ${otherList.status}, items=${(otherList.json?.items ?? []).length}`,
      );

      const otherView = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        { token: other.token },
      );
      check(
        failures,
        "rule-view-non-owner-refuse",
        otherView.status === 404 || otherView.status === 403,
        `view non-owner -> ${otherView.status}`,
      );

      const otherUpdate = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        {
          method: "PATCH",
          token: other.token,
          json: { summary: "tentative non-owner" },
        },
      );
      check(
        failures,
        "rule-update-non-owner-refuse",
        otherUpdate.status === 404 || otherUpdate.status === 403,
        `update non-owner -> ${otherUpdate.status}`,
      );

      // Un membre non-owner de l'équipe ne lit ni n'écrit team_pages.
      const memberList = await request(
        `/api/collections/team_pages/records?perPage=50&filter=${encodeURIComponent(`team='${teamA.id}'`)}`,
        { token: member.token },
      );
      check(
        failures,
        "rule-member-non-owner-list-vide",
        memberList.status === 200 &&
          (memberList.json?.items ?? []).length === 0,
        `list membre -> ${memberList.status}, items=${(memberList.json?.items ?? []).length}`,
      );
      const memberView = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        { token: member.token },
      );
      check(
        failures,
        "rule-member-non-owner-view-refuse",
        memberView.status === 404 || memberView.status === 403,
        `view membre -> ${memberView.status}`,
      );
      const memberUpdate = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        {
          method: "PATCH",
          token: member.token,
          json: { summary: "tentative membre" },
        },
      );
      const memberCreate = await createPageRaw(
        { team: teamA.id },
        member.token,
      );
      check(
        failures,
        "rule-member-non-owner-ecriture-refusee",
        (memberUpdate.status === 404 || memberUpdate.status === 403) &&
          (memberCreate.status === 400 ||
            memberCreate.status === 403 ||
            memberCreate.status === 404),
        `update membre -> ${memberUpdate.status}, create membre -> ${memberCreate.status}`,
      );

      const ownerDelete = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        { method: "DELETE", token: owner.token },
      );
      const afterDeleteAttempt = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        { token: adminToken },
      );
      check(
        failures,
        "rule-delete-null",
        ownerDelete.status === 404 ||
          ownerDelete.status === 403 ||
          ownerDelete.status === 400,
        `delete owner -> ${ownerDelete.status}, record encore present=${afterDeleteAttempt.status === 200}`,
      );
    }

    // --- 5. onRecordValidate : rejets et acceptations ---------------------
    async function patchPage(
      recordId: string,
      body: Record<string, unknown>,
      token: string = owner.token,
    ): Promise<Resp> {
      return request(`/api/collections/team_pages/records/${recordId}`, {
        method: "PATCH",
        token,
        json: body,
      });
    }

    if (pageA) {
      const noRegion = await patchPage(pageA.id, {
        published: true,
        contactEmail: "equipe-a@example.test",
      });
      check(
        failures,
        "reject-publish-sans-region",
        noRegion.status === 400,
        `published sans region -> ${noRegion.status} ${noRegion.text.slice(0, 140)}`,
      );

      const noEmail = await patchPage(pageA.id, {
        published: true,
        region: "bretagne",
      });
      check(
        failures,
        "reject-form-active-sans-contact-email",
        noEmail.status === 400,
        `published+form active sans email -> ${noEmail.status} ${noEmail.text.slice(0, 140)}`,
      );

      const invalidEmail = await patchPage(pageA.id, {
        published: true,
        region: "bretagne",
        contactEmail: "pas-un-email",
      });
      check(
        failures,
        "reject-contact-email-invalide",
        invalidEmail.status === 400,
        `contactEmail invalide -> ${invalidEmail.status} ${invalidEmail.text.slice(0, 140)}`,
      );

      const crlfEmail = await patchPage(pageA.id, {
        published: true,
        region: "bretagne",
        contactEmail: "equipe@example.test\r\nBcc: x@example.test",
      });
      check(
        failures,
        "reject-contact-email-crlf",
        crlfEmail.status === 400,
        `contactEmail CR/LF -> ${crlfEmail.status} ${crlfEmail.text.slice(0, 140)}`,
      );

      const longSummary = await patchPage(pageA.id, {
        summary: "x".repeat(351),
      });
      check(
        failures,
        "reject-summary-borne-350",
        longSummary.status === 400,
        `summary 351 -> ${longSummary.status}`,
      );

      const longBody = await patchPage(pageA.id, { body: "x".repeat(2001) });
      check(
        failures,
        "reject-body-borne-2000",
        longBody.status === 400,
        `body 2001 -> ${longBody.status}`,
      );

      const published = await patchPage(pageA.id, {
        published: true,
        region: "bretagne",
        contactEmail: "equipe-a@example.test",
        summary: "Cuisine solidaire chaque jeudi.",
        body: "Nous cuisinons ensemble.\n\nVenez nombreux !",
      });
      check(
        failures,
        "publish-valide-accepte",
        published.status === 200 && published.json?.published === true,
        `publish valide -> ${published.status} published=${published.json?.published}`,
      );

      const slugUpdateOwner = await patchPage(pageA.id, {
        slug: "autre-slug",
      });
      const slugUpdateAdmin = await patchPage(
        pageA.id,
        { slug: "autre-slug" },
        adminToken,
      );
      const afterSlugAttempt = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        { token: adminToken },
      );
      check(
        failures,
        "slug-immuable-update",
        slugUpdateOwner.status !== 200 &&
          slugUpdateAdmin.status === 400 &&
          afterSlugAttempt.json?.slug === "cantine-du-port-elegance",
        `slug update owner -> ${slugUpdateOwner.status}, admin -> ${slugUpdateAdmin.status}, slug conserve=${afterSlugAttempt.json?.slug}`,
      );

      const teamUpdateAdmin = await patchPage(
        pageA.id,
        { team: teamOtherRegion.id },
        adminToken,
      );
      const afterTeamAttempt = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        { token: adminToken },
      );
      check(
        failures,
        "equipe-immuable-update",
        teamUpdateAdmin.status === 400 &&
          afterTeamAttempt.json?.team === teamA.id,
        `team update admin -> ${teamUpdateAdmin.status}, equipe conservee=${afterTeamAttempt.json?.team === teamA.id}`,
      );
    }

    if (pageFormOff) {
      const publishedFormOff = await patchPage(pageFormOff.id, {
        published: true,
        region: "bretagne",
      });
      check(
        failures,
        "publish-form-disabled-sans-email-accepte",
        publishedFormOff.status === 200 &&
          publishedFormOff.json?.contactFormEnabled === false,
        `publish form disabled sans email -> ${publishedFormOff.status} ${publishedFormOff.text.slice(0, 140)}`,
      );
    }

    if (pageOther) {
      const publishedOther = await patchPage(pageOther.id, {
        published: true,
        region: "grand-est",
        contactEmail: "est@example.test",
        summary: "Cantine de l'Est",
        body: "Bonjour de Metz.",
      });
      check(
        failures,
        "publish-page-autre-region",
        publishedOther.status === 200,
        `publish grand-est -> ${publishedOther.status}`,
      );
    }

    if (pageCascade) {
      const publishedCascade = await patchPage(pageCascade.id, {
        published: true,
        region: "bretagne",
        contactEmail: "cascade@example.test",
        summary: "Page a purger",
      });
      check(
        failures,
        "publish-page-cascade",
        publishedCascade.status === 200,
        `publish cascade -> ${publishedCascade.status}`,
      );
    }

    if (pageXss) {
      const publishedXss = await patchPage(pageXss.id, {
        published: true,
        region: "bretagne",
        contactEmail: "xss@example.test",
        summary: `<script>alert("summary")</script> & <b>gras</b>`,
        body: `Ligne <img src=x onerror=alert(1)> & texte`,
      });
      check(
        failures,
        "publish-page-xss",
        publishedXss.status === 200,
        `publish xss -> ${publishedXss.status} ${publishedXss.text.slice(0, 140)}`,
      );
    }

    // --- 6. Page publique complete ----------------------------------------
    const pageSlug = "cantine-du-port-elegance";
    const pageRes = await request(`/cantines/${pageSlug}`);
    const pageHtml = pageRes.text;
    check(
      failures,
      "page-200-content-type",
      pageRes.status === 200 &&
        header(pageRes, "content-type") === "text/html; charset=utf-8",
      `status=${pageRes.status} content-type="${header(pageRes, "content-type")}"`,
    );
    check(
      failures,
      "page-headers-securite",
      header(pageRes, "content-security-policy") === CSP &&
        header(pageRes, "x-content-type-options") === "nosniff" &&
        header(pageRes, "referrer-policy") ===
          "strict-origin-when-cross-origin" &&
        header(pageRes, "cache-control") ===
          "public, max-age=60, s-maxage=300" &&
        !pageRes.headers.has("set-cookie"),
      `CSP=${header(pageRes, "content-security-policy") === CSP}, nosniff=${header(pageRes, "x-content-type-options")}, referrer=${header(pageRes, "referrer-policy")}, cache="${header(pageRes, "cache-control")}", set-cookie=${pageRes.headers.has("set-cookie")}`,
    );
    check(
      failures,
      "page-titre-meta-canonical",
      pageHtml.includes(
        "<title>Cantine du Port Élégance — Rennes | Enka Cookbook</title>",
      ) &&
        pageHtml.includes(
          '<meta name="description" content="Cuisine solidaire chaque jeudi.">',
        ) &&
        pageHtml.includes(
          `<link rel="canonical" href="${baseUrlEnv}/cantines/${pageSlug}">`,
        ),
      "title, meta description et canonical absolu presents",
    );
    check(
      failures,
      "page-og-twitter",
      pageHtml.includes('property="og:title"') &&
        pageHtml.includes('property="og:url"') &&
        pageHtml.includes(`content="${baseUrlEnv}/images/og-default.png"`) &&
        pageHtml.includes('property="og:image:width"') &&
        pageHtml.includes('property="og:image:height"') &&
        pageHtml.includes('name="twitter:card"') &&
        pageHtml.includes("summary_large_image"),
      "balises OG/Twitter presentes avec image absolue",
    );
    const jsonLdMatch =
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(
        pageHtml,
      );
    let jsonLdOk = false;
    let jsonLdDetail = "absent";
    if (jsonLdMatch) {
      try {
        const parsed = JSON.parse(jsonLdMatch[1]!);
        jsonLdOk =
          parsed["@context"] === "https://schema.org" &&
          parsed["@type"] === "Organization" &&
          parsed.name === "Cantine du Port Élégance" &&
          parsed.url === `${baseUrlEnv}/cantines/${pageSlug}` &&
          parsed.description === "Cuisine solidaire chaque jeudi." &&
          parsed.address?.["@type"] === "PostalAddress" &&
          parsed.address?.addressLocality === "Rennes" &&
          parsed.address?.addressCountry === "FR";
        jsonLdDetail = `type=${parsed["@type"]}, name=${parsed.name}, address=${JSON.stringify(parsed.address)}`;
      } catch (err) {
        jsonLdDetail = `JSON invalide: ${err}`;
      }
    }
    check(failures, "page-jsonld-organization", jsonLdOk, jsonLdDetail);
    check(
      failures,
      "page-contenu-complet",
      pageHtml.includes("<h1>Cantine du Port Élégance</h1>") &&
        pageHtml.includes('id="a-propos">À propos</h2>') &&
        pageHtml.includes("Cuisine solidaire chaque jeudi.") &&
        pageHtml.includes("Nous cuisinons ensemble.") &&
        pageHtml.includes(
          '<h2 id="prochaines-cantines">Nos prochaines cantines</h2>',
        ) &&
        pageHtml.includes("Aucun événement confirmé à venir pour le moment.") &&
        pageHtml.includes('id="nous-contacter">Nous contacter</h2>') &&
        pageHtml.includes(`action="/cantines/${pageSlug}/contact"`) &&
        pageHtml.includes('name="website"') &&
        pageHtml.includes("Votre nom *") &&
        pageHtml.includes("Votre adresse email *") &&
        pageHtml.includes("Votre message *") &&
        pageHtml.includes("/confidentialite.html") &&
        pageHtml.includes(`href="mailto:${contactEmailEnv}"`) &&
        pageHtml.includes("4000 caractères maximum"),
      "sections, formulaire, mention CNIL et pied de page presents",
    );
    check(
      failures,
      "page-ne-fuit-pas-contact-email",
      !pageHtml.includes("equipe-a@example.test") &&
        !pageHtml.includes(owner.id) &&
        !pageHtml.includes(owner.email),
      "aucun contactEmail ni membre/owner dans le HTML public",
    );
    const scriptTags = pageHtml.match(/<script\b/gi) ?? [];
    check(
      failures,
      "page-un-seul-script-jsonld",
      scriptTags.length === 1 &&
        !pageHtml.includes("<script src") &&
        !pageHtml.includes("alert("),
      `${scriptTags.length} balise(s) script, uniquement JSON-LD`,
    );

    // --- 6b. Apercu owner (D-14, D-20) ------------------------------------
    const previewPath = `/api/enka/team-page-preview/${pageSlug}`;
    const previewAnon = await request(previewPath);
    check(
      failures,
      "preview-401-anonyme",
      previewAnon.status === 401,
      `anonyme -> ${previewAnon.status}`,
    );

    const previewMember = await request(previewPath, {
      token: member.token,
    });
    const previewOther = await request(previewPath, { token: other.token });
    check(
      failures,
      "preview-403-non-owner",
      previewMember.status === 403 && previewOther.status === 403,
      `membre -> ${previewMember.status}, tiers -> ${previewOther.status}`,
    );

    const previewOwner = await request(previewPath, { token: owner.token });
    const previewHtml = previewOwner.text;
    check(
      failures,
      "preview-200-owner-headers",
      previewOwner.status === 200 &&
        header(previewOwner, "content-type") === "text/html; charset=utf-8" &&
        header(previewOwner, "cache-control") === "no-store" &&
        header(previewOwner, "x-robots-tag") === "noindex" &&
        header(previewOwner, "content-security-policy") === CSP &&
        header(previewOwner, "x-content-type-options") === "nosniff" &&
        header(previewOwner, "referrer-policy") ===
          "strict-origin-when-cross-origin" &&
        !previewOwner.headers.has("set-cookie"),
      `status=${previewOwner.status}, content-type="${header(previewOwner, "content-type")}", cache="${header(previewOwner, "cache-control")}", x-robots="${header(previewOwner, "x-robots-tag")}", csp=${header(previewOwner, "content-security-policy") === CSP}, set-cookie=${previewOwner.headers.has("set-cookie")}`,
    );
    const previewCspMatch =
      /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(
        previewHtml,
      );
    const previewCspContent = (previewCspMatch?.[1] ?? "").replace(
      /&#39;/g,
      "'",
    );
    check(
      failures,
      "preview-meta-csp-noindex",
      previewCspContent ===
        "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'" &&
        previewHtml.includes('<meta name="robots" content="noindex">') &&
        !previewHtml.includes('rel="canonical"'),
      `meta CSP="${previewCspContent}", meta robots noindex=${previewHtml.includes('content="noindex"')}, canonical absent=${!previewHtml.includes('rel="canonical"')}`,
    );
    check(
      failures,
      "preview-assets-absolus",
      previewHtml.includes(`href="${baseUrlEnv}/team-pages.css"`) &&
        previewHtml.includes(`href="${baseUrlEnv}/fonts/fredoka.css"`) &&
        previewHtml.includes(`href="${baseUrlEnv}/fonts/sora.css"`) &&
        previewHtml.includes(`href="${baseUrlEnv}/images/favicon.png"`) &&
        previewHtml.includes(`content="${baseUrlEnv}/images/og-default.png"`) &&
        previewHtml.includes(`href="${baseUrlEnv}/cantines"`) &&
        previewHtml.includes(`href="${baseUrlEnv}/confidentialite.html"`),
      `css=${previewHtml.includes(`href="${baseUrlEnv}/team-pages.css"`)}, polices=${previewHtml.includes(`href="${baseUrlEnv}/fonts/sora.css"`)}, favicon=${previewHtml.includes(`href="${baseUrlEnv}/images/favicon.png"`)}, og=${previewHtml.includes(`content="${baseUrlEnv}/images/og-default.png"`)}`,
    );
    check(
      failures,
      "preview-formulaire-neutralise",
      previewHtml.includes('class="contact-form"') &&
        !/<form[^>]*\saction=/.test(previewHtml) &&
        !previewHtml.includes('action="/cantines/'),
      `form present=${previewHtml.includes('class="contact-form"')}, action absent=${!/<form[^>]*\saction=/.test(previewHtml)}`,
    );
    check(
      failures,
      "preview-contenu-enregistre",
      previewHtml.includes("<h1>Cantine du Port Élégance</h1>") &&
        previewHtml.includes("Cuisine solidaire chaque jeudi.") &&
        previewHtml.includes("Nous cuisinons ensemble.") &&
        previewHtml.includes("Nous contacter") &&
        !previewHtml.includes("equipe-a@example.test") &&
        !previewHtml.includes(owner.email),
      `titre=${previewHtml.includes("<h1>Cantine du Port Élégance</h1>")}, resume=${previewHtml.includes("Cuisine solidaire chaque jeudi.")}, email equipe absent=${!previewHtml.includes("equipe-a@example.test")}`,
    );

    const previewUnknown = await request(
      "/api/enka/team-page-preview/slug-inconnu",
      { token: owner.token },
    );
    check(
      failures,
      "preview-slug-inconnu-404",
      previewUnknown.status === 404,
      `inconnu -> ${previewUnknown.status}`,
    );

    if (pageDraft) {
      const draftV1 = await patchPage(pageDraft.id, {
        summary: "Brouillon v1",
        body: "Texte brouillon",
        region: "bretagne",
        contactEmail: "brouillon@example.test",
      });
      const draftPreviewV1 = await request(
        "/api/enka/team-page-preview/brouillon-secret",
        { token: owner.token },
      );
      const draftPublic = await request("/cantines/brouillon-secret");
      const draftMember = await request(
        "/api/enka/team-page-preview/brouillon-secret",
        { token: member.token },
      );
      check(
        failures,
        "preview-brouillon-owner-200",
        draftV1.status === 200 &&
          draftPreviewV1.status === 200 &&
          draftPreviewV1.text.includes("Brouillon v1") &&
          draftPreviewV1.text.includes("Texte brouillon") &&
          draftPreviewV1.text.includes(
            '<meta name="robots" content="noindex">',
          ) &&
          draftPublic.status === 404 &&
          draftMember.status === 403,
        `patch=${draftV1.status}, apercu brouillon=${draftPreviewV1.status}, page publique=${draftPublic.status}, apercu membre=${draftMember.status}`,
      );

      const draftV2 = await patchPage(pageDraft.id, {
        summary: "Brouillon v2",
      });
      const draftPreviewV2 = await request(
        "/api/enka/team-page-preview/brouillon-secret",
        { token: owner.token },
      );
      check(
        failures,
        "preview-etat-enregistre",
        draftV2.status === 200 &&
          draftPreviewV2.status === 200 &&
          draftPreviewV2.text.includes("Brouillon v2") &&
          !draftPreviewV2.text.includes("Brouillon v1"),
        `patch=${draftV2.status}, apercu=${draftPreviewV2.status}, v2=${draftPreviewV2.text.includes("Brouillon v2")}, v1 absent=${!draftPreviewV2.text.includes("Brouillon v1")}`,
      );
    }

    // Page avec formulaire desactive
    const formOffSlug = "sans-formulaire";
    const formOffPage = await request(`/cantines/${formOffSlug}`);
    check(
      failures,
      "form-off-sans-section-contact",
      formOffPage.status === 200 &&
        !formOffPage.text.includes("Nous contacter") &&
        !formOffPage.text.includes(`/cantines/${formOffSlug}/contact`) &&
        !formOffPage.text.includes("<form"),
      `status=${formOffPage.status}, section contact absente=${!formOffPage.text.includes("Nous contacter")}`,
    );
    const formOffContactGet = await request(`/cantines/${formOffSlug}/contact`);
    const formOffMerciGet = await request(`/cantines/${formOffSlug}/merci`);
    const formOffContactPost = await request(
      `/cantines/${formOffSlug}/contact`,
      {
        method: "POST",
        form: { senderName: "x", senderEmail: "x@y.test", message: "m" },
      },
    );
    check(
      failures,
      "form-off-routes-404",
      formOffContactGet.status === 404 &&
        formOffMerciGet.status === 404 &&
        formOffContactPost.status === 404 &&
        header(formOffContactGet, "cache-control") === "no-store" &&
        header(formOffContactGet, "x-robots-tag") === "noindex",
      `GET contact=${formOffContactGet.status}, GET merci=${formOffMerciGet.status}, POST contact=${formOffContactPost.status} (POST attendu 404/T3)`,
    );

    // Page avec formulaire actif : GET contact mesure (T3 fera 405)
    const enabledContactGet = await request(`/cantines/${pageSlug}/contact`);
    console.log(
      `# mesure T1 : GET /cantines/{slug}/contact (formulaire actif) -> ${enabledContactGet.status} (T3 posera 405)`,
    );

    // --- 7. XSS echappe ---------------------------------------------------
    const xssRes = await request(`/cantines/${pageXss?.slug}`);
    const xssHtml = xssRes.text;
    const xssJsonLdMatch =
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(xssHtml);
    let xssJsonName = "";
    if (xssJsonLdMatch) {
      try {
        xssJsonName = JSON.parse(xssJsonLdMatch[1]!).name;
      } catch {
        xssJsonName = "__parse_error__";
      }
    }
    check(
      failures,
      "xss-html-echappe",
      xssRes.status === 200 &&
        !xssHtml.includes('<script>alert("team")') &&
        !xssHtml.includes('<script>alert("summary")') &&
        !xssHtml.includes("<img src=x onerror") &&
        xssHtml.includes("&lt;script&gt;") &&
        xssHtml.includes("&lt;img src=x onerror=alert(1)&gt;") &&
        xssHtml.includes("&lt;b&gt;gras&lt;/b&gt;"),
      `status=${xssRes.status}, raw script present=${xssHtml.includes("<script>alert")}, raw img present=${xssHtml.includes("<img src=x")}`,
    );
    check(
      failures,
      "xss-jsonld-sain",
      xssJsonName === `<script>alert("team")</script> & Cie`,
      `nom JSON-LD parse="${xssJsonName}"`,
    );

    // --- 8. Annuaire ------------------------------------------------------
    const directoryRes = await request("/cantines");
    const directoryHtml = directoryRes.text;
    check(
      failures,
      "annuaire-200-indexable",
      directoryRes.status === 200 &&
        header(directoryRes, "content-type") === "text/html; charset=utf-8" &&
        header(directoryRes, "cache-control") ===
          "public, max-age=60, s-maxage=300" &&
        directoryHtml.includes(
          "<title>Cantines — annuaire | Enka Cookbook</title>",
        ) &&
        !directoryHtml.includes('<meta name="robots"') &&
        directoryHtml.includes(
          `<link rel="canonical" href="${baseUrlEnv}/cantines">`,
        ),
      `status=${directoryRes.status}, titre annuaire=${directoryHtml.includes("Cantines — annuaire")}, meta robots=${directoryHtml.includes('name="robots"')}`,
    );
    check(
      failures,
      "annuaire-liste-equipe-publiee",
      directoryHtml.includes("Cantine du Port Élégance") &&
        directoryHtml.includes("Rennes · Bretagne") &&
        directoryHtml.includes("Cuisine solidaire chaque jeudi.") &&
        directoryHtml.includes(`/cantines/${pageSlug}`) &&
        directoryHtml.includes("Cantine de Metz") &&
        directoryHtml.includes("Sans Formulaire"),
      `port=${directoryHtml.includes("Cantine du Port Élégance")}, meta=${directoryHtml.includes("Rennes · Bretagne")}, resume=${directoryHtml.includes("Cuisine solidaire chaque jeudi.")}, lien=${directoryHtml.includes(`/cantines/${pageSlug}`)}, metz=${directoryHtml.includes("Cantine de Metz")}, sansForm=${directoryHtml.includes("Sans Formulaire")}`,
    );
    check(
      failures,
      "annuaire-exclut-brouillons",
      !directoryHtml.includes("Brouillon Secret") &&
        !directoryHtml.includes("equipe-renommee") &&
        !directoryHtml.includes("contact-2"),
      `brouillon=${directoryHtml.includes("Brouillon Secret")}, renommee=${directoryHtml.includes("equipe-renommee")}, contact2=${directoryHtml.includes("contact-2")}`,
    );
    check(
      failures,
      "annuaire-filtre-formulaire",
      directoryHtml.includes('method="get"') &&
        directoryHtml.includes('action="/cantines"') &&
        directoryHtml.includes('name="region"') &&
        directoryHtml.includes("Toutes les régions") &&
        directoryHtml.includes('<option value="bretagne">Bretagne</option>') &&
        directoryHtml.includes("Filtrer") &&
        !directoryHtml.includes("Toutes les cantines"),
      "formulaire GET region, 18 regions, bouton Filtrer, pas de lien retour sans filtre",
    );

    const bretonRes = await request("/cantines?region=bretagne");
    const bretonHtml = bretonRes.text;
    check(
      failures,
      "annuaire-filtre-noindex-canonical",
      bretonRes.status === 200 &&
        bretonHtml.includes(
          "<title>Cantines — Bretagne | Enka Cookbook</title>",
        ) &&
        bretonHtml.includes('<meta name="robots" content="noindex, follow">') &&
        bretonHtml.includes(
          `<link rel="canonical" href="${baseUrlEnv}/cantines?region=bretagne">`,
        ) &&
        bretonHtml.includes('href="/cantines">Toutes les cantines</a>') &&
        bretonHtml.includes(
          '<option value="bretagne" selected>Bretagne</option>',
        ),
      `status=${bretonRes.status}, noindex follow=${bretonHtml.includes("noindex, follow")}`,
    );
    check(
      failures,
      "annuaire-filtre-region",
      bretonHtml.includes("Cantine du Port Élégance") &&
        !bretonHtml.includes("Cantine de Metz"),
      "seules les equipes publiees de la region sont listees",
    );

    const unknownRes = await request("/cantines?region=inconnue");
    check(
      failures,
      "annuaire-region-inconnue-liste-complete",
      unknownRes.status === 200 &&
        unknownRes.text.includes(
          "<title>Cantines — annuaire | Enka Cookbook</title>",
        ) &&
        !unknownRes.text.includes('<meta name="robots"') &&
        unknownRes.text.includes(
          `<link rel="canonical" href="${baseUrlEnv}/cantines">`,
        ) &&
        unknownRes.text.includes("Cantine du Port Élégance") &&
        unknownRes.text.includes("Cantine de Metz"),
      `status=${unknownRes.status}, complete=${unknownRes.text.includes("Cantine de Metz")}`,
    );

    const emptyRegionRes = await request("/cantines?region=corse");
    check(
      failures,
      "annuaire-region-vide",
      emptyRegionRes.status === 200 &&
        emptyRegionRes.text.includes(
          "Aucune équipe dans cette région pour le moment",
        ) &&
        emptyRegionRes.text.includes(
          '<meta name="robots" content="noindex, follow">',
        ) &&
        emptyRegionRes.text.includes(
          "<title>Cantines — Corse | Enka Cookbook</title>",
        ),
      `status=${emptyRegionRes.status}`,
    );

    // --- 9. Sitemap -------------------------------------------------------
    const sitemapRes = await request("/sitemap.xml");
    const sitemapXml = sitemapRes.text;
    check(
      failures,
      "sitemap-headers",
      sitemapRes.status === 200 &&
        header(sitemapRes, "content-type") ===
          "application/xml; charset=utf-8" &&
        header(sitemapRes, "cache-control") ===
          "public, max-age=60, s-maxage=300" &&
        !sitemapRes.headers.has("set-cookie"),
      `status=${sitemapRes.status}, content-type="${header(sitemapRes, "content-type")}"`,
    );
    const publishedRecords = await request(
      "/api/collections/team_pages/records?perPage=200&filter=" +
        encodeURIComponent("published = true"),
      { token: adminToken },
    );
    const publishedItems = (publishedRecords.json?.items ?? []) as any[];
    const expectedLastmodBySlug = new Map<string, string>();
    for (const item of publishedItems) {
      const teamRes = await request(
        `/api/collections/teams/records/${item.team}`,
        { token: adminToken },
      );
      const maxTime = Math.max(
        Date.parse(String(item.updated).replace(" ", "T")),
        Date.parse(String(teamRes.json?.updated).replace(" ", "T")),
      );
      expectedLastmodBySlug.set(item.slug, new Date(maxTime).toISOString());
    }
    const expectedDirectoryLastmod =
      expectedLastmodBySlug.size > 0
        ? new Date(
            Math.max(
              ...Array.from(expectedLastmodBySlug.values()).map((v) =>
                Date.parse(v),
              ),
            ),
          ).toISOString()
        : "";
    const sitemapUrls = Array.from(
      sitemapXml.matchAll(
        /<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?\s*<\/url>/g,
      ),
    ).map((m) => ({ loc: m[1], lastmod: m[2] || "" }));
    const directoryEntry = sitemapUrls.find(
      (entry) => entry.loc === `${baseUrlEnv}/cantines`,
    );
    let allPageLastmodsOk = publishedItems.length > 0;
    for (const item of publishedItems) {
      const entry = sitemapUrls.find(
        (e) => e.loc === `${baseUrlEnv}/cantines/${item.slug}`,
      );
      if (!entry || entry.lastmod !== expectedLastmodBySlug.get(item.slug)) {
        allPageLastmodsOk = false;
      }
    }
    check(
      failures,
      "sitemap-absolu-lastmod-max",
      sitemapXml.startsWith('<?xml version="1.0" encoding="UTF-8"?>') &&
        !!directoryEntry &&
        directoryEntry.lastmod === expectedDirectoryLastmod &&
        allPageLastmodsOk &&
        sitemapXml.includes(`<loc>${baseUrlEnv}/cantines/${pageSlug}</loc>`) &&
        !sitemapXml.includes("brouillon-secret"),
      `urls=${sitemapUrls.length}, directory lastmod=${directoryEntry?.lastmod}, attendu=${expectedDirectoryLastmod}, pages=${publishedItems.length}, toutes lastmod ok=${allPageLastmodsOk}`,
    );

    // --- 10. 404 ----------------------------------------------------------
    const unknownPage = await request("/cantines/slug-inconnu");
    check(
      failures,
      "404-slug-inconnu",
      unknownPage.status === 404 &&
        header(unknownPage, "content-type") === "text/html; charset=utf-8" &&
        header(unknownPage, "cache-control") === "no-store" &&
        header(unknownPage, "x-robots-tag") === "noindex" &&
        unknownPage.text.includes("<h1>Page introuvable</h1>") &&
        unknownPage.text.includes('href="/cantines"') &&
        unknownPage.text.includes("noindex"),
      `status=${unknownPage.status}, cache="${header(unknownPage, "cache-control")}", x-robots="${header(unknownPage, "x-robots-tag")}"`,
    );

    const unpublishedPage = await request("/cantines/brouillon-secret");
    check(
      failures,
      "404-page-non-publiee",
      unpublishedPage.status === 404 &&
        header(unpublishedPage, "cache-control") === "no-store" &&
        header(unpublishedPage, "x-robots-tag") === "noindex",
      `status=${unpublishedPage.status}`,
    );

    const unknownSubpath = await request(
      `/cantines/${pageSlug}/sous-chemin-inconnu`,
    );
    check(
      failures,
      "404-sous-chemin-inconnu",
      unknownSubpath.status === 404 &&
        header(unknownSubpath, "cache-control") === "no-store" &&
        header(unknownSubpath, "x-robots-tag") === "noindex" &&
        unknownSubpath.text.includes("Page introuvable"),
      `status=${unknownSubpath.status}`,
    );

    const trailingSlash = await request(`/cantines/${pageSlug}/`);
    check(
      failures,
      "404-slash-final",
      trailingSlash.status === 404 &&
        header(trailingSlash, "cache-control") === "no-store" &&
        header(trailingSlash, "x-robots-tag") === "noindex",
      `GET /cantines/${pageSlug}/ -> ${trailingSlash.status} (mesure T1, aucune redirection v1)`,
    );

    // --- 11. Cascade suppression equipe -----------------------------------
    if (pageCascade) {
      const deleteTeam = await request(
        `/api/collections/teams/records/${teamCascade.id}`,
        { method: "DELETE", token: adminToken },
      );
      const pageAfterCascade = await request(
        `/api/collections/team_pages/records/${pageCascade.id}`,
        { token: adminToken },
      );
      const publicAfterCascade = await request(`/cantines/equipe-cascade`);
      check(
        failures,
        "cascade-suppression-equipe-purge-team-pages",
        (deleteTeam.status === 200 || deleteTeam.status === 204) &&
          pageAfterCascade.status === 404 &&
          publicAfterCascade.status === 404,
        `delete team=${deleteTeam.status}, record page=${pageAfterCascade.status}, page publique=${publicAfterCascade.status}`,
      );
    }

    if (pageA) {
      const hideRes = await patchPage(pageA.id, { published: false });
      const hiddenPublic = await request(`/cantines/${pageSlug}`);
      const hiddenPreview = await request(previewPath, {
        token: owner.token,
      });
      check(
        failures,
        "masquer-page-404",
        hideRes.status === 200 &&
          hideRes.json?.published === false &&
          hiddenPublic.status === 404 &&
          header(hiddenPublic, "cache-control") === "no-store" &&
          header(hiddenPublic, "x-robots-tag") === "noindex" &&
          hiddenPreview.status === 200,
        `patch published=false -> ${hideRes.status}, page publique -> ${hiddenPublic.status}, apercu owner d'une page masquee -> ${hiddenPreview.status}`,
      );
    }

    // --- 12. Etat vide annuaire (apres depublication de toutes les pages) --
    for (const item of publishedItems) {
      await patchPage(item.id, { published: false }, adminToken);
    }
    const emptyDirectory = await request("/cantines");
    check(
      failures,
      "annuaire-etat-vide-global",
      emptyDirectory.status === 200 &&
        emptyDirectory.text.includes("Aucune équipe publiée pour le moment") &&
        !emptyDirectory.text.includes('<meta name="robots"') &&
        emptyDirectory.text.includes(
          `<link rel="canonical" href="${baseUrlEnv}/cantines">`,
        ),
      `status=${emptyDirectory.status}, message vide=${emptyDirectory.text.includes("Aucune équipe publiée pour le moment")}`,
    );
    const emptySitemap = await request("/sitemap.xml");
    check(
      failures,
      "sitemap-sans-page-publiee",
      emptySitemap.status === 200 &&
        emptySitemap.text.includes(`<loc>${baseUrlEnv}/cantines</loc>`) &&
        !emptySitemap.text.includes("<lastmod>") &&
        !emptySitemap.text.includes(`/cantines/${pageSlug}`),
      `status=${emptySitemap.status}, lastmod present=${emptySitemap.text.includes("<lastmod>")}`,
    );

    // --- 13. Echec ferme variables d'environnement ------------------------
    await stopPb(running);
    running = startPb(dirs, { base: true });
    await waitForHealth(running);
    const noBaseDirectory = await request("/cantines");
    const noBasePage = await request(`/cantines/${pageSlug}`);
    const noBaseSitemap = await request("/sitemap.xml");
    const noBaseNotFound = await request("/cantines/foo/bar");
    const noBasePreview = await request(previewPath, { token: owner.token });
    check(
      failures,
      "echec-ferme-env-base-absente-500",
      noBaseDirectory.status === 500 &&
        noBasePage.status === 500 &&
        noBaseSitemap.status === 500 &&
        noBaseNotFound.status === 404 &&
        noBasePreview.status === 500,
      `/cantines=${noBaseDirectory.status}, page=${noBasePage.status}, sitemap=${noBaseSitemap.status}, 404=${noBaseNotFound.status}, apercu=${noBasePreview.status}`,
    );

    await stopPb(running);
    running = startPb(dirs, { contact: true });
    await waitForHealth(running);
    const noContactDirectory = await request("/cantines");
    const noContactPage = await request(`/cantines/${pageSlug}`);
    const noContactNotFound = await request("/cantines/foo/bar");
    const noContactSitemap = await request("/sitemap.xml");
    const noContactPreview = await request(previewPath, {
      token: owner.token,
    });
    check(
      failures,
      "echec-ferme-env-contact-absente-500",
      noContactDirectory.status === 500 &&
        noContactPage.status === 500 &&
        noContactNotFound.status === 500 &&
        noContactSitemap.status === 200 &&
        noContactPreview.status === 500,
      `/cantines=${noContactDirectory.status}, page=${noContactPage.status}, 404=${noContactNotFound.status}, sitemap=${noContactSitemap.status} (sitemap non concerne), apercu=${noContactPreview.status}`,
    );
    const serverLog = readFileSync(SERVER_LOG, "utf-8");
    check(
      failures,
      "echec-ferme-log",
      serverLog.includes("ENKA_BASE_URL") &&
        serverLog.includes("ENKA_PUBLIC_CONTACT_EMAIL"),
      "logs serveur contiennent les manques ENKA_BASE_URL / ENKA_PUBLIC_CONTACT_EMAIL",
    );
  } finally {
    try {
      await stopPb(running);
    } catch {
      // deja arrete
    }
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // nettoyage best-effort du repertoire jetable
    }
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — pages, annuaire, filtre, sitemap, 404, hooks, regles, cascade, echec ferme"
      : `VERDICT global: FAIL — ${failures.length} verification(s) en echec`,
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
