/**
 * Probe des avis de recettes — hooks `reviews.pb.js` contre une instance PB
 * jetable.
 *
 * Prouve le comportement runtime, pas la seule logique pure :
 *   - `authorName` posé côté serveur (nom du compte), y compris quand le client
 *     fournit une valeur ;
 *   - `createdBy`, `recipe` et `authorName` réinitialisés sur update, seuls
 *     `rating` et `comment` passent ;
 *   - agrégat exact après create (avec note, sans note, note 0), update et
 *     delete ; ligne conservée à zéro quand le dernier avis part ;
 *   - cascade de la recette : avis et stats supprimés, hook tolérant ;
 *   - `recipe_stats` non écrivable par un client authentifié, lisible en
 *     anonyme ;
 *   - règle brouillon : avis invisible du visiteur, visible du connecté ;
 *   - index unique `(recipe, createdBy)` : doublon refusé.
 *
 * SÉCURITÉ DES DONNÉES : la sonde crée et supprime des records. Elle REFUSE
 * de tourner sans URL explicite (`PB_PROBE_URL` ou `--url=`) et refuse le
 * port 8090 (base dev). Copier `pb_data` dans un répertoire jetable, démarrer
 * une instance sur un autre port :
 *
 *   cp -r pocketbase/pb_data /tmp/orchestrate/pb-reviews
 *   pocketbase/pocketbase serve --dir=/tmp/orchestrate/pb-reviews \
 *     --hooksDir=pocketbase/pb_hooks --migrationsDir=pocketbase/pb_migrations \
 *     --http=127.0.0.1:8091
 *   PB_PROBE_URL=http://127.0.0.1:8091 \
 *     bun run scripts_dev/probe-reviews.ts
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

interface Stats {
  ratingSum: number;
  ratingCount: number;
  reviewCount: number;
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

async function main(): Promise<void> {
  const credentials = loadCredentials();
  const env: Env = { ...credentials, base: resolveBase() };
  const failures: Failure[] = [];
  const suffix = Date.now().toString(36);
  console.log(`# Reviews probe against ${env.base} (suffix ${suffix})`);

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

  const userA = await pbFetch(
    env.base,
    "/api/collections/users/auth-with-password",
    {
      method: "POST",
      body: { identity: env.userEmail, password: env.userPassword },
    },
  );
  if (userA.status !== 200) {
    console.error(`User A auth failed (${userA.status})`);
    process.exit(1);
  }
  const userAId = userA.json.record.id as string;
  const userAToken = userA.json.token as string;
  const userAName = (userA.json.record.name ||
    userA.json.record.email) as string;

  const created = {
    reviews: [] as string[],
    recipes: [] as string[],
    users: [] as string[],
  };

  const userBEmail = `probe-reviews-${suffix}@example.com`;
  const userBPassword = `Probe-${suffix}-Reviews!`;

  async function createRecord(
    collection: string,
    body: Record<string, unknown>,
    token: string,
    track?: { list: string[] },
  ): Promise<Record<string, any> | null> {
    const res = await pbFetch(
      env.base,
      `/api/collections/${collection}/records`,
      {
        method: "POST",
        token,
        body,
      },
    );
    if (res.status !== 200) {
      check(
        failures,
        `create-${collection}`,
        false,
        `${res.status} ${JSON.stringify(res.json).slice(0, 300)}`,
      );
      return null;
    }
    const id = res.json.id as string;
    if (track) track.list.push(id);
    return res.json as Record<string, any>;
  }

  async function statsFor(
    recipeId: string,
  ): Promise<{ status: number; items: any[] }> {
    const res = await pbFetch(
      env.base,
      `/api/collections/recipe_stats/records?filter=recipe='${recipeId}'&perPage=10`,
    );
    return { status: res.status, items: res.json?.items ?? [] };
  }

  async function expectStats(
    tag: string,
    recipeId: string,
    expected: Stats,
  ): Promise<void> {
    const res = await statsFor(recipeId);
    const item = res.items[0];
    const got: Stats = {
      ratingSum: item?.ratingSum ?? -1,
      ratingCount: item?.ratingCount ?? -1,
      reviewCount: item?.reviewCount ?? -1,
    };
    check(
      failures,
      tag,
      res.status === 200 &&
        res.items.length === 1 &&
        got.ratingSum === expected.ratingSum &&
        got.ratingCount === expected.ratingCount &&
        got.reviewCount === expected.reviewCount,
      `stats=${JSON.stringify(got)} (attendu ${JSON.stringify(expected)}), ${res.items.length} ligne(s)`,
    );
  }

  async function expectNoStats(tag: string, recipeId: string): Promise<void> {
    const res = await statsFor(recipeId);
    check(
      failures,
      tag,
      res.status === 200 && res.items.length === 0,
      `${res.status}, ${res.items.length} ligne(s) (attendu 0)`,
    );
  }

  try {
    // --- Fixtures -------------------------------------------------------
    const userB = await createRecord(
      "users",
      {
        email: userBEmail,
        password: userBPassword,
        passwordConfirm: userBPassword,
        name: "Probe B",
        verified: true,
      },
      adminToken,
      { list: created.users },
    );
    if (!userB) return;
    const userBId = userB.id as string;

    const userBAuth = await pbFetch(
      env.base,
      "/api/collections/users/auth-with-password",
      {
        method: "POST",
        body: { identity: userBEmail, password: userBPassword },
      },
    );
    if (userBAuth.status !== 200) {
      check(failures, "auth-user-b", false, `auth B → ${userBAuth.status}`);
      return;
    }
    const userBToken = userBAuth.json.token as string;

    const published = await createRecord(
      "recipes",
      {
        title: `Probe published ${suffix}`,
        createdBy: userBId,
        draft: false,
        auteur: "Probe B",
      },
      adminToken,
      { list: created.recipes },
    );
    const draft = await createRecord(
      "recipes",
      {
        title: `Probe draft ${suffix}`,
        createdBy: userBId,
        draft: true,
        auteur: "Probe B",
      },
      adminToken,
      { list: created.recipes },
    );
    if (!published || !draft) return;

    // --- 1. Création avec note, authorName imposé par le serveur --------
    const reviewA1Comment = `Très bon ${suffix}`;
    const reviewA1 = await createRecord(
      "recipe_reviews",
      {
        recipe: published.id,
        createdBy: userAId,
        rating: 4,
        comment: reviewA1Comment,
        authorName: "Intrus",
      },
      userAToken,
      { list: created.reviews },
    );
    if (!reviewA1) return;
    check(
      failures,
      "authorName-server-side",
      reviewA1.authorName === userAName,
      `authorName="${reviewA1.authorName}" (attendu "${userAName}")`,
    );
    await expectStats("stats-after-rated-create", published.id, {
      ratingSum: 4,
      ratingCount: 1,
      reviewCount: 1,
    });

    // --- 1bis. Un PATCH ne peut pas vider un avis existant ---------------
    const emptyPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}`,
      { method: "PATCH", token: userAToken, body: { rating: 0, comment: "" } },
    );
    const afterEmptyPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "empty-update-refused",
      emptyPatch.status === 400 &&
        typeof emptyPatch.json?.message === "string" &&
        emptyPatch.json.message.includes("note ou un commentaire"),
      `PATCH note 0 + commentaire vide → ${emptyPatch.status} "${emptyPatch.json?.message ?? ""}"`,
    );
    check(
      failures,
      "empty-update-record-intact",
      afterEmptyPatch.status === 200 &&
        afterEmptyPatch.json?.rating === 4 &&
        afterEmptyPatch.json?.comment === reviewA1Comment,
      `GET → ${afterEmptyPatch.status}, rating=${afterEmptyPatch.json?.rating}, comment="${afterEmptyPatch.json?.comment ?? ""}"`,
    );
    await expectStats("stats-after-refused-empty-update", published.id, {
      ratingSum: 4,
      ratingCount: 1,
      reviewCount: 1,
    });

    // Note seule : le commentaire existant est conservé.
    const noteOnlyPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}`,
      { method: "PATCH", token: userAToken, body: { rating: 0 } },
    );
    check(
      failures,
      "note-only-update-accepted",
      noteOnlyPatch.status === 200 &&
        noteOnlyPatch.json?.rating === 0 &&
        noteOnlyPatch.json?.comment === reviewA1Comment,
      `${noteOnlyPatch.status} rating=${noteOnlyPatch.json?.rating} comment="${noteOnlyPatch.json?.comment ?? ""}"`,
    );
    await expectStats("stats-after-note-zero-update", published.id, {
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 1,
    });

    const restorePatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}`,
      { method: "PATCH", token: userAToken, body: { rating: 4 } },
    );
    check(
      failures,
      "rating-restored",
      restorePatch.status === 200 && restorePatch.json?.rating === 4,
      `${restorePatch.status} rating=${restorePatch.json?.rating}`,
    );

    // Commentaire seul : la note existante est conservée.
    const editedComment = `Commentaire édité ${suffix}`;
    const commentOnlyPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}`,
      { method: "PATCH", token: userAToken, body: { comment: editedComment } },
    );
    check(
      failures,
      "comment-only-update-accepted",
      commentOnlyPatch.status === 200 &&
        commentOnlyPatch.json?.rating === 4 &&
        commentOnlyPatch.json?.comment === editedComment,
      `${commentOnlyPatch.status} rating=${commentOnlyPatch.json?.rating} comment="${commentOnlyPatch.json?.comment ?? ""}"`,
    );
    await expectStats("stats-after-comment-only-update", published.id, {
      ratingSum: 4,
      ratingCount: 1,
      reviewCount: 1,
    });

    // --- 2. Doublon (recipe, createdBy) refusé ---------------------------
    const duplicate = await pbFetch(
      env.base,
      "/api/collections/recipe_reviews/records",
      {
        method: "POST",
        token: userAToken,
        body: { recipe: published.id, createdBy: userAId, rating: 5 },
      },
    );
    check(
      failures,
      "duplicate-review-refused",
      duplicate.status === 400,
      `POST doublon → ${duplicate.status} ${JSON.stringify(duplicate.json?.data ?? {}).slice(0, 200)}`,
    );

    // --- 3. Commentaire sans note (rating absent) -----------------------
    const reviewB1 = await createRecord(
      "recipe_reviews",
      {
        recipe: published.id,
        createdBy: userBId,
        comment: `Uniquement un commentaire ${suffix}`,
      },
      userBToken,
      { list: created.reviews },
    );
    if (!reviewB1) return;
    check(
      failures,
      "authorName-fallback-name",
      reviewB1.authorName === "Probe B",
      `authorName="${reviewB1.authorName}" (attendu "Probe B")`,
    );
    await expectStats("stats-after-comment-only-create", published.id, {
      ratingSum: 4,
      ratingCount: 1,
      reviewCount: 2,
    });

    // --- 4. Update de note + tentative de falsification d'identité ------
    const tampered = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}`,
      {
        method: "PATCH",
        token: userAToken,
        body: {
          rating: 5,
          createdBy: userBId,
          recipe: draft.id,
          authorName: "Hacked",
        },
      },
    );
    check(
      failures,
      "identity-reset-on-update",
      tampered.status === 200 &&
        tampered.json?.createdBy === userAId &&
        tampered.json?.recipe === published.id &&
        tampered.json?.authorName === userAName &&
        tampered.json?.comment === editedComment &&
        tampered.json?.rating === 5,
      `${tampered.status} createdBy=${tampered.json?.createdBy} recipe=${tampered.json?.recipe} authorName="${tampered.json?.authorName}" rating=${tampered.json?.rating}`,
    );
    await expectStats("stats-after-rating-update", published.id, {
      ratingSum: 5,
      ratingCount: 1,
      reviewCount: 2,
    });
    await expectNoStats("tamper-target-untouched", draft.id);

    // --- 5. Avis vide refusé par la règle create ------------------------
    const emptyReview = await pbFetch(
      env.base,
      "/api/collections/recipe_reviews/records",
      {
        method: "POST",
        token: userAToken,
        body: { recipe: published.id, createdBy: userAId },
      },
    );
    check(
      failures,
      "empty-review-refused",
      emptyReview.status === 400,
      `POST avis vide → ${emptyReview.status} ${JSON.stringify(emptyReview.json?.data ?? {}).slice(0, 200)}`,
    );
    const zeroReview = await pbFetch(
      env.base,
      "/api/collections/recipe_reviews/records",
      {
        method: "POST",
        token: userAToken,
        body: {
          recipe: published.id,
          createdBy: userAId,
          rating: 0,
          comment: "",
        },
      },
    );
    check(
      failures,
      "zero-rating-empty-comment-refused",
      zeroReview.status === 400,
      `POST rating 0 + commentaire vide → ${zeroReview.status}`,
    );
    await expectStats("stats-unchanged-after-refused-creates", published.id, {
      ratingSum: 5,
      ratingCount: 1,
      reviewCount: 2,
    });

    // --- 6. Écriture cliente dans recipe_stats refusée ------------------
    const statsList = await pbFetch(
      env.base,
      `/api/collections/recipe_stats/records?filter=recipe='${published.id}'&perPage=1`,
      { token: adminToken },
    );
    const statsId = statsList.json?.items?.[0]?.id as string | undefined;
    const statsCreate = await pbFetch(
      env.base,
      "/api/collections/recipe_stats/records",
      {
        method: "POST",
        token: userAToken,
        body: { recipe: published.id, ratingSum: 99 },
      },
    );
    const statsPatch = statsId
      ? await pbFetch(
          env.base,
          `/api/collections/recipe_stats/records/${statsId}`,
          {
            method: "PATCH",
            token: userAToken,
            body: { ratingSum: 99 },
          },
        )
      : { status: -1 };
    const statsDelete = statsId
      ? await pbFetch(
          env.base,
          `/api/collections/recipe_stats/records/${statsId}`,
          {
            method: "DELETE",
            token: userAToken,
          },
        )
      : { status: -1 };
    check(
      failures,
      "stats-client-write-refused",
      statsCreate.status >= 400 &&
        statsPatch.status >= 400 &&
        statsDelete.status >= 400,
      `POST=${statsCreate.status} PATCH=${statsPatch.status} DELETE=${statsDelete.status} (attendu ≥ 400)`,
    );
    await expectStats("stats-intact-after-client-writes", published.id, {
      ratingSum: 5,
      ratingCount: 1,
      reviewCount: 2,
    });

    // --- 7. Lecture publique (stats + avis + expand anonyme) ------------
    const publicStats = await statsFor(published.id);
    check(
      failures,
      "stats-public-read",
      publicStats.status === 200 && publicStats.items.length === 1,
      `${publicStats.status}, ${publicStats.items.length} ligne(s)`,
    );
    const publicReviews = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records?filter=recipe='${published.id}'&perPage=10`,
    );
    check(
      failures,
      "published-reviews-public-read",
      publicReviews.status === 200 &&
        (publicReviews.json?.items ?? []).length === 2,
      `${publicReviews.status}, ${(publicReviews.json?.items ?? []).length} avis (attendu 2)`,
    );
    const publicExpand = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}?expand=createdBy`,
    );
    check(
      failures,
      "anonymous-expand-createdby-omitted",
      publicExpand.status === 200 && !publicExpand.json?.expand?.createdBy,
      `${publicExpand.status}, expand.createdBy=${JSON.stringify(publicExpand.json?.expand?.createdBy)}`,
    );

    // --- 8. Brouillon : écriture connectée, lecture visiteur refusée ----
    const reviewA2 = await createRecord(
      "recipe_reviews",
      {
        recipe: draft.id,
        createdBy: userAId,
        rating: 0,
        comment: `Avis brouillon ${suffix}`,
      },
      userAToken,
      { list: created.reviews },
    );
    if (!reviewA2) return;
    await expectStats("stats-draft-review", draft.id, {
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 1,
    });
    const anonDraftList = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records?filter=recipe='${draft.id}'&perPage=10`,
    );
    check(
      failures,
      "draft-review-hidden-from-visitor-list",
      anonDraftList.status === 200 &&
        (anonDraftList.json?.items ?? []).length === 0,
      `${anonDraftList.status}, ${(anonDraftList.json?.items ?? []).length} avis (attendu 0)`,
    );
    const anonDraftView = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA2.id}`,
    );
    check(
      failures,
      "draft-review-hidden-from-visitor-view",
      anonDraftView.status === 404,
      `GET visiteur → ${anonDraftView.status} (attendu 404)`,
    );
    const authDraftList = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records?filter=recipe='${draft.id}'&perPage=10`,
      { token: userAToken },
    );
    const authDraftView = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA2.id}`,
      { token: userAToken },
    );
    check(
      failures,
      "draft-review-visible-to-signed-in",
      authDraftList.status === 200 &&
        (authDraftList.json?.items ?? []).length === 1 &&
        authDraftView.status === 200,
      `list=${authDraftList.status}/${(authDraftList.json?.items ?? []).length} view=${authDraftView.status}`,
    );

    // --- 9. Modération : le créateur de la recette supprime l'avis ------
    const moderated = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA1.id}`,
      { method: "DELETE", token: userBToken },
    );
    check(
      failures,
      "recipe-owner-moderation-delete",
      moderated.status === 204,
      `DELETE par le créateur de la recette → ${moderated.status} (attendu 204)`,
    );
    await expectStats("stats-after-moderation-delete", published.id, {
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 1,
    });

    // --- 10. Suppression par l'auteur -----------------------------------
    const reviewA3 = await createRecord(
      "recipe_reviews",
      { recipe: published.id, createdBy: userAId, rating: 2 },
      userAToken,
      { list: created.reviews },
    );
    if (!reviewA3) return;
    await expectStats("stats-after-second-create", published.id, {
      ratingSum: 2,
      ratingCount: 1,
      reviewCount: 2,
    });
    const selfDelete = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewA3.id}`,
      { method: "DELETE", token: userAToken },
    );
    check(
      failures,
      "author-self-delete",
      selfDelete.status === 204,
      `DELETE par l'auteur → ${selfDelete.status} (attendu 204)`,
    );
    await expectStats("stats-after-self-delete", published.id, {
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 1,
    });

    // --- 10bis. Bornes du commentaire : 2000 accepté, 2001 refusé -------
    // L'utilisateur A n'a plus d'avis sur la recette publiée depuis l'étape 10.
    const commentTooLong = await pbFetch(
      env.base,
      "/api/collections/recipe_reviews/records",
      {
        method: "POST",
        token: userAToken,
        body: {
          recipe: published.id,
          createdBy: userAId,
          comment: "y".repeat(2001),
        },
      },
    );
    check(
      failures,
      "comment-2001-create-refused",
      commentTooLong.status === 400,
      `POST commentaire 2001 → ${commentTooLong.status} ${JSON.stringify(commentTooLong.json?.data ?? {}).slice(0, 200)}`,
    );
    await expectStats("stats-unchanged-after-too-long-create", published.id, {
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 1,
    });

    const atLimitComment = "x".repeat(2000);
    const reviewAtLimit = await createRecord(
      "recipe_reviews",
      {
        recipe: published.id,
        createdBy: userAId,
        comment: atLimitComment,
      },
      userAToken,
      { list: created.reviews },
    );
    if (!reviewAtLimit) return;
    check(
      failures,
      "comment-2000-create-accepted",
      reviewAtLimit.comment === atLimitComment &&
        reviewAtLimit.comment.length === 2000,
      `${reviewAtLimit.comment?.length} caractères (attendu 2000)`,
    );
    await expectStats("stats-after-2000-comment-create", published.id, {
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 2,
    });

    const tooLongPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewAtLimit.id}`,
      {
        method: "PATCH",
        token: userAToken,
        body: { comment: "z".repeat(2001) },
      },
    );
    const afterTooLongPatch = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewAtLimit.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "comment-2001-update-refused",
      tooLongPatch.status === 400 &&
        afterTooLongPatch.status === 200 &&
        afterTooLongPatch.json?.comment === atLimitComment,
      `PATCH 2001 → ${tooLongPatch.status}, commentaire conservé à ${afterTooLongPatch.json?.comment?.length ?? "?"} caractères`,
    );
    await expectStats("stats-unchanged-after-too-long-update", published.id, {
      ratingSum: 0,
      ratingCount: 0,
      reviewCount: 2,
    });

    // --- 11. Cascade recette : avis + stats, hook tolérant --------------
    const deletedRecipe = await pbFetch(
      env.base,
      `/api/collections/recipes/records/${published.id}`,
      { method: "DELETE", token: userBToken },
    );
    check(
      failures,
      "recipe-delete-cascade",
      deletedRecipe.status === 204,
      `DELETE recette → ${deletedRecipe.status} (attendu 204)`,
    );
    const reviewAfterCascade = await pbFetch(
      env.base,
      `/api/collections/recipe_reviews/records/${reviewB1.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "cascade-removed-reviews",
      reviewAfterCascade.status === 404,
      `GET avis après cascade → ${reviewAfterCascade.status} (attendu 404)`,
    );
    await expectNoStats("cascade-removed-stats", published.id);
    const recipeAfterCascade = await pbFetch(
      env.base,
      `/api/collections/recipes/records/${published.id}`,
      { token: adminToken },
    );
    check(
      failures,
      "cascade-removed-recipe",
      recipeAfterCascade.status === 404,
      `GET recette → ${recipeAfterCascade.status} (attendu 404)`,
    );
  } finally {
    // --- Cleanup (admin) ------------------------------------------------
    for (const id of created.reviews) {
      await pbFetch(env.base, `/api/collections/recipe_reviews/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.recipes) {
      await pbFetch(env.base, `/api/collections/recipes/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    for (const id of created.users) {
      await pbFetch(env.base, `/api/collections/users/records/${id}`, {
        method: "DELETE",
        token: adminToken,
      });
    }
    // Purger les tombstones produites par les suppressions de recettes de la
    // sonde : la copie jetable doit rester dans l'état où elle a été trouvée.
    for (const id of created.recipes) {
      const tombstones = await pbFetch(
        env.base,
        `/api/collections/deletions/records?filter=targetId='${id}'&perPage=50`,
        { token: adminToken },
      );
      for (const item of tombstones.json?.items ?? []) {
        await pbFetch(
          env.base,
          `/api/collections/deletions/records/${item.id}`,
          {
            method: "DELETE",
            token: adminToken,
          },
        );
      }
    }
  }

  console.log(
    failures.length === 0
      ? "VERDICT global: ok — hooks actifs, agrégat exact, garde d'identité, cascade, brouillon"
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
