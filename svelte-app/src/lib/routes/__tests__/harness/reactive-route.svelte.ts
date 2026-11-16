/**
 * Paramètre de route réactif pour les tests de wrapper `{#key}`.
 *
 * Le `$lib/router` réel est remplacé par un mock dont `route.params.id` lit
 * cet état : une mutation depuis le test rejoue le `{#key}` comme une vraie
 * navigation A→B (le composant page est détruit puis remonté).
 */
export const routeState = $state<{ id: string }>({ id: "" });
