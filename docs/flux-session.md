# Flux de démarrage de session

Scope: séquence réelle du démarrage d'une session — boot authentifié, boot
visiteur, login — puis le rattrapage intra-session (resync), côté app
(`App.svelte`, `GlobalState`) et côté lib (`db-sync/`). Lire avant de modifier
le câblage auth/sync ou l'ordre des phases.
Maintenance: mettre à jour quand l'ordre des phases, un seuil de resync ou le
contrat de statut change. La référence d'API de la lib reste
`../svelte-app/src/lib/db-sync/README.md` § Orchestrateur de session (ADR 0005) ; ce doc décrit
**qui appelle l'orchestrateur, dans quel ordre, et ce que l'utilisateur voit à
chaque échec**.

## Ce que ce doc ajoute

`db-sync/README.md` décrit le contrat de l'orchestrateur (ce que fait
`startSession`, `performResync`, `purgeIdentity`). Il ne dit pas **qui les
appelle** ni dans quel ordre relatif aux purges, au cache Dexie et aux signaux
SSE. Cette partie vit dans `App.svelte` et `GlobalState`, et c'est là que se
logent les écarts entre boot et login.

## 1. Boot avec session existante (chemin dominant)

Le cas d'usage majoritaire : rechargement de page avec un token valide.
`appState` passe `BOOTING` → `READY` → le dashboard n'attend que le cache
local. Si le boot a lieu sur `/` avec une session valide, le hook `beforeLoad`
de la route (`homeGuard`, `routes.ts`) redirige vers `/dashboard` en
`replace: true` pendant la navigation initiale du routeur, avant le montage de
`HomePage`. Un `navigate()` lancé depuis `App.svelte` au même instant serait
annulé par l'`onNavigate(undefined)` du montage de `<Router>` : la redirection
appartient au hook, pas au boot applicatif. Le chemin de données ne dépend pas
de la cible : `loadLocalCache()` et `startSession()` sont lancés par
`App.svelte` quel que soit le chemin, le cache s'ouvre de la même façon. Un
boot visiteur sur `/` reste sur l'accueil.

```mermaid
sequenceDiagram
    autonumber
    participant App as App.svelte
    participant GS as GlobalState
    participant Orc as SessionOrchestrator
    participant Reg as SyncRegistry
    participant St as participants (stores)
    participant PB as PocketBase (SSE)

    App->>PB: cleanupLegacyCaches()
    App->>PB: ensureDbReady()
    Note over App,PB: open défensif Dexie — base incompatible (version supérieure,<br>upgrade cassé) droppée : le cache n'est pas source de vérité
    App->>GS: initializeAuth()
    GS->>GS: getCurrentUser()
    GS->>GS: ensureCacheForIdentity(userId)
    Note over GS: purge des caches privés si le marqueur<br>d'identité en localStorage diffère
    App->>GS: loadLocalCache()
    GS->>Reg: withCapability("loadCache") filtré par scope
    Reg-->>St: loadCache()
    Note over App,St: point de coupe : l'UI peut naviguer, elle a le cache
    App->>Orc: startSession({ userId }, isStale)
    Orc->>PB: ensureRealtimeSignals() (handler app)
    Note over Orc,PB: PB_CONNECT + onDisconnect possédés par l'adaptateur,<br>branchés AVANT toute souscription : la 1re connexion est consommée,<br>toute suivante est une reconnexion → resync
    Orc->>Orc: #proactiveAuthRefresh()
    alt token dans la marge de 7 j
        Orc->>App: refreshAuthToken()
        Note over Orc,App: refus 401/400 → onAuthError (état de session expiré +<br>modale bloquante), session avortée sans lancer de phase
    end
    Orc->>Reg: withCapability("syncInitial") hors event-scoped
    Reg-->>St: syncInitial() en Promise.allSettled
    alt phase réseau incomplète
        Orc->>App: onStatus("unreachable")
        Note over Orc,App: un refus 401/400 part par onAuthError,<br>jamais par unreachable
    end
    Orc->>Orc: isStale() ? abandon sans réconcilier
    Note over Orc,St: les déclarations de session sont nées du chemin<br>de données (loadCache, avant startSession) ; aucune<br>capacité realtime au registre
    Orc->>PB: reconcileSessionRealtime() (lot déjà déclaré)
    Note over Orc,PB: symétrie C3 — le lot part même si la phase<br>réseau a échoué : c'est lui qui portera le resync suivant
    Orc-->>App: complete (issue réseau)
    App->>App: toast succès / « mode hors ligne » / « accès refusé » / « session expirée »
```

Trois garanties à ne pas casser :

- **L'ordre purge → cache → réseau.** La purge d'identité précède les trois
  phases : un curseur delta hérité d'une autre identité rend la sync muette
  (curseur étranger, fallback bloqué). Au boot elle est dans
  `initializeAuth` (`finally`), au login dans `SessionCoordinator.startHydration`.
- **L'observation démarre au cache.** `loadCache` ouvre le pont liveQuery
  Dexie (idempotent) avant toute phase réseau : le contenu déjà synchronisé
  s'affiche même si `startSession` échoue, et les passes suivantes ne
  relancent pas l'observation (ADR 0009 — observation Dexie avant le
  réseau).
- **Le registre est complet avant l'appel.** `stores/register-sync-stores.ts`
  doit être évalué en premier (`main.ts`) : les pages important les stores en
  lazy, un store non évalué est invisible pour l'orchestrateur. Le test
  d'architecture rougit en cas d'oubli.

## 2. Boot visiteur

Même séquence, filtre inversé : `loadLocalCache` et `syncInitial` ne prennent
que les participants `scope: "public"` (catalogue recettes, REC-2), et le
chemin de données des participants publics n'arme aucune déclaration de
session — pas de SSE pour un visiteur. L'issue réseau
n'est pas affichée en toast (seul un `preload("/recipe")` est différé).

La purge au boot est conditionnée au marqueur `enka-cache-owner` : un marqueur
absent (localStorage évincé) est déjà « visiteur », donc `#ensureCacheForIdentity(null)`
ne vide pas les tables privées résiduelles. Elles ne sont pas affichées — les
stores privés ne sont pas chargés en visiteur — et sont purgées au login
suivant, dont l'identité diffère du marqueur.

## 3. Login (point de coupe navigation)

Le login ne repasse pas par `initializeApp` : il reprend à la phase locale,
via `completeLoginAfterAuth`, et la navigation part dès que le cache local est
prêt — le réseau continue derrière. La méthode possède toute la mécanique de
session (rafraîchissement, statut de session, sûreté de ré-authentification, toast) et
rend la cible ; le composant appelant ne garde que `preload` et la navigation.

```mermaid
sequenceDiagram
    autonumber
    participant App as App.svelte
    participant GS as GlobalState
    participant Orc as SessionOrchestrator
    participant PB as PocketBase (SSE)

    App->>GS: handleLoginSuccess()
    App->>GS: completeLoginAfterAuth()
    GS->>GS: wasExpired = sessionState.status === "expired"
    GS->>GS: refreshAuthAfterLogin() — publish(user) puis statut active
    Note over GS: #user posé SANS await (le guard lit isAuthenticated<br>dès la navigation qui suit)
    GS->>GS: ensureCacheForIdentity(userId)
    GS->>GS: loadLocalCache()
    GS->>GS: target = consumePendingPath() ?? "/dashboard"
    Note over App,GS: la promesse résout ici — c'est le point de coupe,<br>la navigation part, le réseau continue
    App->>PB: preload(target)
    App->>App: navigation (garde d'origine)
    GS->>App: toast différé via toastService
    GS->>Orc: startSession({ userId }, () => !isCurrentUser())
    Orc->>PB: ensureRealtimeSignals() (handler app)
    Orc-->>GS: complete
    Note over GS: #hydrationOutcome publié → globalState.hydration
```

Cas particulier : **ré-authentification du même compte après expiration**. On
ne redirige pas (l'utilisateur est déjà sur sa page). Une hydratation neuve
(lancée par `refreshAuthAfterLogin`) porte le resync : aucun `notifyAuthSafety()`
en double. Si une hydratation était déjà en vol pour la même identité, le
déclencheur de sûreté la couvre seul — un resync delta, dont le préambule remet
le token à jour.

`completeLoginAfterAuth` s'appuie sur `refreshAuthAfterLogin`, qui est
idempotent par identité : deux appels concurrents
pour le même compte (modale, OTP, reset auto-login, inscription) partagent la
même hydratation. La promesse résout toujours au point de coupe « cache local
prêt » et rend `true` quand une hydratation neuve a été lancée, `false` sinon.
Un **autre** compte repart d'une hydratation neuve — réutiliser celle du
précédent laisserait son cache en place, sans purge ni fetch.

Les entrées **code OTP** (saisi dans la modale) et **reset** (auto-login après
confirmation) empruntent ce même chemin. Leur contrat de récupération —
détection de l'identité Appwrite, bandeau cutover, marqueur de compte migré —
est dans [`auth-cutover.md`](auth-cutover.md).

La phase realtime de `startSession` déclare le topic utilisateur `user_<id>`
au superviseur de session : la clé porte l'identité, un même compte ne crée
pas de seconde déclaration. Détail du contrat et de la garde de livraison :
[`db-sync/README.md`](../svelte-app/src/lib/db-sync/README.md) § Topic utilisateur
(déclaration de session).

## 4. Déclencheurs de resync et seuils

Tous convergent vers `#scheduleResync` : debounce de 500 ms (fusionne les
déclencheurs rapprochés). Un déclencheur arrivé pendant une passe est
**mémorisé et rejoué une fois** en fin de passe (raison la plus récente,
`forceReconnect` en OU) ; celui qui arrive pendant le rejeu est **abandonné
avec `warn`** — deux passes au maximum, pas de boucle `PB_CONNECT` → resync.

| Déclencheur          | Méthode                                                  | Seuil                                                   | `forceReconnect`      |
| -------------------- | -------------------------------------------------------- | ------------------------------------------------------- | --------------------- |
| Retour d'onglet      | `notifyVisibilityChange(false)`                          | masqué ≥ 30 s                                           | oui si masqué > 5 min |
| Restauration bfcache | `notifyPageShow(persisted)`                              | ≥ 30 s ; durée inconnue → hypothèse 10 min (Safari iOS) | oui si > 5 min        |
| Retour réseau        | `notifyOnline()`                                         | immédiat                                                | oui                   |
| Reconnexion SSE      | `notifySseReconnect()`                                   | immédiat (sur `PB_CONNECT`)                             | non                   |
| Filet de sûreté      | `notifyAuthSafety()` — `setInterval` 24 h dans `main.ts` | 24 h                                                    | non                   |

Justification des seuils : 30 s couvre le throttling budget-based de Firefox
(`dom.timeout.throttling_delay`) — en dessous, la connexion SSE n'a pas été
assez retenue pour rater des données. 5 min est le seuil au-delà duquel la
connexion SSE est supposée zombie (kill iOS, timeout proxy) ; `forceReconnect`
ne sert qu'au diagnostic, le SDK reconnecte l'EventSource de son côté.

`performResync` ré-arme aussi les signaux SSE en préambule (idempotent) : un
boot ou un login dont l'init `PB_CONNECT` avait échoué hors-ligne se répare au
premier retour réseau ou d'onglet, sans attendre un nouveau login.

Le resync de constatation `realtime-recovery` n'est pas un déclencheur DOM : il
est programmé par la récupération bornée d'un 403 realtime
(ADR 0007 — statut honnête SSE/HTTP) et n'écrit que
ce que le verdict normal écrit.

Un resync **ne ré-arme aucune déclaration** realtime : elles appartiennent au
superviseur pour la session, qui les réconcilie en un lot. Un échec de
transport laisse les déclarations en vol et attend la reconnexion — le SDK
re-soumet sa map, `PB_CONNECT` déclenche une réconciliation unique. Un wipe du
transport (fin de session, reset d'identité) est réparé au lot suivant par
l'adaptateur, y compris le signal de connexion dont le handle est mort.

**Limite assumée — redémarrage serveur sans événement.** Aucun cinquième
déclencheur n'existe : un redémarrage PocketBase est normalement rattrapé par
la reconnexion SSE (`PB_CONNECT` → `notifySseReconnect`). Si le transport reste
bas sans jamais émettre `PB_CONNECT` ni `online` (proxy qui garde la socket
ouverte, onglet actif), le ré-armement n'arrive qu'au prochain
`visibilitychange` (retour d'onglet masqué ≥ 30 s) ou au filet de sûreté 24 h.
L'état affiché reste honnête entre-temps : « Temps réel indisponible »
(`realtime-unavailable`), pas « Serveur indisponible ».

## 5. Contrat de statut

La connectivité affichée n'est plus un verdict écrit par la dernière passe :
c'est une **projection d'observations datées**, possédée par
`db-sync/presence.ts` (ADR 0007 — statut honnête SSE/HTTP). C'est un
**réducteur réseau pur**, sans notion d'identité ni de session ; le statut
affichable est composé dans `StatusBarStore` : `expired` (porté par l'état de
session, `sessionState.status`) d'abord, puis la projection réseau de
`presence`.

`SessionOrchestrator` rapporte trois verdicts (`OrchestratorStatus`) :
`connected`, `unreachable`, `realtime-unavailable`. Le foyer de session
(`session-realtime.ts`) rapporte l'état du transport, possédé par
l'adaptateur : `up` à chaque `PB_CONNECT` (la première comprise), `down`
après le debounce de 3 s, `null` à la fermeture de session. Une réponse HTTP
reçue par le client (`pb.afterSend`) est une observation : `2xx` et `401`
prouvent le serveur joignable (le serveur a répondu), tout le reste ne change
rien ; le refus d'un `401` est porté par le canal `auth-refusal` et l'état de
session, pas par la présence. Le SDK PocketBase (≥ 0.29) viderait `authStore`
lui-même sur toute réponse `401` (`autoClearAuthStore`) : désactivé dans
`db-sync/pb.ts` — le `401` marque l'état de session expiré et ouvre la
réauthentification (ADR 0007), jamais un logout implicite du SDK.

Tous les refus d'authentification convergent vers un seul point app-side,
`SessionCoordinator.#handleAuthExpired` : il marque l'état de session expiré
(`sessionState.markExpired()`, no-op sans identité — un visiteur n'a rien à
expirer) et ouvre la modale bloquante (`cutover: false`). Il est idempotent —
si la modale est déjà ouverte, il ne la ré-ouvre pas, force `cutover` à faux
et conserve la saisie, le préfill et la vue d'ouverture. Trois sources
l'alimentent :

- **`401` observé par `pb.afterSend`** — seulement si le jeton porté par la requête
  (`options.headers.Authorization`) est le jeton encore courant de `pb.authStore`
  **et** qu'un record d'identité est présent ; un `401` tardif d'un ancien jeton
  (re-login, logout, refresh concurrent) ne marque ni l'état expiré ni la
  modale. Le refus est résolu par le canal `auth-refusal` (`notifyAuthRefusal`).
- **`400` d'`authRefresh`** — non classé refus par `afterSend` : `refreshAuthToken`
  capture le jeton avant l'appel et, si `isAuthRefusal(err, "authRefresh")` et que
  le jeton n'a pas été remplacé entre-temps, notifie `auth-refusal` avant de
  relancer l'erreur. Transport, `500` et erreur locale ne notifient pas.
- **Refus d'auth de la phase réseau** — l'orchestrateur appelle `onAuthError`
  (`401` partout, `400` sur `authRefresh` ou `response.code === 401`), qui vise le
  même `#handleAuthExpired`.

Limite documentée : un refus SSE ne passe pas par `afterSend` ; le canal `403`
`auth-mismatch` du superviseur temps réel reste inchangé (récupération sans
statut, jamais de modale).

**Preuve de session avant réconciliation privée.** PocketBase répond `200` + 0
item à un `GET` sur une collection privée avec un jeton invalide (la `listRule`
est évaluée en invité). Une réponse vide sur une collection `requiresIdentity`
n'est donc pas une preuve d'absence : quand un fetch exhaustif ramène zéro
record alors que des lignes locales sont éligibles à la purge (même prédicat que
la réconciliation : `scopeField`/`scopeKey`, `reconcileExclude`,
`reconcileFilter`), le moteur demande une **preuve de session**
(`db-sync/session-proof.ts`) avant toute purge. L'app enregistre la preuve dans
le constructeur de `SessionCoordinator` : `favoritesStore.refreshAfterDrain()`,
le même callback que `refreshAuthToken` de l'orchestrateur (invariant : le drain
des favoris précède `authRefresh`). La preuve tourne **hors transaction Dexie**
; sur succès, le mandat d'identité est revérifié puis la transaction applique
les upserts et la purge.

La garantie est bornée : un delta vide n'est jamais une preuve ; la détection
d'un jeton révoqué est bornée par le prochain full de session (TTL 24 h), le
boot, ou le premier `401`/`authRefresh`. Une fois l'expiration **connue**
(`sessionState.status === "expired"`), le gate `isAuthExpired` de
l'orchestrateur ignore `performResync` et `#recoverAuthMismatch` (aucune passe
réseau ni récupération `403` tant que la session est expirée) ; `startSession`
n'est **jamais** gaté : c'est le chemin de (ré)ouverture de la session (la
ré-authentification y entre après que `refreshAuthAfterLogin` a repassé le
statut `active`). Race connue et acceptée
(préexiste) : une fetch de phase lente peut rejeter `401` après une
ré-authentification réussie et rouvrir la modale « expirée » — la corrélation
au jeton courant n'existe que côté `afterSend` ; fenêtre réseau-contre-humain
bornée, sans correctif.

Garde-fous de cette réconciliation :

- **P0 credential** — le jeton est capturé avant le réseau. S'il change entre le
  fetch et la preuve (ré-authentification du même compte pendant le fetch), la
  réponse vide décrit un autre credential : la passe est abandonnée sans purge
  ni classement en refus d'auth.
- **P1 TOCTOU** — les candidats à la purge sont collectés avant la preuve et la
  transaction ne purge qu'eux : une ligne apparue entre-temps n'est jamais
  purgée sans preuve.
- **P0 mandat** — si `isMandateCurrent` est faux après l'await (succès ou échec
de la preuve), la passe finit `abandoned` : ni purge, ni curseur, ni `failed`,
  ni `ok`.
- **`reconcile: false`** (canal `deletions`) et les collections publiques
  n'appellent jamais la preuve ; une réponse non vide non plus.

Classification des échecs de preuve :

| Issue | Purge / curseur | Verdict et observation | Suite |
| --- | --- | --- | --- |
| Preuve OK | purge des candidats | passe `complete`, une observation `ok` | — |
| Preuve non enregistrée (`unavailable`) | aucune purge | passe `complete` possible, warn | pas de destruction |
| Refus d'auth (`401`, `400` d'`authRefresh`) | aucun | `failed`, aucune observation `ok` | throw `AuthRefusalError` (marqueur reconnu par `isAuthRefusal` avant les statuts, cause conservée) → orchestrateur `refused` + modale |
| Échec transport (`status 0`/`TypeError`) | aucun | `failed`, une seule observation `transport-failure` | rethrow tel quel → `incomplete`/« unreachable », jamais de modale |
| Autre (`403`/`404`/`5xx`/`Error` locale) | aucun | `failed`, aucune observation `ok` | throw `SessionProofFailureError` sans statut → `incomplete`/« unreachable », ni `complete` ni `forbidden` silencieux |

Une passe refusée via la preuve émet donc `failed` : le verdict `syncFailed = true`
est posé et les surfaces quittent leur spinner. Un refus avant toute phase
réseau (ex. `authRefresh` proactif au boot) laisse `syncFailed === null`
derrière la modale bloquante, ce qui est assumé.

La vivacité d'une **collection** ne se lit plus dans une map SDK locale :
`isLive()` interroge `diagnostics()` du superviseur de session
(`session-realtime.ts`), filtré sur ses déclarations, plus la socket de
l'adaptateur. Le canal `deletions` suit la même règle. Le verdict de statut
ne dépend plus d'un état par participant : l'orchestrateur
lit `supervisor.live` (socket haute **et** toutes les déclarations accusées ou
en vol ; une déclaration `submitted`, ou posée pendant un lot en vol, est « en
attente », pas morte). La déconnexion stable du SSE vient de l'adaptateur
(`onStableDisconnect`, debounce 3 s), projetée par `onSessionRealtimeStatus`
au câblage de l'app. L'adaptateur possède `onDisconnect` et `PB_CONNECT` pour
la vie de l'onglet ; `closeSessionRealtime()` range le signal à la fermeture
et le SDK ferme la socket quand la map est vide.

Un échec de **transport** d'une lecture de page (`runFetch`, seam
`read-observations`) est une observation de même nature : `status 0` ou
`TypeError` dégrade `unreachable` et arme la sonde ; une requête annulée, une
`Error` locale ou un `4xx/5xx` n'observent rien. Le succès de lecture n'est pas
rejoué vers la présence — `afterSend` a déjà vu la réponse ; il alimente la
fraîcheur (voir plus bas).

Tableau du statut affiché : `expired` vient de l'état de session
(`sessionState`), les autres lignes de la projection réseau (`presence`).

| Statut affiché         | Observations qui le posent                                                                                                   | Observations qui le lèvent                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `expired`              | état de session expiré : refus d'auth convergé (canal `auth-refusal`, `onAuthError`)                                          | `refreshAuthAfterLogin` (login réussi → statut `active`)                           |
| `offline`              | `offline` du navigateur                                                                                                      | `online` — l'évidence HTTP/SSE d'avant-coupure est invalidée, rien n'est réaffiché |
| `unreachable`          | phase réseau incomplète (transport, `5xx`, `408`, `429`, `400` de validation), échec de transport d'une lecture (`runFetch`) | `PB_CONNECT`, réponse 2xx, sonde `health.check` réussie                            |
| `realtime-unavailable` | perte SSE stable (debounce 3 s), verdict de direct faux (`sessionRealtimeLive()` : socket basse ou déclaration refusée)      | `PB_CONNECT` (transport haut **et** serveur joignable)                             |
| `null` (silencieux)    | aucune dégradation courante ; teardown de session                                                                            | —                                                                                  |

Un refus de permission ou un introuvable (`403`/`404`) ne pose **aucun**
statut : le serveur répond et la session est valide, seule la règle refuse
(outcome `forbidden`, log seul). Les requêtes annulées (`isAbort`, auto-cancel)
non plus. Une dégradation `unreachable` se re-sonde (`pb.health.check()`)
toutes les 15 s jusqu'au premier succès — jamais hors ligne, jamais sans
session ; `realtime-unavailable` n'est pas sondé (la reconnexion SSE appartient
au SDK). Une preuve positive réfute sans attendre la passe suivante : un
transport qui se rétablit n'attend pas le resync pour effacer le badge.

Priorité d'affichage composée par `StatusBarStore` : `expired > offline >
unreachable > realtime-unavailable > lock` (`connected` est silencieux) —
`expired` vient de l'état de session, le reste de `presence`. Le libellé
utilisateur de `realtime-unavailable` est « Temps réel indisponible » ; il ne
se confond ni avec « Hors ligne » (réseau local) ni avec « Serveur
indisponible » (HTTP en échec).

**Fraîcheur — canal distinct de la connectivité.** L'orchestrateur expose
`lastSyncAt` (horodatage de la dernière passe **complète**) et `lastOutcome`
(verdict de la dernière passe), et notifie l'app par `onSyncPass`. Seule une
passe `complete` avance l'horodatage ; `incomplete` (transport, `5xx`,
`408`, `429`, `400` de validation) marque les données du cache comme
périmées. `refused` et `forbidden` ne disent rien de la fraîcheur : la
session morte et le refus de règle ont leurs propres canaux. La bannière
suit la **dernière observation** : le verdict de passe, mais aussi les issues
de lecture de `runFetch` (seam `read-observations`, câblé dans `main.ts`) —
un échec de transport la lève, une lecture réussie (phase réseau et
application locale terminées, le cas échéant) l'éteint. L'horodatage affiché
reste celui de la dernière passe
complète : une lecture de page ne l'avance pas. Le verdict de passe est écrit
après `allSettled` et gagne donc sur les succès de lecture intermédiaires
d'un resync. Au premier boot hors ligne, l'horodatage manquant est restauré du
curseur `syncMeta` de la session précédente (lecture seule, invalidée par
toute observation plus récente). La sonde de santé n'émet aucune observation
de lecture : elle prouve la joignabilité, pas la fraîcheur ; le badge peut
taire alors que la bannière reste levée. `endSession` remet l'état à zéro ;
elle ne remplace jamais la StatusBar.

Conséquence côté UI : `startSession` renvoie l'issue de la session —
`NetworkPhaseOutcome` quand une passe réseau a eu lieu (`complete`,
`forbidden`, `refused`, `incomplete`) ou `superseded` quand une session l'a
remplacée avant toute passe. L'app en dérive son message directement :
`complete` = données à jour, `forbidden` = accès refusé (cache conservé),
`refused` = session expirée, `incomplete` = mode hors ligne,
`superseded` = aucun message (session remplacée en vol). Il n'y a plus de
primitive de suspension : une session dépassée est écartée par `isStale` au
démarrage et par la génération de session au resync et à la récupération ; un
changement d'identité est adopté (§ 6), les passes en vol étant couvertes par
la barrière à jeton.
Une sync incomplète n'invalide pas la session ; l'utilisateur garde ses
données en cache. Plus de relecture de `lastOutcome` à la frontière : ce
getter reste le canal de fraîcheur/statut, pas le verdict de démarrage.

## 6. Transitions d'identité inter-onglets

Le **record de l'authStore PocketBase est la seule autorité** d'identité. Le
SDK persiste la session dans `localStorage`, réécrit son `authStore` sur
l'événement `storage` (délivré aux **autres** onglets seulement) et notifie
`onAuthChange`. `GlobalState` n'expose qu'une **vue** de ce record : un seul
site d'écriture, alimenté par la notification, aucun état d'identité
concurrent. Boot, login et logout font converger le record lu au même endroit
(ADR 0011 — superviseur unique, amendement 09-12).

Identité et validité du token sont deux notions : `getCurrentUser()` rend le
record d'un token **localement expiré**, tandis que la validité se lit sur
`pb.authStore.isValid`. Au boot, l'identité est donc conservée et c'est le
refresh proactif de l'orchestrateur qui tranche (refus serveur → réauth,
panne réseau → « Serveur indisponible »).

Sur changement d'identité, la barrière est armée **synchrone, avant que la
vue ne bascule** (ADR 0008 — garde au point d'écriture) : toute passe capturée
sous l'identité sortante est abandonnée avant d'écrire une ligne, un curseur ou
un verdict. Les effets de la transition sont différés d'un microtask pour que
le listener `storage` marque l'origine externe ; le drapeau est consommé par la
transition, pas chronométré.

| Situation                     | Valeur exposée     | Jeton armé        | Cache                         | Auteur                                  |
| ----------------------------- | ------------------ | ----------------- | ----------------------------- | --------------------------------------- |
| Boot, token valide            | record du SDK      | oui, avant publication | purgé si le marqueur diffère | `initializeAuth`                        |
| Boot, token localement expiré | record conservé    | oui               | conservé, puis refresh        | `getCurrentUser` puis orchestrateur     |
| Login, même identité          | inchangée          | non               | conservé                      | `refreshAuthAfterLogin`                 |
| Login, autre identité         | nouveau record     | oui, avant publication | purgé puis rechargé        | `completeLoginAfterAuth`                |
| Logout                        | aucun record       | oui, avant effacement | purgé puis marqueur        | `logout`                                |
| `storage` même identité       | inchangée          | non               | inchangée                     | notification SDK                        |
| `storage` autre identité      | nouveau record     | oui, avant publication | déjà purgé par l'autre onglet | notification SDK + adoption             |
| `storage` session effacée     | aucun record       | oui               | purgé                         | `logout`                                |
| Refresh de token              | inchangée          | non               | inchangé                      | rotation proactive                      |
| Mise à jour de son propre record | inchangée       | non               | inchangé                      | retour `users.update`                   |
| Suppression de compte         | aucun record       | oui               | purgé                         | `logout` après succès serveur           |

Un `storage` d'autre identité est **adopté** dans l'onglet courant : la vue
suit le cache partagé déjà repeuplé par l'autre onglet, la session est rouverte
pour le nouveau compte, et un **avis non bloquant** remplace l'ancien gel et
la modale impérative. Il n'y a ni seconde identité concurrente, ni écran figé
sur l'identité sortante. La fermeture de session — locale ou externe — retire
ses déclarations au superviseur, topic utilisateur compris, **avant** que
`pbLogout()` n'efface le token ; une livraison déjà en file sur ce topic est
ignorée par la garde d'identité du handler
([`db-sync/README.md`](../svelte-app/src/lib/db-sync/README.md) § Topic
utilisateur (déclaration de session)). La clé porte l'identité : un changement
sans `logout()` (réauth autre compte après expiration) retire le topic `user_*`
précédent.

La purge d'identité est **agrégée** : chaque participant est isolé, les
suivants continuent après un rejet, le marqueur de propriété du cache n'est
posé que si aucun n'a échoué, et le token est effacé quoi qu'il arrive. L'ordre
est conservé : livraison arrêtée → déclarations retirées → purge → effacement
du token. Les issues locales `abandoned` et `skipped` (ADR 0008) n'écrivent
aucun verdict et n'avancent ni `lastSyncAt` ni `lastSync` : seules les passes
`complete` et `failed` alimentent la fraîcheur.

**403 realtime résiduel** (`isSameAuth`) : il est vu par le superviseur comme
l'issue d'un lot (`session-realtime.ts` désigne le `403` à l'orchestrateur).
L'orchestrateur fait **une** récupération par session, en une séquence :
`reset("auth-mismatch")` — les déclarations sont conservées, retirées du
transport — puis la socket est **recyclée** (`recycleSocket` : map SDK vidée,
`disconnect()` efface le `clientId`, `PB_CONNECT` ré-armé) et le lot est rejoué.
Sans `clientId` neuf, le serveur refuse le rejeu (l'auth est liée à la socket).
Puis un resync de constatation (`realtime-recovery`). La récupération n'écrit
**aucun statut** : le resync de constatation écrit `connected` ou
`realtime-unavailable`. Un second 403 journalise et ne
programme rien — pas de boucle, pas de rechargement forcé. L'heuristique
« déclaration enregistrée mais non vivante » a disparu : un refus de transport
laisse les déclarations en vol et attend la reconnexion (`PB_CONNECT` →
réconciliation unique), un refus de protocole est une issue, pas un état
déduit.

## 7. Points ouverts de la revue

L'ordre de fermeture de session, la propriété du cycle de vie realtime, les
deux états d'une souscription (ADR 0007), la taxonomie d'erreur et les
transitions inter-onglets sont actés. Le statut « connecté » consomme la
vivacité du superviseur de session (`live`), pas la seule socket ni un agrégat
par participant. Le protocole de récupération 403 est une séquence unique :
reset d'identité (`auth-mismatch`), recyclage de la socket, puis réconciliation,
une fois par session ; l'heuristique « enregistrée mais non vivante » a
disparu. Le registre ne porte plus de capacité realtime et les anciens
protocoles (`pb-realtime`, wipe global, ré-armement par participant) sont
supprimés. L'écart `startSession` → booléen est fermé : `SessionStartOutcome`
remonte l'union discriminée à la frontière (`complete`, `incomplete`, `refused`,
`forbidden`, plus `superseded` pour la sortie anticipée), et l'app en dérive
son message sans reconstruire la cause depuis `lastOutcome`.
