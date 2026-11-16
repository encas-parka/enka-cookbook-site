/**
 * Point d'entrée principal du routeur sv-router
 *
 * Ce fichier initialise le routeur et exporte une API unifiée pour toute l'application.
 *
 * Fonctionnalités :
 * - Configuration du mode hash avec base="#"
 * - Export des fonctions de navigation (navigate, p, isActive, preload)
 * - Export de l'objet route pour accéder aux params/query actuels
 * - Export du composant Router pour App.svelte
 *
 * Migration depuis simple-router :
 * - navigate() → Même API, fonctionne identiquement
 * - getParam('x') → route.params.x
 * - getQuery('x') → route.search.x
 * - router.path → route.pathname
 * - preloadRoute() → preload()
 * */

import { createRouter, Router as SvRouter, searchParams } from "sv-router";
import type { NavigateOptions, Navigation } from "sv-router";
import { routes } from "./routes";
import { splitRuntimeTarget } from "./runtime-target";

/**
 * Création du routeur avec toutes les routes
 * sv-router génère automatiquement le typage des params
 */
export const { p, navigate, isActive, preload, route } = createRouter(routes);

/**
 * Composant Router à utiliser dans App.svelte
 *
 * Le routeur fonctionne en mode path-based (pas de hash).
 * Les URLs sont propres : /recipe/123 au lieu de #/recipe/123.
 *
 * Exemple dans App.svelte :
 * <Router>
 *   <!-- Les routes sont rendues ici automatiquement -->
 * </Router>
 */
export const Router = SvRouter;

/**
 * `navigate` type ses cibles par littéral de route et ses arguments par route
 * paramétrée ; un chemin runtime (`/event/abc123`) n'y est pas assignable.
 * Le cast reste au bord : le chemin vient de `route` ou d'un `pathname` de
 * guard, donc il désigne toujours une route réelle.
 */
const navigateRuntime = navigate as (
  path: string,
  options?: NavigateOptions,
) => Promise<Navigation>;

/**
 * Navigation vers un chemin construit à l'exécution (intention mémorisée par
 * un guard, cible de redirection post-login). Une cible portant sa query
 * (`/recipe/abc?event=e1`) est découpée comme le fait le routeur pour un clic
 * sur `<a href>` — `navigate()` ne matche que le pathname. Une `search`
 * explicite dans `options` reste prioritaire.
 */
export function navigateTo(
  path: string,
  options?: NavigateOptions,
): Promise<Navigation> {
  const target = splitRuntimeTarget(path);
  const search = options?.search ?? target.search;
  return navigateRuntime(
    target.pathname,
    search === undefined ? options : { ...options, search },
  );
}

/**
 * searchParams - Manipulation réactive des query params
 *
 * Importé depuis sv-router, permet de lire et modifier les query params
 * de manière réactive avec automatique mise à jour de l'URL.
 *
 * @example
 * import { searchParams } from '$lib/router';
 *
 * // Lire
 * const tab = searchParams.get('tab');
 *
 * // Écrire
 * searchParams.set('tab', 'info');
 *
 * // Supprimer
 * searchParams.delete('tab');
 *
 * // Écouter les changements
 * $effect(() => {
 *   console.log('Tab changed:', searchParams.get('tab'));
 * });
 */
export { searchParams };

/**
 * isActiveLink - Utilitaire pour vérifier si un lien est actif
 *
 * Permet de styliser différemment les liens actifs dans la navigation.
 *
 * @example
 * import { isActiveLink } from '$lib/router';
 *
 * <a class:active={isActiveLink('/recipes')}>Recettes</a>
 */
export { isActiveLink } from "sv-router";

/**
 * blockNavigation - Fonction pour bloquer la navigation
 *
 * Utilisé dans UnsavedChangesGuard pour prévenir la perte de données.
 *
 * @example
 * import { blockNavigation } from '$lib/router';
 *
 * blockNavigation(() => {
 *   if (hasUnsavedChanges) {
 *     showWarning();
 *     return false; // Bloque la navigation
 *   }
 *   return true; // Autorise la navigation
 * });
 */
export { blockNavigation } from "sv-router";
