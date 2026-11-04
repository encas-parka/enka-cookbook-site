# 18: Écriture — échec partiel explicite et compteurs exacts

Type: task

**What to build:** quand une écriture volumineuse ne tient pas dans une transaction et qu'un lot échoue, l'utilisateur apprend exactement ce qui a été enregistré et ce qui ne l'a pas été. Un nouvel essai ne recrée pas ce qui existe déjà et n'écrase pas ce qui a changé entre-temps.

**Blocked by:** 16 — Écriture : lot multi-collections atomique ; 17 — Écriture : ids client et clé d'intention.

**Status:** done

**Surfaces :** primitives bulk, store produits, modal d'achat groupé, todos d'événement.

- [x] L'échec d'un lot remonte une erreur typée portant le committé réel (enregistrements et position de l'échec). (`PartialBatchError { committed, failedAt, cause }` levée par `bulkCreate`/`bulkUpdate`/`bulkUpsert`/`bulkDelete` au premier lot en échec ; `committed` = records des lots précédents, ids pour `bulkDelete` ; `failedAt` = index du premier item du lot fautif ; test `pb-collection-bulk-partial.test.ts`)
- [x] Un achat groupé partiel ne renvoie jamais un faux succès : `success: false` avec des compteurs égaux au commit réel. (`createGroupPurchase` compte les upserts réellement matérialisés, les achats présents/committés (dont `PartialBatchError.committed`) et la dépense ; test `products-store-create.test.ts` « achat groupé partiel » ; `batchUpdateProducts` compte le committé partiel et `EventTodosStore.addTodos` remonte l'erreur typée)
- [x] Le message affiché à l'utilisateur distingue clairement les lignes enregistrées des lignes manquantes. (`GroupPurchaseModal` : « Achat groupé partiel : N ligne(s) enregistrée(s), M manquante(s) » + état de la dépense ; le test épinglé « les achats sont vides » est corrigé — sa cause était la date de service du fixture, pas le filtre — et vérifie désormais un achat par manque)
- [x] Le rejeu pré-filtre les identifiants déjà présents et n'envoie que les manquants ; aucun `upsert` de rejeu n'écrase l'existant. (`createGroupPurchase` et `addTodos` lisent leurs clés d'intention dans Dexie et ne renvoient que les manquantes ; `#ensureSyncedProduct` ne réécrit pas un produit déjà miroité ; test : ligne committée modifiée entre-temps intacte après rejeu)
- [x] Aucune compensation destructive (re-suppression de lots committés) n'est introduite. (`chunked()` n'annule que le lot fautif (rollback du miroir par `sendBatch`), les lots précédents restent committés ; testé serveur + miroir dans `pb-collection-bulk-partial.test.ts`)
- [x] Les compteurs d'un achat groupé réussi restent exacts (produits, achats, dépense). (`totalProductsCreated` = upserts matérialisés, `totalPurchasesCreated` = achats enregistrés (pré-existants + committés), `totalExpensesCreated` = 0/1 réel ; les 1007 tests de 17 restent verts, suite 146 fichiers / 1015 tests)
