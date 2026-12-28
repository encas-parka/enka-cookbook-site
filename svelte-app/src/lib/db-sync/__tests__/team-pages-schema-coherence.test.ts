/**
 * Coherence du schema `team_pages` (et de la cascade de suppression des
 * equipes) sur l'etat FINAL des migrations, rejouees dans un `vm` avec un
 * app factice (meme patron que `mailings-schema-coherence.test.ts`) : aucune
 * base, aucun serveur.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyMigrations } from "./harness/migrations-harness";

const CASCADE_HOOK = fileURLToPath(
  new URL(
    "../../../../../pocketbase/pb_hooks/cascade-delete-teams.pb.js",
    import.meta.url,
  ),
);

const REGION_SLUGS = [
  "auvergne-rhone-alpes",
  "bourgogne-franche-comte",
  "bretagne",
  "centre-val-de-loire",
  "corse",
  "grand-est",
  "hauts-de-france",
  "ile-de-france",
  "normandie",
  "nouvelle-aquitaine",
  "occitanie",
  "pays-de-la-loire",
  "provence-alpes-cote-d-azur",
  "guadeloupe",
  "guyane",
  "martinique",
  "mayotte",
  "la-reunion",
];

describe("team_pages — coherence du schema", () => {
  const app = applyMigrations();
  const pages = app.findCollectionByNameOrId("team_pages");

  it("regles API : lecture des membres de l'equipe, edition owners seuls, slug et equipe figes en update, delete null", () => {
    expect(pages.listRule).toBe(
      '@request.auth.id != "" && team.members ~ @request.auth.id',
    );
    expect(pages.viewRule).toBe(
      '@request.auth.id != "" && team.members ~ @request.auth.id',
    );
    expect(pages.createRule).toBe(
      '@request.auth.id != "" && @request.body.team.owners ~ @request.auth.id',
    );
    const updateRule = String(pages.updateRule);
    expect(updateRule).toContain("team.owners ~ @request.auth.id");
    expect(updateRule).toContain("@request.body.slug:changed = false");
    expect(updateRule).toContain("@request.body.team:changed = false");
    expect(pages.deleteRule).toBeNull();
  });

  it("index uniques team et slug", () => {
    const indexes = ((pages.indexes as string[] | undefined) || []).join("\n");
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_pages_team` ON `team_pages` (`team`)",
    );
    expect(indexes).toContain(
      "CREATE UNIQUE INDEX `idx_team_pages_slug` ON `team_pages` (`slug`)",
    );
  });

  it("champs du contrat spec § 4.1", () => {
    const team = pages.fields.getByName("team");
    expect(team.type).toBe("relation");
    expect(team.collectionId).toBe("pbc_1568971955");
    expect(team.maxSelect).toBe(1);
    expect(team.required).toBe(true);

    const slug = pages.fields.getByName("slug");
    expect(slug.type).toBe("text");
    expect(slug.required).toBe(true);
    expect(slug.max).toBe(60);
    expect(slug.pattern).toBe("^[a-z0-9]+(-[a-z0-9]+)*$");

    expect(pages.fields.getByName("published").type).toBe("bool");

    const name = pages.fields.getByName("name");
    expect(name.type).toBe("text");
    expect(name.required).toBe(false);
    expect(name.max).toBe(50);

    const city = pages.fields.getByName("city");
    expect(city.type).toBe("text");
    expect(city.required).toBe(false);
    expect(city.max).toBe(50);

    const department = pages.fields.getByName("department");
    expect(department.type).toBe("text");
    expect(department.required).toBe(false);
    expect(department.max).toBe(60);

    const annonces = pages.fields.getByName("annonces");
    expect(annonces.type).toBe("text");
    expect(annonces.required).toBe(false);
    expect(annonces.max).toBe(1200);

    const summary = pages.fields.getByName("summary");
    expect(summary.type).toBe("text");
    expect(summary.max).toBe(250);

    const body = pages.fields.getByName("body");
    expect(body.type).toBe("text");
    expect(body.max).toBe(2000);

    expect(pages.fields.getByName("contactEmail").type).toBe("email");
    expect(pages.fields.getByName("contactFormEnabled").type).toBe("bool");
    expect(pages.fields.getByName("publicEventsEnabled").type).toBe("bool");
    const replyViaContactEmail = pages.fields.getByName("replyViaContactEmail");
    expect(replyViaContactEmail.type).toBe("bool");
    expect(replyViaContactEmail.required).toBe(false);

    const region = pages.fields.getByName("region");
    expect(region.type).toBe("select");
    expect(region.maxSelect).toBe(1);
    expect(region.required).toBe(false);
    expect(region.values).toEqual(REGION_SLUGS);

    const created = pages.fields.getByName("created");
    expect(created.type).toBe("autodate");
    expect(created.onCreate).toBe(true);
    expect(created.onUpdate).toBe(false);

    const updated = pages.fields.getByName("updated");
    expect(updated.type).toBe("autodate");
    expect(updated.onCreate).toBe(true);
    expect(updated.onUpdate).toBe(true);
  });

  it("champs fichier logo et banner", () => {
    for (const name of ["logo", "banner"]) {
      const f = pages.fields.getByName(name);
      expect(f.type).toBe("file");
      expect(f.required).toBe(false);
      expect(f.maxSelect).toBe(1);
      expect(f.maxSize).toBe(2097152);
      expect(f.mimeTypes).toEqual(["image/jpeg", "image/png", "image/webp"]);
      expect(f.protected).toBe(false);
      expect(f.thumbs).toEqual([]);
    }
  });

  it("champs de personnalisation (textes, theme, titres)", () => {
    const theme = pages.fields.getByName("theme");
    expect(theme.type).toBe("text");
    expect(theme.required).toBe(false);
    expect(theme.max).toBe(40);

    const headingSize = pages.fields.getByName("headingSize");
    expect(headingSize.type).toBe("text");
    expect(headingSize.required).toBe(false);

    const headingUnderline = pages.fields.getByName("headingUnderline");
    expect(headingUnderline.type).toBe("bool");
    expect(headingUnderline.required).toBe(false);

    const headingCapitalize = pages.fields.getByName("headingCapitalize");
    expect(headingCapitalize.type).toBe("bool");
    expect(headingCapitalize.required).toBe(false);

    for (const name of [
      "sectionAboutTitle",
      "sectionAnnoncesTitle",
      "sectionCantinesTitle",
      "sectionContactTitle",
    ]) {
      const f = pages.fields.getByName(name);
      expect(f.type).toBe("text");
      expect(f.required).toBe(false);
      expect(f.max).toBe(40);
    }

    const intro = pages.fields.getByName("contactFormIntro");
    expect(intro.type).toBe("text");
    expect(intro.required).toBe(false);
    expect(intro.max).toBe(300);
  });

  it("teams ne porte plus city (identite publique sur team_pages)", () => {
    const teams = app.findCollectionByNameOrId("teams");
    expect(() => teams.fields.getByName("city")).toThrow(
      /Champ introuvable: city/,
    );
    expect(JSON.stringify(teams.indexes ?? [])).not.toContain("city");
  });

  it("la cascade de suppression des equipes purge team_pages", () => {
    const source = readFileSync(CASCADE_HOOK, "utf8");
    expect(source).toContain('"team_pages"');
    expect(source).toContain("team = {:teamId}");
    expect(source).not.toContain("TODO");
  });
});
