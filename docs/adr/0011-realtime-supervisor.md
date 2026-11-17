# ADR 0011 — Temps réel : le lot comme unité, badge global, superviseur unique

> Statut : accepté (04-11-2026). **Amendé 06-11-2026 — design livré.**

Fixe ce qui lie toute correction du temps réel. L'ADR est née avec le
séquencement « correctifs minimaux d'abord, superviseur unique différé » ;
l'amendement du 06-11 acte que le superviseur est **livré** et décrit le
design effectif. Le contexte et la décision d'origine restent comme
historique ; l'amendement fait foi sur les points qu'il reprend. L'historique
du run vit dans git, pas dans ce dépôt.

> Règle opérante : `svelte-app/src/lib/db-sync/README.md` § Superviseur
> realtime (noyau).

## Contexte — faits mesurés (SDK 0.28.1, PocketBase 0.37.5)

- **Un seul EventSource par client.** Toutes les souscriptions partagent le
  même tuyau ; « une collection dont le SSE est coupé » n'existe pas côté
  transport.
- **Le `POST /api/realtime` répond `204` pour la liste entière**, sans accusé
  par topic. Un succès est une preuve positive pour chaque topic du lot ; un
  échec n'est imputable à aucun topic.
- **Le SDK écrit `lastSentSubscriptions` avant l'envoi** et, sur une même
  connexion, ne réessaie pas un envoi refusé. La reconnexion, elle, re-soumet
  toute la map.
- **Un `4xx` de submit sur une connexion établie ne déconnecte rien** :
  `isConnected` reste `true`, `onDisconnect` n'est pas appelé.
- **Un `subscribe()` rejeté laisse son listener dans la map du SDK** : le
  ré-armement suivant ajoute un second listener et le SDK ne soumet rien —
  l'état « ré-armé » ment.
- **Le serveur ne valide pas le filtre au submit** : un filtre invalide ou une
  règle qui écarte l'événement est silencieux au broadcast.

La conséquence : l'application ne peut pas promettre qu'une souscription
_délivre_ ; elle peut au mieux savoir que le serveur _a accepté_ un envoi.
Aucun changement de ce côté n'est possible sans serveur — la limite est
nommée, pas contournée.

> **Montée de version (06-11).** Le runtime PocketBase est passé à **0.41.1**
> (SDK inchangé, 0.28.1). Les faits **client** ci-dessus ont été re-mesurés au
> run du superviseur par la suite de conformité (`realtime-sdk-conformance`),
> contre le `RealtimeService` réel. Les faits **serveur** (204 pour la liste,
> `isSameAuth`, silence des filtres, plafonds de topics) restent mesurés sur
> **0.37.5** : aucune suite hors serveur ne peut les rejouer. La passe
> click-through à deux navigateurs du 06-11, jouée sur le PocketBase local en
> **0.41.1**, n'a montré aucun écart (soumissions accusées, récupération `403`
> par socket recyclée, livraisons après reconnexion) ; la re-mesure formelle de
> chaque fait reste due à la prochaine montée de version.

## Décision

1. **Séquencement.** Les correctifs minimaux sont livrés d'abord — nettoyage
   de l'écouteur orphelin dans `pb-collection`, observation du submit par la
   présence (`204` = preuve positive, refus = dégradation), récupération
   déclenchée sur le premier `403` de submit observé (qui remplace
   l'heuristique « deux resyncs dégradés » de l'ADR 0011 — superviseur
   unique). Ils couvrent ~80 % des récits membre. Le superviseur unique reste
   la cible, à évaluer sur critères.

2. **Le lot est l'unité** de rejet, d'accusé et de nettoyage. Le serveur
   répond pour la liste entière et le SDK rejette ensemble toutes les
   souscriptions en attente d'un même envoi : il n'existe pas de rejet par
   déclaration, et un nettoyage qui ne couvrirait pas tout le lot rejeté
   laisserait des écouteurs orphelins.

3. **Le badge est global.** Il décrit le tuyau unique : socket haute et,
   à terme, dernier envoi accusé. Aucune attribution de panne par portée ou
   par collection — il n'y a rien à attribuer, et aucune preuve de livraison
   n'existe.

4. **Vocabulaire.** Une déclaration est _enregistrée_ (dans la map du
   transport), _accusée_ (couverte par le dernier envoi accepté qui la
   contenait) ou _non accusée_ (le lot a échoué). _Établie_ est un fait
   historique. _Délivre_ n'est pas promis. Le mot **« vivante » est banni**
   pour désigner l'état d'une souscription : il recouvrait tous ces sens.
   La **vivacité** est une autre notion, définie à l'amendement du 06-11 :
   c'est le verdict de transport du superviseur (`live`), pas un synonyme
   d'« enregistrée ».

## Amendement 06-11 — design livré

Le superviseur est en place : il possède les déclarations, la connexion SSE
est un détail d'adaptateur, et le registre ne porte plus aucune capacité
realtime.

**Propriétaires.** Trois modules, une responsabilité chacun :

- `db-sync/realtime-supervisor.ts` — le **noyau** : `declare` / `reconcile` /
  `reset(reason)` / `diagnostics()` / `live`, zéro import, aucun état de
  module. Un lot en vol à la fois, les `reconcile` concurrents le partagent ;
  une déclaration posée pendant le vol déclenche le lot suivant.
- `db-sync/realtime-transport.ts` — l'**adaptateur** du port sur le SDK
  (`submit`, `withdraw`, `connected`, `onConnect`) plus ce que le port ne
  porte pas : topics SDK réversibles (`sdkTopicFor`), retrait par identité
  d'écouteur, déconnexion stable débouncée (`onStableDisconnect`), et
  propriété du signal `PB_CONNECT` et du hook `onDisconnect` pour la vie de
  l'onglet. Seul émetteur d'appels SDK avec l'exemption `locks`.
- `db-sync/session-realtime.ts` — le **câblage** de session : instance
  paresseuse, fabrique de test, `declare` qui réconcilie, projection des
  signaux (`onSessionRealtimeStatus`, `onSessionRealtimeReconnect`),
  `openSessionRealtime` / `closeSessionRealtime`, `resetSessionRealtime`.

**Ce qui a disparu.** `pb-realtime.ts` n'existe plus : aucune souscription SDK
ne vit hors du superviseur et de l'adaptateur, à l'exception nommée de `locks`.
Le canal `setRealtimeAuthMismatchListener` et le compteur
`#degradedRealtimeResyncs` ont été supprimés — le superviseur lit le refus dans
l'issue du lot. La classe `RealtimeAuthMismatchError` survit pour le diagnostic
(`lastError`).

**Déclaration et états.** Une déclaration est `declared`, `submitted` (en
vol), `acked` (couverte par le dernier lot accepté) ou `unacked` (refus de
protocole). Un `403` observé sur l'issue du lot déclenche `reset("auth-mismatch")`
— l'ensemble est conservé, retiré du transport, la socket est recyclée puis le
lot rejoué ; le signal de connexion de l'adaptateur survit sur une connexion
neuve. Un échec de transport laisse les
déclarations `submitted` : « en attente n'est pas morte ».

**`reset(reason)` unique.** `logout` / `identity` vident l'ensemble et
retirent les déclarations du transport ; `auth-mismatch` conserve et rejoue.
Le changement d'event n'est plus un reset. La récupération `403` **recycle la
socket** avant le rejeu (`recycleSocket` : map SDK vidée → `disconnect()` →
`clientId` neuf, `PB_CONNECT` ré-armé) : le serveur lie l'auth au `clientId`,
rejouer sans cela rejouerait le même refus. **Fin de session** :
`closeSessionRealtime()` (statut `null`, signal rangé) →
`resetSessionRealtime("logout")` (retrait des déclarations) → `purgeIdentity()`.
Aucun `pb.realtime.unsubscribe()` global : la map SDK devenue vide, le SDK
ferme l'EventSource de lui-même. La **suspension** suit le même chemin sans
purge.

**Politique de rejeu et dépendances d'interne.** `protocolStatus` classe tout
statut `>= 400` comme refus de protocole, `5xx` compris : une réponse serveur
n'est pas un échec de transport, et laisser une déclaration « en vol » pour
toujours mentirait sur la livraison. Un `4xx`/`5xx` produit un lot `unacked`
(nettoyé) et un rejeu explicite, jamais une boucle. L'adaptateur lit la map
**privée** `subscriptions` du `RealtimeService` (détection d'un wipe externe,
retrait par identité) et `lastSentSubscriptions` (corps du dernier envoi) :
dépendances d'interne assumées, épinglées par
`realtime-transport-conformance.test.ts` contre le SDK réel.

**Verdict de vivacité (distinction de vocabulaire).** `live` =
`port.connected` **et** (aucune déclaration **ou** toutes `acked`/`submitted`).
Une déclaration `declared` **pendant un lot en vol** compte comme en attente.
Le mot « vivacité » désigne ce verdict de transport ; « souscription
vivante » n'est pas réintroduit comme synonyme d'« enregistrée »
(vocabulaire des déclarations).

**Registre et badge.** Les capacités `setupRealtime`/`resetRealtime`/
`realtimeActive`/`realtimeLive` ont quitté le contrat du registre (ADR 0005) ;
les déclarations naissent du **chemin de données** des participants
(`loadCache`, flux de page). Le badge est global : un seul tuyau, un seul
verdict. Le périmètre des souscriptions est exécutable dans
`db-sync/__tests__/architecture.test.ts` — deux sites émetteurs
(`#register`, `#armSignal`) plus l'exemption `locks` ; le test rougit sur tout
site nouveau, quelle que soit la forme du récepteur.

**Extractibilité.** Le noyau ne dépend de rien et l'adaptateur n'importe que
les types du noyau : la lib est extractible sans couper un import applicatif.
Le test d'architecture l'épingle.

**Repris par cet amendement** : le superviseur unique (ordre et propriétaires,
fermeture, états de souscription au registre, récupération 403 en une séquence,
filet « deux resyncs dégradés » supprimé), et la note « remplacement prévu ».

## Alternatives rejetées

- **Attribution du badge par portée active.** Une seule connexion SSE par
  client : la panne est globale et le refus porte sur le lot. L'attribution
  n'a aucun scénario porteur.
- **Canari de livraison.** Aucun accusé par topic côté serveur ; un canari
  exigerait un hook JSVM et du bruit permanent pour prouver ce qu'aucun
  observateur ne peut voir. La limite est nommée.

## Conséquences

- Tout correctif du temps réel hérite de ces contraintes, y compris le
  chemin minimal.
- Le design du superviseur (propriété de l'appel, durée de vie de session,
  port + adaptateur, reset unique, retrait des capacités du registre) est
  **livré** (amendement 06-11) ; cet ADR en devient la référence durable.
- Les faits du Contexte dépendent d'internes du SDK et du serveur : à
  re-vérifier à chaque montée de version.
