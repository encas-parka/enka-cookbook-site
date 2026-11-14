/**
 * Orchestration du résumé quotidien — sélection, groupement, envoi et curseur.
 *
 * Le test importe le module réel chargé par `require()` dans le handler cron :
 * le runner reçoit un faux `app` et un faux `mailer`, la logique pure de
 * `review-digest.js` reste celle du ticket 02.
 */

import { describe, expect, it } from "vitest";

import * as digestModule from "../../../../../pocketbase/pb_hooks/lib/review-digest.js";
import * as runnerModule from "../../../../../pocketbase/pb_hooks/lib/review-digest-runner.js";

interface SentEmail {
  to: string;
  subject: string;
  html: string;
  senderName?: string;
}

interface RunSummary {
  enabled: boolean;
  runStart: string;
  users: number;
  emailsSent: number;
  failures: number;
}

interface FakeUserRecord {
  id: string;
  email: string;
  notifyRecipeReviews: boolean;
  recipeReviewsNotifiedAt?: string;
  set(field: string, value: unknown): void;
  getString(field: string): string;
  getBool(field: string): boolean;
}

interface FakeReviewRecord {
  id: string;
  getString(field: string): string;
  getInt(field: string): number;
}

interface FakeRecipeRecord {
  id: string;
  getString(field: string): string;
}

interface FakeApp {
  saved: Array<{ id: string; cursor: string }>;
  findRecordsByFilter(
    collection: string,
    filter: string,
    sort: string,
    limit: number,
    offset: number,
    params?: Record<string, unknown>,
  ): unknown[];
  save(record: FakeUserRecord): void;
}

interface FakeMailer {
  sent: SentEmail[];
  sendEmail(opts: SentEmail): { ok: boolean; error?: string };
}

const digest = digestModule as unknown as {
  selectReviewsForDigest: (
    reviews: unknown[],
    authorId: string,
    cursor?: string,
  ) => unknown[];
  groupReviewsForDigest: (
    reviews: unknown[],
    recipes: unknown[],
  ) => Array<{ recipeId: string; recipeTitle: string; reviews: unknown[] }>;
  buildReviewDigestEmail: (
    groups: unknown[],
    options: { baseUrl: string },
  ) => { subject: string; html: string };
};

const runner = runnerModule as unknown as {
  runReviewDigest: (options: {
    app: FakeApp;
    mailer: FakeMailer;
    digest: typeof digest;
    now?: string;
    baseUrl?: string;
    enabled?: boolean;
    logger?: unknown;
  }) => RunSummary;
};

const NOW = "2026-11-14T07:00:00.000Z";
const OLD_CURSOR = "2026-11-10 08:00:00.000Z";
const REVIEW_TIME = "2026-11-12 09:00:00.000Z";
const OWNER = "owner0000000001";
const OTHER_OWNER = "owner0000000002";
const REVIEWER = "reader000000001";
const OTHER_REVIEWER = "reader000000002";
const RECIPE_A = "recipe000000001";
const RECIPE_B = "recipe000000002";

function makeUser(init: {
  id: string;
  email?: string;
  notifyRecipeReviews?: boolean;
  recipeReviewsNotifiedAt?: string;
}): FakeUserRecord {
  const fields: Record<string, unknown> = {
    email: init.email ?? "",
    notifyRecipeReviews: init.notifyRecipeReviews ?? false,
    recipeReviewsNotifiedAt: init.recipeReviewsNotifiedAt,
  };

  const record: FakeUserRecord = {
    id: init.id,
    email: String(fields.email ?? ""),
    notifyRecipeReviews: fields.notifyRecipeReviews === true,
    recipeReviewsNotifiedAt: init.recipeReviewsNotifiedAt,
    set(field, value) {
      fields[field] = value;
      if (field === "recipeReviewsNotifiedAt") {
        record.recipeReviewsNotifiedAt =
          value === undefined || value === null ? undefined : String(value);
      }
    },
    getString(field) {
      const value = fields[field];
      return value === undefined || value === null ? "" : String(value);
    },
    getBool(field) {
      return fields[field] === true;
    },
  };

  return record;
}

function makeReview(init: {
  id: string;
  recipe: string;
  createdBy: string;
  created?: string;
  rating?: number;
  comment?: string;
  authorName?: string;
}): FakeReviewRecord {
  const fields: Record<string, unknown> = {
    recipe: init.recipe,
    created: init.created ?? REVIEW_TIME,
    createdBy: init.createdBy,
    rating: init.rating ?? 0,
    comment: init.comment ?? "",
    authorName: init.authorName ?? "Un membre",
  };

  return {
    id: init.id,
    getString(field) {
      const value = fields[field];
      return value === undefined || value === null ? "" : String(value);
    },
    getInt(field) {
      const value = fields[field];
      return typeof value === "number" ? value : 0;
    },
  };
}

function makeRecipe(init: {
  id: string;
  title: string;
  createdBy: string;
}): FakeRecipeRecord {
  const fields: Record<string, unknown> = {
    title: init.title,
    createdBy: init.createdBy,
  };

  return {
    id: init.id,
    getString(field) {
      const value = fields[field];
      return value === undefined || value === null ? "" : String(value);
    },
  };
}

function makeApp(data: {
  users: FakeUserRecord[];
  recipes?: FakeRecipeRecord[];
  reviews?: FakeReviewRecord[];
}): FakeApp {
  const saved: Array<{ id: string; cursor: string }> = [];
  const recipes = data.recipes ?? [];
  const reviews = data.reviews ?? [];

  return {
    saved,
    findRecordsByFilter(collection, _filter, _sort, limit, offset) {
      const source =
        collection === "users"
          ? data.users
          : collection === "recipes"
            ? recipes
            : reviews;
      return source.slice(offset, offset + limit);
    },
    save(record) {
      saved.push({
        id: record.id,
        cursor: record.getString("recipeReviewsNotifiedAt"),
      });
    },
  };
}

function makeMailer(behavior: "ok" | "fail" | "throw" = "ok"): FakeMailer {
  const sent: SentEmail[] = [];
  return {
    sent,
    sendEmail(opts) {
      if (behavior === "throw") {
        throw new Error("SMTP non configuré");
      }
      if (behavior === "fail") {
        return { ok: false, error: "refus factice" };
      }
      sent.push(opts);
      return { ok: true };
    },
  };
}

function run(
  app: FakeApp,
  mailer: FakeMailer,
  overrides: { enabled?: boolean } = {},
): RunSummary {
  return runner.runReviewDigest({
    app,
    mailer,
    digest,
    now: NOW,
    baseUrl: "https://enka.test",
    enabled: overrides.enabled ?? true,
    logger: null,
  });
}

function ownerWithRecipe(
  init: {
    id?: string;
    email?: string;
    notifyRecipeReviews?: boolean;
    cursor?: string;
  } = {},
): FakeUserRecord {
  return makeUser({
    id: init.id ?? OWNER,
    email: init.email ?? "owner@example.com",
    notifyRecipeReviews: init.notifyRecipeReviews ?? true,
    recipeReviewsNotifiedAt: init.cursor ?? OLD_CURSOR,
  });
}

describe("runReviewDigest — garde et curseur", () => {
  it("désactivé : aucun email, aucune écriture", () => {
    const user = ownerWithRecipe();
    const review = makeReview({
      id: "review-1",
      recipe: RECIPE_A,
      createdBy: REVIEWER,
    });
    const app = makeApp({ users: [user], reviews: [review] });
    const mailer = makeMailer();

    const summary = run(app, mailer, { enabled: false });

    expect(summary.enabled).toBe(false);
    expect(summary.emailsSent).toBe(0);
    expect(summary.failures).toBe(0);
    expect(mailer.sent).toHaveLength(0);
    expect(app.saved).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(OLD_CURSOR);
  });

  it("préférence désactivée : aucun email, curseur avancé", () => {
    const user = ownerWithRecipe({ notifyRecipeReviews: false });
    const review = makeReview({
      id: "review-1",
      recipe: RECIPE_A,
      createdBy: REVIEWER,
    });
    const app = makeApp({ users: [user], reviews: [review] });
    const mailer = makeMailer();

    run(app, mailer);

    expect(mailer.sent).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(NOW);
    expect(app.saved).toEqual([{ id: OWNER, cursor: NOW }]);
  });

  it("aucun avis : aucun email, curseur avancé", () => {
    const user = ownerWithRecipe();
    const app = makeApp({ users: [user] });
    const mailer = makeMailer();

    const summary = run(app, mailer);

    expect(summary.emailsSent).toBe(0);
    expect(summary.failures).toBe(0);
    expect(mailer.sent).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(NOW);
  });

  it("curseur absent : traité comme début de run, pas de rattrapage", () => {
    const user = makeUser({
      id: OWNER,
      email: "owner@example.com",
      notifyRecipeReviews: true,
    });
    const earlierToday = makeReview({
      id: "review-1",
      recipe: RECIPE_A,
      createdBy: REVIEWER,
      created: "2026-11-14 06:00:00.000Z",
    });
    const app = makeApp({
      users: [user],
      recipes: [makeRecipe({ id: RECIPE_A, title: "Soupe", createdBy: OWNER })],
      reviews: [earlierToday],
    });
    const mailer = makeMailer();

    run(app, mailer);

    expect(mailer.sent).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(NOW);
  });

  it("curseur illisible : traité comme début de run", () => {
    const user = ownerWithRecipe({ cursor: "pas-une-date" });
    const earlierToday = makeReview({
      id: "review-1",
      recipe: RECIPE_A,
      createdBy: REVIEWER,
      created: "2026-11-14 06:00:00.000Z",
    });
    const app = makeApp({
      users: [user],
      recipes: [makeRecipe({ id: RECIPE_A, title: "Soupe", createdBy: OWNER })],
      reviews: [earlierToday],
    });
    const mailer = makeMailer();

    run(app, mailer);

    expect(mailer.sent).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(NOW);
  });
});

describe("runReviewDigest — sélection et envoi", () => {
  it("exclut les avis de l'auteur", () => {
    const user = ownerWithRecipe();
    const ownReview = makeReview({
      id: "review-own",
      recipe: RECIPE_A,
      createdBy: OWNER,
      comment: "Mon propre avis",
    });
    const app = makeApp({
      users: [user],
      recipes: [makeRecipe({ id: RECIPE_A, title: "Soupe", createdBy: OWNER })],
      reviews: [ownReview],
    });
    const mailer = makeMailer();

    run(app, mailer);

    expect(mailer.sent).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(NOW);
  });

  it("envoie un seul email groupé par recette", () => {
    const user = ownerWithRecipe();
    const reviews = [
      makeReview({
        id: "review-1",
        recipe: RECIPE_A,
        createdBy: REVIEWER,
        rating: 5,
        comment: "Délicieux",
        authorName: "Marion",
      }),
      makeReview({
        id: "review-2",
        recipe: RECIPE_A,
        createdBy: OTHER_REVIEWER,
        rating: 4,
        comment: "Très bon",
        authorName: "Gaspard",
      }),
      makeReview({
        id: "review-3",
        recipe: RECIPE_B,
        createdBy: REVIEWER,
        comment: "Parfait",
        authorName: "Marion",
      }),
      makeReview({
        id: "review-own",
        recipe: RECIPE_A,
        createdBy: OWNER,
        comment: "Mon propre avis",
      }),
    ];
    const app = makeApp({
      users: [user],
      recipes: [
        makeRecipe({ id: RECIPE_A, title: "Soupe du soir", createdBy: OWNER }),
        makeRecipe({
          id: RECIPE_B,
          title: "Tarte aux pommes",
          createdBy: OWNER,
        }),
      ],
      reviews,
    });
    const mailer = makeMailer();

    const summary = run(app, mailer);

    expect(summary.emailsSent).toBe(1);
    expect(mailer.sent).toHaveLength(1);
    const email = mailer.sent[0];
    expect(email.to).toBe("owner@example.com");
    expect(email.subject).toBe("3 nouveaux avis sur vos recettes");
    expect(email.html).toContain("Soupe du soir");
    expect(email.html).toContain("Tarte aux pommes");
    expect(email.html).toContain("Délicieux");
    expect(email.html).toContain("Très bon");
    expect(email.html).toContain("Parfait");
    expect(email.html).not.toContain("Mon propre avis");
    expect(user.recipeReviewsNotifiedAt).toBe(NOW);
  });

  it("envoie un email distinct par auteur", () => {
    const firstOwner = ownerWithRecipe();
    const secondOwner = ownerWithRecipe({
      id: OTHER_OWNER,
      email: "other@example.com",
    });
    const reviews = [
      makeReview({
        id: "review-1",
        recipe: RECIPE_A,
        createdBy: REVIEWER,
        comment: "Pour le premier",
      }),
      makeReview({
        id: "review-2",
        recipe: RECIPE_B,
        createdBy: REVIEWER,
        comment: "Pour le second",
      }),
    ];
    const app = makeApp({
      users: [firstOwner, secondOwner],
      recipes: [
        makeRecipe({ id: RECIPE_A, title: "Soupe", createdBy: OWNER }),
        makeRecipe({
          id: RECIPE_B,
          title: "Tarte",
          createdBy: OTHER_OWNER,
        }),
      ],
      reviews,
    });
    const mailer = makeMailer();

    const summary = run(app, mailer);

    expect(summary.emailsSent).toBe(2);
    expect(mailer.sent.map((email) => email.to).sort()).toEqual([
      "other@example.com",
      "owner@example.com",
    ]);
    expect(firstOwner.recipeReviewsNotifiedAt).toBe(NOW);
    expect(secondOwner.recipeReviewsNotifiedAt).toBe(NOW);
    const firstEmail = mailer.sent.find(
      (email) => email.to === "owner@example.com",
    );
    expect(firstEmail?.html).toContain("Pour le premier");
    expect(firstEmail?.html).not.toContain("Pour le second");
  });

  it("ignore les comptes sans email", () => {
    const migrated = makeUser({
      id: OWNER,
      email: "",
      notifyRecipeReviews: true,
      recipeReviewsNotifiedAt: OLD_CURSOR,
    });
    const review = makeReview({
      id: "review-1",
      recipe: RECIPE_A,
      createdBy: REVIEWER,
    });
    const app = makeApp({
      users: [migrated],
      recipes: [makeRecipe({ id: RECIPE_A, title: "Soupe", createdBy: OWNER })],
      reviews: [review],
    });
    const mailer = makeMailer();

    const summary = run(app, mailer);

    expect(summary.users).toBe(0);
    expect(summary.emailsSent).toBe(0);
    expect(mailer.sent).toHaveLength(0);
    expect(app.saved).toHaveLength(0);
    expect(migrated.recipeReviewsNotifiedAt).toBe(OLD_CURSOR);
  });
});

describe("runReviewDigest — échecs du mailer", () => {
  const reviews = [
    makeReview({
      id: "review-1",
      recipe: RECIPE_A,
      createdBy: REVIEWER,
      comment: "Délicieux",
    }),
  ];
  const recipes = [
    makeRecipe({ id: RECIPE_A, title: "Soupe", createdBy: OWNER }),
  ];

  it("retour { ok: false } : curseur non avancé", () => {
    const user = ownerWithRecipe();
    const app = makeApp({ users: [user], recipes, reviews });
    const mailer = makeMailer("fail");

    const summary = run(app, mailer);

    expect(summary.emailsSent).toBe(0);
    expect(summary.failures).toBe(1);
    expect(app.saved).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(OLD_CURSOR);
  });

  it("exception du mailer (sender) : curseur non avancé", () => {
    const user = ownerWithRecipe();
    const app = makeApp({ users: [user], recipes, reviews });
    const mailer = makeMailer("throw");

    const summary = run(app, mailer);

    expect(summary.emailsSent).toBe(0);
    expect(summary.failures).toBe(1);
    expect(app.saved).toHaveLength(0);
    expect(user.recipeReviewsNotifiedAt).toBe(OLD_CURSOR);
  });
});
