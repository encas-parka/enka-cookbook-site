/**
 * config.ts — données de démonstration de `seed:demo`.
 *
 * Pur : aucune dépendance PocketBase. Ce module est importable par les tests
 * (`plan.test.ts`) et, si la page démo publique revient un jour, par un
 * adapter serveur JSVM sans réécrire les scénarios.
 *
 * Les offsets sont exprimés en jours par rapport à J (jour d'exécution) : les
 * dates sont recalculées à chaque run, la démo reste donc cohérente.
 */

import {
  MATERIEL_CATALOG,
  type CatalogType,
} from "../../svelte-app/src/lib/constants/materiel-catalog.ts";

export const TEAM_NAME = "Demo-0000";
export const TEAM_MARKER = "seed:demo";
export const TEAM_DESCRIPTION = `${TEAM_MARKER} — données de démonstration générées par scripts_dev/seed-demo ; nettoyage via bun run seed:demo:clean`;
export const EVENT_PREFIX = "[Démo]";

/**
 * Variables d'environnement (scripts_dev/.env.local) portant l'email de chaque
 * responsable. Les valeurs sont résolues à la frontière du script (`index.ts`),
 * laissant ce module pur et importable sans environnement.
 */
export const DEV_EMAIL_ENV = {
  ghalb: "DEV_EMAIL_GHALB",
  qaldek: "DEV_EMAIL_QALDEK",
} as const;

export type ResponsibleKey = keyof typeof DEV_EMAIL_ENV;
export const RESPONSIBLE_KEYS = Object.keys(DEV_EMAIL_ENV) as ResponsibleKey[];

export type RecipeTypeR = "entree" | "plat" | "dessert" | "autre";

// =============================================================================
// MATÉRIEL — sous-ensemble du catalogue de l'app
// =============================================================================

/**
 * Nombre d'items retenus par type. Le total (37) dépasse la trentaine
 * demandée et couvre les huit types du catalogue.
 */
const CATALOG_PICKS: Record<CatalogType, number> = {
  cooking: 6,
  dish: 6,
  gaz: 4,
  electronic: 4,
  other: 6,
  tools: 4,
  hygiene: 3,
  manual: 4,
};

const LOCATION_BY_TYPE: Record<CatalogType, string> = {
  cooking: "Cuisine",
  dish: "Vaisselle",
  gaz: "Stock gaz",
  electronic: "Local technique",
  other: "Stock",
  tools: "Atelier",
  hygiene: "Hygiène",
  manual: "Cuisine",
};

const QUANTITY_BASE: Record<CatalogType, number> = {
  cooking: 4,
  dish: 60,
  gaz: 3,
  electronic: 2,
  other: 4,
  tools: 2,
  hygiene: 20,
  manual: 3,
};

/** Écart de quantité entre deux items d'un même type (variété de stock). */
const QUANTITY_STEP: Record<CatalogType, number> = {
  cooking: 2,
  dish: 40,
  gaz: 2,
  electronic: 1,
  other: 4,
  tools: 1,
  hygiene: 10,
  manual: 2,
};

export interface MaterialSpec {
  /** Clé stable référencée par les scénarios de prêt (ex. `cooking-1`). */
  key: string;
  name: string;
  type: CatalogType;
  quantity: number;
  repairQuantity: number;
  location: string;
}

/**
 * Sélectionne les matériels dans le catalogue de l'app et leur attribue une
 * quantité, un emplacement et un stock en réparation variés.
 */
export function buildMaterialSpecs(
  catalog: readonly { name: string; type: CatalogType }[] = MATERIEL_CATALOG,
): MaterialSpec[] {
  const specs: MaterialSpec[] = [];
  for (const type of Object.keys(CATALOG_PICKS) as CatalogType[]) {
    const picks = catalog
      .filter((item) => item.type === type)
      .slice(0, CATALOG_PICKS[type]);
    picks.forEach((item, index) => {
      specs.push({
        key: `${type}-${index}`,
        name: item.name,
        type,
        quantity: QUANTITY_BASE[type] + index * QUANTITY_STEP[type],
        // Un item sur cinq environ est immobilisé en réparation.
        repairQuantity: index > 0 && index % 5 === 0 ? 1 : 0,
        location: LOCATION_BY_TYPE[type],
      });
    });
  }
  return specs;
}

// =============================================================================
// ÉVÉNEMENTS ET REPAS
// =============================================================================

export interface MealScenario {
  /** Offset en jours par rapport à J. */
  offset: number;
  /** Heure UTC du service (12 = déjeuner, 20 = dîner). */
  hour: number;
  guests: number;
  /** Un type de recette par entrée du menu. */
  recipeTypes: RecipeTypeR[];
}

export interface EventScenario {
  key: "past" | "current" | "upcoming";
  name: string;
  status: "confirmed";
  startOffset: number;
  endOffset: number;
  location: string;
  description: string;
  minContrib: number;
  createdBy: ResponsibleKey;
  meals: MealScenario[];
}

export const EVENT_SCENARIOS: EventScenario[] = [
  {
    key: "past",
    name: `${EVENT_PREFIX} Fête du village — passé`,
    status: "confirmed",
    startOffset: -14,
    endOffset: -13,
    location: "Place du village",
    description:
      "Événement passé (J-14 → J-13) : menus servis, courses livrées et matériel rendu.",
    minContrib: 10,
    createdBy: "ghalb",
    meals: [
      {
        offset: -14,
        hour: 20,
        guests: 90,
        recipeTypes: ["entree", "plat", "dessert"],
      },
      {
        offset: -13,
        hour: 12,
        guests: 110,
        recipeTypes: ["plat", "dessert"],
      },
    ],
  },
  {
    key: "current",
    name: `${EVENT_PREFIX} Marché de printemps — en cours`,
    status: "confirmed",
    startOffset: -1,
    endOffset: 1,
    location: "Ferme des Prés",
    description:
      "Événement en cours (J-1 → J+1) : repas du jour, courses en cours et prêts engagés.",
    minContrib: 10,
    createdBy: "ghalb",
    meals: [
      {
        offset: -1,
        hour: 20,
        guests: 80,
        recipeTypes: ["entree", "plat"],
      },
      {
        offset: 0,
        hour: 12,
        guests: 120,
        recipeTypes: ["plat", "dessert"],
      },
      {
        offset: 1,
        hour: 12,
        guests: 100,
        recipeTypes: ["plat"],
      },
    ],
  },
  {
    key: "upcoming",
    name: `${EVENT_PREFIX} Cantine solidaire — à venir`,
    status: "confirmed",
    startOffset: 10,
    endOffset: 12,
    location: "Salle des fêtes",
    description:
      "Événement à venir (J+10 → J+12) : menus planifiés, aucun achat encore engagé.",
    minContrib: 10,
    createdBy: "qaldek",
    meals: [
      {
        offset: 10,
        hour: 20,
        guests: 100,
        recipeTypes: ["entree", "plat", "plat", "dessert"],
      },
      {
        offset: 11,
        hour: 12,
        guests: 100,
        recipeTypes: ["plat", "dessert"],
      },
      {
        offset: 12,
        hour: 12,
        guests: 140,
        recipeTypes: ["plat"],
      },
    ],
  },
];

// =============================================================================
// PRODUITS ET ACHATS — événements passé et en cours uniquement
// =============================================================================

export type PurchaseStatus =
  "requested" | "ordered" | "pending" | "delivered" | "cancelled";

export interface PurchaseFixture {
  quantity: number;
  unit: string;
  price: number;
  store: string;
  who: ResponsibleKey;
  status: PurchaseStatus;
  orderOffset: number;
  deliveryOffset: number;
}

export interface ProductFixture {
  productName: string;
  productType: string;
  /** Besoin déclaré hors recettes, stocké dans `specs.quantity`. */
  quantity: number;
  unit: string;
  store: string;
  who: ResponsibleKey;
  stock?: { quantity: number; unit: string; notes: string };
  purchases: PurchaseFixture[];
}

/**
 * Produits manuels volontairement distincts des ingrédients des recettes :
 * ils s'ajoutent aux besoins calculés, sans entrer en collision avec le
 * reconciler des recettes.
 */
export const PRODUCT_FIXTURES: Record<"past" | "current", ProductFixture[]> = {
  past: [
    {
      productName: "Sacs poubelle 100 L",
      productType: "Entretien",
      quantity: 4,
      unit: "rouleau",
      store: "Bricomarché",
      who: "ghalb",
      stock: {
        quantity: 2,
        unit: "rouleau",
        notes: "Reste du stock associatif",
      },
      purchases: [
        {
          quantity: 4,
          unit: "rouleau",
          price: 12.4,
          store: "Bricomarché",
          who: "ghalb",
          status: "delivered",
          orderOffset: -20,
          deliveryOffset: -18,
        },
        {
          quantity: 4,
          unit: "rouleau",
          price: 13.1,
          store: "Bricomarché",
          who: "ghalb",
          status: "ordered",
          orderOffset: -17,
          deliveryOffset: -15,
        },
      ],
    },
    {
      productName: "Papier essuie-tout",
      productType: "Entretien",
      quantity: 12,
      unit: "rouleau",
      store: "Bricomarché",
      who: "qaldek",
      purchases: [
        {
          quantity: 12,
          unit: "rouleau",
          price: 9.6,
          store: "Bricomarché",
          who: "qaldek",
          status: "delivered",
          orderOffset: -19,
          deliveryOffset: -17,
        },
        {
          quantity: 6,
          unit: "rouleau",
          price: 5.2,
          store: "Bricomarché",
          who: "qaldek",
          status: "cancelled",
          orderOffset: -16,
          deliveryOffset: -14,
        },
      ],
    },
    {
      productName: "Glace pilée",
      productType: "Boissons",
      quantity: 20,
      unit: "kg",
      store: "Metro",
      who: "ghalb",
      purchases: [
        {
          quantity: 20,
          unit: "kg",
          price: 24.0,
          store: "Metro",
          who: "ghalb",
          status: "delivered",
          orderOffset: -18,
          deliveryOffset: -15,
        },
      ],
    },
  ],
  current: [
    {
      productName: "Éponges",
      productType: "Entretien",
      quantity: 30,
      unit: "unité",
      store: "Metro",
      who: "qaldek",
      stock: { quantity: 10, unit: "unité", notes: "Stock atelier" },
      purchases: [
        {
          quantity: 30,
          unit: "unité",
          price: 7.8,
          store: "Metro",
          who: "qaldek",
          status: "pending",
          orderOffset: -3,
          deliveryOffset: 0,
        },
        {
          quantity: 10,
          unit: "unité",
          price: 2.9,
          store: "Metro",
          who: "qaldek",
          status: "ordered",
          orderOffset: -2,
          deliveryOffset: 1,
        },
      ],
    },
    {
      productName: "Bois de chauffage",
      productType: "Autre",
      quantity: 50,
      unit: "bûche",
      store: "Scierie locale",
      who: "ghalb",
      purchases: [
        {
          quantity: 50,
          unit: "bûche",
          price: 75.0,
          store: "Scierie locale",
          who: "ghalb",
          status: "ordered",
          orderOffset: -4,
          deliveryOffset: 2,
        },
        {
          quantity: 25,
          unit: "bûche",
          price: 38.5,
          store: "Scierie locale",
          who: "ghalb",
          status: "delivered",
          orderOffset: -6,
          deliveryOffset: -1,
        },
      ],
    },
    {
      productName: "Sel fin",
      productType: "Épicerie",
      quantity: 5,
      unit: "kg",
      store: "Metro",
      who: "qaldek",
      purchases: [
        {
          quantity: 5,
          unit: "kg",
          price: 4.2,
          store: "Metro",
          who: "qaldek",
          status: "delivered",
          orderOffset: -2,
          deliveryOffset: 0,
        },
      ],
    },
  ],
};

// =============================================================================
// PRÊTS — pas de `asked` (non implémenté côté UI pour le moment)
// =============================================================================

export interface LoanItemScenario {
  /** Clé d'un `MaterialSpec` (ex. `cooking-1`). */
  materialKey: string;
  quantity: number;
  lost?: number;
  broken?: number;
}

export interface LoanScenario {
  key: string;
  label: string;
  status: "accepted" | "completed" | "returned" | "canceled" | "refused";
  responsible: ResponsibleKey;
  startOffset: number;
  endOffset: number;
  expectedOffset?: number;
  returnedOffset?: number;
  eventKey?: "past" | "current" | "upcoming";
  items: LoanItemScenario[];
  notes: string;
  returnNotes?: string;
}

export const LOAN_SCENARIOS: LoanScenario[] = [
  {
    key: "accepted-upcoming",
    label: "Accepté — à venir, hors événement",
    status: "accepted",
    responsible: "ghalb",
    startOffset: 5,
    endOffset: 7,
    items: [
      { materialKey: "cooking-1", quantity: 2 },
      { materialKey: "dish-0", quantity: 20 },
    ],
    notes: "Réservation à venir, non rattachée à un événement.",
  },
  {
    key: "accepted-upcoming-event",
    label: "Accepté — à venir, rattaché à l'événement à venir",
    status: "accepted",
    responsible: "qaldek",
    startOffset: 8,
    endOffset: 10,
    eventKey: "upcoming",
    items: [
      { materialKey: "gaz-0", quantity: 2 },
      { materialKey: "other-0", quantity: 4 },
    ],
    notes: "Matériel réservé pour la cantine solidaire.",
  },
  {
    key: "accepted-current-event",
    label: "Accepté — en cours, rattaché à l'événement en cours",
    status: "accepted",
    responsible: "ghalb",
    startOffset: -2,
    endOffset: 3,
    eventKey: "current",
    items: [
      { materialKey: "cooking-2", quantity: 3 },
      { materialKey: "dish-1", quantity: 40 },
    ],
    notes: "Prêt en cours, matériel sur place.",
  },
  {
    key: "accepted-overdue",
    label: "Accepté — en retard, retour annoncé",
    status: "accepted",
    responsible: "qaldek",
    startOffset: -10,
    endOffset: -2,
    // La promesse est dépassée ; la prévision, elle, reste future et
    // strictement postérieure à `endDate` (invariant du cycle de vie).
    expectedOffset: 2,
    items: [
      { materialKey: "electronic-0", quantity: 1 },
      { materialKey: "tools-0", quantity: 1 },
    ],
    notes: "Prêt échu : retour annoncé au-delà de la promesse.",
  },
  {
    key: "completed-past-event",
    label: "Retourné — rendu, rattaché à l'événement passé",
    status: "returned",
    responsible: "ghalb",
    startOffset: -20,
    endOffset: -12,
    returnedOffset: -11,
    eventKey: "past",
    items: [
      { materialKey: "cooking-3", quantity: 2 },
      { materialKey: "dish-2", quantity: 30 },
    ],
    notes: "Prêt rendu après la fête du village.",
    returnNotes: "Matériel rendu propre et complet.",
  },
  {
    key: "completed-past-event-losses",
    label: "Terminé — rendu avec pertes et casse",
    status: "completed",
    responsible: "qaldek",
    startOffset: -25,
    endOffset: -15,
    returnedOffset: -14,
    eventKey: "past",
    items: [
      { materialKey: "dish-3", quantity: 50, lost: 2, broken: 3 },
      { materialKey: "other-1", quantity: 4, broken: 1 },
    ],
    notes: "Retour avec pertes constatées sur la vaisselle.",
    returnNotes: "2 assiettes perdues, 3 cassées, 1 caisse cassée.",
  },
  {
    key: "canceled",
    label: "Annulé",
    status: "canceled",
    responsible: "qaldek",
    startOffset: -1,
    endOffset: 2,
    items: [{ materialKey: "cooking-4", quantity: 1 }],
    notes: "Annulé par l'emprunteur.",
  },
  {
    key: "refused",
    label: "Refusé",
    status: "refused",
    responsible: "ghalb",
    startOffset: -5,
    endOffset: -1,
    items: [{ materialKey: "tools-1", quantity: 2 }],
    notes: "Refusé : matériel indisponible sur la période.",
  },
];
