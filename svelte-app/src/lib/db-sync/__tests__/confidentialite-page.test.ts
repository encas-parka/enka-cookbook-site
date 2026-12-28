/**
 * Page statique de confidentialité (`svelte-app/public/confidentialite.html`)
 * — marqueurs structurels et mentions RGPD contractuelles, aucun placeholder,
 * aucun style inline (CSP `style-src 'self'`), feuille `/team-pages.css`.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HTML_PATH = fileURLToPath(
  new URL("../../../../public/confidentialite.html", import.meta.url),
);
const html = readFileSync(HTML_PATH, "utf8");

describe("page de confidentialité", () => {
  it("decline les sections RGPD contractuelles sans placeholder ni style inline", () => {
    const labelledBy = [
      ...html.matchAll(/<section\b[^>]*aria-labelledby="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(labelledBy.length).toBeGreaterThanOrEqual(6);
    for (const id of labelledBy) {
      expect(html).toContain(`id="${id}"`);
    }
    expect((html.match(/<h1\b/g) ?? []).length).toBe(1);

    expect(html).toContain("Enka Cookbook");
    expect(html).toMatch(/responsable/i);
    expect(html).toMatch(/intérêt légitime/i);
    expect(html).toMatch(/12 mois/i);
    expect(html).toMatch(/Union européenne/i);
    expect(html).toContain("CNIL");
    expect(html).toMatch(/aucun cookie/i);

    expect(html).not.toMatch(/à compléter|a completer|TODO|placeholder/i);
    expect(html).not.toMatch(/\sstyle="/);
    expect(html).not.toContain("<style");
  });

  it("porte l'adresse de l'association et la feuille de style publique", () => {
    const mailtoAddresses = new Set(
      [...html.matchAll(/href="mailto:([^"]+)"/g)].map((match) =>
        String(match[1]).toLowerCase(),
      ),
    );
    expect([...mailtoAddresses]).toEqual(["contact@enka-cookbook.app"]);
    expect(html).toContain("contact@enka-cookbook.app");
    expect(html).toContain('href="/team-pages-themes.css"');
    expect(html).toContain('href="/team-pages.css"');
    expect(html).toContain('<html lang="fr">');
  });
});
