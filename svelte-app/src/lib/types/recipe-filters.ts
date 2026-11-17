/** État partagé des filtres de la liste des recettes. */
export interface RecipeListFilters {
  categories: string[];
  regimes: string[];
  temperature: string;
  cuisson: string;
  saison: string;
  testedStatus: "all" | "tested" | "untested";
  ingredients: string[];
  typeR: string;
  scope: "all" | "mine" | "drafts";
  /** Favoris de l'identité courante (URL `?favorites=1`). */
  favorites: boolean;
}
