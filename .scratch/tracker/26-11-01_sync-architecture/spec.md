# Spec — Architecture cible de synchronisation (lib db-sync, registre, orchestrateur)

> Effort wayfinder `26-11-01_sync-architecture` — acte final : intègre les décisions
> verrouillées des tickets 01-05 (recherche suppressions, recherche auth, grilling
> suppressions, grilling concurrence, grilling re-auth) et corrige les constats
> C1-C6 de l'audit staleness du 01-11. Chaque section est autoportante ; les
> ancres `fichier:ligne` ont été vérifiées sur l'arbre au 01-11. Prêt pour
> `/to-spec` → `/to-tickets`.

---

## 0. Destination

Une couche de synchronisation **libre de tout couplage applicatif** (frontière
testée), où chaque store **déclare une fois** ses capacités de sync (fini les
listes codées en dur — classe de bug C2 structurellement impossible), où **boot et
login suivent le même chemin** d'orchestration (C3), où les suppressions serveur
rattrapent les clients déconnectés (C1 — tombstones + filet de purge), où
l'expiration du token ne produit plus de session zombie (C4), et où les tableaux
JSON d'event ne perdent plus d'écriture concurrente (C6 — dont la bascule
`event_todos`). Le tout découpé en 7 phases d'exécution séquencées (§13),
chacune avec critères d'acceptance.

## 1. État actuel — constats avec ancres

### 1.1 Les listes codées en dur (C2) — 5 listes d'audit + 2 découvertes

Chaque étape du cycle de vie répète à la main la liste des stores concernés. Les
listes ont **divergé** entre elles (c'est le bug, pas le risque) :

| Liste | Ancre | Contenu actuel | Divergence |
| --- | --- | --- | --- |
| Boot authentifié — `loadCache` | `App.svelte:41-46` | recipes, events, materiel, teamdocs | sans nativeTeams |
| Boot authentifié — `syncInitial` | `App.svelte:53-59` | recipes, events, materiel, **teams**, teamdocs | + teams, sans products |
| Boot authentifié — `setupRealtime` | `App.svelte:64-71` | events, recipes, materiel, teams, teamdocs | idem |
| Boot visiteur | `App.svelte:93-107` | recipes seul | |
| Login — `loadCache` | `GlobalState.svelte.ts:220-226` | events, recipes, materiel, teamdocs, nativeTeams | + nativeTeams vs boot |
| Login — `syncInitial` | `GlobalState.svelte.ts:261-267` | idem boot | |
| Login — `setupRealtime` | `GlobalState.svelte.ts:275-281` | idem boot | |
| Resync orchestrateur | `main.ts:105-114` | auth : products, recipes, events, materiel, teamdocs, nativeTeams ; visiteur : recipes | **+ products** (absent du boot), **sans recipeData** |
| Purge d'identité | `GlobalState.svelte.ts:421-437` | nativeTeams (destroy), events, materiel, eventMateriel, teamdocs (purgeLocal), products (softReset), `db.joinLinks.clear()` | recettes volontairement préservées (public) |
| `team_joined` — `resetCursorAndSync` | `GlobalState.svelte.ts:357-361` | events, teamdocs, materiel | ~~materiel_loan absent~~ **corrigé run 07-15 (réfutation mesurée)** : `MaterielStore.resetCursorAndSync` reset les **deux** curseurs depuis `01b5f6fa` (20-10) — la liste cite des méthodes de stores, pas des collections ; pas de trou ADR 0001 ici. Détail : `run.md` § 09 |
| Topics custom | `GlobalState.svelte.ts:325-383` | topic `user_${userId}` (team_joined / team_left / team_updated) | |

**Découverte 1** : `RecipeDataStore.syncRevalidate` existe (`RecipeDataStore.svelte.ts:298`)
mais n'est appelé par **aucun** orchestrateur — `ingredients`/`categories` ne se
resync jamais au retour de réseau tant que la page recette ne re-demande pas.

**Découverte 2** (réfutée, corrigé run 07-15) : le « materiel_loan manquant
au reset `team_joined` » était une erreur de descente d'appel —
`MaterielStore.resetCursorAndSync` couvre déjà les deux collections
(`01b5f6fa`, 20-10). Le ticket 09 pinne le reset au registre, il n'en gagne
rien.

### 1.2 Asymétrie boot / login (C3)

- **Au boot** (`App.svelte:53-91`) : si `syncInitial` échoue, le `.catch` logge
  puis la chaîne continue — `setupRealtime` **est exécuté** après l'échec.
- **Au login** (`GlobalState.svelte.ts:261-289`) : si `syncInitial` rejette, le
  `throw` court-circuite la phase 2 — `setupRealtime` est **sauté**. Un login
  hors-ligne laisse la session sans aucun abonnement SSE ; au retour du réseau,
  aucun mécanisme ne réessaie (le resync de `main.ts` ne re-tente jamais les
  `setupRealtime`).

Conséquence terrain : un login effectué pendant une micro-coupure produit une
session « muette » (données à jour au prochain resync, mais aucun SSE, donc aucun
temps réel jusqu'au prochain login).

### 1.3 Couplages de la frontière lib

- `db-sync/pb-realtime.ts:29` importe `statusBarStore` depuis `$lib/stores/` —
  la lib pousse dans l'UI applicative (couplage inversé : la lib devrait
  **signaler**, l'app **afficher**). Idem `pb-realtime.ts:77` (écriture
  `disconnected`) et `pb-realtime.ts:124` (écriture `null` au teardown).
- `db-sync/aw-db.ts` définit le schéma métier complet `EnkaDB`
  (`aw-db.ts:111-270`) et importe les types applicatifs (`aw-db.ts:14-32`,
  depuis `$lib/types/`) — le schéma des tables métier appartient à l'app, pas à
  la lib de transport.
- Le barrel `db-sync/pb-sync.ts` exporte `db` (`pb-sync.ts:17-26`) : les couches
  UI vont chercher la base Dexie dans la lib.
- **5 imports UI → barrel** à canalyser par les services :
  `routes/ResetPassword.svelte:5` et `routes/UserPage.svelte:5` et
  `routes/VerifyEmailPage.svelte:9` (pb), `routes/JoinPage.svelte:9` (db),
  `components/ui/EmailVerificationAlert.svelte:6` (pb).

### 1.4 Les autres constats (C1, C4, C5, C6) — résumé autoportant

- **C1 — deletes ratés** : PB n'a aucun tracking natif des deletes (recherche
  ticket 01) ; un hard delete pendant une coupure SSE laisse des lignes fantômes
  locales, y compris après reload (`runFetch` ne prune pas :
  `pb-collection.ts:376-484`). Les hooks cascade serveur amplifient : 1 delete
  racine purge jusqu'à 7 collections
  (`pocketbase/pb_hooks/cascade-delete-event.pb.js`,
  `cascade-delete-teams.pb.js`). Résolution verrouillée : ticket 03 (§8).
- **C4 — session zombie** : aucun `authRefresh` dans l'app (`pb-auth.ts` entier),
  aucun traitement des 401 ; token users **7 j** (604 800 s, corrigé par la
  recherche ticket 02) → onglet ouvert au-delà : fetchs/SSE en 401, statut
  « Serveur injoignable » trompeur, données gelées. Au boot avec token expiré,
  `getCurrentUser()` (`pb-auth.ts:53-58`, basé sur `authStore.isValid`) renvoie
  null → downgrade visiteur silencieux. Résolution verrouillée : ticket 05 (§7).
- **C5 — join in-flight** : seul `RecipesStore` joint une revalidation en vol
  (`RecipesStore.svelte.ts:165-175`, `#revalidatePromise`) ; les autres stores
  skipent silencieusement un appel concurrent (`#revalidating` booléen :
  `EventsStore.svelte.ts:90`, `MaterielStore.svelte.ts:86`,
  `ProductsStore.svelte.ts:190`, `RecipeDataStore.svelte.ts:99`,
  `TeamdocsStore.svelte.ts:27`) — l'appelant reçoit une résolution prématurée
  alors que le fetch qu'il représente n'a pas tourné.
- **C6 — pertes d'écriture concurrente** : `contributors`, `todos`, `meals`
  (JSON d'event) écrits en read-modify-write sans `mergeStrategies`
  (ex. `EventsStore.svelte.ts` `respondToInvitation` ~L782) ; `mergeByKey`
  existe dans la lib, testé, câblé nulle part. Résolution verrouillée : ticket
  04 (§9-§10).

## 2. Vue d'ensemble cible

```mermaid
flowchart TD
    subgraph APP["App (propriétaire du domaine)"]
        STORES["Stores Svelte 5<br/>7 stores, 9 collections<br/>s'enregistrent au registre"]
        GS["GlobalState<br/>identité, modale auth, topics custom"]
        SVC["Services ($lib/services)<br/>pb-auth, invitations, locks…"]
        UI["UI : StatusBar, AuthModal, pages"]
        DB["EnkaDB ($lib/db)<br/>schéma Dexie métier"]
    end

    subgraph LIB["db-sync (lib, in-repo, frontière testée)"]
        REG["SyncRegistry<br/>participants + capacités"]
        ORCH["SessionOrchestrator<br/>startSession / resync / purgeIdentity"]
        COL["createSyncCollection<br/>CRUD, delta, batch, upsert, reconcile"]
        SIG["Realtime signals<br/>onStatus / onReconnect (callbacks)"]
        DEL["Canal deletions<br/>tombstones → purge locale"]
    end

    PB[("PocketBase")]

    STORES -->|"register(adapter)"| REG
    GS -->|"extensions + callbacks"| ORCH
    ORCH --> REG
    STORES --> COL
    COL --> DB
    COL <--> PB
    SIG -->|"onStatus(status)"| UI
    SIG -->|"onReconnect()"| ORCH
    DEL --> COL
    ORCH -->|"401/400 → demande réauth"| GS
    GS --> UI
    SVC <--> PB
    UI --> SVC
```

Lecture (vocabulaire deep-module) : la lib est un **module profond** — beaucoup
de comportement (delta, TTL session, transactions curseur, batch/rollback,
realtime, tombstones, orchestration de phases) derrière une petite interface
(registre + orchestrateur + collections). Les stores sont des **adapters**
minces au seam du registre. Les callbacks `onStatus` / `onReconnect` / demande
de réauth sont les seuls passages lib → app : la lib **signale**, l'app **décide
de l'affichage et de l'UX**.

## 3. Frontière lib db-sync

### 3.1 Règle de dépendance

La lib `db-sync/` n'importe **que** : `dexie`, `pocketbase`, `svelte/reactivity`,
et ses propres modules. **Zéro import** vers `$lib/stores`, `$lib/services`,
`$lib/routes`, `$lib/components`. Les types `$lib/types/*` restent tolérés en
compile-time dans l'immédiat — sauf pour `aw-db` qui sort de la lib (§3.2). La
règle est **testée** (§12), pas consignée.

### 3.2 Inversion du couplage `pb-realtime → StatusBarStore`

`pb-realtime.ts` expose des callbacks, n'importe plus le store :

```ts
// db-sync : la lib signale, l'app écoute
initRealtimeSignals(handlers: {
  onStatus: (status: "disconnected" | "connected-sse" | null) => void;
  onReconnect: (listener: () => void) => void; // abonnement resync
});
teardownRealtimeSignals(); // → onStatus(null)
```

L'app câble : `StatusBarStore.setServerStatus` (affichage) et l'orchestrateur
(resync). Même mécanisme pour l'orchestrateur : `SessionOrchestrator` reçoit à
la construction `onAuthError(err)` (401/400 → l'app ouvre la modale de réauth,
§7) — la lib ne connaît ni StatusBar ni AuthModal.

### 3.3 `EnkaDB` injecté côté app

Le schéma Dexie **déménage** : `db-sync/aw-db.ts` → `$lib/db/enka-db.ts`
(app-side ; types métier, versions Dexie, `ensureDbReady`,
`cleanupLegacyCaches` — le reset défensif reste app-side, la base est un détail
applicatif). La lib ne connaît plus `EnkaDB` :

- `createSyncCollection(pb, table, collectionName, options)` reçoit déjà la
  table — **s'ajoute** `options.syncMeta : SyncCursorTable` (interface
  structurelle `{ get(key) / put(row) / delete(key) }`), pour les curseurs ;
  les transactions passent par `table.db` (même instance Dexie).
- Le barrel n'exporte plus `db` ni les types de lignes — les stores importent
  `db` depuis `$lib/db`.
- `enka-db.ts` ajoute la table `deletions` (§8) dans sa prochaine version Dexie.

### 3.4 Constants internes

`PB_URL` (`pb.ts:20`), `PB_BATCH_MAX_REQUESTS`, `SESSION_FULL_SYNC_TTL_MS`,
`DISCONNECT_DEBOUNCE_MS` restent internes à la lib. Le barrel cesse
d'exporter `PB_BATCH_MAX_REQUESTS` (son unique lecteur applicatif potentiel est
la checklist S2 — un commentaire dans `enka-db.ts`/config déploiement suffit) ;
`pb` reste exporté (les services en ont besoin, §3.5).

### 3.5 Canalisation des 5 imports UI → barrel

Tout appel PB d'une couche UI passe par un service :

| Import actuel | Ancre | Devient |
| --- | --- | --- |
| `pb` — reset password / vérif email / page compte | `ResetPassword.svelte:5`, `UserPage.svelte:5`, `VerifyEmailPage.svelte:9`, `EmailVerificationAlert.svelte:6` | fonctions dédiées dans `services/pb-auth.ts` (`requestVerification`, `confirmVerification`, `changePassword`, `changeEmail`…) |
| `db` — cache joinLinks | `JoinPage.svelte:9` | fonction dans `services/pb-invitations.ts` (`markJoinLinkUsed` / `isJoinLinkUsed`) |

Après E7 : `grep -r "db-sync" src/lib/routes src/lib/components` ne retourne que
des imports de services (0 hit direct).

## 4. Registre SyncManager

### 4.1 Interface — chaque participant déclare ses capacités une fois

```ts
// db-sync/registry.ts
export type SyncScope = "auth-scoped" | "public" | "event-scoped";

export interface SyncParticipant {
  id: string; // unique, ex. "events", "materiel_loans", "joinLinks-cache"
  scope: SyncScope;
  /** Phase 1 : cache local → état réactif (peut être no-op). */
  loadCache?(): Promise<void>;
  /** Phase 2 : fetch de début de session. */
  syncInitial?(): Promise<void>;
  /** Rattrapage intra-session ; doit JOINDRE un fetch en vol (C5). */
  syncRevalidate?(): Promise<void>;
  /** Phase 3 : SSE. Idempotent ; réessaye si inactif. */
  setupRealtime?(): Promise<void>;
  /** État SSE du participant — lu par ensureRealtime (§5.3). */
  readonly realtimeActive: boolean;
  /** Purge d'identité. Absent = jamais purgé (ex. recipes public). */
  purgeLocal?(): Promise<void>;
  /** Réparation d'élargissement de grant (ADR 0001). */
  resetCursorAndSync?(): Promise<void>;
}

export class SyncRegistry {
  register(p: SyncParticipant): void; // idempotent par id (remplace)
  byScope(scope: SyncScope): SyncParticipant[];
  withCapability<K extends keyof SyncParticipant>(k: K): SyncParticipant[];
  get(id: string): SyncParticipant | undefined;
}
```

Chaque store **s'enregistre à l'instanciation de son singleton** (module-level,
idempotent) — pas de DI, pas de câblage central. Les participants non-collection
s'enregistrent depuis `GlobalState` : `joinLinks-cache` (purgeLocal seulement)
et `user-topics` (setupRealtime seulement — le topic `user_${userId}`,
`GlobalState.svelte.ts:325-383` déménage tel quel dans cet adapter).

### 4.2 Les listes deviennent des requêtes

| Liste actuelle (§1.1) | Requête registre |
| --- | --- |
| Boot/login `loadCache` | `withCapability("loadCache")` où `scope != "event-scoped"` |
| Boot/login `syncInitial` | `withCapability("syncInitial")` où `scope != "event-scoped"` |
| Resync | `withCapability("syncRevalidate")` — les event-scopés ne révalident que leurs scopes actifs (leur implémentation est no-op hors scope actif, ex. `EventMaterielStore` sans `#currentEventId`) |
| Purge d'identité | `withCapability("purgeLocal")` |
| `team_joined` reset | `withCapability("resetCursorAndSync")` — **inclut materiel_loan** (correction du trou §1.1) |
| Topics custom | participant `user-topics` |

Visiteur vs authentifié : filtre par `scope` (`"public"` seul en visiteur) —
plus aucun branchement manuel.

### 4.3 Test d'architecture de complétude

Tout `createSyncCollection` instancié doit être enregistré. Mécanique : la lib
expose `registeredCollectionNames()` (les collections se déclarent au registre
à leur création, léger) ; le test importe tous les modules de stores, puis
affirme `set(collectionNames) ⊆ set(participant ids des stores)`. Toute
nouvelle collection sans participant fait **rougir le test**, pas le prod.
Détails en §12.

### 4.4 Mort des 5 listes

Les 11 listes du tableau §1.1 (5 d'audit + les listes boot authentifié
détaillées) sont supprimées ; `App.svelte` et `GlobalState` ne citent plus
aucun store de sync nommément. `ProductsStore` rejoint le boot de la même liste
que les autres (son `syncRevalidate` scoppé devient no-op hors event actif —
comportement au boot inchangé, conformité structurelle plutôt que divergence
de listes).

## 5. Orchestrateur de session unifié

### 5.1 Un seul chemin boot = login

```ts
// db-sync/session-orchestrator.ts
interface SessionOrchestrator {
  /** Boot (session existante ou visiteur) ET login : le même code. */
  startSession(identity: { userId: string | null }): Promise<boolean>;
  /** Rattrapage intra-session (visibilitychange, online, SSE). */
  resync(reason: ResyncReason): Promise<void>;
  /** Purge d'identité — délègue au registre. */
  purgeIdentity(identity: string | null): Promise<void>;
}
```

- `startSession` : `initRealtimeSignals` → phase réseau (`syncInitial` de tous
  les participants hors event-scopés) → `setupRealtime` de tous → extensions
  (topics custom). La phase locale (purge d'identité + `loadCache`, point de
  coupe navigation) reste dans `GlobalState` — c'est une décision UX (la
  navigation ne montre jamais le cache d'un autre compte), pas de la sync.
- **Symétrie C3** : `setupRealtime` s'exécute **toujours**, succès ou échec de la
  phase réseau — même comportement au boot et au login (l'état actuel des deux
  chemins est décrit §1.2 ; le chemin retenu est celui du boot : SSE armé même
  après un fetch raté, il portera les données du resync à venir).
- `startSession` retourne l'issue réseau (`true` = complet) — consommé par le
  toast « données à jour / hors ligne » existant (`GlobalState.hydration`).
- Les guards d'identité en vol (`isCurrentUser`, `GlobalState.svelte.ts:208`)
  restent : passés en paramètre (`isStale: () => boolean`) pour que la lib
  discard un fetch d'une session remplacée sans connaître le concept
  d'identité.

### 5.2 Resync — même sémantique, liste dérivée

`resync(reason)` conserve la mécanique éprouvée de `main.ts` (debounce 500 ms,
guard ré-entrée, seuils 30 s / 5 min / bfcache : `main.ts:50,60,69`,
`scheduleResync:140-163`) mais itère `withCapability("syncRevalidate")`.
`RecipeDataStore` rejoint le resync (correction de la découverte §1.1) ;
`EventMaterielStore` et `ProductsStore` y participent via leur implémentation
scoppée (no-op hors event actif).

### 5.3 `ensureRealtime` idempotent au resync

Le resync **ré-arme le realtime manquant** : après la phase delta, pour chaque
participant avec `setupRealtime` et `realtimeActive === false`,
`setupRealtime()` est rappelé. Terrain : le SDK PocketBase (0.28) ne retente
pas une souscription dont la tentative initiale a échoué tant qu'aucune
connexion n'a abouti — le login hors-ligne de §1.2 restait muet pour toujours ;
avec la symétrie C3 (setupRealtime toujours tenté) + `ensureRealtime`, tout
retour de réseau guérit l'abonnement. Le booléen `realtimeActive` existe déjà
dans les stores (`#isRealtimeActive` : `EventMaterielStore.svelte.ts:82`,
`MaterielStore.svelte.ts:81` ; côté `RecipesStore` l'info est dans
`#realtimeInitialized` — homogénéisée sous le nom exposé).

### 5.4 Join-in-flight généralisé (C5)

Le pattern `RecipesStore` (`#revalidatePromise`, `RecipesStore.svelte.ts:165-175`)
devient la **norme** de `syncRevalidate` : un appel concurrent joint la promesse
en vol au lieu de skipper. Les booléens `#revalidating` des 5 stores (§1.4 C5)
sont remplacés par la même mécanique — un store reste simple : pas de garde,
juste « rejoindre ou exécuter ». `syncInitial` garde la sémantique `syncReady`
de RecipesStore (promesse installée une fois, `RecipesStore.svelte.ts:142-155`).

## 6. Contrat du statut serveur (StatusBar)

Résout le fog « contrat onStatus / sémantique StatusBar ». Type étendu :

```ts
export type ServerStatus = "connected" | "disconnected" | "unreachable"
  | "expired" | null;
```

**Écrivains uniques** (qui peut écrire quoi — plus d'écrasement croisé) :

| État | Écrit par | Déclencheur | Affichage |
| --- | --- | --- | --- |
| `disconnected` | signaux SSE (callback `onStatus`) | SSE perdu de façon stable (debounce 3 s, `pb-realtime.ts:67-79` inchangé) | « Connexion perdue » |
| `connected` | orchestrateur | resync complet réussi **ET** SSE haut (la lib connaît son état SSE ; aujourd'hui `main.ts:131` écrit `connected` même SSE mort — corrigé) | rien (ou info) |
| `unreachable` | orchestrateur | resync en échec (`main.ts:128` aujourd'hui) ou phase réseau `startSession` échouée | « Serveur indisponible » |
| `expired` | couche auth (via callback `onAuthError` → l'app écrit) | refus serveur 401/400 sur refresh/fetch/session (§7) | « Session expirée » + modale |
| `null` | teardown | logout (`pb-realtime.ts:124` via callback) | rien |

Priorité d'affichage (StatusBar) : `expired > unreachable > disconnected >
connected` (le remède diffère : se ré-authentifier ≠ attendre le réseau ≠
réessayer). Un PB_CONNECT (SSE revenu) **n'écrit pas** `connected` : il
déclenche le resync qui tranchera — l'état affiché reste « disconnected » tant
que les données ne sont pas rattrapées.

## 7. Re-authentification (ticket 05, posture c)

Intégration dans l'architecture ci-dessus — l'orchestrateur est le **point
d'ancrage unique** du refresh proactif :

1. **Token users : 30 j** (2 592 000 s) — migration PB de config de collection.
2. **Refresh proactif** : préambule de `resync()` et `startSession()` — si
   `isTokenExpired(token, 7 j)` (marge 7 j sur 30 j ; détection locale
   `pb.authStore.isValid` + utilitaire SDK, zéro réseau) → `authRefresh()` ;
   rotation du token → `onAuthChange` même identité → purge idempotente no-op.
   Timer de sûreté 24 h best-effort côté app (onglet longtemps en arrière-plan ;
   throttlé par le navigateur — c'est un filet, la modale est l'autre filet).
3. **Modale de repli bloquante** : déclenchée **uniquement sur refus serveur**
   (401/400 — `ClientResponseError.status === 0` = réseau → `unreachable`,
   jamais de modale). `AuthModal` réutilisé avec prop bloquante
   (`dismissible: false` : croix, backdrop, Escape désactivés) + bandeau
   « session expirée » + échappatoire « Continuer sans compte » (logout propre →
   purge → home). Points d'apparition : échec d'`authRefresh` au préambule,
   401/400 remontés par la phase réseau de `startSession`/`resync`, boot avec
   token expiré (remplace le downgrade visiteur silencieux de
   `pb-auth.ts:53-58` — l'identité et le cache sont conservés). Message
   générique unique (PB ne distingue pas expiration et invalidation par
   changement de mot de passe).
4. **Au succès de réauth** : même compte → cache conservé, resync delta en fond,
   SSE rétabli ; autre compte → purge + hydratation neuve (invariants
   `GlobalState` inchangés). L'utilisateur reste sur sa page.
5. **Statut `expired`** distinct (§6) — contrat ci-dessus.

L'auteur reste maître des paramètres d'UX (marge, timer, wording, lien
inscription en mode réauth) — mécanique tranchée ici, ajustable sans redécision
d'architecture.

## 8. Suppressions — tombstones `deletions` + filet `reconcile` (tickets 01+03)

### 8.1 Serveur

- **Collection `deletions`** : `targetCollection`, `targetId`, transporteurs de
  grant normalisés — `users` (multi-relation, valeurs figées au delete,
  incluant invités), `teams` (multi-relation, valeurs figées), `event`
  (relation `events`, traversal temps réel), `publicData` (bool). Pas de JSON
  de grant (pas de traversal relationnelle depuis un json).
- **Règle API unique (pôle déclaratif)** :

  ```
  @request.auth.id != "" && (
      users ~ @request.auth.id
   || (event != "" && (event.teams.members ~ @request.auth.id
                   || event.guestUsers ~ @request.auth.id
                   || event.createdBy = @request.auth.id))
   || teams.members ~ @request.auth.id
   || publicData = true
  )
  ```

- **Hooks `onRecordAfterDeleteSuccess`** (post-commit, pas de fantôme sur
  rollback) sur chaque collection syncée ; cascades existantes → tombstones
  enfants automatiques. Mapping (grant réel vérifié verbatim dans les
  migrations) : `events` → users+teams ; `products`, `purchases`,
  `event_materiel`, `event_todos` → event ; `teamdocs` → teams et/ou event ;
  `materiel` → users et/ou teams ; `materiel_loan` → users et/ou teams (**PAS
  event** — `eventId` n'entre dans aucune règle) ; `share_links` → users
  (auteur-only) ; `recipes`, `ingredients`, `categories` → publicData.
  Exclusions : `locks` (éphémère), `ingredients`/`categories` (delete
  impossible hors superuser — hook optionnel), pas de hook sur `teams`
  (non syncée ; les tombstones des enfants rattrapent).
- **Cron de purge 90 j** (aligné `epochFilter`).
- **Auth requise** sur `deletions` (pas de lecture anonyme de « ce record a été
  supprimé »).

### 8.2 Client — canal central dans la lib

La lib possède sa propre collection sync sur `deletions` (table Dexie dédiée,
participant du registre `auth-scoped` — purgée aux transitions d'identité,
car les tombstones visibles dépendent du grant) : à chaque tombstone reçue
(delta ou SSE), purge de `targetId` dans la table résolue par
`targetCollection`. Zéro couplage stores — les stores ne voient que leurs
lignes disparaître.

### 8.3 Filet — primitive `reconcile()` lib-internal

`reconcile(response: T[])` exécutée par la lib elle-même (jamais par les stores)
après chaque fetch complet **exhaustif par construction** : collections
`sessionCursor` (events, teamdocs, materiel, materiel_loan) à leur session
full, et fetch complet d'event dans la fenêtre `epochFilter`
(`pb-collection.ts:393-396`) — purge des lignes locales absentes de la
réponse, **exclusions explicites** (products virtuels matérialisés localement,
ids sémantiques non encore servis). Couvre : membre parti avant le delete,
échec post-commit de la tombstone, absence > 90 j, rétrécissements de grant
(`team_left`, retrait `guestUsers`, fantômes d'une team supprimée — le SSE
`team_left` déclenche déjà un `forceRefresh` : `GlobalState.svelte.ts:370-374`,
il manquait la purge).

### 8.4 Unifications décidées (ticket 03)

- `materiel` : **hard + tombstone** (delete unitaire membre inclus) — l'option
  lib `softDelete: true` (`MaterielStore.svelte.ts:58`) **meurt** ; one-shot :
  hard-delete serveur des rows `materiel.deleted = true` (elles deviennent des
  tombstones et se propagent ; safe — snapshots `materielName` dans les prêts,
  retour undefined-safe `MaterielStore` ~L719).
- `recipes` : idem — `softDeleteRecipe` devient un `remove` ; one-shot hard-delete
  des rows `status: "deleted"` (fallback « Recette inconnue » équivalent).
- `purchases` : inchangé — `status: "deleted"` est un état du cycle d'achat.
- `products` : inchangé (flag `deleted` serveur, filtrage client tel quel) ;
  seuls les produits **virtuels** sont exclus de `reconcile`.

### 8.5 Frontières documentées

Membre parti avant le delete → filet/narrowing ; échec post-commit → filet ;
absence > 90 j → filet ; les tombstones exigent l'auth. Ces limites partent dans
l'ADR (ci-dessous) et la section `deletions` de `docs/pocketbase_collections.md`.

## 9. Bascule `event_todos` (ticket 04)

La collection existe (règles, `assignedTo` relationnel, table Dexie `eventTodos`
indexée depuis v1, type dans `pb-types`) mais est dormante : la page Tâches
lit/écrit le JSON `events.todos`
(`docs/pocketbase_collections.md:51-55`). Bascule one-shot **sans dual-write** :

1. **Store** : `EventTodosStore` — participant du registre,
   `scope: "event-scoped"` (fetch scoppé `eventId`, curseur par scope comme
   `event_materiel`). Pas de `sessionCursor` : l'examen des règles tranche le
   point laissé ouvert par le grilling — le grant passe par `eventId.*` comme
   les autres enfants d'event (`docs/pocketbase_collections.md:26`), le scope
   du curseur aligne déjà le grant (pas d'élargissement hors fetch de scope) ;
   **pas** de `resetCursorAndSync` à déclarer (le join d'équipe n'élargit pas
   event_todos au-delà de la visibilité de l'event lui-même, réparée par
   `events`).
2. **Règles PB** : alignement sur le canon des enfants d'event — ajout de la
   clause créateur manquante (anomalie connue, `docs/pocketbase_collections.md`
   § anomalies) ; asymétrie create/update à traiter dans la même migration.
3. **Hook tombstone** : transporteur `event` (§8.1).
4. **UI** : la page Tâches lit le store, écrit via CRUD de la collection (un
   record par todo — plus de read-modify-write). Le JSON `events.todos` est
   **gelé** (ni lu ni écrit par l'app).
5. **Migration one-shot** : extension du pipeline d'import
   (`scripts_dev/`) — `events.todos` JSON → rows `event_todos`, **ids
   conservés**, idempotent par id (les 17 records d'archive deviennent des
   lignes ordinaires) ; exécutée dans la même fenêtre de bascule que l'UI.
6. **Drop du champ JSON** : migration PB ultérieure (champ gelé d'abord,
   supprimé ensuite — deux releases distinctes).
7. **Gate click-through** : requalifiée « repasse finale » par l'auteur
   (décision ticket 04) — la bascule rouvre sciemment le script d'import.

Tests : composant porteur de contrat (dirty/save du store, ADR 0004) +
repasse finale des parcours Tâches multi-users (2 navigateurs).

## 10. Merge strategies `contributors` / `meals` (ticket 04, C6 restant)

`EventsStore` déclare :

```ts
mergeStrategies: {
  contributors: mergeByKey("id"), // « mon entrée RSVP fait foi » en conflit
  meals: mergeByKey(/* clé d'entrée d'un repas — date */),
}
```

Union par clé, conflit même-clé = local fait foi. Caveat enregistré : fenêtre
résiduelle de millisecondes après les fixes C1/C3 ; hooks serveur transactionnels
**en réserve** si incidents réels. `todos` quitte ce périmètre (§9 : lignes, pas
JSON). Pinné par composant test (ADR 0004).

## 11. Doc d'authoring

Deux checklists durables — le registre et les tombstones ne restent corrects
que si « ajouter un store / une collection » est un geste guidé :

1. **« Ajouter un store »** (dans `docs/svelte-app.md` § Pattern store) :
   créer la collection (4.1), déclarer ses capacités une fois au registre,
   scoper si event-scoped — **5 inscriptions deviennent 1**. Le test
   d'architecture (§12) rattrape l'oubli.
2. **« Ajouter une collection » — checklist tombstone** (section `deletions`
   dans `docs/pocketbase_collections.md`, demande explicite de l'auteur) :
   champs transporteurs à remplir au hook (`users`/`teams`/`event`/`publicData`
   — mapping §8.1), clause de règle à vérifier (la règle déclarative §8.1
   couvre-t-elle le nouveau grant ?), section schéma à compléter,
   registration du participant tombstone (canal central — rien à faire côté
   store si le grant est canonique).
3. **Règle d'authoring** (grilling concurrence) : « données sujettes à édition
   concurrente → collections à lignes, pas JSON array » — inscrite dans les
   deux checklists.
4. **Règles de scope de curseur** : `sessionCursor` si et seulement si le grant
   est dynamique intra-périmètre de session (ADR 0001) ; sinon curseur aligné
   par scope (exemple appliqué : `event_todos`, §9.1).
5. **Merge strategies** : tout champ tableau éditable concurrent déclare sa
   stratégie (§10) ou devient une collection à lignes (§9).

## 12. Tests d'architecture et migration des tests épinglés

**Forme (micro-décision tranchée — fog résolu) : tests vitest dédiés, pas de
lint rule** — le repo n'a pas d'eslint ; deux tests dans
`svelte-app/src/lib/db-sync/__tests__/architecture.test.ts` :

1. **Frontière** : scan regex des sources `db-sync/**` — aucun import
   `$lib/stores|$lib/services|$lib/routes|$lib/components` (§3.1). Simple,
   zéro outillage nouveau, échoue à la CI du check.
2. **Complétude** (§4.3) : tous les modules de stores importés ;
   `registeredCollectionNames() ⊆ participant ids`.

**Devenir des tests épinglés** (fog résolu) :

- `globalstate-login-hydration.test.ts` — re-cible le contrat
  `startSession` : coupe navigation résolue avant la phase réseau, issue
  exposée, join-in-flight (le comportement épinglé aujourd'hui sur
  RecipesStore reste couvert, au niveau orchestrateur).
- `globalstate-team-join-resync.test.ts` — épinglé sur
  `withCapability("resetCursorAndSync")` incluant désormais materiel_loan.
- Nouveaux composant tests (ADR 0004) : `EventTodosStore` (contrat
  dirty/save), contrat des callbacks de statut (table §6).

## 13. Séquence d'exécution — E1 → E7

Ordre verrouillé au charting (C2 immédiat → registre/orchestrateur véhicule de
C3/C4 → C1 → todos → C6 → imports) ; chaque phase est un lot committable avec
ses propres critères d'acceptance.

```mermaid
flowchart LR
    E1[E1 — C2 immédiat<br/>event_materiel au resync] --> E2[E2 — Registre + orchestrateur<br/>+ C3 + C5 + statut + tests archi]
    E2 --> E3[E3 — C4 re-auth<br/>30 j + refresh proactif + modale]
    E3 --> E4[E4 — C1 suppressions<br/>tombstones + reconcile + ADR]
    E4 --> E5[E5 — Bascule event_todos]
    E5 --> E6[E6 — C6 merge strategies<br/>contributors/meals]
    E6 --> E7[E7 — Imports routes → services<br/>frontière finale]
```

### E1 — C2 immédiat (avant le registre, indépendant)

`EventMaterielStore.syncRevalidate()` scoppé (révalide `#currentEventId` s'il
existe, no-op sinon — le store n'a aucune méthode de revalidation aujourd'hui,
§1.1) + entrée dans la liste de resync `main.ts:105-114` (avec les
event-scopés actifs).
*Acceptance* : réseau coupé pendant une page event → retour réseau → les rows
`event_materiel` se rattrapent sans recharger la page.

### E2 — Registre + orchestrateur unifié (véhicule de C3 et C5)

Contenu : §4 (registre, self-registration, participants app-level), §5
(`startSession` unifié, `ensureRealtime`, join-in-flight généralisé), §6
(callbacks de statut + inversion `pb-realtime`), §12 (tests d'architecture +
migration des tests épinglés), checklist « ajouter un store » (§11.1), ADR 0005
(registre + orchestrateur — décision, pas implémentation).
*Acceptance* : boot authentifié / boot visiteur / login / logout / resync
passent par le registre (0 liste nommée dans `App.svelte` + `GlobalState` +
`main.ts`) ; `materiel_loan` reset au `team_joined` (test) ; login hors-ligne
puis retour réseau → SSE rétabli (ensureRealtime) ; tests d'architecture verts ;
`bun run check` + suite complète.

### E3 — C4 re-auth

Contenu : §7 intégral (30 j, refresh proactif au préambule resync/session,
timer 24 h, modale bloquante + échappatoire, boot expiré, statut `expired`).
*Acceptance* : token expiré au boot → modale (cache conservé) ; token dans la
marge → refresh silencieux au resync ; 401/400 → modale, réseau coupé →
« Serveur indisponible », jamais de modale ; réauth même compte → reste sur sa
page, resync + SSE.

### E4 — C1 suppressions

Contenu : §8 intégral (collection + règle + hooks + cron côté serveur ; canal
`deletions` + `reconcile` dans la lib ; mort de `softDelete` materiels et
`softDeleteRecipe` ; one-shots hard-delete rows `deleted:true` materiel /
`status:"deleted"` recipes ; ADR sémantique des suppressions ; section
`deletions` dans `docs/pocketbase_collections.md` + checklist tombstone §11.2).
*Acceptance* : delete racine pendant SSE coupé → client reconnecté purge
event + enfants (tombstones) ; membre retiré d'une team supprimée → purge au
fetch d'event (reconcile fenêtre) ; materiels supprimés n'apparaissent plus
après reload même sans SSE.

### E5 — Bascule event_todos

Contenu : §9 intégral. *Acceptance* : page Tâches 100 % sur le store (0 lecture/
écriture `events.todos` dans le code), import one-shot rejouable sans doublon,
repasse finale click-through multi-users verte.

### E6 — C6 restant

Contenu : §10 (mergeStrategies `contributors`/`meals`). *Acceptance* :
composant test — deux écritures concurrentes sur `contributors` ne perdent
aucune entrée.

### E7 — Frontière finale

Contenu : §3.5 (5 imports UI → services), compléments `pb-auth`
(vérification email, changement password/email). Peut être tiré plus tôt si un
lot le laisse traîner — indépendant du reste.
*Acceptance* : 0 import `db-sync` direct depuis routes/components (§3.5) ;
test de frontière vert sur toute la lib.

### Conventions transverses

- Chaque phase : `bun fmt` périmètre du diff, check complet `svelte-app/`, tests
  une fois (log `/tmp/opencode`), click-through des flux touchés en fin de lot.
- Conventional Commits ; pas de push (release via `/release`).
- Les docs vivent à jour **dans la phase qui introduit le changement**
  (`docs/svelte-app.md`, `docs/pocketbase_collections.md`, README db-sync).

## 14. Hors périmètre (rappel de la carte)

Extraction db-sync en package workspace (pas de second consommateur — YAGNI) ;
PWA/Service Worker (Étape 9 différée) ; SSR/phases 2-3 (abandonnées) ; stores
locaux purs (`DateRangeStore`, `ProductModalState`, `RecipeDrawer`,
`NavBarStore`) ; rework emails/notifications. Le mécanisme SSE `team_left` →
`forceRefresh` reste tel quel (la purge manque, pas le déclencheur — §8.3).
