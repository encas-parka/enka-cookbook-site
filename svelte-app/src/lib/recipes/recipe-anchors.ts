/**
 * Ancres de la fiche recette — marge de défilement commune au rail et aux
 * cibles.
 *
 * La valeur est en pixels pour que le point de bascule du scroll-spy et
 * l'arrivée d'un clic restent alignés quelle que soit la taille racine fluide
 * (`html { font-size: clamp(0.9rem, 1vw, 1.1rem) }`) : un `scroll-mt-20` en
 * rem dériverait avec elle, alors que `rootMargin` est en px.
 */
export const ANCHOR_SCROLL_MARGIN_PX = 72;
