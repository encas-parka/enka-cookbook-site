# Spec — Cycle de vie des emprunts de matériel

Status: ready-for-agent

> Spec scratch de première implémentation. Elle sera itérée après click-through
> et expérimentation réelle. Pas d'ADR pré-implémentation : les décisions
> durables seront reversées dans `docs/` et `CONTEXT.md` quand le parcours sera
> stabilisé.

## Problem Statement

La section matériel est fonctionnelle, mais le parcours emprunteur est devenu
trop complexe et ne suit pas la réalité du prêt :

- **La création n'est pas là où la décision se prend.** L'inventaire ne propose
  aucune action de réservation ; il faut basculer sur la liste des réservations
  puis cliquer un bouton secondaire. L'événement, lui, crée une réservation
  contextuelle via une modal, sans lien vers le dossier.
- **La liste ne raconte pas l'état réel.** Aucun tri ni filtre ; les retards ne
  sont pas signalés ; les réservations terminées depuis plus de 7 jours sont
  masquées par un toggle implicite ; le crayon d'édition reste affiché sur les
  archives ; « Supprimer » est une action de premier niveau.
- **Le dossier mélange deux documents.** Les onglets « Réservation » et « Fiche
  de retour » sont présentés comme des pairs, alors que la page sait déjà
  laquelle est pertinente. La barre est un état local qui ne met pas l'URL à
  jour ; le retour du navigateur ne revient pas sur l'onglet précédent.
- **Le gel est tout-ou-rien.** `endDate` passée ou `completed` gèlent ensemble
  dates, items et annulation. Conséquences : impossible d'ajuster les items le
  jour du retrait, impossible de signaler un retard, et un prêt échu non rendu
  ne bloque pas la disponibilité — une autre réservation peut promettre du
  matériel qui est encore sorti.
- **Le responsable affiché est faux.** Le formulaire affiche l'utilisateur
  courant, pas le responsable enregistré du prêt.
- **Le vocabulaire diverge.** « Emprunt » / « Réservation », « Fiche retour » /
  « Fiche de retour », « Retour effectué » / « Retourné », « Annuler » pour
  fermer une modale et pour annuler une réservation.

Le résultat est un parcours où l'utilisateur ne sait pas quoi faire à chaque
phase, où les actions destructrices sont trop accessibles, et où le stock peut
être sur-réservé sans que personne ne le voie.

## Solution

Un cycle de vie **piloté par la phase**, avec un gel **champ par champ** :

- **Phases** : `En attente`, `À venir`, `En cours`, `En retard`, `Retourné`,
  `Annulée`. Un seul badge de phase par réservation ; le statut reste une
  donnée interne.
- **Politique d'édition** : avant le début, dates et items éditables ; jusqu'au
  jour de début inclus, les items restent éditables pour le pickup partiel et
  les changements de dernière minute ; après le début, seuls `endDate` (tant
  que la promesse n'est pas dépassée) et la date de retour annoncée restent
  ajustables. `completed`, `canceled` et `refused` sont figés.
- **Annulation** : accessible et visible jusqu'au jour de début inclus. Après
  le début, le retour est le geste principal ; l'action attestée « Emprunt non
  effectué » permet de clôturer un prêt où rien n'a été retiré, sans déclarer
  un faux retour.
- **Retard annoncé** : nouveau champ `expectedReturnDate`, prévision de retour
  de l'emprunteur. Il ne réécrit pas `endDate` (la promesse) ; il sert à
  prévenir et à bloquer la disponibilité jusqu'à la date annoncée. Le retard
  réel se lit dans `returnedAt`.
- **Disponibilité conservatrice** : un prêt échu non rendu, sans date annoncée,
  bloque **toutes** les périodes futures jusqu'au retour ou à une nouvelle date
  annoncée. Un prêt `Retourné` libère le matériel le jour même de `returnedAt`.
- **Dossier** : une vue par défaut déterminée par la phase (réservation ou
  fiche de retour), un bouton de bascule dans le header, plus d'onglets
  internes. La barre de section `MaterielTabs` et le geste retour restent
  visibles sur le dossier pour ce premier lot, à tester.
- **Liste** : badge de phase, leftbar de filtres (phase, responsable,
  pertes/casses), tri par statut puis date de début, actions contextuelles,
  suppression réservée aux archives annulées/refusées dans un menu secondaire.
- **Création** : action primaire « Nouvelle réservation » dans la navbar, depuis
  l'inventaire et depuis la liste. « Ajouter » devient « Ajouter du matériel ».

Le lot est découpé en deux runs : (1) UI du cycle de vie ; (2) retard et
disponibilité. Le backlog séparé porte le pickup explicite, les rôles et
notifications, les conflits détaillés, la perte hors emprunt, le lien
événement → dossier et le parcours `asked`/`refused`.

## User Stories

1. En tant que membre d'équipe, je veux créer une réservation depuis
   l'inventaire, pour ne pas devoir basculer d'abord sur la liste.
2. En tant que membre d'équipe, je veux créer une réservation depuis la liste,
   pour démarrer là où je suis déjà.
3. En tant que membre d'équipe, je veux une action « Nouvelle réservation » dans
   la navbar, pour qu'elle reste visible au scroll.
4. En tant que membre d'équipe, je veux que « Ajouter du matériel » soit
   distinct de « Nouvelle réservation », pour ne pas confondre stock et prêt.
5. En tant que membre d'équipe, je veux voir la phase de chaque réservation,
   pour savoir quoi faire sans ouvrir le dossier.
6. En tant que membre d'équipe, je veux voir les retards clairement signalés,
   pour relancer le responsable.
7. En tant que membre d'équipe, je veux voir toutes les réservations, archives
   comprises, triées par urgence, pour ne rien perdre de l'historique.
8. En tant que membre d'équipe, je veux un tri par statut puis date de début,
   pour que les réservations les plus critiques passent devant.
9. En tant que membre d'équipe, je veux filtrer par phase, pour me concentrer
   sur les actions ou sur les archives.
10. En tant que membre d'équipe, je veux filtrer sur mes réservations, pour
    retrouver celles dont je suis responsable.
11. En tant que membre d'équipe, je veux filtrer les retours avec pertes ou
    casses, pour revoir les problèmes de stock.
12. En tant que membre d'équipe, je veux ces filtres dans une leftbar, pour
    garder la même mécanique que l'inventaire.
13. En tant qu'emprunteur, je veux que le dossier ouvre la réservation avant
    le début, pour l'ajuster.
14. En tant qu'emprunteur, je veux que le dossier ouvre la fiche de retour
    après le début, pour que le retour soit la tâche principale.
15. En tant qu'emprunteur, je veux un bouton de header pour basculer entre
    réservation et fiche de retour, pour consulter l'autre vue.
16. En tant qu'emprunteur, je veux modifier dates et items avant le début,
    pour préparer le prêt.
17. En tant qu'emprunteur, je veux modifier les items jusqu'au jour de début
    inclus, pour gérer un pickup partiel ou un changement de dernière minute.
18. En tant qu'emprunteur, je veux modifier seulement `endDate` après le
    début, pour signaler un report sans réécrire la liste des items.
19. En tant qu'emprunteur, je veux annuler la réservation jusqu'au jour de
    début inclus, pour abandonner un prêt que je ne peux pas honorer.
20. En tant qu'emprunteur, je veux une action « Emprunt non effectué » après
    le début, pour clôturer un prêt où rien n'a été retiré sans déclarer un
    faux retour.
21. En tant qu'emprunteur, je veux que la fiche de retour soit l'action
    principale après le début, pour clôturer avec l'état réel du matériel.
22. En tant qu'emprunteur, je veux déclarer une date de retour tardive
    prévisionnelle, pour que le système et les équipes impactées sachent quand
    le matériel revient.
23. En tant qu'emprunteur, je veux voir les réservations impactées par mon
    retard, avec leur statut, leur responsable, leur période et les items
    concernés, pour anticiper et contacter la bonne personne.
24. En tant qu'emprunteur, je veux que le matériel reste indisponible tant que
    mon prêt échu n'est pas rendu, pour qu'une autre réservation ne promette
    pas du matériel encore sorti.
25. En tant qu'emprunteur, je veux que le matériel redevienne disponible le
    jour même du retour enregistré, pour qu'une nouvelle réservation puisse
    démarrer immédiatement.
26. En tant que propriétaire, je veux voir le vrai responsable sur la
    réservation, pour savoir qui contacter.
27. En tant que propriétaire, je veux que « Supprimer » soit réservé aux
    enregistrements annulés/refusés et caché dans un menu, pour ne pas effacer
    un prêt actif ou terminé par erreur.
28. En tant que propriétaire, je veux que « Modifier » disparaisse sur les
    archives et devienne « Consulter », pour ne pas tenter de réécrire
    l'histoire.
29. En tant que propriétaire, je veux que la fiche de retour montre les pertes,
    les casses et le retard, pour que le stock et l'historique soient exacts.
30. En tant que membre d'équipe, je veux des libellés cohérents
    (« Réservation », « Fiche de retour », « Retourné », « Emprunt non
    effectué »), pour comprendre les gestes.
31. En tant que membre d'équipe, je veux que les filtres disparaissent quand
    les items sont figés, pour ne pas filtrer une liste non éditable.
32. En tant que membre d'équipe, je veux retrouver la leftbar en drawer sur
    mobile, pour gérer les prêts depuis le terrain.
33. En tant que membre d'équipe, je veux des confirmations pour l'annulation,
    l'emprunt non effectué et la suppression, pour ne pas clôturer un prêt par
    erreur.
34. En tant que membre d'équipe, je veux que « Emprunt non effectué » explique
    que le prêt n'a pas eu lieu et que le matériel est libéré, pour agir en
    connaissance de cause.
35. En tant que membre d'équipe, je veux que les projections d'événement soient
    retirées en même temps que l'annulation, pour que l'événement ne garde pas
    de matériel fantôme.
36. En tant que membre d'équipe, je veux que la date de retour annoncée soit
    optionnelle et modifiable après le début, pour signaler un retard dès que
    je l'apprends.
37. En tant que membre d'équipe, je veux qu'un prêt retourné soit en lecture
    seule, pour préserver le registre des pertes.
38. En tant que membre d'équipe, je veux que `asked` reste un statut
    d'affichage annulable, pour ne pas construire un parcours de demande dont
    nous n'avons pas besoin maintenant.
39. En tant que développeur, je veux les règles de cycle de vie dans un module
    pur, pour les tester sans UI ni store.
40. En tant que développeur, je veux que le calcul de disponibilité utilise la
    même fin effective que l'UI, pour que la liste, le dossier et le stock
    soient d'accord.
41. En tant que développeur, je veux que le nouveau champ soit optionnel et
    rétrocompatible, pour que la migration et l'import restent sûrs.
42. En tant que développeur, je veux des tests sur la phase, la politique
    d'édition, la disponibilité et les réservations impactées, pour que le
    click-through se concentre sur le visuel et le produit.

## Implementation Decisions

### Cycle de vie et phases

- Les phases sont **dérivées** de `status`, `startDate`, `endDate`,
  `returnedAt` et de la journée courante. `expectedReturnDate` pilote la fin
  effective de disponibilité, pas la phase. Aucun nouveau statut persisté pour
  « non retourné ».
- `asked` reste un statut de préparation : la création est auto-confirmée en
  `accepted`, il n'y a pas d'UI d'acceptation/refus dans ce lot. Un
  enregistrement `asked` existant peut être retiré (annulé) et reste affiché
  comme « En attente ». `refused` reste dormant.
- Le gel est **terminal** : `completed`, `canceled`, `refused`. Il ne dépend
  plus de `endDate`.
- `endDate` est la **promesse** de retour. `expectedReturnDate` est la
  **prévision** annoncée par l'emprunteur. `returnedAt` est le **fait**.
- Le retard annoncé ne réécrit pas `endDate` ; il se lit comme un écart entre
  la promesse et la prévision, puis entre la promesse et le fait.
- « Non retourné » (statut **En retard**) est un état dérivé :
  `accepted && !returnedAt && today > endDate`. La date annoncée ne supprime
  pas le retard ; elle pilote la fin effective de disponibilité.
  Il bloque la disponibilité sans changer le statut.
- Un retour déclaré « ok » vaut un non-emprunt pour le stock : aucune
  décrémentation, matériel disponible. La distinction historique avec
  « Emprunt non effectué » est portée par les libellés et la confirmation, pas
  par un nouveau modèle de pickup. Le modèle de pickup explicite est hors
  scope.

**Politique champ × phase**

| Phase | `startDate` | `endDate` | Items | Annulation | Retour |
| --- | --- | --- | --- | --- | --- |
| `asked` | libre | libre | libre | retrait | non |
| `accepted` avant J | libre | libre | libre | oui | oui, anticipé |
| `accepted` jour J | figé | libre (≥ J) | libre, dernière fois | oui | oui |
| `accepted` après J, non échu | figé | libre (prolongation, conflits) | figé | non | oui, principal |
| `accepted` échu, non rendu | figé | figé | figé | non ; « Emprunt non effectué » possible | oui, obligatoire |
| `completed` | figé | figé | figé | n/a | lecture seule |
| `canceled` / `refused` | figé | figé | figé | n/a | n/a |

- La journée de référence est la **journée calendaire locale** de
  l'utilisateur, inclusive. Le calcul est centralisé pour éviter de mélanger
  `Date.now()` et les comparaisons à minuit.
- Le jour de début est la dernière fenêtre pour modifier les items et annuler.
  À partir du lendemain, les items sont figés et le retour est le geste
  principal.
- Après le début, `endDate` reste ajustable pour prolonger tant que la
  promesse n'est pas dépassée ; la prolongation rejoue les conflits de
  disponibilité. Une fois `endDate` dépassée, le prêt est « En retard » :
  `endDate` est figée, `expectedReturnDate` sert à annoncer ou ajuster la
  prévision.
- La prolongation qui créerait un conflit est refusée ou résolue en retirant /
  réduisant les items de la réservation courante, jamais en touchant l'autre
  réservation. Le détail « nommer R2 et son responsable, contacter » est hors
  scope.

### Disponibilité

Fin de disponibilité effective (`lastDay`), puis première journée réservable :

| Cas | Blocage | Première journée disponible |
| --- | --- | --- |
| `returnedAt` renseigné | aucun — le retour est un fait | le jour de `returnedAt` |
| `expectedReturnDate` futur, non rendu | jusqu'à `expectedReturnDate` inclus | `expectedReturnDate + 1` |
| pas échu, pas d'annonce | jusqu'à `endDate` inclus | `endDate + 1` |
| échu sans retour ni date future | **unbounded** | bloqué jusqu'au retour ou à une nouvelle date |

- `asked` continue de bloquer sa période (comportement actuel).
- Un prêt `accepted` sans `endDate` (donnée incomplète, hors parcours
  nominal) est une occupation ouverte : il bloque toutes les périodes futures
  (`unbounded`). L'UI le tolère en attendant la contrainte non-null côté
  PocketBase.
- `completed` ne bloque pas : le retour est enregistré au moment du geste, le
  matériel est disponible le jour même.
- `canceled` et `refused` ne bloquent pas.
- Le calcul de disponibilité (`getAvailableMaterielsForPeriod` et les
  sélecteurs voisins) et la liste des réservations impactées partagent la même
  fin effective. C'est la correction de la dette « prêt en retard non
  bloquant ».
- La liste des réservations impactées affiche les prêts `accepted` puis
  `asked` qui chevauchent la fenêtre d'extension, triés par date de début. Pour
  chaque prêt : statut, responsable, période, items et quantités en conflit.
  Un prêt `unbounded` impacte toutes les réservations futures.
- `expectedReturnDate` est optionnelle. Elle doit être strictement postérieure
  à `endDate` et supérieure ou égale à la journée courante. Sans ces
  conditions, le geste « Annoncer un retour tardif » n'est pas proposé.
- La prolongation de `endDate` et l'annonce d'un retour tardif sont deux gestes
  distincts : le premier déplace la promesse, le second déclare une prévision
  au-delà de la promesse.

### Schéma et migrabilité

- Ajouter `expectedReturnDate` (date, nullable) à `materiel_loan`.
- Migration PocketBase dédiée, types générés régénérés, aucune nouvelle règle
  API : la règle d'update existante couvre le champ.
- Le champ est optionnel et rétrocompatible : les prêts existants restent
  `null`. L'import Appwrite → PocketBase le copie tel quel ; aucune résolution
  d'id n'est nécessaire.
- La migration respecte le contrat de migrabilité
  (`scripts_dev/doc_migrationPb.md`) : forme des données, résolution des ids,
  scripts post-import.
- Ne pas ajouter de champ de motif d'annulation, de trace d'acteur ni de
  pickup dans ce lot. Le statut `canceled` suffit ; le motif est porté par la
  confirmation et le backlog.

### Dossier

- La « vue du dossier » est la page d'un emprunt spécifique.
- Vue par défaut :
  - `asked` : réservation.
  - `accepted` avant J et jour J : réservation.
  - `accepted` après J : fiche de retour.
  - `completed` : fiche de retour en lecture seule.
  - `canceled` / `refused` : réservation en lecture seule.
- Le bouton de header bascule vers l'autre vue :
  - « Fiche de retour » quand la réservation est la vue par défaut et que le
    retour est possible ;
  - « Ajuster la date de retour » après J, quand seules les dates sont
    éditables ;
  - « Annoncer un retour tardif » ou « Ajuster la date annoncée » quand le
    prêt est échu ;
  - « Voir la réservation » quand le retour est la vue par défaut et la
    réservation est figée.
- Le bouton est primaire quand il ouvre l'action attendue ; il est secondaire
  quand il ne fait que consulter. Le poids exact sera arbitré au click-through.
- Les onglets internes « Réservation / Fiche de retour » sont supprimés. La
  barre de section `MaterielTabs` et le geste « Retour aux réservations »
  restent tous les deux sur le dossier pour ce premier lot : c'est une
  redondance assumée, à réévaluer après click-through.
- La leftbar de filtres matériel n'est montée que lorsque les items sont
  éditables (avant J et jour J). Elle disparaît dès que les items sont figés.
- L'action « Annuler la réservation » est visible dans la carte Période, pas
  dans un menu, jusqu'au jour J inclus. La modale du jour J précise qu'aucun
  matériel n'a été retiré aujourd'hui.
- Après J, « Emprunt non effectué » est une action secondaire de la fiche de
  retour, disponible jusqu'à ce qu'un retour soit enregistré. Elle clôt le
  prêt en `canceled` et retire les projections d'événement dans le même lot.
- Le formulaire affiche le **vrai responsable** en édition
  (`loan.responsibleName`), et l'utilisateur courant en création.
- La « fiche de retour » est l'écran de déclaration ; l'export Markdown est
  l'export de cette fiche.

### Liste

- Un seul badge de phase. Le badge de statut actuel, calculé mais jamais rendu,
  disparaît au profit de la phase. Les dates restent visibles.
- Phases : `En attente`, `À venir`, `En cours`, `En retard`, `Retourné`,
  `Annulée`. Pas de badge « Jour J » : le jour de début est « En cours » ; les
  actions de dernière minute sont pilotées par la date.
- En retard avec annonce : « En retard — retour annoncé le Y ». Sans annonce :
  « En retard — retour non annoncé ».
- Leftbar `LoanFilters`, même mécanique que l'inventaire (`LeftPanel` sticky,
  colonne `PageContent` famille `work`, drawer mobile).
  - **Statut** : facettes multi-sélection (`FilterChips`), avec compteurs.
    Défaut : aucune sélection — toutes les phases sont affichées, triées par
    urgence. Une sélection filtre ; « Tous » ramène à l'ensemble.
  - **Responsable** : « Mes réservations » (`responsibleId === utilisateur
    courant`). Défaut : tous.
  - **Retour** : « Avec pertes/casses »
    (`materielItems.some(item => lostQuantity + brokenQuantity > 0)`).
    Défaut : tous.
  - Le toggle « terminées + 7 jours » est supprimé ; le filtre `Retourné` le
    remplace.
  - État vide filtré : « Aucune réservation pour ces filtres » + réinitialiser.
- Tri : rang de statut, puis date de début — croissante pour les statuts
  actifs (le plus ancien d'abord), décroissante pour retourné/annulé (le plus
  récent d'abord).
- Actions de carte :
  - `asked` : « Retirer » ; « Confirmer » existant conservé pour un
    enregistrement legacy. Pas de « Refuser ».
  - `accepted` avant J : « Modifier », « Annuler », export.
  - `accepted` jour J : « Modifier », « Annuler », « Fiche de retour »,
    export.
  - `accepted` après J, non échu : « Fiche de retour », « Ajuster la date de
    retour », export.
  - `accepted` échu : « Fiche de retour », « Annoncer un retour tardif »,
    export.
  - `completed` : « Voir la fiche de retour », « Voir la réservation »,
    export ; ni crayon ni suppression.
  - `canceled` : « Voir la réservation », « Supprimer » dans un menu
    secondaire.
- La carte est cliquable (corps → dossier) ; les boutons stoppent la
  propagation.
- Le crayon devient « Consulter » sur les archives.
- « Supprimer » est réservé aux enregistrements `canceled`/`refused`, dans un
  menu secondaire, avec confirmation. Jamais sur `accepted` ou `completed`.
- Action primaire « Nouvelle réservation » dans la navbar de l'inventaire et de
  la liste. Le bouton `btn-sm` du haut de liste est retiré ; l'état vide garde
  son CTA.
- `MaterielTabs` reste sur l'inventaire et la liste ; le dossier le conserve
  aussi pour ce lot, avec le geste retour.

### Libellés

- UI : **Réservation** partout pour l'objet. **Emprunt** reste le terme de
  domaine du glossaire.
- Écran : **Fiche de retour**. Export : **export Markdown de la fiche de
  retour**.
- État terminal : **Retourné** (au lieu de « Retour effectué »).
- Avant et le jour J : **Annuler la réservation**.
- Après J : **Emprunt non effectué**.
- Création : **Nouvelle réservation**. Inventaire : **Ajouter du matériel**.
- Retard : **En retard — retour annoncé le Y** / **En retard — retour non
  annoncé**.

### Découpage

Run 1 — UI du cycle de vie :
- phases, badge, tri ;
- dossier (vue par défaut, bouton header, suppression des onglets internes) ;
- liste (leftbar, actions, suppression encadrée) ;
- navbar création, renommage « Ajouter du matériel » ;
- libellés, vrai responsable ;
- annulation / emprunt non effectué.

Run 2 — Retard et disponibilité :
- migration `expectedReturnDate` ;
- geste « Annoncer un retour tardif » sur le dossier ;
- liste des réservations impactées ;
- fin effective de disponibilité (returnedAt le jour même, expectedReturnDate
  + 1, endDate + 1, unbounded) ;
- tests de disponibilité et de conflits.

Le backlog séparé (hors spec) : pickup explicite, rôles/permissions,
notifications/cron, conflits détaillés, perte hors emprunt, lien événement →
dossier, parcours `asked`/`refused`.

## Testing Decisions

- Un bon test vérifie le **comportement externe** : la phase dérivée, la
  politique d'édition, la fin effective de disponibilité, les réservations
  impactées, les actions visibles. Pas de test sur les détails
  d'implémentation ni sur les classes CSS.
- **Seam 1 — domaine (nouveau, le plus haut)** : un module pur de cycle de vie
  des emprunts. Tests unitaires exhaustifs sur :
  - la phase pour chaque combinaison statut/dates/annonce/retour ;
  - la politique d'édition (dates, items, annulation, retour, non effectué,
    suppression) ;
  - la fin effective de disponibilité, y compris `returnedAt` le jour même,
    `endDate + 1`, `expectedReturnDate + 1` et `unbounded` ;
  - la liste des réservations impactées (statut, tri, items, exclusion du prêt
    courant).
- **Seam 2 — store (existant)** : les sélecteurs de disponibilité consomment le
  module pur. Tests dans les suites existantes de disponibilité et de retour :
  prêt échu non rendu, date annoncée, retour le jour même, annulation,
  complétion, réparation. Nouveau geste d'annonce de retour tardif testé au
  même niveau.
- **Seam 3 — UI (existant, pattern journey)** : tests de parcours sur le
  dossier et la liste, sur le modèle d'`EventEditPage.journey.test.ts`.
  Couvrent la vue par défaut par phase, les actions visibles, l'annulation
  jusqu'à J, « Emprunt non effectué », les filtres de la leftbar et l'action
  navbar de création. Les composants porteurs d'un contrat de données sont
  testés conformément à ADR 0004.
- **Click-through humain** : desktop + mobile, deux navigateurs pour les
  parcours à deux acteurs (emprunteur / propriétaire). Vérifie les libellés, les
  confirmations, l'absence de scroll horizontal, le drawer mobile et la
  lisibilité des badges.
- **Migration** : migration PocketBase, régénération des types, vérification du
  champ nullable et de l'import. Les tests de schéma existants servent de
  prior art.
- Les runs de tests écrivent leur log dans `/tmp/agents/`, un run par question,
  la suite la plus étroite d'abord.

## Out of Scope

- Modèle de pickup explicite (`pickedUpAt`, quantités réellement remises,
  « non remis ») : à concevoir avec les rôles, les notifications et la
  configuration d'équipe.
- Rôles et permissions au-delà du modèle d'équipe actuel : admin, override
  propriétaire, trace de l'acteur qui annule/clôture, suppression réservée au
  créateur.
- Notifications in-app, email et push ; cron PocketBase de rappel des retards.
- Résolution de conflit détaillée : nommer la réservation R2, son responsable,
  proposer un contact, arbitrage serveur.
- Perte constatée hors emprunt (matériel introuvable au pickup sans lien avec
  le prêt).
- Lien « Ouvrir la réservation » depuis l'onglet Matériel d'un événement.
- Parcours complet `asked`/`refused` : hold vs intention, expiration,
  acceptation/refus, contre-proposition.
- Journal de mouvements de stock et refonte du modèle de pertes (ADR 0003).
- ADR pré-implémentation : la spec est scratch ; les décisions durables seront
  reversées dans `docs/` et `CONTEXT.md` après stabilisation.
- La redondance `MaterielTabs` + « Retour aux réservations » sur le dossier :
  testée dans ce lot, réévaluée après click-through.

## Further Notes

- La dette prioritaire est la disponibilité des prêts échus : aujourd'hui un
  prêt `accepted` dont `endDate` est passée ne bloque pas les périodes futures.
  Le run 2 la corrige avec la fin effective et le cas `unbounded`.
- Le retour enregistré libère le matériel le jour même ; c'est une décision
  produit, pas une déduction du modèle de dates.
- Le champ `expectedReturnDate` ne remplace pas `endDate` : il permet de
  distinguer une promesse tenue, une promesse reportée et un retard constaté.
- `asked` est conservé comme statut de préparation ; la création reste
  auto-confirmée et aucun parcours d'acceptation/refus n'est construit.
- Les bugs connus corrigés par le run 1 : badge de statut jamais rendu, crayon
  sur les archives, « Supprimer » de premier niveau, « Responsable » affichant
  l'éditeur, leftbar sur une fiche figée.
- `MaterielTabs` est déjà intercepté par `sv-router` et le garde de navigation
  s'exécute sur ses liens ; la redondance avec le geste retour est un sujet de
  lisibilité, pas de perte de saisie.
- Les documents durables à mettre à jour à l'implémentation : `CONTEXT.md`
  (annulation, emprunt non effectué, retour annoncé), `docs/ui-conventions.md`
  (dossier piloté par la phase, leftbar de la liste) et
  `docs/pocketbase_collections.md` (`expectedReturnDate`). Un ADR pourra être
  envisagé après le click-through si les règles se stabilisent.
- La contrainte de migrabilité reste celle du projet : le champ est optionnel,
  l'import le copie, aucune résolution d'id n'est ajoutée.
