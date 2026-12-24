/**
 * Contrôle d'égalité de l'adresse de contact de l'association.
 *
 * L'adresse de contact est recopiée à la main dans la page statique
 * `svelte-app/public/confidentialite.html` (servie par Nginx) et le pied de
 * page des pages publiques PocketBase lit `ENKA_PUBLIC_CONTACT_EMAIL`.
 * Ce script compare les deux et, avec `--url=<page rendue>`, le pied de la
 * page effectivement servie. Sortie `VERDICT` par contrôle, code de sortie
 * non nul à la moindre divergence ; à rejouer après toute rotation.
 *
 * Usage :
 *   ENKA_PUBLIC_CONTACT_EMAIL=contact@example.org \
 *     bun run scripts_dev/check-public-contact-email.ts
 *   ENKA_PUBLIC_CONTACT_EMAIL=contact@example.org \
 *     bun run scripts_dev/check-public-contact-email.ts \
 *       --url=https://exemple.org/cantines/une-equipe
 *
 * Options : `--file=<chemin>` (défaut
 * `svelte-app/public/confidentialite.html`), `--url=<URL d'une page publique
 * rendue par PocketBase pour comparer son pied de page>`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

const MAILTO_RE = /mailto:([^"'\s<>?)]+)/gi;
const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ContactEmailCheck {
  tag: string;
  ok: boolean;
  detail: string;
}

export interface ContactEmailInput {
  /** Contenu HTML de `confidentialite.html`. */
  fileHtml: string;
  /** Adresse attendue (variable d'environnement `ENKA_PUBLIC_CONTACT_EMAIL`). */
  envEmail: string;
  /** HTML de la page publique rendue (optionnel, `--url`). */
  pageHtml?: string | null;
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Adresses `mailto:` d'un fragment HTML, normalisées, dédoublonnées et triées. */
export function extractMailtoAddresses(html: string): string[] {
  const addresses = new Set<string>();
  for (const match of html.matchAll(MAILTO_RE)) {
    const address = normalizeEmail(match[1] ?? "");
    if (address) addresses.add(address);
  }
  return [...addresses].sort();
}

/** Adresses `mailto:` du `<footer>` d'une page rendue (vide si absent). */
export function extractFooterMailtoAddresses(html: string): string[] {
  const footer = /<footer\b[\s\S]*?<\/footer\s*>/i.exec(html);
  if (!footer) return [];
  return extractMailtoAddresses(footer[0]);
}

/**
 * Évalue l'égalité entre l'adresse de `confidentialite.html`, la variable
 * d'environnement et (si fourni) le pied de la page rendue.
 */
export function evaluateContactEmails(
  input: ContactEmailInput,
): ContactEmailCheck[] {
  const fileAddresses = extractMailtoAddresses(input.fileHtml);
  const envEmail = normalizeEmail(input.envEmail);
  const checks: ContactEmailCheck[] = [];

  checks.push({
    tag: "confidentialite-adresse-presente",
    ok: fileAddresses.length > 0,
    detail: `mailto dans confidentialite.html : ${fileAddresses.length > 0 ? fileAddresses.join(", ") : "aucun"}`,
  });
  checks.push({
    tag: "confidentialite-adresse-unique",
    ok: fileAddresses.length === 1,
    detail:
      fileAddresses.length === 1
        ? fileAddresses[0]
        : `adresses distinctes : ${fileAddresses.join(", ") || "(aucune)"}`,
  });
  checks.push({
    tag: "env-adresse-valide",
    ok: SIMPLE_EMAIL_RE.test(envEmail),
    detail: envEmail || "(vide)",
  });

  const fileEmail = fileAddresses[0] ?? "";
  checks.push({
    tag: "confidentialite-env-egales",
    ok: fileEmail !== "" && envEmail !== "" && fileEmail === envEmail,
    detail: `confidentialite=${fileEmail || "(aucune)"} ↔ ENKA_PUBLIC_CONTACT_EMAIL=${envEmail || "(vide)"}`,
  });

  if (input.pageHtml !== undefined && input.pageHtml !== null) {
    const footerAddresses = extractFooterMailtoAddresses(input.pageHtml);
    checks.push({
      tag: "page-pied-adresse-presente",
      ok: footerAddresses.length > 0,
      detail:
        footerAddresses.length > 0
          ? footerAddresses.join(", ")
          : "aucun mailto dans le pied de page",
    });
    checks.push({
      tag: "page-pied-env-egale",
      ok:
        footerAddresses.length === 1 &&
        envEmail !== "" &&
        footerAddresses[0] === envEmail,
      detail: `pied=${footerAddresses.join(", ") || "(aucune)"} ↔ ENKA_PUBLIC_CONTACT_EMAIL=${envEmail || "(vide)"}`,
    });
  }

  return checks;
}

function optionValue(args: string[], prefix: string): string | null {
  const found = args.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const filePath =
    optionValue(args, "--file=") ??
    join(import.meta.dir, "..", "svelte-app", "public", "confidentialite.html");
  const url = optionValue(args, "--url=");
  const envEmail = String(process.env.ENKA_PUBLIC_CONTACT_EMAIL ?? "");

  if (!envEmail.trim()) {
    console.error(
      "ENKA_PUBLIC_CONTACT_EMAIL requise : passer la valeur attendue à la commande (ex. ENKA_PUBLIC_CONTACT_EMAIL=contact@exemple.org bun run scripts_dev/check-public-contact-email.ts).",
    );
    process.exit(1);
  }

  const fileHtml = readFileSync(filePath, "utf-8");
  let pageHtml: string | null | undefined;
  const checks: ContactEmailCheck[] = [];

  if (url) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      const text = await res.text();
      if (!res.ok) {
        checks.push({
          tag: "page-accessible",
          ok: false,
          detail: `GET ${url} → HTTP ${res.status}`,
        });
        pageHtml = null;
      } else {
        checks.push({
          tag: "page-accessible",
          ok: true,
          detail: `GET ${url} → HTTP ${res.status}`,
        });
        pageHtml = text;
      }
    } catch (error) {
      checks.push({
        tag: "page-accessible",
        ok: false,
        detail: `GET ${url} → ${(error as Error).message}`,
      });
      pageHtml = null;
    }
  }

  checks.push(
    ...evaluateContactEmails({
      fileHtml,
      envEmail,
      pageHtml: url ? pageHtml : undefined,
    }),
  );

  for (const check of checks) {
    console.log(
      `VERDICT ${check.tag}: ${check.ok ? "ok" : "FAIL"} — ${check.detail}`,
    );
  }
  const failed = checks.filter((check) => !check.ok);
  console.log(
    failed.length === 0
      ? "VERDICT global: ok — adresse de confidentialite.html et pied de page PocketBase egales"
      : `VERDICT global: FAIL — ${failed.length} controle(s) en echec`,
  );
  if (failed.length > 0) process.exitCode = 1;
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(`check-public-contact-email: ${(error as Error).message}`);
    process.exit(1);
  });
}
