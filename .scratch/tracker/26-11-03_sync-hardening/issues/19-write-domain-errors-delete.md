# 19: Écriture — erreurs domaine et suppression de matériel

Type: task

**What to build:** supprimer un matériel encore prêté affiche un message métier compréhensible au lieu d'une erreur technique. Un matériel dont l'emprunt est terminé (ou refusé, annulé) peut être supprimé, et les événements passés conservent la trace du matériel fourni. La garantie est serveur ; le message est côté application.

**Blocked by:** 14 — Schéma : références faibles des projections ; 16 — Écriture : lot multi-collections atomique ; 17 — Écriture : ids client et clé d'intention.

**Status:** ready-for-agent

**Surfaces :** erreurs typées de la lib, store matériel, modal matériel, hooks serveur, probe.

- [ ] La lib expose des erreurs typées (référence, conflit, interdiction, validation) ; le message utilisateur est décidé côté application.
- [ ] Suppression d'un matériel avec un emprunt demandé ou accepté : message métier lisible, état local cohérent, aucun rejet non géré ni alerte générique.
- [ ] Suppression d'un matériel avec des emprunts terminés, refusés ou annulés : autorisée ; les lignes d'événement restent avec leur snapshot.
- [ ] Un matériel contenant d'autres matériels (rangement) : les enfants sont détachés côté serveur avec un log, tant que la feature rangement n'existe pas.
- [ ] Un 400 de référence sur une suppression est traduit en erreur typée (au mieux), sans correspondance sur le texte du message ; le hook serveur reste la garantie autoritaire.
- [ ] La fonction de décision du hook (emprunt actif → refus ; rangement → détachement) est extraite et testée au seam de la lib ; un probe serveur vérifie le branchement réel et la tombstone produite.
