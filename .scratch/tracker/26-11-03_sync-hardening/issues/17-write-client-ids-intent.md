# 17: Écriture — ids client et clé d'intention

Type: task

**What to build:** toute création partie d'un écran porte un identifiant généré au moment de l'intention. Une réponse perdue puis une resoumission — même après un rechargement de page — ne crée pas de doublon. Le geste est partagé, pas réinventé par chaque store.

**Blocked by:** 13 — Lecture : canaux d'erreur et bannière de fraîcheur ; 16 — Écriture : lot multi-collections atomique.

**Status:** done

**Surfaces :** helper d'intention partagé, chemin de création de la lib, stores de création, formulaires des flux coûteux.

- [x] Tout create du périmètre D4 porte un identifiant client généré au point d'intention et transmis à la primitive de création. (8 stores : `addTodo`/`addTodos`, `createPurchase`/`createGroupPurchase`/`createExpense`/`createProduct`, `createDocument`/`createEventDocument`, `createMateriel`/`createLoan`, `createRecipe`, `addIngredient`/`addCategory`, `addItem`/`addHeaderWithAllocation`, `createTeam` ; sans `IntentKey` fourni, le store génère `newPbId()` au point d'appel. `services/pb-invitations.ts` exclu — claim étrangère `AWAITING-OK`)
- [x] Une réponse perdue suivie d'une resoumission avec la même clé ne duplique pas ; la réconciliation relit l'enregistrement sous la clé et le rejette si la clé est inconnue du serveur. (`createWithIntent`/`reconcileIntent(s)` ; `intent-key.test.ts` § réponse perdue, clé inconnue, accept refusé ; `EventTodosStore.test.ts`, `products-store-create.test.ts`, `materiel-store-loan-sync.test.ts` ; fake transport : id préservé + dupliqué rejeté)
- [x] Pour les flux coûteux (achats, prêts, invitations), la clé survit à un rechargement (stockage de session, effacée au succès) ; les flux anodins peuvent la garder en mémoire. (`LoanForm`, `GroupPurchaseModal`, `AddProductModal`, validation rapide, dépenses en `sessionStorage` + `clear()` au succès ; facture/dépense dérivées de l'intention ; todos/matériel/équipes/ingrédients/catégories/documents/recettes en mémoire ; `clearPersistedIntentKeys()` au logout. Invitations hors périmètre)
- [x] Un helper partagé porte génération, réutilisation et réconciliation ; aucun store ne réimplémente sa variante. (`db-sync/intent-key.ts` : `IntentKey`, `createWithIntent`, `reconcileIntent(s)`, `clearPersistedIntentKeys` ; `EventsStore` ne garde plus `#reconcileCreatedEvent` et délègue au helper ; `newPbId()` ré-exporté depuis `utils/pb-id`)
- [x] La création d'événement conserve son comportement actuel (déjà idempotent) et sert de référence au helper. (signature `createEventWithTeams(data, teamIds, submissionKey?)` inchangée ; `events-store-create.test.ts` vert sans attente modifiée ; un id client est désormais généré aussi sans clé d'appelant)
- [x] Les tests couvrent : réponse perdue, resoumission même session, resoumission après rechargement. (`intent-key.test.ts` 12 tests ; `EventTodosStore.test.ts` +4 ; `products-store-create.test.ts` +2 ; `materiel-store-loan-sync.test.ts` +1 ; `AddProductModal.test.ts` +1 avec `sessionStorage` pré-rempli ; suite 145 fichiers / 1007 tests)
