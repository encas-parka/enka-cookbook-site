/**
 * Page statique de confidentialité (`svelte-app/public/confidentialite.html`)
 * — contenu RGPD minimal present, aucun placeholder, aucun style inline
 * (CSP `style-src 'self'`), feuille `/team-pages.css`.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HTML_PATH = fileURLToPath(
  new URL("../../../../public/confidentialite.html", import.meta.url),
);
const html = readFileSync(HTML_PATH, "utf8");

describe("page de confidentialité", () => {
  it("decline le contenu RGPD D-15 sans placeholder ni style inline", () => {
    expect(html).toContain("Politique de confidentialité");
    expect(html).toContain("Responsable du traitement");
    expect(html).toContain("Enka Cookbook");
    expect(html).toContain("Finalités");
    expect(html).toContain("Base légale");
    expect(html).toContain("intérêt légitime");
    expect(html).toContain("nom, votre adresse email et votre message");
    expect(html).toContain("Destinataires");
    expect(html).toContain("hébergé dans l'Union européenne");
    expect(html).toContain("12 mois après le dernier échange");
    expect(html).toContain("Vos droits");
    expect(html).toContain("effacement");
    expect(html).toContain("CNIL");
    expect(html).toContain("Cookies et traceurs");
    expect(html).toContain("aucun cookie");
    expect(html).toContain("boîte de messagerie");

    expect(html).not.toMatch(/à compléter|a completer|TODO|placeholder/i);
    expect(html).not.toMatch(/\sstyle="/);
    expect(html).not.toContain("<style");
  });

  it("porte l'adresse de l'association et la feuille de style publique", () => {
    expect(html).toContain("contact@enka-cookbook.app");
    expect(html).toContain('href="mailto:contact@enka-cookbook.app"');
    expect(html).toContain('href="/team-pages.css"');
    expect(html).toContain('<html lang="fr">');
    expect((html.match(/<h1\b/g) ?? []).length).toBe(1);
  });
});
