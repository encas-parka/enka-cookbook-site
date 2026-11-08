> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: light · Source: review finale sync-hardening (04-11), axe Standards · Ancre: svelte-app/src/lib/db-sync/pb-collection.ts :: createBatch, createSyncBatch, sendBatch

# Deux builders de lot dupliquent les quatre branches d'opération

Le ticket 16 a bien un cœur unique (`sendBatch`) pour la transaction,
l'optimisme et le rollback, mais les builders `createBatch` (mono) et
`createSyncBatch` (multi) dupliquent chacun les branches
`create`/`upsert`/`update`/`delete`, et `sendBatch` rebascule deux fois sur
`op.kind` (optimisme puis envoi).

Conséquence : ajouter une opération ou un champ système se touche en quatre
endroits ; le rapport revendique « un seul cœur », vrai à l'envoi, faux à la
construction.

Reco : une fabrique de builder et un dispatcher uniques, avec un test de
parité mono/multi. Aucun changement de comportement attendu.
