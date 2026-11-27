/**
 * Double réactif de `route` (`$lib/router`) pour les tests de coquille.
 *
 * Une lecture de `route.pathname` dans un `$effect` doit se ré-exécuter quand
 * le test simule une navigation : le vrai routeur ne se monte pas dans un test
 * de coquille (`Router` est doublé), donc le chemin est un signal `$state` que
 * le test mute directement.
 *
 * Vitest isole les modules par fichier de test : l'instance ci-dessous est
 * propre à chaque fichier.
 */
export const routeStub = $state({
  pathname: "/",
  params: {} as Record<string, string>,
});
