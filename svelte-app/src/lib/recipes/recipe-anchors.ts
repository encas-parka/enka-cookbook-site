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

/**
 * Fait défiler la page jusqu'à l'élément portant cet `id`.
 *
 * Appelé par les liens internes (`href="#ancre"`). Le lien reste un vrai
 * `<a href>` — copiable, utilisable sans JavaScript — mais le défilement est
 * fait ici : le natif ignore `prefers-reduced-motion` et son point d'arrivée
 * dépend du conteneur de scroll. Cible absente : l'événement n'est pas
 * consommé, le natif reste le repli.
 */
export function scrollToAnchor(id: string, event?: Event): void {
  if (typeof document === "undefined") return;
  const target = document.getElementById(id);
  if (!target) return;
  event?.preventDefault();
  const reduceMotion = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  )?.matches;
  target.scrollIntoView({
    behavior: reduceMotion ? "auto" : "smooth",
    block: "start",
  });
}
