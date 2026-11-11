# 01 — Réécrire les assertions de copie

Type: task
Status: resolved

## Goal

Retirer les assertions de libellé/placeholder/classe décorative des 10 fichiers
identifiés par l'audit, sans perdre le contrat de données ou de comportement.
Le test doit survivre à un changement de wording.

Lire d'abord `.agents/plans/26-11-11_audit-suite-tests.md` § « Réécrire » et
`docs/adr/0004-component-tests-ui-contracts.md` § « Gate de valeur ».

## Acceptance criteria

- [x] `dashboard/__tests__/ExternalEventsCard.test.ts` : remplacer les libellés
      du toggle (« Invitations externes », « Voir tous mes événements ») par un
      marqueur de jeu de données/compteur/état ARIA ; le titre est déjà retiré.
- [x] `dashboard/__tests__/EventCard.test.ts` : remplacer « Invitation
      déclinée », « Éditer », « Vous êtes invité… » par navigation, variante et
      présence/absence d'action.
- [x] `dashboard/__tests__/LatestRecipesCard.test.ts` : remplacer les libellés
      d'en-tête/état vide/CTA par le contenu de liste, le tri et les liens.
- [x] `eventTodo/__tests__/EventTodoItem.test.ts` : remplacer « Moi » et
      « Non assigné » par les données d'assignation ou un état ARIA.
- [x] `recipes/__tests__/RecipeAlternatives.test.ts` : remplacer le libellé
      exact « Recette inconnue » par le fallback (rôle/lien), pas la copie.
- [x] `teams/__tests__/TeamCard.test.ts` : remplacer le singulier/pluriel du
      compte par le compte de membres ou un libellé dérivé s'il est contractuel.
- [x] `ui/__tests__/ConfirmModal.test.ts` : retirer les assertions de libellés
      personnalisables et de classes `danger` ; garder callbacks et Échap.
- [x] `ui/__tests__/PriceInput.test.ts` : retirer le placeholder `0.00` ;
      garder `null` vs `0`, bornes et binding.
- [x] `ui/__tests__/QuantityInput.test.ts` : retirer la présentation du
      placeholder/libellé d'unité ; garder `null` vs `0`, unité liée, disabled.
- [x] `eventEdit/__tests__/EventRecipeCard.test.ts` : retirer le singulier du
      couvert ; garder type/couverts/date dérivés.
- [x] Suites ciblées vertes, `bun run check` vert, commits path-scoped,
      rapport de run amendé, attestation.

## Anchors

`svelte-app/src/lib/components/{dashboard,eventTodo,recipes,teams,ui,eventEdit}/__tests__/`
et les composants correspondants.

## Notes

- « Tous vos événements » est la référence produit : ne pas le tester.
- Un libellé réellement contractuel se teste une fois au niveau page, pas par
  composant. En cas de doute, préférer le comportement observable.
- Ne pas toucher aux fichiers hors des 10 listés. Signaler tout besoin de seam
  parent dans le rapport (le ticket 02 les crée).

## Comments

- Seule modification de composant : `ExternalEventsCard.svelte` porte
  `data-scope="all" | "external"` sur le bouton de bascule. Sans lui, le seul
  sélecteur indépendant du libellé était une classe CSS (`btn-link`) ou l'ordre
  des boutons — le marqueur de jeu de données est le contrat visé par le ticket.
- Aucun besoin de seam parent : les actions `LatestRecipesCard` et `ConfirmModal`
  se sélectionnent par ordre de boutons (en-tête / pied), les compteurs par leur
  valeur numérique, les états par `[role="status"]` / `[role="button"]`.
- Détails et mesures : `../run.md` § Décisions par ticket.
