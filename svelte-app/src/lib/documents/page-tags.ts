/**
 * Tags de pages d'événement — source unique pour les pages de création et
 * d'édition de documents d'événement. L'ordre est l'ordre d'affichage des
 * boutons de liaison ; les libellés sont ceux des pages d'événement.
 */
export const PAGE_TAGS = ["produit", "recette", "tache", "materiel"] as const;

export type PageTag = (typeof PAGE_TAGS)[number];

export const PAGE_TAG_LABELS: Record<PageTag, string> = {
  produit: "Produits",
  recette: "Recettes",
  tache: "Tâches",
  materiel: "Matériel",
};

/** Valide une valeur non typée (query param, contenu persisté) avant liaison. */
export function isPageTag(value: unknown): value is PageTag {
  return (
    typeof value === "string" &&
    (PAGE_TAGS as readonly string[]).includes(value)
  );
}

/** Libellé d'un tag, avec repli sur la valeur brute pour un tag inconnu. */
export function pageTagLabel(tag: string): string {
  return isPageTag(tag) ? PAGE_TAG_LABELS[tag] : tag;
}
