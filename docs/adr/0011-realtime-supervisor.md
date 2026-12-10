# ADR 0011 — Temps réel : le lot comme unité, badge global, superviseur unique

> Statut : accepté (04-11-2026). **Amendé 06-11-2026 — design livré.**
> **Amendé 09-12-2026 — adoption inter-onglets et sortie robuste.**

Fixe ce qui lie toute correction du temps réel. L'ADR est née avec le
séquencement « correctifs minimaux d'abord, superviseur unique différé » ;
l'amendement du 06-11 acte que le superviseur est **livré**. Le contexte et la
décision d'origine restent comme historique ; l'amendement fait foi sur les
points qu'il reprend.

> Règle opérante : `svelte-app/src/lib/db-sync/README.md` § Superviseur
> realtime (noyau), § Adaptateur de transport realtime et § Câblage realtime de
> session.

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
  ré-armement suivant ajoute un second listener et le SDK ne soumet rien.
- **Le serveur ne valide pas le filtre au submit** : un filtre invalide est
  silencieux au broadcast.

La conséquence : l'application ne peut pas promettre qu'une souscription
_délivre_ ; elle peut au mieux savoir que le serveur _a accepté_ un envoi.

> **Montée de version (06-11).** Le runtime PocketBase est passé à **0.41.1**
> (SDK inchangé). Les faits **client** ont été re-mesurés par la suite de
> conformité, contre le `RealtimeService` réel. Les faits **serveur** restent
> mesurés sur **0.37.5** : aucune suite hors serveur ne peut les rejouer. La
> passe click-through à deux navigateurs n'a montré aucun écart ; la re-mesure
> formelle de chaque fait reste due à la prochaine montée de version.

## Décision

Quatre arbitrages. Les propriétaires des trois modules, les états de
déclaration, la politique de rejeu, la récupération `403`, le verdict de
vivacité et les dépendances d'interne sont intégralement dans le README db-sync
§ Superviseur realtime, § Adaptateur de transport et § Câblage realtime.

1. **Séquencement : correctifs minimaux d'abord, superviseur ensuite.** Les
   correctifs livrés en premier couvraient ~80 % des récits membre ; le
   superviseur restait la cible, à évaluer sur critères. L'amendement du 06-11
   acte qu'il est livré.
2. **Le lot est l'unité de rejet, d'accusé et de nettoyage.** Le serveur répond
   pour la liste entière et le SDK rejette ensemble les souscriptions d'un même
   envoi : un nettoyage partiel laisserait des écouteurs orphelins.
3. **Le badge est global.** Il décrit le tuyau unique, sans attribution de
   panne par portée : il n'y a rien à attribuer, et aucune preuve de livraison
   par topic n'existe.
4. **Vocabulaire : `enregistrée` / `accusée` / `non accusée`, et « vivante »
   banni** pour désigner un état de souscription. La **vivacité** est le verdict
   de transport du superviseur (`live`), une autre notion.

## Amendement 06-11 — design livré

Le superviseur possède les déclarations, la connexion SSE est un détail
d'adaptateur, et le registre ne porte plus aucune capacité realtime. Trois
modules, une responsabilité chacun : noyau pur, adaptateur du port sur le SDK,
câblage de session. Un seul `reset(reason)` : `logout`/`identity` vident,
`auth-mismatch` conserve et rejoue après recyclage de la socket. Le noyau ne
dépend de rien et l'adaptateur n'importe que ses types : la lib est extractible.

Le détail opérant — états, séquence de récupération, verdict `live`, dépendances
d'interne épinglées par les tests de conformité — est dans le README db-sync.
L'ancien filet « deux resyncs dégradés » et le compteur associé ont disparu.

**Repris par cet amendement** : l'ordre et les propriétaires du cycle de vie,
la fermeture de session, les états de souscription au registre, la récupération
`403` en une séquence, et la note « remplacement prévu ».

## Amendement 09-12-2026 — adoption inter-onglets et sortie robuste

Le cycle de vie de session reste possédé par l'orchestrateur ; l'ancienne
réponse à un changement d'identité dans un autre onglet — gel de la session,
modal impératif, cache de l'identité sortante conservé — est écartée. Le record
de l'`authStore` est désormais la seule autorité d'identité : `GlobalState` en
expose une vue alimentée par la notification du SDK, sans état writable
concurrent. Un changement externe est adopté dans tous les onglets avant que la
vue ne bascule, la barrière d'identité étant armée de façon synchrone au même
instant ; un avis non bloquant remplace le gel et la modale. Un token localement
expiré conserve son identité au boot et c'est le refresh proactif qui tranche.

La fermeture de session garde son ordre — livraison arrêtée, déclarations
retirées, purge, effacement du token — mais la purge devient agrégée : un
participant en échec n'arrête ni les suivants ni la fin de session, le marqueur
de cache n'est posé que si personne n'a échoué, et le token est effacé quoi
qu'il arrive. Les issues locales abandonnées ou ignorées n'écrivent aucun
verdict réseau.

La règle opérante — table d'état complète, ordre de purge, garde du topic
utilisateur — vit dans `docs/flux-session.md` § Transitions d'identité
inter-onglets. Le corps d'origine de cet ADR et l'amendement du 06-11 restent
comme histoire ; la section historique de l'ADR 0007 n'est pas réécrite.

**Alternatives écartées** : le gel d'affichage (la base Dexie partagée est déjà
repeuplée par l'onglet qui a changé de compte), la seconde identité concurrente
dans l'état applicatif, et la modale impérative à deux actions.

## Alternatives rejetées

- **Attribution du badge par portée active.** Une seule connexion SSE par
  client : la panne est globale et le refus porte sur le lot. L'attribution
  n'a aucun scénario porteur.
- **Canari de livraison.** Aucun accusé par topic côté serveur ; un canari
  exigerait un hook JSVM et du bruit permanent pour prouver ce qu'aucun
  observateur ne peut voir.

## Conséquences

- Tout correctif du temps réel hérite de ces contraintes, y compris le chemin
  minimal.
- Le design du superviseur est **livré** : cet ADR en reste la référence
  d'arbitrage, le README en est la règle opérante.
- Les faits du contexte dépendent d'internes du SDK et du serveur : à
  re-vérifier à chaque montée de version.
