> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: someday · Source: suivi du run 26-11-14 avis-recettes (décision utilisateur 14-11) · Ancre: pocketbase/pb_migrations/1794600000_recipe_reviews_stats.js, pocketbase/pb_hooks/reviews.pb.js, svelte-app/src/lib/routes/UserPage.svelte, `_collections` (relations users)

# Suppression d'un compte : parcours UI et politique des relations `users`

## Constat et investigation (14-11)

- **Aucun parcours UI de suppression de compte.** Les seules suppressions actuelles passent par l'Admin PocketBase (superuser), et elles sont bloquées dès qu'une ligne référence l'utilisateur : toutes les relations `users` sont en `cascadeDelete: false`.
- **L'hypothèse est confirmée** : aucune suppression en cascade n'est rendue nécessaire par un parcours utilisateur existant. La justification concrète est le futur parcours de suppression de compte, pas la feature avis.
- **Inventaire des relations `users`** (`_collections`, base dev, 14-11) : `required` / `maxSelect` ; `cascadeDelete = 0` partout.

| Collection.champ | required | maxSelect |
| --- | --- | --- |
| `recipe_reviews.createdBy` | **1** | 1 |
| `notifications.userId` | **1** | 1 (collection morte à l'exécution) |
| `recipes.createdBy` | 0 | 1 |
| `recipes.permissionWrite` | 0 | 100 |
| `events.createdBy` | 0 | 1 |
| `events.guestUsers` | 0 | 100 |
| `teams.members` | 0 | 999 |
| `teams.owners` | 0 | 999 |
| `materiel.createdBy` | 0 | 1 |
| `materiel.ownerUser` | 0 | 1 |
| `materiel_loan.createdBy` | 0 | 1 |
| `materiel_loan.borrowerUser` | 0 | 1 |
| `materiel_loan.responsibleId` | 0 | 1 |
| `event_materiel.createdBy` | 0 | 1 |
| `event_todos.assignedTo` | 0 | 99 |
| `products.updatedBy` | 0 | 1 |
| `purchases.createdBy` | 0 | 1 |
| `share_links.createdBy` | 0 | 1 |
| `locks.userId` | 0 | 1 |
| `deletions.users` | 0 | 999 |

Conclusion : « rendre nullable » est déjà le cas pour toutes les relations vivantes sauf `recipe_reviews.createdBy` ; le travail principal est **l'anonymisation des données** (nullifier ou retirer l'id) et la **politique de domaine** de chaque relation, pas une migration de masse.

## Direction retenue

- `recipe_reviews.createdBy` : `required = false` par **migration** (pas de console-only), `cascadeDelete` reste `false` ; anonymisation par nullification, puis suppression du compte.
- **Bypass superuser** dans `onRecordUpdateRequest` (`e.hasSuperuserAuth()`), sinon la garde d'édition remet `createdBy` à l'original et annule l'anonymisation depuis l'Admin UI.
- Les autres relations sont déjà optionnelles ; le protocole doit les nullifier/retirer avant le delete, avec les invariants de domaine ci-dessous.

## Périmètre du chantier

1. **UI self-service** (ou demande de suppression) : confirmation, mot de passe, conséquences, délai de grâce, sort des contenus.
2. **Politique par famille** — un null aveugle n'est pas toujours sûr :
   - `recipe_reviews.createdBy` → null ; `authorName` conservé ou « Ancien membre » (vie privée).
   - `recipes.createdBy` / `events.createdBy` → l'auteur porte des permissions ; décider transfert, anonymisation ou blocage ; `permissionWrite`, `guestUsers`, `teams.members`/`owners` : retirer l'id.
   - `teams.owners` → le dernier owner doit être transféré ou la suppression bloquée.
   - `materiel.ownerUser`, `materiel_loan.borrowerUser`/`responsibleId` → invariants de domaine : transférer ou bloquer plutôt que nuller.
   - `deletions.users` → retirer l'id (tombstones 90 jours) ; `notifications.userId` → collection morte, purger/ignorer.
   - `locks.userId`, `products.updatedBy`, `purchases.createdBy`, `event_materiel.createdBy`, `event_todos.assignedTo`, `share_links.createdBy`, `materiel.createdBy`, `materiel_loan.createdBy` → null/remove, invariants vérifiés.
3. **Migration** `recipe_reviews.createdBy.required = false` + régénération des types ; les autres champs n'ont pas besoin de migration.
4. **Bypass superuser** dans `reviews.pb.js` et, si nécessaire, pour les autres gardes d'édition.
5. **Script/route d'anonymisation** reproductible (superuser) : nullifier/retirer l'utilisateur de chaque relation, puis supprimer le compte ; logs, idempotence.
6. **Probe** : client normal ne peut pas créer sans `createdBy` ni le nuller ; superuser le peut ; `DELETE` user → 204 ; avis anonyme conservé, agrégat intact, auteur de la recette peut modérer ; parcours UI.
7. **Docs** : ADR 0013, `docs/pocketbase_collections.md`, `docs/svelte-app.md` (parcours compte) ; supprimer cette entrée quand livré.

L'ancienne entrée `26-11-14_debt_suppression-compte-avis.md` est remplacée par celle-ci (périmètre élargi).
