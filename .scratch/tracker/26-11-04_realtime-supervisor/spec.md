# Spec — Superviseur temps réel : déclarations, accusé de réception et rejeu

Status: parked — séquencement du 04-11 : les correctifs minimaux (nettoyage
de l'écouteur orphelin, observation du submit dans la présence, récupération
sur `403` observé) sont livrés d'abord ; le superviseur reste l'architecture
cible (ADR 0011), à exécuter quand la dette des quatre registres le
justifiera. La relecture adversariale du 04-11 établit que ces correctifs
couvrent ~80 % des récits membre.
Effort: 26-11-04_realtime-supervisor
Date: 04-11-2026
Source: grilling Q1–Q11 (04-11), [`docs/adr/0011-realtime-supervisor.md`](../../../docs/adr/0011-realtime-supervisor.md), complète l'ADR 0007

> Une seule promesse : **le direct affiché est celui qu'on a réellement
> demandé, et le badge dit la vérité du tuyau unique**. Les invariants
> vivent dans l'ADR 0011 ; cette spec fixe le périmètre produit et les points
> de test. L'architecture reste : SPA CSR, cache Dexie, SSE PocketBase,
> orchestrateur de session.

---

## Problème

Dans un événement partagé, un membre ne peut pas savoir si les changements des
autres vont lui apparaître en direct. L'affichage de la connectivité a été
rendu honnête vis-à-vis de ce qu'il observe (ADR 0007 §6) : le badge ne se fie
plus à un verdict différé et une preuve positive le lève. Mais l'observation
elle-même reste incomplète. Le client ne sait pas si le serveur a accepté ses
souscriptions après une reconnexion ; sur une même connexion, il ne réessaie
pas un envoi refusé ; et un écouteur orphelin peut rendre un ré-armement
muet : le direct peut rester mort ou partiel sans que le badge puisse le
constater, et le remède est heuristique.

Le membre n'a alors qu'un signal partiel, et son seul recours est de deviner :
recharger ? attendre ? se reconnecter ? Pour un outil de cuisine partagé, cela
signifie préparer un événement sur des données dont on ne sait plus si elles
sont à jour.

Côté maintenance, quatre registres indépendants tiennent les souscriptions,
chacun avec sa génération et son teardown. Tout nouveau participant doit
connaître les quatre, et personne ne possède la liste de ce qui a été demandé
ni l'accusé de ce qui a été accepté.

## Solution

Un **superviseur temps réel unique** possède toutes les déclarations et les
appels au transport. Il sait à tout moment ce qu'il a demandé, ce que le
serveur a accepté, et ce qui reste à rejouer.

1. **Un propriétaire unique** : collections, topics custom et signaux de
   connexion sont déclarés au même endroit ; les consommateurs déclarent, ils
   ne souscrivent plus.
2. **Un accusé honnête** : une déclaration est *enregistrée*, puis *accusée*
   ou *non accusée* ; le **lot** est l'unité de rejet comme d'accusé. Le mot
   « vivante » disparaît. L'application ne promet jamais qu'une déclaration
   délivre — seulement que le serveur l'a acceptée.
3. **Une réparation automatique** : après une reconnexion, un wipe, un refus
   d'authentification ou un changement de compte, le superviseur rejoue
   l'ensemble et l'accuse, sans rechargement.
4. **Un badge qui décrit le tuyau unique** : il se dégrade quand la socket
   tombe ou quand le dernier envoi n'est pas accusé, et se rétablit sur preuve.
   Il n'attribue jamais une panne à une collection : le transport n'en a
   qu'un. Le retour du réseau ne réaffiche jamais un état périmé.
5. **Une durée de vie simple** : une déclaration vit pour la session — ajoutée
   à la première visite, retirée au logout ou au changement d'identité. Plus
   de défaisage/re-déclaration à chaque navigation.

## Récits utilisateur

> Les récits marqués *(NR)* sont déjà couverts par la présence dérivée (ADR
> 0007 §6) ; ils figurent ici comme engagements de non-régression.

### Direct de la page

1. En tant que membre, je veux voir les changements des autres arriver sur
   l'événement ouvert sans recharger, afin de coordonner la préparation en
   temps réel.
2. En tant que membre, je veux que le direct reprenne seul après une coupure
   réseau, afin de ne pas perdre le fil de la préparation.
3. En tant que membre, je veux que les changements manqués pendant une coupure
   soient rattrapés sans rechargement, afin de ne pas travailler sur une vue
   périmée.
4. En tant que membre, je veux que le direct soit immédiat quand je reviens sur
   un événement déjà visité, afin de ne pas attendre un ré-abonnement.
5. En tant que membre, je veux que les événements que je ne regarde plus
   continuent de se mettre à jour en cache, afin de les retrouver frais à mon
   retour.
6. En tant que membre, je veux que ces mises à jour de fond ne contaminent
   jamais l'écran de l'événement affiché, afin de ne voir que ce que je
   consulte. (Garantie : le scoping des requêtes Dexie existant — à
   re-vérifier précisément, puisque la durée de vie de session multiplie les
   écritures de fond.)

### Badge et remèdes

7. En tant que membre, je veux que « Temps réel indisponible » n'apparaisse
   que si la socket est basse ou le dernier envoi non accusé, afin de ne pas
   douter d'un direct qui fonctionne.
8. En tant que membre, je veux que ce badge disparaisse dès que le dernier
   envoi est accusé, afin de ne pas attendre la synchronisation suivante.
   *(Nouveau : la présence n'observe aucun envoi aujourd'hui.)*
9. En tant que membre, je veux que le badge distingue « Hors ligne », « Serveur
   indisponible », « Temps réel indisponible » et « Session expirée », afin
   que chaque message indique le bon remède.
10. En tant que membre, je veux qu'une écriture réussie fasse disparaître
    « Serveur indisponible » sans attendre la synchronisation suivante *(NR)*,
    afin que le badge ne mente jamais dans le sens pessimiste.
11. En tant que membre, je veux que le retour du réseau ne réaffiche pas
    l'ancien état *(NR)*, afin de ne pas voir une alerte périmée au moment où
    tout revient.
12. En tant que membre, je veux que le badge ne dise jamais « connecté » quand
    le direct est incertain, afin qu'un silence soit une information fiable.

### Reconnexion et identité

13. En tant que membre, je veux me déconnecter et me reconnecter avec un autre
    compte dans le même onglet sans qu'aucune donnée ni aucun événement du
    compte précédent ne subsiste, afin de partager un navigateur sans fuite.
14. En tant que membre, je veux que le direct du nouveau compte fonctionne
    immédiatement après une reconnexion dans le même onglet, afin de ne pas
    recharger.
15. En tant que membre, je veux qu'un refus d'authentification côté temps réel
    se répare automatiquement, afin de ne pas rester avec un direct mort.
16. En tant que visiteur, je veux que le catalogue public reste à jour en
    direct, afin de consulter des recettes actualisées sans compte.
17. En tant que visiteur, je veux qu'aucune souscription privée ne soit ouverte
    pour moi, afin que mon accès reste strictement public.

### Robustesse du transport

18. En tant que membre, je veux qu'un envoi de souscriptions refusé soit
    rejoué, afin que le direct ne reste pas muet.
19. En tant que membre, je veux qu'un envoi échoué soit retenté
    automatiquement, afin de ne pas rester avec un direct partiel sans le
    savoir.
20. En tant que membre, je veux qu'aucun événement ne me soit livré deux fois
    après un ré-abonnement, afin de ne pas voir de doublons ni de clignotements.
21. En tant que membre, je veux que le logout libère toutes les souscriptions,
    afin qu'aucune connexion ne survive à ma session.

### Maintenance et diagnostic

22. En tant que développeur, je veux un seul endroit où le temps réel
    s'abonne, afin de ne plus connaître quatre protocoles.
23. En tant que développeur, je veux pouvoir lister les déclarations et leur
    état (en attente, accusée, non accusée), afin de diagnostiquer un
    événement qui n'arrive pas.
24. En tant que développeur, je veux qu'un wipe complet du transport soit
    réparé par une seule réconciliation, afin d'avoir un remède unique aux
    refus d'authentification.
25. En tant que développeur, je veux que le superviseur ne dépende pas du
    singleton du SDK, afin de pouvoir le tester sans simuler EventSource.

## Décisions d'implémentation

### Propriété et contrat

1. **Un superviseur possède les déclarations et l'appel au transport.** Les
   collections, les topics custom (`teams`, `deletions`, `user_*`) et les
   signaux de connexion passent par lui. Aucun autre module n'appelle le
   transport.

2. **Vocabulaire contractuel** (remplace « vivante », banni) :
   - *déclaration* : l'intention (topic, filtre, handler, portée) ;
   - *enregistrée* : présente dans la map du transport ;
   - *accusée* (`acked`) : couverte par le dernier envoi accepté qui la
     contenait ;
   - *non accusée* (`unacked`) : le lot dont elle faisait partie a échoué ;
     elle sera rejouée ;
   - *établie* : fait historique — acceptée au moins une fois ; utile au
     diagnostic, ce n'est pas un état d'affichage ;
   - *délivre* : un événement correspondant arrive réellement — **non promis**.

   Le **lot est l'unité** de rejet comme d'accusé : le serveur répond pour la
   liste entière, et le SDK rejette ensemble toutes les souscriptions en
   attente d'un même envoi. Une déclaration passe `pending` → `acked` |
   `unacked`. `pending` **ne dégrade pas** l'affichage ; il n'existe pas de
   rejet par déclaration.

3. **Ce qu'un accusé couvre.** Le résultat d'un envoi porte sur **la liste
   qu'il contenait** : l'adaptateur lit les topics dans le corps de la
   requête et les expose avec le résultat. Un succès accuse exactement ces
   topics ; un échec les marque tous `unacked`, sans désigner de coupable.
   Une déclaration ajoutée pendant un envoi en vol n'est pas couverte par son
   résultat.

4. **L'accusé ne prouve pas la livraison.** Un filtre invalide ou une règle de
   lecture qui écarte l'événement ne produit aucune erreur : la limite est
   nommée, pas contournée.

### Transport et testabilité

5. **Port étroit plutôt que client brut.** Le superviseur dépend d'une
   interface minimale (souscrire, se désabonner, état de la socket,
   connexion, déconnexion **stable**, résultat d'un envoi **avec les topics
   du lot**) implémentée par un **adaptateur** qui wrappe le SDK et le point
   d'observation HTTP existant. L'adaptateur est le seul module couplé aux
   détails du SDK ; c'est aussi le seul endroit à re-vérifier lors d'une
   montée de version.

   Le contrat du port normalise la promesse de souscription : **sa résolution
   prouve l'enregistrement, jamais l'accusé** — l'accusé vient uniquement du
   résultat d'envoi. Un rejet d'établissement remonte comme un échec de lot,
   pas comme un verdict sur une déclaration.

6. **Le débounce de perte SSE reste dans l'adaptateur.** Il y vit
   aujourd'hui, testé ; le déménager serait du churn. Le port expose une
   déconnexion stable ; le superviseur la consomme et réconcilie à la
   reconnexion — c'est le SDK qui re-soumet la map, pas le superviseur. Une
   micro-coupure guérie ne change rien à l'affichage.

7. **L'observation de l'envoi est partagée.** Le point d'observation HTTP est
   unique et déjà consommé par la présence ; l'adaptateur s'y abonne au lieu
   de le remplacer. Il reconnaît l'envoi realtime par sa méthode et son URL,
   et lit dans le corps de la requête les topics soumis — sans eux, l'accusé
   ne saurait pas ce qu'il couvre.

8. **Nettoyage par lot.** Un envoi refusé laisse **tous** les écouteurs du lot
   dans la map du transport ; les retirter un par un laisserait leurs
   voisins orphelins et rendrait le ré-abonnement muet. Le superviseur retire
   les écouteurs du lot avant de le rejouer. Ce défaut existe aujourd'hui
   (ré-armement muet, double écouteur possible) ; le double traitement
   observable reste borné par des écritures idempotentes.

9. **Politique de rejeu.** Le SDK considère un topic comme envoyé avant de
   connaître la réponse et, sur une même connexion, ne réessaie pas. Trois
   cas : un **échec de transport** (aucune réponse) attend la reconnexion —
   le SDK re-soumet toute sa map à la connexion suivante, le superviseur
   réconcilie ; un **refus d'authentification** déclenche le reset d'identité
   puis le rejeu de l'ensemble ; un **autre refus** marque le lot `unacked`,
   est loggué, et **n'est pas rejoué à l'identique** — rejouer le même lot
   bouclerait.

### Durée de vie et portée

10. **Durée de vie = session, non bornée.** Une déclaration est ajoutée à la
    première visite d'un scope et retirée seulement par un reset. Pas de
    plafond, pas d'éviction, pas de compteur (YAGNI) — la limite est
    **serveur** (PocketBase 0.37.5 valide le submit : au plus 1000 topics,
    2500 caractères par topic) et l'usage réel en est loin. L'ensemble est en
    mémoire : un rechargement le vide.

11. **Le changement d'événement n'est pas un reset.** La navigation ne ferme
    plus les déclarations ; l'affichage, lui, reste scopé à l'événement courant.

12. **Le badge est global.** Il reflète l'état de la socket et le dernier envoi
    accusé. Un refus d'envoi est un fait de lot, pas de collection : le
    superviseur n'attribue jamais une panne à une déclaration, et n'expose donc
    pas de portée active pour l'affichage.

### Reset et registre

13. **Un seul reset**, avec un motif : `logout` et `identity` vident
    l'ensemble et la map du transport ; `auth-mismatch` conserve l'ensemble et
    le rejoue après ré-authentification. La récupération se déclenche sur le
    **premier refus d'envoi observé**, et non plus sur deux synchronisations
    dégradées.

14. **Le registre de synchronisation perd les capacités temps réel**
    (ré-armement, reset, `realtimeActive`, `realtimeLive` — capacités
    legacy). Il garde les capacités de données. L'orchestrateur appelle la
    réconciliation du superviseur.

15. **La présence reste un module séparé et pur**, alimenté par le superviseur
    dans un seul sens : la vivacité du transport (socket + dernier envoi
    accusé) **remplace** le verdict `realtime` que l'orchestrateur tirait des
    capacités du registre — sans cela, la marche 3, qui retire ces
    capacités, laisserait la présence sans source. Le contrat d'affichage de
    l'ADR 0007 §6 est inchangé.

### Migration

16. **Quatre marches vertes** : noyau + collections ; topics custom ; retrait
    des capacités ; suppression des anciens protocoles. Sorties : marches 1
    et 2 — wipe global → réconciliation → toutes les déclarations sont
    accusées, **une livraison arrive** et le badge est serein ; marche 3 —
    test d'architecture (plus de capacités temps réel, l'orchestrateur
    appelle la réconciliation) ; marche 4 — aucun appel de souscription hors
    du superviseur, ADR 0007 mise à jour.

## Décisions de test

Un bon test observe **ce que l'utilisateur obtient** : un événement livré une
fois, un badge qui apparaît puis disparaît, un direct qui reprend sans
rechargement. Il ne vérifie pas les champs internes du superviseur, ni le
nombre d'appels au SDK quand un comportement observable peut le prouver. Les
deux exceptions admises sont les invariants qui n'ont pas d'observable : « pas
de double envoi » et « le lot est accusé ».

### Seams

1. **Port de transport (nouveau, principal).** Le superviseur est testé en
   pilotant le port : envoi accepté, refusé, différé ; connexion ; déconnexion
   stable ; wipe. Aucun simulateur d'`EventSource`, aucune map interne du SDK.
2. **Adaptateur (existant, étendu).** Le faux transport fidèle déjà employé
   pour la récupération 403 modélise les filtres, les topics custom et le
   wipe. Il reçoit trois capacités : accepter/rejeter/différer un envoi,
   rejouer toute la map sur reconnexion, vider la map par désabonnement
   global. **Un faux ne prouve pas le SDK** — il encode les mêmes hypothèses :
   une suite de conformité mince contre le `RealtimeService` réel (fetch et
   EventSource injectés) épingle donc les comportements mesurés : corps du
   submit, rejet du lot entier, re-soumission à la reconnexion, wipe global.
3. **Présence (existant).** La table de transitions reste la spec de
   l'affichage ; on y ajoute les cas d'intégration superviseur → statut.
4. **Orchestrateur et registre (existant).** La réconciliation remplace le
   ré-armement ; le test d'architecture des capacités est mis à jour.
5. **Humain (fin de run).** Passe à deux navigateurs : wipe, reconnexion,
   changement d'identité, badge. Seul comportement qui ne se prouve pas en
   unité.

### Comportements à épingler

- après un wipe global puis une réconciliation, toutes les déclarations sont
  accusées, une livraison arrive et le badge est serein ;
- un envoi refusé marque le lot `unacked` et déclenche la politique de rejeu
  (refus d'auth → reset d'identité ; autre refus → pas de boucle) ;
- deux déclarations dans un même envoi : le refus entraîne le nettoyage des
  deux écouteurs, pas d'un seul ;
- une déclaration ajoutée pendant un envoi en vol n'est pas couverte par son
  résultat ;
- un rejet d'établissement retire les écouteurs du lot du transport, et la
  réconciliation suivante soumet réellement ;
- un établissement en vol ne dégrade pas le badge ;
- un logout vide l'ensemble ; un refus d'authentification le rejoue ;
- un changement d'identité ne laisse aucune déclaration ni livraison du compte
  précédent ;
- aucun événement n'est livré deux fois après un ré-abonnement.

### Antécédents

Le faux transport fidèle de la récupération 403, les tests d'états de
souscription (enregistrée / établie / rejetée), les tests de déclencheurs de
l'orchestrateur (debounce et verdict), la table de transitions de la présence.

## Hors périmètre

- **Bouton « vérifier » sur le badge** : décision produit différée.
- **Canari de livraison** : aucune preuve de livraison n'est promise.
- **Plafond ou éviction des portées** : YAGNI, témoin seulement.
- **Purge des portées hors visibilité** : laissée au prochain reset.
- **Pipeline d'erreur d'action** (feedback unifié des écritures) : chantier
  séparé.
- **Souscription globale sans filtre par événement** : autre modèle de cache.
- **Montée de version PocketBase/SDK** : le superviseur est testé contre les
  comportements observés en 0.28.1 / 0.37.5 ; une montée exige de rejouer le
  test de wipe/ré-armement.

## Notes

- L'ADR 0011 est la référence des décisions ; cette spec en est la vue produit
  et test.
- La base du run doit être prise **après** la livraison du chantier de feedback
  d'erreur en cours, pour que la revue finale ne mélange pas deux efforts.
- Le point d'observation HTTP est déjà consommé par la présence : l'adaptateur
  doit s'y abonner, pas l'écraser.
- Le défaut du listener orphelin est antérieur au superviseur ; il est corrigé
  par la marche 1 et vérifié par le test « rejet → re-déclaration soumet
  réellement ».
- Une seule connexion SSE existe par client : une panne de transport est
  toujours globale. Les seules différences par collection sont l'écouteur
  orphelin (corrigé par la marche 1) et le filtrage silencieux (hors de portée
  d'un accusé). C'est pourquoi le badge ne s'attribue pas par portée.
