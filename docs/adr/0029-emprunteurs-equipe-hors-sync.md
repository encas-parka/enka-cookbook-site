# ADR 0029 — Emprunteurs d'équipe : rôle hors sync, autorité des routes et du hook, règle API grossière

> Statut : accepté (25-12-2026). La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Collections
> `team_borrowers` et `team_borrower_settings` — hors sync, emprunteurs
> d'équipe, § Collection `materiel_loan` — traçabilité des acteurs (Règles API
> durcies) et § Routes emprunteur et gestion des emprunteurs, dans
> [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Emprunteurs
> d'équipe — lien, demandes, révocation, et dans
> [`svelte-app.md`](../svelte-app.md) § Espace emprunteur d'équipe (hors sync).
> Cet ADR enregistre l'arbitrage et le coût des options écartées ; il complète
> [ADR 0027](0027-pages-publiques-hors-sync.md) et ne recopie pas la règle.

## Contexte

Seuls les membres d'une équipe pouvaient réserver son matériel : un compte
extérieur n'avait aucun moyen de demander un emprunt. Les règles API de
`materiel_loan` laissaient en outre à tout compte authentifié un droit
implicite par `borrowerUser = auth`, `responsibleId = auth` ou `createdBy =
auth` (lecture, édition, création, suppression). Les responsables d'équipe
n'avaient aucun canal pour accorder, tracer, révoquer un droit d'emprunt à des
personnes hors équipe, ni pour être notifiés d'une demande entrante.

L'accès à la réservation exige aujourd'hui l'appartenance à l'équipe, donc
l'accès aux événements et documents, hors de propos pour un emprunteur. Les
deux petites collections d'état que le rôle réclame (ligne d'adhésion par
couple équipe/compte, réglages par équipe dont un jeton secret) ne justifient
pas d'élargir le moteur de sync — registre, tables Dexie, tombstones, temps
réel, test d'architecture à 13 collections + 2 participants — ni de répliquer
des identités d'emprunteurs dans le cache local des membres (minimisation,
même arbitrage qu'ADR 0027).

## Décision

1. **Deux collections d'état hors moteur de sync.** Les lignes d'adhésion et
   de réglages d'équipe sont lues à l'ouverture d'une page, jamais en continu
   par les membres : elles restent hors registre, tombstones, Dexie et temps
   réel (même arbitrage qu'ADR 0027). Règles opérantes :
   [`pocketbase_collections.md`](../pocketbase_collections.md) § Collections
   `team_borrowers` et `team_borrower_settings` ; cycle métier :
   [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Emprunteurs
   d'équipe.
2. **Règles API grossières, autorité serveur.** Les collections d'emprunteurs
   sont en lecture owner et écriture serveur ; `materiel_loan` est durci pour
   fermer les droits implicites d'un compte hors équipe. Les règles expriment
   le périmètre (membre de l'équipe propriétaire, ou porte `asked`), le hook
   requête et les routes serveur portent l'autorisation fine, la validation et
   l'idempotence. Matrice et contrats :
   [`pocketbase_collections.md`](../pocketbase_collections.md) § Collection
   `materiel_loan` — règles durcies et § Routes emprunteur et gestion des
   emprunteurs.
3. **Gestes par routes serveur transactionnelles**, sauf le dépôt d'une Demande
   d'emprunt par l'endpoint collection `materiel_loan` (dont le hook est
   l'autorité). Toute écriture passe par `$app.save` (bump `updated` + SSE),
   jamais SQL brut, sans toucher de projection d'événement ni le journal des
   membres. Les gestes, leur grammaire et leur idempotence sont dans le doc de
   domaine cité au point 2.
4. **Invariant membre ≠ emprunteur à ligne.** Aucune ligne `team_borrowers`
   pour un membre actuel, y compris quand il est ajouté à `members` par une
   autre écriture que l'invitation ; un membre retiré redevient visiteur. Les
   prêts existants d'un emprunteur promu membre restent inchangés et suivent
   le flux membre. Détail et hooks dans `pocketbase_collections.md` §
   Collections `team_borrowers` et `team_borrower_settings`.
5. **Aucun accès élargi du rôle.** L'emprunteur ne voit que le catalogue agrégé
   de l'équipe et ses propres prêts projetés sans identifiants internes ; il
   n'accède ni aux événements, ni aux documents, ni aux recettes. Les membres
   conservent leur flux et leur tableau de bord inchangés : une Demande
   d'emprunt est un `materiel_loan` de l'équipe comme un autre. Une page
   publique SPA dédiée `/emprunter/:teamId` héberge l'Espace emprunteur hors
   tableau de bord ; projection, écrans et politique miroir :
   [`svelte-app.md`](../svelte-app.md) § Espace emprunteur d'équipe (hors sync)
   et `pocketbase_collections.md` § Routes emprunteur et gestion des
   emprunteurs.
6. **Révocation conservée, suppression en cascade.** La révocation est un état
   tracé, distinct d'une suppression ; la suppression d'un compte ou d'une
   équipe purge les lignes d'emprunteur sans tombstone (ADR 0014). Un
   emprunteur révoqué n'est jamais réactivé par le Lien emprunteur, seulement
   par une invitation. Cascades et cycle : `pocketbase-flux-metier.md` §
   Emprunteurs d'équipe et § Suppression de compte.
7. **Notifications email v1.** Quatre notifications envoyées après le commit,
   avec destinataires figés, owners seuls en v1, échec d'envoi fail-open sans
   rollback ni rejeu, aucune temporisation en v1. Contenu, liens, variable
   dry-run et limites : `pocketbase_collections.md` § Routes emprunteur et
   gestion des emprunteurs, `pocketbase-flux-metier.md` § Emprunteurs d'équipe
   et [`pocketbase-prod-runbook.md`](../pocketbase-prod-runbook.md).

## Alternatives rejetées

**Synchroniser `team_borrowers` et `team_borrower_settings` dans le moteur.**
Rejetée : un participant et une portée de plus au registre et au test
d'architecture pour des lignes lues par les owners et l'emprunteur à
l'ouverture d'une page ; les identités d'emprunteurs finiraient dans le Dexie
de chaque membre (minimisation) ; tombstones et cascades à étendre pour un
volume et un besoin hors ligne nuls — même arbitrage qu'ADR 0027.

**Laisser les règles API `materiel_loan` sur `borrowerUser = auth`,
`responsibleId = auth` et `createdBy = auth`.** Rejetée : un client forgé
pourrait lire, modifier ou supprimer un prêt sans validation de fenêtre, de
stock ni de plafond ; exprimer en règles des fenêtres dépendant du jour
résolu, du journal et de l'idempotence n'est pas possible dans ce langage. La
règle reste grossière et l'autorité vit dans le hook et les routes.

**Faire une collection distincte pour les Demandes d'emprunt.** Rejetée :
dupliquerait le cycle de vie des prêts, les projections de disponibilité et
les cartes du tableau de bord, alors que les demandes sont des `materiel_loan`
`asked` visibles telles quelles par les membres, sans nouveau composant.

**Réactiver un emprunteur révoqué par le même lien emprunteur.** Rejetée :
une révocation qui ne résiste pas à un QR déjà imprimé n'est pas une
révocation ; seule une invitation d'un responsable réactive la ligne.

**Porter les réglages sur `teams`.** Rejetée : `teams` est lisible par tous
les membres or le jeton du lien est un secret réservé aux owners, et les
règles de `teams` ne portent pas une écriture owner dédiée à un jeton secret.

**Ouvrir l'Espace emprunteur sur les événements ou documents de l'équipe.**
Rejetée : le rôle reste borné au matériel ; élargir les règles de `events` ou
`teamdocs` multiplierait les surfaces de visibilité hors du besoin.

## Conséquences

- Le jeton du Lien emprunteur est un secret par équipe : sa rotation ou la
  désactivation du lien n'affecte ni les emprunteurs existants, ni leurs
  Demandes d'emprunt ou Emprunts — seules les adhésions futures avec l'ancien
  lien échouent (`invalid_token` / `link_disabled`, détail :
  `pocketbase_collections.md`).
- Un emprunteur n'a aucun accès aux événements, documents ni recettes ; il ne
  voit que ses propres prêts dans l'équipe et le catalogue disponible pour la
  période choisie, en projection minimale (champs et filtres dans
  `pocketbase_collections.md`).
- Les Demandes d'emprunt restent des `materiel_loan` de l'équipe : visibles
  sur les cartes de tableau de bord et la page des réservations via le sync
  existant, avec le badge « À confirmer », sans distinction visuelle.
- L'acceptation d'un prêt déposé par un emprunteur rappelle le réglage
  `allowBorrowerReturn` (défaut désactivé) et où le changer ; sans lui, seul un
  membre enregistre le retour. L'emprunteur révoqué peut encore clore ses
  emprunts en cours sans rouvrir d'accès ni déposer de nouvelle demande ;
  l'écran « Accès retiré », la section restreinte « Emprunts en cours » et le
  renvoi vers la page publique de contact le guident.
- Un membre de l'équipe n'a jamais de ligne `team_borrowers` : retiré de
  l'équipe, il redevient visiteur et peut ré-adhérer ; promu depuis
  emprunteur, il conserve ses prêts existants, traités par le flux membre.
- Un échec d'envoi d'email est fail-open (log, pas de rollback ni de rejeu) ;
  aucune temporisation d'email n'est posée en v1 — le plafond de Demandes en
  attente et la désactivation du lien / la révocation bornent l'abus. Les
  owners sont toujours notifiés ; l'opt-in des autres membres est reporté.
- La suppression d'un compte ou d'une équipe purge ses lignes d'emprunteur
  sans orphelin ni tombstone (cascades et nullifications dans
  `pocketbase-flux-metier.md`).
- Toute future donnée emprunteur qui devrait être disponible hors ligne ou en
  temps réel ne prend pas ce modèle : elle entre dans le moteur de sync avec
  tombstones (ADR 0027).

## Conditions de réouverture

- **Besoin hors ligne ou temps réel sur l'Espace emprunteur ou la gestion des
  emprunteurs** : les deux collections entrent au registre de sync avec
  tombstones et la purge d'identité ; rouvre l'arbitrage ADR 0027 et le test
  d'architecture (13 collections + 2 participants).
- **Opt-in des autres membres (non owners) aux notifications emprunteurs** :
  ajouter un champ booléen sur `users` (patron `notifyContactRequests`) et
  étendre la lib de notifications ; le schéma des deux collections ne bouge
  pas.
- **Invitation de personnes sans compte** : exige un jeton d'invitation ou un
  parcours de création de compte avec reprise après inscription — hors v1,
  l'invitation ne résout que des comptes existants.
- **Approbation d'une demande ou auto-réactivation d'un emprunteur révoqué par
  le lien** : rouvre les règles API grossières et le cycle de statuts (une
  demande reste `asked`, traitée par le flux membre).
- **Accès emprunteur à un événement (`eventId`) ou à d'autres collections** :
  exige d'élargir les règles API (`events`, `teamdocs`, …) et la projection de
  l'Espace ; rouvre l'arbitrage de visibilité et le besoin d'un rôle distinct.

## Amendement 26-12-2026 — lien emprunteur → événement sous prédicat participant

Le lien emprunteur → événement est acté sans élargir les règles API : la
Demande d'emprunt (`materiel_loan`) accepte un `eventId` si l'appelant est
participant de l'événement (créateur, `guestUsers`, membre d'une équipe liée),
validé serveur sur un événement existant, non `canceled`/`archive`, non passé
(jour serveur UTC à la création, jour client résolu à l'édition), avec
`eventName` toujours forcé depuis le record `events` ; un `eventId` inchangé
n'est jamais revalidé. L'accès emprunteur aux événements se limite aux seuls
événements où il est participant, exposés par `borrower-space.events`
(`{id, name, dateStart, dateEnd}`) pour le sélecteur de l'Espace emprunteur —
y compris via une équipe dont l'appelant est membre. Aucune règle API `events`
n'est élargie et aucun rôle distinct n'est créé. Détail opérant :
[`pocketbase_collections.md`](../pocketbase_collections.md) § Routes emprunteur
et gestion des emprunteurs et § Projection serveur `event_materiel` ;
[`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Emprunteurs
d'équipe — lien, demandes, révocation. ADR de la projection serveur :
[ADR 0033](0033-projection-serveur-event-materiel.md).
