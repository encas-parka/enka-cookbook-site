# 12: `reconcile` + unification hard-delete materiels/recipes

Type: feat
Status: ready-for-agent
Blocked by: 11

**Ce que ce ticket livre** : le filet de purge par diff, et la fin du
double standard soft/hard. Les lignes fantômes que les tombstones ne
peuvent pas voir (membre parti avant le delete, rétrécissement de grant
`team_left`/retrait `guestUsers`, fantômes d'une team ensuite supprimée,
échec post-commit, absence > 90 j) sont purgées par diff aux fetchs
complets. Les chemins soft-delete de materiels et recipes meurent.

**Détail** (spec §8.3-§8.5, ADR 0006, décisions ticket 03) :

- **Primitive `reconcile()` lib-internal** : exécutée par la lib (jamais par
  les stores) après chaque fetch complet **exhaustif par construction** —
  session full des collections `sessionCursor` (events, teamdocs, materiel,
  materiel_loan) et fetch complet d'event dans la fenêtre `epochFilter`
  (`pb-collection.ts:393-396`) : purge des lignes locales absentes de la
  réponse, **exclusions explicites** (produits virtuels matérialisés
  localement, ids sémantiques non encore servis). Le SSE `team_left` →
  `forceRefresh` existe déjà (`GlobalState.svelte.ts:370-374`) : il manquait
  la purge.
- **Unification materiels** : l'option lib `softDelete: true`
  (`MaterielStore.svelte.ts:58`) meurt — delete = hard + tombstone (ticket
  11). One-shot serveur : hard-delete des rows `materiel.deleted = true`
  (elles deviennent des tombstones et se propagent ; safe — snapshots
  `materielName` dans les prêts, retour undefined-safe).
- **Unification recipes** : `softDeleteRecipe` devient un `remove` ; one-shot
  hard-delete des rows `status: "deleted"` (fallback « Recette inconnue »
  équivalent). One-shots dans `scripts_dev/`, rejouables sans effet.
- **Inchangé** : `purchases` (son `status: "deleted"` est un état du cycle
  d'achat) ; `products` (flag serveur, filtrage client tel quel).
- **Doc** : section `deletions` dans `docs/pocketbase_collections.md` +
  checklist tombstone « ajouter une collection » (transporteurs à remplir,
  clause de règle à vérifier, règle d'authoring « édition concurrente →
  lignes, pas JSON ») — demande explicite de l'auteur (ticket 03 §6).

**Critères d'acceptance :**

- [x] Membre retiré d'une team ensuite supprimée → ses fantômes (events,
      materiel partagé…) purgés au fetch d'event fenêtré
- [x] `team_left` → purge des rows hors nouveau périmètre au forceRefresh
      (implémenté via `resetCursorAndSync` : reset curseur → fetch exhaustif →
      `reconcile()` ; plus direct que `forceRefresh` qui restait un delta)
- [x] Delete materiel par son owner → disparaît chez les autres clients après
      reload **sans** SSE (tombstone + session full)
- [x] Les produits virtuels locaux survivent au `reconcile`
      (`reconcileExclude` sur `products`)
- [x] 0 usage résiduel de `softDelete` / `softDeleteRecipe` ; rows one-shot
      purgées côté serveur, tombstones reçues par les clients
      (`scripts_dev/purge-soft-deleted.ts`)
- [x] Section `deletions` + checklist dans `docs/pocketbase_collections.md`
- [ ] Click-through deletes + prêt/retour materiel ; `bun run check` + tests
      verts, une fois (log `/tmp/opencode`) — passe humaine en attente
      (`clickthrough.md` § Ticket 12)

**Preuves** : `pb-collection-reconcile.test.ts` (6 contrats) ·
`pb-collection.ts` (`reconcileLocalRows` + `runFetch` transactionnel) ·
`GlobalState.svelte.ts` (`team_left` → `resetCursorAndSync`) ·
`MaterielStore.deleteMateriel` + `RecipesStore.deleteRecipe` (hard delete) ·
`ProductsStore` (`isVirtualProductRow` en `reconcileExclude`) ·
`docs/pocketbase_collections.md` (section `deletions` + checklist) ·
`scripts_dev/purge-soft-deleted.ts` (one-shot rejouable).
