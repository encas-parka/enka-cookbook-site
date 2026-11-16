# 02 — Sync : 404 d'update sur recette lisible ≠ suppression locale

Type: task · Status: ready-for-agent

Surface : `svelte-app/src/lib/db-sync/` (+ tests). Indépendant du 01 côté code ; validation réelle après lui.

## Constat (contrat actuel)

README db-sync § Diagrammes de flux / 3 : un 404 au push d'un `update` — record absent côté serveur **ou rejet de la règle d'update** (PB répond 404 dans les deux cas) — lève `RecordDeletedError` après purge de la ligne locale. Testé : `pb-collection-errors-remove.test.ts`. Pour les recettes (lecture publique, update restreint), un participant qui perd l'accès (départ d'event, retrait d'un event lié par l'auteur) se fait purger sa copie locale lisible — spec § US 32.

## Traitement

Sur 404 au push d'un `update`, re-fetch (getOne) :

- record trouvé → perte d'accès en **écriture** : copie locale conservée, erreur typée (classe forbidden, canal silencieux — ADR 0009) ;
- 404 au fetch → purge locale (vrai delete, comportement actuel conservé, ADR 0006).

Le même discriminant traite uniformément les autres collections (view ≡ update : un rejet de règle implique l'illisibilité, le fetch 404 purge) — pas de logique par collection.

## Tests — seam db-sync (fake pb)

- 404 au push + fetch 200 → ligne locale conservée, erreur typée non bloquante.
- 404 au push + fetch 404 → purge (les tests existants du 404-update restent verts).

## Acceptation

- La copie locale d'un participant révoqué reste consultable ; aucun toast ni modale.
- Un record réellement supprimé côté serveur purge toujours la ligne locale.
