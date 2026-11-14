# 03 — Hooks : authorName, garde d'édition, agrégat

Type: feat · Status: closed · Blocked by: 01, 02

## But

Brancher les hooks serveur qui rendent le modèle d'avis sûr et projettent l'agrégat, puis prouver le comportement réel par un probe d'intégration.

## Fichiers

- `pocketbase/pb_hooks/reviews.pb.js` (nouveau)
- `pocketbase/pb_hooks/lib/review-stats.js` (ticket 02)
- `scripts_dev/probe-reviews.ts` (nouveau, modèle `probe-t19-materiel-delete.ts`)
- `docs/pocketbase_collections.md` (section hooks)

Le probe tourne sur une **copie jetable de `pb_data` sur un autre port**, jamais sur l'instance de dev 8090 (le probe T19 refuse explicitement 8090 ; reprendre sa procédure).

## Comportement

- **Création** : `onRecordCreate` sur `recipe_reviews` pose `authorName` depuis `createdBy` (`name`, fallback `email`, fallback `""`). Le client ne peut pas le fournir.
- **Édition** : `onRecordUpdateRequest` sur `recipe_reviews` réinitialise `createdBy`, `recipe`, `authorName` depuis `e.record.original()`. Seuls `rating` et `comment` sont modifiables.
- **Agrégat** : `onRecordAfterCreateSuccess`, `onRecordAfterUpdateSuccess`, `onRecordAfterDeleteSuccess` sur `recipe_reviews` recalculent `recipe_stats` de la recette :
  - lire `recipe` ; si vide ou recette absente, sortir ;
  - charger les avis (`$app.findRecordsByFilter("recipe_reviews", "recipe = {:recipe}", "", 1000, 0, { recipe: recipeId })`), paginer si le plafond est atteint et logguer ;
  - `computeRecipeStats` (ticket 02) ;
  - upsert `recipe_stats` par `recipe` ; ne sauver que si les valeurs changent ;
  - utiliser **`e.app`** (app transactionnelle du hook) pour la sauvegarde de l'agrégat en `AfterSuccess`, pas le `$app` global : le skill signale le risque de deadlock d'un `$app` parent. Si le probe montre un comportement différent, documenter la mesure.
  - tolérer une recette supprimée (cascade).
- **`authorName`** : tolérer un `createdBy` sans record utilisateur (fallback `""`).
- **JSVM** : `var`/`function` uniquement ; charger les helpers par `require(__hooks + "/lib/...")` **dans le handler** ; `=` pour la relation mono, `?=` interdit.
- **Chaîne de hooks** : `e.next()` est **obligatoire** dans les hooks chaînables (`onRecordCreate`, `onRecordUpdateRequest`, `onRecordAfterCreateSuccess`, `onRecordAfterUpdateSuccess`), y compris sur une sortie anticipée. La consigne inverse des notes est fausse ; les guards existants (`teams-owners-guard`, `materiel-delete-guard`, `teams-resync-events`) l'appellent.

## Probe

Créer un probe réel sur une copie jetable (superuser + utilisateurs de test) : création avec note, création sans note, **création commentaire sans note (rating absent ou 0 — si la règle create échoue sur un champ absent, ajuster la règle et documenter)**, modification de note, suppression, cascade recette, `authorName` posé malgré une valeur client, tentative de changement de `createdBy`/`recipe`/`authorName` réinitialisée, écriture client dans `recipe_stats` refusée. Nettoyer les données créées.

## Critères

- [x] Hooks chargés sans erreur au démarrage de PB ; `e.next()` appelé dans tous les hooks chaînables.
- [x] Probe vert : agrégat exact après create/update/delete, y compris avis sans note.
- [x] Cascade recette : avis et stats supprimés, hook de delete tolérant.
- [x] `authorName` posé côté serveur ; champs d'identité non modifiables par le client.
- [x] `recipe_stats` non écrivable par un client authentifié.
- [x] `docs/pocketbase_collections.md` § hooks à jour.
- [x] Check complet vert.
- [x] Commits path-scoped.

## Validation

```sh
# copie jetable de pb_data sur un port ≠ 8090 (procédure du probe T19)
bun scripts_dev/probe-reviews.ts
cd svelte-app && bun run check
```

Logs : `/tmp/agents/`.

## Review fixes (14-11)

- **P-F2** (`c64b6205`) : `onRecordUpdateRequest` refuse en 400 un update qui viderait l'avis (`rating ≤ 0` et commentaire blanc) ; note seule et commentaire seul restent acceptés. Probe + ADR 0013 + doc durable à jour.
- **P-F6** (`4a131f86`) : bornes du commentaire prouvées — 2000 accepté, 2001 refusé au create et à l'update, agrégat intact.
- **S-F6** (`65b3721c`) : en-tête de `reviews.pb.js` renvoyé à la doc durable (plus de « spec § »).
