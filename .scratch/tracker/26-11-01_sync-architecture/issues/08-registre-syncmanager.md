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

- [x] Les 9 collections syncées ont leur participant enregistré (inclut
      materiels ET materiel_loans, products ET purchases, ingredients ET
      categories) *(compte réel mesuré : 10 collections via
      `createSyncCollection` + `teams` syncée à la main dans
      `NativeTeamsStore` — participant sans collection déclarée ; le « 9 »
      était un sous-compte, l'énumération du ticket était juste — 13
      participants au total avec les 2 non-collection de GlobalState)*
- [x] Tests d'architecture verts : un `createSyncCollection` sans
      participant fait échouer le test (éprouvé une fois en retirant un
      enregistrement volontairement) *(rouge vérifié 2× — complétude :
      retrait de `event_materiel` → `["event_materiel"]` non couvert, log
      `/tmp/opencode/tests-08-probe-completude-rouge.log` ; frontière :
      retrait de l'exception → détection de `pb-realtime.ts`, log
      `/tmp/opencode/tests-08-probe-frontiere-rouge.log`. Note : le scan
      frontière porte une exception documentée pour `pb-realtime.ts`
      (couplage StatusBar connu, run.md §09) — son inversion est le
      contenu du ticket 09 (spec §3.2/§6), retirer l'entrée avec lui)*
- [ ] Comportement inchangé : boot / login / visiteur / logout / resync /
      purge passent encore par les listes actuelles, click-through à
      périmètre constant *(passe humaine — décision 11 du run ; entrée
      ticket 08 dans `clickthrough.md` ; la non-régression automatisable
      est prouvée par la suite : 714 tests verts, 0 modif de test existant)*
- [x] `bun run check` + suite complète verts, une fois (log `/tmp/opencode`)
      *(check 198 fichiers 0 erreur ; 714 tests verts — 705 existants + 9
      nouveaux, exit 0, log `/tmp/opencode/tests-08-registre.log`. Un 1ᵉʳ
      run avait flaké sur une erreur de teardown hors périmètre
      (`CreateIngredientModal`, timer de focus 50 ms après teardown jsdom ;
      vert seul, vert au run complet — log
      `/tmp/opencode/tests-08-registre-run1-flake.log`, finding différée)*
