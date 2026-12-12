/**
 * État de route réactif partagé par les tests de route du dossier.
 *
 * Le `$lib/router` réel est remplacé par un mock dont `route.params.id` lit
 * cet état : une mutation depuis le test rejoue le `{#key}` comme une vraie
 * navigation A→B (le composant page est détruit puis remonté). Le harness
 * `mock-router.svelte.ts` en dérive un objet `route` complet (`params`,
 * `pathname`) pour les tests de layout ; une seule source de vérité pour l'id.
 */
export const routeState = $state<{ id: string }>({ id: "" });
