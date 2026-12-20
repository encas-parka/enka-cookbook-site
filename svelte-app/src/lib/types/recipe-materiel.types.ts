/**
 * Matériel nécessaire d'une recette (`recipes.materiel`).
 *
 * Module feuille volontairement sans import : `recipe-materiel` et
 * `recipes.types` le partagent sans refermer la SCC type de `recipes.types`.
 *
 * `ref` = slug catalogue ou slug de besoin générique, `""` pour une saisie
 * libre hors catalogue. `name` = instantané de repli ; l'affichage résout le
 * nom courant du catalogue quand `ref` correspond (ADR 0025).
 */
export interface RecipeMaterielRef {
  ref: string;
  name: string;
}
