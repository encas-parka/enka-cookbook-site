# 16: Écriture — lot multi-collections atomique

Type: task

**What to build:** une opération qui touche plusieurs collections (par exemple un prêt et sa projection dans l'événement) est tout ou rien côté serveur. Les écritures locales restent optimistes et reviennent en arrière ensemble si le lot échoue. Une opération trop grosse pour tenir dans une transaction est refusée explicitement.

**Blocked by:** 12 — Lecture : visibilité de l'optimisme (`_rev`) ; 15 — Harnais : faux transport transactionnel.

**Status:** done

**Surfaces :** primitives de lot de la lib, README du module.

- [x] Une opération sur deux collections qui échoue sur la seconde n'est committée ni sur l'une ni sur l'autre ; le cache local est restauré. (`createSyncBatch` : un seul `pb.createBatch()` ; `pb-collection-sync-batch.test.ts` § échec sur la seconde collection — serveur inchangé, valeurs et `_rev` restaurés dans les deux tables)
- [x] Les écritures optimistes et le rollback sont gérés par collection, sans ligne orpheline. (snapshots et restauration par collection ; la ligne créée par un upsert optimiste est supprimée au rollback — test § rollback par collection)
- [x] Au-delà de la limite de sous-requêtes (50), l'opération est refusée explicitement — jamais découpée silencieusement. (`PB_BATCH_MAX_REQUESTS = 50` ; `SyncBatchLimitError` levée avant toute écriture ; `createSyncBatch` et le `createBatch` mono partagent le même refus ; tests § au-delà de la limite et § à la limite exacte)
- [x] La limite et les prérequis serveur (activation du lot, taille, délai) sont documentés dans la section « prérequis de déploiement » du README du module et dans le commentaire de la constante. (`db-sync/README.md` § Deployment prerequisites : `batch.enabled`, `maxRequests`, `timeout`, `maxBodySize`, conséquence d'un serveur non configuré, absence de sonde ; JSDoc de `PB_BATCH_MAX_REQUESTS` ; item S2 retiré du § Bulk chunking)
- [x] Les usages mono-collection existants continuent de fonctionner ; les `bulk*` conservent leur découpage et signalent leur échec par lot. (`createBatch` délègue au même cœur atomique en conservant `update`/`upsert`/`delete` et l'incrément `_rev` ; `bulk*` découpent à 50 — `pb-collection-bulk-chunking.test.ts`, `pb-collection-upsert`, `pb-collection-local-revision` et `pb-collection-errors-remove` vertes)
- [x] Les tests prouvent l'atomicité via le harnais (échec simulé de la seconde collection). (`failBatchAt("purchases", 0)` ; 6 tests neufs ; suite complète 144 fichiers / 987 tests verts)
