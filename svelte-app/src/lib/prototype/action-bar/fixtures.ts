/**
 * PROTOTYPE — données et vocabulaire de la barre d'actions (jetable).
 *
 * Deux hôtes réels : la liste de recettes et le matériel d'un event.
 * Aucune donnée réelle, aucune écriture, aucune dépendance aux stores.
 */

export type Context = "recipes" | "materiel";
export type SortDirection = "asc" | "desc";
export type RecipeScope = "all" | "mine" | "drafts";

export interface FacetOption {
  id: string;
  label: string;
}

export interface FacetGroup {
  id: string;
  label: string;
  options: FacetOption[];
}

export interface DemoItem {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  badgeClass: string;
  meta: string;
  facets: string[];
  owner: "me" | "other";
  draft: boolean;
  sortValues: Record<string, string | number>;
}

export const SEARCH_PLACEHOLDER: Record<Context, string> = {
  recipes: "Rechercher une recette…",
  materiel: "Rechercher du matériel…",
};

export const ADD_LABELS: Record<Context, string> = {
  recipes: "Créer une recette",
  materiel: "Ajouter",
};

export const SORT_OPTIONS: Record<Context, FacetOption[]> = {
  recipes: [
    { id: "title", label: "Titre" },
    { id: "updated", label: "Modifié" },
    { id: "created", label: "Créé" },
  ],
  materiel: [
    { id: "type", label: "Type" },
    { id: "name", label: "Nom" },
    { id: "where", label: "Lieu" },
  ],
};

export const DEFAULT_ACTIVE: Record<Context, string[]> = {
  recipes: ["type:dessert"],
  materiel: ["status:manquant"],
};

export const FACET_GROUPS: Record<Context, FacetGroup[]> = {
  recipes: [
    {
      id: "type",
      label: "Type",
      options: [
        { id: "type:entree", label: "Entrée" },
        { id: "type:plat", label: "Plat" },
        { id: "type:dessert", label: "Dessert" },
      ],
    },
    {
      id: "regime",
      label: "Régime",
      options: [
        { id: "regime:vegetarien", label: "Végétarien" },
        { id: "regime:sans-gluten", label: "Sans gluten" },
      ],
    },
    {
      id: "etat",
      label: "État",
      options: [
        { id: "etat:testee", label: "Testée" },
        { id: "etat:a-tester", label: "À tester" },
      ],
    },
    {
      id: "saison",
      label: "Saison",
      options: [
        { id: "saison:ete", label: "Été" },
        { id: "saison:hiver", label: "Hiver" },
      ],
    },
  ],
  materiel: [
    {
      id: "type",
      label: "Type",
      options: [
        { id: "type:table", label: "Table" },
        { id: "type:tente", label: "Tente" },
        { id: "type:cuisine", label: "Cuisine" },
        { id: "type:textile", label: "Textile" },
      ],
    },
    {
      id: "status",
      label: "Statut",
      options: [
        { id: "status:manquant", label: "Manquant" },
        { id: "status:partiel", label: "Partiel" },
        { id: "status:complet", label: "Complet" },
      ],
    },
    {
      id: "where",
      label: "Lieu",
      options: [
        { id: "where:stock-equipe", label: "Stock équipe" },
        { id: "where:cuisine", label: "Cuisine" },
        { id: "where:exterieur", label: "Extérieur" },
      ],
    },
    {
      id: "who",
      label: "Qui",
      options: [
        { id: "who:a-attribuer", label: "À attribuer" },
        { id: "who:equipe", label: "Équipe" },
        { id: "who:moi", label: "Moi" },
      ],
    },
  ],
};

const FACET_LABELS = new Map<string, string>();
for (const context of ["recipes", "materiel"] as const) {
  for (const group of FACET_GROUPS[context]) {
    for (const option of group.options) {
      FACET_LABELS.set(`${context}:${option.id}`, option.label);
    }
  }
}

export function labelForFacet(context: Context, id: string): string {
  return FACET_LABELS.get(`${context}:${id}`) ?? id;
}

export const RECIPE_ITEMS: DemoItem[] = [
  {
    id: "recipe-tarte",
    title: "Tarte au citron meringuée",
    subtitle: "Dessert · Camille",
    badge: "Testée",
    badgeClass: "badge-success",
    meta: "Modifiée il y a 2 jours · 4,8 ★",
    facets: ["type:dessert", "etat:testee"],
    owner: "me",
    draft: false,
    sortValues: {
      title: "Tarte au citron meringuée",
      updated: 2,
      created: 20,
    },
  },
  {
    id: "recipe-risotto",
    title: "Risotto aux champignons",
    subtitle: "Plat · Noé",
    badge: "Testée",
    badgeClass: "badge-success",
    meta: "Modifié il y a 5 jours · 4,5 ★",
    facets: ["type:plat", "etat:testee", "regime:vegetarien", "saison:hiver"],
    owner: "me",
    draft: false,
    sortValues: {
      title: "Risotto aux champignons",
      updated: 5,
      created: 18,
    },
  },
  {
    id: "recipe-curry",
    title: "Curry de pois chiches",
    subtitle: "Plat · Léa",
    badge: "Brouillon",
    badgeClass: "badge-warning",
    meta: "Modifié il y a 1 jour · non testé",
    facets: [
      "type:plat",
      "regime:vegetarien",
      "regime:sans-gluten",
      "etat:a-tester",
      "saison:hiver",
    ],
    owner: "other",
    draft: true,
    sortValues: {
      title: "Curry de pois chiches",
      updated: 1,
      created: 12,
    },
  },
  {
    id: "recipe-salade",
    title: "Salade de lentilles",
    subtitle: "Entrée · Camille",
    badge: "À tester",
    badgeClass: "badge-warning",
    meta: "Modifiée il y a 8 jours",
    facets: [
      "type:entree",
      "regime:vegetarien",
      "regime:sans-gluten",
      "etat:a-tester",
      "saison:ete",
    ],
    owner: "me",
    draft: false,
    sortValues: {
      title: "Salade de lentilles",
      updated: 8,
      created: 30,
    },
  },
  {
    id: "recipe-soupe",
    title: "Soupe à l'oignon",
    subtitle: "Entrée · Noé",
    badge: "Testée",
    badgeClass: "badge-success",
    meta: "Modifiée il y a 14 jours",
    facets: ["type:entree", "etat:testee", "saison:hiver"],
    owner: "other",
    draft: false,
    sortValues: {
      title: "Soupe à l'oignon",
      updated: 14,
      created: 40,
    },
  },
  {
    id: "recipe-brownie",
    title: "Brownie chocolat-noisette",
    subtitle: "Dessert · Léa",
    badge: "Brouillon",
    badgeClass: "badge-warning",
    meta: "Modifié il y a 3 jours · non testé",
    facets: ["type:dessert", "etat:a-tester"],
    owner: "me",
    draft: true,
    sortValues: {
      title: "Brownie chocolat-noisette",
      updated: 3,
      created: 10,
    },
  },
];

export const MATERIEL_ITEMS: DemoItem[] = [
  {
    id: "mat-tables",
    title: "Tables pliantes",
    subtitle: "Table · 3 / 5 couverts",
    badge: "Partiel",
    badgeClass: "badge-warning",
    meta: "Stock équipe · À attribuer",
    facets: [
      "type:table",
      "status:partiel",
      "where:stock-equipe",
      "who:a-attribuer",
    ],
    owner: "me",
    draft: false,
    sortValues: {
      type: "Table",
      name: "Tables pliantes",
      where: "Stock équipe",
    },
  },
  {
    id: "mat-barnum",
    title: "Barnum 3 × 3",
    subtitle: "Tente · 0 / 1 couvert",
    badge: "Manquant",
    badgeClass: "badge-error",
    meta: "Extérieur · Équipe",
    facets: ["type:tente", "status:manquant", "where:exterieur", "who:equipe"],
    owner: "other",
    draft: false,
    sortValues: { type: "Tente", name: "Barnum 3 × 3", where: "Extérieur" },
  },
  {
    id: "mat-bain-marie",
    title: "Bain-marie",
    subtitle: "Cuisine · 1 / 1 couvert",
    badge: "Complet",
    badgeClass: "badge-success",
    meta: "Cuisine · Moi",
    facets: ["type:cuisine", "status:complet", "where:cuisine", "who:moi"],
    owner: "me",
    draft: false,
    sortValues: { type: "Cuisine", name: "Bain-marie", where: "Cuisine" },
  },
  {
    id: "mat-nappes",
    title: "Nappes",
    subtitle: "Textile · 8 / 12 couverts",
    badge: "Partiel",
    badgeClass: "badge-warning",
    meta: "Stock équipe · À attribuer",
    facets: [
      "type:textile",
      "status:partiel",
      "where:stock-equipe",
      "who:a-attribuer",
    ],
    owner: "other",
    draft: false,
    sortValues: { type: "Textile", name: "Nappes", where: "Stock équipe" },
  },
  {
    id: "mat-glacieres",
    title: "Glacières",
    subtitle: "Cuisine · 0 / 2 couverts",
    badge: "Manquant",
    badgeClass: "badge-error",
    meta: "Stock équipe · Équipe",
    facets: [
      "type:cuisine",
      "status:manquant",
      "where:stock-equipe",
      "who:equipe",
    ],
    owner: "me",
    draft: false,
    sortValues: {
      type: "Cuisine",
      name: "Glacières",
      where: "Stock équipe",
    },
  },
  {
    id: "mat-chaises",
    title: "Chaises pliantes",
    subtitle: "Table · 0 / 30 couverts",
    badge: "Manquant",
    badgeClass: "badge-error",
    meta: "Stock équipe · À attribuer",
    facets: [
      "type:table",
      "status:manquant",
      "where:stock-equipe",
      "who:a-attribuer",
    ],
    owner: "other",
    draft: false,
    sortValues: {
      type: "Table",
      name: "Chaises pliantes",
      where: "Stock équipe",
    },
  },
];
