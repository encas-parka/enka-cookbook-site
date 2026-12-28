/**
 * Palettes des themes de pages publiques — test pur sur la feuille de styles.
 * Exige les neuf themes complets et des contrastes AA (4,5:1) sur les paires
 * listees. Aucun serveur, aucun navigateur.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import * as viewModule from "../../../../../pocketbase/pb_hooks/lib/team-pages-view.js";

const CSS_PATH = fileURLToPath(
  new URL("../../../../public/team-pages-themes.css", import.meta.url),
);

const THEMES = viewModule.KNOWN_THEMES as string[];

// (pas de table speciale : la couleur de texte sur primaire vient de la feuille)

const REQUIRED_VARS = [
  "--tp-bg",
  "--tp-surface",
  "--tp-surface-strong",
  "--tp-blush",
  "--tp-primary",
  "--tp-primary-dark",
  "--tp-on-primary",
  "--tp-accent",
  "--tp-text",
  "--tp-muted",
  "--tp-line",
  "--tp-neutral",
  "--tp-neutral-light",
  "--tp-footer-bg",
  "--tp-footer-text",
  "--tp-footer-link",
  "--tp-focus",
  "--tp-underline",
  "--tp-shadow-dark",
  "--tp-shadow-primary",
  "--tp-primary-light",
];

function parseColor(value: string): [number, number, number] | null {
  const v = value.trim();
  if (v.startsWith("#")) {
    let h = v.slice(1);
    if (h.length === 3)
      h = h
        .split("")
        .map((c) => c + c)
        .join("");
    if (h.length !== 6) return null;
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  const m = v.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(
  a: [number, number, number],
  b: [number, number, number],
): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function parseBlocks(css: string): Record<string, Record<string, string>> {
  const blocks: Record<string, Record<string, string>> = {};
  const re = /(^|\n)\s*([^\n{]+?)\s*\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    const sel = m[2].trim();
    const body = m[3];
    const props: Record<string, string> = {};
    for (const line of body.split(";")) {
      const idx = line.indexOf(":");
      if (idx === -1) continue;
      const k = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim();
      if (k.startsWith("--")) props[k] = val;
    }
    blocks[sel] = { ...(blocks[sel] || {}), ...props };
  }
  return blocks;
}

const css = readFileSync(CSS_PATH, "utf8");
const blocks = parseBlocks(css);

function blockSelectors(content: string): string[] {
  const sels: string[] = [];
  const re = /(^|\n)\s*([^\n{]+?)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    sels.push(m[2].trim());
  }
  return sels;
}

describe("palettes des themes", () => {
  it("neuf themes complets", () => {
    const enka = blocks[":root"] || {};
    const themeProps: Record<string, Record<string, string>> = { enka: enka };
    for (const t of THEMES) {
      if (t === "enka") continue;
      themeProps[t] = blocks[`.theme-${t}`] || {};
    }
    for (const t of THEMES) {
      const p = themeProps[t];
      const missing = REQUIRED_VARS.filter((v) => !p[v]);
      expect(missing, `theme ${t} manque ${missing.join(", ")}`).toEqual([]);
    }
  });

  it("contrastes AA", () => {
    const enka = blocks[":root"] || {};
    const themeProps: Record<string, Record<string, string>> = { enka: enka };
    for (const t of THEMES) {
      if (t === "enka") continue;
      themeProps[t] = blocks[`.theme-${t}`] || {};
    }
    for (const t of THEMES) {
      const p = themeProps[t];
      const bg = parseColor(p["--tp-bg"]!);
      const primary = parseColor(p["--tp-primary"]!);
      const primaryDark = parseColor(p["--tp-primary-dark"]!);
      const onPrimary = parseColor(p["--tp-on-primary"]!);
      const muted = parseColor(p["--tp-muted"]!);
      const text = parseColor(p["--tp-text"]!);
      const footerBg = parseColor(p["--tp-footer-bg"]!);
      const footerText = parseColor(p["--tp-footer-text"]!);
      const footerLink = parseColor(p["--tp-footer-link"]!);

      const pairs: [
        string,
        [number, number, number],
        [number, number, number],
      ][] = [
        ["text/bg", text!, bg!],
        ["primary/bg", primary!, bg!],
        ["primaryDark/bg", primaryDark!, bg!],
        ["muted/bg", muted!, bg!],
        ["onPrimary/primary", onPrimary!, primary!],
        ["onPrimary/primaryDark", onPrimary!, primaryDark!],
        ["footerText/footerBg", footerText!, footerBg!],
        ["footerLink/footerBg", footerLink!, footerBg!],
      ];
      for (const [name, a, b] of pairs) {
        const r = contrast(a, b);
        expect(
          r,
          `theme ${t} paire ${name}: ${r.toFixed(2)} < 4.5`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("aucun selecteur universel ni regle d'element", () => {
    const sels = blockSelectors(css);
    for (const sel of sels) {
      expect(
        sel === ":root" || sel.startsWith(".theme-"),
        `selecteur non admis : ${sel}`,
      ).toBe(true);
    }
  });
});
