/**
 * Dictionnaire de détection du matériel nécessaire d'une recette — source TS
 * curatée, livrée avec l'app (ni donnée PocketBase, ni alias du catalogue).
 *
 * Les `aliases` de `MATERIEL_CATALOG` restent des ponts de recherche
 * (ADR 0022/0024) : les coupler à la détection ferait bouger la recherche et
 * ne porterait ni conjugaisons ni vocabulaire de geste. Ce dictionnaire vit à
 * côté et vise uniquement des mains du catalogue ou des besoins génériques
 * (jamais une variante précise).
 *
 * Les motifs s'appliquent au texte FOLDÉ (`foldIngredientText`) et à une
 * phrase/ligne à la fois : accents et ligatures retirés, ponctuation et
 * retours ligne remplacés par des espaces, minuscules. Les cibles sont des
 * slugs (`materiel-catalog.ts` ou `materiel-generic-needs.ts`).
 */
export interface MaterielTextHint {
  /** Slugs des cibles proposées (mains ou besoins génériques). */
  targets: string[];
  /** Motifs regex (sources) appliqués au texte foldé d'une phrase. */
  patterns: string[];
  /**
   * Motifs qui annulent la détection de la phrase entière (ex. « four gastro »
   * désigne le four, pas le bac gastro).
   */
  excludePatterns?: string[];
  /**
   * Cibles considérées pour la couverture (défaut : `targets`). Sert au
   * déclencheur générique « gastro » nu : n'importe quelle taille déjà
   * déclarée le satisfait, alors que la proposition reste `gastro-1-1`.
   */
  coverageTargets?: string[];
}

export interface MaterielCategoryHint {
  /** Slugs des cibles proposées (mains ou besoins génériques). */
  targets: string[];
  /** Libellés de catégorie de recette (`recipe.categories`), foldés à l'usage. */
  categories: string[];
}

/** Tailles de gastro du catalogue ; le `/` foldé devient un espace. */
const GASTRO_SIZES = ["1-1", "1-2", "1-3", "1-4", "1-6", "1-9"] as const;

export const MATERIEL_TEXT_HINTS: MaterielTextHint[] = [
  {
    targets: ["four"],
    patterns: ["\\bfours?\\b", "\\benfourn\\w*", "\\bdefourn\\w*"],
  },
  {
    targets: ["friteuse"],
    patterns: ["\\bfriteuses?\\b", "\\bfriture\\b", "\\bfrire\\b"],
  },
  {
    targets: ["frigo"],
    patterns: [
      "\\bfrigo\\b",
      "\\brefrigerateurs?\\b",
      "\\bchambres? froides?\\b",
    ],
  },
  {
    targets: ["mixer-plongeant", "robocoupe"],
    patterns: [
      "\\bmix(?:er|ez|e|ee|es|ees|age|ant)\\b",
      "\\bmixeurs?\\b",
      "\\bmixeurs? plongeants?\\b",
    ],
  },
  {
    targets: ["fouet"],
    patterns: [
      "\\bfouets?\\b",
      "\\bfouett\\w*",
      "\\bbatt(?:re|ez|u|ue|us|ues|eur|eurs|ement)\\b",
    ],
  },
  {
    targets: ["hachoir"],
    patterns: ["\\bhachoirs?\\b"],
  },
  {
    targets: ["moule"],
    patterns: [
      "\\bmoule\\b",
      "\\bmoules? a (?:cake|tarte|muffin|gateau|pain|brioche|manque)\\b",
    ],
  },
  {
    targets: ["rouleau-a-patisserie"],
    patterns: [
      "\\betale(?:r|z|e|es|nt)?\\b.{0,40}\\bpates?\\b",
      "\\babaiss(?:er|ez|e|age)\\b.{0,40}\\bpates?\\b",
      "\\brouleaux? a patisserie\\b",
    ],
  },
  {
    targets: ["trepied-gaz"],
    patterns: [
      "\\ba feu\\b",
      "\\bau feu\\b",
      "\\bdu feu\\b",
      "\\bsur le feu\\b",
      "\\bmijot(?:er|ez|e|age|ement)\\b",
      "\\bgaziniere\\b",
      "\\brechauds?\\b",
      "\\btrepieds?\\b",
      "\\bbruleurs?\\b",
    ],
  },
  {
    targets: ["gamelle"],
    patterns: [
      "\\bgamelles?\\b",
      "\\bmarmites?\\b",
      "\\bmarmittes?\\b",
      "\\bfaitouts?\\b",
    ],
  },
  {
    targets: ["essoreuse-a-salade"],
    patterns: [
      "\\bessoreuses?\\b",
      "\\bessorer\\b.{0,30}\\bsalade\\b",
      "\\bessorage\\b",
    ],
  },
  {
    targets: ["gastro-1-1"],
    patterns: ["\\bgastro\\b(?! 1 \\d)"],
    excludePatterns: ["\\bfour gastro\\b"],
    coverageTargets: GASTRO_SIZES.map((size) => `gastro-${size}`),
  },
  ...GASTRO_SIZES.map((size) => ({
    targets: [`gastro-${size}`],
    patterns: [`\\bgastro ${size.replace("-", " ")}\\b`],
    excludePatterns: ["\\bfour gastro\\b"],
  })),
];

/**
 * Règles de catégorie (`recipe.categories`), appliquées seulement quand
 * `recipe.cuisson === true`. Les libellés sont libres (collection PB
 * `categories`, création utilisateur) : comparaison sur libellé foldé exact,
 * une catégorie créée hors de cette liste ne déclenche rien.
 */
export const MATERIEL_CATEGORY_HINTS: MaterielCategoryHint[] = [
  {
    targets: ["four"],
    categories: [
      "Plat au Four",
      "Cake",
      "Pain",
      "Gateau",
      "Tarte (salée)",
      "Tarte (sucrée)",
      "Biscuits",
    ],
  },
  {
    targets: ["trepied-gaz"],
    categories: ["Plat en Sauce", "Soupe"],
  },
  {
    targets: ["friteuse"],
    categories: ["Friture"],
  },
];
