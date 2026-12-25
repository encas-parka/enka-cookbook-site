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

1. **Deux collections d'état hors moteur de sync.** `team_borrowers` porte
   une ligne par couple `(team, user)` (index unique composite), `status`
   `active` | `revoked`, `source` `link` | `invitation`, `invitedBy`,
   `revokedAt`, `revokedBy` ; `team_borrower_settings` porte une ligne par
   équipe (unique `team`), `token` unique généré côté serveur (48 caractères
   alphanumériques), `linkEnabled`, `allowBorrowerReturn` (défaut faux),
   `rotatedAt`. Relations `users` sans cascade (ADR 0014). L'absence de ligne
   de réglages vaut défauts effectifs (`linkEnabled: false`,
   `allowBorrowerReturn: false`) ; l'ouverture de l'onglet « Emprunteurs » ou
   de la modale du Lien emprunteur déclenche `ensure` (création
   `linkEnabled: true`, `allowBorrowerReturn: false`, jeton). Ni registre, ni
   tombstone, ni table Dexie, ni SSE : services directs et stores à cache
   mémoire court (TTL 60 s par équipe, vidés au changement d'identité), comme
   ADR 0027.
2. **Règles API grossières, autorité serveur.** Lecture des deux collections
   réservée aux owners (`team.owners ~ @request.auth.id`), écritures `null`
   (routes serveur et `$app.save` seuls). `materiel_loan` est durci : lecture,
   lecture unitaire, édition et suppression exigent l'appartenance à l'équipe
   propriétaire (`ownerId.members ~ @request.auth.id`) ; la création exige
   l'appartenance à l'équipe propriétaire **ou** la forme `status = "asked"`.
   La branche non-membre de `create` n'est qu'une porte : le hook requête
   `onRecordCreateRequest` est l'autorité de la création d'une Demande
   d'emprunt (transaction, ligne `team_borrowers` active exigée — 403 sinon,
   champs d'identité forcés, dates/items/catalogue/stock exploitable/notes
   validés, `eventId` refusé, plafond de 5 Demandes `asked` simultanées par
   couple). Un refus ou une erreur après écriture annule la transaction ; la
   notification email part après le commit seulement.
3. **Gestes d'emprunteur et de responsable par routes serveur
   transactionnelles.** `borrower-join` (jeton fait foi ; `result` :
   `invalid_token`, `link_disabled`, `already_member`, `revoked`,
   `already_borrower`, `joined`), `borrower-space` (statut
   `member`/`active`/`revoked`/`none`, projections minimales filtrées côté
   serveur — `active` voit tous ses prêts de l'équipe, `revoked` uniquement ses
   `accepted` —, réglage, catalogue disponible sur période pour `active`,
   `contactUrl` pour `revoked`), `borrower-loan-update`,
   `borrower-loan-cancel`, `borrower-loan-return` (côté emprunteur, ligne
   résolue par `(loan.ownerId, auth)` pour le multi-équipes) ;
   `borrower-settings`, `borrower-invite` (comptes existants seulement),
   `borrower-revoke` (côté owner ; la révocation annule transactionnellement
   les prêts `asked` du couple, `entryId` généré serveur, les `accepted`
   restent). Les prêts emprunteur passent par les routes, la création de
   Demande d'emprunt par l'endpoint collection `materiel_loan` ; toutes les
   écritures se font par `$app.save` (bump `updated` + SSE), jamais SQL brut,
   sans toucher aucune projection `event_materiel`. Idempotence par `entryId`
   **et** état attendu du geste ; journal `modifications` fusionné en action
   `amended` avec l'acteur reconstruit depuis la session (la lib de
   traçabilité est partagée car le hook de requête ne joue pas sur ces
   sauvegardes internes).
4. **Invariant membre ≠ emprunteur à ligne.** Aucune ligne `team_borrowers`
   n'existe pour un membre actuel de l'équipe : `borrower-join` et
   `borrower-invite` renvoient `already_member` sans écrire ; un hook modèle
   sur `team_borrowers` refuse la ligne d'un membre ; un hook modèle sur
   `teams` supprime les lignes des utilisateurs nouvellement ajoutés à
   `members` (comparaison à `original().members`), ce qui couvre l'invitation
   membre, la promotion et toute écriture API. Un membre retiré redevient
   visiteur (ré-adhésion par lien ou invitation) ; les prêts existants d'un
   emprunteur promu membre restent des prêts inchangés, traités par le flux
   membre.
5. **Aucun accès élargi du rôle.** Un emprunteur (actif ou révoqué) n'obtient
   aucune règle sur `events`, `teamdocs`, recettes, produits ni autres
   collections : il ne voit que le catalogue agrégé de l'équipe (nom et
   disponibilité sur période, jamais `quantity`, `repairQuantity` ni `type`) et
   ses propres prêts projetés sans identifiants d'acteurs internes. Les
   membres conservent leur flux et leur dashboard inchangés : une Demande
   d'emprunt est un `materiel_loan` de l'équipe au statut `asked`, visible
   comme les autres avec le badge « À confirmer ». Une nouvelle page publique
   SPA `/emprunter/:teamId` (connexion en place) héberge l'Espace emprunteur,
   hors tableau de bord ; un membre y est renvoyé vers son espace équipe.
6. **Cycle de vie et cascades.** Suppression d'équipe : `cascade-delete-teams`
   purge `team_borrowers` et `team_borrower_settings` (fail-closed).
   Suppression de compte : les gardes existantes (prêt `asked`/`accepted`
   ouvert → refus) restent ; sinon les lignes `team_borrowers` du compte sont
   supprimées et PocketBase nullifie `invitedBy`/`revokedBy` des autres lignes
   (relations `users` sans cascade — ADR 0014), sans tombstone. Révocation ≠
   suppression : la ligne `revoked` reste (trace `revokedAt`/`revokedBy`,
   source) ; l'emprunteur révoqué n'est jamais réactivé par le lien
   emprunteur, seulement par une nouvelle invitation.
7. **Notifications email (v1).** Quatre emails — nouvel emprunteur (`joined` →
   owners), nouvelle Demande d'emprunt (création `asked` emprunteur → owners),
   Invitation d'emprunteur (`invited`/`reactivated` → compte), Révocation
   d'accès emprunteur (→ emprunteur) — envoyés après le commit, destinataires
   figés dans la transaction (owners seuls en v1, dédoublonnés par email
   insensible à la casse), liés par `emailTemplates.getBaseUrl()` (repli
   bruyant, jamais le base URL à échec fermé des pages publiques), échec
   avalé sans rollback ; dry-run dev `ENKA_BORROWER_MAIL_DRY_RUN=1` distinct de
   `ENKA_CONTACT_MAIL_DRY_RUN`. Aucun throttling d'email en v1.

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

- Le jeton du Lien emprunteur est un secret par équipe, généré côté serveur
  (unique, 48 caractères alphanumériques) ; la rotation ou la désactivation
  n'affecte ni les emprunteurs existants, ni leurs Demandes d'emprunt ou
  Emprunts — seules les adhésions futures avec l'ancien lien sont refusées.
  L'ancien jeton ne résout plus rien (`invalid_token` / `link_disabled`).
- Un emprunteur n'a aucun accès aux événements, documents ni recettes ; il ne
  voit que les prêts portant son `borrowerUser` dans l'équipe et le catalogue
  disponible pour la période choisie, en projection minimale (sans `actorId`
  ni `entryId`).
- Les Demandes d'emprunt restent des `materiel_loan` de l'équipe : visibles
  sur les cartes de tableau de bord et la page des réservations via le sync
  existant, avec le badge « À confirmer », sans distinction visuelle.
- L'acceptation d'un prêt déposé par un emprunteur affiche le rappel du
  réglage `allowBorrowerReturn` (défaut désactivé) et où le changer (onglet
  Emprunteurs) : sans lui, seul un membre peut enregistrer le retour.
  L'emprunteur révoqué peut encore annuler ses prêts `accepted` jusqu'au jour
  de début inclus et déclarer un retour si le réglage l'autorise, mais pas
  rouvrir un accès ni déposer une nouvelle demande ; un écran « Accès retiré »
  et la section restreinte « Emprunts en cours » le guident, avec un renvoi
  vers la page publique de contact si elle existe.
- Un membre de l'équipe n'a jamais de ligne `team_borrowers` : retiré de
  l'équipe, il redevient visiteur et peut ré-adhérer ; promu depuis
  emprunteur, il conserve ses prêts existants, traités par le flux membre.
- Un échec d'envoi d'email est fail-open (log, pas de rollback ni de rejeu) ;
  aucun throttling d'email n'est posé en v1 — le plafond de 5 Demandes
  `asked` par couple et la désactivation du lien / la révocation bornent
  l'abus. Les owners sont toujours notifiés ; l'opt-in des autres membres est
  reporté.
- La suppression d'un compte supprime ses lignes `team_borrowers` et
  PocketBase nullifie `invitedBy`/`revokedBy` des autres lignes ; celle d'une
  équipe purge les deux collections. Aucun orphelin, aucune tombstone.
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
