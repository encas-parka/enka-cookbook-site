/**
 * Slug public d'une page d'equipe — regles pures partagees avec le JSVM.
 *
 * Le test importe le module reel charge par `require()` dans le handler :
 * pas de copie TS, le test et le serveur tranchent avec le meme code.
 */

import { describe, expect, it } from "vitest";

import * as slugModule from "../../../../../pocketbase/pb_hooks/lib/team-page-slug.js";

const slugLib = slugModule as unknown as {
  MAX_SLUG_LENGTH: number;
  FALLBACK_SLUG: string;
  RESERVED_SLUGS: string[];
  slugifyTeamName: (name: unknown) => string;
  isReservedSlug: (slug: unknown) => boolean;
  suffixSlug: (baseSlug: string, attempt: number) => string;
  buildSlugCandidate: (baseSlug: string, attempt: number) => string;
};

describe("slugifyTeamName", () => {
  it("retire les diacritiques et met en minuscules ASCII", () => {
    expect(slugLib.slugifyTeamName("Équipe Cuisine — Été 2026")).toBe(
      "equipe-cuisine-ete-2026",
    );
  });

  it("decompose les ligatures que NFD ne separe pas", () => {
    expect(slugLib.slugifyTeamName("Cœur de Saison")).toBe("coeur-de-saison");
  });

  it("collape la ponctuation en un seul tiret sans tiret de bord", () => {
    expect(slugLib.slugifyTeamName("  Les   Ami·es / du  Soir ! ")).toBe(
      "les-ami-es-du-soir",
    );
  });

  it("retombe sur le repli equipe pour un nom sans caractere alphanumerique", () => {
    expect(slugLib.slugifyTeamName("!!!")).toBe("equipe");
    expect(slugLib.slugifyTeamName("")).toBe("equipe");
    expect(slugLib.slugifyTeamName(undefined)).toBe("equipe");
  });

  it("tronque a 60 caracteres sans laisser de tiret final", () => {
    const longName = Array.from({ length: 20 }, (_, i) => `mot${i}`).join(" ");
    const slug = slugLib.slugifyTeamName(longName);
    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("slugs reserves et collisions", () => {
  it("reconnait contact et merci comme reserves", () => {
    expect(slugLib.isReservedSlug("contact")).toBe(true);
    expect(slugLib.isReservedSlug("merci")).toBe(true);
    expect(slugLib.isReservedSlug("bretagne")).toBe(false);
  });

  it("suffixe un slug de base a partir de l'essai 2", () => {
    expect(slugLib.buildSlugCandidate("bretagne", 1)).toBe("bretagne");
    expect(slugLib.buildSlugCandidate("bretagne", 2)).toBe("bretagne-2");
    expect(slugLib.buildSlugCandidate("bretagne", 3)).toBe("bretagne-3");
  });

  it("garde le suffixe dans la limite de 60 caracteres", () => {
    const base = "a".repeat(60);
    const suffixed = slugLib.suffixSlug(base, 12);
    expect(suffixed.length).toBeLessThanOrEqual(60);
    expect(suffixed.endsWith("-12")).toBe(true);
  });
});
