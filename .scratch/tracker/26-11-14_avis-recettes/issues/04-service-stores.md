# 04 — Service `pb-reviews` et stores mémoire

Type: feat · Status: closed · Blocked by: 01

## But

Fournir la couche d'accès aux avis et aux stats, avec des stores mémoire réactifs, sans Dexie ni registre de sync.

## Fichiers

- `svelte-app/src/lib/services/pb-reviews.ts` (nouveau)
- `svelte-app/src/lib/stores/RecipeStatsStore.svelte.ts` (nouveau)
- `svelte-app/src/lib/stores/RecipeReviewsStore.svelte.ts` (nouveau)
- tests sous `svelte-app/src/lib/stores/__tests__/` et/ou `src/lib/services/__tests__/`

## Service

- `listReviews(recipeId, page, perPage)` : `pb.collection("recipe_reviews").getList(page, perPage, { filter: pb.filter("recipe = {:recipe}", { recipe: recipeId }), sort: "-created", expand: "createdBy" })`.
- `getMyReview(recipeId)` : filtre `recipe = ... && createdBy = ...`, retourne le premier ou `null`. Le harnais n'a pas `getFirstListItem` : utiliser `getList(1, 1, { filter })` (ou étendre le stub explicitement).
- `saveReview(recipeId, { rating, comment })` : update si un avis existe, create sinon ; sur `validation_not_unique`, retenter en update. Sur **create**, envoyer `recipe: recipeId` et `createdBy: pb.authStore.record.id` (la règle create l'exige) ; sur **update**, n'envoyer que `rating` et `comment` (les champs d'identité sont verrouillés par le hook). Si aucun utilisateur connecté, lever une erreur typée « authentification requise ». Refuser côté service un avis vide (`rating = 0 && comment` vide) en création **comme en update** : la règle `updateRule` ne l'interdit pas, l'UI ne doit pas pouvoir vider un avis par édition.
- `deleteReview(reviewId)`.
- `listStats()` / `getStats(recipeId)` : lecture publique de `recipe_stats`.
- `pb` importé depuis `$lib/db-sync/pb-sync` ; `pb.filter('champ = {:val}', { val })` ; noms PB natifs (`id`, `created`, `updated`).

## Stores

- `RecipeStatsStore` : singleton de module `.svelte.ts`, `SvelteMap<string, RecipeStats>`, `ensureLoaded()`, `get(recipeId)`, `refresh(recipeId)`, TTL court. Public : pas de reset au logout. Charger une fois par onglet. Aucun `$effect` qui fetch en boucle.
- `RecipeReviewsStore` : cache par `recipeId` avec TTL court, `load(recipeId, page)`, `save`, `remove`, `clearIdentity()` / `setIdentity(userId)`, pagination et `totalItems`, avis personnel. La liste publique peut survivre à un logout ; « mon avis » est recalculé au changement d'identité. La page orchestre l'appel, pas un `$effect` qui écrirait dans Dexie.
- Aucune table Dexie, aucun `createSyncCollection`, aucun participant au registre, aucune tombstone.

## Tests

Faux client PocketBase (`stub-pb.ts`, `FakePocketBase`, `currentFakePb`) et le harnais existant. Contraintes mesurées : le stub n'implémente pas `getFirstListItem`, ignore `expand` (ne pas asserter les records expandus), ne simule pas les règles API et n'applique les uniques que par `defineUniqueIndexes` ; son `authStore` n'a pas `onChange` (piloter l'identité explicitement). `hasUniqueFieldError` est privé dans `pb-collection.ts` : l'exporter ou dupliquer le test à six lignes.

Vérifier : stats chargées une fois, partagées entre deux consommateurs, TTL, `refresh` après écriture, état d'erreur, absence de toute écriture Dexie ; avis : pagination, upsert, delete, changement d'identité, erreur hors ligne, retry sur conflit d'unicité, refus d'un avis vide.

## Critères

- [x] Service et stores implémentés, types PB générés utilisés.
- [x] Tests ciblés verts ; `db.tables` inchangées, aucune table `recipeReviews`/`recipeStats`.
- [x] Test d'architecture (`EXPECTED_COLLECTIONS`) inchangé et vert.
- [x] Check complet vert.
- [x] Commits path-scoped.

## Validation

Suites nommées : `src/lib/stores/__tests__/RecipeStatsStore.test.ts`, `src/lib/stores/__tests__/RecipeReviewsStore.test.ts`, `src/lib/services/__tests__/pb-reviews.test.ts` (créer les fichiers).

```sh
cd svelte-app && bunx vitest run src/lib/stores/__tests__/RecipeStatsStore.test.ts src/lib/stores/__tests__/RecipeReviewsStore.test.ts src/lib/services/__tests__/pb-reviews.test.ts
bun run check
```

Log : `/tmp/agents/tests-reviews-client.log`.

## Note — review fix round (14-11)

Findings de la revue appliqués dans la zone du ticket :

- `f8409e8d` — **S-F1** : `readError` / `writeError` séparés dans `RecipeReviewsStore` ; la section lit `readError`. Test store « échec d'écriture sur liste vide → pas de `readError` ».
- `1dc6d270` — **S-F2** : identité capturée avant l'await de `save`/`remove` ; l'avis de l'ancien compte n'est pas commité sur la nouvelle identité. Test avec update différé + `setIdentity`.
- `cb5c7562` — **S-F4** : compteurs exacts quand « mon avis » est hors page (pas d'incrément sur édition, décrément sur suppression acceptée). Test 13 avis dont un personnel ancien.

Mesures : `RecipeReviewsStore.test.ts` 13 tests verts ; `RecipeReviewsSection.test.ts` 10 verts ; `bun run check` 228 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-fix-sf1.log`, `-sf2`, `-sf4`). Détail : `run.md` § 21.
