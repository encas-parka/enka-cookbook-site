# 09 — Documentation durable et passe click-through

Type: docs · Status: closed · Blocked by: 01, 02, 03, 04, 05, 06, 07, 08

## But

Reverser les décisions durables dans la couche de connaissance et prouver les parcours réels avant clôture.

## Fichiers

- `docs/adr/0013-recipe-reviews.md` (nouveau ; l'ADR 0012 est déjà pris par `teams-sync-participant`)
- `docs/agents/domain.md` (index des ADR, ajouter 0013)
- `CONTEXT.md`
- `docs/svelte-app.md`
- `docs/pocketbase_collections.md` (relecture finale)
- `scripts_dev/doc_migrationPb.md` (relecture finale)
- `AGENTS.md` (index des ADR : 0012 manquant, ajouter 0012 et 0013)
- checklist / rapport de click-through

## Contenu

- ADR 0013 : avis unique `(recipe, createdBy)`, projection `recipe_stats`, lecture à la demande sans Dexie/sync, digest opt-in, pouce up différé. Options pesées, coûts, conditions de réouverture.
- `CONTEXT.md` : « Avis », « Note », « Agrégat de notes » (et « Résumé » si utile).
- `docs/svelte-app.md` : exception assumée des stores de stats et d'avis à côté des autres accès directs à PocketBase. Le chemin réel de l'ADR 0004 est `docs/adr/0004-component-tests-ui-contracts.md`.
- `docs/pocketbase_collections.md` : vérifier que schéma, règles, hooks, ordre de purge et exception no-sync sont complets.
- `scripts_dev/doc_migrationPb.md` : collections non importées et purge.

## Click-through

Préparer la checklist depuis les user stories (visiteur, deux utilisateurs, auteur de recette) : lecture publique, CTA de connexion, création/édition/suppression, modération par l'auteur, toggle de notification, mobile, impression. Le cron reste désactivé en dev ; le contenu de l'email est couvert par les tests purs. Utiliser le skill `browser-clickthrough` pour la passe agent ; les points visuels/mobile/impression restent humains et sont listés explicitement.

## Critères

- [x] ADR 0013 écrit et référencé depuis `docs/agents/domain.md`, `docs/pocketbase_collections.md` / `docs/svelte-app.md`.
- [x] `CONTEXT.md` à jour.
- [x] Exception no-sync documentée (pas prise pour un oubli).
- [x] Index ADR de `AGENTS.md` complété (0012 préexistant + 0013) — fichier gitignoré, édition locale non commitable ; index durable dans `docs/agents/domain.md`.
- [x] Checklist click-through exécutée côté agent ; points humains restants listés avec `[!]` (mobile réel, impression réelle, navigateur croisé, modération après P1). Gate : `clickthrough-09.md`.
- [x] Aucun lien mort vers `.scratch` dans les docs durables.
- [x] Check complet + tests verts — docs uniquement : canon HEAD code `8be722d9` (208 fichiers / 1632 tests, check 228/0/0, check racine vert).
- [x] Commit path-scoped (`cd68fc36`, `ac722ca8`, `afae2a74`, `49cb92fe`, `3dc198b9`, `775a0836`).

## Résultat

- Finding **P1** : la modération par l'auteur n'a pas d'affordance UI alors que la règle serveur répond `204` ; backlog `26-11-14_bug_moderation-avis-sans-ui.md`. **Résolu en revue** par `b10c867d` (action sur l'avis d'autrui pour l'auteur, `ConfirmModal`, 6 tests composants) ; l'entrée backlog est supprimée.
- Passe agent : 9 cochés, P1 résolu en revue, 3 points humains `[!]` (mobile réel, impression réelle, navigateur croisé), 1 exclusion (cron/email). Base dev restaurée à son état initial. Rejouer la modération à l'écran pendant la passe humaine.
- Rapport de run : § 20.

## Validation

```sh
bun run check:app
cd svelte-app && bun run test
```

Logs : `/tmp/agents/tests-reviews-full-head.log` (208 fichiers / 1632 tests), `/tmp/agents/check-reviews-t08-t1.log` (228 fichiers, 0/0), `/tmp/agents/check-reviews-root-after-stub-fix.log` (check racine). Docs uniquement : le canon du HEAD code fait foi ; les correctifs de revue ajoutent des tests (voir `run.md` § 21).
