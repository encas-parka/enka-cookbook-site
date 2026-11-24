// scripts_dev/nutrition/lib.ts — règles partagées du build nutrition v1.
//
// Supprimer quand : le dataset est importé et stable, ou CIQUAL change d'édition.
// Obsolète si : le contrat des 8 champs ou les bornes de validation changent.

import { readFileSync } from "node:fs";

export const FIELDS = [
  "energyKcal",
  "proteinG",
  "carbohydrateG",
  "sugarsG",
  "fatG",
  "saturatedFatG",
  "fiberG",
  "saltG",
] as const;

export type Field = (typeof FIELDS)[number];
export type Values = Record<Field, number | null>;
export type Source = "ciqual" | "off" | "label" | "manual";
export type Method = "exact" | "alias" | "approx" | "unmapped";
export type Confidence = "A" | "B" | "C" | "—";

export interface CurationRow {
  ref: string;
  source: Source | "";
  sourceId: string;
  sourceName: string;
  state: string;
  method: Method;
  confidence: Confidence;
  note: string;
  values: Values | null;
}

export interface SeedRow {
  ref: string;
  values: Values;
  source: Source;
  confidence: Exclude<Confidence, "—">;
}

export interface Issue {
  level: "error" | "warning";
  message: string;
}

export interface ParsedNumber {
  value: number | null;
  flag?: "trace" | "lt" | "gt";
}

/** Codes CIQUAL des huit champs. 328 = kcal, 333 = kcal de repli. */
const CIQUAL_CODES = {
  energyKcal: "328",
  proteinG: "25000",
  carbohydrateG: "31000",
  sugarsG: "32000",
  fatG: "40000",
  saturatedFatG: "40302",
  fiberG: "34100",
  saltG: "10004",
} as const;

const USEFUL_CODES = new Set([
  CIQUAL_CODES.energyKcal,
  "333",
  CIQUAL_CODES.proteinG,
  CIQUAL_CODES.carbohydrateG,
  CIQUAL_CODES.sugarsG,
  CIQUAL_CODES.fatG,
  CIQUAL_CODES.saturatedFatG,
  CIQUAL_CODES.fiberG,
  CIQUAL_CODES.saltG,
  "10110",
]);

/**
 * Écarts Atwater attendus, documentés :
 * - alcool : 7 kcal/g, absent de la formule 4/4/9 ;
 * - acides organiques : ~3 kcal/g, absents de la formule ;
 * - glucides non digestibles : Atwater les compte à 4 kcal/g.
 */
export const ATWATER_EXCEPTIONS: Record<string, string> = {
  n818be:
    "extrait de vanille alcoolisé : l'alcool (7 kcal/g) n'est pas dans Atwater",
  judtle: "vin blanc : l'alcool (7 kcal/g) n'est pas dans Atwater",
  h4obe8: "madère : l'alcool (7 kcal/g) n'est pas dans Atwater",
  dugplg: "marsala : l'alcool (7 kcal/g) n'est pas dans Atwater",
  "5le7rm":
    "gomme xanthane : glucides principalement non digestibles, Atwater surestime",
  "7qo3ht":
    "vinaigre de cidre : l'acide acétique (~3 kcal/g) n'est pas dans Atwater ; 21 kcal issues d'USDA",
};

/**
 * Corrections ponctuelles appliquées après l'extraction CIQUAL. Le seed garde
 * la source primaire de la ligne ; la raison porte la provenance de la valeur.
 */
export interface ValueOverride {
  field: Field;
  value: number;
  reason: string;
}

export const VALUE_OVERRIDES: Record<string, ValueOverride[]> = {
  hgfa4e: [
    {
      field: "saltG",
      value: 0.13,
      reason:
        "sel CIQUAL 0,59 g incohérent avec le sodium de la même entrée (51,5 mg → 0,13 g) et avec USDA « Parsley, fresh » (56 mg → 0,14 g) ; valeur dérivée du sodium CIQUAL",
    },
  ],
  "7qo3ht": [
    {
      field: "energyKcal",
      value: 21,
      reason:
        "énergie absente de CIQUAL ; USDA SR Legacy 173469 « Vinegar, cider » : 21 kcal/100 g",
    },
  ],
};

/**
 * Écarts sel/sodium acceptés après triage : le sel CIQUAL est conservé, l'écart
 * est documenté et ne bloque pas le build. Critère : impact absolu faible sur
 * les quantités réellement utilisées, ou les deux valeurs sont plausibles.
 */
export const SALT_DIVERGENCE_ACCEPTED: Record<string, string> = {
  nnkg8f:
    "écart 0,08 g/100 g ; herbe utilisée en petite quantité, impact négligeable",
  "0tpvue": "écart 0,05 g/100 g ; impact négligeable sur une portion",
  q6t705: "écart 0,065 g/100 g ; impact négligeable sur une portion",
  ekw33n: "écart 0,026 g/100 g ; boisson, les deux valeurs restent faibles",
  "8y3ngp": "écart 0,09 g/100 g ; légume, impact négligeable",
  "0tlmi4": "écart 0,03 g/100 g ; écorce séchée utilisée en petite quantité",
  r6q0pt: "écart 0,01 g/100 g ; boisson, impact négligeable",
  q28bck:
    "écart 0,37 g/100 g mais ~0,02 g sur une cuillère ; les deux valeurs sont plausibles, vérification étiquette indisponible",
  s80bet:
    "écart 0,084 g/100 ml ; les deux valeurs restent faibles, pas d'erreur d'unité identifiable",
  "2y941t": "écart 0,03 g/100 g ; légume, impact négligeable",
  m42cma:
    "écart 0,27 g/100 g ; les deux valeurs sont dans la plage d'une pâte salée",
  t5cuz3:
    "sauce réellement salée, 3,4 g/100 g plausible ; proxy sweet chili assumé",
  cq437o: "écart 0,03 g/100 g ; impact négligeable sur une portion",
  ngl32x: "écart 0,07 g/100 g ; poisson, impact négligeable",
  sg5bm9:
    "écart 0,28 g/100 g ; les deux valeurs sont dans la plage d'un guacamole préemballé, sel CIQUAL conservé",
  nev77b:
    "écart 0,03 g/100 g ; fruit confit utilisé en petite quantité, impact négligeable",
  yq993x: "écart 0,05 g/100 g ; poisson, impact négligeable sur une portion",
};

/** Énergies laissées nulles : aucune source directe utile pour la quantité employée. */
export const NO_ENERGY_ACCEPTED: Record<string, string> = {
  ruhtax:
    "énergie, glucides et fibres absents de CIQUAL ; épaississant utilisé en faible quantité",
  hlihcc:
    "énergie, glucides et fibres absents ; pesé sec puis réhydraté, impact limité",
  "2a0lnj": "aucune macro ni énergie ; arôme utilisé en très faible quantité",
  kt0wyw: "énergie et lipides absents ; herbe utilisée en petite quantité",
};

export function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Convertit une teneur CIQUAL : virgule décimale, « - » = manquant,
 * « traces » = 0, « < x » = x / 2, « > x » = x.
 */
export function parseCiqual(raw: string | undefined): ParsedNumber {
  if (raw === undefined) return { value: null };
  const text = raw.trim();
  if (text === "" || text === "-") return { value: null };
  if (text.toLowerCase() === "traces") return { value: 0, flag: "trace" };

  const less = /^<\s*([\d.,]+)$/.exec(text);
  if (less) return { value: round(toNumber(less[1]) / 2), flag: "lt" };

  const greater = /^>\s*([\d.,]+)$/.exec(text);
  if (greater) return { value: round(toNumber(greater[1])), flag: "gt" };

  const value = Number(text.replace(",", "."));
  return { value: Number.isFinite(value) ? round(value) : null };
}

function toNumber(text: string): number {
  return Number(text.replace(",", "."));
}

/** Indexe le XML de composition CIQUAL, limité aux codes utiles. */
export function loadCiqual(path: string): Map<string, Map<string, string>> {
  const xml = readFileSync(path, "utf8");
  const data = new Map<string, Map<string, string>>();
  const blockRe = /<COMPO>([\s\S]*?)<\/COMPO>/g;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(xml))) {
    const block = match[1];
    const alim = /<alim_code>\s*([^<\s]+)\s*<\/alim_code>/.exec(block)?.[1];
    const constCode = /<const_code>\s*([^<\s]+)\s*<\/const_code>/.exec(
      block,
    )?.[1];
    const teneur = /<teneur[^>]*>\s*([^<\s]+)\s*<\/teneur>/.exec(block)?.[1];
    if (!alim || !constCode || teneur === undefined) continue;
    if (!USEFUL_CODES.has(constCode)) continue;

    const perFood = data.get(alim) ?? new Map<string, string>();
    perFood.set(constCode, teneur);
    data.set(alim, perFood);
  }

  return data;
}

export interface CiqualExtraction {
  values: Values;
  energyDerived: boolean;
  flags: string[];
  hasComposition: boolean;
  saltDetail: { ciqual: number; fromSodium: number } | null;
}

/** Construit les huit valeurs d'un aliment CIQUAL, avec repli sel/sodium et énergie. */
export function valuesFromCiqual(
  composition: Map<string, string> | undefined,
): CiqualExtraction {
  const flags: string[] = [];

  const read = (code: string, field: string): number | null => {
    const parsed = parseCiqual(composition?.get(code));
    if (parsed.flag) flags.push(`${field}:${parsed.flag}`);
    return parsed.value;
  };

  const protein = read(CIQUAL_CODES.proteinG, "proteinG");
  const carbohydrate = read(CIQUAL_CODES.carbohydrateG, "carbohydrateG");
  const sugars = read(CIQUAL_CODES.sugarsG, "sugarsG");
  const fat = read(CIQUAL_CODES.fatG, "fatG");
  const saturatedFat = read(CIQUAL_CODES.saturatedFatG, "saturatedFatG");
  const fiber = read(CIQUAL_CODES.fiberG, "fiberG");

  let energy = read(CIQUAL_CODES.energyKcal, "energyKcal");
  let energyDerived = false;
  if (energy === null) {
    energy = read("333", "energyKcal");
  }
  if (energy === null) {
    energy = atwater(protein, carbohydrate, fat, fiber);
    if (energy !== null) {
      energyDerived = true;
      flags.push("energyKcal:atwater");
    }
  }

  let salt = read(CIQUAL_CODES.saltG, "saltG");
  const sodium = read("10110", "saltG");
  const saltFromSodium = sodium !== null ? round((sodium * 2.5) / 1000) : null;
  let saltDetail: CiqualExtraction["saltDetail"] = null;

  if (salt === null && saltFromSodium !== null) {
    salt = saltFromSodium;
    flags.push("saltG:sodium");
  } else if (salt !== null && saltFromSodium !== null) {
    saltDetail = { ciqual: salt, fromSodium: saltFromSodium };
    if (Math.abs(salt - saltFromSodium) > Math.max(0.01, salt * 0.2)) {
      flags.push("saltG:incoherent");
    }
  }

  return {
    values: {
      energyKcal: energy,
      proteinG: protein,
      carbohydrateG: carbohydrate,
      sugarsG: sugars,
      fatG: fat,
      saturatedFatG: saturatedFat,
      fiberG: fiber,
      saltG: salt,
    },
    energyDerived,
    flags,
    hasComposition: composition !== undefined,
    saltDetail,
  };
}

/** Énergie Atwater (kcal/100 g) : 4 P + 4 G + 9 L + 2 fibres. */
export function atwater(
  protein: number | null,
  carbohydrate: number | null,
  fat: number | null,
  fiber: number | null,
): number | null {
  if (protein === null || carbohydrate === null || fat === null) return null;
  return round(4 * protein + 4 * carbohydrate + 9 * fat + 2 * (fiber ?? 0), 1);
}

/** Contrôles de plausibilité d'une ligne. */
export function validateValues(
  values: Values,
  context: string,
  options: { skipAtwater?: boolean } = {},
): Issue[] {
  const issues: Issue[] = [];

  const check = (field: Field, min: number, max: number): void => {
    const value = values[field];
    if (value === null) return;
    if (!Number.isFinite(value)) {
      issues.push({
        level: "error",
        message: `${context}: ${field} n'est pas un nombre`,
      });
    } else if (value < min || value > max) {
      issues.push({
        level: "error",
        message: `${context}: ${field}=${value} hors bornes [${min}, ${max}]`,
      });
    }
  };

  check("energyKcal", 0, 900);
  for (const field of [
    "proteinG",
    "carbohydrateG",
    "sugarsG",
    "fatG",
    "saturatedFatG",
    "fiberG",
    "saltG",
  ] as const) {
    check(field, 0, 100);
  }

  if (
    values.sugarsG !== null &&
    values.carbohydrateG !== null &&
    values.sugarsG > values.carbohydrateG + 2
  ) {
    issues.push({
      level: "warning",
      message: `${context}: sucres ${values.sugarsG} > glucides ${values.carbohydrateG}`,
    });
  }

  if (
    values.saturatedFatG !== null &&
    values.fatG !== null &&
    values.saturatedFatG > values.fatG + 2
  ) {
    issues.push({
      level: "warning",
      message: `${context}: AGS ${values.saturatedFatG} > lipides ${values.fatG}`,
    });
  }

  if (
    values.proteinG !== null &&
    values.carbohydrateG !== null &&
    values.fatG !== null
  ) {
    const sum = values.proteinG + values.carbohydrateG + values.fatG;
    if (sum > 105) {
      issues.push({
        level: "warning",
        message: `${context}: somme P+G+L=${round(sum, 1)} > 105 g/100 g`,
      });
    }
  }

  if (
    !options.skipAtwater &&
    values.energyKcal !== null &&
    values.proteinG !== null &&
    values.carbohydrateG !== null &&
    values.fatG !== null
  ) {
    const expected =
      4 * values.proteinG +
      4 * values.carbohydrateG +
      9 * values.fatG +
      2 * (values.fiberG ?? 0);
    const tolerance = Math.max(30, expected * 0.25);
    if (Math.abs(values.energyKcal - expected) > tolerance) {
      issues.push({
        level: "warning",
        message: `${context}: Atwater ${round(expected, 1)} vs énergie ${values.energyKcal} (écart ${round(values.energyKcal - expected, 1)})`,
      });
    }
  }

  return issues;
}

export function emptyValues(): Values {
  return {
    energyKcal: null,
    proteinG: null,
    carbohydrateG: null,
    sugarsG: null,
    fatG: null,
    saturatedFatG: null,
    fiberG: null,
    saltG: null,
  };
}
