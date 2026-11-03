# 01: D1 — Cycle de vie realtime et identité

Type: grilling
Status: resolved
Findings: F1, F2, F6, F10
Domain: D1
Spec: spec.md (produit, à produire après les grillings)
Blocked by: —

## Question

> Ordre : premier domaine. D2 dépend de ses décisions sur la souscription et la purge.

## Findings couverts

- **F1** — le SSE survit au logout ; PocketBase fige l'auth de la souscription ; un
  changement de compte casse le realtime et peut réinjecter les données de A.
- **F2** — `realtimeActive` est posé avant l'établissement de la souscription ; les rejets
  sont ignorés ; `ensureRealtime` ne répare jamais un login hors-ligne.
- **F6** — les souscriptions event-scoped ne sont pas filtrées.
- **F10** — 400/403 mal classés en `expired` / `unreachable`.
- **CT 07** — aucun badge quand le SSE est perdu alors que HTTP fonctionne.
- **CT 09.6** — réarmement non concluant après retour réseau.

## Contexte à charger

| Source | Pourquoi |
|---|---|
| `../26-11-01_sync_audit/audit-global.md` § F1, F2, F6, F10, addenda | Constat et ancres |
| `../26-11-01_sync-architecture/clickthrough.md` § 07, 09, en-tête | Résultats observés |
| `svelte-app/src/lib/db-sync/pb-realtime.ts` | Signaux, `hasConnectedOnce`, teardown |
| `svelte-app/src/lib/db-sync/pb-collection.ts` | `subscribeToCollection`, `unsubscribe*` |
| `svelte-app/src/lib/db-sync/session-orchestrator.ts` | `startSession`, `performResync`, `#ensureRealtime` |
| `svelte-app/src/lib/stores/GlobalState.svelte.ts` | `logout`, `#startHydration`, topic utilisateur |
| `setupRealtime` / `purgeLocal` des stores | Qui pose `realtimeActive` et quand |
| SDK PB `0.28.1` `RealtimeService`, serveur `0.37.5` `apis/realtime.go` | Auth figée, 403, re-soumission, `onDisconnect` |
| `docs/flux-session.md` § 4-5, ADR 0005 | Contrat de statut et symétrie C3 |

## Décisions à trancher

| # | Question | Options à exposer |
|---|---|---|
| 1 | Propriétaire de la connexion et des souscriptions | SDK seul / orchestrateur / stores ; qui décide de fermer |
| 2 | Fermeture au logout | fermer avant `authStore.clear()` / après / ne pas fermer mais re-créer le client ; ordre avec la purge |
| 3 | Sémantique de `realtimeActive` | souscription locale / socket connecté / les deux ; quand le passer à vrai |
| 4 | Contrat `subscribe` | synchrone + ref (actuel) / asynchrone qui résout après établissement / hybride avec événement |
| 5 | Ré-armement | `online` / resync / `PB_CONNECT` / visibilité ; `ensureRealtime` vs `ensureRealtimeSignals` ; idempotence |
| 6 | Filtres event-scoped | `*` global / filtre `eventId` / souscription par record ; re-souscription au changement d'event |
| 7 | Statut | `disconnected` seul / nouvel état « temps réel indisponible » / `unreachable` partagé ; écrivains et priorité |
| 8 | 400/403 | 401 seul = auth / 400 refresh seulement / classification par forme d'erreur PB |
| 9 | Récupération 403 | rechargement / fermeture+reconnexion / nouveau client realtime |

## Ancres et greps

- `pb-realtime.ts` :: `initRealtimeSignals`, `teardownRealtimeSignals`
- `pb-collection.ts` :: `subscribeToCollection`, `unsubscribe`, `unsubscribeAll`
- `session-orchestrator.ts` :: `SessionOrchestrator.#ensureRealtime`, `startSession`,
  `performResync`, `#isAuthRefusal`, `#handleNetworkPhase`
- `GlobalState.svelte.ts` :: `logout`, `#setupUserRealtime`
- Greps : `hasConnectedOnce|pbConnectUnsub|realtimeActive|realtimeInitialized|ensureRealtime`
- Tests : `pb-realtime-signals.test.ts`, `session-orchestrator.test.ts`

## Preuves à prescrire (tests d'acceptation)

1. **Logout → login B, même onglet** : aucune donnée de A ne doit être livrée après la
   purge ; B doit recevoir un événement SSE sans reload. Le faux realtime doit modéliser
   `clientAuth` et le 403 `isSameAuth`.
2. **Subscribe rejeté** : `realtimeActive` reste faux, pas d'unhandled rejection, et le
   resync/online suivant ré-arme.
3. **P3 au boot** : HTTP fonctionne, SSE mort ; l'UI affiche un état « temps réel
   indisponible » et les données HTTP/cache restent visibles.
4. **Souscription event-scoped** : une modification d'un autre event ne doit pas entrer
   dans Dexie pendant qu'un event est ouvert.
5. **400 de validation sur un fetch** : ne doit pas ouvrir la modale « Session expirée » ;
   **403** ne doit pas produire « Serveur indisponible ».

## Dépendances

- Aucune spec amont.
- D2 consomme les décisions sur la purge et la souscription.
- D3 consomme la taxonomie de statut.

## Questions ouvertes pour l'utilisateur

- Au logout, préfère-t-on couper la connexion (recommandé) ou la garder pour un re-login
  rapide du même compte ? La coupure simplifie l'invariant d'identité et évite le 403.
- Pour le badge : « Temps réel indisponible » (informatif) ou « Connexion perdue »
  (anxiogène) ? Le second est déjà utilisé pour la perte stable ; le premier est plus
  honnête quand HTTP fonctionne.
- Le statut `connected` doit-il rester silencieux (actuel) ou être affiché brièvement ?

## Answer

> Décisions actées le 03-11-2026. Les questions ouvertes ci-dessus sont tranchées
> ci-dessous. Statut passé à `resolved` : la spec produit (`spec.md`) et les tickets
> (`05+`) en découlent.

### Q1 — Propriétaire : hybride « orchestrateur de cycle de vie »

- **Orchestrateur** : possède l'ouverture et la fermeture (`startSession` / nouveau
  `endSession`).
- **Stores** : possèdent la déclaration (`setupRealtime`, `initializeForEvent`).
- **`pb-collection`** : reste le registre des souscriptions (map, `unsubscribeAll`).
- **SDK** : ne possède que la reconnexion de l'EventSource.
- **Teardown déclaré via `purgeLocal`** (pas de capacité `teardownRealtime` dédiée) :
  `unsubscribeAll()` **d'abord**, `clearLocal()` ensuite, puis reset des flags. L'ordre
  inverse rouvre la fenêtre de réécriture post-purge.
- `endSession()` = `teardownRealtimeSignals()` → `purgeIdentity()` →
  `pb.realtime.unsubscribe()`. Le marqueur de cache (`CACHE_OWNER_KEY`) reste app-side.

Rejeté : capacité dédiée (8 déclarations supplémentaires, oubli possible) ; stores
propriétaires du cycle de vie (l'ordre dépend de 8 déclarations) ; orchestrateur qui
ouvre lui-même les topics (il devrait connaître les filtres event-scoped).

### Q2 — Fermeture au logout

**Toujours fermer** ; ne jamais conserver la socket. Ordre exact dans
`GlobalState.logout()` :

1. `#userRealtimeUnsub()`
2. `await teardownRealtimeSignals()`
3. `await sessionOrchestrator.endSession()`
   - par participant `purgeLocal()` : `unsubscribeAll()` → `clearLocal()` → flags
   - puis `await pb.realtime.unsubscribe()` (ceinture : ferme l'EventSource)
4. `pbLogout()`
5. `await #ensureCacheForIdentity(null)` (marqueur ; seconde purge no-op)
6. `#user = null`, `#authInitialized = false`

```mermaid
sequenceDiagram
    participant GS as GlobalState
    participant Orc as Orchestrateur
    participant C as pb-collection
    participant S as SDK / serveur

    GS->>Orc: endSession()
    Orc->>Orc: teardownRealtimeSignals()
    Orc->>C: purgeLocal() par participant
    C->>S: unsubscribeAll() — livraison stoppée
    C->>C: clearLocal() + reset flags
    Orc->>S: pb.realtime.unsubscribe() — EventSource fermé
    GS->>GS: pbLogout() — auth effacée
```

Rejeté : fermer après `authStore.clear()` (fenêtre F1 : diffusion avec l'auth figée de
A après la purge) ; recréer le client (`pb` est un singleton importé partout) ; garder
la connexion pour un re-login rapide (le serveur interdit toute réutilisation d'auth via
`isSameAuth` ; la reconnexion coûte le backoff SDK).

### Q3 — `realtimeActive` = « enregistrée » ; `isLive()` = santé

- `realtimeActive` (registre) : la souscription existe dans la map de la collection (et
  du SDK). Une perte réseau ne la met pas à `false`. Consommé par `#ensureRealtime`.
- `isLive()` : `isRegistered() && pb.realtime.isConnected` et dernier submit accepté.
  Consommé par le statut « temps réel indisponible ».
- `setupRealtime` devient idempotent structurellement : `if (collection.isRegistered()) return`.
- Les flags `#realtimeInitialized` / `#isRealtimeActive` des stores disparaissent ; le
  getter du registre délègue à la collection (ou à un booléen posé après résolution
  pour les participants non-collection, `user-topics`).
- Event-scoped : `realtimeActive` reflète la souscription de l'event courant ; au
  changement d'event, `unsubscribeAll()` puis `subscribe({ filter: eventId })` — la
  fenêtre entre les deux est un `false` légitime.

### Q4 — Contrat de `subscribe` : hybride

`subscribe()` reste **synchrone** et ne jette jamais ; le ref expose une promesse
one-shot et la collection expose l'état dérivé :

```ts
interface PbSubscriptionRef {
  id: string;
  collection: string;
  filter?: string;
  /** true ssi la socket est connectée après résolution SDK ; ne rejette jamais.
   *  false n'est pas un échec définitif : la souscription reste enregistrée et
   *  sera soumise au prochain PB_CONNECT. */
  established: Promise<boolean>;
}

isRegistered(): boolean;  // au moins une souscription dans la map
isLive(): boolean;        // isRegistered() && pb.realtime.isConnected
lastError(): unknown;     // 403 isSameAuth, réseau, etc.
```

- `.catch` interne obligatoire : sur échec, retirer l'entrée de la map et exposer
  l'erreur ; plus d'unhandled rejection (F2).
- `onSubscriptionChange` reste la notification d'état pour l'orchestrateur.
- Le SDK ne prouvant pas l'établissement pendant un backoff de reconnexion
  (`connect()` retourne `undefined`), `established` est un indice de setup, pas la
  vérité continue ; `isLive()` la porte.

### Q5 — Ré-armement

1. **`ensureRealtimeSignals()`** : idempotent, ré-arme `initRealtimeSignals` **seulement
   si `pbConnectUnsub === null`**. Ne pas conditionner à `!isConnected` (si l'abonnement
   existe, le SDK re-soumettra et ré-émettra `PB_CONNECT`). Appelé au début de
   `performResync`.
2. **`ensureRealtime()`** : appelle `setupRealtime` de **tout participant
   `!realtimeActive`**, **event-scoped inclus** (leur `setupRealtime` no-op sans event
   actif et re-souscrit avec le filtre sinon). Appelé après la phase réseau, **y compris
   quand elle est incomplète** ; seul `refused` l'écarte.
3. **Idempotence structurelle** : ni timer ni flag ; `subscribe` gardé par
   `isRegistered()`. Une souscription enregistrée n'est jamais re-souscrite parce que la
   socket est basse.
4. **Ordre dans `performResync`** : `ensureRealtimeSignals()` → refresh proactif →
   phase réseau → si `refused` stop → `ensureRealtime()` → verdict de statut.

Aucun cinquième déclencheur : `online`, `PB_CONNECT`, visibilité, pageshow et le filet
24 h convergent déjà vers `performResync`. Limite assumée : un redémarrage serveur sans
événement `online` ne déclenche rien par lui-même — le prochain `visibilitychange` ou le
filet 24 h ré-arme. À documenter, pas à découvrir.

### Q6 — Filtres event-scoped

Filtre **serveur** `eventId = {:eventId}` (même prédicat que le fetch), via
`subscribe({ filter: [...] })`. `realtimeCanAccessRecord` applique le filtre côté
serveur (vérifié dans `apis/realtime.go` v0.37.5). Re-souscription au changement
d'event : `unsubscribeAll()` puis `subscribe` filtré (un POST SSE par navigation, coût
négligeable).

Rejeté : `*` global (cache non borné, écritures hors périmètre) ; souscription par record
(ne couvre pas les créations) ; garde client seule (reçoit tout le trafic, duplique la
règle dans trois stores).

### Q7 — Statut « temps réel indisponible »

Nouvel état `realtime-unavailable`, libellé UI **« Temps réel indisponible »** ;
`disconnected` disparaît. Deux écrivains convergents :

- `pb-realtime` : perte stable débouncée (3 s).
- orchestrateur : phase réseau réussie alors que `!pb.realtime.isConnected` (couvre P3
  au boot et le resync CT 09.6).

Priorité : `expired > unreachable > realtime-unavailable > connected`. `connected` reste
**silencieux** (pas de badge vert, pas de toast de rétablissement). Pas de distinction
« perdu » / « jamais établi » à l'écran : le remède perçu est identique, la distinction
est un log.

### Q8 — Taxonomie 400 / 403

Classification par **opération + status + forme d'erreur** (`ClientResponseError.status`
et `response.code`) :

| status | Nature | Effet |
|---|---|---|
| `401` | refus d'auth | `expired` + modale (toute opération) |
| `400` | refus d'auth **seulement** sur `authRefresh` (ou `response.code === 401`) | sinon `incomplete`, jamais `expired` |
| `403` | interdiction | ni `expired` ni `unreachable` ; outcome `forbidden`, log |
| `404` | introuvable / masqué par les règles | idem `403` côté sync |
| `0`, réseau, `5xx` | transport/serveur | `unreachable` |
| `408`, `429` | transitoire | `unreachable` (retenté au prochain déclencheur) |

`NetworkPhaseOutcome` gagne `forbidden`. Le 403 realtime (`isSameAuth`) ne passe pas par
cette table : il relève de Q9.

### Q9 — 403 et transitions d'identité

Après Q2, le 403 ne vient plus du logout. Restent : login B sans logout dans le même
onglet (transition interrompue) et **deux onglets partageant `localStorage`**. Un refresh
de token ne produit jamais de 403 (`isSameAuth` compare `Id` + collection).

**Prévention** — détection par l'événement `storage` (délivré aux autres onglets
uniquement) ; le watcher `onAuthChange` **diffère son action d'un microtask** pour que le
listener `storage` marque la transition comme externe avant la purge.

| Changement externe | Comportement |
|---|---|
| même `user.id` | no-op |
| `null` (logout ailleurs) | logout local : `endSession()` + purge + `#user = null`, sans modal |
| autre `user.id` | `endSession()` + `orchestrator.suspend()` + modal impératif ; **pas de purge** |

La suspension est obligatoire : après le passage de l'authStore à B, un resync
d'arrière-plan lancerait des fetchs avec le token de B et écrirait les données de B dans
l'UI de A.

**Modal impératif** (patron `authModal.expired`) : `dismissible = false`, croix,
backdrop et Escape inertes, deux actions explicites — « Recharger » (primaire) et « Se
déconnecter » (secondaire, fonctionne hors-ligne). Pas de retour automatique si l'autre
onglet revient à A : accepté comme edge case, il passe par le même modal.

**Récupération bornée** — si un 403 `isSameAuth` arrive quand même : `pb-collection` le
classe `RealtimeAuthMismatchError`, l'orchestrateur fait **une seule** récupération
(`pb.realtime.unsubscribe()` + `ensureRealtime()`), puis écrit `realtime-unavailable` et
logue. Pas de reload forcé, pas de boucle.

Rejeté : converger automatiquement (perte silencieuse d'une saisie en cours) ; reload
forcé (destructif) ; ignorer le 403 (session zombie).

### Invariants

1. **Une seule identité par profil navigateur** ; tout changement externe converge par
   transition explicite, jamais par purge silencieuse.
2. **La livraison s'arrête avant la purge** ; la purge précède l'effacement de l'auth.
3. **« Enregistré » ≠ « vivant »** : la réparation ne re-souscrit jamais une souscription
   qui existe.
4. **Le statut ne ment pas** : HTTP debout + SSE bas ne produit ni « connecté » ni
   « serveur indisponible ».
5. **Un refus de permission n'est ni une expiration de session ni une panne serveur.**

### Impacts

- **D2** : `purgeLocal` devient le teardown des souscriptions (ordre unsubscribe → clear).
  Le ré-armement des event-scoped peut re-souscrire avec le filtre courant. Les triggers
  droppés pendant une passe (F9) restent hors D1.
- **D3** : le statut `realtime-unavailable` alimente la bannière stale ; `isLive()` est
  l'entrée UI ; `connected` silencieux.
- **Docs** : `docs/flux-session.md` § 4-6 (ordre logout, contrat de statut), ADR 0005
  (conséquence), `svelte-app/src/lib/db-sync/README.md` (contrat `subscribe`,
  `endSession`).

### Preuves de test (état final)

1. **Logout → login B, même onglet** : aucune donnée de A après la purge ; B reçoit un
   événement SSE sans reload ; le faux realtime modélise `clientAuth`, `isSameAuth` et le
   403.
2. **Logout : ordre** : `unsubscribeAll` avant `clearLocal`, socket fermée avant
   `pbLogout()` ; un événement A émis pendant la séquence n'atterrit pas dans Dexie.
3. **Subscribe rejeté** : `realtimeActive` reste faux, aucun unhandled rejection ; le
   prochain resync/online ré-arme.
4. **P3 au boot** : HTTP fonctionne, SSE mort ; `realtime-unavailable` affiché ; données
   HTTP/cache visibles.
5. **Souscription event-scoped** : une modification d'un autre event n'entre pas dans
   Dexie pendant qu'un event est ouvert ; le changement d'event re-souscrit avec le
   nouveau filtre.
6. **400 de validation** : pas de modale « Session expirée » ; **403** : pas de « Serveur
   indisponible ».
7. **Changement inter-onglets** : `StorageEvent` simulé avec une autre identité → pas de
   purge, orchestrateur suspendu, aucun fetch avec l'identité externe, modal impératif.
