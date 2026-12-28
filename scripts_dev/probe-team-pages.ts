/**
 * Sonde runtime — pages publiques d'equipes : lecture, edition,
 * formulaire de contact, stockage et RGPD.
 *
 * Prouve le branchement reel des hooks, gabarits, routes, cron et regles
 * livres :
 *   - migration `team_pages` appliquee (champs, regles, index uniques) ;
 *   - `onRecordCreateRequest` : slug force serveur (slug client ignore,
 *     reserves suffixes, collisions `-2`/`-3`, repli `equipe`, troncature 60,
 *     stable apres renommage), `published` faux par defaut et honore seulement
 *     s'il est envoye explicitement vrai (publie sans nom refuse),
 *     `contactFormEnabled` par defaut vrai sauf faux explicite ;
 *   - `onRecordValidate` : publication sans region acceptee (region
 *     facultative), formulaire actif sans reponses par email et sans
 *     `contactEmail` accepte, formulaire actif + `replyViaContactEmail` +
 *     `contactEmail` invalide refuse, formulaire desactive sans email accepte,
 *     bornes summary/body, slug et equipe immuables (hook) ;
 *   - regles API owners seuls (create/update/list/view/delete) ;
 *   - page publiee : 200 HTML complet (title, meta, canonical, OG, Twitter,
 *     JSON-LD Organization, contenu, formulaire, aucun contactEmail), en-tetes
 *     CSP/nosniff/Referrer/Content-Type/Cache-Control, aucun Set-Cookie ;
 *   - page avec `contactFormEnabled = false` : pas de section Nous contacter,
 *     `/contact` (GET/POST) et `/merci` en 404 (GET via attrape-tout ; POST
 *     mesure et note) ;
 *   - annuaire : liste, filtre region (`noindex, follow` + canonical
 *     auto-referent), region inconnue = liste complete, etats vides ;
 *   - sitemap absolu, lastmod = max reel (page/equipe), echappe ;
 *   - 404 HTML `no-store` + `X-Robots-Tag: noindex` (slug inconnu, non
 *     publie, sous-chemin, slash final mesure sans redirection) ;
 *   - echec ferme `ENKA_BASE_URL` / `ENKA_PUBLIC_CONTACT_EMAIL` -> 500 + log ;
 *   - formulaire public : POST `/cantines/{slug}/contact` (303 + record `new` + notification
 *     owners en dry-run ; honeypot 303 sans ecriture ; erreurs 200 no-store
 *     avec `role="alert"`, `aria-describedby`, valeurs conservees et XSS
 *     echappe ; corps > 16 Ko -> 413 ; 404 page non publiee/inconnue/form
 *     desactive) ; GET `/contact` 405 ou 404 ; GET `/merci` 200 no-store
 *     noindex ou 404 ; regles API `team_contact_requests` (create null,
 *     lecture membres, transitions et champs figes, delete owners) ; cascade ;
 *     base URL absente -> POST valide stocke et notifie sans log ; purge cron
 *     12 mois ; rate-limit `/cantines` et `/cantines/` ecrit sur la copie
 *     jetable (`_params`) -> 429 non cache ;
 *   - suppression d'equipe -> cascade `team_pages` et `team_contact_requests` ;
 *   - boite de reception : preference `users.notifyContactRequests` (posee par le membre,
 *     persistee) ; notification dry-run a owners union membre opt-in
 *     dedoublonnee (owner sans preference puis owner opt-in = un seul email ;
 *     membre sans opt-in exclu) ; `POST /api/enka/contact-reply` (401 anonyme,
 *     403 non-membre, validation 400/404 sans ecriture, page absente -> 400) ;
 *     dry-run -> reponse ajoutee `{at, byName, body, emailOk}` + `answered` ;
 *     echec SMTP reel (port ferme) -> transaction avortee, aucune ecriture ;
 *     SMTP reel via `smtp-sink.mjs` -> `Reply-To` transmis jusqu'au relais ;
 *   - evenements publies : champs publics d'evenement (schema), hook `onRecordValidate`
 *     (opt-in sans date publique ou dates inverses refusees, bornes des
 *     textes publics, non-liste sans date accepte), acteurs autorises par
 *     `events.updateRule` et hors role refuse ; page d'equipe : nom et
 *     champs publics rendus (aucun champ interne, champ vide muet, aucun
 *     lien `/event/`), XSS echappe, modifier l'interne ne change pas le
 *     rendu public, modifier le public ne touche pas l'interne, multi-equipes,
 *     bornes de dates publiques (jour meme, veille, fin, interne ignore,
 *     minuit Paris/UTC), statuts annule/proposition/archive, decoche qui
 *     conserve les champs publics, equipe non publiee, sitemap `<lastmod>`
 *     (evenements publies inclus, retires exclus).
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

import { Database } from "bun:sqlite";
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
const SINK_LOG = "/tmp/opencode/smtp-sink.jsonl";
const SINK_PORT = 2526;
const SMTP_FAIL_PORT = 2527;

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
  skip: { base?: boolean; contact?: boolean; disableDryRun?: boolean } = {},
): RunningPb {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") env[key] = value;
  }
  env.ENKA_CONTACT_MAIL_DRY_RUN = "1";
  if (skip.disableDryRun) delete env.ENKA_CONTACT_MAIL_DRY_RUN;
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

// PNG 1x1 minimal (67 octets) pour les tests d'upload.
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
function tinyPngBlob(): Blob {
  const bytes = Buffer.from(TINY_PNG_BASE64, "base64");
  return new Blob([bytes], { type: "image/png" });
}

async function uploadField(
  recordId: string,
  fieldName: string,
  blob: Blob,
  filename: string,
  token: string,
): Promise<Resp> {
  const form = new FormData();
  form.append(fieldName, blob, filename);
  const res = await fetch(
    `${BASE}/api/collections/team_pages/records/${recordId}`,
    {
      method: "PATCH",
      headers: { Authorization: token },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // reponse non JSON
  }
  return { status: res.status, headers: res.headers, text, json };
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
    // Rate-limit `*:auth` local (2 requêtes / 3 s) : chaque auth au-dela attend.
    await Bun.sleep(3300);
    const member = await createActor("member");
    await Bun.sleep(3300);
    const optIn = await createActor("optin");

    async function createTeam(
      name: string,
      teamOwners: string[],
      members: string[],
    ) {
      const res = await request("/api/collections/teams/records", {
        method: "POST",
        token: adminToken,
        json: { name, owners: teamOwners, members },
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
        fieldNames.includes("name") &&
        fieldNames.includes("city") &&
        fieldNames.includes("department") &&
        fieldNames.includes("annonces") &&
        fieldNames.includes("slug") &&
        fieldNames.includes("region") &&
        fieldNames.includes("contactFormEnabled") &&
        fieldNames.includes("publicEventsEnabled") &&
        fieldNames.includes("replyViaContactEmail") &&
        fieldNames.includes("created") &&
        fieldNames.includes("updated") &&
        indexStrings.includes("idx_team_pages_team") &&
        indexStrings.includes("idx_team_pages_slug"),
      `champs=${fieldNames.join(",")} index uniques presents=${indexStrings.includes("idx_team_pages_slug") && indexStrings.includes("idx_team_pages_team")} replyViaContactEmail=${fieldNames.includes("replyViaContactEmail")}`,
    );

    const teamsSchema = await request("/api/collections/teams", {
      token: adminToken,
    });
    const teamFieldNames = ((teamsSchema.json?.fields ?? []) as any[]).map(
      (f) => f.name,
    );
    check(
      failures,
      "schema-teams-sans-city",
      teamsSchema.status === 200 && !teamFieldNames.includes("city"),
      `champs=${teamFieldNames.join(",")}`,
    );

    const contactSchema = await request(
      "/api/collections/team_contact_requests",
      { token: adminToken },
    );
    const contactFieldNames = ((contactSchema.json?.fields ?? []) as any[]).map(
      (f) => f.name,
    );
    const contactIndexStrings = JSON.stringify(
      contactSchema.json?.indexes ?? [],
    );
    const contactListRule = String(contactSchema.json?.listRule ?? "");
    const contactUpdateRule = String(contactSchema.json?.updateRule ?? "");
    const contactDeleteRule = String(contactSchema.json?.deleteRule ?? "");
    check(
      failures,
      "schema-team-contact-requests",
      contactSchema.status === 200 &&
        contactFieldNames.includes("team") &&
        contactFieldNames.includes("senderName") &&
        contactFieldNames.includes("senderEmail") &&
        contactFieldNames.includes("message") &&
        contactFieldNames.includes("requestType") &&
        contactFieldNames.includes("eventDate") &&
        contactFieldNames.includes("eventCovers") &&
        contactFieldNames.includes("eventLocation") &&
        contactFieldNames.includes("status") &&
        contactFieldNames.includes("messages") &&
        !contactFieldNames.includes("replies") &&
        contactFieldNames.includes("subject") &&
        contactFieldNames.includes("replyToken") &&
        contactSchema.json?.createRule === null &&
        contactListRule.includes("team.members") &&
        contactUpdateRule.includes("@request.body.messages:changed = false") &&
        contactDeleteRule.includes("team.owners") &&
        contactIndexStrings.includes(
          "idx_team_contact_requests_team_updated",
        ) &&
        contactIndexStrings.includes("idx_team_contact_requests_reply_token"),
      `champs=${contactFieldNames.join(",")}, createRule=${JSON.stringify(contactSchema.json?.createRule)}, index=${contactIndexStrings.includes("idx_team_contact_requests_team_updated") && contactIndexStrings.includes("idx_team_contact_requests_reply_token")}, regles list=${contactListRule.includes("team.members")} update=${contactUpdateRule.includes("@request.body.messages:changed = false")} delete=${contactDeleteRule.includes("team.owners")}`,
    );

    const cronsRes = await request("/api/crons", { token: adminToken });
    const purgeJob = ((cronsRes.json ?? []) as any[]).find(
      (job) => job.id === "purge_team_contact_requests",
    );
    check(
      failures,
      "cron-purge-team-contact-requests-enregistre",
      cronsRes.status === 200 && purgeJob?.expression === "30 3 * * *",
      `GET /api/crons -> ${cronsRes.status}, job=${JSON.stringify(purgeJob)}`,
    );

    // --- 2. Fixtures equipes ----------------------------------------------
    // L'identite publique (nom, ville) vit sur `team_pages`, plus sur `teams`.
    const teamA = await createTeam(
      "Cantine du Port Élégance",
      [owner.id],
      [owner.id, member.id, optIn.id],
    );
    const teamOtherRegion = await createTeam(
      "Cantine de Metz",
      [owner.id],
      [owner.id],
    );
    const teamReservedContact = await createTeam(
      "Contact",
      [owner.id],
      [owner.id],
    );
    const teamReservedMerci = await createTeam("Merci", [owner.id], [owner.id]);
    const teamDuplicate = await createTeam(
      "Cantine du Port Élégance",
      [owner.id],
      [owner.id],
    );
    const teamFallback = await createTeam("!!!", [owner.id], [owner.id]);
    const teamTruncated = await createTeam(
      "Cantine solidaire des quartiers nord de la ville avec un nom vraiment tres tres long pour tester la troncature",
      [owner.id],
      [owner.id],
    );
    const teamDraft = await createTeam(
      "Brouillon Secret",
      [owner.id],
      [owner.id],
    );
    const teamRename = await createTeam(
      "Équipe Renommée",
      [owner.id],
      [owner.id],
    );
    const teamCascade = await createTeam(
      "Equipe Cascade",
      [owner.id],
      [owner.id],
    );
    const teamFormOff = await createTeam(
      "Sans Formulaire",
      [owner.id],
      [owner.id],
    );
    const teamXss = await createTeam(
      `<script>alert("team")</script> & Cie`,
      [owner.id],
      [owner.id],
    );
    const teamPublished = await createTeam(
      "Publiee Directe",
      [owner.id],
      [owner.id],
    );
    const teamPublishedNoName = await createTeam(
      "Publiee Sans Nom",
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
      name: "Cantine du Port Élégance",
      city: "Rennes",
      department: "Ille-et-Vilaine",
      annonces: "Nous cherchons des bénévoles.\n\nVenez nombreux !",
      slug: "slug-client-ignore",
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
      "create-published-default-false",
      !!pageA && pageA.published === false,
      `published=${pageA?.published} (attendu false sans published explicite)`,
    );
    check(
      failures,
      "create-contactform-default-true",
      !!pageA && pageA.contactFormEnabled === true,
      `contactFormEnabled=${pageA?.contactFormEnabled} (attendu true par defaut)`,
    );

    const pageOtherRes = await createPageRaw({
      team: teamOtherRegion.id,
      name: "Cantine de Metz",
      city: "Metz",
    });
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

    const pageDraftRes = await createPageRaw({
      team: teamDraft.id,
      name: "Brouillon Secret",
      city: "Paris",
    });
    const pageDraft = createdRecord(pageDraftRes, "create-page-draft");
    check(
      failures,
      "create-page-draft",
      pageDraft?.slug === "brouillon-secret" && pageDraft?.published === false,
      `slug=${pageDraft?.slug} published=${pageDraft?.published}`,
    );

    const pagePublishedRes = await createPageRaw({
      team: teamPublished.id,
      name: "Cantine Publique",
      published: true,
    });
    const pagePublished = createdRecord(
      pagePublishedRes,
      "create-page-published",
    );
    check(
      failures,
      "create-published-explicite-honore",
      !!pagePublished && pagePublished.published === true,
      `published=${pagePublished?.published} (attendu true avec published explicite)`,
    );

    const pagePublishedNoNameRes = await createPageRaw({
      team: teamPublishedNoName.id,
      published: true,
    });
    check(
      failures,
      "reject-create-published-sans-nom",
      pagePublishedNoNameRes.status === 400,
      `creation publiee sans nom public -> ${pagePublishedNoNameRes.status} ${pagePublishedNoNameRes.text.slice(0, 140)}`,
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

    const pageCascadeRes = await createPageRaw({
      team: teamCascade.id,
      name: "Equipe Cascade",
      city: "Caen",
    });
    const pageCascade = createdRecord(pageCascadeRes, "create-page-cascade");
    check(
      failures,
      "create-page-cascade",
      pageCascade?.slug === "equipe-cascade",
      `slug=${pageCascade?.slug}`,
    );

    const pageFormOffRes = await createPageRaw({
      team: teamFormOff.id,
      name: "Sans Formulaire",
      city: "Brest",
      contactFormEnabled: false,
    });
    const pageFormOff = createdRecord(pageFormOffRes, "create-page-form-off");
    check(
      failures,
      "create-contactform-explicit-false",
      pageFormOff?.contactFormEnabled === false,
      `contactFormEnabled=${pageFormOff?.contactFormEnabled} (attendu false)`,
    );

    const pageXssRes = await createPageRaw({
      team: teamXss.id,
      name: `<script>alert("team")</script> & Cie`,
      city: `<img src=x onerror=alert(1)>`,
      theme: "inconnu",
      headingSize: "large",
      headingCapitalize: true,
      headingUnderline: false,
      sectionAboutTitle: `<script>alert(1)</script>`,
      contactFormIntro: "Intro <b>gras</b>",
    });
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

      // Un membre non-owner lit la configuration (published,
      // publicEventsEnabled) mais n'écrit toujours pas team_pages.
      const memberList = await request(
        `/api/collections/team_pages/records?perPage=50&filter=${encodeURIComponent(`team='${teamA.id}'`)}`,
        { token: member.token },
      );
      check(
        failures,
        "rule-member-non-owner-list-lu",
        memberList.status === 200 &&
          (memberList.json?.items ?? []).some(
            (item: any) => item.id === pageA.id,
          ),
        `list membre -> ${memberList.status}, items=${(memberList.json?.items ?? []).length}`,
      );
      const memberView = await request(
        `/api/collections/team_pages/records/${pageA.id}`,
        { token: member.token },
      );
      check(
        failures,
        "rule-member-non-owner-view-lu",
        memberView.status === 200 &&
          memberView.json?.id === pageA.id &&
          typeof memberView.json?.publicEventsEnabled === "boolean",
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
      const noEmail = await patchPage(pageA.id, {
        published: true,
        region: "bretagne",
        replyViaContactEmail: false,
        contactEmail: "",
      });
      check(
        failures,
        "accept-form-active-sans-reponses-email",
        noEmail.status === 200 && noEmail.json?.published === true,
        `published+form active sans reponses par email ni email -> ${noEmail.status} ${noEmail.text.slice(0, 140)}`,
      );

      const replyWithoutEmail = await patchPage(pageA.id, {
        published: true,
        region: "bretagne",
        replyViaContactEmail: true,
        contactEmail: "",
      });
      check(
        failures,
        "reject-reponses-email-sans-contact-email",
        replyWithoutEmail.status === 400,
        `published+reponses par email sans email -> ${replyWithoutEmail.status} ${replyWithoutEmail.text.slice(0, 140)}`,
      );

      const invalidEmail = await patchPage(pageA.id, {
        published: true,
        region: "bretagne",
        replyViaContactEmail: true,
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
        replyViaContactEmail: true,
        contactEmail: "equipe@example.test\r\nBcc: x@example.test",
      });
      check(
        failures,
        "reject-contact-email-crlf",
        crlfEmail.status === 400,
        `contactEmail CR/LF -> ${crlfEmail.status} ${crlfEmail.text.slice(0, 140)}`,
      );

      const longSummary = await patchPage(pageA.id, {
        summary: "x".repeat(251),
      });
      check(
        failures,
        "reject-summary-borne-250",
        longSummary.status === 400,
        `summary 251 -> ${longSummary.status}`,
      );

      const longBody = await patchPage(pageA.id, { body: "x".repeat(2001) });
      check(
        failures,
        "reject-body-borne-2000",
        longBody.status === 400,
        `body 2001 -> ${longBody.status}`,
      );

      const longName = await patchPage(pageA.id, { name: "x".repeat(51) });
      const longCity = await patchPage(pageA.id, { city: "x".repeat(51) });
      const longDepartment = await patchPage(pageA.id, {
        department: "x".repeat(61),
      });
      const longAnnonces = await patchPage(pageA.id, {
        annonces: "x".repeat(1201),
      });
      check(
        failures,
        "reject-bornes-identite-publique",
        [longName, longCity, longDepartment, longAnnonces].every(
          (res) => res.status === 400,
        ),
        `name=${longName.status}, city=${longCity.status}, department=${longDepartment.status}, annonces=${longAnnonces.status}`,
      );

      const longSectionTitle = await patchPage(pageA.id, {
        sectionAboutTitle: "x".repeat(41),
      });
      const longIntro = await patchPage(pageA.id, {
        contactFormIntro: "x".repeat(301),
      });
      check(
        failures,
        "reject-bornes-personnalisation",
        longSectionTitle.status === 400 && longIntro.status === 400,
        `sectionAboutTitle=${longSectionTitle.status}, contactFormIntro=${longIntro.status}`,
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

    if (pageReservedContact) {
      const noName = await patchPage(pageReservedContact.id, {
        published: true,
        region: "bretagne",
        contactEmail: "contact@example.test",
      });
      check(
        failures,
        "reject-publish-sans-nom-public",
        noName.status === 400 && noName.text.includes("nom public"),
        `published sans nom public -> ${noName.status} ${noName.text.slice(0, 140)}`,
      );
    }

    if (pageFormOff) {
      const publishedFormOff = await patchPage(pageFormOff.id, {
        published: true,
      });
      check(
        failures,
        "publish-form-disabled-sans-region-ni-email-accepte",
        publishedFormOff.status === 200 &&
          publishedFormOff.json?.contactFormEnabled === false &&
          publishedFormOff.json?.published === true &&
          publishedFormOff.json?.publicEventsEnabled === true,
        `publish form disabled sans region ni email -> ${publishedFormOff.status} ${publishedFormOff.text.slice(0, 140)}`,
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
          parsed.address?.addressRegion === "Bretagne" &&
          parsed.address?.addressCountry === "FR";
        jsonLdDetail = `type=${parsed["@type"]}, name=${parsed.name}, address=${JSON.stringify(parsed.address)}`;
      } catch (err) {
        jsonLdDetail = `JSON invalide: ${err}`;
      }
    }
    check(failures, "page-jsonld-organization", jsonLdOk, jsonLdDetail);
    const aProposIdx = pageHtml.indexOf('<h2 id="a-propos">À propos</h2>');
    const annoncesIdx = pageHtml.indexOf('<h2 id="annonces">Annonces</h2>');
    const prochainesIdx = pageHtml.indexOf(
      '<h2 id="prochaines-cantines">Nos prochaines cantines</h2>',
    );
    check(
      failures,
      "page-contenu-complet",
      pageHtml.includes("<h1>Cantine du Port Élégance</h1>") &&
        pageHtml.includes(
          '<p class="page-meta">Rennes · Ille-et-Vilaine · Bretagne</p>',
        ) &&
        aProposIdx !== -1 &&
        annoncesIdx > aProposIdx &&
        annoncesIdx < prochainesIdx &&
        pageHtml.includes(
          '<p class="body-text">Nous cherchons des bénévoles.',
        ) &&
        pageHtml.includes("Venez nombreux !") &&
        pageHtml.includes("Cuisine solidaire chaque jeudi.") &&
        pageHtml.includes("Nous cuisinons ensemble.") &&
        prochainesIdx !== -1 &&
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
      "meta (ville/departement/region), sections dont Annonces apres A propos, formulaire, mention CNIL et pied de page presents",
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
        form: {
          senderName: "x",
          senderEmail: "x@y.test",
          subject: "Objet de la sonde",
          message: "m",
        },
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
      `GET contact=${formOffContactGet.status}, GET merci=${formOffMerciGet.status}, POST contact=${formOffContactPost.status} (POST attendu 404, formulaire desactive)`,
    );

    // Page avec formulaire actif : GET /contact est mesure (405 attendu)
    const enabledContactGet = await request(`/cantines/${pageSlug}/contact`);
    console.log(
      `# GET /cantines/{slug}/contact (formulaire actif) -> ${enabledContactGet.status} (405 attendu)`,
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
      "page-body-class-theme-inconnu-enka",
      xssHtml.includes("theme-enka") &&
        xssHtml.includes("heading-size-large") &&
        xssHtml.includes("heading-uppercase") &&
        !xssHtml.includes("heading-underline"),
      `body class=${(xssHtml.match(/<body[^>]*class="([^"]*)"/) || [])[1]}`,
    );
    check(
      failures,
      "page-titre-saisi-echappe",
      xssHtml.includes("&lt;script&gt;alert(1)&lt;/script&gt;") &&
        !xssHtml.includes("<script>alert(1)</script>"),
      `titre echappe present=${xssHtml.includes("&lt;script&gt;alert(1)&lt;/script&gt;")}`,
    );
    check(
      failures,
      "page-body-class-default",
      pageHtml.includes("theme-enka"),
      `body class present=${pageHtml.includes("theme-enka")}`,
    );

    check(
      failures,
      "xss-jsonld-sain",
      xssJsonName === `<script>alert("team")</script> & Cie`,
      `nom JSON-LD parse="${xssJsonName}"`,
    );

    // --- 7b. Images (logo, banniere) -------------------------------------
    if (pageA) {
      // Televersement d'une petite image PNG sur la banniere et le logo.
      const pngBlob = tinyPngBlob();
      const bannerRes = await uploadField(
        pageA.id,
        "banner",
        pngBlob,
        "banner-probe.png",
        owner.token,
      );
      const bannerFilename = bannerRes.json?.banner ?? pageA.banner;
      check(
        failures,
        "image-banner-upload-accepte",
        bannerRes.status === 200 &&
          typeof bannerFilename === "string" &&
          bannerFilename.length > 0,
        `upload banner -> ${bannerRes.status} ${bannerRes.text.slice(0, 120)}`,
      );

      const logoRes = await uploadField(
        pageA.id,
        "logo",
        pngBlob,
        "logo-probe.png",
        owner.token,
      );
      const logoFilename = logoRes.json?.logo ?? pageA.logo;
      check(
        failures,
        "image-logo-upload-accepte",
        logoRes.status === 200 &&
          typeof logoFilename === "string" &&
          logoFilename.length > 0,
        `upload logo -> ${logoRes.status} ${logoRes.text.slice(0, 120)}`,
      );

      // URL publique de la banniere en anonyme (200, image/png).
      if (typeof bannerFilename === "string" && bannerFilename.length > 0) {
        const fileUrl = `/api/files/team_pages/${pageA.id}/${bannerFilename}`;
        const fileRes = await fetch(`${BASE}${fileUrl}`, {
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        check(
          failures,
          "image-fichier-public-anonyme",
          fileRes.status === 200 &&
            (fileRes.headers.get("content-type") ?? "").startsWith("image/"),
          `GET ${fileUrl} -> ${fileRes.status} content-type=${fileRes.headers.get("content-type")}`,
        );
      }

      // Page publique : presence des <img> et og:image = banniere.
      const pageWithImgRes = await request(`/cantines/${pageA.slug}`);
      const pageWithImgHtml = pageWithImgRes.text;
      check(
        failures,
        "page-image-banner-presente",
        pageWithImgHtml.includes('class="banner-image"') &&
          pageWithImgHtml.includes('class="page-logo"'),
        `banner-image=${pageWithImgHtml.includes('class="banner-image"')}, page-logo=${pageWithImgHtml.includes('class="page-logo"')}`,
      );
      if (typeof bannerFilename === "string" && bannerFilename.length > 0) {
        const bannerAbs = `${baseUrlEnv}/api/files/team_pages/${pageA.id}/${bannerFilename}`;
        check(
          failures,
          "page-og-image-banniere",
          pageWithImgHtml.includes(`content="${bannerAbs}"`),
          `og:image banniere presente=${pageWithImgHtml.includes(`content="${bannerAbs}"`)}`,
        );
        // pas de width/height mensongers
        check(
          failures,
          "page-og-image-sans-dimensions",
          !pageWithImgHtml.includes('property="og:image:width"') &&
            !pageWithImgHtml.includes('property="og:image:height"'),
          `width present=${pageWithImgHtml.includes('property="og:image:width"')}, height present=${pageWithImgHtml.includes('property="og:image:height"')}`,
        );
      }

      // Annuaire : logo dans la carte.
      const directoryWithLogoRes = await request("/cantines");
      const directoryWithLogoHtml = directoryWithLogoRes.text;
      check(
        failures,
        "annuaire-logo-carte",
        directoryWithLogoHtml.includes('class="card-logo"'),
        `card-logo present=${directoryWithLogoHtml.includes('class="card-logo"')}`,
      );

      // SVG refuse a l'upload.
      const svgBlob = new Blob(
        ['<svg xmlns="http://www.w3.org/2000/svg"></svg>'],
        { type: "image/svg+xml" },
      );
      const svgRes = await uploadField(
        pageA.id,
        "banner",
        svgBlob,
        "bad.svg",
        owner.token,
      );
      check(
        failures,
        "image-svg-refuse",
        svgRes.status === 400,
        `upload SVG -> ${svgRes.status} ${svgRes.text.slice(0, 120)}`,
      );

      // Fichier > 2 Mo refuse a l'upload.
      const bigBlob = new Blob([new Uint8Array(2 * 1024 * 1024 + 1024)], {
        type: "image/png",
      });
      const bigRes = await uploadField(
        pageA.id,
        "banner",
        bigBlob,
        "big.png",
        owner.token,
      );
      check(
        failures,
        "image-trop-gros-refuse",
        bigRes.status === 400,
        `upload >2Mo -> ${bigRes.status} ${bigRes.text.slice(0, 120)}`,
      );
    }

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
        directoryHtml.includes("Rennes · Ille-et-Vilaine · Bretagne") &&
        directoryHtml.includes("Cuisine solidaire chaque jeudi.") &&
        directoryHtml.includes(`/cantines/${pageSlug}`) &&
        directoryHtml.includes("Cantine de Metz") &&
        directoryHtml.includes("Sans Formulaire"),
      `port=${directoryHtml.includes("Cantine du Port Élégance")}, meta=${directoryHtml.includes("Rennes · Ille-et-Vilaine · Bretagne")}, resume=${directoryHtml.includes("Cuisine solidaire chaque jeudi.")}, lien=${directoryHtml.includes(`/cantines/${pageSlug}`)}, metz=${directoryHtml.includes("Cantine de Metz")}, sansForm=${directoryHtml.includes("Sans Formulaire")}`,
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
      `GET /cantines/${pageSlug}/ -> ${trailingSlash.status} (mesure, aucune redirection)`,
    );

    const rootSlash = await request("/cantines/");
    check(
      failures,
      "404-slash-racine",
      rootSlash.status === 404 &&
        header(rootSlash, "cache-control") === "no-store" &&
        header(rootSlash, "x-robots-tag") === "noindex" &&
        rootSlash.text.includes("Page introuvable") &&
        rootSlash.text.includes('href="/cantines"') &&
        rootSlash.text.includes("noindex"),
      `GET /cantines/ -> ${rootSlash.status}, cache="${header(rootSlash, "cache-control")}", x-robots="${header(rootSlash, "x-robots-tag")}", html=${rootSlash.text.includes("Page introuvable")}`,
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

    // --- 11b. Formulaire public, stockage, RGPD -----------------------------
    const contactPath = `/cantines/${pageSlug}/contact`;
    const merciPath = `/cantines/${pageSlug}/merci`;

    async function listTeamContacts(): Promise<any[]> {
      const res = await request(
        `/api/collections/team_contact_requests/records?perPage=200&sort=-created&filter=${encodeURIComponent(`team='${teamA.id}'`)}`,
        { token: adminToken },
      );
      return res.status === 200 ? (res.json?.items ?? []) : [];
    }

    async function getContactRecord(id: string): Promise<Resp> {
      return request(`/api/collections/team_contact_requests/records/${id}`, {
        token: adminToken,
      });
    }

    async function patchContact(
      id: string,
      body: Record<string, unknown>,
      token: string,
    ): Promise<Resp> {
      return request(`/api/collections/team_contact_requests/records/${id}`, {
        method: "PATCH",
        token,
        json: body,
      });
    }

    async function createAdminContact(
      fields: Record<string, unknown>,
    ): Promise<any> {
      const res = await request(
        "/api/collections/team_contact_requests/records",
        {
          method: "POST",
          token: adminToken,
          json: fields,
        },
      );
      if (res.status !== 200 && res.status !== 201) {
        throw new Error(
          `creation contact admin -> ${res.status} ${res.text.slice(0, 200)}`,
        );
      }
      return res.json;
    }

    function parseMessages(value: unknown): unknown[] | null {
      if (Array.isArray(value)) return value;
      if (typeof value === "string") {
        try {
          const parsed = JSON.parse(value || "[]");
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
      return null;
    }

    const initialContacts = await listTeamContacts();

    // POST valide -> 303 /merci, record new, notification owners en dry-run.
    // Type `other` : les champs evenement fournis sont jetes.
    const validPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "  Camille   Dupont ",
        senderEmail: " camille@example.test ",
        subject: "Objet de la sonde",
        message: "Bonjour !\r\n\r\nPouvez-vous cuisiner samedi ?\r\n",
        requestType: "other",
        eventDate: "2026-06-20",
        eventCovers: "40",
        eventLocation: "Lieu ignore",
      },
    });
    check(
      failures,
      "contact-post-valide-303-merci",
      validPost.status === 303 &&
        header(validPost, "location") === `/cantines/${pageSlug}/merci` &&
        header(validPost, "cache-control") === "no-store",
      `status=${validPost.status}, location=${JSON.stringify(header(validPost, "location"))}, cache=${JSON.stringify(header(validPost, "cache-control"))}`,
    );
    await Bun.sleep(200);
    const afterValidContacts = await listTeamContacts();
    const validRecord = afterValidContacts.find(
      (item) => item.senderEmail === "camille@example.test",
    );
    const validMessages = parseMessages(validRecord?.messages);
    check(
      failures,
      "contact-record-new-cree",
      afterValidContacts.length === initialContacts.length + 1 &&
        !!validRecord &&
        validRecord.team === teamA.id &&
        validRecord.status === "new" &&
        validRecord.senderName === "Camille Dupont" &&
        validRecord.message === "Bonjour !\n\nPouvez-vous cuisiner samedi ?" &&
        validRecord.requestType === "other" &&
        validRecord.subject === "Objet de la sonde" &&
        typeof validRecord.replyToken === "string" &&
        validRecord.replyToken.length === 32 &&
        !validRecord.eventDate &&
        !validRecord.eventCovers &&
        !validRecord.eventLocation &&
        Array.isArray(validMessages) &&
        validMessages.length === 0,
      `count ${initialContacts.length}->${afterValidContacts.length}, record=${JSON.stringify({ id: validRecord?.id, status: validRecord?.status, senderName: validRecord?.senderName, message: validRecord?.message, requestType: validRecord?.requestType, eventDate: validRecord?.eventDate, eventCovers: validRecord?.eventCovers, eventLocation: validRecord?.eventLocation, messages: validRecord?.messages })}`,
    );
    const logAfterValid = readFileSync(SERVER_LOG, "utf-8");
    const dryRunLine = logAfterValid
      .split("\n")
      .find(
        (line) =>
          line.includes("[contact][dry-run]") &&
          !!validRecord &&
          line.includes(`demande=${validRecord.id}`),
      );
    check(
      failures,
      "contact-notification-owners-dry-run",
      !!dryRunLine &&
        !!owner.email &&
        dryRunLine.includes(owner.email) &&
        !dryRunLine.includes(member.email),
      `ligne=${JSON.stringify(dryRunLine ?? "")}, owner=${owner.email}, member=${member.email}`,
    );

    // Honeypot -> 303 sans ecriture
    const honeypotPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Bot",
        senderEmail: "bot@example.test",
        subject: "Objet de la sonde",
        message: "Message indesirable",
        website: "https://spam.example",
      },
    });
    const afterHoneypot = await listTeamContacts();
    check(
      failures,
      "contact-honeypot-303-sans-ecriture",
      honeypotPost.status === 303 &&
        header(honeypotPost, "location") === `/cantines/${pageSlug}/merci` &&
        header(honeypotPost, "cache-control") === "no-store" &&
        afterHoneypot.length === afterValidContacts.length,
      `status=${honeypotPost.status}, location=${header(honeypotPost, "location")}, count=${afterHoneypot.length}`,
    );

    // Erreurs de validation -> 200 no-store, resume role=alert, aria, valeurs conservees
    const errorPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: `<script>alert("xss")</script> Camille`,
        senderEmail: "pas-un-email",
        subject: "Objet de la sonde",
        message: "",
      },
    });
    const errorHtml = errorPost.text;
    check(
      failures,
      "contact-erreurs-200-no-store-aria",
      errorPost.status === 200 &&
        header(errorPost, "content-type") === "text/html; charset=utf-8" &&
        header(errorPost, "cache-control") === "no-store" &&
        header(errorPost, "x-robots-tag") === "noindex" &&
        errorHtml.includes('class="error-summary" role="alert"') &&
        errorHtml.includes("pu être envoyé") &&
        errorHtml.includes("Indiquez une adresse email valide") &&
        errorHtml.includes("Écrivez votre message.") &&
        errorHtml.includes('aria-describedby="senderEmail-error"') &&
        errorHtml.includes('aria-describedby="message-error message-hint"') &&
        errorHtml.includes('aria-invalid="true"') &&
        errorHtml.includes('value="pas-un-email"') &&
        !errorHtml.includes('rel="canonical"') &&
        !errorHtml.includes('property="og:') &&
        errorHtml.includes('<meta name="robots" content="noindex">'),
      `status=${errorPost.status}, cache=${header(errorPost, "cache-control")}, alert=${errorHtml.includes('role="alert"')}, aria=${errorHtml.includes('aria-describedby="senderEmail-error"') && errorHtml.includes('aria-describedby="message-error message-hint"')}, canonical=${errorHtml.includes('rel="canonical"')}, og=${errorHtml.includes('property="og:')}`,
    );
    check(
      failures,
      "contact-erreur-rerendu-personnalise",
      errorHtml.includes("theme-enka") && errorHtml.includes("<h2"),
      `body class present=${errorHtml.includes("theme-enka")}, h2 present=${errorHtml.includes("<h2")}`,
    );
    check(
      failures,
      "contact-erreurs-xss-echappe",
      errorHtml.includes("&lt;script&gt;alert(") &&
        errorHtml.includes("&lt;/script&gt; Camille") &&
        !errorHtml.includes('<script>alert("xss")'),
      `echappe=${errorHtml.includes("&lt;script&gt;alert(")}, brut=${errorHtml.includes('<script>alert("xss")')}`,
    );
    const errorMessagePost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Camille",
        senderEmail: "pas-un-email",
        subject: "Objet de la sonde",
        message: "Mon message conservé",
      },
    });
    const errorMessageHtml = errorMessagePost.text;
    const afterErrorsContacts = await listTeamContacts();
    check(
      failures,
      "contact-erreurs-valeurs-conservees",
      errorMessagePost.status === 200 &&
        header(errorMessagePost, "cache-control") === "no-store" &&
        errorMessageHtml.includes(">Mon message conservé</textarea>") &&
        errorMessageHtml.includes('value="pas-un-email"') &&
        errorMessageHtml.includes('aria-describedby="senderEmail-error"') &&
        afterErrorsContacts.length === afterValidContacts.length,
      `status=${errorMessagePost.status}, message conserve=${errorMessageHtml.includes(">Mon message conservé</textarea>")}, email conserve=${errorMessageHtml.includes('value="pas-un-email"')}, count=${afterErrorsContacts.length}`,
    );

    // Proposition d'evenement : date requise ; champs evenement stockes
    const eventErrorPost = await request(contactPath, {
      method: "POST",
      form: {
        requestType: "event",
        senderName: "Camille Événement",
        senderEmail: "camille.event@example.test",
        subject: "Objet de la sonde",
        message: "Proposition sans date",
        eventCovers: "40",
        eventLocation: "Salle des fêtes",
      },
    });
    const eventErrorHtml = eventErrorPost.text;
    const afterEventErrorContacts = await listTeamContacts();
    check(
      failures,
      "contact-event-date-requise-200",
      eventErrorPost.status === 200 &&
        header(eventErrorPost, "cache-control") === "no-store" &&
        eventErrorHtml.includes("Indiquez la date de l") &&
        eventErrorHtml.includes('aria-describedby="eventDate-error"') &&
        eventErrorHtml.includes('aria-required="true"') &&
        eventErrorHtml.includes('value="40"') &&
        eventErrorHtml.includes('value="Salle des fêtes"') &&
        afterEventErrorContacts.length === afterErrorsContacts.length,
      `status=${eventErrorPost.status}, cache=${header(eventErrorPost, "cache-control")}, date=${eventErrorHtml.includes("Indiquez la date de l")}, aria=${eventErrorHtml.includes('aria-describedby="eventDate-error"')}, count=${afterEventErrorContacts.length}/${afterErrorsContacts.length}`,
    );

    const eventPost = await request(contactPath, {
      method: "POST",
      form: {
        requestType: "event",
        senderName: "Camille Événement",
        senderEmail: "camille.event@example.test",
        subject: "Objet de la sonde",
        message: "Proposition de cantine",
        eventDate: "2026-06-20",
        eventCovers: "40",
        eventLocation: "Salle des fêtes",
      },
    });
    await Bun.sleep(200);
    const afterEventContacts = await listTeamContacts();
    const eventRecord = afterEventContacts.find(
      (item) => item.senderEmail === "camille.event@example.test",
    );
    check(
      failures,
      "contact-event-champs-stockes",
      eventPost.status === 303 &&
        header(eventPost, "location") === `/cantines/${pageSlug}/merci` &&
        header(eventPost, "cache-control") === "no-store" &&
        afterEventContacts.length === afterEventErrorContacts.length + 1 &&
        !!eventRecord &&
        eventRecord.requestType === "event" &&
        String(eventRecord.eventDate).startsWith("2026-06-20") &&
        eventRecord.eventCovers === 40 &&
        eventRecord.eventLocation === "Salle des fêtes",
      `status=${eventPost.status}, count=${afterEventErrorContacts.length}->${afterEventContacts.length}, record=${JSON.stringify({ requestType: eventRecord?.requestType, eventDate: eventRecord?.eventDate, eventCovers: eventRecord?.eventCovers, eventLocation: eventRecord?.eventLocation })}`,
    );

    // 404 : page non publiee / inconnue / formulaire desactive
    const postUnknownSlug = await request("/cantines/slug-inconnu/contact", {
      method: "POST",
      form: {
        senderName: "Camille",
        senderEmail: "camille@example.test",
        subject: "Objet de la sonde",
        message: "Bonjour",
      },
    });
    const postDraftContact = await request(
      "/cantines/brouillon-secret/contact",
      {
        method: "POST",
        form: {
          senderName: "Camille",
          senderEmail: "camille@example.test",
          subject: "Objet de la sonde",
          message: "Bonjour",
        },
      },
    );
    const postFormOffContact = await request(
      "/cantines/sans-formulaire/contact",
      {
        method: "POST",
        form: {
          senderName: "Camille",
          senderEmail: "camille@example.test",
          subject: "Objet de la sonde",
          message: "Bonjour",
        },
      },
    );
    check(
      failures,
      "contact-post-404-non-publiee-inconnue-form-off",
      [postUnknownSlug, postDraftContact, postFormOffContact].every(
        (res) =>
          res.status === 404 &&
          header(res, "content-type") === "text/html; charset=utf-8" &&
          header(res, "cache-control") === "no-store" &&
          header(res, "x-robots-tag") === "noindex" &&
          res.text.includes("Page introuvable"),
      ),
      `inconnu=${postUnknownSlug.status}, brouillon=${postDraftContact.status}, form-off=${postFormOffContact.status}`,
    );

    // GET /contact -> 405 no-store si page publiee avec formulaire ; 404 sinon
    const contactGet = await request(contactPath);
    const contactGetFormOff = await request(
      "/cantines/sans-formulaire/contact",
    );
    const contactGetUnknown = await request("/cantines/slug-inconnu/contact");
    const contactGetDraft = await request("/cantines/brouillon-secret/contact");
    check(
      failures,
      "contact-get-405-no-store",
      contactGet.status === 405 &&
        header(contactGet, "cache-control") === "no-store" &&
        header(contactGet, "x-robots-tag") === "noindex" &&
        header(contactGet, "allow") === "POST" &&
        contactGet.text.includes("Méthode non autorisée"),
      `status=${contactGet.status}, cache=${header(contactGet, "cache-control")}, allow=${header(contactGet, "allow")}`,
    );
    check(
      failures,
      "contact-get-404-form-off-inconnue-brouillon",
      [contactGetFormOff, contactGetUnknown, contactGetDraft].every(
        (res) =>
          res.status === 404 &&
          header(res, "cache-control") === "no-store" &&
          header(res, "x-robots-tag") === "noindex" &&
          res.text.includes("Page introuvable"),
      ),
      `form-off=${contactGetFormOff.status}, inconnu=${contactGetUnknown.status}, brouillon=${contactGetDraft.status}`,
    );

    // GET /merci -> 200 HTML confirmation no-store/noindex ; 404 sinon
    const merciRes = await request(merciPath);
    const merciHtml = merciRes.text;
    check(
      failures,
      "merci-200-no-store-noindex",
      merciRes.status === 200 &&
        header(merciRes, "content-type") === "text/html; charset=utf-8" &&
        header(merciRes, "cache-control") === "no-store" &&
        header(merciRes, "x-robots-tag") === "noindex" &&
        header(merciRes, "content-security-policy") === CSP &&
        header(merciRes, "x-content-type-options") === "nosniff" &&
        header(merciRes, "referrer-policy") ===
          "strict-origin-when-cross-origin" &&
        !merciRes.headers.has("set-cookie") &&
        merciHtml.includes(
          "<title>Message envoyé — Cantine du Port Élégance | Enka Cookbook</title>",
        ) &&
        merciHtml.includes(
          "<h1>Message envoyé — Cantine du Port Élégance</h1>",
        ) &&
        merciHtml.includes(
          "Votre message a bien été envoyé. L&#39;équipe vous répondra par email.",
        ) &&
        merciHtml.includes(`href="/cantines/${pageSlug}"`) &&
        merciHtml.includes('href="/cantines"') &&
        merciHtml.includes(`href="mailto:${contactEmailEnv}"`) &&
        merciHtml.includes('<meta name="robots" content="noindex">'),
      `status=${merciRes.status}, cache=${header(merciRes, "cache-control")}, x-robots=${header(merciRes, "x-robots-tag")}, titre=${merciHtml.includes("Message envoyé — Cantine du Port Élégance")}, lien=${merciHtml.includes(`href="/cantines/${pageSlug}"`)}, mail=${merciHtml.includes(`mailto:${contactEmailEnv}`)}`,
    );
    const merciFormOff = await request("/cantines/sans-formulaire/merci");
    const merciUnknown = await request("/cantines/slug-inconnu/merci");
    const merciDraft = await request("/cantines/brouillon-secret/merci");
    check(
      failures,
      "merci-404-form-off-inconnue-brouillon",
      [merciFormOff, merciUnknown, merciDraft].every(
        (res) =>
          res.status === 404 &&
          header(res, "content-type") === "text/html; charset=utf-8" &&
          header(res, "cache-control") === "no-store" &&
          header(res, "x-robots-tag") === "noindex" &&
          res.text.includes("Page introuvable"),
      ),
      `form-off=${merciFormOff.status}, inconnu=${merciUnknown.status}, brouillon=${merciDraft.status}`,
    );

    // Corps > 16 Ko -> 413
    const contactsBeforeBig = await listTeamContacts();
    const bigPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Camille",
        senderEmail: "camille@example.test",
        subject: "Objet de la sonde",
        message: "x".repeat(17 * 1024),
      },
    });
    const contactsAfterBig = await listTeamContacts();
    check(
      failures,
      "contact-corps-17ko-413",
      bigPost.status === 413 &&
        contactsAfterBig.length === contactsBeforeBig.length,
      `status=${bigPost.status}, count=${contactsBeforeBig.length}->${contactsAfterBig.length}, body=${bigPost.text.slice(0, 120)}`,
    );

    // Regles API team_contact_requests : create null, lectures, transitions, delete
    const contactsBeforeRuleCreate = await listTeamContacts();
    const ruleCreateMember = await request(
      "/api/collections/team_contact_requests/records",
      {
        method: "POST",
        token: member.token,
        json: {
          team: teamA.id,
          senderName: "X",
          senderEmail: "x@example.test",
          subject: "Objet de la sonde",
          message: "m",
          status: "new",
        },
      },
    );
    const ruleCreateOwner = await request(
      "/api/collections/team_contact_requests/records",
      {
        method: "POST",
        token: owner.token,
        json: {
          team: teamA.id,
          senderName: "X",
          senderEmail: "x@example.test",
          subject: "Objet de la sonde",
          message: "m",
          status: "new",
        },
      },
    );
    const contactsAfterRuleCreate = await listTeamContacts();
    check(
      failures,
      "rule-contact-create-null-refusee",
      [ruleCreateMember, ruleCreateOwner].every(
        (res) => res.status === 400 || res.status === 403 || res.status === 404,
      ) && contactsAfterRuleCreate.length === contactsBeforeRuleCreate.length,
      `membre=${ruleCreateMember.status}, owner=${ruleCreateOwner.status}, count=${contactsBeforeRuleCreate.length}->${contactsAfterRuleCreate.length}`,
    );

    const ruleFixture = await createAdminContact({
      team: teamA.id,
      senderName: "Visiteur Test",
      senderEmail: "visiteur.regles@example.test",
      subject: "Objet de la sonde",
      message: "Demande de test des regles",
      status: "new",
      messages: [],
    });
    const ruleFixtureId = String(ruleFixture?.id ?? "");

    const memberList = await request(
      `/api/collections/team_contact_requests/records?perPage=200&filter=${encodeURIComponent(`team='${teamA.id}'`)}`,
      { token: member.token },
    );
    const memberView = await getContactRecord(ruleFixtureId);
    const memberViewViaApi = await request(
      `/api/collections/team_contact_requests/records/${ruleFixtureId}`,
      { token: member.token },
    );
    const otherList = await request(
      `/api/collections/team_contact_requests/records?perPage=200&filter=${encodeURIComponent(`team='${teamA.id}'`)}`,
      { token: other.token },
    );
    const otherView = await request(
      `/api/collections/team_contact_requests/records/${ruleFixtureId}`,
      { token: other.token },
    );
    check(
      failures,
      "rule-contact-membre-lit-non-membre-non",
      memberList.status === 200 &&
        (memberList.json?.items ?? []).some(
          (item: any) => item.id === ruleFixtureId,
        ) &&
        memberView.status === 200 &&
        memberViewViaApi.status === 200 &&
        otherList.status === 200 &&
        (otherList.json?.items ?? []).length === 0 &&
        (otherView.status === 404 || otherView.status === 403),
      `membre list=${memberList.status} items=${(memberList.json?.items ?? []).length}, vue=${memberView.status}, tiers list=${otherList.status} items=${(otherList.json?.items ?? []).length}, tiers vue=${otherView.status}`,
    );

    const readPatch = await patchContact(
      ruleFixtureId,
      { status: "read" },
      member.token,
    );
    const afterRead = await getContactRecord(ruleFixtureId);
    check(
      failures,
      "rule-contact-update-read-partiel",
      readPatch.status === 200 &&
        readPatch.json?.status === "read" &&
        afterRead.status === 200 &&
        afterRead.json?.status === "read" &&
        afterRead.json?.senderName === "Visiteur Test" &&
        (parseMessages(afterRead.json?.messages) ?? []).length === 0,
      `patch=${readPatch.status}, status=${readPatch.json?.status}, conserve=${JSON.stringify({ status: afterRead.json?.status, senderName: afterRead.json?.senderName, messages: afterRead.json?.messages })}`,
    );

    const answeredPatch = await patchContact(
      ruleFixtureId,
      { status: "answered" },
      member.token,
    );
    const afterAnswered = await getContactRecord(ruleFixtureId);
    check(
      failures,
      "rule-contact-update-answered-refuse",
      [400, 403, 404].includes(answeredPatch.status) &&
        afterAnswered.json?.status === "read",
      `patch answered=${answeredPatch.status}, status=${afterAnswered.json?.status}`,
    );

    const backToNewPatch = await patchContact(
      ruleFixtureId,
      { status: "new" },
      member.token,
    );
    const senderChangePatch = await patchContact(
      ruleFixtureId,
      { status: "read", senderName: "Pirate" },
      member.token,
    );
    const messagesChangePatch = await patchContact(
      ruleFixtureId,
      {
        status: "read",
        messages: [
          {
            at: "2026-01-01T00:00:00.000Z",
            byName: "Pirate",
            body: "Reponse forgee",
            emailOk: true,
          },
        ],
      },
      member.token,
    );
    const afterRefusedMutations = await getContactRecord(ruleFixtureId);
    check(
      failures,
      "rule-contact-update-champs-figes-refuses",
      [400, 403, 404].includes(backToNewPatch.status) &&
        [400, 403, 404].includes(senderChangePatch.status) &&
        [400, 403, 404].includes(messagesChangePatch.status) &&
        afterRefusedMutations.json?.status === "read" &&
        afterRefusedMutations.json?.senderName === "Visiteur Test" &&
        (parseMessages(afterRefusedMutations.json?.messages) ?? []).length ===
          0,
      `new=${backToNewPatch.status}, senderName=${senderChangePatch.status}, messages=${messagesChangePatch.status}, conserve=${JSON.stringify({ status: afterRefusedMutations.json?.status, senderName: afterRefusedMutations.json?.senderName, messages: afterRefusedMutations.json?.messages })}`,
    );

    const archivePatch = await patchContact(
      ruleFixtureId,
      { status: "archived" },
      member.token,
    );
    const reopenPatch = await patchContact(
      ruleFixtureId,
      { status: "read" },
      member.token,
    );
    const afterArchive = await getContactRecord(ruleFixtureId);
    check(
      failures,
      "rule-contact-update-archive-et-non-retour",
      archivePatch.status === 200 &&
        archivePatch.json?.status === "archived" &&
        [400, 403, 404].includes(reopenPatch.status) &&
        afterArchive.json?.status === "archived",
      `archive=${archivePatch.status}, reouverture=${reopenPatch.status}, status=${afterArchive.json?.status}`,
    );

    const memberDelete = await request(
      `/api/collections/team_contact_requests/records/${ruleFixtureId}`,
      { method: "DELETE", token: member.token },
    );
    const afterMemberDelete = await getContactRecord(ruleFixtureId);
    check(
      failures,
      "rule-contact-suppression-non-owner-refusee",
      [400, 403, 404].includes(memberDelete.status) &&
        afterMemberDelete.status === 200,
      `delete membre=${memberDelete.status}, record=${afterMemberDelete.status}`,
    );

    const ownerDelete = await request(
      `/api/collections/team_contact_requests/records/${ruleFixtureId}`,
      { method: "DELETE", token: owner.token },
    );
    const afterOwnerDelete = await getContactRecord(ruleFixtureId);
    check(
      failures,
      "rule-contact-suppression-owner-ok",
      (ownerDelete.status === 200 || ownerDelete.status === 204) &&
        afterOwnerDelete.status === 404,
      `delete owner=${ownerDelete.status}, record=${afterOwnerDelete.status}`,
    );

    // Cascade : suppression d'equipe purge team_contact_requests
    const cascadeContactOwner = await createTeam(
      "Equipe Contact Cascade",
      [owner.id],
      [owner.id],
    );
    const cascadeContactPageRes = await createPageRaw({
      team: cascadeContactOwner.id,
      name: "Equipe Contact Cascade",
      city: "Brest",
    });
    const cascadeContactPage = createdRecord(
      cascadeContactPageRes,
      "create-page-cascade-contact",
    );
    if (cascadeContactPage) {
      const publishCascadeContact = await patchPage(cascadeContactPage.id, {
        published: true,
        region: "bretagne",
        contactEmail: "cascade-contact@example.test",
      });
      const cascadeContactSlug = String(cascadeContactPage.slug || "");
      const cascadeContactPost = await request(
        `/cantines/${cascadeContactSlug}/contact`,
        {
          method: "POST",
          form: {
            senderName: "Camille Cascade",
            senderEmail: "cascade.contact@example.test",
            subject: "Objet de la sonde",
            message: "Demande de cascade",
          },
        },
      );
      const cascadeContacts = await request(
        `/api/collections/team_contact_requests/records?perPage=50&filter=${encodeURIComponent(`team='${cascadeContactOwner.id}'`)}`,
        { token: adminToken },
      );
      const cascadeContactId = String(
        (cascadeContacts.json?.items ?? [])[0]?.id ?? "",
      );
      const deleteCascadeTeam = await request(
        `/api/collections/teams/records/${cascadeContactOwner.id}`,
        { method: "DELETE", token: adminToken },
      );
      const cascadeContactAfter = await getContactRecord(cascadeContactId);
      check(
        failures,
        "cascade-suppression-equipe-purge-team-contact-requests",
        publishCascadeContact.status === 200 &&
          cascadeContactPost.status === 303 &&
          !!cascadeContactId &&
          (deleteCascadeTeam.status === 200 ||
            deleteCascadeTeam.status === 204) &&
          cascadeContactAfter.status === 404,
        `publish=${publishCascadeContact.status}, post=${cascadeContactPost.status}, contact=${cascadeContactId}, delete team=${deleteCascadeTeam.status}, contact apres=${cascadeContactAfter.status}`,
      );
    }

    // --- 11c. Boite de reception, reponse, notification ---------------------
    // Preference opt-in : optIn pose sa preference via son propre jeton
    // (miroir de updateContactNotifications), relue persistee ; le membre
    // sans preference reste a faux.
    const optInPatch = await request(
      `/api/collections/users/records/${optIn.id}`,
      {
        method: "PATCH",
        token: optIn.token,
        json: { notifyContactRequests: true },
      },
    );
    const optInAfter = await request(
      `/api/collections/users/records/${optIn.id}`,
      { token: adminToken },
    );
    const memberBefore = await request(
      `/api/collections/users/records/${member.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "preference-optin-posee-et-persistee",
      optInPatch.status === 200 &&
        optInPatch.json?.notifyContactRequests === true &&
        optInAfter.status === 200 &&
        optInAfter.json?.notifyContactRequests === true &&
        memberBefore.status === 200 &&
        memberBefore.json?.notifyContactRequests !== true,
      `patch=${optInPatch.status} value=${optInPatch.json?.notifyContactRequests}, relu=${optInAfter.json?.notifyContactRequests}, member=${memberBefore.json?.notifyContactRequests}`,
    );

    function destinatairesFromLog(recordId: string | undefined): {
      line: string;
      emails: string[];
    } {
      if (!recordId) return { line: "", emails: [] };
      const logLines = readFileSync(SERVER_LOG, "utf-8").split("\n");
      const line =
        logLines
          .filter(
            (item) =>
              item.includes("[contact][dry-run] notification") &&
              item.includes(`demande=${recordId}`),
          )
          .pop() ?? "";
      const match = line.match(/destinataires=([^ ]*)/);
      return { line, emails: match ? match[1].split(",") : [] };
    }

    // Notification 1 : owner sans preference (toujours notifie) + membre
    // opt-in notifie ; membre sans opt-in exclu.
    const notif1Email = `t4-notif1-${suffix}@example.test`;
    const notif1Post = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Visiteur T4a",
        senderEmail: notif1Email,
        subject: "Objet de la sonde",
        message: "Notification opt-in",
      },
    });
    await Bun.sleep(250);
    const notif1Record = (await listTeamContacts()).find(
      (item) => item.senderEmail === notif1Email,
    );
    const notif1 = destinatairesFromLog(notif1Record?.id);
    check(
      failures,
      "notification-owners-union-optin-dry-run",
      notif1Post.status === 303 &&
        !!notif1Record &&
        notif1.emails.includes(owner.email) &&
        notif1.emails.includes(optIn.email) &&
        !notif1.emails.includes(member.email),
      `post=${notif1Post.status}, record=${notif1Record?.id}, destinataires=[${notif1.emails.join(",")}], owner=${owner.email}, optin=${optIn.email}, member=${member.email}`,
    );

    // Notification 2 : owner aussi opt-in -> une seule adresse (dedoublonnee).
    const ownerPatch = await request(
      `/api/collections/users/records/${owner.id}`,
      {
        method: "PATCH",
        token: owner.token,
        json: { notifyContactRequests: true },
      },
    );
    const notif2Email = `t4-notif2-${suffix}@example.test`;
    const notif2Post = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Visiteur T4b",
        senderEmail: notif2Email,
        subject: "Objet de la sonde",
        message: "Notification dedoublonnee",
      },
    });
    await Bun.sleep(250);
    const notif2Record = (await listTeamContacts()).find(
      (item) => item.senderEmail === notif2Email,
    );
    const notif2 = destinatairesFromLog(notif2Record?.id);
    const ownerOccurrences = notif2.emails.filter(
      (email) => email === owner.email,
    ).length;
    check(
      failures,
      "notification-owner-optin-dedoublonne-une-personne",
      ownerPatch.status === 200 &&
        notif2Post.status === 303 &&
        !!notif2Record &&
        ownerOccurrences === 1 &&
        notif2.emails.includes(optIn.email) &&
        !notif2.emails.includes(member.email),
      `ownerPatch=${ownerPatch.status}, post=${notif2Post.status}, destinataires=[${notif2.emails.join(",")}], ownerOccurrences=${ownerOccurrences}`,
    );

    // Reponse dry-run : lecture prealable par un membre, refus anonyme (401)
    // et non-membre (403) sans ecriture, puis succes -> reply + answered.
    const replyDryEmail = `t4-reply-dry-${suffix}@example.test`;
    const replyDryRequest = await createAdminContact({
      team: teamA.id,
      senderName: "Visiteur Réponse",
      senderEmail: replyDryEmail,
      subject: "Objet de la sonde",
      message: "Puis-je avoir une réponse ?",
      status: "new",
      messages: [],
    });
    const markReadReply = await patchContact(
      replyDryRequest.id,
      { status: "read" },
      member.token,
    );
    const replyAnon = await request("/api/enka/contact-reply", {
      method: "POST",
      json: { requestId: replyDryRequest.id, body: "Réponse anonyme" },
    });
    const replyOther = await request("/api/enka/contact-reply", {
      method: "POST",
      token: other.token,
      json: { requestId: replyDryRequest.id, body: "Réponse tiers" },
    });
    const afterRefusedReply = await getContactRecord(replyDryRequest.id);
    check(
      failures,
      "contact-reply-401-anonyme-403-non-membre-sans-ecriture",
      markReadReply.status === 200 &&
        replyAnon.status === 401 &&
        replyOther.status === 403 &&
        afterRefusedReply.json?.status === "read" &&
        (parseMessages(afterRefusedReply.json?.messages) ?? []).length === 0,
      `markRead=${markReadReply.status}, anon=${replyAnon.status}, non-membre=${replyOther.status}, status=${afterRefusedReply.json?.status}, messages=${JSON.stringify(afterRefusedReply.json?.messages)}`,
    );

    const replyDry = await request("/api/enka/contact-reply", {
      method: "POST",
      token: member.token,
      json: {
        requestId: replyDryRequest.id,
        body: "  Merci pour votre message !\n\nNous répondons samedi.  ",
      },
    });
    const afterReplyDry = await getContactRecord(replyDryRequest.id);
    const dryMessages = (parseMessages(afterReplyDry.json?.messages) ??
      []) as Array<Record<string, unknown>>;
    const dryEntry = dryMessages[0];
    const dryReplyLog = readFileSync(SERVER_LOG, "utf-8")
      .split("\n")
      .find((line) =>
        line.includes(
          "[contact][dry-run] réponse demande=" + replyDryRequest.id,
        ),
      );
    check(
      failures,
      "contact-reply-dry-run-answered-reponse-ajoutee",
      replyDry.status === 200 &&
        replyDry.json?.ok === true &&
        afterReplyDry.json?.status === "answered" &&
        dryMessages.length === 1 &&
        dryEntry?.byName === "Probe member" &&
        dryEntry?.body ===
          "Merci pour votre message !\n\nNous répondons samedi." &&
        dryEntry?.emailOk === true &&
        typeof dryEntry?.at === "string" &&
        !isNaN(Date.parse(String(dryEntry?.at))) &&
        !!dryReplyLog &&
        dryReplyLog.includes(`destinataire=${replyDryEmail}`) &&
        dryReplyLog.includes("Re : votre demande à Cantine du Port Élégance"),
      `status=${replyDry.status}, ok=${replyDry.json?.ok}, record=${afterReplyDry.json?.status}, messages=${JSON.stringify(dryMessages)}, log=${JSON.stringify(dryReplyLog ?? "")}`,
    );

    const replyEmpty = await request("/api/enka/contact-reply", {
      method: "POST",
      token: member.token,
      json: { requestId: replyDryRequest.id, body: "   " },
    });
    const replyTooLong = await request("/api/enka/contact-reply", {
      method: "POST",
      token: member.token,
      json: { requestId: replyDryRequest.id, body: "x".repeat(2001) },
    });
    const replyNoId = await request("/api/enka/contact-reply", {
      method: "POST",
      token: member.token,
      json: { body: "Bonjour" },
    });
    const replyUnknown = await request("/api/enka/contact-reply", {
      method: "POST",
      token: member.token,
      json: { requestId: "req-inconnue", body: "Bonjour" },
    });
    const afterValidationReply = await getContactRecord(replyDryRequest.id);
    check(
      failures,
      "contact-reply-validation-400-404-sans-ecriture",
      [replyEmpty, replyTooLong, replyNoId].every(
        (res) => res.status === 400,
      ) &&
        replyUnknown.status === 404 &&
        afterValidationReply.json?.status === "answered" &&
        (parseMessages(afterValidationReply.json?.messages) ?? []).length === 1,
      `empty=${replyEmpty.status}, long=${replyTooLong.status}, sansId=${replyNoId.status}, inconnue=${replyUnknown.status}, messages=${(parseMessages(afterValidationReply.json?.messages) ?? []).length}`,
    );

    // Page absente pour l'equipe : erreur explicite, aucune ecriture.
    const teamNoPage = await createTeam(
      "Equipe Sans Page Contact",
      [owner.id],
      [owner.id, member.id],
    );
    const noPageContact = await createAdminContact({
      team: teamNoPage.id,
      senderName: "Visiteur Sans Page",
      senderEmail: `t4-nopage-${suffix}@example.test`,
      subject: "Objet de la sonde",
      message: "Bonjour",
      status: "new",
      messages: [],
    });
    const replyNoPage = await request("/api/enka/contact-reply", {
      method: "POST",
      token: member.token,
      json: { requestId: noPageContact.id, body: "Bonjour" },
    });
    const afterNoPageReply = await getContactRecord(noPageContact.id);
    check(
      failures,
      "contact-reply-page-absente-erreur-explicite-sans-ecriture",
      replyNoPage.status === 400 &&
        replyNoPage.text.includes("page publique") &&
        afterNoPageReply.json?.status === "new" &&
        (parseMessages(afterNoPageReply.json?.messages) ?? []).length === 0,
      `status=${replyNoPage.status}, body=${replyNoPage.text.slice(0, 140)}, record=${afterNoPageReply.json?.status}`,
    );

    if (pageA) {
      const hideRes = await patchPage(pageA.id, { published: false });
      const hiddenPublic = await request(`/cantines/${pageSlug}`);
      check(
        failures,
        "masquer-page-404",
        hideRes.status === 200 &&
          hideRes.json?.published === false &&
          hiddenPublic.status === 404 &&
          header(hiddenPublic, "cache-control") === "no-store" &&
          header(hiddenPublic, "x-robots-tag") === "noindex",
        `patch published=false -> ${hideRes.status}, page publique -> ${hiddenPublic.status}`,
      );
    }

    // --- 11d. Evenements publies -------------------------------------------
    const publicNow = new Date();
    const parisDayKey = (instant: Date): string => {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Paris",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(instant);
      const pick = (type: string) =>
        parts.find((part) => part.type === type)?.value ?? "";
      return `${pick("year")}-${pick("month")}-${pick("day")}`;
    };
    const addDays = (dayKey: string, delta: number): string => {
      const [year, month, day] = dayKey.split("-").map(Number);
      return new Date(Date.UTC(year!, month! - 1, day! + delta))
        .toISOString()
        .slice(0, 10);
    };
    const pbDay = (dayKey: string): string => `${dayKey} 00:00:00.000Z`;
    const parisToday = parisDayKey(publicNow);
    const utcToday = publicNow.toISOString().slice(0, 10);

    async function createAdminEvent(
      fields: Record<string, unknown>,
    ): Promise<Resp> {
      return request("/api/collections/events/records", {
        method: "POST",
        token: adminToken,
        json: fields,
      });
    }
    async function patchEvent(
      id: string,
      body: Record<string, unknown>,
      token: string = adminToken,
    ): Promise<Resp> {
      return request(`/api/collections/events/records/${id}`, {
        method: "PATCH",
        token,
        json: body,
      });
    }
    async function getEvent(id: string): Promise<Resp> {
      return request(`/api/collections/events/records/${id}`, {
        token: adminToken,
      });
    }
    function eventBlock(html: string, name: string): string {
      const idx = html.indexOf(name);
      if (idx === -1) return "";
      const start = html.lastIndexOf('<li class="event">', idx);
      const end = html.indexOf("</li>", idx);
      if (start === -1 || end === -1) return "";
      return html.slice(start, end + 5);
    }
    function parseSitemapLastmods(xml: string): Map<string, string> {
      const map = new Map<string, string>();
      for (const match of xml.matchAll(
        /<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?\s*<\/url>/g,
      )) {
        map.set(match[1]!, match[2] || "");
      }
      return map;
    }

    const eventsSchema = await request("/api/collections/events", {
      token: adminToken,
    });
    const eventFieldNames = ((eventsSchema.json?.fields ?? []) as any[]).map(
      (field) => field.name,
    );
    const eventUpdateRule = String(eventsSchema.json?.updateRule ?? "");
    check(
      failures,
      "schema-events-public-fields",
      eventsSchema.status === 200 &&
        eventFieldNames.includes("listedPublicly") &&
        eventFieldNames.includes("publicTeams") &&
        eventFieldNames.includes("publicDescription") &&
        eventFieldNames.includes("publicDateStart") &&
        eventFieldNames.includes("publicDateEnd") &&
        eventFieldNames.includes("publicLocation") &&
        eventUpdateRule.includes("teams.members ?~ @request.auth.id") &&
        eventUpdateRule.includes("guestUsers ~ @request.auth.id") &&
        eventUpdateRule.includes("createdBy = @request.auth.id"),
      `champs=${eventFieldNames.join(",")}, updateRule=${eventUpdateRule}`,
    );

    const teamPublicA = await createTeam(
      "Cantine Publique Alpha",
      [owner.id],
      [owner.id, member.id],
    );
    const teamPublicB = await createTeam(
      "Cantine Publique Beta",
      [owner.id],
      [owner.id],
    );
    const teamPublicDraft = await createTeam(
      "Cantine Publique Brouillon",
      [owner.id],
      [owner.id],
    );
    async function publishPublicPage(
      teamId: string,
      label: string,
      extra: Record<string, unknown> = {},
    ): Promise<Record<string, any>> {
      const created = await createPageRaw(
        {
          team: teamId,
          region: "centre-val-de-loire",
          contactEmail: `${label}@example.test`,
          summary: `Resume ${label}`,
          ...extra,
        },
        owner.token,
      );
      const page = createdRecord(created, `public-page-${label}`);
      if (!page) throw new Error(`page publique ${label} non creee`);
      const published = await patchPage(
        page.id,
        { published: true },
        owner.token,
      );
      if (published.status !== 200) {
        throw new Error(
          `publication page publique ${label} -> ${published.status} ${published.text.slice(0, 200)}`,
        );
      }
      return published.json as Record<string, any>;
    }
    const pagePublicA = await publishPublicPage(teamPublicA.id, "publicA", {
      name: "Cantine Publique Alpha",
      city: "Tours",
    });
    const pagePublicB = await publishPublicPage(teamPublicB.id, "publicB", {
      name: "Cantine Publique Beta",
      city: "Blois",
      contactFormEnabled: false,
    });
    const draftPageRes = await createPageRaw(
      {
        team: teamPublicDraft.id,
        name: "Cantine Publique Brouillon",
        city: "Orléans",
        region: "centre-val-de-loire",
        contactEmail: "publicdraft@example.test",
      },
      owner.token,
    );
    const pagePublicDraft = createdRecord(draftPageRes, "public-page-draft");
    const slugPublicA = String(pagePublicA.slug);
    const slugPublicB = String(pagePublicB.slug);
    const slugPublicDraft = String(pagePublicDraft?.slug ?? "");
    // Snapshots `publicTeams` : l'opt-in public est par equipe.
    const publicTeamA = {
      id: String(teamPublicA.id),
      name: String(teamPublicA.name),
    };
    const publicTeamB = {
      id: String(teamPublicB.id),
      name: String(teamPublicB.name),
    };
    const publicTeamDraft = {
      id: String(teamPublicDraft.id),
      name: String(teamPublicDraft.name),
    };

    const publicMainName = "Evenement Public Alpha";
    const publicMainDescription = "Description publique Alpha";
    const publicMainLocation = "Lieu public Alpha";
    const publicInternalDescription = "INTERNE-DESC-SECRET";
    const publicInternalLocation = "INTERNE-LOCATION-SECRET";
    const publicInternalDateStart = pbDay(addDays(parisToday, 40));
    const publicInternalDateEnd = pbDay(addDays(parisToday, 41));
    const publicMainStart = pbDay(addDays(parisToday, 3));
    const publicMainEnd = pbDay(addDays(parisToday, 5));
    const mainCreate = await createAdminEvent({
      name: publicMainName,
      description: publicInternalDescription,
      location: publicInternalLocation,
      dateStart: publicInternalDateStart,
      dateEnd: publicInternalDateEnd,
      status: "confirmed",
      teams: [teamPublicA.id],
      guestUsers: [],
      createdBy: member.id,
      minContrib: 7,
      contributors: [
        {
          id: "contrib-secret",
          email: "contrib-secret@example.test",
          name: "Contrib Secret",
          status: "accepted",
          invitedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      meals: [
        {
          id: "meal-secret",
          date: publicInternalDateStart,
          guests: 42,
          recipes: [
            {
              recipeUuid: "RECETTE-SECRET",
              plates: 5,
              typeR: "plat",
            },
          ],
        },
      ],
      listedPublicly: false,
      publicDescription: publicMainDescription,
      publicDateStart: publicMainStart,
      publicDateEnd: publicMainEnd,
      publicLocation: publicMainLocation,
    });
    const eventMain = createdRecord(mainCreate, "public-event-main");
    if (!eventMain) throw new Error("evenement public principal non cree");

    const outsiderTry = await patchEvent(
      eventMain.id,
      { publicTeams: [publicTeamA] },
      other.token,
    );
    const afterOutsider = await getEvent(eventMain.id);
    const addGuest = await patchEvent(
      eventMain.id,
      { guestUsers: [other.id] },
      adminToken,
    );
    const guestTry = await patchEvent(
      eventMain.id,
      { publicTeams: [publicTeamA] },
      other.token,
    );
    const afterGuest = await getEvent(eventMain.id);
    const ownerTry = await patchEvent(
      eventMain.id,
      { publicLocation: publicMainLocation },
      owner.token,
    );
    const creatorTry = await patchEvent(
      eventMain.id,
      { publicDescription: publicMainDescription },
      member.token,
    );
    check(
      failures,
      "event-bascule-acteurs-autorises-refus-hors-role",
      (outsiderTry.status === 404 || outsiderTry.status === 403) &&
        afterOutsider.json?.listedPublicly === false &&
        addGuest.status === 200 &&
        guestTry.status === 200 &&
        afterGuest.json?.listedPublicly === true &&
        ownerTry.status === 200 &&
        creatorTry.status === 200,
      `hors role -> ${outsiderTry.status} (listed=${afterOutsider.json?.listedPublicly}), invite=${addGuest.status}/${guestTry.status} (listed=${afterGuest.json?.listedPublicly}), membre equipe=${ownerTry.status}, createur=${creatorTry.status}`,
    );

    const noDateCreate = await createAdminEvent({
      name: "Evenement Sans Date Publique",
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDescription: "Essai sans date",
    });
    check(
      failures,
      "event-optin-sans-date-publique-refuse",
      noDateCreate.status === 400 &&
        noDateCreate.text.includes("date de début publique"),
      `http=${noDateCreate.status} body=${noDateCreate.text.slice(0, 160)}`,
    );

    const invertedCreate = await createAdminEvent({
      name: "Evenement Dates Inverses",
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDateStart: publicMainEnd,
      publicDateEnd: publicMainStart,
    });
    check(
      failures,
      "event-optin-dates-publiques-inverses-refusees",
      invertedCreate.status === 400 &&
        invertedCreate.text.includes("date de fin publique"),
      `http=${invertedCreate.status} body=${invertedCreate.text.slice(0, 160)}`,
    );

    const longDescCreate = await createAdminEvent({
      name: "Evenement Description Trop Longue",
      status: "confirmed",
      listedPublicly: false,
      publicDescription: "x".repeat(2001),
    });
    const longLocCreate = await createAdminEvent({
      name: "Evenement Lieu Trop Long",
      status: "confirmed",
      listedPublicly: false,
      publicLocation: "x".repeat(201),
    });
    check(
      failures,
      "event-bornes-textes-publics-refusees",
      longDescCreate.status === 400 && longLocCreate.status === 400,
      `description 2001 -> ${longDescCreate.status}, lieu 201 -> ${longLocCreate.status}`,
    );

    const unlistedCreate = await createAdminEvent({
      name: "Evenement Non Liste Sans Date",
      status: "confirmed",
      teams: [teamPublicA.id],
      listedPublicly: false,
      publicDescription: "Brouillon public non liste",
    });
    check(
      failures,
      "event-non-liste-sans-date-publique-accepte",
      (unlistedCreate.status === 200 || unlistedCreate.status === 201) &&
        unlistedCreate.json?.listedPublicly === false,
      `http=${unlistedCreate.status} listed=${unlistedCreate.json?.listedPublicly}`,
    );

    const validOptinCreate = await createAdminEvent({
      name: "Evenement Optin Valide Direct",
      status: "confirmed",
      teams: [teamPublicB.id],
      publicTeams: [publicTeamB],
      publicDateStart: publicMainStart,
      publicDateEnd: publicMainEnd,
      publicDescription: "Optin direct valide",
      publicLocation: "Lieu direct",
    });
    const eventValidOptin = createdRecord(
      validOptinCreate,
      "public-event-valid-optin",
    );
    check(
      failures,
      "event-optin-valide-accepte",
      !!eventValidOptin &&
        eventValidOptin.listedPublicly === true &&
        String(eventValidOptin.publicDateStart).startsWith(
          addDays(parisToday, 3),
        ),
      `http=${validOptinCreate.status} listed=${eventValidOptin?.listedPublicly}`,
    );

    const forcedNameRes = await createAdminEvent({
      name: "Evenement Nom Equipe Force",
      status: "confirmed",
      teams: [teamPublicDraft.id],
      publicTeams: [{ id: teamPublicDraft.id, name: "NOM FORGE CLIENT" }],
      publicDateStart: publicMainStart,
    });
    check(
      failures,
      "event-public-teams-nom-force-serveur",
      (forcedNameRes.status === 200 || forcedNameRes.status === 201) &&
        forcedNameRes.json?.publicTeams?.[0]?.id === teamPublicDraft.id &&
        forcedNameRes.json?.publicTeams?.[0]?.name === teamPublicDraft.name &&
        forcedNameRes.json?.listedPublicly === true,
      `http=${forcedNameRes.status} teams=${JSON.stringify(forcedNameRes.json?.publicTeams)} listed=${forcedNameRes.json?.listedPublicly}`,
    );

    const publicAPageRes = await request(`/cantines/${slugPublicA}`);
    const publicAHtml = publicAPageRes.text;
    const mainBlock = eventBlock(publicAHtml, publicMainName);
    check(
      failures,
      "page-evenement-publie-visible",
      publicAPageRes.status === 200 &&
        publicAHtml.includes(publicMainName) &&
        publicAHtml.includes(publicMainDescription) &&
        publicAHtml.includes(publicMainLocation) &&
        mainBlock.includes('class="event-dates"') &&
        !publicAHtml.includes("/event/"),
      `status=${publicAPageRes.status}, nom=${publicAHtml.includes(publicMainName)}, description=${publicAHtml.includes(publicMainDescription)}, lieu=${publicAHtml.includes(publicMainLocation)}, dates=${mainBlock.includes('class="event-dates"')}, lien evenement=${publicAHtml.includes("/event/")}`,
    );
    check(
      failures,
      "page-evenement-champs-prives-ne-fuitent-pas",
      !publicAHtml.includes(publicInternalDescription) &&
        !publicAHtml.includes(publicInternalLocation) &&
        !publicAHtml.includes("contrib-secret") &&
        !publicAHtml.includes("Contrib Secret") &&
        !publicAHtml.includes("meal-secret") &&
        !publicAHtml.includes("RECETTE-SECRET") &&
        !publicAHtml.includes(member.id) &&
        !publicAHtml.includes(other.id),
      `desc interne=${publicAHtml.includes(publicInternalDescription)}, lieu interne=${publicAHtml.includes(publicInternalLocation)}, contrib=${publicAHtml.includes("contrib-secret")}, recette=${publicAHtml.includes("RECETTE-SECRET")}, createur=${publicAHtml.includes(member.id)}, invite=${publicAHtml.includes(other.id)}`,
    );

    const internalMarker2 = "INTERNE-DESC-MODIFIE";
    const internalLoc2 = "INTERNE-LOCATION-MODIFIE";
    const internalDate2 = pbDay(addDays(parisToday, 55));
    const patchInternal = await patchEvent(eventMain.id, {
      description: internalMarker2,
      location: internalLoc2,
      dateStart: internalDate2,
      dateEnd: pbDay(addDays(parisToday, 56)),
    });
    const publicAAfterInternal = await request(`/cantines/${slugPublicA}`);
    check(
      failures,
      "page-evenement-interne-modifie-rendu-public-inchange",
      patchInternal.status === 200 &&
        publicAAfterInternal.text.includes(publicMainDescription) &&
        publicAAfterInternal.text.includes(publicMainLocation) &&
        !publicAAfterInternal.text.includes(internalMarker2) &&
        !publicAAfterInternal.text.includes(internalLoc2),
      `patch interne=${patchInternal.status}, desc publique=${publicAAfterInternal.text.includes(publicMainDescription)}, marqueur interne=${publicAAfterInternal.text.includes(internalMarker2)}`,
    );

    const publicDescV2 = "Description publique Alpha v2";
    const patchPublic = await patchEvent(
      eventMain.id,
      { publicDescription: publicDescV2 },
      member.token,
    );
    const afterPublicEvent = await getEvent(eventMain.id);
    const publicAAfterPublic = await request(`/cantines/${slugPublicA}`);
    check(
      failures,
      "event-champs-publics-ne-touchent-pas-interne",
      patchPublic.status === 200 &&
        afterPublicEvent.json?.publicDescription === publicDescV2 &&
        afterPublicEvent.json?.description === internalMarker2 &&
        afterPublicEvent.json?.location === internalLoc2 &&
        afterPublicEvent.json?.name === publicMainName &&
        String(afterPublicEvent.json?.dateStart) === internalDate2 &&
        publicAAfterPublic.text.includes(publicDescV2),
      `patch public=${patchPublic.status}, desc interne=${afterPublicEvent.json?.description}, lieu interne=${afterPublicEvent.json?.location}, date interne=${afterPublicEvent.json?.dateStart}, rendu v2=${publicAAfterPublic.text.includes(publicDescV2)}`,
    );

    const publicEmptyName = "Cantine sans texte public";
    const emptyEventRes = await createAdminEvent({
      name: publicEmptyName,
      description: "INTERNE-VIDE-DESC",
      location: "INTERNE-VIDE-LIEU",
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDateStart: pbDay(addDays(parisToday, 6)),
      publicDescription: "",
      publicLocation: "",
    });
    const eventEmpty = createdRecord(emptyEventRes, "public-event-empty");
    if (!eventEmpty) throw new Error("evenement public vide non cree");
    const publicAAfterEmpty = await request(`/cantines/${slugPublicA}`);
    const emptyBlock = eventBlock(publicAAfterEmpty.text, publicEmptyName);
    check(
      failures,
      "page-evenement-champ-public-vide-rien",
      emptyBlock.length > 0 &&
        emptyBlock.includes(publicEmptyName) &&
        emptyBlock.includes('class="event-dates"') &&
        !emptyBlock.includes('class="event-description"') &&
        !emptyBlock.includes('class="event-location"') &&
        !publicAAfterEmpty.text.includes("INTERNE-VIDE-DESC") &&
        !publicAAfterEmpty.text.includes("INTERNE-VIDE-LIEU"),
      `bloc=${emptyBlock.length}, dates=${emptyBlock.includes('class="event-dates"')}, desc=${emptyBlock.includes('class="event-description"')}, lieu=${emptyBlock.includes('class="event-location"')}, interne=${publicAAfterEmpty.text.includes("INTERNE-VIDE-DESC")}`,
    );

    const xssEventName = `<script>alert("evt-public")</script> & Cie Public`;
    const xssDesc = `<img src=x onerror=alert("desc-public")> Description XSS`;
    const xssLoc = `<b onmouseover=alert("loc-public")>Lieu XSS</b>`;
    const xssEventRes = await createAdminEvent({
      name: xssEventName,
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDateStart: pbDay(addDays(parisToday, 4)),
      publicDateEnd: pbDay(addDays(parisToday, 4)),
      publicDescription: xssDesc,
      publicLocation: xssLoc,
    });
    const eventXss = createdRecord(xssEventRes, "public-event-xss");
    if (!eventXss) throw new Error("evenement public xss non cree");
    const publicAXssRes = await request(`/cantines/${slugPublicA}`);
    const publicAXssHtml = publicAXssRes.text;
    const publicAXssScripts = publicAXssHtml.match(/<script\b/gi) ?? [];
    check(
      failures,
      "page-evenement-xss-echappe",
      publicAXssRes.status === 200 &&
        !publicAXssHtml.includes('<script>alert("evt-public")') &&
        !publicAXssHtml.includes('<img src=x onerror=alert("desc-public")>') &&
        !publicAXssHtml.includes('<b onmouseover=alert("loc-public")>') &&
        publicAXssHtml.includes("&lt;script&gt;") &&
        publicAXssHtml.includes("&lt;img") &&
        publicAXssHtml.includes("&lt;b onmouseover") &&
        publicAXssScripts.length === 1,
      `scripts=${publicAXssScripts.length}, script=${publicAXssHtml.includes("&lt;script&gt;")}, img=${publicAXssHtml.includes("&lt;img")}, b=${publicAXssHtml.includes("&lt;b onmouseover")}`,
    );

    const publicMultiName = "Cantine Publique Multi Equipes";
    const multiRes = await createAdminEvent({
      name: publicMultiName,
      status: "confirmed",
      teams: [teamPublicA.id, teamPublicB.id],
      publicTeams: [publicTeamA, publicTeamB],
      publicDateStart: pbDay(addDays(parisToday, 7)),
      publicDescription: "Description multi",
      publicLocation: "Lieu multi",
    });
    const eventMulti = createdRecord(multiRes, "public-event-multi");
    if (!eventMulti) throw new Error("evenement public multi non cree");
    const publicBBeforeUnpublishRes = await request(`/cantines/${slugPublicB}`);
    const publicAMultiRes = await request(`/cantines/${slugPublicA}`);
    check(
      failures,
      "page-evenement-multi-equipes-visible",
      publicBBeforeUnpublishRes.status === 200 &&
        publicBBeforeUnpublishRes.text.includes(publicMultiName) &&
        publicAMultiRes.text.includes(publicMultiName),
      `page B=${publicBBeforeUnpublishRes.status}/${publicBBeforeUnpublishRes.text.includes(publicMultiName)}, page A=${publicAMultiRes.text.includes(publicMultiName)}`,
    );

    const todayEventName = "Cantine Publique Aujourdhui";
    const yesterdayEventName = "Cantine Publique Veille";
    const endTodayEventName = "Cantine Publique Fin Jour J";
    const internalPastEventName = "Cantine Publique Interne Passe";
    const utcMidnightEventName = "Cantine Publique Minuit UTC";
    const eventTodayRes = await createAdminEvent({
      name: todayEventName,
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDateStart: pbDay(parisToday),
      publicDescription: "Aujourdhui public",
    });
    const eventToday = createdRecord(eventTodayRes, "public-event-today");
    const eventYesterdayRes = await createAdminEvent({
      name: yesterdayEventName,
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      dateStart: pbDay(addDays(parisToday, 30)),
      dateEnd: pbDay(addDays(parisToday, 31)),
      publicDateStart: pbDay(addDays(parisToday, -1)),
      publicDescription: "Hier public",
    });
    const eventYesterday = createdRecord(
      eventYesterdayRes,
      "public-event-yesterday",
    );
    const eventEndTodayRes = await createAdminEvent({
      name: endTodayEventName,
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDateStart: pbDay(addDays(parisToday, -3)),
      publicDateEnd: pbDay(parisToday),
      publicDescription: "Fin aujourdhui",
    });
    const eventEndToday = createdRecord(
      eventEndTodayRes,
      "public-event-end-today",
    );
    const eventInternalPastRes = await createAdminEvent({
      name: internalPastEventName,
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      dateStart: pbDay(addDays(parisToday, -5)),
      dateEnd: pbDay(addDays(parisToday, -4)),
      publicDateStart: pbDay(addDays(parisToday, 2)),
      publicDescription: "Interne passe public futur",
    });
    const eventInternalPast = createdRecord(
      eventInternalPastRes,
      "public-event-internal-past",
    );
    const eventUtcMidnightRes = await createAdminEvent({
      name: utcMidnightEventName,
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDateStart: pbDay(utcToday),
      publicDescription: "Minuit UTC",
    });
    const eventUtcMidnight = createdRecord(
      eventUtcMidnightRes,
      "public-event-utc-midnight",
    );
    if (
      !eventToday ||
      !eventYesterday ||
      !eventEndToday ||
      !eventInternalPast ||
      !eventUtcMidnight
    ) {
      throw new Error("evenements publics de bornes non crees");
    }
    const publicABoundaryRes = await request(`/cantines/${slugPublicA}`);
    const publicABoundaryHtml = publicABoundaryRes.text;
    check(
      failures,
      "page-evenement-date-publique-jour-meme-visible",
      publicABoundaryHtml.includes(todayEventName),
      `present=${publicABoundaryHtml.includes(todayEventName)}`,
    );
    check(
      failures,
      "page-evenement-date-publique-veille-absente",
      !publicABoundaryHtml.includes(yesterdayEventName),
      `present=${publicABoundaryHtml.includes(yesterdayEventName)} (interne futur, publique veille)`,
    );
    check(
      failures,
      "page-evenement-date-fin-publique-jour-meme-visible",
      publicABoundaryHtml.includes(endTodayEventName),
      `present=${publicABoundaryHtml.includes(endTodayEventName)}`,
    );
    check(
      failures,
      "page-evenement-interne-passe-publique-future-visible",
      publicABoundaryHtml.includes(internalPastEventName),
      `present=${publicABoundaryHtml.includes(internalPastEventName)}`,
    );
    const utcVisibleExpected = utcToday >= parisToday;
    check(
      failures,
      "page-evenement-borne-minuit-paris-utc",
      publicABoundaryHtml.includes(utcMidnightEventName) === utcVisibleExpected,
      `parisToday=${parisToday}, utcToday=${utcToday}, attendu=${utcVisibleExpected}, present=${publicABoundaryHtml.includes(utcMidnightEventName)}`,
    );

    // --- 11d-bis. Sitemap : lastmod = max des evenements publies visibles ---
    const visiblePublicAIds = [
      eventMain.id,
      eventEmpty.id,
      eventXss.id,
      eventMulti.id,
      eventToday.id,
      eventEndToday.id,
      eventInternalPast.id,
      ...(utcVisibleExpected ? [eventUtcMidnight.id] : []),
    ];
    async function expectedPublicALastmod(eventIds: string[]): Promise<{
      expectedIso: string;
      baseMax: number;
      eventsMax: number;
    }> {
      const pageRec = await request(
        `/api/collections/team_pages/records/${pagePublicA.id}`,
        { token: adminToken },
      );
      const teamRec = await request(
        `/api/collections/teams/records/${teamPublicA.id}`,
        { token: adminToken },
      );
      const baseMax = Math.max(
        Date.parse(String(pageRec.json?.updated ?? "").replace(" ", "T")),
        Date.parse(String(teamRec.json?.updated ?? "").replace(" ", "T")),
      );
      let eventsMax = 0;
      for (const id of eventIds) {
        const rec = await getEvent(id);
        if (rec.status === 200 && rec.json?.updated) {
          eventsMax = Math.max(
            eventsMax,
            Date.parse(String(rec.json.updated).replace(" ", "T")),
          );
        }
      }
      return {
        expectedIso: new Date(Math.max(baseMax, eventsMax)).toISOString(),
        baseMax,
        eventsMax,
      };
    }
    const sitemapPublicRes = await request("/sitemap.xml");
    const sitemapPublicMap = parseSitemapLastmods(sitemapPublicRes.text);
    const expectedPublicA = await expectedPublicALastmod(visiblePublicAIds);
    const entryPublicA = sitemapPublicMap.get(
      `${baseUrlEnv}/cantines/${slugPublicA}`,
    );
    check(
      failures,
      "sitemap-lastmod-inclut-evenements-publies",
      sitemapPublicRes.status === 200 &&
        entryPublicA === expectedPublicA.expectedIso &&
        expectedPublicA.eventsMax > expectedPublicA.baseMax,
      `sitemap=${entryPublicA}, attendu=${expectedPublicA.expectedIso}, eventsMax>base=${expectedPublicA.eventsMax > expectedPublicA.baseMax}, base=${expectedPublicA.baseMax}, events=${expectedPublicA.eventsMax}`,
    );

    const publicDescV3 = "Description publique Alpha v3";
    const patchV3 = await patchEvent(
      eventMain.id,
      { publicDescription: publicDescV3 },
      member.token,
    );
    const afterV3 = await getEvent(eventMain.id);
    const v3UpdatedIso = new Date(
      String(afterV3.json?.updated ?? "").replace(" ", "T"),
    ).toISOString();
    const sitemapAfterV3 = await request("/sitemap.xml");
    const entryAfterV3 = parseSitemapLastmods(sitemapAfterV3.text).get(
      `${baseUrlEnv}/cantines/${slugPublicA}`,
    );
    check(
      failures,
      "sitemap-lastmod-suit-evenement-publie",
      patchV3.status === 200 &&
        entryAfterV3 === v3UpdatedIso &&
        entryAfterV3 !== entryPublicA,
      `patch=${patchV3.status}, sitemap=${entryAfterV3}, evenement=${v3UpdatedIso}`,
    );

    const unlistMain = await patchEvent(
      eventMain.id,
      { publicTeams: [] },
      member.token,
    );
    const afterUnlistMain = await getEvent(eventMain.id);
    const unlistedUpdatedIso = new Date(
      String(afterUnlistMain.json?.updated ?? "").replace(" ", "T"),
    ).toISOString();
    const sitemapAfterUnlist = await request("/sitemap.xml");
    const entryAfterUnlist = parseSitemapLastmods(sitemapAfterUnlist.text).get(
      `${baseUrlEnv}/cantines/${slugPublicA}`,
    );
    const expectedAfterUnlist = await expectedPublicALastmod(
      visiblePublicAIds.filter((id) => id !== eventMain.id),
    );
    check(
      failures,
      "sitemap-lastmod-ignore-evenement-retire",
      unlistMain.status === 200 &&
        entryAfterUnlist === expectedAfterUnlist.expectedIso &&
        entryAfterUnlist !== unlistedUpdatedIso,
      `unlist=${unlistMain.status}, sitemap=${entryAfterUnlist}, attendu=${expectedAfterUnlist.expectedIso}, updated retire=${unlistedUpdatedIso}`,
    );

    // --- 11d-ter. Retraits : statut, decoche, equipe non publiee, multi ----
    const stateName = "Cantine Publique Etat";
    const stateRes = await createAdminEvent({
      name: stateName,
      status: "confirmed",
      teams: [teamPublicA.id],
      publicTeams: [publicTeamA],
      publicDateStart: pbDay(addDays(parisToday, 8)),
      publicDateEnd: pbDay(addDays(parisToday, 9)),
      publicDescription: "Description etat",
      publicLocation: "Lieu etat",
    });
    const eventState = createdRecord(stateRes, "public-event-state");
    if (!eventState) throw new Error("evenement public etat non cree");
    const stateVisibleBefore = (
      await request(`/cantines/${slugPublicA}`)
    ).text.includes(stateName);
    const cancelRes = await patchEvent(eventState.id, { status: "canceled" });
    const stateAfterCancel = (
      await request(`/cantines/${slugPublicA}`)
    ).text.includes(stateName);
    check(
      failures,
      "page-evenement-annule-absent",
      stateVisibleBefore && cancelRes.status === 200 && !stateAfterCancel,
      `avant=${stateVisibleBefore}, patch=${cancelRes.status}, apres=${stateAfterCancel}`,
    );
    const propRes = await patchEvent(eventState.id, { status: "proposition" });
    const stateAfterProp = (
      await request(`/cantines/${slugPublicA}`)
    ).text.includes(stateName);
    check(
      failures,
      "page-evenement-proposition-absente",
      propRes.status === 200 && !stateAfterProp,
      `patch=${propRes.status}, present=${stateAfterProp}`,
    );
    const archRes = await patchEvent(eventState.id, { status: "archive" });
    const stateAfterArch = (
      await request(`/cantines/${slugPublicA}`)
    ).text.includes(stateName);
    check(
      failures,
      "page-evenement-archive-absent",
      archRes.status === 200 && !stateAfterArch,
      `patch=${archRes.status}, present=${stateAfterArch}`,
    );
    const reconfirmRes = await patchEvent(eventState.id, {
      status: "confirmed",
    });
    const stateAfterReconfirm = (
      await request(`/cantines/${slugPublicA}`)
    ).text.includes(stateName);
    const unlistStateRes = await patchEvent(eventState.id, {
      publicTeams: [],
    });
    const stateAfterUnlist = (
      await request(`/cantines/${slugPublicA}`)
    ).text.includes(stateName);
    const afterUnlistEvent = await getEvent(eventState.id);
    check(
      failures,
      "page-evenement-decoche-retire",
      stateAfterReconfirm && unlistStateRes.status === 200 && !stateAfterUnlist,
      `reconfirme=${stateAfterReconfirm}, patch=${unlistStateRes.status}, apres decoche=${stateAfterUnlist}`,
    );
    check(
      failures,
      "event-decoche-conserve-champs-publics",
      afterUnlistEvent.json?.listedPublicly === false &&
        afterUnlistEvent.json?.publicDescription === "Description etat" &&
        afterUnlistEvent.json?.publicLocation === "Lieu etat" &&
        String(afterUnlistEvent.json?.publicDateStart || "").startsWith(
          addDays(parisToday, 8),
        ),
      `listed=${afterUnlistEvent.json?.listedPublicly}, desc=${afterUnlistEvent.json?.publicDescription}, lieu=${afterUnlistEvent.json?.publicLocation}, date=${afterUnlistEvent.json?.publicDateStart}`,
    );

    const draftEventName = "Cantine Publique Equipe Brouillon";
    const draftEventRes = await createAdminEvent({
      name: draftEventName,
      status: "confirmed",
      teams: [teamPublicDraft.id],
      publicTeams: [publicTeamDraft],
      publicDateStart: pbDay(addDays(parisToday, 10)),
    });
    const eventDraftTeam = createdRecord(
      draftEventRes,
      "public-event-draft-team",
    );
    if (!eventDraftTeam)
      throw new Error("evenement public equipe brouillon non cree");
    const draftPublicRes = await request(`/cantines/${slugPublicDraft}`);
    const publicAAfterDraftEvent = (await request(`/cantines/${slugPublicA}`))
      .text;
    check(
      failures,
      "page-evenement-equipe-non-publiee-absent",
      draftPublicRes.status === 404 &&
        !draftPublicRes.text.includes(draftEventName) &&
        !publicAAfterDraftEvent.includes(draftEventName),
      `page brouillon=${draftPublicRes.status}, present page A=${publicAAfterDraftEvent.includes(draftEventName)}`,
    );

    const publicBBeforeUnpublish = publicBBeforeUnpublishRes.text;
    const unpublishB = await patchPage(
      pagePublicB.id,
      { published: false },
      owner.token,
    );
    const publicBAfterUnpublish = await request(`/cantines/${slugPublicB}`);
    const publicAAfterUnpublishB = await request(`/cantines/${slugPublicA}`);
    check(
      failures,
      "page-evenement-multi-reste-sur-page-publiee",
      unpublishB.status === 200 &&
        publicBBeforeUnpublish.includes(publicMultiName) &&
        publicBAfterUnpublish.status === 404 &&
        publicAAfterUnpublishB.text.includes(publicMultiName),
      `unpublish B=${unpublishB.status}, page B=${publicBAfterUnpublish.status}, reste page A=${publicAAfterUnpublishB.text.includes(publicMultiName)}`,
    );
    const unpublishA = await patchPage(
      pagePublicA.id,
      { published: false },
      owner.token,
    );
    const publicAAfterUnpublish = await request(`/cantines/${slugPublicA}`);
    const unrelatedPageRes = pageOther
      ? await request(`/cantines/${pageOther.slug}`)
      : null;
    check(
      failures,
      "page-evenement-sans-page-publiee-nulle-part",
      unpublishA.status === 200 &&
        publicAAfterUnpublish.status === 404 &&
        !!unrelatedPageRes &&
        unrelatedPageRes.status === 200 &&
        !unrelatedPageRes.text.includes(publicMultiName),
      `unpublish A=${unpublishA.status}, page A=${publicAAfterUnpublish.status}, autre page=${unrelatedPageRes?.status}, present ailleurs=${unrelatedPageRes?.text.includes(publicMultiName)}`,
    );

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

    // --- 13. Purge, echec ferme vars env, rate-limit ------------------------
    if (pageA) {
      const republish = await patchPage(
        pageA.id,
        { published: true },
        owner.token,
      );
      if (republish.status !== 200) {
        throw new Error(
          `re-publish pageA -> ${republish.status} ${republish.text.slice(0, 200)}`,
        );
      }
    }
    const purgeOld = await createAdminContact({
      team: teamA.id,
      senderName: "Ancienne demande",
      senderEmail: "purge-old@example.test",
      subject: "Objet de la sonde",
      message: "PURGE_OLD",
      status: "new",
      messages: [],
    });
    const purgeRecent = await createAdminContact({
      team: teamA.id,
      senderName: "Demande recente",
      senderEmail: "purge-recent@example.test",
      subject: "Objet de la sonde",
      message: "PURGE_RECENT",
      status: "new",
      messages: [],
    });

    await stopPb(running);
    // Copie jetable : backdate la demande ancienne (13 mois) et ecrit les
    // regles de rate-limit `/cantines` et `/cantines/` (audience @guest) dans
    // `_params` AVANT de mesurer (la base locale n'a pas ces regles).
    {
      const db = new Database(join(dirs.dataDir, "data.db"));
      try {
        db.exec("PRAGMA busy_timeout = 5000");
        const oldDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000)
          .toISOString()
          .replace("T", " ");
        db.query(
          "update team_contact_requests set updated = ? where id = ?",
        ).run(oldDate, purgeOld.id);
        const row = db
          .query("select value from _params where id = 'settings'")
          .get() as { value: Uint8Array } | null;
        if (!row) throw new Error("_params settings introuvables sur la copie");
        const settings = JSON.parse(Buffer.from(row.value).toString("utf8"));
        settings.rateLimits.rules.push(
          {
            label: "/cantines",
            audience: "@guest",
            duration: 10,
            maxRequests: 20,
          },
          {
            label: "/cantines/",
            audience: "@guest",
            duration: 10,
            maxRequests: 20,
          },
        );
        db.query("update _params set value = ? where id = 'settings'").run(
          new Uint8Array(Buffer.from(JSON.stringify(settings), "utf8")),
        );
      } finally {
        db.close();
      }
    }

    // --- 13a. ENKA_BASE_URL absente ----------------------------------------
    running = startPb(dirs, { base: true });
    await waitForHealth(running);
    const noBaseDirectory = await request("/cantines");
    const noBasePage = await request(`/cantines/${pageSlug}`);
    const noBaseSitemap = await request("/sitemap.xml");
    const noBaseNotFound = await request("/cantines/foo/bar");
    const noBaseMerci = await request(merciPath);
    const noBaseErrorPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Camille",
        senderEmail: "pas-un-email",
        subject: "Objet de la sonde",
        message: "",
      },
    });
    const baseMissingValidEmail = `base-absente-${suffix}@example.test`;
    const noBaseValidPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Sans Base",
        senderEmail: baseMissingValidEmail,
        subject: "Objet de la sonde",
        message: "Demande sans base",
      },
    });
    const noBaseRecord = (await listTeamContacts()).find(
      (item) => item.senderEmail === baseMissingValidEmail,
    );
    await Bun.sleep(200);
    const logNoBase = readFileSync(SERVER_LOG, "utf-8");
    check(
      failures,
      "echec-ferme-env-base-absente-500",
      noBaseDirectory.status === 500 &&
        noBasePage.status === 500 &&
        noBaseSitemap.status === 500 &&
        noBaseNotFound.status === 404 &&
        noBaseMerci.status === 200 &&
        noBaseErrorPost.status === 200 &&
        header(noBaseErrorPost, "cache-control") === "no-store",
      `/cantines=${noBaseDirectory.status}, page=${noBasePage.status}, sitemap=${noBaseSitemap.status}, 404=${noBaseNotFound.status}, merci=${noBaseMerci.status}, erreurs POST=${noBaseErrorPost.status}`,
    );
    check(
      failures,
      "base-absente-post-valide-303-notification-sautee",
      noBaseValidPost.status === 303 &&
        header(noBaseValidPost, "location") === `/cantines/${pageSlug}/merci` &&
        !!noBaseRecord &&
        noBaseRecord.status === "new" &&
        !!noBaseRecord.id &&
        logNoBase.includes(
          `notification sautée: ENKA_BASE_URL manquante (demande ${noBaseRecord.id})`,
        ),
      `status=${noBaseValidPost.status}, location=${header(noBaseValidPost, "location")}, record=${noBaseRecord?.id}, logSkip=${logNoBase.includes(`notification sautée: ENKA_BASE_URL manquante (demande ${noBaseRecord?.id})`)}`,
    );

    // --- 13b. ENKA_PUBLIC_CONTACT_EMAIL absente ----------------------------
    await stopPb(running);
    running = startPb(dirs, { contact: true });
    await waitForHealth(running);
    const noContactDirectory = await request("/cantines");
    const noContactPage = await request(`/cantines/${pageSlug}`);
    const noContactNotFound = await request("/cantines/foo/bar");
    const noContactSitemap = await request("/sitemap.xml");
    const noContactMerci = await request(merciPath);
    const noContactErrorPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Camille",
        senderEmail: "pas-un-email",
        subject: "Objet de la sonde",
        message: "Bonjour",
      },
    });
    const contactMissingValidEmail = `contact-absente-${suffix}@example.test`;
    const noContactValidPost = await request(contactPath, {
      method: "POST",
      form: {
        senderName: "Sans Contact",
        senderEmail: contactMissingValidEmail,
        subject: "Objet de la sonde",
        message: "Demande sans email association",
      },
    });
    const noContactRecord = (await listTeamContacts()).find(
      (item) => item.senderEmail === contactMissingValidEmail,
    );
    check(
      failures,
      "echec-ferme-env-contact-absente-500",
      noContactDirectory.status === 500 &&
        noContactPage.status === 500 &&
        noContactNotFound.status === 500 &&
        noContactSitemap.status === 200 &&
        noContactMerci.status === 500 &&
        noContactErrorPost.status === 500,
      `/cantines=${noContactDirectory.status}, page=${noContactPage.status}, 404=${noContactNotFound.status}, sitemap=${noContactSitemap.status} (sitemap non concerne), merci=${noContactMerci.status}, erreurs POST=${noContactErrorPost.status}`,
    );
    check(
      failures,
      "contact-absente-post-valide-303-malgre-tout",
      noContactValidPost.status === 303 &&
        header(noContactValidPost, "location") ===
          `/cantines/${pageSlug}/merci` &&
        !!noContactRecord &&
        noContactRecord.status === "new",
      `status=${noContactValidPost.status}, location=${header(noContactValidPost, "location")}, record=${noContactRecord?.id}`,
    );
    const serverLog = readFileSync(SERVER_LOG, "utf-8");
    check(
      failures,
      "echec-ferme-log",
      serverLog.includes("ENKA_BASE_URL") &&
        serverLog.includes("ENKA_PUBLIC_CONTACT_EMAIL"),
      "logs serveur contiennent les manques ENKA_BASE_URL / ENKA_PUBLIC_CONTACT_EMAIL",
    );

    // --- 13c. Purge > 12 mois et rate-limit (config copie jetable) ---------
    await stopPb(running);
    running = startPb(dirs);
    await waitForHealth(running);
    const purgeTrigger = await request(
      "/api/crons/purge_team_contact_requests",
      { method: "POST", token: adminToken },
    );
    await Bun.sleep(400);
    const purgeOldAfter = await request(
      `/api/collections/team_contact_requests/records/${purgeOld.id}`,
      { token: adminToken },
    );
    const purgeRecentAfter = await request(
      `/api/collections/team_contact_requests/records/${purgeRecent.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "purge-plus-12-mois-supprime-conserve-recent",
      (purgeTrigger.status === 204 || purgeTrigger.status === 200) &&
        purgeOldAfter.status === 404 &&
        purgeRecentAfter.status === 200,
      `trigger=${purgeTrigger.status}, ancienne=${purgeOldAfter.status}, recente=${purgeRecentAfter.status}`,
    );

    const rateStatusesDirectory: number[] = [];
    let first429Directory: Resp | null = null;
    for (let i = 0; i < 25; i++) {
      const res = await request("/cantines");
      rateStatusesDirectory.push(res.status);
      if (res.status === 429 && !first429Directory) first429Directory = res;
    }
    const rateStatusesPage: number[] = [];
    let first429Page: Resp | null = null;
    for (let i = 0; i < 25; i++) {
      const res = await request(`/cantines/${pageSlug}`);
      rateStatusesPage.push(res.status);
      if (res.status === 429 && !first429Page) first429Page = res;
    }
    const sitemapAfterLimit = await request("/sitemap.xml");
    const first429DirectoryCache = first429Directory
      ? header(first429Directory, "cache-control")
      : "";
    const first429DirectoryRobots = first429Directory
      ? header(first429Directory, "x-robots-tag")
      : "";
    check(
      failures,
      "rate-limit-cantines-429-non-cache",
      rateStatusesDirectory.includes(429) &&
        rateStatusesDirectory[0] === 200 &&
        !!first429Directory &&
        !first429DirectoryCache.includes("public") &&
        !first429DirectoryCache.includes("s-maxage"),
      `statuts=${rateStatusesDirectory.join(",")}, cache429=${JSON.stringify(first429DirectoryCache)}, x-robots429=${JSON.stringify(first429DirectoryRobots)}`,
    );
    check(
      failures,
      "rate-limit-route-page-429",
      rateStatusesPage.includes(429),
      `statuts=${rateStatusesPage.join(",")}, cache429=${JSON.stringify(first429Page ? header(first429Page, "cache-control") : "")}`,
    );
    check(
      failures,
      "rate-limit-sitemap-hors-label",
      sitemapAfterLimit.status === 200,
      `sitemap -> ${sitemapAfterLimit.status}`,
    );

    // --- 14. Sonde transactionnelle et Reply-To SMTP reel -------------------
    const updateSettings = (mutator: (settings: any) => void) => {
      const db = new Database(join(dirs.dataDir, "data.db"));
      try {
        db.exec("PRAGMA busy_timeout = 5000");
        const row = db
          .query("select value from _params where id = 'settings'")
          .get() as { value: Uint8Array } | null;
        if (!row) {
          throw new Error("_params settings introuvables sur la copie");
        }
        const settings = JSON.parse(Buffer.from(row.value).toString("utf8"));
        mutator(settings);
        db.query("update _params set value = ? where id = 'settings'").run(
          new Uint8Array(Buffer.from(JSON.stringify(settings), "utf8")),
        );
      } finally {
        db.close();
      }
    };

    // 14a. Echec SMTP dans la transaction : port ferme -> aucune ecriture.
    await stopPb(running);
    updateSettings((settings) => {
      settings.smtp.enabled = true;
      settings.smtp.host = "127.0.0.1";
      settings.smtp.port = SMTP_FAIL_PORT;
      settings.smtp.tls = false;
      settings.smtp.authMethod = "";
      settings.smtp.username = "";
      settings.smtp.password = "";
    });
    running = startPb(dirs, { disableDryRun: true });
    await waitForHealth(running);
    const failMailRequest = await createAdminContact({
      team: teamA.id,
      senderName: "Visiteur Échec SMTP",
      senderEmail: `t4-smtp-fail-${suffix}@example.test`,
      subject: "Objet de la sonde",
      message: "Réponse en échec",
      status: "new",
      messages: [],
    });
    const failedReply = await request("/api/enka/contact-reply", {
      method: "POST",
      token: member.token,
      json: {
        requestId: failMailRequest.id,
        body: "Réponse qui ne doit pas être écrite",
      },
    });
    const afterFailedReply = await getContactRecord(failMailRequest.id);
    check(
      failures,
      "contact-reply-echec-smtp-sans-ecriture",
      failedReply.status >= 500 &&
        afterFailedReply.json?.status === "new" &&
        (parseMessages(afterFailedReply.json?.messages) ?? []).length === 0,
      `http=${failedReply.status}, body=${failedReply.text.slice(0, 120)}, record=${afterFailedReply.json?.status}, messages=${JSON.stringify(afterFailedReply.json?.messages)}`,
    );

    // 14b. SMTP reel via smtp-sink : envoi reussi -> reply + answered et
    // en-tete Reply-To transmis jusqu'au relais.
    await stopPb(running);
    updateSettings((settings) => {
      settings.smtp.port = SINK_PORT;
    });
    mkdirSync("/tmp/opencode", { recursive: true });
    const sinkProc = Bun.spawn(
      ["bun", join(SCRIPTS_DIR, "smtp-sink.mjs"), String(SINK_PORT)],
      { stdout: "ignore", stderr: "ignore" },
    );
    try {
      await Bun.sleep(500);
      const sinkBefore = existsSync(SINK_LOG)
        ? readFileSync(SINK_LOG, "utf-8")
        : "";
      running = startPb(dirs, { disableDryRun: true });
      await waitForHealth(running);
      const realMailEmail = `t4-smtp-real-${suffix}@example.test`;
      const realMailRequest = await createAdminContact({
        team: teamA.id,
        senderName: "Visiteur SMTP Réel",
        senderEmail: realMailEmail,
        subject: "Objet de la sonde",
        message: "Réponse réelle",
        status: "new",
        messages: [],
      });
      const realReply = await request("/api/enka/contact-reply", {
        method: "POST",
        token: member.token,
        json: {
          requestId: realMailRequest.id,
          body: "Réponse envoyée par SMTP réel",
        },
      });
      const afterRealReply = await getContactRecord(realMailRequest.id);
      await Bun.sleep(400);
      const sinkAfter = existsSync(SINK_LOG)
        ? readFileSync(SINK_LOG, "utf-8")
        : "";
      const sinkDelta = sinkAfter.slice(sinkBefore.length);
      const sinkMessages = sinkDelta
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean) as Array<Record<string, any>>;
      const replyMessage = sinkMessages.find((message) =>
        String(message?.headers?.to ?? "").includes(realMailEmail),
      );
      const replyToHeader = replyMessage?.headers?.replyTo ?? null;
      const realMessages = (parseMessages(afterRealReply.json?.messages) ??
        []) as Array<Record<string, unknown>>;
      check(
        failures,
        "contact-reply-smtp-reel-answered-et-reply-to",
        realReply.status === 200 &&
          realReply.json?.ok === true &&
          afterRealReply.json?.status === "answered" &&
          realMessages.length === 1 &&
          realMessages[0]?.emailOk === true &&
          !!replyMessage &&
          replyToHeader === "equipe-a@example.test",
        `http=${realReply.status}, record=${afterRealReply.json?.status}, messages=${JSON.stringify(realMessages)}, messages=${sinkMessages.length}, to=${replyMessage?.headers?.to}, replyTo=${JSON.stringify(replyToHeader)}`,
      );
    } finally {
      try {
        sinkProc.kill();
      } catch {
        // deja arrete
      }
      await sinkProc.exited.catch(() => {});
    }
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
      ? "VERDICT global: ok — pages, annuaire, filtre, sitemap, 404, hooks, regles, cascade, contact, reponse, notification, purge, rate-limit, echec ferme, evenements publies"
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
