# 20: Écriture — prêt et projection atomiques

Type: task

**What to build:** créer ou modifier un prêt rattaché à un événement met à jour le prêt et la liste du matériel de l'événement ensemble. Un échec ne laisse ni prêt fantôme, ni projection orpheline ; un échec de projection après une écriture du prêt est signalé comme échec partiel typé.

**Blocked by:** 16 — Écriture : lot multi-collections atomique ; 17 — Écriture : ids client et clé d'intention ; 19 — Écriture : erreurs domaine et suppression de matériel.

**Status:** done

**Surfaces :** store matériel, store event-materiel, primitive de lot, probe.

- [x] Créer un prêt avec un événement écrit le prêt et sa projection dans la même transaction ; un échec n'en laisse aucune des deux. (`MaterielStore.createLoan` : un `createSyncBatch` — `materiel_loan.create` + `event_materiel` (header + allocation) ; `stageLoanProjection` lit Dexie pour l'event cible. Test : échec de la collection `event_materiel` → aucun prêt serveur ni Dexie, aucune projection ; probe serveur `probe-t20-loan-projection-atomic.ts` : lot valide 200, lot invalide 400, prêt absent.)
- [x] Modifier les matériels ou l'événement d'un prêt met à jour la projection ; un échec de projection remonte une erreur partielle typée et ne laisse pas de prêt fantôme. (`MaterielStore.updateLoan` : `materiel_loan.update` + projection (retrait ancien event, upserts/retraits nouvel event) dans un lot ; échec → `EventMaterielSyncError` (message métier, cause conservée) et prêt local/serveur intact. `LoanForm` affiche ce message en erreur, plus en avertissement de succès partiel.)
- [x] Supprimer, refuser ou annuler un prêt nettoie ses projections sans être bloqué par une relation de projection. (`deleteLoan` / `refuseLoan` / `cancelLoan` : retrait des projections + delete/update du prêt dans le même lot ; références faibles (ADR 0010) donc aucune relation serveur à détacher. Un header auto-créé est retiré ; s'il est encore référencé par un apport non lié, il survit, détaché (`loanId: null`).)
- [x] La re-synchronisation d'un prêt ne crée pas de doublon de projection (appariement stable). (Appariement par `sourceMaterielId` dans Dexie ; ids de projection **dérivés** de `(prêt, matériel, rôle)` (`derivePbId`) et écrits en `upsert` : un rejeu réécrit la même ligne. Test de rejeu `createLoan` avec la même `IntentKey` : 1 prêt, 2 lignes ; `syncFromLoan` rejoué : 4 lignes, pas 6.)
- [x] L'échec de projection ne laisse ni prêt invisible dans la disponibilité, ni ligne d'événement sans provenance exploitable. (Transaction unique : les deux collections committent ou non. Chaque allocation créée porte `loanId` + `sourceMaterielId` ; le header auto-créé porte `loanId` comme provenance. Rollback par collection de `sendBatch` restaure le miroir.)
- [x] Les tests couvrent : création atomique, échec de projection, modification, suppression, re-synchronisation. (`materiel-store-loan-sync.test.ts` : 12 ; `event-materiel-store-resync.test.ts` : +3 (projections atomiques, idempotence, échec deuxième ligne, deux créations du header) ; `materiel-store-return-stock.test.ts` : interception du lot ; `pb-id.test.ts` : 4 ; probe serveur verte sur copie jetable.)
