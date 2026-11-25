/**
 * `UnitConverter.normalize` — règles existantes et pièces ajoutées pour le
 * calcul nutrition / coût.
 *
 * Ce fichier verrouille deux choses :
 * 1. les conversions existantes ne bougent pas (portage du template Hugo) ;
 * 2. les pièces ajoutées (œuf, banane, pomme de terre, chou, patate douce) sont
 *    converties, et leurs variétés de poids incompatible ne le sont pas.
 *
 * Les bottes ne sont volontairement pas converties ici : leur poids dépend de
 * l'herbe et vit dans `recipes/ingredient-quantities.ts`.
 */

import { describe, it, expect } from "vitest";
import { UnitConverter } from "../UnitConverter";

interface ConversionCase {
  label: string;
  quantity: number;
  unit: string;
  name: string;
  expectedQuantity: number;
  expectedUnit: string;
  hasConversion: boolean;
}

const EXISTING_RULES: ConversionCase[] = [
  {
    label: "unité → oignon 120 g",
    quantity: 2,
    unit: "unité",
    name: "Oignon",
    expectedQuantity: 240,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "unité → tomate 120 g",
    quantity: 1,
    unit: "unité",
    name: "Tomate",
    expectedQuantity: 120,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "gousse → ail 6,5 g",
    quantity: 3,
    unit: "gousse·s",
    name: "Ail",
    expectedQuantity: 19.5,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "tête → ail 80 g",
    quantity: 1,
    unit: "tête·s",
    name: "Ail",
    expectedQuantity: 80,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "pincée → 0,4 g",
    quantity: 2,
    unit: "pincées",
    name: "Sel",
    expectedQuantity: 0.8,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "café de sucre → 5 g",
    quantity: 1,
    unit: "café",
    name: "Sucre",
    expectedQuantity: 5,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "café de poivre → 2,5 g",
    quantity: 1,
    unit: "café",
    name: "Poivre",
    expectedQuantity: 2.5,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "soupe de farine → 10 g",
    quantity: 1,
    unit: "cuillère à soupe",
    name: "Farine",
    expectedQuantity: 10,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "soupe d'huile → 15 ml",
    quantity: 1,
    unit: "cuillère à soupe",
    name: "Huile d'olive",
    expectedQuantity: 15,
    expectedUnit: "ml",
    hasConversion: true,
  },
  {
    label: "kg → grammes",
    quantity: 2,
    unit: "kg",
    name: "",
    expectedQuantity: 2000,
    expectedUnit: "gr.",
    hasConversion: false,
  },
  {
    label: "l. → millilitres",
    quantity: 1.5,
    unit: "l.",
    name: "",
    expectedQuantity: 1500,
    expectedUnit: "ml",
    hasConversion: false,
  },
  {
    label: "gr. inchangé",
    quantity: 100,
    unit: "gr.",
    name: "",
    expectedQuantity: 100,
    expectedUnit: "gr.",
    hasConversion: false,
  },
  {
    label: "ml inchangé",
    quantity: 250,
    unit: "ml",
    name: "",
    expectedQuantity: 250,
    expectedUnit: "ml",
    hasConversion: false,
  },
  {
    label: "concombre 200 g (règle existante)",
    quantity: 1,
    unit: "unité",
    name: "Concombre",
    expectedQuantity: 200,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "unité sans règle pièce",
    quantity: 2,
    unit: "unité",
    name: "Mangue",
    expectedQuantity: 2,
    expectedUnit: "unité",
    hasConversion: false,
  },
  {
    label: "bottes non converties ici",
    quantity: 1,
    unit: "bottes",
    name: "Persil",
    expectedQuantity: 1,
    expectedUnit: "bottes",
    hasConversion: false,
  },
];

const ADDED_PIECES: ConversionCase[] = [
  {
    label: "œuf 50 g",
    quantity: 1,
    unit: "unité",
    name: "Œuf",
    expectedQuantity: 50,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "œufs pluriel",
    quantity: 2,
    unit: "unité",
    name: "Œufs",
    expectedQuantity: 100,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "oeuf sans ligature",
    quantity: 1,
    unit: "unité",
    name: "Oeuf",
    expectedQuantity: 50,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "banane 120 g",
    quantity: 1,
    unit: "unité",
    name: "Banane",
    expectedQuantity: 120,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "pomme de terre 150 g",
    quantity: 1,
    unit: "unité",
    name: "Pomme de terre",
    expectedQuantity: 150,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "pommes de terre pluriel",
    quantity: 3,
    unit: "unité",
    name: "Pommes de terre",
    expectedQuantity: 450,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "patate douce 200 g",
    quantity: 1,
    unit: "unité",
    name: "Patate douce",
    expectedQuantity: 200,
    expectedUnit: "gr.",
    hasConversion: true,
  },
  {
    label: "chou vert 800 g",
    quantity: 1,
    unit: "unité",
    name: "Chou vert",
    expectedQuantity: 800,
    expectedUnit: "gr.",
    hasConversion: true,
  },
];

const NOT_CONVERTED: ConversionCase[] = [
  {
    label: "œuf de caille : poids incompatible",
    quantity: 1,
    unit: "unité",
    name: "Œuf de caille",
    expectedQuantity: 1,
    expectedUnit: "unité",
    hasConversion: false,
  },
  {
    label: "chou de Bruxelles : poids incompatible",
    quantity: 1,
    unit: "unité",
    name: "Chou de Bruxelles",
    expectedQuantity: 1,
    expectedUnit: "unité",
    hasConversion: false,
  },
  {
    label: "chou-fleur : pas de poids pièce retenu",
    quantity: 1,
    unit: "unité",
    name: "Chou-fleur",
    expectedQuantity: 1,
    expectedUnit: "unité",
    hasConversion: false,
  },
  {
    label: "banane plantain : poids incompatible",
    quantity: 1,
    unit: "unité",
    name: "Banane plantain",
    expectedQuantity: 1,
    expectedUnit: "unité",
    hasConversion: false,
  },
  {
    label: "pomme (fruit) : pas de règle pièce",
    quantity: 1,
    unit: "unité",
    name: "Pomme",
    expectedQuantity: 1,
    expectedUnit: "unité",
    hasConversion: false,
  },
];

function runCase(testCase: ConversionCase): void {
  const result = UnitConverter.normalize(
    testCase.quantity,
    testCase.unit,
    testCase.name,
  );
  expect(result.quantity).toBeCloseTo(testCase.expectedQuantity, 10);
  expect(result.unit).toBe(testCase.expectedUnit);
  expect(result.hasConversion).toBe(testCase.hasConversion);
}

describe("UnitConverter.normalize — règles existantes", () => {
  it.each(EXISTING_RULES)("$label", runCase);
});

describe("UnitConverter.normalize — pièces ajoutées (nutrition / coût)", () => {
  it.each(ADDED_PIECES)("$label", runCase);
});

describe("UnitConverter.normalize — variétés non converties", () => {
  it.each(NOT_CONVERTED)("$label", runCase);
});
