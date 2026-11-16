/**
 * Probe — suppression de compte (lot 1, socle serveur) contre une instance PB
 * jetable.
 *
 * Vérifie le branchement runtime, pas seulement la décision pure :
 *   1. avis anonymisé (createdBy vidé, authorName et recipe_stats intacts,
 *      modération de l'auteur de la recette toujours possible) ;
 *   2. un client normal ne peut ni créer un avis sans createdBy, ni réécrire
 *      un avis anonyme ;
 *   3. prêt actif (responsable OU emprunteur) → DELETE 400, message nommant le
 *      prêt, rien de supprimé ;
 *   4. dernier owner sans successeur → 400 ; après désignation, DELETE passe ;
 *   5. seul membre d'une équipe → équipe supprimée avec sa cascade ;
 *   6. records re-sauvés : `updated` bumpé, `team_left` reçu par le client
 *      connecté (SSE `user_<id>`) ;
 *   7. second passage sans effet ni erreur (DELETE rejoué → 404 ; les records
 *      des autres comptes ne bougent pas) ;
 *   8. suppression d'un événement fonctionnelle (plus de requête sur
 *      `notifications`).
 * En plus : scrub des snapshots `events` (guestUsers, contributors) et route
 * d'audit `GET /api/enka/account-deletion-audit`.
 *
 * SÉCURITÉ DES DONNÉES : la sonde crée et supprime des comptes, équipes,
 * prêts et avis, puis nettoie. Elle REFUSE toute cible qui n'est pas locale
 * (hôte hors loopback) ou qui vise le port 8090 (base dev). Copier `pb_data`
 * **et `pb_hooks`** dans un répertoire jetable — PB résout les hooks relatifs
 * au data dir (`<dir>/../pb_hooks`) : sans cette copie, le serveur démarre
 * sans aucun hook et la sonde échoue en masse (mesuré 16-11) — et démarrer
 * une instance sur un autre port :
 *
 *   cp -r pocketbase/pb_data /tmp/orchestrate/pb-acct/pb_data
 *   cp -r pocketbase/pb_hooks /tmp/orchestrate/pb-acct/pb_hooks
 *   pocketbase/pocketbase serve --dir=/tmp/orchestrate/pb-acct/pb_data \
 *     --http=127.0.0.1:8091
 *   PB_PROBE_URL=http://127.0.0.1:8091 \
 *     bun run scripts_dev/probe-account-deletion.ts
 *
 * Credentials : `scripts_dev/.env.local` (jamais en dur).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTS_DIR = import.meta.dir;
const ENV_FILE = join(SCRIPTS_DIR, ".env.local");
const TIMEOUT_MS = 8000;
const SSE_TIMEOUT_MS = 6000;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const PASSWORD = "probe-acct-deletion-1";

interface Env {
  base: string;
  adminEmail: string;
  adminPassword: string;
}

function loadCredentials(): Omit<Env, "base"> {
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
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    console.error(`Invalid URL: ${base}`);
    process.exit(1);
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    console.error(
      `Refusing non-local host "${parsed.hostname}". Run against a disposable local copy of pb_data.`,
    );
    process.exit(1);
  }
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

/** Abonnement SSE au topic custom `user_<id>` (team_left / team_joined).
 *
 * Protocole PocketBase (celui du SDK JS) : GET `/api/realtime` ouvre le flux
 * SSE, le premier événement `PB_CONNECT` porte le `clientId` dans son `id`,
 * puis POST `/api/realtime` déclare les souscriptions sur ce client. */
async function openRealtime(
  base: string,
  token: string,
  topics: string[],
): Promise<{
  waitFor: (needle: string, timeoutMs: number) => Promise<boolean>;
  debugBuffer: () => string;
  close: () => void;
}> {
  const controller = new AbortController();
  const res = await fetch(`${base}/api/realtime`, {
    method: "GET",
    headers: {
      Accept: "text/event-stream",
      Authorization: token,
    },
    signal: controller.signal,
  });
  if (res.status !== 200 || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `realtime connect failed (${res.status}): ${detail.slice(0, 300)}`,
    );
  }

  let buffer = "";
  let closed = false;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
    } catch {
      // abort attendu à la fermeture
    } finally {
      closed = true;
    }
  })();

  const waitFor = async (needle: string, timeoutMs: number) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (buffer.includes(needle)) return true;
      if (closed) return false;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return buffer.includes(needle);
  };

  if (!(await waitFor("PB_CONNECT", SSE_TIMEOUT_MS))) {
    controller.abort();
    throw new Error("PB_CONNECT absent du flux realtime");
  }
  const clientId = buffer.match(/id:\s*([A-Za-z0-9]+)/)?.[1];
  if (!clientId) {
    controller.abort();
    throw new Error("clientId absent de PB_CONNECT");
  }

  const subscribe = await fetch(`${base}/api/realtime`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: token,
    },
    body: JSON.stringify({ clientId, subscriptions: topics }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (subscribe.status !== 204 && subscribe.status !== 200) {
    controller.abort();
    const detail = await subscribe.text().catch(() => "");
    throw new Error(
      `realtime subscribe failed (${subscribe.status}): ${detail.slice(0, 300)}`,
    );
  }

  return {
    waitFor,
    debugBuffer: () => buffer.slice(-800),
    close() {
      controller.abort();
    },
  };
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
  console.log(
    `# Account deletion probe against ${env.base} (suffix ${suffix})`,
  );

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

  const created = {
    users: [] as string[],
    teams: [] as string[],
    events: [] as string[],
    materiel: [] as string[],
    loans: [] as string[],
    recipes: [] as string[],
    reviews: [] as string[],
    purchases: [] as string[],
  };

  async function createRecord(
    collection: string,
    body: Record<string, unknown>,
    track?: { list: string[] },
    token = adminToken,
  ): Promise<Record<string, any> | null> {
    const res = await pbFetch(
      env.base,
      `/api/collections/${collection}/records`,
      { method: "POST", token, body },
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

  async function createUser(
    slug: string,
    name: string,
  ): Promise<string | null> {
    const record = await createRecord(
      "users",
      {
        email: `probe-acct-${suffix}-${slug}@example.test`,
        password: PASSWORD,
        passwordConfirm: PASSWORD,
        name,
        verified: true,
      },
      { list: created.users },
    );
    return record ? (record.id as string) : null;
  }

  async function tokenFor(email: string): Promise<string | null> {
    const res = await pbFetch(
      env.base,
      "/api/collections/users/auth-with-password",
      { method: "POST", body: { identity: email, password: PASSWORD } },
    );
    return res.status === 200 ? (res.json.token as string) : null;
  }

  const email = (slug: string) => `probe-acct-${suffix}-${slug}@example.test`;

  let sse: { close: () => void } | null = null;

  try {
    // --- Fixtures : comptes ------------------------------------------------
    const authorId = await createUser("author", "Probe Auteur");
    const memberId = await createUser("member", "Probe Membre");
    const victimReviewsId = await createUser("victim-reviews", "Probe Avis");
    const victimLoanId = await createUser("victim-loan", "Probe Prêt");
    const victimSuccessorId = await createUser(
      "victim-successor",
      "Probe Owner",
    );
    const victimSoloId = await createUser("victim-solo", "Probe Solo");
    const victimPlainId = await createUser("victim-plain", "Probe Sans Trace");
    if (
      !authorId ||
      !memberId ||
      !victimReviewsId ||
      !victimLoanId ||
      !victimSuccessorId ||
      !victimSoloId ||
      !victimPlainId
    ) {
      throw new Error("fixture users incomplete");
    }

    const memberToken = await tokenFor(email("member"));
    const authorToken = await tokenFor(email("author"));
    if (!memberToken || !authorToken) {
      throw new Error("fixture auth failed");
    }

    // --- Fixtures : recettes et avis --------------------------------------
    const recipe1 = await createRecord(
      "recipes",
      { title: `Probe recette A ${suffix}`, createdBy: authorId },
      { list: created.recipes },
    );
    const recipe2 = await createRecord(
      "recipes",
      { title: `Probe recette B ${suffix}`, createdBy: authorId },
      { list: created.recipes },
    );
    if (!recipe1 || !recipe2) throw new Error("fixture recipes incomplete");

    const review1 = await createRecord(
      "recipe_reviews",
      {
        recipe: recipe1.id,
        createdBy: victimReviewsId,
        rating: 4,
        comment: "Avis de la probe A",
      },
      { list: created.reviews },
    );
    const review2 = await createRecord(
      "recipe_reviews",
      {
        recipe: recipe2.id,
        createdBy: victimReviewsId,
        rating: 3,
        comment: "Avis de la probe B",
      },
      { list: created.reviews },
    );
    if (!review1 || !review2) throw new Error("fixture reviews incomplete");

    // --- Fixtures : événements -------------------------------------------
    const eventLoan = await createRecord(
      "events",
      {
        name: `Probe emprunt ${suffix}`,
        status: "confirmed",
        createdBy: victimLoanId,
      },
      { list: created.events },
    );
    const eventScrub = await createRecord(
      "events",
      {
        name: `Probe scrub ${suffix}`,
        status: "confirmed",
        createdBy: authorId,
        guestUsers: [victimReviewsId],
        contributors: [
          { id: victimReviewsId, status: "invited", name: "Probe Avis" },
          {
            id: `pending${suffix}`,
            email: `pending-${suffix}@example.test`,
            status: "invited",
          },
        ],
      },
      { list: created.events },
    );
    const eventDelete = await createRecord(
      "events",
      {
        name: `Probe suppression ${suffix}`,
        status: "proposition",
        createdBy: authorId,
      },
      { list: created.events },
    );
    if (!eventLoan || !eventScrub || !eventDelete) {
      throw new Error("fixture events incomplete");
    }

    const purchase = await createRecord(
      "purchases",
      {
        eventId: eventDelete.id,
        unit: "u",
        quantity: 1,
        who: "Probe",
        createdBy: authorId,
      },
      { list: created.purchases },
    );
    if (!purchase) throw new Error("fixture purchase incomplete");

    // --- Fixtures : matériel, prêt actif, équipes -------------------------
    const materiel = await createRecord(
      "materiel",
      {
        name: `Probe matériel ${suffix}`,
        type: "other",
        quantity: 1,
        ownerUser: victimLoanId,
        createdBy: victimLoanId,
      },
      { list: created.materiel },
    );
    if (!materiel) throw new Error("fixture materiel incomplete");

    const activeLoan = await createRecord(
      "materiel_loan",
      {
        eventId: eventLoan.id,
        status: "asked",
        // Cas hérité : seul `responsibleId` porte le compte.
        responsibleId: victimLoanId,
        borrowerUser: "",
        eventName: `Probe emprunt ${suffix}`,
        createdBy: victimLoanId,
        materiels: [
          {
            materielId: materiel.id,
            materielName: materiel.name,
            quantity: 1,
          },
        ],
      },
      { list: created.loans },
    );
    if (!activeLoan) throw new Error("fixture loan incomplete");

    const teamBlock = await createRecord(
      "teams",
      {
        name: `Probe équipe prêt ${suffix}`,
        owners: [victimLoanId, memberId],
        members: [victimLoanId, memberId],
      },
      { list: created.teams },
    );
    const teamSuccessor = await createRecord(
      "teams",
      {
        name: `Probe équipe successeur ${suffix}`,
        owners: [victimSuccessorId],
        members: [victimSuccessorId, memberId],
      },
      { list: created.teams },
    );
    const teamSolo = await createRecord(
      "teams",
      {
        name: `Probe équipe solo ${suffix}`,
        owners: [victimSoloId],
        members: [victimSoloId],
      },
      { list: created.teams },
    );
    if (!teamBlock || !teamSuccessor || !teamSolo) {
      throw new Error("fixture teams incomplete");
    }

    // --- Fixtures : join-event --------------------------------------------
    // Étape 4 : l'entrée créée au join ne porte plus d'email (l'email n'est
    // qu'un identifiant d'invitation en attente). Une invitation en attente
    // posee par inviteParticipants garde le sien, on la simule ici.
    const eventJoin = await createRecord(
      "events",
      {
        name: `Probe join ${suffix}`,
        status: "confirmed",
        createdBy: authorId,
        contributors: [
          {
            id: `pending-${suffix}`,
            email: `pending-${suffix}@example.test`,
            status: "invited",
          },
        ],
      },
      { list: created.events },
    );
    const joinLink = await createRecord("share_links", {
      link_type: "event",
      target_id: eventJoin?.id,
      isActive: true,
      createdBy: authorId,
    });
    if (!eventJoin || !joinLink) throw new Error("fixture join incomplete");

    // === 4. Join-event : l'entrée créée ne porte pas d'email ===============
    const joinRes = await pbFetch(env.base, "/api/enka/join-event", {
      method: "POST",
      token: memberToken,
      body: { linkId: joinLink.id },
    });
    check(
      failures,
      "join-event-ok",
      joinRes.status === 200,
      `POST join-event → ${joinRes.status} (attendu 200)`,
    );
    const eventJoinAfter = await pbFetch(
      env.base,
      `/api/collections/events/records/${eventJoin.id}`,
      { token: adminToken },
    );
    const joinContributors = Array.isArray(eventJoinAfter.json?.contributors)
      ? eventJoinAfter.json.contributors
      : [];
    const memberEntry = joinContributors.find(
      (c: { id?: string }) => c.id === memberId,
    );
    const pendingEntry = joinContributors.find(
      (c: { id?: string }) => c.id === `pending-${suffix}`,
    );
    check(
      failures,
      "join-entry-has-no-email",
      Boolean(memberEntry) && !memberEntry.email,
      memberEntry
        ? `entrée membre email=${JSON.stringify(memberEntry.email)} (attendu undefined)`
        : "entrée membre absente",
    );
    check(
      failures,
      "pending-invitation-keeps-email",
      Boolean(pendingEntry) && Boolean(pendingEntry.email),
      pendingEntry ? "invitation en attente garde son email" : "entrée absente",
    );

    // === 2. Règles client : créer sans createdBy / réécrire un anonyme =====
    const createWithoutAuthor = await pbFetch(
      env.base,
      "/api/collections/recipe_reviews/records",
      {
        method: "POST",
        token: memberToken,
        body: { recipe: recipe1.id, rating: 5, comment: "sans auteur" },
      },
    );
    check(
      failures,
      "client-cannot-create-without-author",
      createWithoutAuthor.status !== 200,
      `POST sans createdBy → ${createWithoutAuthor.status} (attendu ≠ 200)`,
    );

    const rewriteAuthor = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review2.id}`,
      {
        method: "PATCH",
        token: memberToken,
        body: { createdBy: memberId },
      },
    );
    check(
      failures,
      "client-cannot-rewrite-author",
      rewriteAuthor.status === 404,
      `PATCH createdBy d'autrui → ${rewriteAuthor.status} (attendu 404)`,
    );
    const review2AfterPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review2.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "author-untouched-by-client",
      review2AfterPatch.json?.createdBy === victimReviewsId,
      `createdBy=${review2AfterPatch.json?.createdBy}`,
    );

    // === 6. Bypass superuser et réécriture client depuis original() ========
    // L'Admin UI doit pouvoir anonymiser à la main (le hook de garde ne doit
    // pas remettre createdBy), et l'auteur qui PATCH ne doit pas pouvoir
    // réécrire recipe/createdBy (le hook restaure depuis original()).
    const victimReviewsToken = await tokenFor(email("victim-reviews"));
    if (!victimReviewsToken) throw new Error("fixture auth failed");

    const victimPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review2.id}`,
      {
        method: "PATCH",
        token: victimReviewsToken,
        body: { createdBy: memberId, recipe: recipe1.id, rating: 1 },
      },
    );
    check(
      failures,
      "author-patch-accepted",
      victimPatch.status === 200,
      `PATCH par l'auteur → ${victimPatch.status} (attendu 200)`,
    );
    const review2AfterOwnPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review2.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "hook-restores-from-original",
      review2AfterOwnPatch.json?.createdBy === victimReviewsId &&
        review2AfterOwnPatch.json?.recipe === recipe2.id,
      `createdBy=${review2AfterOwnPatch.json?.createdBy}, recipe=${review2AfterOwnPatch.json?.recipe} (attendus inchangés)`,
    );

    const superuserAnonymize = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review2.id}`,
      {
        method: "PATCH",
        token: adminToken,
        body: { createdBy: "" },
      },
    );
    check(
      failures,
      "superuser-can-anonymize",
      superuserAnonymize.status === 200,
      `PATCH superuser createdBy="" → ${superuserAnonymize.status} (attendu 200)`,
    );
    const review2AfterSuperuser = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review2.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "superuser-anonymize-stuck",
      review2AfterSuperuser.json?.createdBy === "",
      `createdBy="${review2AfterSuperuser.json?.createdBy}" (attendu "")`,
    );

    // === 1. Avis survit à la suppression du compte ========================
    const review1Before = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review1.id}`,
      { token: adminToken },
    );
    const statsBefore = await pbFetch(
      env.base,
      `/api/collections/recipe_stats/records?filter=recipe='${recipe1.id}'`,
      { token: adminToken },
    );
    const statsBeforeItem = statsBefore.json?.items?.[0] ?? null;
    const authorNameBefore = String(review1Before.json?.authorName ?? "");
    const reviewUpdatedBefore = String(review1Before.json?.updated ?? "");

    const deletedReviewsAccount = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimReviewsId}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "delete-account-with-review",
      deletedReviewsAccount.status === 204,
      `DELETE compte → ${deletedReviewsAccount.status} (attendu 204)`,
    );

    const review1After = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review1.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "review-anonymized",
      review1After.status === 200 && review1After.json?.createdBy === "",
      `avis ${review1After.status}, createdBy="${review1After.json?.createdBy}"`,
    );
    check(
      failures,
      "review-author-name-kept",
      review1After.json?.authorName === authorNameBefore &&
        authorNameBefore === "Probe Avis",
      `authorName="${review1After.json?.authorName}" (attendu "${authorNameBefore}")`,
    );
    // MESURE 16-11, PB 0.41.1 : le nettoyage des références fait par
    // PocketBase bumpe `updated` (l'écart « nettoyage sans bump » supposé par
    // la spec ne se reproduit pas). Aucun hook d'avis ne tourne pour autant :
    // `recipe_stats` reste inchangé (vérifié juste après).
    check(
      failures,
      "review-updated-bumped-by-cleanup",
      String(review1After.json?.updated ?? "") !== reviewUpdatedBefore,
      `updated="${review1After.json?.updated}" (avant "${reviewUpdatedBefore}")`,
    );
    const statsAfter = await pbFetch(
      env.base,
      `/api/collections/recipe_stats/records?filter=recipe='${recipe1.id}'`,
      { token: adminToken },
    );
    const statsAfterItem = statsAfter.json?.items?.[0] ?? null;
    check(
      failures,
      "review-stats-untouched",
      JSON.stringify(statsBeforeItem) === JSON.stringify(statsAfterItem),
      `stats avant=${JSON.stringify(statsBeforeItem)} après=${JSON.stringify(statsAfterItem)}`,
    );

    const moderation = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${review1.id}`,
      { method: "DELETE", token: authorToken },
    );
    check(
      failures,
      "recipe-author-can-moderate-anonymous",
      moderation.status === 204,
      `DELETE avis anonyme par l'auteur de la recette → ${moderation.status} (attendu 204)`,
    );

    // === Scrub des snapshots d'événement ==================================
    const eventScrubAfter = await pbFetch(
      env.base,
      `/api/collections/events/records/${eventScrub.id}`,
      { token: adminToken },
    );
    const guests = (eventScrubAfter.json?.guestUsers ?? []) as string[];
    const contributors = (eventScrubAfter.json?.contributors ?? []) as Array<
      Record<string, unknown>
    >;
    check(
      failures,
      "scrub-guest-users",
      !guests.includes(victimReviewsId),
      `guestUsers=${JSON.stringify(guests)}`,
    );
    check(
      failures,
      "scrub-contributors",
      !contributors.some((c) => c.id === victimReviewsId),
      `contributors=${JSON.stringify(contributors)}`,
    );
    check(
      failures,
      "scrub-keeps-pending-invitation",
      contributors.some((c) => typeof c.email === "string" && c.email !== ""),
      `invitation en attente conservée : ${JSON.stringify(contributors)}`,
    );

    // === 3. Prêt actif : audit + refus ====================================
    const victimLoanToken = await tokenFor(email("victim-loan"));
    if (!victimLoanToken) throw new Error("victim-loan auth failed");
    const auditLoan = await pbFetch(
      env.base,
      "/api/enka/account-deletion-audit",
      { token: victimLoanToken },
    );
    const blockers = (auditLoan.json?.blockers ?? []) as Array<
      Record<string, unknown>
    >;
    const warnings = (auditLoan.json?.warnings ?? []) as Array<
      Record<string, unknown>
    >;
    check(
      failures,
      "audit-blocker-active-loan",
      auditLoan.status === 200 &&
        blockers.some(
          (b) =>
            b.kind === "active_loan" &&
            String(b.label).includes(`Probe emprunt ${suffix}`),
        ),
      `audit ${auditLoan.status}, blockers=${JSON.stringify(blockers)}`,
    );
    check(
      failures,
      "audit-warning-owned-materiel",
      warnings.some(
        (w) =>
          w.kind === "owned_materiel" &&
          String(w.label).includes(`Probe matériel ${suffix}`),
      ),
      `warnings=${JSON.stringify(warnings)}`,
    );

    const refusedLoan = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimLoanId}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "refuse-active-loan",
      refusedLoan.status === 400 &&
        String(refusedLoan.json?.message ?? "").includes(
          `Probe emprunt ${suffix}`,
        ),
      `DELETE → ${refusedLoan.status}, message="${refusedLoan.json?.message}"`,
    );
    const victimLoanStillThere = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimLoanId}`,
      { token: adminToken },
    );
    const teamBlockStillThere = await pbFetch(
      env.base,
      `/api/collections/teams/records/${teamBlock.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "refusal-commits-nothing",
      victimLoanStillThere.status === 200 && teamBlockStillThere.status === 200,
      `compte=${victimLoanStillThere.status}, équipe=${teamBlockStillThere.status}`,
    );

    // === 4. Dernier owner sans successeur =================================
    const refusedOwner = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimSuccessorId}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "refuse-last-owner",
      refusedOwner.status === 400 &&
        String(refusedOwner.json?.message ?? "").includes(
          `Probe équipe successeur ${suffix}`,
        ),
      `DELETE → ${refusedOwner.status}, message="${refusedOwner.json?.message}"`,
    );

    // Désignation d'un successeur par une écriture normale sur `teams`.
    const designate = await pbFetch(
      env.base,
      `/api/collections/teams/records/${teamSuccessor.id}`,
      {
        method: "PATCH",
        token: adminToken,
        body: {
          owners: [victimSuccessorId, memberId],
          members: [victimSuccessorId, memberId],
        },
      },
    );
    check(
      failures,
      "designate-successor",
      designate.status === 200,
      `PATCH owners → ${designate.status}`,
    );
    const teamBeforeDelete = await pbFetch(
      env.base,
      `/api/collections/teams/records/${teamSuccessor.id}`,
      { token: adminToken },
    );
    const teamUpdatedBefore = String(teamBeforeDelete.json?.updated ?? "");

    // `team_left` part vers le membre retiré — donc vers le compte supprimé :
    // c'est son client qui est encore connecté au moment du save.
    const victimSuccessorToken = await tokenFor(email("victim-successor"));
    if (!victimSuccessorToken) throw new Error("victim-successor auth failed");
    const realtime = await openRealtime(env.base, victimSuccessorToken, [
      `user_${victimSuccessorId}`,
    ]);
    sse = realtime;
    const connected = await realtime.waitFor("PB_CONNECT", SSE_TIMEOUT_MS);
    check(
      failures,
      "realtime-connected",
      connected,
      "PB_CONNECT reçu sur le topic user_<compte supprimé>",
    );

    const deletedOwner = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimSuccessorId}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "delete-last-owner-with-successor",
      deletedOwner.status === 204,
      `DELETE → ${deletedOwner.status} (attendu 204)`,
    );
    const teamAfterDelete = await pbFetch(
      env.base,
      `/api/collections/teams/records/${teamSuccessor.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "team-resaved-without-account",
      teamAfterDelete.status === 200 &&
        !(teamAfterDelete.json?.members ?? []).includes(victimSuccessorId) &&
        !(teamAfterDelete.json?.owners ?? []).includes(victimSuccessorId),
      `équipe ${teamAfterDelete.status}, members=${JSON.stringify(teamAfterDelete.json?.members)}, owners=${JSON.stringify(teamAfterDelete.json?.owners)}`,
    );
    check(
      failures,
      "team-updated-bumped",
      String(teamAfterDelete.json?.updated ?? "") !== teamUpdatedBefore,
      `updated "${teamUpdatedBefore}" → "${teamAfterDelete.json?.updated}"`,
    );
    const teamLeftReceived = await realtime.waitFor(
      "team_left",
      SSE_TIMEOUT_MS,
    );
    check(
      failures,
      "team-left-received",
      teamLeftReceived,
      "message team_left reçu par le client du membre retiré",
    );
    if (!teamLeftReceived) {
      console.log(`SSE buffer: ${JSON.stringify(realtime.debugBuffer())}`);
    }
    realtime.close();
    sse = null;

    // === 5. Seul membre d'une équipe → équipe supprimée ===================
    const deletedSolo = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimSoloId}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "delete-solo-account",
      deletedSolo.status === 204,
      `DELETE → ${deletedSolo.status} (attendu 204)`,
    );
    const teamSoloAfter = await pbFetch(
      env.base,
      `/api/collections/teams/records/${teamSolo.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "solo-team-deleted",
      teamSoloAfter.status === 404,
      `équipe → ${teamSoloAfter.status} (attendu 404)`,
    );

    // === 7. Second passage sans effet ni erreur ===========================
    const teamUpdatedAfterSuccessor = String(
      teamAfterDelete.json?.updated ?? "",
    );
    const scrubUpdatedBefore = String(eventScrubAfter.json?.updated ?? "");
    const deletedPlain = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimPlainId}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "delete-footprint-free-account",
      deletedPlain.status === 204,
      `DELETE compte sans référence → ${deletedPlain.status} (attendu 204)`,
    );
    const replay = await pbFetch(
      env.base,
      `/api/collections/users/records/${victimPlainId}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "second-pass-no-error",
      replay.status === 404,
      `DELETE rejoué → ${replay.status} (attendu 404, pas 500)`,
    );
    const teamStable = await pbFetch(
      env.base,
      `/api/collections/teams/records/${teamSuccessor.id}`,
      { token: adminToken },
    );
    const eventStable = await pbFetch(
      env.base,
      `/api/collections/events/records/${eventScrub.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "second-pass-no-side-effect",
      String(teamStable.json?.updated ?? "") === teamUpdatedAfterSuccessor &&
        String(eventStable.json?.updated ?? "") === scrubUpdatedBefore,
      `équipe updated="${teamStable.json?.updated}", événement updated="${eventStable.json?.updated}"`,
    );

    // === 8. Suppression d'un événement ====================================
    const deletedEvent = await pbFetch(
      env.base,
      `/api/collections/events/records/${eventDelete.id}`,
      { method: "DELETE", token: adminToken },
    );
    check(
      failures,
      "delete-event",
      deletedEvent.status === 204,
      `DELETE événement → ${deletedEvent.status} (attendu 204)`,
    );
    const purchaseAfter = await pbFetch(
      env.base,
      `/api/collections/purchases/records/${purchase.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "event-cascade-deleted-child",
      purchaseAfter.status === 404,
      `achat enfant → ${purchaseAfter.status} (attendu 404)`,
    );
  } finally {
    if (sse) sse.close();

    // --- Cleanup (admin) : enfants avant parents --------------------------
    for (const id of created.recipes) {
      await pbFetch(env.base, `/api/collections/recipes/records/${id}`, {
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
    for (const id of created.teams) {
      await pbFetch(env.base, `/api/collections/teams/records/${id}`, {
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
    // Les comptes survivants peuvent encore porter prêts/équipes : tout a été
    // supprimé ci-dessus, le delete doit donc passer.
    for (const id of created.users) {
      await pbFetch(env.base, `/api/collections/users/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }

    // Tombstones produites par la sonde : laisser la copie jetable telle quelle.
    const cleanupIds = new Set([
      ...created.users,
      ...created.teams,
      ...created.events,
      ...created.materiel,
      ...created.loans,
      ...created.recipes,
      ...created.reviews,
      ...created.purchases,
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
      ? "VERDICT global: ok — suppression de compte, refus, scrub, cascade et resync vérifiés"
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
