# ADR 0011 — Temps réel : le lot comme unité, badge global, superviseur unique

> Statut : accepté (04-11-2026). **Amendé 06-11-2026 — design livré.**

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
