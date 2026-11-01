# Patterns PocketBase pour les suppressions

Type: research
Status: resolved

## Question

Quels mécanismes PocketBase permettent à un client offline de rattraper les suppressions
hard qui se produisent pendant une coupure — sachant que le delta `updated >= curseur`
ne voit jamais un record supprimé (PB hard-delete, pas de trace), et que le fetch complet
de session ne prune pas les lignes locales absentes du serveur
(`svelte-app/src/lib/db-sync/pb-collection.ts` `runFetch` ~L454) ?

Contexte (audit C1) : deletes sur `events`, `event_materiel`, `teamdocs`, `materiel_loan`
(hard) et `materiel` (soft-delete local) manqués pendant une coupure SSE = lignes fantômes
locales affichées indéfiniment, y compris après reload.

Cadrer :
1. Mécanismes PB pertinents — crons JSVM (`cronAdd`), hook `afterDelete` écrivant des
   tombstones, collection tombstone dédiée + purge programmée, patterns soft-delete.
2. Prior art offline-first : comment RxDB, WatermelonDB, PowerSync (et tout autre lib
   pertinente) propagent-ils les suppressions à travers un canal delta ?
3. 2-3 options transférables à notre architecture (SPA + Dexie + delta sync + SSE),
   avec une reco argumentée.

Livrable : `.scratch/research/26-11-01_patterns-deletes-pocketbase.md` — sourcé
(docs PocketBase officielles, sources datées ; version serveur visée : snapshot migrations
v0.37.5, skill interne `pocketbase-best-practices` à jour sur v0.40).

## Answer

Résolu le 01-11 — rapport complet : [`.scratch/research/26-11-01_patterns-deletes-pocketbase.md`](.scratch/research/26-11-01_patterns-deletes-pocketbase.md).

Faits saillants :
- **PocketBase n'a aucun mécanisme natif de tracking des deletes** (binaire local v0.37.5
  vérifié, doc actuelle v0.41.1) : hard-delete seul, SSE sans replay, rien dans le
  changelog 0.38 → 0.40.6 sur ce périmètre.
- Les primitives suffisantes existent : `cronAdd` (cron 5 champs, minute), hook JSVM
  `onRecordAfterDeleteSuccess` — **post-commit**, non déclenché sur rollback : l'ancrage
  fiable pour écrire une tombstone.
- Prior art convergent : RxDB (`_deleted` = écriture horodatée traversant le checkpoint),
  WatermelonDB (canal `changes.deleted` + table tombstone `deleted_xxx` documentée +
  « Replacement Sync » = purge par diff au fetch complet), PowerSync (journal
  PUT/REMOVE + checkpoints + reprise par id).
- **Constat local aggravant** : nos hooks cascade
  ([`cascade-delete-event.pb.js`](../../pocketbase/pb_hooks/cascade-delete-event.pb.js),
  [`cascade-delete-teams.pb.js`](../../pocketbase/pb_hooks/cascade-delete-teams.pb.js))
  amplifient le trou — 1 delete racine = jusqu'à 7 collections purgées invisiblement pour
  un client déconnecté.
- **Recommandation** : collection tombstone `deletions` (targetCollection/targetId +
  champs de grant copiés) + hooks post-commit sur les collections synchronisées + cron de
  purge ; le delta `updated >= curseur` des tombstones (curseur aligné ADR 0001) pilote
  les deletes locaux ; en filet, purge par diff au fetch complet de session, bornée aux
  fetchs exhaustifs, exclusion des products virtuels. **Soft-delete généralisé rejeté**
  (invasif, conflits UNIQUE).
- Inconvénients honnêtes : rules des tombstones à écrire par collection, deletes non
  tracés si l'écriture post-commit échoue, horizon de purge vs absences longues.

Input reporté vers « Sémantique des suppressions » (débloquée par cette résolution).
