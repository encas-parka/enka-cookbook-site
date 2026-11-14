# 07 — Mon compte : préférence de résumé quotidien

Type: feat · Status: closed · Blocked by: 01

## But

Permettre à l'utilisateur d'activer/désactiver le résumé quotidien des avis sur ses recettes, avec sauvegarde immédiate et rollback.

## Fichiers

- `svelte-app/src/lib/routes/UserPage.svelte`
- `svelte-app/src/lib/components/account/NotificationPreferencesCard.svelte` (nouveau, extrait pour testabilité)
- `svelte-app/src/lib/components/account/__tests__/NotificationPreferencesCard.test.ts` (nouveau)
- `svelte-app/src/lib/services/pb-auth.ts` (ou service voisin)
- `PBAuthUser` / `normalizeUser` : porter `notifyRecipeReviews` (booléen) pour l'affichage sans fetch supplémentaire ; `recipeReviewsNotifiedAt` reste local/record

## UI et service

- Carte « Notifications » après la carte mot de passe, avant la fermeture du conteneur.
- Toggle « Recevoir un résumé quotidien quand quelqu'un laisse un avis sur mes recettes ».
- Charger la valeur depuis le record `users` (ou `pb.authStore.record` s'il est frais) ; le SDK 0.28.1 réécrit `authStore.record` après `users.update` du record de session (vérifié en source). Si la valeur manque, `authRefresh()` ou fetch du record.
- Sauvegarde immédiate : `pb.collection("users").update(userId, { notifyRecipeReviews, recipeReviewsNotifiedAt: now })`, toast de succès, rollback visuel en cas d'échec.
- Le changement remet `recipeReviewsNotifiedAt` à maintenant, pour éviter un rattrapage massif.
- `allowWrite()` en tête du handler ; pas d'écriture si hors ligne.

## Tests composants

Chargement de la valeur, sauvegarde, rollback en cas d'échec, état désactivé pendant l'écriture. Assertions sur texte/`checked`/appels au service.

## Critères

- [x] Carte visible et accessible dans « Mon compte ».
- [x] Valeur chargée, sauvegarde immédiate, rollback.
- [x] `recipeReviewsNotifiedAt` remis à maintenant au changement.
- [x] Tests composants verts + check complet.
- [x] Commit path-scoped.

## Validation

```sh
cd svelte-app && bunx vitest run src/lib/components/account/__tests__/NotificationPreferencesCard.test.ts
bun run check
```

Log : `/tmp/agents/tests-reviews-ui-account.log`.
