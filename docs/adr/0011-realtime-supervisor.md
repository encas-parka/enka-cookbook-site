# ADR 0011 — Temps réel : le lot comme unité, badge global, superviseur différé

Date : 2026-11-04 · Statut : accepté

Fixe ce qui lie **dès maintenant** toute correction du temps réel, et acte le
choix de séquencement : correctifs minimaux d'abord, superviseur unique comme
cible différée. Le design complet du superviseur vit dans la spec de run
`.scratch/tracker/26-11-06_realtime-supervisor/spec.md` (spike validé le
06-11 ; à la fermeture du run, ce qui doit survivre reviendra dans `docs/`) ;
cette ADR n'engage pas à le construire.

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
> depuis ces mesures (SDK inchangé, 0.28.1). Les faits ci-dessus restent à
> re-confirmer contre le runtime courant — la suite de conformité du
> superviseur (`.scratch/tracker/26-11-06_realtime-supervisor/spec.md`) est le
> véhicule prévu.

## Décision

1. **Séquencement.** Les correctifs minimaux sont livrés d'abord — nettoyage
   de l'écouteur orphelin dans `pb-collection`, observation du submit par la
   présence (`204` = preuve positive, refus = dégradation), récupération
   déclenchée sur le premier `403` de submit observé (qui remplace
   l'heuristique « deux resyncs dégradés » de l'ADR 0007 §8). Ils couvrent
   ~80 % des récits membre. Le superviseur unique reste la cible, à évaluer
   sur critères (voir le plan).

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
   historique. _Délivre_ n'est pas promis. Le mot **« vivante » est banni** :
   il recouvrait tous ces sens.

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
  **différé** et documenté au plan ; rien dans le code actuel ne s'y engage.
- Les faits du Contexte dépendent d'internes du SDK et du serveur : à
  re-vérifier à chaque montée de version.
