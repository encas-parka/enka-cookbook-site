/**
 * Digest des avis — sélection, groupement et email.
 *
 * Le test importe le module réel chargé par `require()` dans le handler :
 * pas de copie TS, le test et le serveur tranchent avec le même code.
 */

import { describe, expect, it } from "vitest";

import * as digestModule from "../../../../../pocketbase/pb_hooks/lib/review-digest.js";

interface ReviewInput {
  recipe: string;
  created: string;
  createdBy?: string;
  rating?: number | null;
  comment?: string;
  authorName?: string;
}

interface RecipeInput {
  id: string;
  title?: string;
}

interface DigestGroup {
  recipeId: string;
  recipeTitle: string;
  reviews: ReviewInput[];
}

interface DigestEmail {
  subject: string;
  html: string;
}

const digest = digestModule as unknown as {
  selectReviewsForDigest: (
    reviews: ReviewInput[],
    authorId: string,
    cursor?: string,
  ) => ReviewInput[];
  groupReviewsForDigest: (
    reviews: ReviewInput[],
    recipes: RecipeInput[],
  ) => DigestGroup[];
  buildReviewDigestEmail: (
    groups: DigestGroup[],
    options: { baseUrl: string },
  ) => DigestEmail;
};

const AUTHOR = "owner0000000001";
const REVIEWER = "reader000000001";
const OTHER_REVIEWER = "reader000000002";
const RECIPE = "recipe000000001";
const OTHER_RECIPE = "recipe000000002";
const CURSOR = "2026-11-10 08:00:00.000Z";

function review(overrides: Partial<ReviewInput> = {}): ReviewInput {
  return {
    recipe: RECIPE,
    created: "2026-11-10 09:00:00.000Z",
    createdBy: REVIEWER,
    ...overrides,
  };
}

function group(overrides: Partial<DigestGroup> = {}): DigestGroup {
  return {
    recipeId: RECIPE,
    recipeTitle: "Soupe du soir",
    reviews: [
      review({ rating: 4, authorName: "Marion", comment: "Délicieux" }),
    ],
    ...overrides,
  };
}

function email(
  groups: DigestGroup[],
  baseUrl = "https://enka.test",
): DigestEmail {
  return digest.buildReviewDigestEmail(groups, { baseUrl });
}

describe("selectReviewsForDigest", () => {
  it("ne garde que les avis strictement postérieurs au curseur", () => {
    const selected = digest.selectReviewsForDigest(
      [
        review({ created: "2026-11-10 07:59:59.999Z" }),
        review({ created: CURSOR }),
        review({ created: "2026-11-10 08:00:00.001Z" }),
      ],
      AUTHOR,
      CURSOR,
    );

    expect(selected.map((item) => item.created)).toEqual([
      "2026-11-10 08:00:00.001Z",
    ]);
  });

  it("exclut les avis écrits par le destinataire", () => {
    const selected = digest.selectReviewsForDigest(
      [review({ createdBy: AUTHOR }), review({ createdBy: OTHER_REVIEWER })],
      AUTHOR,
      CURSOR,
    );

    expect(selected.map((item) => item.createdBy)).toEqual([OTHER_REVIEWER]);
  });

  it("sans curseur, garde tous les avis éligibles dans l'ordre d'entrée", () => {
    const first = review({ created: "2026-11-01 08:00:00.000Z" });
    const second = review({ created: "2026-11-05 08:00:00.000Z" });

    expect(digest.selectReviewsForDigest([first, second], AUTHOR)).toEqual([
      first,
      second,
    ]);
  });

  it("ignore un avis dont l'horodatage est illisible", () => {
    const selected = digest.selectReviewsForDigest(
      [
        review({ created: "pas une date" }),
        review({ created: "" }),
        review({ created: "2026-11-11 08:00:00.000Z" }),
      ],
      AUTHOR,
      CURSOR,
    );

    expect(selected).toHaveLength(1);
  });

  it("traite un curseur illisible comme absent plutôt que de tout perdre", () => {
    const recent = review({ created: "2026-11-11 08:00:00.000Z" });

    expect(
      digest.selectReviewsForDigest([recent], AUTHOR, "pas une date"),
    ).toEqual([recent]);
  });

  it("accepte les dates ISO à séparateur T", () => {
    const iso = review({ created: "2026-11-11T08:00:00.000Z" });

    expect(digest.selectReviewsForDigest([iso], AUTHOR, CURSOR)).toEqual([iso]);
  });
});

describe("groupReviewsForDigest", () => {
  it("regroupe par recette dans l'ordre d'apparition des avis", () => {
    const first = review({ recipe: OTHER_RECIPE, createdBy: REVIEWER });
    const second = review({ recipe: RECIPE, createdBy: REVIEWER });
    const third = review({ recipe: OTHER_RECIPE, createdBy: OTHER_REVIEWER });

    const groups = digest.groupReviewsForDigest(
      [first, second, third],
      [
        { id: RECIPE, title: "Soupe du soir" },
        { id: OTHER_RECIPE, title: "Tarte aux pommes" },
      ],
    );

    expect(groups).toEqual([
      {
        recipeId: OTHER_RECIPE,
        recipeTitle: "Tarte aux pommes",
        reviews: [first, third],
      },
      {
        recipeId: RECIPE,
        recipeTitle: "Soupe du soir",
        reviews: [second],
      },
    ]);
  });

  it("ignore un avis dont la recette a disparu (pas de lien mort)", () => {
    const groups = digest.groupReviewsForDigest(
      [review({ recipe: "recipeDisparue" }), review()],
      [{ id: RECIPE, title: "Soupe du soir" }],
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].recipeId).toBe(RECIPE);
  });

  it("reçoit le libellé générique quand le titre manque ou est blanc", () => {
    const groups = digest.groupReviewsForDigest(
      [
        review({ recipe: "recipe000000003" }),
        review({ recipe: "recipe000000004" }),
        review({ recipe: "recipe000000005" }),
      ],
      [
        { id: "recipe000000003" },
        { id: "recipe000000004", title: "   " },
        { id: "recipe000000005", title: "  Soupe   du soir " },
      ],
    );

    expect(groups.map((item) => item.recipeTitle)).toEqual([
      "Recette sans titre",
      "Recette sans titre",
      "Soupe du soir",
    ]);
  });

  it("retourne aucun groupe sans avis", () => {
    expect(digest.groupReviewsForDigest([], [{ id: RECIPE }])).toEqual([]);
  });
});

describe("buildReviewDigestEmail", () => {
  it("met le sujet au singulier pour un avis", () => {
    expect(email([group()]).subject).toBe("1 nouvel avis sur vos recettes");
  });

  it("met le sujet au pluriel au-delà d'un avis, toutes recettes confondues", () => {
    expect(
      email([
        group(),
        group({
          recipeId: OTHER_RECIPE,
          recipeTitle: "Tarte aux pommes",
          reviews: [
            review({ recipe: OTHER_RECIPE, createdBy: OTHER_REVIEWER }),
          ],
        }),
      ]).subject,
    ).toBe("2 nouveaux avis sur vos recettes");
  });

  it("signale explicitement un digest vide", () => {
    const built = email([]);

    expect(built.subject).toBe("Aucun nouvel avis sur vos recettes");
    expect(built.html).toContain("Aucun nouvel avis sur vos recettes.");
  });

  it("lie chaque recette à sa fiche et chaque avis à son contenu", () => {
    const built = email([
      group({
        reviews: [
          review({ rating: 4, authorName: "Marion", comment: "Délicieux" }),
        ],
      }),
    ]);

    expect(built.html).toContain(
      'href="https://enka.test/recipe/recipe000000001"',
    );
    expect(built.html).toContain("Soupe du soir");
    expect(built.html).toContain("Marion");
    expect(built.html).toContain("4/5");
    expect(built.html).toContain("Délicieux");
  });

  it("tolère un slash final dans baseUrl", () => {
    expect(email([group()], "https://enka.test/").html).toContain(
      'href="https://enka.test/recipe/recipe000000001"',
    );
  });

  it("échappe titre, auteur et commentaire", () => {
    const built = email([
      group({
        recipeTitle: "<Soupe & co>",
        reviews: [
          review({
            authorName: 'Léa <script>alert("x")</script>',
            comment: "<b>Top</b> & merci",
          }),
        ],
      }),
    ]);

    expect(built.html).not.toContain("<script>");
    expect(built.html).not.toContain("<b>Top</b>");
    expect(built.html).toContain("&lt;Soupe &amp; co&gt;");
    expect(built.html).toContain("&lt;b&gt;Top&lt;/b&gt; &amp; merci");
  });

  it("tronque l'extrait du commentaire à 200 caractères", () => {
    const comment = "a".repeat(200) + "SIGNATURE_APRES";
    const built = email([
      group({ reviews: [review({ comment, authorName: "Marion" })] }),
    ]);

    expect(built.html).toContain("a".repeat(200) + "…");
    expect(built.html).not.toContain("SIGNATURE_APRES");
  });

  it("compacte les espaces du commentaire court", () => {
    const built = email([
      group({
        reviews: [
          review({ comment: "  Merci\n\nbeaucoup  ", authorName: "Léa" }),
        ],
      }),
    ]);

    expect(built.html).toContain("Merci beaucoup");
  });

  it("affiche « Sans note » et un auteur générique", () => {
    const built = email([
      group({
        reviews: [review({ rating: 0, comment: "Sans étoile" })],
      }),
    ]);

    expect(built.html).toContain("Sans note");
    expect(built.html).toContain("Un membre");
  });

  it("renvoie vers « Mon compte » dans le pied de page", () => {
    const built = email([group()]);

    expect(built.html).toContain('href="https://enka.test/dashboard/user"');
    expect(built.html).toContain("Mon compte");
  });

  it("exige une baseUrl explicite", () => {
    expect(() =>
      digest.buildReviewDigestEmail([group()], {} as { baseUrl: string }),
    ).toThrow("options.baseUrl est requis");
  });
});
