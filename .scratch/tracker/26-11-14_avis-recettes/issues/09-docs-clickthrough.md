# 09 — Documentation durable et passe click-through

Type: docs · Status: open · Blocked by: 01, 02, 03, 04, 05, 06, 07, 08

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

- [ ] ADR 0013 écrit et référencé depuis `docs/agents/domain.md`, `docs/pocketbase_collections.md` / `docs/svelte-app.md`.
- [ ] `CONTEXT.md` à jour.
- [ ] Exception no-sync documentée (pas prise pour un oubli).
- [ ] Index ADR de `AGENTS.md` complété (0012 préexistant + 0013).
- [ ] Checklist click-through exécutée côté agent ; points humains restants listés avec `[!]` si non faits.
- [ ] Aucun lien mort vers `.scratch` dans les docs durables.
- [ ] Check complet + tests verts.
- [ ] Commit path-scoped.

## Validation

```sh
bun run check:app
cd svelte-app && bun run test
```

Log : `/tmp/agents/tests-reviews-final.log`.
