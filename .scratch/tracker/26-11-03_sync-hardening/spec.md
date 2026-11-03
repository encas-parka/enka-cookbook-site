# Spec — Robustesse de la synchronisation : temps réel, lecture et écriture

Status: ready-for-agent
Effort: 26-11-03_sync-hardening
Date: 03-11-2026
Source: decision records D1–D4 (`issues/01` à `04`), audit `26-11-01_sync_audit`, click-through `26-11-01_sync-architecture`

> Quatre domaines, une même promesse : **ce que l'écran montre est toujours une lecture honnête
> de ce que le serveur sait**, même quand le réseau, le temps réel ou un lot d'écritures
> échoue. Les invariants détaillés vivent dans les decision records ; cette spec les cite en
> prose et fixe le périmètre produit. L'architecture reste : SPA CSR, cache Dexie, SSE,
> orchestrateur de session.

---

## Problème

Aujourd'hui, l'application peut mentir sans le vouloir.

Quand le réseau tombe, l'écran affiche une alerte technique et remplace le contenu alors que
les données sont déjà dans le cache local. Quand un autre compte se connecte dans le même
onglet, la connexion temps réel de l'ancien compte peut continuer à alimenter l'écran. Quand
un événement ancien existe localement, une passe de réconciliation peut l'effacer. Quand un
achat groupé échoue au second lot, le message annonce un échec global alors que la moitié des
lignes est enregistrée — et un nouvel essai crée les doublons. Quand on supprime un matériel
déjà prêté, l'utilisateur reçoit une erreur technique incompréhensible et l'élément réapparaît
à l'écran. Et quand une équipe est quittée, ses données peuvent revenir au prochain démarrage.

Ces défauts ne sont pas visuels : ils touchent la confiance dans les données. Un cuisinier qui
prépare un événement doit pouvoir consulter et modifier une liste sans se demander si ce qu'il
voit est à jour, si son action a abouti, ni si elle a été faite deux fois.

## Solution

Quatre corrections de fond, cohérentes entre elles :

1. **Un temps réel possédé et honnête** : la connexion appartient au cycle de vie de session,
   se ferme avant la purge au logout, se ré-arme après une coupure, ne diffuse que le
   périmètre de l'écran ouvert, et son état est affiché sans ambiguïté (« Temps réel
   indisponible », jamais « connecté » quand la socket est basse).
2. **Un moteur de lecture qui ne régresse pas** : le cache est rendu avant le réseau, une
   réponse périmée n'écrase jamais une écriture plus récente ni ne ressuscite une suppression,
   une passe de réconciliation ne sort jamais du périmètre réellement interrogé, et une erreur
   de transport ne remplace jamais le contenu.
3. **Une écriture qui dit la vérité** : les opérations qui doivent être atomiques le sont ;
   celles qui ne peuvent pas l'être annoncent exactement ce qui a été enregistré. Chaque
   création porte une clé d'intention, donc un nouvel essai ne duplique pas. Les erreurs
   métier sont lisibles.
4. **Des liens de données assumés** : les projections d'événement deviennent des traces
   historiques autonomes (références faibles), si bien que supprimer un matériel ou un prêt
   ne dépend plus de lignes d'événement passées.

## Récits utilisateur

### Temps réel et identité

1. En tant que membre, je veux que mes données disparaissent immédiatement quand je me
   déconnecte, afin qu'un autre compte sur le même navigateur ne voie jamais mes listes.
2. En tant que membre, je veux me reconnecter avec un autre compte dans le même onglet sans
   recharger la page, afin de ne pas perdre mon contexte de navigation.
3. En tant que membre, je veux que le temps réel du nouveau compte fonctionne dès la
   reconnexion, afin que les modifications des autres arrivent sans rechargement.
4. En tant que membre, je veux voir un indicateur « Temps réel indisponible » quand le flux
   direct est coupé, afin de savoir que je dois rafraîchir ou attendre.
5. En tant que membre, je veux que cet indicateur disparaisse et que le direct se rétablisse
   au retour du réseau ou de l'onglet, afin de ne pas rester dans un état dégradé.
6. En tant que membre, je veux que les données HTTP restent visibles quand seul le temps réel
   est coupé, afin de continuer à travailler.
7. En tant que membre, je veux ne pas recevoir les modifications des événements que je n'ai
   pas ouverts, afin que l'ouverture d'une page n'aspire pas tout le trafic de l'application.
8. En tant que membre, je veux que changer d'événement réabonne le flux au nouvel événement,
   afin de voir les modifications de celui que je consulte.
9. En tant que membre avec deux onglets ouverts, je veux être averti par un message explicite
   quand un autre onglet change de compte, afin de ne jamais mélanger deux identités.
10. En tant que membre, je veux pouvoir choisir de recharger ou de me déconnecter dans ce
    message, afin de reprendre la main sans perdre silencieusement ma saisie en cours.
11. En tant que membre, je veux qu'un refus de permission (403) soit présenté comme tel, et
    non comme une panne serveur ou une session expirée.
12. En tant que visiteur, je veux voir les données publiques sans compte, et savoir si le
    temps réel est disponible, afin de comprendre ce qui est à jour.

### Lecture, cache et erreurs

13. En tant que membre hors ligne, je veux voir les données déjà synchronisées au lieu d'une
    liste vide, afin de pouvoir consulter mes événements.
14. En tant que membre hors ligne, je veux pouvoir naviguer, rechercher et filtrer dans le
    cache, afin de préparer mon travail même sans réseau.
15. En tant que membre, je veux qu'une panne réseau ne remplace jamais ma liste par une
    alerte, afin de ne pas perdre le contenu que je consulte.
16. En tant que membre, je veux une bannière discrète indiquant la dernière synchronisation
    quand les données sont périmées, afin de juger de leur fraîcheur.
17. En tant que membre, je veux que cette bannière disparaisse dès qu'une passe réussit,
    afin de ne pas garder un avertissement obsolète.
18. En tant que membre, je veux qu'une erreur de chargement collante disparaisse sans
    rechargement dès que le réseau revient, afin de ne pas être enfermé dans une page morte.
19. En tant que membre, je veux qu'une erreur d'une page (produits, recettes) ne s'affiche
    pas sur les autres pages, afin de ne pas voir l'alerte d'un écran que je n'utilise pas.
20. En tant que membre, je veux qu'une page événement dont le chargement échoue propose
    « Réessayer » sur place, afin de ne pas devoir naviguer pour relancer.
21. En tant que membre, je veux voir ma modification immédiatement après l'avoir faite, afin
    de ne pas douter que le clic a été pris en compte.
22. En tant que membre, je veux voir ma modification revenir en arrière si le serveur la
    refuse, afin de ne pas croire à un état qui n'existe pas.
23. En tant que membre, je veux que les écritures hors ligne soient désactivées avec un
    message clair, afin de ne pas croire qu'une saisie a été enregistrée.
24. En tant que membre, je veux ne jamais voir « Something went wrong. » comme message
    principal, afin de comprendre ce qui s'est passé et quoi faire.
25. En tant que membre, je veux un message adapté à la nature de l'échec (réseau, permission,
    introuvable, serveur, session), afin de choisir la bonne réaction.
26. En tant que membre, je veux qu'un événement ancien (au-delà de la fenêtre de fraîcheur)
    ne soit jamais effacé de mon cache par une passe de synchronisation, afin de conserver
    mon historique local.
27. En tant que membre, je veux que mes modifications récentes ne soient pas écrasées par une
    réponse de lecture plus ancienne, afin de ne pas voir mon travail régresser.
28. En tant que membre, je veux qu'une suppression reçue ne soit pas annulée par une réponse
    de lecture périmée, afin qu'un élément supprimé ne ressuscite pas.
29. En tant que membre, je veux qu'un retour de réseau survenu pendant une synchronisation ne
    soit pas perdu, afin que le rafraîchissement demandé ait bien lieu.
30. En tant que membre, je veux que quitter une équipe retire ses événements et son matériel
    de mon cache, afin de ne plus voir des données auxquelles je n'ai plus accès.
31. En tant que visiteur, je veux qu'une recette supprimée disparaisse de mon catalogue au
    plus tard au prochain démarrage, afin de ne pas proposer un contenu inexistant.
32. En tant que membre, je veux que deux synchronisations simultanées ne se marchent pas
    dessus, afin d'éviter des trous ou des doublons dans mon cache.

### Écriture, idempotence et erreurs métier

33. En tant que membre, je veux qu'un achat groupé partiellement échoué m'annonce exactement
    les lignes enregistrées et celles qui ne le sont pas, afin de savoir quoi refaire.
34. En tant que membre, je veux qu'un nouvel essai après une réponse perdue ne crée pas de
    doublon, afin de ne pas corriger une liste deux fois.
35. En tant que membre, je veux que ce soit vrai même si j'ai rechargé la page entre les deux
    tentatives, afin que le réseau instable ne transforme pas ma saisie en doublons.
36. En tant que membre, je veux qu'un échec au milieu d'un gros lot ne laisse pas croire que
    tout a réussi, afin de ne pas fermer mon écran sur une fausse impression.
37. En tant que membre, je veux qu'une opération qui doit être atomique (un prêt et sa
    projection dans l'événement) ne laisse jamais un prêt fantôme, afin de ne pas réserver du
    matériel invisible.
38. En tant que responsable d'inventaire, je veux qu'une suppression de matériel prêté
    actuellement affiche un message métier compréhensible, afin de savoir pourquoi je ne peux
    pas supprimer et quoi faire.
39. En tant que responsable d'inventaire, je veux que ce refus ne produise ni erreur technique
    brute ni élément qui réapparaît bizarrement, afin de garder une liste cohérente.
40. En tant que responsable d'inventaire, je veux pouvoir supprimer un matériel dont l'emprunt
    est terminé, afin de nettoyer un stock obsolète.
41. En tant que responsable d'inventaire, je veux que les événements passés conservent la
    trace du matériel fourni, même après sa suppression de l'inventaire, afin que l'historique
    reste vrai.
42. En tant que responsable d'inventaire, je veux que supprimer un emprunt ne soit pas bloqué
    par ses anciennes projections d'événement, afin de pouvoir corriger une réservation
    erronée.
43. En tant que membre, je veux qu'un conflit de nom de produit affiche un message métier,
    afin de comprendre pourquoi la création est refusée.
44. En tant que membre, je veux qu'une suppression refusée laisse mon écran dans l'état réel
    du serveur, afin de ne pas travailler sur une liste fausse.
45. En tant que membre, je veux qu'un prêt modifié mette à jour la liste du matériel de
    l'événement, ou m'avertisse explicitement d'un échec partiel, afin de ne pas croire la
    projection à jour.
46. En tant que membre, je veux qu'un prêt accepté apparaisse dans l'événement et qu'un prêt
    refusé ou annulé en disparaisse, afin de suivre l'état réel des réservations.
47. En tant que mainteneur, je veux qu'un lot trop volumineux pour une transaction soit refusé
    explicitement plutôt que découpé silencieusement, afin de préserver les invariants
    inter-collections.
48. En tant que mainteneur, je veux trouver la limite de taille de lot et ses prérequis
    serveur dans la documentation du module, afin de pouvoir l'ajuster sans fouiller le code.
49. En tant que mainteneur, je veux qu'un identifiant orphelin (matériel supprimé) soit traité
    comme une information légitime, afin que les scripts et les tests ne le confondent pas
    avec une corruption.
50. En tant que mainteneur, je veux que les scripts d'import produisent un schéma cohérent
    avec les références faibles, afin que la migration Appwrite → PocketBase reste fidèle.
51. En tant que membre, je veux que la création d'un événement reste sans doublon après une
    réponse perdue, afin de conserver le comportement déjà éprouvé.
52. En tant que membre, je veux qu'une suppression destructive demande confirmation, afin de
    ne pas effacer un matériel par mégarde.

## Décisions d'implémentation

### Cycle de vie temps réel (D1)

- **Propriété hybride** : l'orchestrateur de session possède l'ouverture et la fermeture
  (`startSession` / `endSession`) ; les stores déclarent leurs souscriptions ; la couche de
  collection tient le registre des souscriptions ; le SDK ne possède que la reconnexion du
  transport.
- **Teardown par `purgeLocal`** : désabonnement, puis purge du cache, puis remise à zéro des
  états — jamais l'inverse. `endSession` enchaîne l'arrêt des signaux temps réel, la purge
  d'identité, la fermeture du transport, puis l'effacement de l'authentification.
- **Deux notions distinctes** : « enregistrée » (la souscription existe) et « vivante »
  (registre + transport connecté + dernier envoi accepté). La réparation ne re-souscrit
  jamais une souscription déjà enregistrée ; une souscription qui échoue est retirée et
  signalée, sans promesse non gérée.
- **Ré-armement** : les signaux temps réel sont réinstallés si absents ; toute souscription
  non enregistrée est rejouée après la phase réseau, y compris quand elle est incomplète. Un
  seul rejeu de déclencheur par passe.
- **Filtres event-scoped** : souscription filtrée côté serveur par l'événement courant,
  réabonnée au changement d'événement.
- **Statut** : nouvel état « temps réel indisponible », écrit par la perte stable du transport
  et par la phase réseau réussie avec transport bas. Priorité d'affichage : session expirée >
  serveur injoignable > temps réel indisponible > connecté (silencieux).
- **Taxonomie d'erreur** : 401 = session expirée ; 400 = refus d'auth **uniquement** sur le
  rafraîchissement de jeton, sinon passe incomplète ; 403/404 = permission/introuvable, ni
  expiration ni panne ; 0/réseau/5xx/408/429 = injoignable.
- **Transitions inter-onglets** : détection par l'événement de stockage ; même identité =
  sans effet ; déconnexion ailleurs = déconnexion locale ; autre identité = suspension de
  l'orchestrateur (aucune purge) et modal impératif à deux actions. Un 403 de transport
  résiduel déclenche une seule récupération, puis un statut dégradé loggué.

### Moteur de lecture (D2)

- **Barrière d'identité** : chaque collection porte une génération incrémentée
  synchroniquement à la purge ; une passe réseau capture la génération au départ et la
  revérifie dans sa transaction d'écriture ; génération différente = aucune écriture (ni
  ligne, ni curseur). Même garde dans le traitement temps réel.
- **File de fetch** par collection et par périmètre (fetch initial, revalidation, remise à
  zéro du curseur). La jointure de promesses par store disparaît.
- **Upsert conditionnel** : un enregistrement strictement plus vieux que le cache est ignoré
  (l'égalité est écrite, pour préserver le rejeu de frontière). **Précédence de suppression** :
  un identifiant présent dans les tombstones locales n'est jamais réinséré par une réponse en
  vol.
- **Curseur monotone** : jamais régressif, plafonné à l'horloge cliente moins une marge.
- **Périmètre de réconciliation** : prédicat porté par l'appel de fetch ; seules les lignes
  qui le satisfont sont éligibles à la purge. Une fenêtre serveur et son prédicat partagent la
  même valeur.
- **Déclencheur pendant une passe** : mémorisé et rejoué une fois ; un déclencheur arrivé
  pendant le rejeu est abandonné avec log.
- **Suppressions publiques** : curseur de session sur les recettes (full au début de session
  et toutes les 24 h) + réconciliation. Limite assumée : un visiteur ne reçoit pas le delete
  en direct.
- **Équipes** : la réponse complète purge les équipes absentes du cache local ; les événements
  d'adhésion/départ déclenchent une revalidation du store. La refonte des équipes en
  participant synchronisé à part entière est différée.

### Lecture et erreurs (D3)

- **Cache-first** : l'observation du cache démarre dans `loadCache` pour les stores de
  session (après la purge d'identité, avant tout réseau) et au début de l'initialisation de
  périmètre pour les stores d'événement.
- **Verdict d'initialisation** : `ready` (cache + réseau), `stale` (cache seul), `failed`
  (rien). Le marqueur d'initialisation est posé pour `ready`/`stale` ; `failed` expose une
  action « Réessayer ». Le resync de l'orchestrateur reste le retry automatique.
- **Visibilité de l'optimisme** : révision locale entière stockée dans le cache, jamais
  envoyée au serveur ; les ponts réactifs comparent le couple (horodatage serveur, révision
  locale) ; le rollback restaure la révision précédente ; les empreintes de dérivation
  l'incluent.
- **Modèle d'erreur à canaux** : transport/synchronisation → barre de statut + bannière de
  fraîcheur ; action utilisateur → toast ou message inline ; page non rendable → erreur
  scopée à la page ; boot fatal → écran d'erreur. Le contenu est toujours rendu depuis le
  cache ; la bannière n'apparaît que si les données sont réellement périmées ; l'erreur de
  page est effacée au début de chaque passe ; l'erreur globale authentifiée disparaît.
- **Hors ligne** : lecture, navigation, recherche et filtres restent possibles ; les écritures
  sont désactivées avec un message. La file d'écriture hors ligne est hors périmètre.
- **Messages** : fonction applicative de description des erreurs de synchronisation ;
  « Something went wrong. » n'atteint jamais l'utilisateur. Les erreurs métier fournissent
  leur propre message (D4).

### Écriture et idempotence (D4)

- **Primitive de lot multi-collections** : un seul appel de lot PocketBase, donc une seule
  transaction serveur, avec écritures optimistes et rollback par collection. Une opération
  dont l'invariant traverse plusieurs collections et qui dépasse la limite de lot est
  **refusée**, jamais découpée.
- **Identifiants client** : tout create porte un identifiant généré au point d'intention,
  préservé par PocketBase et réutilisé entre les tentatives. Un module partagé fournit le
  geste (génération, réutilisation, réconciliation par relecture) pour éviter les variantes
  par store.
- **Clé d'intention** : portée par l'écran, en mémoire pour les flux anodins, persistée en
  stockage de session (effacée au succès) pour les flux coûteux (achats, prêts, invitations).
  Aucun rejeu automatique.
- **Échec partiel** : les opérations atomiques refusent au-delà du seuil ; les lots volumineux
  remontent une erreur typée portant le committé réel, dont les stores dérivent des compteurs
  exacts. Pas de compensation. Le rejeu pré-filtre les identifiants déjà présents plutôt que
  d'écraser l'existant.
- **Erreurs domaine** : classes typées de la couche de synchronisation (référence,
  conflit, interdiction, validation) ; le message utilisateur vit côté application. Le refus
  de relation renvoyé par le serveur est classé au mieux ; la garantie autoritaire est le
  hook serveur, pas la traduction du code HTTP.
- **Suppression d'un matériel** : hard delete. Un emprunt **actif** (demandé/accepté)
  référençant le matériel est refusé avec un message métier ; un emprunt terminé, refusé ou
  annulé ne bloque pas. La cascade est rejetée. Tant que la feature « rangement » n'existe
  pas, le hook détache les matériels rangés dans celui supprimé.
- **Références faibles** : les projections d'événement ne portent plus de relations vers le
  matériel ni vers l'emprunt — leurs identifiants deviennent du texte, provenance historique
  au même titre que les noms et quantités déjà figés. Règle d'authoring : une relation
  seulement si une règle, un hook, un filtre ou une expansion serveur la traverse, ou si
  l'intégrité d'écriture doit être imposée ; sinon référence faible. La conversion précède
  les travaux d'écriture, avec mise à jour de la migration, du pipeline d'import, des types
  générés et de la documentation du schéma.
- **Limite de lot** : constante fixe alignée sur le défaut de PocketBase (50 sous-requêtes),
  documentée dans la section « prérequis de déploiement » du README du module et dans le
  commentaire de la constante, avec l'activation et les limites serveur. Aucun réglage
  runtime, aucune sonde : le client reste conservateur, le réglage serveur peut être plus
  permissif.
- **Suppressions** : mécanisme de tombstones inchangé (ADR 0006) ; le hook de garde précède
  la suppression, la tombstone est produite après commit.

### Contrats et schéma

- `POST /api/batch` : transaction unique, échec d'une sous-requête = rollback complet,
  réponse d'erreur indexée par sous-requête.
- PocketBase refuse la suppression de tout enregistrement encore référencé par une relation
  sans cascade ; le hook de garde transforme ce refus brut en refus métier explicite.
- `event_materiel` : `sourceMaterielId` et `loanId` passent de relation à texte ; les valeurs
  sont conservées à l'identique.
- `materiel.storeIn` reste une relation (contenance vivante) ; `materiel_loan.materiels` reste
  un JSON ; `purchases.products` reste une relation.
- ADR concernés : 0003 (stock), 0006 (suppressions), 0007 (realtime), 0008 (moteur de fetch),
  0009 (cache-first et canaux d'erreur), 0010 (références faibles).

## Décisions de test

**Ce qui fait un bon test ici** : il vérifie un comportement observable par un appelant
public (un store, une primitive, un composant monté) contre un faux transport fidèle, jamais
un détail d'implémentation. Les tests doivent être déterministes : pas d'attente réseau réelle,
pas de temporisation arbitraire quand un déclencheur explicite suffit. Un test qui n'échoue
pas quand le comportement régressés est un test décoratif.

**Seams retenus** (validés avec le mainteneur) :

1. **Transport simulé** — le faux PocketBase substitué au module SDK, sur lequel tourne le
   vrai moteur de synchronisation. Couvre le temps réel, les curseurs, la réconciliation, la
   précédence des tombstones, le lot multi-collections, les identifiants client et l'échec
   partiel. C'est le seam le plus haut et le moins nombreux ; il doit rester le point d'entrée
   par défaut.
2. **Stores** — stores réels instanciés contre ce faux transport et un cache Dexie seedé.
   Couvre la lecture cache-first, la visibilité de l'optimisme, les verdicts d'initialisation,
   les achats groupés, les prêts et la suppression de matériel.
3. **Composants** — composants Svelte montés avec le harnais et le stub de toast (ADR 0004).
   Couvre les contrats d'écran : canaux d'erreur, action « Réessayer », compteurs d'un achat
   groupé, message de suppression.
4. **Probe serveur (nouveau)** — script contre une instance PocketBase de développement
   vivante, pour ce que les tests unitaires ne peuvent pas atteindre : le hook de garde à la
   suppression, l'atomicité réelle du lot multi-collections et la conversion de type des
   références faibles. La logique de décision du hook est extraite en fonction pure, testée
   au seam 1 ; le probe ne prouve que le branchement serveur.

**Extensions du harnais** : le faux transport doit savoir simuler l'échec transactionnel d'un
lot (échec de la n-ième sous-requête → rien n'est committé) et le conflit d'identifiant
client au niveau du lot. Aujourd'hui il valide déjà les relations et les index uniques.

**Preuves par domaine** (l'état final attendu) :

- **D1** — logout puis login B dans le même onglet ; ordre désabonnement/purge/fermeture ;
  souscription rejetée sans promesse non gérée ; temps réel indisponible au boot avec HTTP
  debout ; filtre event-scoped ; 400/403 correctement classés ; changement inter-onglets
  suspendu avec modal.
- **D2** — événement ancien conservé ; full et delta concurrents ; réponse périmée ignorée ;
  tombstone gagnante ; logout pendant un fetch ; curseur monotone ; déclencheur rejoué une
  fois ; équipe supprimée absente au boot ; recette supprimée rattrapée par le curseur de
  session.
- **D3** — boot hors ligne avec cache ; erreur collante effacée ; erreur non globale ;
  optimisme et rollback visibles ; verdict d'initialisation et retry ; catalogue depuis le
  cache avec bannière ; jamais « Something went wrong. ».
- **D4** — lot multi-collections atomique ; retry sans doublon (même après rechargement) ;
  achat groupé partiel avec compteurs exacts ; rejeu par pré-filtrage ; suppression d'un
  matériel prêté refusée avec message métier ; suppression d'un matériel projeté autorisée
  sans détachement ; projection conservée ; échec de projection sans prêt fantôme.

**Antériorité** : les tests de collection et de canal de suppressions, les tests de stores
(événements, prêts), les tests de composants du harnais, et les probes de scripts existants
servent de modèle. Les tests qui épinglent l'ancien comportement (jointure de promesses,
souscription globale, erreur globale) sont re-ciblés, pas supprimés.

## Hors périmètre

- La file d'écriture hors ligne (lecture seule assumée).
- Le soft delete / corbeille de matériel.
- La feature « rangement » (`storeIn`, `isStorage`) — le détachement serveur n'est qu'un
  expédient documenté.
- La refonte des équipes en participant synchronisé complet.
- Les optimisations de volume (N+1 au fetch, drain des tombstones, débounce des équipes) et la
  déduplication des participants au registre.
- Les manques produit sans UI (suppression d'événement, suppression de todo).
- La frontière lib/app (`enka-db`), le renommage `aw-*` → `pb-*`, la montée de version
  PocketBase.
- Le SSR, SvelteKit, le déploiement Dokploy lui-même.

## Notes complémentaires

- **Séquencement** : temps réel → moteur de fetch → lecture/erreurs et écriture. Le moteur de
  fetch et le temps réel partagent un point chaud : un seul propriétaire à la fois. La
  conversion des références faibles précède les tickets d'écriture.
- **Traçabilité** : la matrice de `run.md` relie chaque constat (F1–F18, click-through) au
  domaine, aux tests et au statut. Les decision records restent la source des invariants ;
  cette spec n'en est pas une copie.
- **Documentation à mettre à jour avec le code** : contrats de session et de statut, modèle
  de lecture/erreur, schéma PocketBase et règle « relation ou référence faible », README du
  module de synchronisation (prérequis de déploiement de la limite de lot), et l'ADR 0010.
- **Déploiement** : le lot PocketBase doit être activé côté serveur ; le client reste
  conservateur et ne dépend pas du réglage. Un serveur non configuré ne casse pas les écritures
  de moins de 50 sous-requêtes.
- **Requalification click-through** : le scénario de suppression de matériel (CT 11) est rejoué
  sur un matériel **non référencé** ; le scénario de reprise temps réel reste valide une fois
  le delete abouti. Les items visuels et les parcours à deux navigateurs restent dans la
  checklist click-through, hors tests automatisés.
