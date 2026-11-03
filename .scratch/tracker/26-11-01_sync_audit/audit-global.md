# Audit de synchronisation — UI ↔ stores ↔ PocketBase

> **Snapshot d'audit** — commit `e3db666a7a8e726caa552d3861e87303f35fb5f8` (03-11-2026).
> Ne pas éditer au fil des correctifs : les ancres sont des **symboles**, pas des lignes.
> La traçabilité (findings → specs → tickets → tests → click-through) vit dans
> `.scratch/tracker/26-11-03_sync-hardening/run.md`.
> Les addenda F15/F16 viennent du click-through du run 26-11-01 : ils ne figuraient
> pas dans l'audit initial et sont datés en §6.

**Méthode** : lecture statique de `db-sync/`, `stores/`, `scripts/`, des ADR et de `docs/flux-session.md`, croisée avec le code source du SDK PocketBase `0.28.1` (`RealtimeService`, `RecordService`, `Client`) et du serveur `0.37.5` (`apis/realtime.go`) pour les sémantiques de souscription. Aucun fichier modifié. Les tests n'ont pas été exécutés : `node_modules` est absent du worktree.

> **Convention d'ancrage** : `fichier :: symbole` désigne une fonction, une méthode, une classe ou une option stable. `grep` donne le motif qui retrouve le point chaud. `test` donne le contrat qui doit rester vert ou rougir. Si un symbole est renommé, le test et le ticket changent avec lui — c'est l'ancre la plus fiable.

---

## 1. Synthèse

| # | Sévérité | Constat | Certitude |
|---|---|---|---|
| **F1** | Critique | La connexion SSE survit au logout ; PocketBase fige l'auth de la souscription côté serveur ; un changement de compte casse le realtime et réinjecte les données de l'ancien compte | Élevée |
| **F2** | Critique | `realtimeActive` est posé `true` avant que la souscription soit établie ; les rejets sont ignorés ; `ensureRealtime` ne répare donc jamais un login hors-ligne | Élevée |
| **F3** | Élevé | `reconcile()` purge les events hors de la fenêtre `epochFilter` de 90 j — perte locale définitive de l'historique | Élevée |
| **F4** | Élevé | `MaterielStore` et `ProductsStore` n'ouvrent leur lecture Dexie qu'après un fetch réseau réussi → cache invisible hors ligne | Élevée |
| **F5** | Moyen | L'écriture « optimiste » n'est pas visible dans l'UI (bridge comparant `updated` seul) ; le rollback non plus | Élevée |
| **F6** | Moyen | Les collections event-scoped s'abonnent en `*` sans filtre → miroir Dexie de tous les events accessibles | Élevée |
| **F7** | Moyen | `NativeTeamsStore` laisse des équipes fantômes en Dexie ; `team_left` ne rafraîchit pas les teams | Élevée |
| **F8** | Moyen | Écritures multi-collections non atomiques ; compteurs faux en cas d'échec partiel ; duplication au retry | Élevée |
| **F9** | Moyen | Concurrence fetch/écriture : upsert inconditionnel, `reconcile` vs delta, déclencheur de resync droppé | Moyenne |
| **F10** | Moyen | Un 400/403 de fetch est classé « expired » ou « unreachable » | Élevée |
| **F11** | Faible | Participants dupliqués au registre → méthodes partagées invoquées deux fois | Élevée |
| **F12** | Moyen | Les suppressions publiques ne sont jamais purgées chez un visiteur | Élevée |
| **F13** | Moyen | Idempotence de création limitée aux events | Élevée |
| **F14** | Moyen | Échec d'initialisation d'une page event non retenté | Élevée |
| **F15** | Moyen | État d'erreur collant, global et bloquant : une panne transitoire remplace le contenu et survit aux succès *(addendum CT 5b)* | Élevée |
| **F16** | Moyen | Delete d'un matériel référencé : 400 serveur non typé, rollback local et rejet non géré *(addendum CT 11)* | Élevée |

---

## 2. Findings critiques

### F1 — Le SSE ne meurt pas au logout : realtime cassé au changement de compte et données de l'ancien compte réinjectées

**Ancres**
- `svelte-app/src/lib/stores/GlobalState.svelte.ts` :: `GlobalState.logout` (ordre `teardownRealtimeSignals` → `pbLogout` → `#ensureCacheForIdentity`)
- `svelte-app/src/lib/db-sync/pb-realtime.ts` :: `teardownRealtimeSignals`
- `svelte-app/src/lib/db-sync/pb-collection.ts` :: `unsubscribeAll`
- `purgeLocal` qui ne désabonnent pas : `EventsStore`, `MaterielStore`, `TeamdocsStore`, `EventMaterielStore`, `EventTodosStore`
- Tests : `pb-realtime-signals.test.ts`
- Grep : `teardownRealtimeSignals|pbLogout|purgeLocal|realtimeInitialized`
- Source PB : `apis/realtime.go` :: `realtimeSetSubscriptions`, `realtimeBroadcastRecord`, `isSameAuth`

**Mécanisme** :

1. Au logout, `teardownRealtimeSignals()` ne retire que la souscription `PB_CONNECT`. Les abonnements des stores restent dans la map du SDK, donc l'`EventSource` **reste ouvert**.
2. `pbLogout()` ne fait que `pb.authStore.clear()` ; le SDK ne ferme pas le realtime (`Client.ts` ne branche rien sur `authStore`).
3. Côté serveur, `POST /api/realtime` enregistre l'auth du client au moment de la souscription (`realtimeSetSubscriptions` → `client.Set(RealtimeClientAuthKey, e.Auth)`), et la diffusion réévalue les règles **avec cette auth figée** (`realtimeBroadcastRecord` → `requestInfo.Auth = clientAuth`). Un logout client ne l'efface pas.
4. À la connexion du compte B, toute nouvelle soumission sur ce même `clientId` est refusée : `if clientAuth != nil && !isSameAuth(clientAuth, e.Auth) { return Forbidden }`. Donc `initRealtimeSignals` (qui s'abonne à `PB_CONNECT`) reçoit un 403, les stores qui re-souscriraient aussi, et le SDK garde localement un état « envoyé » qui ne correspond plus au serveur.
5. En attendant, les souscriptions du compte A restent actives côté serveur et les handlers continuent d'écrire dans Dexie, **après la purge** : les bridges (restés vivants) peuvent réafficher ces lignes.

```mermaid
sequenceDiagram
    participant A as Compte A
    participant B as Compte B
    participant SDK as SDK PB (clientId C)
    participant S as Serveur PB
    participant DX as Dexie

    A->>S: POST /api/realtime (auth A, subs events/materiel/teamdocs)
    Note over S: client C → auth = A
    A->>SDK: logout (clear authStore)
    Note over SDK: EventSource reste ouvert<br/>subs A toujours dans la map
    SDK->>DX: purge des tables (mais handlers vivants)
    S-->>DX: events visibles par A continuent d'arriver
    B->>SDK: login (auth B)
    B->>S: POST /api/realtime (auth B)
    S-->>B: 403 auth mismatch
    Note over S: subs A toujours actives
```

**Conséquence** : realtime mort pour B jusqu'à un rechargement complet (ou une vraie coupure de l'EventSource) ; données de A susceptibles d'apparaître dans la session B si la phase réseau de B échoue ou tarde. L'entrée backlog `26-10-12_debt_logout-sans-desabonnement-sse` minimise le risque (« livraisons filtrées, aucune fuite ») : les sources PB montrent que le filtre s'applique **avec l'auth de A**, pas celle de B. Cette entrée mérite d'être requalifiée.

**Correctif** : au logout, fermer le realtime avant `pbLogout()` — `await pb.realtime.unsubscribe()` (qui, sans abonné restant, appelle `disconnect()` et ferme l'EventSource), puis réinitialiser les flags `#realtimeInitialized` et les maps de souscriptions dans chaque `purgeLocal`. Au login, la connexion repart en invité puis s'élève vers l'auth du nouvel utilisateur (le serveur autorise explicitement `guest -> auth`).

---

### F2 — La souscription est déclarée active avant d'être établie : le correctif `ensureRealtime` ne s'active jamais

**Ancres**
- `svelte-app/src/lib/db-sync/pb-collection.ts` :: `subscribeToCollection`, `unsubscribe`, `unsubscribeAll`
- `svelte-app/src/lib/db-sync/pb-realtime.ts` :: `initRealtimeSignals`
- `svelte-app/src/lib/db-sync/session-orchestrator.ts` :: `SessionOrchestrator.#ensureRealtime`, `startSession`, `performResync`
- `setupRealtime` des stores : `EventsStore`, `MaterielStore`, `TeamdocsStore`, `EventMaterielStore`, `EventTodosStore`, `ProductsStore`, `RecipesStore`, `RecipeDataStore`
- Tests : `pb-realtime-signals.test.ts`, `session-orchestrator.test.ts`
- Grep : `subscribePromise|realtimeActive|realtimeInitialized|ensureRealtime`

**Mécanisme** : le SDK `subscribe()` **rejette** quand la connexion initiale échoue (`connectErrorHandler` rejette `pendingConnects` si `clientId` est vide). Or :

- `subscribeToCollection` retourne une `PbSubscriptionRef` synchroniquement et ne consomme jamais le rejet (`subscribePromise.then` sans `.catch`) → unhandled rejection ;
- les stores appellent `subscribe()` sans l'attendre puis passent `#realtimeInitialized = true` / `realtimeActive = true` immédiatement ;
- `ensureRealtime` ne rappelle que les participants à `realtimeActive === false`. Il ne voit donc jamais l'échec.

Résultat : un login hors-ligne — cas explicitement visé par l'ADR 0005 — produit une session **sans aucun temps réel**, y compris après le retour du réseau (`notifyOnline` → resync → `ensureRealtime` no-op → `isConnected` reste faux → aucun statut « connecté »). Même chose au boot si la connexion initiale échoue, car `initRealtimeSignals` n'est jamais retenté sur `online`.

**Correctif** : rendre `subscribe` asynchrone (`await` de la promesse SDK) ; n'écrire `#realtimeInitialized` qu'après résolution ; `catch` → nettoyer l'entrée de la map et laisser `realtimeActive` faux. Ajouter un `ensureRealtimeSignals()` idempotent appelé par `notifyOnline`/resync quand `!pb.realtime.isConnected`. Test à ajouter : stub SDK dont `subscribe` rejette → le participant reste inactif et le resync suivant le ré-arme.

---

### F3 — `reconcile` purge l'historique des events hors fenêtre de 90 jours

**Ancres**
- `svelte-app/src/lib/db-sync/pb-collection.ts` :: `runFetch`, `reconcileLocalRows`
- `svelte-app/src/lib/stores/EventsStore.svelte.ts` :: `#sessionFetchOptions`, options de `createSyncCollection`
- `svelte-app/src/lib/constants/sync.ts` :: `EVENTS_EPOCH_FLOOR_DAYS`
- Tests : `pb-collection-reconcile.test.ts`, `pb-sync-session-cursor.test.ts`
- Grep : `epochFilter|reconcileLocalRows|shouldReconcile`

**Mécanisme** : le fetch de session des events est borné à `dateEnd >= now - 90 j || dateEnd = ''`. Il est marqué `exhaustive = !meta?.lastSync` (session full), donc `reconcileLocalRows()` s'exécute. Pour une collection **non scopée**, il lit `table.toArray()` entier et supprime toute ligne absente de la réponse. Les events terminés depuis plus de 90 jours, pourtant légitimes et présents dans le cache, ne sont pas dans la réponse → **supprimés**. Comme les fetchs suivants sont des deltas et que le full de session suivant réapplique la même borne, ils ne reviennent jamais (sauf mutation serveur ultérieure).

Cela contredit :
- le commentaire de `#sessionFetchOptions` (« l'historique s'accumule ») ;
- `loadAllPastEvents` (« tous les événements déjà disponibles ») ;
- la note de recherche `.scratch/research/26-11-01_patterns-deletes-pocketbase.md` § Option B : « purger au-delà de la fenêtre interrogée détruirait des lignes vivantes » ;
- l'intention du ticket 12 (« purge dans la fenêtre `epochFilter` »), que le code ne restreint pas.

La même mécanique est correcte pour `teamdocs`, `materiel`, `materiel_loan` (fetch full non borné) et pour les collections event-scoped (`scopeField`).

**Correctif recommandé** : ajouter au fetch une notion de **périmètre de réconciliation** distinct du périmètre de fetch. Par exemple une option par appel `reconcileFilter?: (row: T) => boolean` fournie par `EventsStore` (`row.dateEnd === "" || row.dateEnd >= floor`), utilisée dans `reconcileLocalRows`. Alternative : retirer `epochFilter` (full non borné) ou désactiver `reconcile` sur events et traiter `team_left` par un full non borné ciblé. Test à ajouter : event local à J-120 + event serveur récent → `initialFetch` doit conserver le premier.

---

### F4 — Le cache n'est pas exposé hors ligne pour le matériel et les produits d'event

**Ancres**
- `svelte-app/src/lib/stores/MaterielStore.svelte.ts` :: `loadCache`, `#startObservation`, `#runRevalidation`
- `svelte-app/src/lib/stores/ProductsStore.svelte.ts` :: `initialize`, `#startDataSubscription`
- Routes : effets d'init de `EventMaterielPage`, `EventTodosPage`, `EventProductsPage`
- Tests : `stores-session-fullsync.test.ts`, `event-materiel-store-resync.test.ts`
- Grep : `startObservation|startDataSubscription|loadCache`

**Mécanisme**
- `MaterielStore.#startObservation` est appelé à la fin de `#runRevalidation`, donc seulement après les deux fetchs. `loadCache` ne lit rien et ne démarre rien.
- `ProductsStore.initialize` appelle `#startDataSubscription` **après** `initialFetch` products + purchases. En cas d'échec réseau, `initialize` rejette avant et aucune souscription liveQuery n'existe.

**Conséquence** : sur un boot hors ligne (ou un retour sur un event déjà visité), les tables Dexie contiennent les données mais le store expose `[]`. La navigation du login est pourtant coupée après `loadCache` précisément pour afficher le cache. C'est une régression du contrat offline-first, silencieuse (pas d'erreur visible, juste des listes vides).

```mermaid
sequenceDiagram
    participant Boot
    participant Store
    participant Dexie
    participant PB
    Boot->>Store: loadCache()
    Note over Store: MaterielStore : ne lit rien<br/>ProductsStore : pas de liveQuery
    Boot->>PB: syncInitial (full)
    alt réseau OK
        PB-->>Dexie: upserts
        Store->>Dexie: startObservation / startDataSubscription
        Note over Store: UI peuplée — seulement maintenant
    else réseau KO
        PB--xStore: reject
        Note over Store: aucune observation<br/>UI vide malgré le cache
    end
```

**Correctif** : démarrer l'observation au moment de `loadCache` (Materiel) et au début de `initialize` (Products), avant tout réseau ; ne jamais conditionner l'abonnement liveQuery à un fetch réussi. Pour `MaterielStore`, rendre `#startObservation` idempotent et le retirer de `#runRevalidation`.

---

### F5 — L'écriture optimiste n'est pas visible : comparaison sur `updated` seul

**Ancres**
- `svelte-app/src/lib/db-sync/aw-bridge.ts` :: `bridgeToMap`
- `svelte-app/src/lib/stores/ProductsStore.svelte.ts` :: `#onDataChange` (fingerprint)
- `svelte-app/src/lib/db-sync/pb-collection.ts` :: `update` (écriture optimiste), `createBatch.send`
- Tests : `pb-sync-fullchain.test.ts`, `products-store-reactivity.test.ts`
- Grep : `existing.updated !== item.updated|_version`

**Mécanisme** : `update()` écrit immédiatement dans Dexie, mais sans modifier `updated` (champ système retiré du payload). Le liveQuery se réveille, le bridge compare `existing.updated` et `item.updated` : identiques → `map.set` est sauté. L'UI ne voit donc la valeur qu'à la **confirmation serveur** (qui, elle, bump `updated`). Le rollback, qui restaure un snapshot de même `updated`, est également invisible. Le contrat « optimistic update with rollback » du README et des tests n'est pas tenu.

Nuance : `MaterielStore` ne compare pas (il remplace `#raw`) et affiche donc bien l'optimisme ; le comportement est **hétérogène** entre stores. `ProductsStore` est également concerné par son fingerprint.

**Correctif** : comparer un contenu (hash/fingerprint) plutôt que `updated`, ou toujours `map.set` (coût : un objet par changement, volume faible), ou ajouter un champ local de révision non envoyé à PB. C'est à rapprocher du backlog `26-10-22_debt_pb-sync-upsert-garde-contenu`, mais dans le sens inverse (ici c'est le bridge qui filtre). Test à ajouter : `table.update` locale sans bump `updated` → la map réactive doit changer.

---

## 3. Findings importants

### F6 — Les souscriptions SSE event-scoped ne sont pas filtrées

**Ancres** : `EventMaterielStore` :: `initializeForEvent` ; `EventTodosStore` :: `initializeForEvent` ; `ProductsStore` :: `initialize` ; `pb-collection.ts` :: `subscribeToCollection` ; test `event-materiel-store-resync.test.ts` ; grep `\.subscribe\(\)|subscribe\(\{`.

Les trois stores appellent `subscribe()` avec `topic = "*"` et **sans filtre**, alors que le fetch et le curseur sont scopés par `eventId`. Conséquence : dès qu'une page event est ouverte, tous les changements de toutes les collections event de tous les events accessibles sont écrits dans Dexie. Cela contourne le design « event-scoped exclu des phases de session » et fait grossir le cache sans borne (le `reconcile` scoped ne purge pas les autres events). Le `PbSubscribeOptions.filter` existe et PB le supporte (les options sont sérialisées dans la souscription et réévaluées par le serveur). Correctif : filtrer par `eventId` et re-souscrire au changement d'event (un POST SSE par navigation, coût faible).

### F7 — Équipes fantômes et `team_left` sans rafraîchissement

**Ancres** : `NativeTeamsStore` :: `loadCache`, `#loadTeams`, `#setupRealtimeInternal`, `destroy` ; `GlobalState` :: `#setupUserRealtime` (actions `team_joined`/`team_left`) ; table Dexie `nativeTeams` ; test `globalstate-team-join-resync.test.ts` ; grep `nativeTeams|team_left|team_joined`.

`NativeTeamsStore.#loadTeams` supprime les équipes absentes **en mémoire** mais pas dans `db.nativeTeams` ; `loadCache` recharge ensuite toutes les lignes Dexie au boot. Une équipe quittée ou supprimée ressuscite donc à chaque rechargement, et alimente `globalState.userTeams` (donc la visibilité des events, le matériel partageable, etc.). De plus, le handler `team_left`/`team_joined` (`GlobalState`) ne rafraîchit pas `nativeTeamsStore` : il ne fait que reset+resync des collections `resetCursorAndSync`. Correctif : purger les ids absents de Dexie dans `#loadTeams`, et recharger les teams sur `team_joined`/`team_left` (ou faire de `teams` un vrai participant `createSyncCollection` avec cursor + reconcile).

### F8 — Écritures multi-collections non atomiques

**Ancres** : `ProductsStore` :: `createGroupPurchase`, `createPurchase`, `batchUpdateProducts`, `#ensureSyncedProduct` ; `MaterielStore` :: `createLoan`, `updateLoan`, `completeLoanWithReturn` ; `EventMaterielStore` :: `addHeaderWithAllocation`, `syncFromLoan`, `#removeItemAndUpdateLoan` ; `pb-collection.ts` :: `createBatch`, `bulkCreate`/`bulkUpdate`/`bulkUpsert`/`bulkDelete` ; tests `pb-collection-bulk-chunking.test.ts`, `materiel-store-loan-sync.test.ts`, `GroupPurchaseModal.test.ts` ; grep `createBatch|bulkCreate|success: false`.

- `ProductsStore.createGroupPurchase` : upserts de produits virtuels puis `bulkCreate` d'achats puis dépense optionnelle, en plusieurs requêtes ; sur échec, `success: false` mais les produits/achats déjà créés restent, et `totalProductsCreated` renvoie `productsData.length` même si rien n'a été créé.
- `ProductsStore.createPurchase` : boucle de `create` par quantité, sans batch ni clé d'idempotence.
- `MaterielStore.completeLoanWithReturn` : N updates de stock puis update du prêt ; un échec intermédiaire laisse le stock décrémenté et le prêt non complété.
- `EventMaterielStore.addHeaderWithAllocation` : deux créations avec compensation best-effort ; `#removeItemAndUpdateLoan` : suppression puis update du prêt, sans transaction ; `syncFromLoan` : boucle d'écritures.
- `createGroupPurchase` et `EventTodosStore.addTodos` utilisent `bulk*` découpés en chunks : un échec au chunk N laisse les précédents commités, et le retry recrée des doublons (ids générés par PB).

PB supporte un batch **multi-collections** (`pb.createBatch().collection("a")...collection("b")...`), mais la lib expose un builder mono-collection. Correctif structurant : un batch multi-collections dans `db-sync` pour les invariants inter-collections, et des ids client (`newPbId()` / `keepId`) sur tous les creates pour rendre le retry sûr.

### F9 — Concurrence fetch/écriture

**Ancres** : `pb-collection.ts` :: `runFetch`, `reconcileLocalRows` ; `session-orchestrator.ts` :: `#scheduleResync`, `performResync` ; `revalidate-gate.ts` ; tests `pb-sync-scoped-cursor.test.ts`, `revalidate-gate.test.ts` ; grep `isResyncing|current === tracked`.

Deux fenêtres réelles :
1. **Fetch en vol vs écriture plus récente** : `runFetch` upsert **inconditionnellement**. Une réponse de fetch capturée avant une écriture (optimiste confirmée, ou événement SSE plus récent) peut écraser une ligne plus récente. Le curseur écrit ensuite `max(updated)` de la réponse, donc le prochain delta la rattrapera — mais l'UI peut afficher un état périmé dans l'intervalle, et rien ne le garantit sans nouveau déclencheur.
2. **`reconcile` vs delta concurrent** : un full exhaustif calcule `freshIds` depuis son snapshot ; un delta plus récent peut insérer une ligne avant que la transaction de reconcile ne s'exécute. `reconcileLocalRows` la voit locale et absente de sa réponse → la supprime. Le curseur régressant, elle reviendra, mais pas avant le prochain resync.

Le `createRevalidateGate` est **par store** et ne couvre pas `initialFetch` (init de scope) ni les écritures ; `#scheduleResync` **drop** les déclencheurs pendant une passe au lieu de les rejouer, donc un `online` survenu pendant un resync peut être perdu jusqu'au déclencheur suivant (24 h au pire).

Correctifs : mutex de fetch par collection/scope **dans la lib** (couvrant `initialFetch` et `revalidate`), upsert conditionnel `if (existing.updated > record.updated) skip` (le `>=` frontière reste rejoué, donc le contrat ADR 0001 est préservé), et report d'un déclencheur pendant une passe (`pendingTrigger` rejoué une fois en fin de passe).

### F10 — 400/403 mal classés en « expired » / « unreachable »

**Ancres** : `session-orchestrator.ts` :: `#isAuthRefusal`, `#handleNetworkPhase`, `#proactiveAuthRefresh` ; `GlobalState` :: handlers d'orchestrateur (`onAuthError`, `onStatus`) ; `StatusBarStore` / `StatusBar.svelte` ; test `session-orchestrator.test.ts` ; grep `isAuthRefusal|status === 400|unreachable|expired`.

`#isAuthRefusal` traite tout `status === 400` comme un refus d'authentification. Un `400` de validation PB (filtre invalide, champ inconnu) sur un fetch de phase ouvre donc la modale bloquante « Session expirée ». À l'inverse, un `403` (règle API refusée) n'est pas un refus d'auth et tombe dans « unreachable », alors que le serveur est joignable. Correctif : réserver `400` au refresh (et encore, avec la forme d'erreur auth), `401` à l'auth, et distinguer `403/404` (permission/introuvable) de `status 0/5xx` (réseau/serveur).

### F11 — Participants dupliqués au registre

**Ancres** : constructeurs de `MaterielStore`, `ProductsStore`, `RecipeDataStore` ; `registry.ts` :: `withCapability` ; tests `registry.test.ts`, `architecture.test.ts` ; grep `syncRegistry.register|for \(const id of`.

Les trois stores enregistrent **deux participants** qui partagent les mêmes méthodes. L'orchestrateur appelle chaque participant séparément : `purgeLocal` vide deux fois les mêmes tables, `syncInitial`/`syncRevalidate` sont invoqués deux fois (le gate joint le fetch, mais les toggles `loading` et le comptage des échecs sont doublés), `loadCache`/`setupRealtime` idem. Ce n'est pas faux, mais c'est un piège de maintenance et une source de doubles requêtes. Correctif : un participant par store avec une liste de collections, ou déduplication par identité de handler dans les requêtes du registre.

### F12 — Suppressions publiques invisibles pour un visiteur

**Ancres** : `deletions-channel.ts` :: `createDeletionsChannel` (scope), `purgeTarget`, `drain` ; `RecipesStore` :: `#collection` ; test `deletions-channel.test.ts` ; grep `scope: "auth-scoped"|publicData`.

Le canal `deletions` est `auth-scoped` : un visiteur ne le fetch pas. `recipes` n'a pas de `sessionCursor`, donc après le premier fetch (exhaustif + reconcile), toutes les revalidations sont des deltas — qui ne voient jamais un delete. Une recette publique supprimée reste indéfiniment dans le cache d'un visiteur. Correctif : soit un canal tombstone public (la règle `deletions` autorise déjà `publicData = true`), soit un `sessionCursor`/full périodique sur `recipes`, soit documenter explicitement la limite.

### F13 — Idempotence limitée à la création d'event

**Ancres** : `EventsStore` :: `createEventWithTeams`, `#reconcileCreatedEvent` ; `EventCreatePage` :: `submissionKey` ; `pb-collection.ts` :: `create`, `stripSystemFields` (keepId) ; `utils/pb-id.ts` ; sites de create : `EventTodosStore.addTodo/addTodos`, `ProductsStore.createPurchase/createGroupPurchase`, `TeamdocsStore.createDocument`, `MaterielStore.createMateriel/createLoan`, `RecipesStore.createRecipe` ; tests `events-store-create.test.ts`, `pb-collection-upsert.test.ts` ; grep `newPbId|submissionKey|keepId`.

Le README documente le seam `newPbId()`/`keepId` comme la parade aux doublons après échec ambigu, mais seul `EventsStore.createEventWithTeams` l'utilise. Tous les autres creates laissent PB générer l'id : après un timeout dont la réponse est perdue, l'utilisateur re-soumet et duplique. Correctif : générer un id client par intention de soumission pour tous les creates, et le conserver entre les tentatives (même contrat que l'event).

### F14 — Échec d'initialisation d'event non retenté

**Ancres** : `EventMaterielStore` :: `initializeForEvent` ; `EventTodosStore` :: `initializeForEvent` ; `ProductsStore` :: `initialize` ; routes `EventMaterielPage`, `EventTodosPage`, `EventProductsPage` (effets) ; tests `event-materiel-store-resync.test.ts` ; grep `initialisedFor|initializedFor|initializeForEvent`.

- `EventMaterielStore.initializeForEvent` et `EventTodosStore.initializeForEvent` **avalent** l'erreur (catch → `#error`, pas de rethrow). La page marque ensuite `initialisedFor = id` comme si c'était un succès, donc l'effet ne rejoue jamais.
- `EventProductsPage` pose `initializedFor = eventId` **avant** `await productsStore.initialize`, qui, lui, rejette : le `catch` loggue mais l'id reste marqué.

Une panne réseau transitoire à l'ouverture d'une page event laisse donc la page vide ou en erreur sans nouvelle tentative (hors navigation ou resync global). Correctif : contrat `initializeForEvent` qui **rejette** (ou retourne un verdict) et marquage de l'id uniquement après succès ; réinitialiser le marqueur sur échec pour permettre le re-run de l'effet.

---

## 4. Sous-optimisations et maintenabilité

| Sujet | Constat | Piste |
|---|---|---|
| Upserts N+1 | `pb-collection.runFetch` fait `table.get` + `update/put` par record, séquentiellement (~690 opérations IDB par full) | Lecture de la table en une fois, diff, `bulkPut` + `bulkDelete` |
| Reconcile | `reconcileLocalRows` fait `table.filter(...).toArray()` + `delete` ligne à ligne, dans la transaction | Set d'ids + `bulkDelete` |
| Observation matériel | `MaterielStore.#startObservation` est relancé à **chaque** resync | Démarrer une fois, surveiller Dexie en continu |
| Teams | `NativeTeamsStore.#loadTeams` fait un `getFullList` complet à chaque resync **et** à chaque événement SSE teams, sans debounce | Delta par `updated` (curseur) ou debounce/batch |
| Drain tombstones | `deletionsChannel.drain` relit toute la table `deletions` à chaque resync, Set `processed` croissant | Curseur de drain ou index `created` |
| `sessionCursor` events | Full ~173 KiB 2-3 fois/jour : coût voulu | RAS |
| Code mort / legacy | `AwFetchOptions`, `AwSubscribeOptions`, `SubscriptionRef`, `useLiveQuery` exporté mais inutilisé, `onSubscriptionChange` jamais fourni, `ProductsStore.#realtimeConnected` jamais mis à `true`, `PbCollectionName` dupliqué dans `aw-types`/`pb-types` | Nettoyage, renommage `aw-*` → `pb-*` |
| API `destroy()` | `EventsStore.destroy`/`TeamdocsStore.destroy` désabonnent le bridge d'un singleton sans retour possible ; `docs/svelte-app.md` § Pattern store dit « destroy() au logout » alors que la prod utilise `purgeLocal` | Unifier sur `purgeLocal`/`softReset`, documenter `destroy` comme test-only |
| Incohérence `isInitialized` | `EventsStore`/`RecipesStore`/`NativeTeams` le posent dans `loadCache` ; `MaterielStore` et `TeamdocsStore` non (pour un utilisateur authentifié) | Contrat uniforme ; sinon `DocQuickAccess` relance `initialize()` inutilement |
| `check-cycles` | Extraction des imports TS par regex : peut produire de fausses arêtes (chaînes/commentaires) et rater certaines syntaxes ; alias lus par regex dans `vite.config.ts` | Acceptable comme gate ; documenter la limite ou passer à un parseur TS si le gate devient critique |
| Docs | README « optimistic update », `svelte-app.md` « destroy au logout », `flux-session.md` « aucune fuite SSE » (cf. F1) | Corriger après les fixes ; ces écarts sont des pièges pour la prochaine session |

---

## 5. Déjà tracké — à ne pas recompter tel quel

- `26-10-12_debt_initial-fetch-sans-epoch-abort` : **confirmé**. Les gardes `uid` des stores sont *après* l'écriture de la collection ; une passe de l'ancienne identité peut écrire rows + curseur après la purge. Un epoch de purge consulté par la transaction reste la bonne piste.
- `26-10-12_debt_logout-sans-desabonnement-sse` : **à requalifier** — l'impact réel est F1, pas seulement un EventSource résiduel.
- `26-10-22_debt_pb-sync-upsert-garde-contenu` : complémentaire de F5/F9, mais le problème du bridge est l'inverse (il filtre l'optimisme local).
- `26-11-01_debt_multi-relations-concurrent-writes` : même famille que F8 pour `teams`/`guestUsers`/`meals`.
- `26-11-01_debt_enka-db-boundary` : dette structurelle confirmée (schéma métier dans la lib).
- Ticket 16 : boot/login, verdict `startSession`, deux propriétaires de la purge — toujours ouvert.
- Tickets 18/19 (join-in-flight, `revalidate-gate`) : livrés, mais le gate ne couvre ni `initialFetch` ni les écritures (F9).

---

## 6. Addenda — issues du click-through (03-11)

### F15 — L'état d'erreur est collant, global et bloque le rendu

**Ancres**
- `svelte-app/src/App.svelte` :: `displayError` (`initError || productsStore.error`)
- `RecipesListPage` :: branche `{#if recipesStore.error}` (remplace la liste) ; même motif dans `DocumentListPage`, `EventDocumentsPage`
- `RecipesStore` :: `#fetchAndMerge`, `loadCache` ; `EventsStore` :: `#runRevalidation` ; `ProductsStore` :: `#runRevalidation` ; `RecipeDataStore` :: `#runRevalidation` — n'effacent pas `#error` au succès
- `ErrorAlert`, `StatusBar`
- Source SDK : `ClientResponseError` (message générique `Something went wrong.` pour un échec status 0)
- Grep : `displayError|#error|Something went wrong`

**Mécanisme** : `Something went wrong.` est le message générique du SDK PocketBase pour un échec réseau (status 0), pas un message serveur. Plusieurs stores ne réinitialisent pas `#error` au début d'une passe réussie ; `loadCache` peut retourner tôt si le store est déjà initialisé. Les pages remplacent alors le contenu par une alerte, et `App.svelte` promeut `productsStore.error` en erreur globale sur toutes les routes.

**Conséquence** : une seule panne transitoire empoisonne la page jusqu'au reload ; le contenu du cache Dexie n'est jamais affiché ; le dashboard peut afficher l'alerte d'un store de page event. Constaté au click-through 09.5b (P3/P4 : recettes et dashboard absents, alerte persistante).

**Correctif (spec C)** : erreurs de transport/sync → StatusBar, jamais un remplacement de contenu ; contenu rendu depuis Dexie avec bannière « données du cache, dernière synchro à HH:MM » ; erreurs de store scopées à leur page et effacées au succès ; erreurs d'action utilisateur contextuelles ; `displayError` global supprimé ou limité à une erreur fatale de boot.

### F16 — Suppression d'un matériel référencé : 400 non typé et rejet non géré

**Ancres**
- `svelte-app/src/lib/stores/MaterielStore.svelte.ts` :: `deleteMateriel`
- `svelte-app/src/lib/db-sync/pb-collection.ts` :: `remove` (rollback local sur erreur non-404)
- Modèle serveur : relation `materiel_loan.materiels` → `materiel` (ADR 0003/0006, `docs/pocketbase_collections.md`)
- Tests : `pb-collection-errors-remove.test.ts` (ne couvre que le 404)
- Grep : `deleteMateriel|RecordDeletedError|required relation`

**Mécanisme** : le delete d'un matériel encore référencé par un prêt est refusé par PB avec un `400 Failed to delete record. Make sure that the record is not part of a required relation reference.` `remove()` restaure le snapshot local et rejette ; `deleteMateriel` écrit `#error` puis rejette ; l'appelant laisse remonter un rejet non géré et affiche une alerte générique. Le click-through 11 a été invalidé par ce 400 : aucune tombstone n'a été produite, la table `deletions` vide est donc **correcte**, et le test de reprise SSE n'a rien prouvé.

**Correctif (spec D)** : erreur domaine typée + message métier (« matériel prêté, impossible de supprimer »), pas un message de transport ; décider la sémantique (refus, détachement du prêt, cascade) avec ADR 0003/0006 ; couvrir le cas par un test. Requalifier le scénario click-through 11 pour supprimer un matériel non référencé.

### Croisement click-through ↔ findings

| `RESULT` | Verdict | Finding | Domaine |
|---|---|---|---|
| 07 : pas de badge indiquant la perte du SSE | Confirmé, trou de statut | F2 + taxonomie de statut | D1 |
| 09.3 : login hors-ligne → « Serveur indisponible » | Attendu, libellé/UX à préciser | F10 adjacent | D1/D3 |
| 09.5b : `Erreur : Something went wrong.`, recettes absentes, dashboard vide | **Nouveau** (UI/état) | F15 (+ F4 par le principe) | D3 |
| 09.6 : réarmement « non concluant » | Confirmé | F2 | D1 |
| 10 : token non expiré, test impossible | Testabilité/runbook | — | — |
| 11.1 : pas d'UI de suppression d'event | Gap produit | — | backlog produit |
| 11 : `DELETE materiel` 400 relation requise | **Nouveau** bug domaine | F16 | D4 |
| 11 : `deletions` vide après reprise SSE | Correct : le delete n'a jamais abouti | — | requalifier la passe |
| 13.1 : pas d'UI de suppression de todo | Gap produit | — | backlog produit |
| 13.2 : coche concurrente « intestable » | Testabilité | — | — |
| En-tête : 403 « current and previous request authorization don't match » | Confirme la mécanique PB | F1 | D1 |

---

## 7. Plan de remédiation par domaine

Le découpage, les decision records et les prompts de grilling vivent dans
`.scratch/tracker/26-11-03_sync-hardening/`. Résumé :

- **D1 — Realtime & identité** (F1, F2, F6, F10, badge CT 07) : propriétaire de la connexion, fermeture au logout, `subscribe` asynchrone, ré-armement, filtres event-scoped, taxonomie de statut.
- **D2 — Fetch, curseurs, reconcile** (F3, F7, F9, F12) : mutex par collection/scope, upsert conditionnel, périmètre de réconciliation, file de déclencheurs, suppressions publiques, teams comme source réconciliée.
- **D3 — Lecture, init, erreur, offline** (F4, F5, F14, F15) : observation Dexie avant réseau, contrat d'init, optimisme visible, modèle d'erreur, bannière stale.
- **D4 — Écriture & idempotence** (F8, F13, F16) : batch multi-collections, ids client, échec partiel, erreurs domaine.
- **Backlog** : F11, sous-optimisations, code mort, gaps produit.

**Ordre** : grilling D1 → D2 → D3/D4 (D3/D4 avec les specs D1/D2 en entrée). Implémentation : D1 puis D2 sur `pb-collection.ts` en propriétaire unique, puis D3/D4 sur des zones disjointes. Chaque ticket porte une preuve rouge avant implémentation.

---

## 8. Suivi

- Run d'implémentation : `.scratch/tracker/26-11-03_sync-hardening/run.md` (matrice de traçabilité, vagues, décisions, gates).
- Plan, matrice et vagues : `.../run.md`.
- Decision records : `.../issues/01-d1-realtime.md` à `04-d4-write.md`.
- Spec produit : `.../spec.md` (produite par `to-spec` après les grillings).
- Tickets d'implémentation : `.../issues/05+` (produits par `to-ticket`).
- Click-through : `.../clickthrough.md`.
- Ce document est un **snapshot** : ne pas le mettre à jour au fil des correctifs. Si un finding est infirmé, l'écrire dans le `run.md` et, le cas échéant, dans l'addenda daté.
