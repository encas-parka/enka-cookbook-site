# ADR 0011 — Superviseur realtime unique : déclarations, accusé de réception et rejeu

Date : 2026-11-04 · Statut : accepté

> Séquencement (04-11, revue adversariale) : les correctifs minimaux —
> nettoyage de l'écouteur orphelin dans `pb-collection`, observation du submit
> par la présence, récupération sur `403` observé — sont livrés **d'abord**
> (ils couvrent ~80 % des récits membre). Le superviseur reste l'architecture
> cible ; la spec associée est parkée en attendant que la dette des quatre
> registres justifie l'investissement.

Complète l'ADR 0007 (cycle de vie realtime et identité). L'ADR 0007 a fixé
*qui possède la connexion* ; celui-ci fixe *qui possède les déclarations*, ce
que l'état d'une déclaration promet exactement, et comment un échec se répare.

## Contexte

Quatre registres se partagent aujourd'hui les souscriptions SSE, sans
propriétaire unique :

1. la **map du SDK** (`RealtimeService.subscriptions`), vidée par un
   `pb.realtime.unsubscribe()` global ;
2. **une map par collection** dans `db-sync/pb-collection.ts` (entrées
   `{ref, topic, queryKey, unsub, active}`, `isRegistered()` / `isLive()`) ;
3. des **handles ad hoc** dans `NativeTeamsStore` (`teams`) et dans
   `db-sync/deletions-channel.ts` (miroir `deletions`), chacun avec sa
   génération et son teardown ;
4. pour les topics hors collections, un **handle dans `GlobalState`**
   (`user_*`) et le handle `PB_CONNECT` de `db-sync/pb-realtime.ts`.

Le ticket 21 a rendu l'**affichage** honnête (présence dérivée d'observations
datées, `db-sync/presence.ts`). Il n'a pas touché au **transport** : l'app
continue de déduire la vivacité d'un booléen de socket et d'un getter
recopié par participant.

La lecture du SDK installé (0.28.1) et du serveur (0.37.5) a établi six faits
qui rendent ce mode de déduction faux par construction :

- **Le `POST /api/realtime` répond `204` pour la liste entière**, sans accusé
  par topic. Un succès est une preuve positive pour *chaque* topic du lot ; un
  échec n'est imputable à aucun topic en particulier.
- **`requestKey` n'atteint pas `afterSend`** : `initSendOptions` le supprime
  pour l'auto-annulation. Le submit reste identifiable par `method` + `url`
  se terminant par `/api/realtime`, et les topics soumis se lisent dans le
  corps de la requête.
- **Le SDK écrit `lastSentSubscriptions` *avant* l'envoi.** Après un échec, il
  croit avoir déclaré des topics que le serveur ignore, et ne réessaie pas
  sur la même connexion (la reconnexion, elle, re-soumet toute la map).
- **Un `4xx` de submit sur une connexion déjà établie ne déconnecte rien** :
  pas de `disconnect()`, pas de `onDisconnect`, `isConnected` reste `true`.
- **Un `subscribe()` rejeté laisse son listener dans la map du SDK** (il est
  poussé avant la soumission et le handle n'est jamais rendu). Un ré-armement
  ajoute donc un second listener pour le même topic : le SDK en déduit « déjà
  déclaré » et **ne soumet rien**. Le ré-armement app-side est un mensonge.
- **Le serveur ne valide pas le filtre au submit.** Un filtre invalide ou une
  règle de lecture qui refuse l'événement est écarté au broadcast, sans `4xx`.

Deux conséquences. D'une part, l'app ne peut pas promettre « cette
souscription délivre » ; elle peut promettre « le serveur a accepté cette
déclaration », avec une granularité qui dépend du moment. D'autre part, les
échecs observables (rejet initial, échec de submit, wipe) sont précisément
ceux que l'architecture actuelle ne sait pas rattacher à leur origine.

## Décision

1. **Un propriétaire, un appel.** Un module `RealtimeSupervisor` possède le
   registre des déclarations **et** les appels `pb.realtime.subscribe()` /
   `collection().subscribe()`. Les consommateurs (collections, stores, canaux
   custom, `GlobalState`) **déclarent** ; ils ne souscrivent plus. Un registre
   qui ne possède pas l'appel ne peut ni nettoyer une entrée rejetée, ni
   observer l'accusé, ni rejouer.

2. **Vocabulaire contractuel.** `Déclaration` (l'intention : topic, filtre,
   handler), `Enregistrée` (présente dans la map SDK), `Accusée` (couverte par
   le dernier envoi accepté qui la contenait), `Non accusée` (le lot dont elle
   faisait partie a échoué), `Établie` (fait historique : acceptée au moins
   une fois — diagnostic, pas un état d'affichage), `Délivre` (un événement
   correspondant arrive réellement). Le mot **« vivante » est banni** : il
   recouvrait tous les précédents.

3. **Le lot est l'unité.** Le serveur répond pour la liste entière et le SDK
   rejette ensemble toutes les souscriptions en attente d'un même envoi : il
   n'existe pas de rejet par déclaration. Le résultat d'un envoi porte sur les
   topics que son corps contenait — l'adaptateur les expose avec le résultat,
   faute de quoi une déclaration ajoutée pendant un envoi en vol serait
   accusée sans avoir été envoyée. Une soumission **en vol** n'est pas une
   panne : elle est neutre. `Délivre` n'est **pas** promis.

4. **Durée de vie = session, non bornée.** Une déclaration est ajoutée à la
   première visite d'un scope et n'est retirée que par un `reset`. Pas de
   désabonnement à la navigation, pas de plafond, pas de compteur (YAGNI
   documenté : la limite est **serveur** — PocketBase valide le submit à
   1000 topics et 2500 caractères par topic). L'ensemble est en mémoire : un
   rechargement le vide, comme il vide la session.

5. **Deux modules, une dépendance.** Le superviseur possède la vérité de
   transport et alimente `presence.ts` (vérité d'affichage) — la vivacité du
   transport (socket + dernier envoi accusé) y remplace le verdict que
   l'orchestrateur tirait des capacités du registre. Présence n'importe jamais
   le superviseur. L'ADR 0007 §6 reste le contrat de ce qui s'affiche ; cet
   ADR est le contrat de ce qui est déclaré.

6. **Le badge est global.** Il reflète l'état de la socket et le dernier
   envoi accusé. Une seule connexion SSE existe par client : une panne de
   transport est toujours globale, et un refus d'envoi porte sur le lot
   entier. Le superviseur n'attribue donc jamais une panne à une déclaration,
   et n'expose pas de portée active pour l'affichage.

7. **Un seul `reset(reason)`.** `logout` et `identity` vident l'ensemble et
   la map SDK ; `auth-mismatch` **conserve** l'ensemble et le re-déclare après
   ré-authentification. Le changement d'event n'est plus un reset. La
   récupération `isSameAuth` se déclenche sur le **premier `403` de submit
   observé**, et non plus sur l'heuristique « deux resyncs dégradés » de
   l'ADR 0007 §8.

8. **Le `SyncRegistry` perd les capacités realtime.** `setupRealtime`,
   `resetRealtime`, `realtimeActive` et `realtimeLive` disparaissent. Le
   registre garde les capacités de données (`loadCache`, `syncInitial`,
   `syncRevalidate`, `purgeLocal`, `resetCursorAndSync`) ; l'orchestrateur
   appelle `supervisor.reconcile()` au lieu d'`ensureRealtime()`.

9. **Migration en quatre marches vertes :** (1) noyau + `pb-collection` ;
   (2) topics custom (`teams`, `deletions`, `user_*`) ; (3) retrait des
   capacités et bascule de l'orchestrateur ; (4) suppression des anciens
   protocoles et mise à jour de l'ADR 0007. Sorties : (1) et (2) — un
   `pb.realtime.unsubscribe()` global suivi de `reconcile()` restaure toutes
   les déclarations, **une livraison arrive** et le badge est serein ; (3) —
   test d'architecture, plus de capacités realtime ; (4) — aucun appel de
   souscription hors du superviseur.

## Mise en œuvre

- **Seams d'observation.** `pb.afterSend` reçoit toute réponse HTTP reçue,
  avant le `throw`, jamais un échec de transport (déjà consommé par
  `db-sync/pb.ts` pour la présence). Le submit realtime s'y reconnaît par
  `method === "POST"` et `response.url` finissant par `/api/realtime` —
  `requestKey` n'est pas disponible — et les topics soumis se lisent dans le
  corps de la requête. `PB_CONNECT` et `onDisconnect` restent des entrées du
  superviseur ; le débounce de perte (3 s) reste dans l'adaptateur, où il vit
  aujourd'hui.
- **Politique de rejeu.** Le SDK ne réessaie pas, sur une même connexion, un
  envoi refusé. Trois cas : échec de transport → attendre la reconnexion (le
  SDK re-soumet toute sa map) et réconcilier ; refus d'authentification →
  reset d'identité puis rejeu de l'ensemble ; autre refus → marquer le lot
  `unacked`, logguer, ne pas rejouer à l'identique. C'est le cœur de la
  valeur ajoutée.
- **Nettoyage par lot.** Un envoi refusé laisse tous les écouteurs du lot
  dans la map SDK ; le superviseur les retire ensemble avant de rejouer —
  nettoyer un seul listener laisserait ses voisins orphelins et rendrait le
  ré-abonnement muet.
- **Rejeu.** `reset(auth-mismatch)` rejoue l'ensemble des déclarations ; c'est
  le test de sortie du superviseur, et il remplace le protocole borné actuel.
- **Port étroit.** Le superviseur dépend d'une interface minimale (souscrire,
  se désabonner, état de la socket, connexion, déconnexion stable, résultat
  d'un envoi avec les topics du lot), implémentée par un adaptateur qui
  wrappe le SDK. La résolution de souscription prouve l'enregistrement, jamais
  l'accusé. C'est le seul module couplé aux détails du SDK, donc le seul
  endroit à re-vérifier à chaque montée de version.

## Alternatives rejetées

- **Garder les quatre registres et fiabiliser l'heuristique.** C'est la
  situation actuelle : chaque nouveau participant doit connaître quatre
  protocoles, et le point aveugle persiste.
- **Accusé par topic ou canari.** Le serveur ne fournit pas d'accusé par
  topic ; un canari exigerait un hook JSVM, du bruit réseau permanent et une
  nouvelle surface de panne. La limite est nommée plutôt que contournée.
- **Plafond LRU des portées.** Coût d'interactions (épingler l'active, ne pas
  évincer pendant un `reconcile`, distinguer éviction et échec) pour un cas
  improbable ; la limite serveur est de 1000 topics.
- **Souscription globale sans filtre par event.** Faire entrer tout le jeu de
  données visible dans Dexie, changer le modèle de fetch et de curseur, et
  faire reposer la confidentialité sur les seules règles serveur : autre
  produit.
- **Durée de vie = page (statu quo).** La chorégraphie `unsubscribeAll` /
  `ensureSubscribed` à chaque navigation, avec ses deux gardes. À ne pas lui
  attribuer : le verdict sur souscription en vol ni le ré-armement muet —
  ils viennent de l'absence de propriétaire et de l'écouteur orphelin,
  corrigeables sans changer la durée de vie. Ce que la durée de session
  achète alors : un POST économisé au retour, un cache chaud — maigre — et
  surtout un **ensemble** que le superviseur réconcilie tel quel, au lieu de
  refléter une page courante.
- **Un superviseur sans propriété de l'appel.** Impossible de nettoyer la map
  SDK ni d'observer le submit ; le registre serait un miroir de plus.
- **Attribution du badge par portée active.** Une seule connexion SSE existe
  par client : une panne de transport est globale, et un refus d'envoi porte
  sur le lot. L'attribution n'aurait aucun scénario porteur, seulement un
  `setActiveScope` de plus.

## Conséquences

- Le fan-out serveur devient linéaire en portées de session ; acceptable à
  l'échelle d'une équipe, borné par la limite serveur de 1000 topics.
- `Délivre` reste hors de portée : une déclaration accusée peut être muette
  (filtre invalide, règle de lecture). C'est une limite du produit, pas un
  défaut du superviseur.
- La conception repose sur des comportements **internes** au SDK (re-soumission
  complète à chaque `PB_CONNECT`, `204` global, `lastSentSubscriptions`
  optimiste). SDK 0.28.1 et PocketBase 0.37.5 observés ; à re-vérifier à chaque
  montée de version, avec le test de wipe/ré-armement comme filet. Un faux
  transport n'éprouve pas ces hypothèses : une suite de conformité mince
  contre le `RealtimeService` réel (fetch et EventSource injectés) les épingle.
- L'ADR 0007 §8 se simplifie : la récupération `isSameAuth` n'est plus
  heuristique.
- Le `SyncRegistry` et son test d'architecture changent de périmètre : les
  capacités realtime disparaissent, les capacités de données restent.
