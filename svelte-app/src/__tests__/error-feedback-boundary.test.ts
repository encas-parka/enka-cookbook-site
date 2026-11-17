/**
 * Frontière du feedback d'erreur (ADR 0009 — messages app-side).
 *
 * Trois règles, testées plutôt que consignées :
 * 1. le texto d'une erreur n'entre pas dans un toast — ni par `error(...)`, ni
 *    par un résolveur de `track(...)` ; la traduction passe `describeActionError`
 *    ou un résolveur métier ;
 * 2. pas d'`alert()` natif : il bloque l'onglet, ignore le thème et échappe à
 *    la file de toasts (retour arrière, changement de page) ;
 * 3. pas de canal de toast parallèle (`CustomEvent("toast")`) : la modale
 *    produit en a eu un, sans listener en production — les toasts n'arrivaient
 *    nulle part.
 *
 * S'y ajoute une règle ciblée sur le canal d'authentification : ses écrans
 * n'affichent plus le texto du SDK, ils passent par `describeAuthError` /
 * `isDuplicateEmailError` (ADR 0009 — messages app-side).
 *
 * Le scan couvre le code de production ; les fixtures et le banc de démo
 * (`src/lib/test/`) sont hors périmètre. Limite connue : une indirection
 * (``const m = err.message`` puis ``error(m)``) échappe au scan — le contrat
 * reste « jamais ``err.message`` dans l'expression d'un toast », la revue
 * porte le reste.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

const SRC = join(process.cwd(), "src");

/** Écrans qui portent une erreur d'authentification à l'écran. */
const AUTH_SURFACES = [
  "lib/components/AuthModal.svelte",
  "lib/routes/ResetPassword.svelte",
  "lib/routes/VerifyEmailPage.svelte",
  "lib/routes/JoinPage.svelte",
  "lib/stores/GlobalState.svelte.ts",
];

function listSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "__tests__" || entry.name === "test") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(path);
    return entry.name.endsWith(".ts") || entry.name.endsWith(".svelte")
      ? [path]
      : [];
  });
}

/** Texte de l'appel `name(` à partir de l'index de la parenthèse ouvrante. */
function callBody(source: string, openParen: number): string {
  let depth = 0;
  for (let i = openParen; i < source.length; i++) {
    if (source[i] === "(") depth++;
    else if (source[i] === ")") {
      depth--;
      if (depth === 0) return source.slice(openParen, i + 1);
    }
  }
  return source.slice(openParen);
}

function offendersOf(pattern: RegExp, predicate: (body: string) => boolean) {
  const offenders: string[] = [];
  for (const path of listSources(SRC)) {
    const content = readFileSync(path, "utf8");
    for (const match of content.matchAll(pattern)) {
      const openParen = match.index! + match[0].length - 1;
      if (!predicate(callBody(content, openParen))) continue;
      const line = content.slice(0, match.index).split("\n").length;
      const relative = path.slice(path.indexOf(`src${sep}`));
      offenders.push(`${relative}:${line}`);
    }
  }
  return offenders;
}

describe("frontière du feedback d'erreur d'action", () => {
  it("aucun toast ne reçoit le message brut d'une erreur", () => {
    const offenders = offendersOf(
      /toastService\.(?:create|update|success|error|warning|info|loading|track)\(/g,
      (body) => /\.message\b/.test(body),
    );

    expect(offenders).toEqual([]);
  });

  it("aucun alert() natif dans l'app", () => {
    const offenders = offendersOf(/\balert\s*\(/g, () => true);

    expect(offenders).toEqual([]);
  });

  it("aucun canal de toast parallèle au service", () => {
    const offenders: string[] = [];
    for (const path of listSources(SRC)) {
      const content = readFileSync(path, "utf8");
      for (const match of content.matchAll(
        /new CustomEvent\(\s*["']toast["']/g,
      )) {
        const line = content.slice(0, match.index).split("\n").length;
        const relative = path.slice(path.indexOf(`src${sep}`));
        offenders.push(`${relative}:${line}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it("les écrans d'authentification ne lisent plus le message brut d'une erreur", () => {
    const offenders: string[] = [];
    for (const relative of AUTH_SURFACES) {
      const content = readFileSync(join(SRC, relative), "utf8");
      for (const match of content.matchAll(/\.\s*message\b/g)) {
        const line = content.slice(0, match.index).split("\n").length;
        offenders.push(`src${sep}${relative}:${line}`);
      }
    }

    expect(offenders).toEqual([]);
  });
});
