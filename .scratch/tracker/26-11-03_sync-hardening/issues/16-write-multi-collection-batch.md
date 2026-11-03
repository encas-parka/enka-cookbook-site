# 16: Écriture — lot multi-collections atomique

Type: task

**What to build:** une opération qui touche plusieurs collections (par exemple un prêt et sa projection dans l'événement) est tout ou rien côté serveur. Les écritures locales restent optimistes et reviennent en arrière ensemble si le lot échoue. Une opération trop grosse pour tenir dans une transaction est refusée explicitement.

**Blocked by:** 12 — Lecture : visibilité de l'optimisme (`_rev`) ; 15 — Harnais : faux transport transactionnel.

**Status:** ready-for-agent

**Surfaces :** primitives de lot de la lib, README du module.

- [ ] Une opération sur deux collections qui échoue sur la seconde n'est committée ni sur l'une ni sur l'autre ; le cache local est restauré.
- [ ] Les écritures optimistes et le rollback sont gérés par collection, sans ligne orpheline.
- [ ] Au-delà de la limite de sous-requêtes (50), l'opération est refusée explicitement — jamais découpée silencieusement.
- [ ] La limite et les prérequis serveur (activation du lot, taille, délai) sont documentés dans la section « prérequis de déploiement » du README du module et dans le commentaire de la constante.
- [ ] Les usages mono-collection existants continuent de fonctionner ; les `bulk*` conservent leur découpage et signalent leur échec par lot.
- [ ] Les tests prouvent l'atomicité via le harnais (échec simulé de la seconde collection).
