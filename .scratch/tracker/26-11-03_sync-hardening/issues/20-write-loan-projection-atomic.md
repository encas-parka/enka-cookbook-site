# 20: Écriture — prêt et projection atomiques

Type: task

**What to build:** créer ou modifier un prêt rattaché à un événement met à jour le prêt et la liste du matériel de l'événement ensemble. Un échec ne laisse ni prêt fantôme, ni projection orpheline ; un échec de projection après une écriture du prêt est signalé comme échec partiel typé.

**Blocked by:** 16 — Écriture : lot multi-collections atomique ; 17 — Écriture : ids client et clé d'intention ; 19 — Écriture : erreurs domaine et suppression de matériel.

**Status:** ready-for-agent

**Surfaces :** store matériel, store event-materiel, primitive de lot, probe.

- [ ] Créer un prêt avec un événement écrit le prêt et sa projection dans la même transaction ; un échec n'en laisse aucune des deux.
- [ ] Modifier les matériels ou l'événement d'un prêt met à jour la projection ; un échec de projection remonte une erreur partielle typée et ne laisse pas de prêt fantôme.
- [ ] Supprimer, refuser ou annuler un prêt nettoie ses projections sans être bloqué par une relation de projection.
- [ ] La re-synchronisation d'un prêt ne crée pas de doublon de projection (appariement stable).
- [ ] L'échec de projection ne laisse ni prêt invisible dans la disponibilité, ni ligne d'événement sans provenance exploitable.
- [ ] Les tests couvrent : création atomique, échec de projection, modification, suppression, re-synchronisation.
