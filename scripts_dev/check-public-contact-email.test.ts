import { describe, expect, test } from "bun:test";
import {
  evaluateContactEmails,
  extractFooterMailtoAddresses,
  extractMailtoAddresses,
} from "./check-public-contact-email.ts";

const FILE_HTML = `<main>
  <a href="mailto:Contact@Example.org">écrire</a>
  <a href="mailto:contact@example.org">encore</a>
</main>
<footer><a href="mailto:contact@example.org">contact@example.org</a></footer>`;

function byTag(checks: ReturnType<typeof evaluateContactEmails>, tag: string) {
  const found = checks.find((check) => check.tag === tag);
  if (!found) throw new Error(`check ${tag} absent`);
  return found;
}

describe("extraction des adresses mailto", () => {
  test("normalise en minuscules et dédoublonne", () => {
    expect(extractMailtoAddresses(FILE_HTML)).toEqual(["contact@example.org"]);
  });

  test("extrait le pied de page seulement", () => {
    expect(extractFooterMailtoAddresses(FILE_HTML)).toEqual([
      "contact@example.org",
    ]);
    expect(extractFooterMailtoAddresses("<main>mailto:x@y.z</main>")).toEqual(
      [],
    );
  });
});

describe("évaluation de l'égalité", () => {
  test("vert quand confidentialite.html, env et pied de page concordent", () => {
    const checks = evaluateContactEmails({
      fileHtml: FILE_HTML,
      envEmail: "contact@example.org",
      pageHtml: `<footer><a href="mailto:contact@example.org">contact</a></footer>`,
    });
    expect(checks.every((check) => check.ok)).toBe(true);
  });

  test("rouge si la variable diffère de confidentialite.html", () => {
    const checks = evaluateContactEmails({
      fileHtml: FILE_HTML,
      envEmail: "autre@example.org",
    });
    expect(byTag(checks, "confidentialite-env-egales").ok).toBe(false);
    expect(byTag(checks, "confidentialite-adresse-unique").ok).toBe(true);
  });

  test("rouge si confidentialite.html porte deux adresses distinctes", () => {
    const checks = evaluateContactEmails({
      fileHtml: FILE_HTML + '<a href="mailto:second@example.org">autre</a>',
      envEmail: "contact@example.org",
    });
    expect(byTag(checks, "confidentialite-adresse-unique").ok).toBe(false);
  });

  test("rouge si le pied de page rendu ne porte pas l'adresse attendue", () => {
    const checks = evaluateContactEmails({
      fileHtml: FILE_HTML,
      envEmail: "contact@example.org",
      pageHtml:
        '<footer><a href="mailto:contact@example.org">ok</a><a href="mailto:second@example.org">x</a></footer>',
    });
    expect(byTag(checks, "page-pied-env-egale").ok).toBe(false);
  });

  test("rouge si la page rendue n'a pas de pied de page", () => {
    const checks = evaluateContactEmails({
      fileHtml: FILE_HTML,
      envEmail: "contact@example.org",
      pageHtml: "<main>sans pied</main>",
    });
    expect(byTag(checks, "page-pied-adresse-presente").ok).toBe(false);
  });
});
