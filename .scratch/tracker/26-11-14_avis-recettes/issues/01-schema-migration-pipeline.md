# 01 — Schéma, migration et pipeline

Type: feat · Status: closed · Blocked by: none

## But

Créer la couche de données de la feature : deux collections PocketBase, deux champs de préférence sur `users`, l'ordre de purge, les types générés et la documentation de schéma. Aucun comportement applicatif.

## Fichiers

- `pocketbase/pb_migrations/1794600000_recipe_reviews_stats.js` (nouveau ; timestamp libre et postérieur au dernier connu `1794400000`)
- `scripts_dev/cleanup-pb.ts` (`DYNAMIC_COLLECTIONS`)
- `docs/pocketbase_collections.md`
- `scripts_dev/doc_migrationPb.md`
- `svelte-app/src/lib/types/pb-generated.ts` (généré, jamais édité à la main)

## Schéma

Suivre `spec.md` § Schéma et `implementation-notes.md` § 4. Résumé exécutable :

- `recipe_reviews` : `recipe` relation mono → `recipes` (requis, `cascadeDelete: true`), `createdBy` relation mono → `_pb_users_auth_` (requis, `cascadeDelete: false`), `authorName` texte max 255, `rating` nombre entier 0–5, `comment` texte max 2000, autodates.
- Index : unique `(recipe, createdBy)`, `(recipe, created)`, `(created)`.
- Règles API : list/view `@request.auth.id != "" || recipe.draft != true` ; create `@request.auth.id != "" && @request.body.createdBy = @request.auth.id && (@request.body.rating > 0 || @request.body.comment != "")` ; update `@request.auth.id != "" && createdBy = @request.auth.id` ; delete `@request.auth.id != "" && (createdBy = @request.auth.id || recipe.createdBy = @request.auth.id)`.
- `recipe_stats` : `recipe` relation mono → `recipes` (requis, unique, `cascadeDelete: true`), `ratingSum`, `ratingCount`, `reviewCount` nombres entiers ≥ 0, autodates. Index unique sur `recipe`. List/view publics (règles vides), create/update/delete `null`.
- `users` : `notifyRecipeReviews` booléen défaut `false` ; `recipeReviewsNotifiedAt` date optionnelle.

## Règles

- Une seule migration ; `up` crée les collections puis ajoute les champs users ; `down` retire les champs puis supprime les collections (ordre inverse).
- Récupérer les ids de collection par `app.findCollectionByNameOrId`, jamais en dur. Ids de champs explicites et uniques.
- Pas de backfill : aucune donnée existante.
- Pas de champ sur `recipes` ; ne pas toucher `recipes.updated`.
- Pas de `?=` dans les règles (cassé dans ce projet) : `=` pour les relations mono.
- `comment.max = 2000` **explicitement** : `max: 0` applique la limite par défaut de 5000.
- `validate-migration` reste volontairement aveugle aux deux collections : ne pas les ajouter à `COLLECTIONS` ni à `RELATION_FIELDS` (aucune source Appwrite/Hugo).
- `cleanup-pb.ts` : ajouter `recipe_reviews` et `recipe_stats` **en tête** de `DYNAMIC_COLLECTIONS`, avant `users` et `recipes`.
- `docs/pocketbase_collections.md` : documenter les deux collections, leurs règles, l'ordre de purge, l'exception « lecture à la demande, pas de sync Dexie » et le renvoi vers l'ADR (écrit au ticket 09).
- `scripts_dev/doc_migrationPb.md` : noter les collections non importées et leur purge.
- Régénérer les types après application de la migration : `cd svelte-app && bun run generate-types`. Ne jamais éditer `pb-generated.ts` à la main.

## Critères

- [x] Migration appliquée sur la base locale ; schéma conforme (collections, champs, index, règles).
- [x] `down` relu et exécutable ; remise en état après un éventuel test.
- [x] Ordre de purge vérifié : `recipe_reviews` et `recipe_stats` avant `users` et `recipes` (lecture de `DYNAMIC_COLLECTIONS`, et reset réel uniquement sur une base jetable). `--dry-run` n'est pas supporté avec `--target=all` ; ne pas lancer un reset sur la base de dev.
- [x] `pb-generated.ts` régénéré et contient les deux collections et les deux champs users.
- [x] `docs/pocketbase_collections.md` et `scripts_dev/doc_migrationPb.md` à jour.
- [x] Check complet vert depuis `svelte-app/` (`bun run check`).
- [x] Commits path-scoped, un par tier.

## Validation

```sh
# PocketBase tourne déjà sur 8090 : redémarrer l'instance existante pour appliquer
# la migration (PB applique les migrations au démarrage, pas à chaud).
# Ne pas lancer un second `bun run dev:pb` en parallèle.

# types générés depuis la base locale (arrêter PB si la base est verrouillée)
cd svelte-app && bun run generate-types

# check complet du gate
bun run check:app
```

Logs : `/tmp/agents/`.
