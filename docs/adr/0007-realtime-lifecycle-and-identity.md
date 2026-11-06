# ADR 0007 — Cycle de vie realtime possédé par l'orchestrateur, deux états de souscription et taxonomie d'erreur

> Statut : accepté (03-11-2026). Complète l'ADR 0005 (registre et orchestrateur de
> session) : celui-ci fixe la structure, celui-ci fixe qui possède la connexion SSE,
> ce que « souscription active » signifie, et comment un refus serveur se classe.
>
> **Amendé 06-11-2026 — design livré.** Le cycle de vie décrit aux §1, §2, §3 et
> §8 a été remplacé par le superviseur unique (ADR 0011, amendement 06-11). Le
> texte d'origine reste comme histoire ; le § « Amendement 06-11 » ci-dessous
> fait foi pour les points qu'il reprend.

## Contexte

Trois propriétaires partiels se partagent le realtime sans que personne ne possède
« l'état de la connexion » : `pb-collection` tient la map des souscriptions, chaque store
tient un booléen `#realtimeInitialized`, `pb-realtime` tient `PB_CONNECT` et
`onDisconnect`, l'orchestrateur tient le ré-armement, `GlobalState` tient le logout. Deux
défauts critiques en découlent.

**Le SSE survit au logout.** Le serveur PocketBase enregistre l'auth du client au moment
de la souscription (`realtimeSetSubscriptions` → `Client.Set(RealtimeClientAuthKey, auth)`)
et diffuse ensuite avec **cette auth figée** (`realtimeBroadcastRecord`). Fermer la
session côté client ne l'efface pas : après le logout de A, ses souscriptions continuent
de livrer, et les handlers écrivent dans Dexie **après la purge**. Au login de B sur le
même `clientId`, toute re-soumission est refusée par `isSameAuth` (403) — le realtime de B
est mort jusqu'au rechargement. `isSameAuth` compare `Id` et la collection : un refresh de
token pour le même utilisateur n'est donc jamais un 403.

**L'établissement d'une souscription n'est pas observable.** La promesse de `subscribe()`
ne prouve rien pendant un backoff de reconnexion (`connect()` retourne `undefined` quand
`reconnectAttempts > 0`). Les stores posent pourtant `realtimeActive = true` avant toute
résolution et n'attachent aucun `catch` : un login hors-ligne produit une session sans
temps réel, et `ensureRealtime` — qui ne rappelle que les participants
`realtimeActive === false` — ne le voit jamais. Par ailleurs `purgeLocal` ne désabonne pas
et ne réinitialise pas ces flags : même une fermeture correcte de la socket laisserait B
sans souscription.

Deux défauts de classification s'y ajoutent : `#isAuthRefusal` traite tout `400` comme un
refus d'authentification (un `400` de validation ouvre la modale bloquante « Session
expirée »), et un `403` (règle API refusée) tombe dans « Serveur indisponible » alors que
le serveur répond.

## Décision

1. **Le superviseur possède les déclarations, l'adaptateur le SDK.**
   `startSession` ouvre la session de transport (`ensureRealtimeSignals` →
   `openSessionRealtime`) ; `endSession` la ferme dans l'ordre
   `closeSessionRealtime()` (statut `null`, `PB_CONNECT` rangé) →
   `resetSessionRealtime("logout")` (retrait des déclarations) →
   `purgeIdentity()`. Aucun `pb.realtime.unsubscribe()` global : la map SDK
   devenue vide, le SDK ferme l'EventSource lui-même. Les déclarations naissent
   du **chemin de données** des participants (`loadCache`, `initialize*`,
   `subscribe`), pas d'un passage d'armement. Le teardown se déclare via
   `purgeLocal` : `unsubscribeAll()` **puis** `clearLocal()`, jamais l'inverse ;
   le reset de session retire les déclarations des participants qui n'ont pas
   de `purgeLocal` (données publiques, `RecipeDataStore`).

   **Un `reset(reason)` pour toutes les remises à zéro.** `logout`/`identity`
   vident l'ensemble et retirent les déclarations du transport ;
   `auth-mismatch` les conserve, recycle la socket puis les rejoue (le serveur
   lie l'auth au `clientId`, §8). Aucune capacité realtime au registre : un
   participant n'a rien à armer ni à oublier lui-même.

2. **Au logout, la livraison s'arrête avant l'effacement de l'auth.** Ordre :
   `endSession()` — `closeSessionRealtime()` → `resetSessionRealtime("logout")`
   → `purgeIdentity()` — puis `pbLogout()` → marqueur de cache. Le topic
   utilisateur et les collections sont retirés avant la purge ; la socket
   tombe ensuite par autoclose du SDK. La connexion n'est jamais conservée
   pour un re-login rapide : le serveur interdit de toute façon la
   réutilisation d'une auth figée.

3. **Trois états de déclaration, une vivacité de transport.** Une déclaration
   est `declared`, `submitted` (en vol), `acked` ou `unacked` (ADR 0011 §4).
   `isLive()` d'une collection lit `supervisor.liveFor(keys)` : socket haute
   **et** toutes ses déclarations `acked` ou `submitted` — une soumission en
   vol est en attente, pas morte. `connected` exige un resync complet **et**
   `supervisor.live` ; une socket haute avec une déclaration `unacked` n'est
   pas « connecté ». « Vivacité » est ce verdict de transport, pas un synonyme
   d'« enregistrée » ; une perte réseau ne rend jamais une déclaration
   inactive.

4. **Contrat `subscribe` hybride.** `subscribe()` reste synchrone et ne jette jamais ; il
   expose `established: Promise<boolean>` (indice de setup, pas vérité continue) et la
   collection expose `isRegistered()` / `isLive()` / `lastError()`. Tout échec retire
   l'entrée du transport et est exposé : plus d'unhandled rejection. La déclaration est
   idempotente par scope (`ensureSubscribed`), et les booléens `#realtimeInitialized` des
   stores ont disparu.

5. **Les souscriptions event-scoped sont filtrées côté serveur** par le même prédicat que
   le fetch (`eventId = {:eventId}`). `realtimeCanAccessRecord` applique ce filtre avec
   l'auth figée du client. Au changement d'event : `unsubscribeAll()` puis `subscribe`
   filtré.

6. **Un statut honnête quand HTTP marche et le SSE non — et un statut observé,
   pas posé (amendé 04-11).** Le statut affiché est une **projection
   d'observations datées** possédée par `db-sync/presence.ts` ; il n'est plus
   écrit par la dernière passe de resync. Deux dégradations indépendantes :
   serveur injoignable (`unreachable`) et transport bas (`realtime-unavailable`,
   libellé « Temps réel indisponible »). Priorité d'affichage `expired >
offline > unreachable > realtime-unavailable > connected` ; `connected`
   reste silencieux.

   **Sources d'évidence.** Réponse HTTP 2xx (`pb.afterSend`, appelé pour toute
   réponse reçue, jamais sur un échec de transport) ; `PB_CONNECT` (le serveur
   vient d'émettre sur le flux) ; perte stable du SSE après le debounce de 3 s ;
   verdicts de passe de l'orchestrateur (`complete` / `incomplete` / `refused` —
   `forbidden` n'apprend rien) ; échec de transport d'une lecture de page
   (`runFetch`, seam `read-observations` : `status 0` ou `TypeError` seul) ;
   verdict de direct (`realtimeLive`) ; sonde
   `pb.health.check()` sous dégradation ; `online`/`offline` du navigateur ;
   `401` pour l'expiration de session.

   **Règle de réfutation.** Une preuve positive lève la dégradation qu'elle
   contredit, sans attendre la passe suivante : `PB_CONNECT` réfute
   `unreachable` **et** `realtime-unavailable` ; une réponse 2xx réfute
   `unreachable` seule (le transport garde son observation). `403`/`404`, `5xx`
   et requêtes annulées (`isAbort`, auto-cancel) ne dégradent rien ; `401`
   expire la session.

   **Re-vérification.** Tant que l'état dérivé est `unreachable`, l'app sonde
   `pb.health.check()` toutes les 15 s et s'arrête au premier succès — jamais
   hors ligne, jamais sans session. `realtime-unavailable` n'est pas sondé : la
   reconnexion SSE appartient au SDK.

   **Pas de révélation périmée.** `offline` (navigator) reste prioritaire ; au
   retour `online`, l'évidence HTTP/SSE d'avant-coupure est invalidée : l'ancien
   statut n'est pas réaffiché, on attend la première observation (grâce
   silencieuse).

   **En attente n'est pas morte.** `isLive()` d'une collection est vrai dès que
   l'entrée est enregistrée et la socket haute — une soumission initiale en vol
   est _pending_, pas morte, donc un verdict de resync tombé pendant
   l'établissement ne dégrade pas l'affichage. Seul un rejet retire l'entrée
   (non enregistrée, erreur lisible par `lastError()`, ré-armement au prochain
   `ensureRealtime`).

7. **Taxonomie d'erreur par opération, status et forme.** `401` = refus d'auth (toute
   opération). `400` = refus d'auth **seulement** sur `authRefresh` (ou `response.code ===
401`), sinon `incomplete` — jamais « Session expirée ». `403`/`404` = interdiction ou
   introuvable, ni expiration ni panne ; outcome `forbidden`. `0`, réseau et `5xx` =
   `unreachable`. `408`/`429` = transitoire.

8. **Une seule identité par profil navigateur, transition explicite.** Tout changement
   d'identité est une transition de session, jamais une purge silencieuse. Un changement
   **externe** (événement `storage`, délivré aux seuls autres onglets) avec une autre
   identité ferme la connexion, **suspend** l'orchestrateur (sinon un resync d'arrière-plan
   fetch avec le token externe et écrit une autre identité dans le cache affiché) et ouvre
   un modal impératif — non fermable, « Recharger » / « Se déconnecter », sans purge. La
   suspension ne gèle que ce que l'orchestrateur possède : `startSession`,
   `performResync`, les déclencheurs et la session de transport. Les fetchs déclenchés par
   une page ou déjà en vol relèvent de la barrière de génération d'ADR 0008 §2 — la
   documentation ne doit pas promettre plus.

   Un `403` `isSameAuth` observé sur l'issue du lot déclenche **une**
   récupération bornée par session, possédée par l'orchestrateur :
   `reset("auth-mismatch")` — déclarations conservées et retirées du transport
   — puis recyclage de la socket (`clientId` neuf, `PB_CONNECT` ré-armé) et
   rejeu de l'ensemble. **Aucun statut écrit par la récupération** : un resync
   de constatation dédié (`realtime-recovery`) tranche `connected` /
   `realtime-unavailable`. Un second `403` journalise et ne programme rien —
   jamais de rechargement forcé ni de boucle. `performResync` ré-ouvre le
   signal en préambule (idempotent) : un démarrage hors-ligne dont l'init avait
   échoué se répare au premier retour réseau ou d'onglet.

   **Pas de filet par heuristique.** Le superviseur voit les refus dans
   l'issue du lot ; l'ancien filet « deux resyncs dégradés » et le compteur
   `#degradedRealtimeResyncs` ont été supprimés (amendement 06-11).

## Amendement 06-11 — design livré

**Un propriétaire des déclarations, un propriétaire du SDK.** Le superviseur
(`db-sync/realtime-supervisor.ts`) possède l'ensemble des déclarations et les
appels logiques (`declare` / `reconcile` / `reset`). L'adaptateur
(`db-sync/realtime-transport.ts`) est le seul à parler au SDK : construction
des topics, écouteurs, `PB_CONNECT` et `onDisconnect`. Le foyer
(`db-sync/session-realtime.ts`) détient l'instance de session et projette les
signaux vers l'app. `pb-realtime.ts` a disparu ; aucune souscription SDK ne
vit hors de ces deux modules, à l'exception nommée de `locks` (page d'édition).

**`reset(reason)` unique.** `logout`/`identity` vident l'ensemble et retirent
les déclarations du transport ; `auth-mismatch` les conserve et les rejoue.
La récupération d'un `403` est **une** séquence : le `403` est lu dans l'issue
du lot, `reset("auth-mismatch")` retire puis rejoue l'ensemble, et un resync
de constatation (`realtime-recovery`) écrit le verdict. Aucun statut n'est
écrit par la récupération ; une seule par session. L'heuristique des deux
resyncs dégradés et le canal d'écoute `setRealtimeAuthMismatchListener` ont
été supprimés — la classe `RealtimeAuthMismatchError` survit pour le
diagnostic (`lastError`).

**Cycle de vie.** `startSession` ouvre la session de transport
(`ensureRealtimeSignals` → `openSessionRealtime`). `endSession` :
`closeSessionRealtime()` (statut `null`, `PB_CONNECT` rangé) →
`resetSessionRealtime("logout")` (retrait des déclarations) → `purgeIdentity()`
→ `pbLogout()` côté app. Il n'y a **plus** de `pb.realtime.unsubscribe()`
global : la map SDK devenue vide, le SDK ferme l'EventSource lui-même.
La suspension suit le même chemin sans purge. Le signal `PB_CONNECT` et le
hook `onDisconnect` appartiennent à l'adaptateur pour la vie de l'onglet ;
leurs observations sortent par `onSessionRealtimeStatus` (`up` à chaque
connexion, `down` après le debounce de perte stable, `null` à la fermeture)
et `onSessionRealtimeReconnect` (reconnexions après la première → resync).

**États de souscription.** Le registre ne porte plus `realtimeActive` /
`realtimeLive` : une déclaration est `declared`, `submitted` (en vol),
`acked` ou `unacked`. Le verdict de **vivacité** du superviseur (`live`)
est socket haute et toutes les déclarations accusées ou en vol ; il n'est
pas un synonyme d'« enregistrée » (ADR 0011 §4). Le statut affiché
(`connected` / `realtime-unavailable` / `unreachable`) en dérive au resync.

**Sections reprises** : §1 (ordre et propriétaires du cycle de vie), §2
(fermeture), §3 (deux états au registre), §8 (récupération et filet de
sécurité). Le contexte d'origine — fuite de l'auth SSE au logout, établissement
non observable — reste l'explication du besoin.

## Alternatives rejetées

- **SDK seul, correctif local au logout** : rien n'empêche le prochain store oublié de
  réintroduire la fuite ; aucun invariant testable.
- **Stores propriétaires du cycle de vie** : l'ordre dépend de huit déclarations, et
  l'oubli reste invisible.
- **Orchestrateur qui ouvre lui-même les topics** : il devrait connaître les filtres
  event-scoped, ce qui ferait entrer le domaine applicatif dans la lib.
- **`subscribe` entièrement asynchrone** : complique la course « unsubscribe pendant
  l'établissement » et ne résout pas le backoff, puisque la promesse SDK ment déjà.
- **`realtimeActive` = socket connectée** : une micro-coupure rendrait toutes les
  souscriptions « inactives » et déclencherait des re-souscriptions inutiles.
- **Souscriptions `*` avec garde client** : le trafic de tous les events continue d'arriver
  et la règle se duplique dans trois stores.
- **Réutiliser `unreachable` pour le SSE bas** : faux, le serveur répond ; l'utilisateur
  n'a pas le même diagnostic.
- **Convergence automatique inter-onglets** : perd silencieusement une saisie en cours.
- **Rechargement forcé sur 403** : destructif, et traite le symptôme plutôt que la
  transition d'identité.

## Conséquences

- La fermeture de session devient un chemin unique et testable : boot, login et logout
  partagent `startSession`/`endSession`, et l'oubli d'un store rougit un test de registre
  plutôt qu'une fuite entre comptes.
- `purgeLocal` change de sens : ce n'est plus seulement « vider mes tables » mais
  « quitter mon périmètre d'identité » (souscriptions comprises). Les stores event-scoped
  déclarent depuis leur flux de page (`initializeForEvent`) ; le reset de session retire
  leurs déclarations, la page suivante les recrée — y compris après un login hors-ligne ou
  une récupération 403.
- Un reset de session (`logout`/`identity`) ou la suspension retire les déclarations du
  superviseur ; la récupération `auth-mismatch` recycle la socket puis rejoue. Aucune
  souscription app-side ne survit en se croyant déclarée.
- Le cache Dexie n'est plus réécrit par une livraison authentifiée avec l'identité
  précédente, et une panne de SSE n'est plus confondue avec une panne serveur.
- Le coût assumé : `endSession` laisse le SDK fermer la socket quand la map est vide
  (reconnexion à chaque transition, quelques centaines de millisecondes), et un redémarrage
  serveur sans événement `online` ne ré-arme qu'au prochain `visibilitychange` ou au filet
  de sûreté 24 h.
- La réconciliation n'est plus répartie entre plusieurs propriétaires : le
  superviseur unique (ADR 0011) possède les déclarations et l'adaptateur le
  SDK, supprimant cette classe de bug par construction.
