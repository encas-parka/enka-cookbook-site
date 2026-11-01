# 08: Registre SyncManager — déclaration unique des capacités (expand)

Type: refactor
Status: ready-for-agent
Blocked by: 07

**Ce que ce ticket livre** : la lib db-sync expose un registre où chaque
participant déclare **une fois** ses capacités de sync (`loadCache`,
`syncInitial`, `syncRevalidate`, `setupRealtime`, `purgeLocal`,
`resetCursorAndSync`), son scope (`auth-scoped` / `public` /
`event-scoped`) et son état `realtimeActive`. **Première moitié du refactor
large (expand-contract)** : le registre et les enregistrements coexistent
avec les 11 listes actuelles, qui continuent de piloter — zéro changement de
comportement, lot vert. La bascule (contract) est le ticket 09.

**Détail** (spec §4 + §12) :

- `db-sync/registry.ts` : interface `SyncParticipant` + `SyncRegistry`
  (`register` idempotent par id, `byScope`, `withCapability`, `get`).
- Self-registration à l'instanciation des singletons : EventsStore,
  RecipesStore, MaterielStore (2 participants : materiels + materiel_loans),
  ProductsStore (2 : products + purchases), TeamdocsStore, RecipeDataStore
  (2 : ingredients + categories), EventMaterielStore, NativeTeamsStore —
  chaque participant wrapping ses méthodes existantes, pas de réécriture.
- Participants non-collection enregistrés depuis `GlobalState` :
  `joinLinks-cache` (purgeLocal seulement) et `user-topics` (setupRealtime
  seulement — le topic `user_${userId}` reste où il est, juste déclaré).
- La lib expose `registeredCollectionNames()` : `createSyncCollection`
  déclare la collection au registre à sa création.
- **Tests d'architecture** (`db-sync/__tests__/architecture.test.ts`) :
  1. frontière — scan regex des sources `db-sync/**` : aucun import
     `$lib/stores|$lib/services|$lib/routes|$lib/components` ;
  2. complétude — tous les modules de stores importés, chaque
     `registeredCollectionNames()` couvert par un participant store.

**Critères d'acceptance :**

- [ ] Les 9 collections syncées ont leur participant enregistré (inclut
      materiels ET materiel_loans, products ET purchases, ingredients ET
      categories)
- [ ] Tests d'architecture verts : un `createSyncCollection` sans
      participant fait échouer le test (éprouvé une fois en retirant un
      enregistrement volontairement)
- [ ] Comportement inchangé : boot / login / visiteur / logout / resync /
      purge passent encore par les listes actuelles, click-through à
      périmètre constant
- [ ] `bun run check` + suite complète verts, une fois (log `/tmp/opencode`)
