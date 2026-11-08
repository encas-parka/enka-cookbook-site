> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: someday · Source: code-review globale run 26-11-01 (02-11) · Ancre: svelte-app/src/lib/db-sync/aw-db.ts, svelte-app/src/lib/db-sync/pb-sync.ts:17-34, svelte-app/src/lib/db-sync/pb-collection.ts:40

## Constat

Spec §3.3/§3.4 (déménagement `EnkaDB` → `$lib/db/`, `options.syncMeta`, barrel sans `db`/types de lignes, `PB_BATCH_MAX_REQUESTS` non exporté, `SESSION_FULL_SYNC_TTL_MS` interne) n'est le contenu d'aucun ticket 07-15. État réel : `aw-db.ts` reste dans la lib, le barrel exporte toujours `db`, les types de lignes et `PB_BATCH_MAX_REQUESTS`, et `pb-collection.ts` importe `db` en dur. Dérogation consignée dans `run.md` (décision 10, arbitrage orchestrateur) mais restée sans entrée backlog.

Impact : la frontière lib/app tient par le test de frontière (§3.1), mais le schéma métier reste couplé à la lib — toute nouvelle collection entraîne la couche de transport dans le domaine.

## Reco

Lot dédié (contenu manquant de E2/E7) : extraire `enka-db.ts` côté app, injecter `syncMeta`, réduire le barrel, déplacer/rendre interne `SESSION_FULL_SYNC_TTL_MS` ; re-vérifier le test de frontière et l'import `constants/sync`. Décision déjà actée au run, à reprendre quand la zone bouge (nouvelle collection ou extraction workspace).

## Comments
