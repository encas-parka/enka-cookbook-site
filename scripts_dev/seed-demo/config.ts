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
    endOffset: 15,
    location: "Salle des fêtes",
    description:
      "Événement à venir (J+10 → J+15, 6 jours) : menus planifiés midi et soir, petits-déjeuners certains matins, aucun achat encore engagé.",
    minContrib: 10,
    createdBy: "qaldek",
    meals: [
      { offset: 10, hour: 12, guests: 90, recipeTypes: ["plat"] },
      {
        offset: 10,
        hour: 20,
        guests: 110,
        recipeTypes: ["entree", "plat", "dessert"],
      },
      { offset: 11, hour: 8, guests: 70, recipeTypes: ["entree"] },
      { offset: 11, hour: 12, guests: 120, recipeTypes: ["plat", "dessert"] },
      { offset: 11, hour: 20, guests: 130, recipeTypes: ["entree", "plat"] },
      { offset: 12, hour: 12, guests: 120, recipeTypes: ["plat"] },
      { offset: 12, hour: 20, guests: 130, recipeTypes: ["plat", "dessert"] },
      { offset: 13, hour: 8, guests: 70, recipeTypes: ["entree"] },
      { offset: 13, hour: 12, guests: 130, recipeTypes: ["entree", "plat"] },
      { offset: 13, hour: 20, guests: 140, recipeTypes: ["plat", "dessert"] },
      { offset: 14, hour: 12, guests: 130, recipeTypes: ["plat", "dessert"] },
      {
        offset: 14,
        hour: 20,
        guests: 140,
        recipeTypes: ["entree", "plat", "dessert"],
      },
      { offset: 15, hour: 8, guests: 80, recipeTypes: ["entree"] },
      { offset: 15, hour: 12, guests: 140, recipeTypes: ["plat"] },
      { offset: 15, hour: 20, guests: 150, recipeTypes: ["plat", "dessert"] },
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

// =============================================================================
// DOCUMENTS — teamdocs bimorphiques : doc d'équipe (teamId) ou d'événement
// (eventId + tags reliant aux pages produit / recette / tache / materiel)
// =============================================================================

export interface DocumentFixture {
  title: string;
  content: string;
  tags: string[];
  /** Absent : document d'équipe. Présent : document rattaché à cet événement. */
  eventKey?: "past" | "current" | "upcoming";
}

export const DOCUMENT_FIXTURES: DocumentFixture[] = [
  // --- Documents d'équipe ---
  {
    title: "Règles d'hygiène en cuisine",
    content:
      "# Hygiène\n\n- Lavage des mains avant chaque service.\n- Chaîne du froid : produits frais sous 4 °C.\n- Nettoyage des plans de travail entre deux préparations.",
    tags: ["hygiene"],
  },
  {
    title: "Contacts des bénévoles",
    content:
      "# Contacts\n\n- ghalb : coordinateur cuisine.\n- qaldek : logistique et matériel.\n- Urgences : 112.",
    tags: ["contacts"],
  },
  {
    title: "Consignes d'utilisation de la démo",
    content:
      "Données générées par `bun run seed:demo` dans l'équipe Demo-0000.\n\nRelancer le script rafraîchit les dates relatives à aujourd'hui ; `bun run seed:demo:clean` supprime tout.",
    tags: ["equipe"],
  },

  // --- Documents d'événement : tags reliant aux pages event ---
  {
    title: "Bilan des menus servis",
    content:
      "Deux services, 200 couverts au total. Les desserts sont partis en premier : prévoir 20 % de plus la prochaine fois.",
    tags: ["recette"],
    eventKey: "past",
  },
  {
    title: "Achats livrés et écarts de prix",
    content:
      "Tout a été livré sauf deux rouleaux de sacs poubelle, achetés en dépannage 0,70 € plus cher.",
    tags: ["produit"],
    eventKey: "past",
  },
  {
    title: "Retour du matériel prêté",
    content:
      "Matériel rendu propre et complet, sauf 2 assiettes perdues et 3 cassées (constatées au retour).",
    tags: ["materiel"],
    eventKey: "past",
  },
  {
    title: "Repas du jour : préparation",
    content:
      "120 couverts midi. Mise en place à partir de 9 h, service à 12 h.",
    tags: ["recette"],
    eventKey: "current",
  },
  {
    title: "Courses en cours",
    content:
      "Éponges en attente de livraison, bois de chauffage commandé. Sel fin réceptionné ce matin.",
    tags: ["produit"],
    eventKey: "current",
  },
  {
    title: "Tâches du jour",
    content:
      "- [ ] Sortir la vaisselle du stock\n- [ ] Vérifier les bouteilles de gaz\n- [ ] Ranger le local technique",
    tags: ["tache"],
    eventKey: "current",
  },
  {
    title: "Planning des menus",
    content:
      "Trois services du J+10 au J+12 : entrée + deux plats le premier soir, puis plat + dessert.",
    tags: ["recette"],
    eventKey: "upcoming",
  },
  {
    title: "Matériel à réserver",
    content:
      "Cuisinières, bouteilles de gaz et bidons grand format à réserver auprès de la salle des fêtes.",
    tags: ["materiel"],
    eventKey: "upcoming",
  },
];

// =============================================================================
// MATÉRIEL EVENT ET TÂCHES — événements en cours et à venir
// =============================================================================

export interface EventMaterielFixture {
  name: string;
  quantity: number;
  /** Mêmes 8 valeurs que `EventMaterielTypeOptions` (pb-generated). */
  type: CatalogType;
  /** Allocation fournie : absent = besoin non couvert (header `to_find` seul). */
  provided?: {
    quantity: number;
    who: ResponsibleKey;
    where: string;
    status?: "confirmed" | "to_check";
  };
}

/**
 * Matériel nécessaire par événement : couverts, ustensiles, gastro, four,
 * hygiène. Un header `to_find` porte le besoin ; l'allocation (même nom,
 * `groupId` du header) porte ce qui est fourni et par qui.
 */
export const EVENT_MATERIEL_FIXTURES: Record<
  "current" | "upcoming",
  EventMaterielFixture[]
> = {
  current: [
    // Couverts
    {
      name: "Assiettes plates",
      quantity: 150,
      type: "dish",
      provided: { quantity: 150, who: "ghalb", where: "Cuisine" },
    },
    {
      name: "Assiettes à dessert",
      quantity: 120,
      type: "dish",
      provided: { quantity: 120, who: "ghalb", where: "Cuisine" },
    },
    {
      name: "Fourchettes",
      quantity: 150,
      type: "dish",
      provided: { quantity: 150, who: "ghalb", where: "Cuisine" },
    },
    {
      name: "Couteaux",
      quantity: 150,
      type: "dish",
      provided: {
        quantity: 120,
        who: "ghalb",
        where: "Cuisine",
        status: "to_check",
      },
    },
    { name: "Cuillères", quantity: 150, type: "dish" },
    {
      name: "Verres",
      quantity: 200,
      type: "dish",
      provided: { quantity: 200, who: "qaldek", where: "Stock" },
    },
    // Ustensiles
    {
      name: "Casseroles",
      quantity: 6,
      type: "cooking",
      provided: { quantity: 6, who: "ghalb", where: "Cuisine" },
    },
    {
      name: "Poêles",
      quantity: 4,
      type: "cooking",
      provided: {
        quantity: 3,
        who: "ghalb",
        where: "Cuisine",
        status: "to_check",
      },
    },
    {
      name: "Marmites",
      quantity: 2,
      type: "cooking",
      provided: { quantity: 2, who: "qaldek", where: "Cuisine" },
    },
    {
      name: "Louches",
      quantity: 4,
      type: "manual",
      provided: { quantity: 4, who: "ghalb", where: "Cuisine" },
    },
    { name: "Planches à découper", quantity: 6, type: "manual" },
    {
      name: "Couteaux de cuisine",
      quantity: 4,
      type: "tools",
      provided: { quantity: 4, who: "ghalb", where: "Atelier" },
    },
    // Gastro
    {
      name: "Bacs gastronormes",
      quantity: 12,
      type: "other",
      provided: { quantity: 12, who: "qaldek", where: "Local technique" },
    },
    {
      name: "Chambre chaude",
      quantity: 1,
      type: "electronic",
      provided: { quantity: 1, who: "qaldek", where: "Cuisine" },
    },
    { name: "Thermomètres à sonde", quantity: 2, type: "electronic" },
    // Four
    {
      name: "Four à convection",
      quantity: 2,
      type: "cooking",
      provided: { quantity: 2, who: "ghalb", where: "Cuisine" },
    },
    // Hygiène
    {
      name: "Torchons",
      quantity: 30,
      type: "hygiene",
      provided: { quantity: 30, who: "ghalb", where: "Cuisine" },
    },
    {
      name: "Gants",
      quantity: 2,
      type: "hygiene",
      provided: { quantity: 2, who: "qaldek", where: "Stock" },
    },
  ],
  upcoming: [
    // Couverts
    {
      name: "Assiettes plates",
      quantity: 300,
      type: "dish",
      provided: {
        quantity: 150,
        who: "qaldek",
        where: "Salle des fêtes",
        status: "to_check",
      },
    },
    { name: "Assiettes creuses", quantity: 150, type: "dish" },
    { name: "Fourchettes", quantity: 300, type: "dish" },
    { name: "Couteaux", quantity: 300, type: "dish" },
    { name: "Cuillères", quantity: 300, type: "dish" },
    {
      name: "Verres",
      quantity: 400,
      type: "dish",
      provided: {
        quantity: 200,
        who: "qaldek",
        where: "Salle des fêtes",
        status: "to_check",
      },
    },
    // Ustensiles
    {
      name: "Marmites",
      quantity: 4,
      type: "cooking",
      provided: {
        quantity: 2,
        who: "ghalb",
        where: "Cuisine",
        status: "to_check",
      },
    },
    { name: "Casseroles", quantity: 8, type: "cooking" },
    { name: "Poêles", quantity: 6, type: "cooking" },
    { name: "Louches", quantity: 6, type: "manual" },
    { name: "Planches à découper", quantity: 10, type: "manual" },
    // Gastro
    {
      name: "Bacs gastronormes",
      quantity: 24,
      type: "other",
      provided: {
        quantity: 12,
        who: "qaldek",
        where: "Local technique",
        status: "to_check",
      },
    },
    { name: "Chambre chaude", quantity: 2, type: "electronic" },
    { name: "Thermoplongeurs", quantity: 2, type: "electronic" },
    // Four
    { name: "Four à convection", quantity: 3, type: "cooking" },
    // Hygiène
    { name: "Torchons", quantity: 60, type: "hygiene" },
    { name: "Gants", quantity: 4, type: "hygiene" },
  ],
};

export type TodoTaskOn = "beforeEvent" | "onEvent" | "afterEvent";
export type TodoStatus =
  "todo" | "done" | "waiting" | "canceled" | "inprogress";
export type TodoPriority = "low" | "medium" | "high";

export interface TodoFixture {
  task: string;
  /** `null` = moment non précisé : échéance libre. */
  taskOn: TodoTaskOn | null;
  description?: string;
  priority?: TodoPriority;
  status?: TodoStatus;
  requiredPeopleNb?: number;
  /** Offset en jours pour l'échéance (`dueDate`), relatif à J. */
  dueOffset?: number;
  assignedTo?: ResponsibleKey[];
}

/**
 * Listes prédéfinies de l'app (onglet « Listes prédéfinies » du modal de
 * tâche) : copie de EventTodoModal.svelte, que le seed ne peut pas importer
 * (constante locale au composant). La liste complète fait 13 tâches.
 */
/** Clé du groupe « non précisé » dans les listes prédéfinies (`taskOn: null`). */
export type TodoPredefinedKey = TodoTaskOn | "unspecified";

export const PREDEFINED_TODO_TASKS: Record<
  TodoPredefinedKey,
  readonly string[]
> = {
  unspecified: ["Coordination", "Gestion matos"],
  beforeEvent: [
    "Gestion de l'approvisionnement / courses",
    "Choix des recettes/menus",
    "Communication (mail, texto, affiches)",
    "Préparation Matos",
  ],
  onEvent: ["Préparations des recettes", "Service", "Rangement", "Vaisselle"],
  afterEvent: ["Retour matos", "Démontage cuisine", "Gestion des restes"],
};

const DUE_OFFSET_BY_TASK_ON: Record<TodoPredefinedKey, number> = {
  // Non précisé : échéance libre (ici dans la fenêtre → affichée « pendant »).
  unspecified: 12,
  beforeEvent: 5,
  onEvent: 10,
  afterEvent: 16,
};

/** La liste prédéfinie complète, prête à semer sur l'événement à venir. */
function buildUpcomingTodos(): TodoFixture[] {
  return (Object.keys(PREDEFINED_TODO_TASKS) as TodoPredefinedKey[]).flatMap(
    (key) =>
      PREDEFINED_TODO_TASKS[key].map((task, index) => ({
        task,
        taskOn: key === "unspecified" ? null : key,
        status: "todo" as TodoStatus,
        priority: key === "beforeEvent" ? "high" : "medium",
        dueOffset: DUE_OFFSET_BY_TASK_ON[key] + index,
        requiredPeopleNb: key === "onEvent" ? 2 : 1,
      })),
  );
}

export const TODO_FIXTURES: Record<"current" | "upcoming", TodoFixture[]> = {
  current: [
    {
      task: "Gestion de l'approvisionnement / courses",
      taskOn: "beforeEvent",
      status: "done",
      priority: "high",
      dueOffset: -3,
      assignedTo: ["qaldek"],
      requiredPeopleNb: 2,
    },
    {
      task: "Choix des recettes/menus",
      taskOn: "beforeEvent",
      status: "done",
      priority: "medium",
      dueOffset: -5,
      assignedTo: ["ghalb"],
    },
    {
      task: "Coordination",
      taskOn: null,
      status: "inprogress",
      priority: "high",
      dueOffset: -1,
      assignedTo: ["ghalb"],
      requiredPeopleNb: 2,
    },
    {
      task: "Communication (mail, texto, affiches)",
      taskOn: "beforeEvent",
      status: "done",
      priority: "low",
      dueOffset: -4,
    },
    {
      task: "Préparations des recettes",
      taskOn: "onEvent",
      status: "inprogress",
      priority: "high",
      dueOffset: 0,
      assignedTo: ["ghalb", "qaldek"],
      requiredPeopleNb: 3,
      description: "Mise en place du service du midi",
    },
    {
      task: "Service",
      taskOn: "onEvent",
      status: "todo",
      priority: "medium",
      dueOffset: 0,
      requiredPeopleNb: 2,
    },
    {
      task: "Vaisselle",
      taskOn: "onEvent",
      status: "waiting",
      priority: "low",
      dueOffset: 1,
    },
    {
      task: "Gestion des restes",
      taskOn: "afterEvent",
      status: "todo",
      priority: "medium",
      dueOffset: 1,
      assignedTo: ["qaldek"],
    },
  ],
  upcoming: buildUpcomingTodos(),
};

// =============================================================================
// PAGE PUBLIQUE D'ÉQUIPE, DEMANDES DE CONTACT ET ÉVÉNEMENT PUBLIÉ
// =============================================================================

/**
 * Page publique de l'équipe démo : publiée en deux temps (création brouillon —
 * le hook force `published = false` — puis `update { published: true }`).
 * Le nom public et la ville vivent sur la page, plus sur l'équipe.
 * `contactEmail` de dev en `.test` : aucune adresse réelle.
 */
export interface TeamPageFixture {
  name: string;
  city: string;
  summary: string;
  body: string;
  region: string;
  contactEmail: string;
  contactFormEnabled: boolean;
}

export const TEAM_PAGE_FIXTURE: TeamPageFixture = {
  name: "Cantine Démo",
  city: "Lille",
  summary:
    "Cantine solidaire de démonstration : repas partagés, matériel prêté et événements ouverts aux bénévoles.",
  body: [
    "Nous cuisinons ensemble pour les événements du quartier, avec du matériel mutualisé et des menus de saison.",
    "",
    "Vous voulez cuisiner avec nous ou organiser un repas ? Écrivez-nous via le formulaire de contact de cette page.",
  ].join("\n"),
  region: "hauts-de-france",
  contactEmail: "equipe-demo@example.test",
  contactFormEnabled: true,
};

/**
 * Deux demandes de contact de démonstration aux statuts distincts : une
 * nouvelle (`new`) et une déjà traitée avec une réponse (`answered`).
 */
export interface ContactRequestReplyFixture {
  /** Offset en jours par rapport à J. */
  offset: number;
  /** Heure UTC de la réponse. */
  hour: number;
  byName: ResponsibleKey;
  body: string;
}

export interface ContactRequestFixture {
  key: "new" | "answered";
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  status: "new" | "answered";
  replyToken: string;
  reply?: ContactRequestReplyFixture;
}

export const CONTACT_REQUEST_FIXTURES: ContactRequestFixture[] = [
  {
    key: "new",
    senderName: "Camille Durand",
    senderEmail: "camille.durand@example.test",
    subject: "Fête de quartier",
    message:
      "Bonjour, nous organisons une fête de quartier samedi prochain et cherchons une équipe pour préparer un repas pour une centaine de personnes. Seriez-vous disponibles ?",
    status: "new",
    replyToken: "DemoContactReplyToken00000000001",
  },
  {
    key: "answered",
    senderName: "Léa Martin",
    senderEmail: "lea.martin@example.test",
    subject: "Brunch associatif",
    message:
      "Bonjour, notre association organise un brunch le mois prochain. Proposez-vous ce type de prestation ?",
    status: "answered",
    replyToken: "DemoContactReplyToken00000000002",
    reply: {
      offset: -1,
      hour: 9,
      byName: "ghalb",
      body: "Bonjour Léa, merci pour votre message. Oui, nous pouvons préparer un brunch pour votre association : dites-nous la date et le nombre de convives.",
    },
  },
];

/**
 * Événement démo publié : l'événement confirmé à venir (`upcoming`) est coché
 * `listedPublicly` avec des champs publics distincts de ses champs internes
 * (dates publiques plus courtes, lieu du service distinct du lieu de cuisine).
 */
export interface PublicEventFixture {
  eventKey: "upcoming";
  publicDescription: string;
  publicStartOffset: number;
  publicEndOffset?: number;
  publicLocation: string;
}

export const PUBLIC_EVENT_FIXTURE: PublicEventFixture = {
  eventKey: "upcoming",
  publicDescription:
    "Nous cuisinerons pour la cantine solidaire du quartier : plats maison servis sur place le midi et le soir.",
  publicStartOffset: 10,
  publicEndOffset: 12,
  publicLocation: "Place de la mairie",
};
