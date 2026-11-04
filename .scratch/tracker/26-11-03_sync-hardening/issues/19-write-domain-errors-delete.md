# 19: Écriture — erreurs domaine et suppression de matériel

Type: task

**What to build:** supprimer un matériel encore prêté affiche un message métier compréhensible au lieu d'une erreur technique. Un matériel dont l'emprunt est terminé (ou refusé, annulé) peut être supprimé, et les événements passés conservent la trace du matériel fourni. La garantie est serveur ; le message est côté application.

**Blocked by:** 14 — Schéma : références faibles des projections ; 16 — Écriture : lot multi-collections atomique ; 17 — Écriture : ids client et clé d'intention.

**Status:** done

**Surfaces :** erreurs typées de la lib, store matériel, modal matériel, hooks serveur, probe.

- [x] La lib expose des erreurs typées (référence, conflit, interdiction, validation) ; le message utilisateur est décidé côté application. (`pb-collection.ts` : `RecordReferencedError`, `RecordConflictError`, `RecordForbiddenError`, `RecordValidationError` ; mapping best-effort par opération + statut + forme `response` ; exportées par `pb-sync.ts` ; message dans `MaterielStore.resolveMaterielDeleteError`.)
- [x] Suppression d'un matériel avec un emprunt demandé ou accepté : message métier lisible, état local cohérent, aucun rejet non géré ni alerte générique. (Hook `onRecordDeleteRequest` → 400 ; `MaterielStore.deleteMateriel` laisse remonter l'erreur typée sans écrire `#error` ; `MaterielModal` passe un résolveur de message et absorbe le rejet en gardant la modale ouverte ; tests `materiel-store-delete.test.ts` et `MaterielModal.test.ts`.)
- [x] Suppression d'un matériel avec des emprunts terminés, refusés ou annulés : autorisée ; les lignes d'événement restent avec leur snapshot. (Décision : seuls `asked`/`accepted` bloquent ; probe `probe-t19-materiel-delete.ts` : prêt `completed` → 204, projection `event_materiel` conservée avec son `sourceMaterielId`.)
- [x] Un matériel contenant d'autres matériels (rangement) : les enfants sont détachés côté serveur avec un log, tant que la feature rangement n'existe pas. (Hook : enfants `storeIn` → `storeIn = ""` + log `Materiel children detached` ; si un prêt actif bloque, le refus précède le détachement ; vérifié par la probe.)
- [x] Un 400 de référence sur une suppression est traduit en erreur typée (au mieux), sans correspondance sur le texte du message ; le hook serveur reste la garantie autoritaire. (`toDomainWriteError` : 400 sur `remove` → `RecordReferencedError`, 400 create/update → `RecordValidationError`, `validation_not_unique`/409 → `RecordConflictError`, 403 → `RecordForbiddenError` ; statut et corps conservés sur l'erreur ; test `pb-collection-errors-remove.test.ts`.)
- [x] La fonction de décision du hook (emprunt actif → refus ; rangement → détachement) est extraite et testée au seam de la lib ; un probe serveur vérifie le branchement réel et la tombstone produite. (`pb_hooks/lib/materiel-delete-guard.js` + `materiel-delete-guard.test.ts` (12 cas, dont les octets JSON du JSVM) ; probe verte sur copie jetable : refus 400, record intact, aucune tombstone, delete `completed` → tombstone, détachement, projection conservée.)
