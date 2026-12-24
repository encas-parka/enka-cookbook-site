/**
 * Sitemap XML — logique pure partagee avec le JSVM. Le test importe le
 * module reel : pas de copie TS.
 */

import { describe, expect, it } from "vitest";

import * as sitemapModule from "../../../../../pocketbase/pb_hooks/lib/team-page-sitemap.js";

const sitemap = sitemapModule as unknown as {
  escapeXml: (value: unknown) => string;
  latestDate: (values: unknown[]) => string;
  buildPageLastmod: (input: Record<string, unknown>) => string;
  buildSitemapXml: (input: {
    baseUrl: string;
    pages: Array<{ slug: string; lastmod?: string }>;
  }) => string;
};

const BASE = "https://enka.test";

describe("buildPageLastmod", () => {
  it("prend le max reel des donnees visibles", () => {
    expect(
      sitemap.buildPageLastmod({
        pageUpdated: "2026-12-24 10:00:00.000Z",
        teamUpdated: "2026-12-25 08:30:00.000Z",
        eventUpdated: ["2026-12-23 09:00:00.000Z", "2026-12-26 00:00:00.000Z"],
      }),
    ).toBe("2026-12-26T00:00:00.000Z");
  });

  it("ignore les dates illisibles et rend une chaine vide sans donnee", () => {
    expect(
      sitemap.buildPageLastmod({
        pageUpdated: "pas une date",
        teamUpdated: "",
        eventUpdated: [],
      }),
    ).toBe("");
  });
});

describe("buildSitemapXml", () => {
  it("rend des URLs absolues et lastmod max, avec /cantines a max des pages", () => {
    const xml = sitemap.buildSitemapXml({
      baseUrl: BASE,
      pages: [
        {
          slug: "zeste",
          lastmod: "2026-12-24 10:00:00.000Z",
        },
        {
          slug: "cantine-du-port",
          lastmod: "2026-12-25 08:30:00.000Z",
        },
      ],
    });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain("<loc>https://enka.test/cantines</loc>");
    expect(xml).toContain(
      "<loc>https://enka.test/cantines/cantine-du-port</loc>",
    );
    expect(xml).toContain("<loc>https://enka.test/cantines/zeste</loc>");
    // Directory lastmod = max of page lastmods (25), pas la date de zeste.
    expect(xml).toMatch(
      /<loc>https:\/\/enka\.test\/cantines<\/loc>\s*<lastmod>2026-12-25T08:30:00\.000Z<\/lastmod>/,
    );
    expect(xml).toContain("<lastmod>2026-12-24T10:00:00.000Z</lastmod>");
    // Tri deterministe par slug (cantine-du-port avant zeste).
    expect(xml.indexOf("cantine-du-port")).toBeLessThan(xml.indexOf("zeste"));
  });

  it("omet lastmod partout quand aucune donnee exploitable", () => {
    const xml = sitemap.buildSitemapXml({
      baseUrl: BASE,
      pages: [{ slug: "sans-date", lastmod: "" }],
    });
    expect(xml).toContain("<loc>https://enka.test/cantines</loc>");
    expect(xml).toContain("<loc>https://enka.test/cantines/sans-date</loc>");
    expect(xml).not.toContain("<lastmod>");
  });

  it("sans page publiee, garde /cantines sans lastmod", () => {
    const xml = sitemap.buildSitemapXml({ baseUrl: BASE, pages: [] });
    expect(xml).toContain("<loc>https://enka.test/cantines</loc>");
    expect(xml).not.toContain("<lastmod>");
    expect(xml.match(/<url>/g)).toHaveLength(1);
  });

  it("echappe le XML", () => {
    expect(sitemap.escapeXml("a & b < c > d \"e\" 'f'")).toBe(
      "a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;",
    );
    const xml = sitemap.buildSitemapXml({
      baseUrl: BASE,
      pages: [{ slug: "a&b", lastmod: "" }],
    });
    expect(xml).toContain("<loc>https://enka.test/cantines/a&amp;b</loc>");
  });
});
