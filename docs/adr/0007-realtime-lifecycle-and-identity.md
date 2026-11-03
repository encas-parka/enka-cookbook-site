# ADR 0007 — Cycle de vie realtime possédé par l'orchestrateur, deux états de souscription et taxonomie d'erreur

> Statut : accepté (03-11-2026). Complète l'ADR 0005 (registre et orchestrateur de
> session) : celui-ci fixe la structure, celui-ci fixe qui possède la connexion SSE,
> ce que « souscription active » signifie, et comment un refus serveur se classe.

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

1. **L'orchestrateur possède le cycle de vie de la connexion.** `startSession` ouvre,
   `endSession` ferme. `endSession` = `teardownRealtimeSignals()` → `purgeIdentity()` →
   `pb.realtime.unsubscribe()`. Les stores possèdent leur **déclaration**
   (`setupRealtime`, `initializeForEvent`), `pb-collection` reste le **registre** des
   souscriptions, le SDK ne possède que la reconnexion de l'EventSource. Le teardown se
   déclare via `purgeLocal` : `unsubscribeAll()` **puis** `clearLocal()`, jamais l'inverse.

2. **Au logout, la livraison s'arrête avant l'effacement de l'auth.** Ordre :
   désabonnement du topic utilisateur → `teardownRealtimeSignals()` → `endSession()` →
   `pbLogout()` → marqueur de cache. La connexion n'est jamais conservée pour un re-login
   rapide : le serveur interdit de toute façon la réutilisation d'une auth figée.

3. **Deux états distincts pour une souscription.** `realtimeActive` (registre) signifie
   **enregistrée** : elle existe dans la map et sera soumise au prochain `PB_CONNECT`.
   `isLive()` signifie **vivante** : enregistrée, socket haute, dernier submit accepté.
   Le registre expose la vivacité par participant (`realtimeLive` : `isLive()` de la
   collection, handle établi pour les topics custom) ; `ensureRealtime` consomme
   l'état enregistré, le statut affiché consomme la vivacité. `connected` exige que
   **toutes** les déclarations realtime soient vivantes : une socket haute avec une
   souscription refusée par une règle n'est pas « connecté ». Un participant sans
   souscription à maintenir (event-scoped hors scope, visiteur) rend `true`. Une perte
   réseau ne rend jamais une souscription « inactive ».

4. **Contrat `subscribe` hybride.** `subscribe()` reste synchrone et ne jette jamais ; il
   expose `established: Promise<boolean>` (indice de setup, pas vérité continue) et la
   collection expose `isRegistered()` / `isLive()` / `lastError()`. Tout échec retire
   l'entrée de la map et est exposé : plus d'unhandled rejection. `setupRealtime` devient
   idempotent structurellement (`if (isRegistered()) return`) et les booléens
   `#realtimeInitialized` des stores disparaissent.

5. **Les souscriptions event-scoped sont filtrées côté serveur** par le même prédicat que
   le fetch (`eventId = {:eventId}`). `realtimeCanAccessRecord` applique ce filtre avec
   l'auth figée du client. Au changement d'event : `unsubscribeAll()` puis `subscribe`
   filtré.

6. **Un statut honnête quand HTTP marche et le SSE non.** Nouvel état
   `realtime-unavailable` (« Temps réel indisponible »), écrit par les signaux SSE sur
   perte stable **et** par l'orchestrateur quand une phase réseau réussit alors que
   `!pb.realtime.isConnected`. Priorité `expired > unreachable > realtime-unavailable >
connected` ; `connected` reste silencieux.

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
   un modal impératif — non fermable, « Recharger » / « Se déconnecter », sans purge. Un
   `403` `isSameAuth` résiduel déclenche **une** récupération bornée (`unsubscribe()` +
   `ensureRealtime()`), puis le statut écrit l'état **observé** : `realtime-unavailable` si
   le direct n'est pas rétabli ; s'il l'est, le prochain resync complet repasse à
   `connected`. Le garde borne la récupération, pas le statut — jamais de rechargement
   forcé ni de boucle.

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
  deviennent ré-armables par l'orchestrateur, y compris après un login hors-ligne.
- Le cache Dexie n'est plus réécrit par une livraison authentifiée avec l'identité
  précédente, et une panne de SSE n'est plus confondue avec une panne serveur.
- Le coût assumé : `endSession` coupe toujours la socket (reconnexion à chaque transition,
  quelques centaines de millisecondes), et un redémarrage serveur sans événement `online`
  ne ré-arme qu'au prochain `visibilitychange` ou au filet de sûreté 24 h.
