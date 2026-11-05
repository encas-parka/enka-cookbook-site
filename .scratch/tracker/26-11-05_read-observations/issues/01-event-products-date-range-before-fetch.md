# 01: EventProductsPage — plage de dates posée avant le fetch

Type: task

**What to build:** au verdict `stale` (cache rendu, réseau en échec), la page
produits affiche les produits du cache au lieu de « Aucun produit trouvé avec les
filtres actuels ». La plage de dates du `DateRangeStore` est posée dès la
résolution de l'événement, avant la phase réseau, et non plus à l'étape 5 de
`initialize` (inatteignable quand le fetch échoue).

**Blocked by:** —

**Status:** done

**Surfaces :** `svelte-app/src/lib/stores/ProductsStore.svelte.ts`
(`initialize`, `#rebuildGroups`, `dateStore`),
`svelte-app/src/lib/components/eventProducts/ProductsCards.svelte` (état vide),
`svelte-app/src/lib/stores/__tests__/products-store-init-verdict.test.ts`.

## Contexte mesuré

- `#rebuildGroups()` sort avec `#groups = {}` tant que `dateRange.start`/`end`
  sont nuls ; c'est le seul chemin de filtrage avant groupement.
- `initialize()` ne pose la plage qu'à l'étape 5, **après** `initialFetch` ; le
  `catch` sort avant.
- Conséquence : fresh load avec PB coupé → `#productModels` rempli par le
  liveQuery, groupes vides → message « filtres » alors que le cache est là.
- Une navigation avec init réussie garde la plage posée : produits affichés.
  D'où l'asymétrie observée.

## Décisions

1. `dateStore.setAvailableDates(getEventDates(event))` (qui appelle déjà
   `initializeSmartRange`) est posé juste après la résolution et la validation de
   l'événement, avant `#startDataSubscription` / `initialFetch`. Le doublon de
   l'étape 5 est retiré.
2. L'état vide n'accuse plus les filtres quand le store n'a aucune donnée :
   `ProductsCards` n'affiche « Aucun produit trouvé avec les filtres actuels » que
   si `productsStore.hasDataFor(productsStore.currentMainId)` est vrai. Sinon il
   ne rend rien (le `RetryNotice` et le squelette portent déjà l'état).
3. `#syncWithEventMeals` continue de reposer la plage quand les repas changent —
   comportement inchangé.

## Critères

- [x] Test store : verdict `stale` → `groupedProducts` non vide après la passe du
      liveQuery (le test existant vérifie `hasDataFor`, insuffisant).
- [x] Test store : verdict `failed` (ni cache ni réseau) → `groupedProducts` vide,
      pas de throw, plage posée dès que l'événement est connu.
- [x] Test composant `ProductsCards` : store sans données → aucun message
      « filtres » ; données présentes et filtres qui excluent tout → message
      conservé.
- [x] `bun run check`, `bun run test` verts ; `bun run check:cycles` si l'ordre
      d'import bouge.

## Implémentation

- `dateStore.setAvailableDates(getEventDates(event))` posé après la validation
  de l'événement, avant `#startDataSubscription` ; le doublon de l'étape 5 est
  retiré (`setAvailableDates` appelle déjà `initializeSmartRange`).
- `ProductsCards` : l'état vide ne rend le message « filtres » que si
  `hasDataFor(currentMainId)` ; la branche « event sans recettes » est extraite
  en `$derived` et garde son message distinct.
- Commits : `adc1b142` (store + test), `f717a0c8` (composant + test).
- Tests : `tests-t01-store-*.log`, `tests-t01-cards-*.log`,
  `tests-t01-full.log` (158 fichiers / 1138 tests). Check :
  `tests-t01-check-tier1-final.log`, `tests-t01-check-tier2.log`
  (204 fichiers / 0 erreur). `check:cycles` non déclenché : aucun import n'a
  bougé.
