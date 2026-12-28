# Flux métier PocketBase — stock, emprunts, partages, suppressions

Scope: les flux qui traversent plusieurs collections et les règles qui ne se
lisent pas dans le schéma seul — modèle de stock `materiel`, cycle de vie des
emprunts, flux `ingredients`, matériel de recette, version de recette et
dérivation du label, invitation RSVP, relations vs références faibles,
suppressions (compte,
matériel, tombstones `deletions`), pages publiques d'équipes, emprunteurs
d'équipe. Lire avant de toucher un de ces parcours.
Maintenance: mettre à jour quand un de ces flux change. Le schéma et les règles
restent dans [pocketbase_collections.md](pocketbase_collections.md), les avis et
l'historique dans [avis-et-notes.md](avis-et-notes.md).

## Le modèle de stock `materiel` : quantités, plus de statut

Le stock est purement quantitatif (décision
[ADR 0003](adr/0003-materiel-stock-model.md), migrations `1792805000` +
`1792900000`) :

- `quantity` = ce qui existe physiquement ; les **manquants** déclarés au
  retour d'emprunt le décrémentent définitivement (l'emprunt complété, dans
  son json `materiels`, reste le registre de la perte). Nullable traité
  comme 0 (conservateur).
- `repairQuantity` = compteur temporaire des exemplaires en réparation ;
  la disponibilité calculée côté client
  `quantity − enEmprunt − repairQuantity`, et sur période
  `quantity − empruntsChevauchants − repairQuantity`.
- **Le champ `status` (ok/lost/torepair) est supprimé** : c'était une
  dérivation d'affichage écrasée à chaque retour, jamais une donnée. Les
  gestes « remise en service » et « réforme » passent par `repairQuantity` ;
  l'état affiché (`displayState` : complete/partial/repair/depleted +
  loan/reserved) est dérivé à la lecture, jamais persisté.

**Journal différé.** La source de vérité des variations sera la collection
`materiel_stock_mouvement` : une variation datée, quantifiée et causée (achat,
perte, remise en service, réforme, correction), avec une relation optionnelle
vers `materiel_loan` pour retrouver le responsable d'une perte par `expand`.
`quantity` et `repairQuantity` en sont les projections maintenues à l'écriture.
Tant que le journal n'existe pas, les pertes restent reconstituables depuis les
emprunts complétés. Son backfill créera un mouvement d'initialisation par item,
sans reconstituer l'historique antérieur.

## Cycle de vie des emprunts : `expectedReturnDate`

`materiel_loan` porte trois dates aux rôles distincts :

- `endDate` : la **promesse** de retour ;
- `endDate` est aujourd'hui **nullable en base** : le formulaire l'exige à la
  création, mais une donnée importée ou éditée hors UI peut en être dépourvue.
  Un prêt `accepted` sans fin est traité comme une occupation ouverte
  (`unbounded`) ; la contrainte non-null côté PocketBase reste à poser.
- `expectedReturnDate` (date nullable, migration `1794400000`) : la
  **prévision** annoncée par l'emprunteur, strictement postérieure à `endDate`
  et au moins égale à la journée courante. Elle ne réécrit jamais la promesse ;
- `returnedAt` : le **fait**, posé au retour.

La phase affichée (`En attente`, `À venir`, `En cours`, `En retard`,
`Retourné`, `Annulée`) est dérivée côté client, jamais persistée. Le statut
**En retard** se lit sur `endDate` (la promesse) : une date annoncée future ne
le supprime pas, elle pilote la fin effective.
La **fin effective** qui pilote la disponibilité est la plus tardive entre
`endDate` et `expectedReturnDate` ; `returnedAt` libère le jour même, et un
prêt `accepted` échu sans retour ni annonce future bloque toutes les périodes
futures (`unbounded`). La règle vit dans
`svelte-app/src/lib/utils/loan-lifecycle.ts` et sert à la fois aux sélecteurs
de disponibilité et à la liste des réservations impactées.

Le champ est optionnel et rétrocompatible : les prêts existants restent
`null`, l'import le copie tel quel, aucune résolution d'id.

### Projection `event_materiel` (serveur unique)

Un prêt lié à un événement (`eventId`/`eventName`) est projeté dans
`event_materiel` (header de besoin + allocation par matériel) **exclusivement
côté serveur**, dans la transaction de l'écriture du prêt (hook de requête
membre, routes `borrower-loan-*`, `borrower-revoke`, `event-loan-reduce`,
cascades) — [ADR 0033](adr/0033-projection-serveur-event-materiel.md), règle
opérante :
[pocketbase_collections.md](pocketbase_collections.md) § Projection serveur
`event_materiel`.

- Statut d'allocation dérivé du prêt à chaque planification : `asked`/vide →
  `to_check` ; `accepted` → `confirmed` ; `completed`/`returned`/`archived` →
  `confirmed` conservé ; `canceled`/`refused` → lignes retirées ; jamais
  `to_find`.
- Retour : projection conservée `confirmed` (l'apport a eu lieu), quantités
  d'allocation à jour ; les déclarations `lost`/`broken` restent dans le JSON
  `materiels` du prêt.
- Refus/annulation et suppression d'un prêt : projection retirée ; changement
  d'événement A→B : lignes de A retirées, B projeté ; détachement (`eventId`
  vide) : retrait par `loanId`.
- Header auto-créé (porteur d'un `loanId`) supprimé dès qu'il n'a plus
  d'allocation ; encore référencé, conservé tel quel avec son `loanId`
  (marqueur d'auto-création) ; header manuel (`loanId` vide) jamais supprimé
  par le planificateur.
- Le client lit la projection (Dexie/SSE/delta), écrit les besoins manuels
  (`loanId` vide) ; sur les lignes de prêt, il ne crée/supprime plus de ligne
  et ne fixe ni `quantity` ni `status` d'allocation — gestes participants
  admis bornés : `who`/`where`/`notes`, `groupId` d'allocation (regroupement),
  `quantity` d'un header (besoin), suppression du header auto-créé devenu vide
  par le regroupement ; tolérance API par champ : voir la règle opérante
  `pocketbase_collections.md` § Projection serveur `event_materiel`.
- Suppression d'événement : `asked` (toute date) et `accepted` à venir →
  `canceled` avec tampon de clôture sans entrée `modifications` ; `accepted`
  commencé et terminaux conservés avec `eventId` vidé et snapshot `eventName`
  gardé ; `canceled`/`refused` inchangés. Suppression d'équipe : projections
  des prêts supprimés nettoyées pour les événements non passés seulement
  (`dateEnd` vide ou ≥ jour serveur UTC), les événements passés gardant la
  trace ; sans signal côté événement (ni notice ni notification) — la
  projection suit le prêt.

## Traçabilité des acteurs d'un prêt

Deux traces cohabitent sur `materiel_loan` (migration `1796910800`, hook
`materiel-loan-trace.pb.js` — détail schéma et forçages serveur dans
[pocketbase_collections.md](pocketbase_collections.md) § Collection
`materiel_loan` — traçabilité des acteurs) :

- **`completedAt`/`completedById`/`completedByName`** : le tampon de clôture,
  posé à toute transition vers un statut terminal (`completed` au retour,
  `canceled`, `refused` — seuls terminaux que le client produit ;
  `returned`/`archived` historiques tamponnés aussi côté serveur),
  **systématiquement, responsable inclus** : vide = inconnu ou historique
  (prêt clos avant la migration, jamais déduit), jamais « clos par le
  responsable » inféré. Une réouverture manuelle l'efface. `returnedAt`
  reste le fait du retour seul : quand le retour clôt le prêt, les deux
  portent le même instant ; un prêt annulé/refusé a un `completedAt` sans
  `returnedAt`.
- **`modifications`** : journal append-only des modifications par un acteur
  **différent de l'identité de référence** (`responsibleId`, sinon
  `borrowerUser`, sinon `createdBy` ; abstention si tout est absent) —
  entrées `{entryId, at, actorId, actorName, action}` sans détail de diff,
  `accepted` quand l'écriture ne porte que l'acceptation, sinon `amended`.
  Les transitions terminales n'y entrent pas : la clôture est portée par le
  tampon. Le client propose (`MaterielStore` : `stageLoanUpdate` en lot,
  branche mono de `updateLoan`) — `entryId` et `action` à titre indicatif :
  le serveur **dérive** l'action de la transition constatée (stocké vs
  soumis, hors `modifications`) et reconstruit l'entrée depuis la session,
  au plus une par requête, aucune sans changement métier, rejeu dédoublonné
  par `entryId`. Garantie honnête : append-only **et atomique sous
  concurrence** (lecture-fusion-écriture dans la transaction du hook) pour
  les clients `users` via l'API — prouvé par la sonde versionnée
  `scripts_dev/probe-materiel-loan-trace-race.ts`. Le save interne (la route
  de réduction pose elle-même `event_reduced`) et le superuser restent hors
  hook de requête : aucune trace forcée n'y est garantie.

**Prêt vidé, modifiable conservé.** Vider la liste de matériels retire la
projection `event_materiel` (par le planificateur serveur, ADR 0033) mais ne
supprime ni ne clôture le prêt : il reste un dossier éditable selon sa phase
(le retrait de ligne depuis l'événement passe par le même journal). Un prêt
vide dont la date de retour est passée reste donc en sustentation indéfinie —
son annulation automatique est un finding tracker ouvert, pas un comportement
actuel.

**Cascade du 0 (modale des besoins).** Remettre un besoin à 0 supprime le
besoin et ses apports à l'enregistrement, après confirmation détaillée —
jamais en annulant les prêts : mes réservations ramenées à 0 vident leur
prêt sans changer son statut (modifiable conservé, ci-dessus) ; les
réservations étrangères sont réduites à 0 par la route
`event-loan-reduce` (participant de l'événement, baisse seule — voir
[pocketbase_collections.md](pocketbase_collections.md) § Route
`event-loan-reduce`), groupée par prêt et séquentielle ; les apports
manuels partent avec le header. L'ordre de `persist` est strict : besoins
hors suppressions, amendements de mes prêts, appels route, puis — après
relecture fraîche des apports restants — suppression du header (un apport
de prêt survivant, course ou refus route, conserve le header et le
signale). Baisser le besoin sans aller à 0 reste libre, y compris sous les
apports étrangers : seul le plancher résiduel de **mes prêts figés**
(non éditables) borne la saisie, nommé par team dans la ligne.

L'affichage reste volontairement mince : ligne « Modifié aussi par … » (noms
tiers uniques du journal, référence exclue) dans le dossier et sur la carte,
et « clos par {nom} le {date} » dans les alertes retour/annulation du
dossier quand le tampon porte un nom — sinon la date seule, quand elle
existe.

## Emprunteurs d'équipe — lien, demandes, révocation

Schéma, règles et routes : [`pocketbase_collections.md`](pocketbase_collections.md)
§ Collections `team_borrowers` et `team_borrower_settings` — hors sync,
emprunteurs d'équipe, § Collection `materiel_loan` — traçabilité des acteurs
(§ Règles API durcies et création par un Emprunteur d'équipe), et
§ Routes emprunteur et gestion des emprunteurs. Arbitrage :
[ADR 0029](adr/0029-emprunteurs-equipe-hors-sync.md) ; côté app :
`svelte-app.md` § Espace emprunteur d'équipe. Le rôle **Emprunteur d'équipe**
est un compte `users` **hors équipe** rattaché par une ligne `team_borrowers`
(active ou révoquée) ; un membre de l'équipe peut emprunter de fait, sans
ligne (glossaire).

### Adhésion par le Lien emprunteur

- Le **Lien emprunteur** est une URL à jeton secret par équipe
  (`/emprunter/:teamId?token=…`), imprimable en QR ; le jeton résout la ligne
  `team_borrower_settings` puis l'équipe et **fait foi** : `borrower-join`
  renvoie 200 `{result, teamId?, teamName?}` avec `teamId`/`teamName` dès que
  le jeton résout une équipe.
- Issues : `invalid_token` (jeton inconnu ou ne résolvant rien : **sans**
  `teamId`/`teamName`), `link_disabled` (lien désactivé, aucune écriture),
  `already_member` (appelant membre/owner, aucune ligne), `revoked` (ligne
  révoquée : **aucune réactivation par le lien** — la révocation reste non
  contournable par un QR imprimé), `already_borrower` (ligne active,
  idempotent), `joined` (création `active`, `source: "link"`). Seul `joined`
  écrit et notifie les responsables (« nouvel emprunteur »).
- Visiteur **non authentifié** : la page `/emprunter/:teamId` ouvre la modale
  d'authentification (connexion ou création de compte) après avoir mémorisé le
  jeton dans `sessionStorage` ; l'adhésion reprend après connexion (le lien
  n'est pas perdu en route). Un visiteur authentifié **sans ligne** (y compris
  invité d'un événement ou compte extérieur) tombe sur `none` (aucun accès, le
  nom de l'équipe n'est pas dévoilé) ; s'il ouvre un lien désactivé ou un
  jeton inconnu, il voit un écran explicite : l'équipe gère alors les
  emprunteurs par invitation. Un membre voit un renvoi vers son espace équipe.
- Effet des réglages : `ensure` (ouverture de l'onglet Emprunteurs ou de la
  modale du Lien emprunteur) crée la ligne avec `linkEnabled: true`,
  `allowBorrowerReturn: false` et un jeton 48 alphanumérique ; désactiver le
  lien ou régénérer le jeton n'affecte ni les emprunteurs existants, ni leurs
  Demandes d'emprunt, ni leurs Emprunts — seules les adhésions futures avec
  l'ancien lien sont refusées.

### Invitation d'emprunteur (responsable)

- `POST /api/enka/borrower-invite` (`{teamId, emails}`) : owner seulement ;
  **comptes existants seulement** (v1) ; les emails sont normalisés et
  dédoublonnés (≤ 20), chaque compte est résolu côté serveur par email (la
  `listRule` de `users` interdit la recherche client). `results` =
  `[{email, result}]` : `not_found` (aucune écriture — hors v1, aucune
  invitation en attente), `already_member`, `already_borrower`, `reactivated`
  (ligne révoquée → active, `revokedAt`/`revokedBy` vidés,
  `source: "invitation"`, `invitedBy: owner`), `invited` (création). Les
  issues
  `invited` et `reactivated` envoient un email au compte concerné.
- Un emprunteur **révoqué** se réactive par une nouvelle invitation d'un
  responsable (jamais par le lien). Un emprunteur peut exister sans ligne
  `team_borrower_settings` : son Espace emprunteur applique les défauts
  (`allowBorrowerReturn: false`).

### Demande d'emprunt (cycle et fenêtres)

- **Dépôt** : un emprunteur actif crée une **Demande d'emprunt** par
  l'endpoint collection `materiel_loan` (`status: "asked"`), avec un `eventId`
  facultatif ; le hook `onRecordCreateRequest` (`borrower-loan-create.pb.js`)
  est l'autorité : emprunteur actif de l'équipe (403 « Accès emprunteur
  requis. » sinon), champs d'identité forcés, `eventId` accepté si l'événement
  existe, n'est ni `canceled`/`archive` ni passé au jour serveur UTC et que
  l'appelant en est participant (créateur, `guestUsers`, membre d'une équipe
  liée — `lib/event-participant.js`), `eventName` forcé serveur depuis le
  record `events`, validation des dates/items/quantités/stock/notes et plafond
  de 5 Demandes `asked` simultanées par couple, projection `event_materiel`
  planifiée dans la même transaction (voir `pocketbase_collections.md`).
- **Lecture** : `borrower-space` projette l'état de l'Espace emprunteur —
  statut `active` (tous ses prêts de l'équipe, tous statuts, y compris prêts
  historiques d'un ancien membre), `revoked` (**seulement** les `accepted`
  dans la section « Emprunts en cours »), `member`, `none` (aucune fuite du
  nom de l'équipe). La projection des prêts porte `eventId`/`eventName`
  (chaînes vides si absent) et reste minimale (sans `actorId`/`entryId`) ; pour
  `active` seulement, `events` expose `{id, name, dateStart, dateEnd}` des
  événements où l'appelant est participant, non `canceled`/`archive`, non
  passés (`dateEnd` absent ou ≥ jour client résolu) ; la disponibilité sur
  période du catalogue (`active`, dates valides) suit la formule et les
  fenêtres bloquantes de l'UI membre et ne renvoie que `available > 0`.
- **Lien emprunteur → événement (prédicat participant)** : une Demande
  d'emprunt peut porter un `eventId` si l'emprunteur est participant de
  l'événement (créateur, `guestUsers`, membre d'une équipe liée) ; événement
  existant, non `canceled`/`archive`, non passé (jour serveur UTC à la
  création, jour client résolu à l'édition) ; `eventName` toujours forcé côté
  serveur. Le sélecteur de l'Espace emprunteur lit `space.events` (aucune
  lecture Dexie des événements) et l'emprunteur n'a aucun autre accès aux
  événements, documents ni recettes. Le prêt lié est projeté dans
  `event_materiel` par le serveur (ADRs 0033 et 0029 amendé).
- **Édition** (`borrower-loan-update`) : emprunteur **actif** seulement, ligne
  `team_borrowers` résolue par `(loan.ownerId, auth)` (multi-équipes) ; fenêtres
  alignées sur la politique membre et restreintes à `asked` + `accepted`
  avant/au jour de début (`asked` : dates, matériels, note ; `accepted` avant
  le jour de début : idem ; `accepted` le jour de début : `endDate` et
  `materiels` seuls ; après le jour de début ou terminal : aucun champ
  éditable par l'emprunteur). `entryId` requis, journal `amended` fusionné,
  nom d'item écrasé par le catalogue courant ; `eventId` accepté (chaîne
  vide/`null` = détachement) seulement si `policy.canEditEvent`
  (`reservationEditable`) et lien validé sous prédicat participant (un
  `eventId` inchangé n'est jamais revalidé) ; `eventName` forcé serveur ;
  projection retirée pour l'ancien événement puis écrite pour le nouveau par
  le planificateur dans la transaction. La disponibilité sur période reste une
  garde d'interface indicative, jamais un contrôle serveur (ni à la création
  ni à l'édition) : l'édition borne et revalide les items sur la période
  effective du prêt (prêt édité exclu via `excludeLoanId` de `borrower-space`),
  refuse localement un dépassement quand `materiels` ou les dates partent, ne
  bloque jamais `notes`/`eventId` seuls — règle opérante :
  `pocketbase_collections.md` § Routes emprunteur et gestion des emprunteurs.
- **Annulation** (`borrower-loan-cancel`) : actif → `asked` ou `accepted`
  **jusqu'au jour de début inclus** ; révoqué → `accepted` seul, même fenêtre ;
  statut `canceled`, tampon de clôture et entrée `amended` (acteur de
  session), projection retirée par le planificateur. Idempotence par état
  attendu : `entryId` déjà journalisé avec un prêt `canceled` → 200 no-op ;
  dans un autre état → 400 ; prêt terminal sans `entryId` → 400 « Prêt déjà
  clos. ».
- **Retour** (`borrower-loan-return`) : uniquement si le réglage de l'équipe
  `allowBorrowerReturn` est actif (défaut **faux** ; sinon 403 « Réglage de
  retour emprunteur désactivé pour cette équipe. ») et sur un prêt `accepted`
  lui appartenant, emprunteur actif **ou révoqué**. Déclaration item par item
  (`lostQuantity`/`brokenQuantity` omis valant 0, entiers ≥ 0, somme ≤
  quantité prêtée, chaque item du prêt présent une fois exactement), note ≤
  500. Transaction : stock frais relu, `lostQuantity > stock frais` → refus
  400 « Déclaration supérieure au stock pour <matériel>. » ; sinon
  `quantity −= lostQuantity` et `repairQuantity += brokenQuantity`, prêt
  `completed` (`returnedAt`, tampon de clôture, `returnNotes`, `materiels`
  avec déclarations, journal `amended`), projection conservée `confirmed` par
  le planificateur (quantités d'allocation à jour) ; les déclarations
  `lost`/`broken` restent portées par le prêt. Idempotence `entryId` + prêt
  `completed` → 200 no-op **sans écriture de stock** (un rejeu ne décrémente
  jamais deux fois).

### Révocation d'accès emprunteur et clôture

- `POST /api/enka/borrower-revoke` (`{borrowerId}`, owner de l'équipe de la
  ligne) : la ligne reste et passe `revoked` (`revokedAt`, `revokedBy`,
  source conservée) — **révocation ≠ suppression** ; l'historique des prêts
  est conservé. Dans la même transaction, tous les prêts `asked` du couple
  (`ownerId`, `borrowerUser`) passent `canceled` avec tampon de clôture et une
  entrée `amended` portant un `entryId` généré côté serveur (sans collision
  avec le journal stocké, acteur = owner), leurs projections `event_materiel`
  sont retirées par le planificateur ; les prêts `accepted` restent
  intacts. Ligne déjà révoquée → 200 idempotent sans nouvelle écriture ni
  email ; l'emprunteur révoqué est prévenu par email (« accès retiré »).
- L'emprunteur **révoqué** voit « Accès retiré » et une section restreinte
  « Emprunts en cours » (ses seuls prêts `accepted` renvoyés par la route) :
  il peut encore annuler un prêt `accepted` jusqu'au jour de début inclus et
  déclarer un retour si le réglage l'autorise — de quoi clore ce qui reste en
  cours sans nouveau catalogue ni nouvelle demande. Il peut être renvoyé vers
  la page publique de l'équipe (`/cantines/{slug}`, section « Nous
  contacter ») si une page `team_pages` publiée avec formulaire de contact
  existe (`contactUrl`).

### Protections, suppression et notifications (v1)

- **Invariant membre ≠ emprunteur à ligne** : aucune ligne `team_borrowers`
  n'existe pour un membre actuel de l'équipe (jointure/invitation
  `already_member`, hook modèle sur `team_borrowers`, suppression par le hook
  modèle `teams` des lignes des membres nouvellement ajoutés). Un membre
  retiré de l'équipe redevient visiteur (peut ré-adhérer par lien ou
  invitation) ; les prêts existants d'un emprunteur promu membre ne sont pas
  modifiés — une demande `asked` en cours reste une réservation traitée par le
  flux membre.
- **Suppression de compte** : les gardes existantes restent (un prêt
  `asked`/`accepted` ouvert dont `responsibleId` ou `borrowerUser` porte le
  compte → refus 400) ; sinon, en plus des cascades existantes, les lignes
  `team_borrowers` du compte sont supprimées et PocketBase nullifie
  `invitedBy`/`revokedBy` des lignes d'autres comptes (relations `users` sans
  cascade — ADR 0014). Aucune tombstone (collections hors sync).
- **Suppression d'équipe** : l'équipe supprimée purge ses `team_borrowers` et
  son `team_borrower_settings` (cascade `cascade-delete-teams.pb.js`,
  fail-closed), en plus des prêts déjà supprimés par la cascade existante —
  aucun orphelin.
- **Notifications email (v1)** : les **responsables (owners) sont les seuls
  notifiés** des arrivées et des nouvelles Demandes d'emprunt ; l'opt-in des
  autres membres est reporté (hors v1). Quatre emails : nouvel emprunteur
  (`joined` → owners), nouvelle Demande d'emprunt (création `asked` par
  l'emprunteur → owners), Invitation d'emprunteur (`invited`/`reactivated` →
  compte concerné), Révocation d'accès emprunteur (→ emprunteur). Envoi
  **après le commit** (destinataires figés dans la transaction ; un rollback
  n'envoie rien ; un échec ou un destinataire supprimé est avalé et logué,
  sans rollback ni rejeu), fail-open, `baseUrl` par `emailTemplates.getBaseUrl()`
  (repli bruyant), liens absolus exacts dans `pocketbase_collections.md`
  § Routes emprunteur et gestion des emprunteurs ; dry-run dev
  `ENKA_BORROWER_MAIL_DRY_RUN=1`. Aucun
  throttling d'email en v1 (risque résiduel borné par le plafond de 5 Demandes
  `asked` et la désactivation du lien / la révocation).

## Le flux `ingredients.ref` ↔ `recipes.ingredients` ↔ `products.ingredientRef`

Le chaînage catalogue → recettes → produits ne passe par **aucune relation
PB** : c'est une clé métier (`ref`, court uuid hérité de Hugo, unique
index, ≠ `id` PB) recopiée de collection en collection.

```
ingredients (catalogue, ref = clé métier stable)
    │  copie dénormalisée à l'édition de la recette
    ▼
recipes.ingredients (json) = snapshots {ref, name, type, allergens, pF, pS, quantités}
    │  dérivation côté client (productEnrichment.ts)
    ▼
products.ingredientRef = ref agrégée + productName (snapshot au calcul)
    (produits ajoutés à la main : ingredientRef vide)
```

### Ce qui est design assumé (à préserver)

- **Snapshot embarqué dans la recette** : une version (`rootRecipeId`)
  doit garder ses ingrédients _tels qu'à la création_ — une relation
  vivante vers le catalogue casserait l'immuabilité des versions.
- **Tout-JSON = offline-first** : Dexie/`bridgeToMap` n'a pas de join ;
  le calcul des besoins (`productEnrichment.ts`) marche hors-ligne sans
  résolution multi-collections.
- **`ref` ≠ `id`** : clé métier stable qui survit aux re-imports ; les
  mappings utilisent `ref || id` en fallback (cf. `recipes.types.ts`).

### Ce que ce choix coûte (invariants non appliqués)

- **Pas d'intégrité référentielle** : une recette peut porter un `ref`
  orphelin (le delete d'ingrédient est ouvert à tout authentifié) ;
  le code compense par des fallbacks silencieux.
- **Refactoriser le catalogue = migration de données** : fusionner deux
  ingrédients (« jus de citron » / « citron (jus) ») oblige à réécrire
  le snapshot dans **chaque recette porteuse** + `products.ingredientRef`
  — il n'y a pas de pointeur à rediriger. C'est le prix de l'immuabilité
  des versions ; toute opération admin de dédup catalogue devra être un
  script de réécriture (avec gestion des collisions de noms).
- **`pF`/`pS` en triple exemplaire** (catalogue, snapshot, produit) :
  trois sources à maintenir synchronisées à la main.
- **Produits manuels non distingués** : `ingredientRef` vide sert de
  marqueur implicite « hors recette ». Une évolution propre serait un
  champ `origin: "recipe" | "manual"` — à considérer avant toute
  normalisation du lien produits↔ingrédients.
- **Collision d'ids** (distincte du merge, voir ci-dessous) : deux refs
  différentes portant le même nom convergent vers le même id dérivé
  (slug + eventId) ; `productEnrichment` fusionne avec un warn.

### products (merge) — feature métier, pas palliatif

`isMerged`, `mergedFrom`, `mergedInto`, `mergeDate`, `mergeReason`,
`previousNames`, `isSynced`, `totalNeededOverride` : la fusion de
produits est un **choix éclairé du cuisinier de l'event** — considérer
deux ingrédients distincts (« huile végétale » / « huile de tournesol »)
comme une seule ligne de course, **sans modifier les recettes**. Elle
vit uniquement sur products/purchases (index unique
`(eventId, productName)` en garde-fou). Ne pas la confondre avec la
déduplication du catalogue, qui est une autre opération (cf. ci-dessus).

- **recipes (versions/permissions)** : `rootRecipeId` (arbre de versions,
  détection de cycle côté client), `permissionWrite` (relation partage
  d'écriture, reflétée dans la règle update), `versionLabel`, `draft`,
  `eventIds` (consentement de partage par event, relation traversée par la
  règle — ADR 0010 ; non requise, la suppression d'un event nettoie le champ),
  `forkReason`/`forkSubReasons` (raison et sous-raisons structurées du fork —
  ADR 0017).
- **share_links** : `maxUses`/`useCount` uniquement consommés par le hook
  JSVM [join-event.pb.js](../pocketbase/pb_hooks/join-event.pb.js)
  (race read-modify-save assumée, débordement d'une unité possible) ;
  expiresAt vérifié côté hook, pas dans les règles.
- **Hooks JSVM actifs** : la liste de référence est le tableau de
  § [Hooks et routes serveur](#hooks-et-routes-serveur) — elle évolue et n'est pas dupliquée ici. Les cascades delete de `share_links`
  (`cascade-delete-event`, `cascade-delete-teams`) sont la raison du composite
  `(target_id, link_type)`.

## Matériel de recette — `recipes.materiel` en `{ ref, name }[]`

`recipes.materiel` est un champ JSON (aucun changement de schéma) portant un
tableau de `{ ref, name }` (type `RecipeMaterielRef`,
`svelte-app/src/lib/types/recipe-materiel.types.ts`). `ref` est un slug du
catalogue (`MATERIEL_CATALOG`), un slug de besoin générique
(`MATERIEL_GENERIC_NEEDS`) ou `""` pour une saisie libre hors catalogue ;
`name` est l'instantané de repli.

- **Affichage** : le nom affiché résout le **nom courant** de la source quand
  `ref` correspond (un renommage du catalogue se propage), sinon `name`.
  Toutes les surfaces de lecture passent par
  `svelte-app/src/lib/utils/recipe-materiel.ts` (`parseRecipeMateriel`,
  `recipeMaterielDisplayName`, `recipeMaterielDisplayItems`) — fiche, carte,
  détail d'événement, versions, fork, normalisation à la sauvegarde. La clé
  de liste est `ref:<slug>` si rattaché, sinon le nom normalisé.
- **Rattachement d'une saisie libre** : exact par nom normalisé ou alias
  (`resolveMaterielByNameExact`, catalogue puis génériques), sinon `ref: ""` ;
  aucune inférence floue.
- **Sélecteur** : `RecipeMaterielSelect` (multi-chips) sur
  `searchMaterielCatalog(..., { context: "need", genericNeeds })` ; l'action
  libre « Ajouter “X” » n'apparaît que hors correspondance exacte (nom
  normalisé ou alias) et ajoute alors `{ ref: "", name }` — une correspondance
  exacte se choisit dans les suggestions (Entrée l'ajoute), sans liste locale
  persistée (`custom-materiel` et `CreateMaterielModal` retirés).
- **Aide à la saisie au save (heuristique non bloquante)** :
  `svelte-app/src/lib/recipes/recipe-materiel-hints.ts` scanne
  `preparation`/`preparation24h` (foldées phrase par phrase) et les
  `categories` quand `cuisson === true` avec le dictionnaire TS curaté
  `svelte-app/src/lib/constants/materiel-text-hints.ts` (séparé des `aliases`
  du catalogue, cibles = mains ou besoins génériques). Les groupes dont au
  moins une cible est déjà couverte par `materiel`
  (`recipeMaterielCoversTarget` : main ↔ variante, générique ↔ famille, saisie
  libre résolue par nom/alias exact) sont omis. Au save (édition et création),
  la modale `RecipeMaterielHintsModal` propose les cibles restantes, cases
  **décochées** par défaut ; « Valider » sans case sauvegarde sans ajout,
  « Retour au formulaire »/croix/Échap abandonne l'enregistrement. Limites
  assumées : pas de négations, libellés de catégorie créés hors dictionnaire
  non couverts, aucune mémoire des ignorés (la modale revient à chaque édition
  tant que le texte déclenche).
- **Pas de compatibilité legacy `string[]`** : la conversion est portée par
  l'étape de migration `2g` (`scripts_dev/normalize-recipe-materiel.ts`, table
  de mapping déclarative), rejouée avant la mise en service (déploiement) ;
  les snapshots `recipe_revisions` ne sont pas convertis.

Arbitrage : [ADR 0025](adr/0025-materiel-recette-format-ref-name.md).

## Version de recette — dérivation du `versionLabel`

Un fork — d'event ou duplication classique — pose trois métadonnées :
`forkReason` (`corriger`|`adapter`), `forkSubReasons` (select multiple, valeurs
disjointes par raison : orientations `economique`|`simple`|`gourmande`, motifs
`quantites`|`temps`|`etape`|`autre`) et `versionLabel`, **dérivé des choix à la
création** puis modifiable à l'édition. `forkReason`/`forkSubReasons` restent la
source de vérité durable ; le label n'est qu'un affichage dérivé (ADR 0017).

Dérivation : `svelte-app/src/lib/recipes/recipe-version-derive.ts` — le
dictionnaire valeur → fragment vit dans ce module, source unique.

| Choix | Fragment de label |
| --- | --- |
| raison `corriger` | `corrigée` — les motifs n'entrent jamais dans le label |
| orientation cochée | `économique`, `simple`, `gourmande` |
| aucune orientation cochée | `variante` |

- **Priorités** : orientation > `variante` ; entre plusieurs orientations,
  l'ordre du dictionnaire tranche — le label ne dépend pas de l'ordre des clics.
- **Delta seulement** : seules les cases cochées comptent, et les motifs de
  correction n'entrent jamais dans le label. **Arbitrage du 18-11** : la modale
  ne porte plus de case régime ni de case saison — le régime est dérivé des
  ingrédients par la validation (un pré-remplissage ne survit pas à la première
  sauvegarde), la saison s'édite dans la fiche. Le fork conserve régime et
  saison de la source tels quels. Les anciens fragments « végétarienne »,
  « d'été »… restent atteignables par renommage manuel du label, qui demeure
  éditable.
- **Unicité** : même titre + même label (casse et espaces de bord ignorés) →
  suffixe `-2`, `-3`… (`uniquifyVersionLabel` dans `recipe-version-label.ts`,
  source unique du suffixage). L'unicité est calculée côté client : deux
  créations concurrentes du même label ne sont pas arbitrées par le serveur.
  Une collision de titre seul (les deux recettes sans libellé) s'affiche sur le
  champ titre ; une collision de couple (titre, libellé) s'affiche sur le champ
  du libellé.
- **Édition** : un champ unique porte le libellé, y compris pour les labels
  historiques (`v2 - Camille`, `v1-ev-…`) — le rang n'est plus interprété ni
  recomposé. Le champ reste affiché dès que la recette est une version
  (`rootRecipeId` posé hors racine, ou libellé présent) : le vider ne le
  démonte pas. Une version sans libellé est refusée par la validation
  (`isRecipeVersion`, source unique du prédicat).
- **Accents et pas de préfixe `v{n}`** pour les nouveaux labels : aucune route,
  URL ni slug ne dérive du label. Les labels existants (`v2 - Camille`,
  `v1-ev-…`) s'affichent et s'éditent tels quels, sans migration.

Affichage : seules les orientations portent un **badge de version** — jamais la
raison (`corriger` se lit dans le label « corrigée »), jamais régime ni saison
(portés par les badges standard de la fiche). Une orientation
déjà présente dans le `versionLabel` n'est pas répétée ; le helper
`deriveOrientationBadges` en est la source unique. La fiche originale signale
d'une ligne discontinue « Une correction a été proposée — voir » la première
variante `forkReason = corriger` du groupe (boucle qualité pull, V1).

Identité visible : dans les surfaces d'événement et produits, une recette
s'affiche `titre — libellé` — séparateur canonique
`RECIPE_DISPLAY_NAME_SEPARATOR` (tiret cadratin espacé, choisi parce que les
labels historiques contiennent déjà ` - `), composé par la source unique
`recipeDisplayName` (`recipe-version-label.ts`) ; les surfaces de la
convention ne recomposent pas la chaîne — seule la liste des variantes de
`ForkReasonModal`, préexistante et hors convention, reçoit titre et libellé
séparément. Quand la place manque, le titre prime : le libellé est
la partie sacrifiée, le nom accessible et les infobulles portent l'identité
complète. Le poster imprimé reste au titre seul (surface stylée à nom
éditable). Côté produits, le nom est composé à l'enrichissement —
`processMeal` pose `recipeDisplayName(recette)` dans `RecipeOccurrence.r`
et les surfaces produits lisent `r` tel quel — puis persisté dans la table
locale `productNeeds` : les rows déjà en cache gardent l'ancien nom jusqu'au
prochain recalcul naturel (staleness acceptée, aucune invalidation forcée).
L'identité visible est cherchable : la recherche fuzzy du catalogue, du
sélecteur d'événement (`searchRecipes`) et des produits (cache des besoins)
indexe le libellé au même titre que le titre. Le classement suit le meilleur
score fuzzy inter-champs, sans pondération par champ ; le catalogue conserve
son ordre de liste, l'appartenance aux résultats seule compte.

## Diff d'ingrédients entre variantes

Chaque ligne de variantes (`RecipeVariants.svelte`, monté sur la fiche et la
page d'édition) porte un résumé du diff d'ingrédients avec la fiche en cours :
badges directionnels (`+N` en plus, `-N` en moins, `N quantité(s) en
hausse/baisse`) ou « ingrédients identiques ». Les variantes sont **dépliées
par défaut** ; le header porte la bascule « Tout replier / Tout déplier », le
clic sur la ligne dé/replie la variante (indépendamment des autres) et
l'ouverture de la fiche passe par un bouton dédié ; la ligne affiche les
régimes en icônes seules (`RecipeRegimeBadges iconOnly`, toujours affichés —
KISS). Le détail déplié liste les trois zones en flex-wrap et annonce la base
de comparaison (« pour N couverts »). Le domaine est pur et centralisé dans
`svelte-app/src/lib/recipes/recipe-diff.ts`, source unique des règles :

- **Base commune** : chaque côté est ramené aux couverts de la fiche en cours
  (`plate` de la variante → `plate` de la fiche) ; le verdict est l'égalité des
  valeurs arrondies (`QuantityFormatter`) — si les deux fiches afficheraient le
  même chiffre, l'ingrédient est identique. Les verdicts sont indépendants des
  couverts affichés ailleurs : le spinner de la fiche ne recale pas le diff.
- **Appariement** : par `ref` d'ingrédient, avec repli sur le nom normalisé
  (trim + lowercase) quand la ref manque ; les doublons d'un même ingrédient
  sont sommés par unité avant comparaison.
- **Rendu et couleurs directionnelles** (vert = plus, orange = moins, rouge =
  disparu, neutre = non chiffrable) : valeur de la variante puis écart signé
  (« Beurre : 80 gr. (+30 gr.) », badge success) quand les unités relèvent
  d'une même famille (gr./kg, ml/l.), l'écart étant exprimé dans l'unité
  d'affichage de la variante ; en baisse, badge warning (« Farine : 200 gr.
  (-100 gr.) ») ; flèche neutre (« 50 gr. → 3 c.à.s ») pour des unités de
  familles différentes à même ingrédient. « au goût » des deux côtés se
  compare sur la présence seule.
- **Données** : détails (ingrédients + `plate`) chargés en masse après la liste
  (`getRecipesByUuidsBulk`, cache store) ; échec ou absence → dégradation
  silencieuse en liste sans diff, la liste et la navigation ne sont jamais
  bloquées.

### Topologie de groupe et footer des cartes

La topologie d'un groupe est un domaine pur : `recipe-variant-group.ts`
(`collectVariantGroup`, port du parcours historique du store) — remontée à la
racine via `rootRecipeId`, puis collecte des **enfants directs** de la racine
(une chaîne de variante de variante n'agrège pas le niveau 2, comportement
historique conservé). `RecipesStore.getVariantGroup` délègue et applique la
visibilité : **un visiteur ne voit pas les variantes en brouillon**, même
prédicat que la liste (`isVisibleToViewer`, `recipeUtils.ts`) ; la racine,
ancrage du groupe, n'est jamais filtrée.

Dans le catalogue (`RecipesListPage`), chaque `RecipeCard` porte un **footer
pleine largeur** (`bg-base-300/90`, collé au bord bas de la carte) : nombre de
variantes + `versionLabel` et badges d'orientation de chacune, lus en synchrone
dans l'index (`summarizeVariantGroup`, sans fetch). Le clic déplie un panneau
embarqué sous la carte (`RecipeVariants embedded` — sans chrome de carte, ni
titre ni bascule globale : les lignes sont dépliées par défaut et le repli de
la zone entière passe par le footer de la carte), monté paresseusement au
premier dépliage puis
conservé. La carte elle-même est un **lien étiré** : le `<a>` est un overlay
`absolute` au-dessus du contenu statique, le footer et le panneau passent au-
dessus (`z-10`), les titres flottants desktop sont `pointer-events-none` — plus
de `<a>` englobant (HTML invalide pour des contrôles imbriqués). Le footer et
le panneau ne rendent que si le groupe compte des variantes visibles.

Dans l'onglet Recettes d'un event, `EventRecipeCard` porte un footer **non
repliable** de même peau (`bg-base-300/90`, filet `border-line`, coins bas) :
auteur (« de … », accent quand la recette est celle de l'utilisateur),
dernière modification relative (`<time datetime>`), décompte des variantes lu
dans le même index — le clic ouvre `RecipeVariants` dans un drawer right monté
par la page —, accès à la fiche (`?event=` conservé), export Markdown de
l'occurrence (couverts du repas et ingrédients ajustés) et action
Modifier/Créer une version. À partir de `sm`, ces actions tiennent en barre
plate (libellés visibles, accès fiche icon-only) ; sous `sm`, elles se replient
dans un `ActionMenu` « Plus d'actions » où chaque entrée porte son libellé
(variantes, Ouvrir la fiche, Exporter en Markdown, Modifier/Créer une version,
Ajuster les ingrédients) et referme le menu avant d'agir. Ce footer est
`print:hidden` : l'impression ne garde que le contenu de la recette. Le même
sérialiseur d'occurrence alimente l'export Markdown global de l'onglet
Recettes (`EventRecipesPage`), groupé par repas, sur le même périmètre filtré
que l'impression.

## Ajustements d'ingrédients d'un repas : occurrence, pas recette

Une recette du menu d'un repas peut être ajustée pour ce repas sans toucher à
la recette source : les ajustements vivent dans le JSON libre `meals` de
l'event, sur l'occurrence — `meals[<meal>].recipes[<recipe>].adjustments?` —,
donc sans collection ni migration. L'écriture passe par
`EventsStore.setMealRecipeAdjustments` (lecture fraîche Dexie, verrou d'édition,
RMW immuable de `meals`, puis `updateEvent`) ; une liste vide ou absente efface
le champ.

- **Forme** : union discriminée sur `mode` — `substituted` porte
  `replacement: RecipeIngredient` (snapshot complet), `omitted` n'en porte pas ;
  `note` libre commune. Contrat : `svelte-app/src/lib/types/events.d.ts`.
- **Appariement** : clé = `ref` de ligne trimée, jamais le nom. Une ref vide
  n'est pas ajustable ; un ajustement sans ligne correspondante est **orphelin**
  (signalé, inerte au calcul, rétablissable). Plusieurs lignes de même ref sont
  ajustées ensemble ; dernier ajustement d'une ref gagne.
- **Projection unique** : `applyMealIngredientAdjustments`
  (`svelte-app/src/lib/recipes/meal-adjustments.ts`) rend les lignes
  `effective` et les `orphaned` ; la carte de l'event, l'impression et le
  calcul des besoins courses passent tous par là. Le bandeau et le badge
  d'ajustements actifs ne comptent pas les orphelins.
- **Quantités** : le snapshot garde le référentiel de la recette
  (`originalQuantity`/`originalUnit` hérités de la ligne d'origine) et sa mesure
  normalisée recalculée par `normalizeIngredientQuantity`
  (`svelte-app/src/lib/recipes/ingredient-normalization.ts`). L'arrondi de
  stockage est à trois décimales (`applyStorageRounding`,
  `svelte-app/src/lib/utils/QuantityFormatter.ts`) — distinct de l'arrondi
  d'affichage, qui casserait l'aller-retour saisie → réaffichage. Le drawer
  (`MealIngredientAdjustDrawer`) saisit la **quantité du repas** (base ×
  facteur de couverts) et convertit au commit (`toBaseQuantity` /
  `toDisplayedQuantity`) : la valeur stockée reste scalable comme les autres
  lignes si les couverts changent. `au goût` n'est ni chiffré ni scalé.
- **Fraîcheur des besoins** : le hash `meals` du dernier calcul est persisté en
  `recipeData` (clé `meals-hash:<eventId>`) à chaque calcul réussi, et comparé
  à l'initialisation de `ProductsStore` — un ajustement écrit hors session
  produits déclenche donc le recalcul des besoins.
- **Fusion de produits : couche lecture seule sur la carte.** La fusion de la
  liste de courses (`mergedInto` sur le produit source) ne réécrit jamais les
  recettes ni `meals` : les besoins sont déjà fusionnés au niveau produit, et
  la carte recette signale seulement, sous les ingrédients, qu'une ligne est
  « remplacée aux courses » par la cible (mention imprimée, ligne surlignée
  en bleu info — distinct du surlignage warning des substitués manuels).
  Cette mention est dérivée des records bruts `db.products` de l'event en
  cache local. `EventLayout` prime ce cache en lecture seule dès que l'event
  est matérialisé (`primeEventProducts`, ADR 0023 — propriété du scope produits)
  : la page produits reste seule propriétaire de l'initialisation (dates,
  besoins, verdict, SSE), et le prime n'attend aucun rendu. La mention peut
  donc manquer le temps de la passe, mais ne manque plus durablement par cache
  froid. Une ligne déjà ajustée à la main pour le repas ne reçoit pas la
  mention — l'ajustement manuel prime.

  Règle opérante du prime : les appels concurrents pour un même event partagent
  une `Map` de promesses en vol, dont l'entrée est supprimée en `finally` (aucun
  succès mémorisé) ; un prime est no-op si le store est déjà initialisé pour
  cet event ; toute erreur reste en `console.warn`, jamais dans `#error`. Le
  premier fetch d'un scope est exhaustif : il pose le curseur et purge les
  lignes locales du périmètre absentes de la réponse. L'`initialize` suivant est
  un delta et ne purge pas.

## Le flux d'invitation RSVP : registre, visibilité, grant équipe

Trois canaux cohabitent sur `events` pour la participation (décision :
[ADR 0002](adr/0002-client-side-rsvp.md) — le RSVP porte l'accès côté
client, les règles serveur restent volontairement grossières) :

```
contributors (json) = registre des participants
    état RSVP individuel : {id, email, name, status: invited|accepted|declined,
    invitedAt, respondedAt} (+ dérivés d'équipe pour l'UI)
    écrit par le client (inviteParticipants, updateContributorStatus) et par
    le hook join-event (entrée en statut `invited`, rattachement nanoid →
    userId au premier join par lien)
    → jamais lu par le serveur (json non traversable : aucune règle)

guestUsers (relation) = visibilité individuelle
    comptes PB résolus à l'invitation (hook join-event inclus) — filtrée
    par les règles events list/view/update

teams (relation) = grant équipe vivant
    équipes entières cochées : la règle `teams.members ?~` (any-element sur
    la relation multi) rend leurs membres visibles sans individualisation ;
    leur statut « invité » est dérivé côté UI à la lecture, jamais persisté
```

À la création d'un événement, l'écriture des équipes cochées sur `events.teams`
(le grant) est suivie, si la case de notification est cochée, de l'expédition
du même email d'invitation à leurs membres — par `userId`, hors organisateur,
sans aucune écriture individuelle. L'envoi suit la création en
fire-and-forget et reste keyé par la clé de soumission du formulaire : une
re-soumission réconciliée déclenche le lot qu'aucune tentative précédente
n'avait expédié, une seconde soumission du même formulaire ne le renvoie pas.
Un échec du POST lui-même n'est pas rejoué — le toast le signale, l'accès
reste posé par `teams`.

### Ce qui est design assumé (à préserver)

- **Le registre ne porte jamais la visibilité** (invariant du glossaire) :
  l'accès ne passe que par `guestUsers` / `teams`, relations traversables
  par le moteur de règles ; `contributors` décrit l'état, le serveur
  l'ignore.
- **Les comptes connus s'invitent par `userId`, jamais par email** :
  `users.emailVisibility = false` rend l'email des autres membres illisible
  côté client (`expand.members` l'omet) ; le client désigne les personnes par
  `userId`, le serveur résout l'email pour l'expédition (`invite-to-team`,
  `send-emails`). Les emails saisis à la main restent le chemin des personnes
  sans compte.
- **Email hors compte = aucune existence serveur** : pas de
  pré-enregistrement d'adresse (le champ de tracking des emails, héritage
  Labels Appwrite, a été supprimé du schéma) — l'invitation d'un inconnu
  s'arrête au registre, et le lien de partage est son seul chemin d'entrée
- **Un compte supprimé ne laisse aucun email dans les entrées rattachées** :
  `join-event` n'écrit plus `email` sur l'entrée d'un participant authentifié
  et retire la clé quand elle rattache une invitation existante à un id de
  compte ; une invitation encore en attente (aucun id) garde son email.
  (le registre porte la confirmation).
- **Le porteur d'écriture écrit les canaux en bloc** : les règles ne séparent
  pas « qui pose les grants » de « qui confirme son RSVP » — même updateRule
  pour tous les porteurs d'écriture serveur (créateur, invités, membres
  d'équipe) ; modèle de confiance documenté dans l'ADR.
- **Le droit d'édition produit n'est pas la garde serveur** : le client
  applique `EventsStore.svelte.ts::canUserEditEvent` (créateur + participants
  confirmés) pour l'édition, le partage, `publicTeams` et les champs
  publics ; `events.updateRule` (créateur, `guestUsers`, membres d'une équipe
  rattachée) reste la garde serveur grossière de visibilité (ADR 0002,
  ADR 0028 § Conséquences). `eventIsEditableByUser` (`recipe-share-view.ts`)
  gouverne le grant de recette par audience, pas l'édition d'un événement.

### Ce que ce choix coûte

- **Statut dérivé = statut volatil** : l'« invité » d'un membre d'équipe
  entière n'existe nulle part en base — l'UI le dérive à la lecture ; un
  lecteur hors UI (script, export) doit rejouer la même dérivation.
- **Le registre n'est requêtable par rien** : pas de query ni d'index sur
  les invitations (json non traversable) — même limite que les JSON
  `events.meals`/`events.contributors`.

## Relations vs références faibles

Règle d'authoring ([ADR 0010](adr/0010-weak-references-and-relations.md)) : un id
stocké est une **relation** seulement si (a) une règle API, un hook, un filtre ou
un `expand` serveur doit le traverser, ou (b) le serveur doit imposer une
intégrité d'écriture. Sinon c'est une **référence faible**, en texte (ou dans un
json quand le groupe est un tout).

| Forme        | Quand                                                                  | Exemples                                                                                                                           |
| ------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| relation     | traversée serveur (`eventId.*`), `expand`, validation d'existence      | `event_materiel.eventId`, `materiel_loan.eventId`, `purchases.products`, `materiel.storeIn`                                        |
| texte / json | provenance historique, snapshot d'affichage, contenance non requêtable | `event_materiel.sourceMaterielId` / `loanId`, `materiel_loan.materiels` (json), `recipes.ingredients` (json), `deletions.targetId` |

Conséquences d'une référence faible : la cible n'est **pas** bloquée à la
suppression (le refus de PocketBase ne vaut que pour une relation **requise** ;
une relation non requise est nullifiée en mono, l'id retiré en multi), l'écriture
ne valide plus l'existence, et un id orphelin
est une **information** — la ligne garde son snapshot. Un script de nettoyage ne
doit pas traiter ces ids comme une corruption.

### `event_materiel.sourceMaterielId` et `loanId`

Passés de relation à texte par le durcissement des références faibles
(valeurs conservées : les ids PB de `materiel` et `materiel_loan` — voir
[ADR 0010](adr/0010-weak-references-and-relations.md)). Ce sont des
références de projection : `sourceMaterielId` identifie l'item de
`materiel_loan.materiels` qu'apparie l'allocation ; `loanId` est le marqueur
de provenance, porté par l'allocation et par le header auto-créé.

**Écriture** : la projection des lignes de prêt (`loanId` non vide) est
écrite **exclusivement côté serveur** par le planificateur
`lib/event-materiel-projection.js` dans la transaction du prêt
([ADR 0033](adr/0033-projection-serveur-event-materiel.md), règle opérante :
[pocketbase_collections.md](pocketbase_collections.md) § Projection serveur
`event_materiel`). Les lignes créées portent un id dérivé stable de
`(prêt, matériel, rôle)` (`derivePbId`, parité avec `$lib/utils/pb-id`) : un
rejeu réécrit la même ligne. Un header auto-créé est supprimé dès qu'il n'a
plus d'allocation ; encore référencé, il est conservé avec son `loanId`
inchangé (marqueur d'auto-création) ; un header manuel (`loanId` vide) n'est
jamais supprimé par le planificateur. Retirer un prêt, un refus ou une
annulation retire ses projections par `loanId` ; un changement d'événement
A→B retire les lignes de l'ancien et projette le nouveau.

Côté client, la projection n'est plus écrite pour ce que le serveur possède
(cycle de vie des lignes de prêt, `quantity`/`status` d'allocation, identité
de la ligne) : la suppression d'une allocation depuis l'événement met à jour
le prêt (`stageLoanUpdate` pour un prêt local chargé ; route
`event-loan-reduce` à 0 pour un prêt étranger/non chargé, sans succès
silencieux : un refus serveur rejette le geste et le lot manuel n'est pas
envoyé). Gestes participants admis sur ces lignes : `who`/`where`/`notes`,
rattachement d'allocation à un autre besoin (`groupId`), édition de `quantity`
d'un header (besoin), suppression du header auto-créé devenu vide par le
regroupement — règle opérante et tolérance API par champ :
`pocketbase_collections.md` § Projection serveur `event_materiel`. L'index
`idx_event_materiel_loanId` sert les relectures par prêt (cascade d'équipe).

### Suppression d'un matériel

Le hook
[`materiel-delete-guard.pb.js`](../pocketbase/pb_hooks/materiel-delete-guard.pb.js)
s'exécute sur `onRecordDeleteRequest`, **avant** le delete :

1. un prêt `asked`/`accepted` dont le JSON `materiels` contient l'id → `400`
   métier, delete annulé, aucune tombstone produite ;
2. des enfants `materiel.storeIn` → détachés (`storeIn` vidé) + log, tant que
   la feature rangement n'existe pas ;
3. un prêt `completed`/`refused`/`canceled` (ou tout autre statut non actif)
   ne bloque pas : la trace reste dans le JSON du prêt et la projection
   `event_materiel` garde son snapshot (`sourceMaterielId` texte).

La décision pure vit dans
[`lib/materiel-delete-guard.js`](../pocketbase/pb_hooks/lib/materiel-delete-guard.js)
(testée par `materiel-delete-guard.test.ts`) ; le handler la charge par
`require()` pour survivre à la sérialisation JSVM. Côté app, le `400` est
classé au mieux en `RecordReferencedError` et le message métier vit dans
`MaterielStore`/`MaterielModal` — le hook reste la garantie autoritaire.

**Lecture des champs JSON et multi (JSVM)** : `record.get("materiels")` sur
un champ JSON renvoie les octets bruts de la chaîne JSON (export Goja du
`[]byte`, un tableau d'entiers), alors que `record.getString("materiels")`
renvoie le texte JSON que `JSON.parse` suffit à lire — précédent :
`join-event.pb.js` (`jsonArray`). Les handlers lisent donc tout champ JSON
via le helper partagé
[`lib/json-field.js`](../pocketbase/pb_hooks/lib/json-field.js)
(`readJsonArrayField` = `getString` + `JSON.parse`, repli `[]` explicite) et
passent les tableaux parsés aux modules purs, qui normalisent les valeurs
simples. Même famille, autre accessor : les relations/select **multi**
(`teams`, `members`, `guestUsers`, `owners`) se lisent par l'accessor natif
`record.getStringSlice(champ)` — jamais `record.get()` quand le type multi
est connu au site (restent génériques : boucle de snapshot de
`recipe-revisions.pb.js`, abstraction `lib/mailings.js` pour doubles de
test ; canon complet dans
[pocketbase_collections.md](pocketbase_collections.md) § Hooks et routes
serveur). Le moteur goja accepte l'ES6+ courant (`ECMAScript 5.1(+)`, sans borne
d'édition officielle ; voir [pocketbase_collections.md](pocketbase_collections.md)
§ *Hooks et routes serveur*) : les contraintes réelles sont CommonJS,
`require(__hooks + …)` dans le handler, pas d'handler async ni d'état
mutable partagé. Le probe
[`probe-t19-materiel-delete.ts`](../scripts_dev/probe-t19-materiel-delete.ts)
vérifie le branchement réel (refus, tombstone, détachement, projection
conservée).

## Suppression de compte — politique des relations `users`

[ADR 0014](adr/0014-suppression-de-compte.md). Le hook
[`account-deletion.pb.js`](../pocketbase/pb_hooks/account-deletion.pb.js)
(`onRecordDelete("users")`, model hook transactionnel) tranche **avant** le
delete :

1. un prêt `asked`/`accepted` dont `responsibleId` **ou** `borrowerUser` porte
   le compte → `400` métier, transaction annulée ;
2. le dernier owner d'une équipe qui garde d'autres membres → `400` (désigner un
   successeur par une écriture normale sur `teams` ; le hook revérifie) ;
3. une équipe dont le compte est le seul membre → supprimée (cascade `teams`) ;
   les autres sont re-sauvées sans le compte (`updated` bumpé → `team_left`) ;
4. `events.guestUsers` (relation) et `events.contributors` (json) sont nettoyés
   par le hook — le json n'est pas requêtable côté serveur ;
5. les lignes `team_borrowers` du compte sont supprimées ; `invitedBy`/
   `revokedBy` des lignes d'autres comptes sont nullifiés par PocketBase
   (relations `users` sans cascade, ci-dessous ; un emprunteur qui porte un
   prêt ouvert a déjà été bloqué par le point 1).

Les autres relations `users` sont laissées au **nettoyage implicite de
PocketBase** : nullification des mono, retrait des ids des multi. Conséquences :
`recipe_reviews.createdBy` doit rester optionnel (sinon le nettoyage échoue et
l'avis part avec le compte), et la nullification d'une relation **mono**
bumpe `updated` du record référent (mesuré sur PB 0.41.1 ; le retrait d'un id
dans une relation multi n'a pas de mesure équivalente, cf. ADR 0014) sans
qu'aucun hook de collection ne tourne. Les
snapshots de noms (`authorName`, `responsibleName`, `ownerName`, `who`,
`userName`) restent : ils portent l'historique, jamais d'email en production. Pas
de tombstone `users` : la collection n'est pas synchronisée.

Le filtre d'import (`scripts_dev/2-transform-data.ts`) résout email en nom sur
`products.who`, `purchases.who`, `event_materiel.who` et `events.contributors` :
la clé `email` est retirée, `name`
devient le nom résolu, ou disparaît si le compte est inconnu. Le RSVP reste porté
par `id`, `status` et les dates. `validate-migration.ts` vérifie les deux invariants
`noEmailInImportSnapshots` et `namesPreservedInImportSnapshots`. La purge prime
sur la conservation d'un nickname contenant une arobas sans compte correspondant.

Route d'audit `GET /api/enka/account-deletion-audit` (auth requise) : mêmes
faits sans écriture, `{ blockers, warnings }`. L'avertissement de matériel
possédé (`materiel.ownerUser`, `kind: "owned_materiel"`) ne bloque pas ;
`kind: "team_deleted"` liste les équipes qui partiront une fois les bloqueurs
résolus (présent aussi dans la réponse `refuse` — la décision calcule les
suppressions avant de refuser).

## Collection `deletions` (tombstones)

Collection technique alimentée exclusivement par les hooks serveur
`onRecordAfterDeleteSuccess` (`pocketbase/pb_hooks/tombstones.pb.js`,
ADR 0006). Chaque hard delete d'une collection suivie émet une tombstone ; le
canal client (`svelte-app/src/lib/db-sync/deletions-channel.ts`) la draine pour
purger la row locale correspondante. La table locale `db.deletions` (Dexie)
n'est qu'un miroir du journal : elle déclare `reconcile: false` — le miroir
gère ses propres purges, la purge par diff ne doit pas s'y appliquer.

Le helper d'écriture vit dans `pocketbase/pb_hooks/lib/tombstones.js` : chaque
handler le charge par `require(__hooks + "/lib/tombstones.js")` — les handlers
JSVM sont sérialisés isolément, un helper déclaré au top-level de
`tombstones.pb.js` y serait indéfini.

**Champs (schéma PocketBase) :**

| Champ              | Type             | Rôle                                                      |
| ------------------ | ---------------- | --------------------------------------------------------- |
| `targetCollection` | text             | Collection d'origine du delete (`materiel`, `recipes`, …) |
| `targetId`         | text             | ID du record supprimé                                     |
| `users`            | relation (multi) | Utilisateurs à qui la tombstone doit être notifiée        |
| `teams`            | relation (multi) | Équipes concernées (grant de visibilité)                  |
| `publicData`       | bool             | Tombstone visible sans authentification                   |
| `event`            | relation         | Event d'origine (nullable ; la cascade a pu le supprimer) |

**Règles clés :**

1. **Écriture :** hooks serveur uniquement. Aucune écriture cliente ne doit
   créer de tombstone (le client consomme, il ne produit pas).
2. **Lecture :** règle API de visibilité par users/teams/event/publicData —
   les transporteurs sont figés au delete (les relations sont déjà nullifiées
   en `AfterDeleteSuccess`), d'où l'écriture sur `e.record` en mémoire. Les
   traversées multi `event.teams.members` et `teams.members` utilisent `?~`
   (any-element) depuis la migration `1796897051` ; `users ~` reste un LIKE
   sur champ multi direct. Avec `~`, une tombstone liée à un event à deux
   équipes était invisible pour un membre d'une seule équipe.
3. **Purge :** le cron serveur `purge_deletions` (90 jours) nettoie le journal ;
   le miroir local est purgé aux transitions d'identité (`purgeLocal`) et sur
   le `delete` SSE de la tombstone — jamais par `reconcile` (`reconcile: false`).
4. **Fail-open :** un échec d'écriture de tombstone n'annule pas le delete déjà
   commité ; le filet `reconcile()` couvre les tombstones manquantes.
5. **Reset / ré-import :** `cleanup-pb.ts` vide `deletions` après la purge des
   collections. Un record vivant et une tombstone de même
   `(targetCollection, targetId)` sont contradictoires : le client purgerait la
   ligne à chaque session. `validate-migration.ts` échoue sur cet invariant
   (`deletions.coherence`, exécutable seul avec `--only=deletions`).

## Campagnes d'emails — audience, garde d'envoi et rejeu

Schéma, règles et champs : [`pocketbase_collections.md`](pocketbase_collections.md)
§ Collection `mailings`. Le pilotage se fait depuis la console PocketBase :
créer un record `mailings` en `draft`, puis passer `status` à `sending`. Les
règles de la collection sont toutes `null`, donc ce geste est superuser-only.
Aucun chemin d'envoi côté app ; `mailings` est hors registre de sync.

**Résolution de l'audience.** `audience: "all"` interroge tous les comptes
pourvu d'un email ; `audience: "groups"` interroge les comptes dont
`users.groupes` intersecte la liste non vide de `groups` (filtre lié
`groupes ?~ {:gN}` relisé par OR, pagination par 500). Le helper pur
`resolveAudience` déduplique ensuite par email (insensible à la casse), exclut
les comptes sans email et ceux dont `mailingOptOut = true`. Un `groups` vide est
refusé à l'envoi (`status: "failed"`, `lastError: "Audience groupes vide"`,
aucun email). Une audience qui se résout à zéro destinataire (aucun compte dans
les groupes, tous en opt-out, ou aucun compte avec email) est traitée de même
avec `lastError: "Audience vide"` et la transition consommée : `dispatched`
passe à true pour qu'une re-sauvegarde ne relance pas la résolution. Les groupes
sont portés par `users.groupes`, select multi Hidden : éditables et filtrables
par le superuser seulement (mesuré sur 0.41.1, voir le doc collections).

**Une seule expédition par transition.** Le hook modèle
`onRecordAfterUpdateSuccess` (`pocketbase/pb_hooks/mailings.pb.js`) ne réagit
que si `status = "sending"` **et** `dispatched = false`. Il résout l'audience,
envoie, puis réécrit la campagne avec `dispatched = true`, `dispatchCount + 1`,
`audienceSnapshot`, `results`, `sentAt` et `lastError`. Ce hook est ré-entrant :
le `$app.save()` de la réécriture le déclenche à nouveau, mais la garde
`dispatched` coupe court. Sauvegarder un brouillon, ré-enregistrer une campagne
déjà envoyée ou reposer `sending` sans rouvrir le verrou n'expédie rien.
Le rejeu est une autre transition explicite : le superuser repasse
`dispatched` à `false` avec `status = "sending"` ; `selectPending` ne garde
alors que les emails en échec de `results`, et `buildResults` conserve les
succès précédents. `dispatchCount` permet de vérifier le nombre de transitions
traitées sans se fier aux logs.

**Lots.** `mailer.sendBatch` reçoit des tranches de 50 destinataires au plus
(plafond 1000). Un lot qui lève une exception est marqué en échec pour chacun
de ses destinataires ; les lots suivants partent quand même. Le statut final
est `sent` seulement si tous les destinataires résolus ont réussi, sinon
`failed`. L'issue par destinataire reste dans `results`, y compris après
rejeu partiel.

**Environnement.** `ENKA_MAILINGS_ENABLED=1` est requis pour toute action :
sans ce flag, le hook sort avant le chargement du mailer (aucun email réel en
dev). `ENKA_MAILINGS_DRY_RUN=1` remplace le transport SMTP par
`lib/mailings-dry-mailer.js`, qui consigne les lots sans rien envoyer ; les
adresses `fail@…`/`throw@…` simulent un échec individuel/de lot pour la sonde.
La logique d'audience, de lots et de rejeu vit dans `lib/mailings.js`, module
pur sans `$app` ni mailer : les contrats sont couverts par
`svelte-app/src/lib/db-sync/__tests__/mailings.test.ts`. La preuve par API
réelle est une sonde sur copie jetable de `pb_data` :
PATCH superuser → un seul lot, re-sauvegarde → aucun, non-superuser → champ
Hidden invisible et non modifiable, filtre superuser par groupe → audience
résolue, rejeu → seuls les échecs repartent.

## Pages publiques d'équipes — annuaire, formulaire, réponse et rétention

Schéma, règles et hooks : [`pocketbase_collections.md`](pocketbase_collections.md)
§ Collections `team_pages` et `team_contact_requests`, § Champs publics des
événements, § Routes des pages publiques d'équipes. Arbitrages :
[ADR 0026](adr/0026-pages-publiques-rendu-pocketbase.md),
[ADR 0027](adr/0027-pages-publiques-hors-sync.md),
[ADR 0028](adr/0028-evenements-publies-champs-publics.md),
[ADR 0031](adr/0031-conversation-contact-lien-jeton.md). Côté app :
`svelte-app/src/lib/services/pb-team-pages.ts`, `pb-contact-requests.ts` et
les stores mémoire TTL 60 s `TeamPageStore` / `ContactRequestsStore`.

Les deux collections vivent **hors du moteur de sync** : aucune table Dexie,
aucune tombstone, aucun temps réel. La lecture publique passe exclusivement par
les routes serveur qui contournent les règles via `$app` — aucune règle
anonyme, donc brouillons, `contactEmail`, membres et owners ne sont jamais
exposés par l'API.

### Pages HTML et SEO rendues par PocketBase

L'identité publique vit sur `team_pages` seule : `name`, `city`, `department`,
`annonces`, `region`, `summary`, `body` viennent de la page ; le rendu ne lit
aucun champ de `teams` (la relation `team` ne sert qu'aux owners, au slug de
création et au `lastmod` du sitemap). Migration
`1797800400_team_pages_public_identity.js` : `name` et `city` des pages
existantes backfillés depuis `teams.name`/`teams.city` (champ vide seulement,
équipe lisible), puis `teams.city` retirée. Perte assumée au cutover : la ville
Appwrite des équipes n'est pas reportée (`2-transform-data.ts` ne produit plus
de `city`) ; un brouillon de page reste sans nom/ville tant que l'équipe ne les
saisit pas, et la publication exige un `name` non vide (la `region` reste
facultative, utilisée par le filtre de l'annuaire).

- `/cantines` : annuaire des pages publiées (nom, ville, département, région,
  résumé, logo de l'équipe sur sa carte quand elle en a un, lien vers la page),
  indexable ; l'annuaire reste neutre — aucune classe de thème, seules les
  pages d'équipe portent la leur. Filtre `GET ?region=<slug>` sans
  JavaScript ; région connue → vue filtrée `noindex, follow` avec canonical
  auto-référent et titre dédié ; région absente ou inconnue → liste complète ;
  état vide explicite en 200 indexable.
- `/cantines/{slug}` : page publiée (`title`, meta description, canonical
  absolu, OG/Twitter, JSON-LD `Organization` avec `addressLocality` et
  `addressRegion`, meta = ville · département · région, sections « À propos »
  (seulement si `summary` ou `body` non vide — aucun texte de repli), «
  Annonces » (juste après, si `annonces` non vide), « Nos prochaines
  cantines » (conditionnelle au toggle `team_pages.publicEventsEnabled`,
  défaut vrai ; absente quand faux, phrase « Aucun événement confirmé à venir
  pour le moment. » quand vrai sans événement ; événements dont `publicTeams`
  contient l'`id` de l'équipe seulement), « Nous contacter » si
  `contactFormEnabled`) ;
  **personnalisation** : la page porte sur `<body>` sa classe de thème
  (`theme-<slug>`) et ses classes de réglages de titre ; les cinq textes de
  section (quatre titres, intro du formulaire) retombent au défaut quand leur
  champ est vide ou blanc, un slug de thème ou une taille inconnus aussi, les
  ancres et `aria-labelledby` restent stables ; bannière en bande 3:1 au-dessus
  du `h1` et logo à côté du nom quand ces champs sont remplis, `og:image` =
  bannière absolue sans dimensions — sinon image par défaut et ses dimensions ;
  `alt=""` (images décoratives) ; slug inconnu, non
  publié, ou sous-chemin (`/cantines/{slug}/`, `/cantines/x/y`) → 404 HTML
  `no-store` + `noindex`. Jamais `contactEmail`, membres, owners, brouillons ni
  événements non publiés. Un département ou une ville/annonces vide n'affiche
  rien (aucun repli sur `teams`).
- `/sitemap.xml` : URLs absolues échappées, `<lastmod>` = max réel des données
  visibles (page = max `team_pages.updated`, `teams.updated`, `events.updated`
  des événements publiés pour la page — `id` de l'équipe dans
  `events.publicTeams` — quand `publicEventsEnabled` est vrai ; `/cantines` =
  max des pages publiées, omis sans donnée ; omis quand aucune donnée).
- **Échec fermé** : `ENKA_BASE_URL` (origine canonique de la SPA, sans slash
  final) ou `ENKA_PUBLIC_CONTACT_EMAIL` absente/invalide → 500 + log serveur
  sur les pages HTML publiques (le sitemap ne dépend que de
  `ENKA_BASE_URL`). Aucun repli silencieux vers un autre domaine ou l'omission
  du pied de page.
- Découverte : lien « Cantines » dans `HeaderNav` vers la page rendue par
  PocketBase, avec `target="_blank" rel="noopener noreferrer"` — sv-router
  intercepte toute ancre même origine sans `target` (`onGlobalClick`) et ferait
  une navigation SPA sans route (404) ; `target` impose la navigation document.
  Liens pied de page (annuaire, `confidentialite.html`, email association),
  liens croisés annuaire ↔ pages d'équipe.
### Formulaire public et demande de contact

- Champs : `senderName` (≤ 100), `senderEmail` (≤ 254), `subject` (objet
  requis, ≤ 150, une ligne — retours à la ligne et contrôles → espace puis
  `trim`), `message` (≤ 4000), `requestType` (`event` proposition d'événement /
  `other` autre demande, défaut effectif `other`), puis pour un événement
  `eventDate` (requise, `YYYY-MM-DD`), `eventCovers` (entier 1..10000 optionnel,
  0 ou absent = non renseigné) et `eventLocation` (≤ 200, optionnel) ; plus
  honeypot `website`
  (caché, `tabindex=-1`, `autocomplete=off`, `aria-hidden`). Un envoi `other`
  jette les champs événement côté serveur (valeurs normalisées vides, aucune
  écriture) et un type inconnu ou vide vaut `other`. La page publique est en
  HTML sans JavaScript : le champ message porte un indice statique « 4000
  caractères maximum », pas de compteur dynamique (les compteurs vivent côté
  éditeur SPA) ; le choix du type est un `fieldset` de deux radios-cartes,
  les champs événement sont un bloc frère des radios révélé par
  `.kind-event:checked ~ .event-fields` dans `public/team-pages.css` (aucun
  script, aucun style inline ; sans CSS tous les champs restent visibles) ;
  la date porte `aria-required="true"` sans `required` HTML (un champ
  `display: none` avec `required` bloquerait la soumission). Corps urlencodé
  borné à 16 Ko (`$apis.bodyLimit` → 413 avant handler). Rate-limit `_params`
  sur deux labels `@guest` (`/cantines` et `/cantines/`, 20 requêtes / 10 s
  proposés, compteurs indépendants, `/sitemap.xml` épargné ; 429 de
  `Cache-Control` vide, à vérifier non caché au smoke edge).
- `POST /cantines/{slug}/contact` : page publiée **et** `contactFormEnabled`
  requis (sinon 404 comme une page non publiée). Honeypot rempli → `303` vers
  `/cantines/{slug}/merci` sans écriture. Erreurs de validation → `200` HTML
  `no-store` + `noindex` avec résumé `role="alert"`, messages liés par
  `aria-describedby`, valeurs conservées (`ENKA_PUBLIC_CONTACT_EMAIL` requise,
  `ENKA_BASE_URL` non). Valide → `$app.save` d'une demande
  `team_contact_requests` (`status: "new"`, `subject`, `messages: []`,
  `replyToken` 32 alphanumériques généré par `$security.randomStringWithAlphabet`,
  `requestType` et, pour une proposition d'événement seulement, `eventDate`,
  `eventCovers` si > 0, `eventLocation` si non vide), notification best-effort,
  `303 Location: /cantines/{slug}/merci` relatif. `ENKA_BASE_URL` absente : la
  demande est tout de même enregistrée, la notification sautée avec log. Le
  `replyToken` est un champ `hidden` (jamais exposé par l'API) et la page de
  conversation est en `no-referrer`/`no-store`/`noindex`.
- `GET /cantines/{slug}/contact` : `405` `no-store` + `noindex` +
  `Allow: POST` si page publiée avec formulaire, 404 sinon. `GET
  /cantines/{slug}/merci` : `200` HTML `thanks.html` `no-store` + `noindex`
  (titre « Message envoyé — {team_pages.name} », nom public), 404 sinon.
- **RGPD** : mention de niveau 1 sous le formulaire et page statique
  `svelte-app/public/confidentialite.html` (servie par Nginx, hors PocketBase,
  styles `/team-pages-themes.css` + `/team-pages.css`, aucun placeholder). Seuls nom, email, objet,
  message — et pour une proposition d'événement la date, le nombre de couverts
  et le lieu — sont stockés ; ni IP ni cookie. Responsable de traitement, base légale et
  durée consignés dans la page à confirmer par l'association avant la mise en
  prod. L'adresse de `confidentialite.html` doit rester égale à
  `ENKA_PUBLIC_CONTACT_EMAIL` ; le contrôle scripté
  `scripts_dev/check-public-contact-email.ts` compare les deux (et le pied de
  page rendu avec `--url`), à rejouer après toute rotation.


### Conversation par lien à jeton (visiteur)

La ligne `team_contact_requests` **est** la conversation : le message initial
reste `message`, le fil `messages` (json append-only, tableau d'entrées
`{ at, author: "team" | "visitor", byName, body, emailOk }` ; `author` absent
ou inconnu vaut `team`, `emailOk` n'est jamais vrai que pour `team`) reçoit la
réponse de l'équipe et les réponses du visiteur. Le lien à jeton est la
capacité remise au visiteur dans l'email de réponse : un jeton aléatoire
serveur (`$security.randomStringWithAlphabet`, 32 alphanumériques, unique,
champ `hidden`) rend
`/cantines/{slug}/conversation/{token}` accessible **même si la page d'équipe
n'a plus le formulaire actif ou n'est plus publiée** (la conversation établie
reste joignable).

- `GET` : 200 HTML `conversation.html` (`Cache-Control: no-store`,
  `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, CSP des pages) si le
  jeton correspond à une demande dont la page `team_pages` (par `team`) porte le
  `slug` de l'URL ; tout autre cas (jeton vide/inconnu, page absente, slug
  discordant) rend le **même** 404 HTML (aucune énumération). La page est
  minimale par contrat : en-tête « Conversation avec {nom public} », objet
  `subject`, chronologie `{ dateText, authorText }` en journée locale
  Europe/Paris — première entrée `created` « Votre message », puis chaque
  `messages[].at` : « Réponse de l'équipe (envoyée par email) » ou « Votre
  message (envoyé depuis cette page) » — **aucun corps de message, nom ou email
  n'est rendu ni exposé au modèle**. Formulaire « Votre réponse » (`body`
  1..2000, `maxlength=2000`) ; `?envoye=1` affiche une bannière de confirmation
  (`role="status"`).
- `POST` : corps urlencodé plafonné à 16 Ko (`$apis.bodyLimit`), champ `body`
  normalisé (fins de ligne LF, `trim`) et borné 1..2000 ; invalide → 200 HTML
  `no-store`/`noindex`/`no-referrer` re-rendu avec résumé `role="alert"`,
  valeur conservée, `aria-invalid`/`aria-describedby` ; valide → dans une
  transaction, entrée `{ at, author: "visitor", byName: "", body, emailOk:
  false }` appendue à `messages`, `status = "new"` (rouvre une demande
  `archived`), puis notification best-effort de l'équipe
  (`notifyContactVisitorReply`, base URL absente → sautée avec log) et `303`
  relatif vers `/cantines/{slug}/conversation/{token}?envoye=1`. Pas de
  honeypot ni de compteur dédié : le préfixe `/cantines/` du rate-limit
  s'applique (label `/cantines/` pour la route `/cantines/…`, voir runbook).
- **Opt-out par page** : `team_pages.replyViaContactEmail` (bool, défaut
  effectif faux) coupe le lien dans la réponse de l'équipe (voir ci-dessous) ;
  la conversation quitte alors l'application et vit dans les emails. La
  présence de la page n'est pas requise pour la conversation à jeton : c'est
  une capacité déjà remise, pas un formulaire public.

### Notification d'une nouvelle demande

- Destinataires : **owners** de l'équipe (toujours, sans préférence) ∪
  **membres** dont `users.notifyContactRequests === true` (opt-in global à
  toutes leurs équipes, défaut faux, interrupteur dans « Mon compte » via
  `pb-auth.ts::updateContactNotifications`), dédoublonnés par personne.
  Emails résolus côté serveur (`users.emailVisibility = false`) et dédoublonnés
  par adresse (insensible à la casse) ; contenu identique → `mailer.sendBatch`
  (BCC), un email par personne.
- Contenu `buildContactRequestEmail` (`lib/email-templates.js`) : sujet
  construit `buildContactSubject` (`<équipe> - contact|proposition : <objet>`,
  nom d'équipe borné à 30 caractères avec `…` ; repli historique
  « Nouvelle demande de contact — {team.name} » sans objet) et ligne
  `Objet : {subject}`, type (`Proposition d'événement` / `Autre demande`) et,
  pour un événement, date (`JJ/MM/AAAA`), couverts (> 0) et lieu — puis nom,
  email, message échappés, lien
  `/dashboard/teams/{teamId}/contact/{requestId}` (routes SPA membres), mention
  « répondre depuis le tableau de bord ».
- Réponse du visiteur : `notifyContactVisitorReply` (mêmes destinataires
  owners ∪ opt-in, dédoublonnage et best-effort ; dry-run
  `ENKA_CONTACT_MAIL_DRY_RUN=1` loggé `[contact][dry-run] réponse visiteur …`)
  envoie `buildContactVisitorReplyNotificationEmail` : titre « Le visiteur a
  répondu », équipe, objet, `De : {senderName}`, réponse échappée dans le même
  encadré, bouton « Voir la demande » vers
  `/dashboard/teams/{teamId}/contact/{requestId}`. Base URL absente → sautée
  avec log comme la notification de nouvelle demande ; un échec n'empêche
  jamais l'écriture de la réponse visiteur.
- `ENKA_CONTACT_MAIL_DRY_RUN=1` (dev) couvre **les deux** emails (notification
  et réponse) : aucun SMTP, succès simulé loggé `[contact][dry-run]` ; la
  réponse stocke `emailOk: true` et pose `answered`. Best-effort : un échec de
  notification n'empêche jamais l'enregistrement ni la redirection.

### Réponse de l'équipe (`POST /api/enka/contact-reply`)

- Session + membre de l'équipe de la demande (403 sinon), demande inconnue →
  404 ; corps `{ requestId, body }` (`body` requis 1..2000, normalisation LF +
  `trim` partagée avec le formulaire visiteur via `lib/team-contact.js`) ; en
  opt-out (`replyViaContactEmail = true`), la page de l'équipe doit porter un
  `contactEmail` valide (400 sinon) — c'est le `Reply-To` de l'email envoyé au
  visiteur ; en mode lien, le `Reply-To` est l'adresse d'expédition
  applicative et `contactEmail` n'est pas lu.
- Dans `e.app.runInTransaction(function (txApp) { … })` : relecture fraîche de
  la demande ; si `replyToken` est vide (enregistrement antérieur), un jeton est
  généré et posé sur la ligne (même forme que le formulaire public) ;
  construction dans `buildContactReplyEmail` (`lib/email-templates.js`) :
  - **sujet** : `Re : ` + `buildContactSubject({ teamName, requestType,
    subject })` (`<équipe> - contact|proposition : <objet>`, nom borné à 30
    caractères) ; repli historique « Re : votre demande à {team.name} » quand
    l'objet est vide — nom interne de l'équipe, comme les notifications de
    demande, pas le nom public de la page ;
  - **corps échappé** ; bouton « Répondre à l'équipe » vers
    `/cantines/{slug}/conversation/{token}` quand `replyViaContactEmail` n'est
    pas vrai ; `ENKA_BASE_URL` est alors requise (échec fermé `500`, même
    doctrine que les pages publiques) ;
  - **défaut** : `From` = expéditeur applicatif `getSenderAddress()`,
    **`Reply-To` = `mailer.getSenderAddress()`** (adresse d'expédition
    no-reply) pour que les réponses humaines ne partent pas hors application ;
  - **opt-out par page** (`team_pages.replyViaContactEmail = true`) :
    `Reply-To` = `contactEmail`, aucun bouton ni lien, phrase « Répondez
    directement à cet email pour joindre l'équipe. » (`replyByEmail`) ; la
    conversation quitte l'application.
  Ajout d'une entrée `{ at, author: "team", byName, body, emailOk: true }` à
  `messages`, `status = "answered"`, `txApp.save`. Échec d'envoi → transaction
  avortée, aucune écriture (500). Fenêtre résiduelle assumée : envoi réussi
  puis commit raté — un retry peut produire un doublon. `Reply-To` transmis
  jusqu'au SMTP, mesuré via `scripts_dev/smtp-sink.mjs` étendu ; le repli
  `includeContactEmail` (adresse citée dans le corps) reste dans le template
  mais n'est pas activé par la route.

### Rétention et effacement

- Cron `purge_team_contact_requests` quotidien `03:30` (`TZ=Europe/Paris`),
  lots de 500, supprime les demandes dont `updated < maintenant − 365 jours`
  (`computeRetentionCutoff`). `updated` est l'autodate `onUpdate: true` :
  **toute sauvegarde le rafraîchit**, y compris un passage de statut
  (`new → read`, `archived`) et une réponse du visiteur (append à `messages` +
  `status = "new"`), donc la rétention de 12 mois suit le dernier échange ou la
  dernière écriture, pas seulement la réponse de l'équipe. Déclenchement
  manuel : `POST /api/crons/purge_team_contact_requests` → 204. En opt-out
  (`replyViaContactEmail`), la conversation quitte l'application : la ligne ne
  suit plus que les écritures applicatives restantes jusqu'à la purge.
- Effacement réel (aucune tombstone) : suppression par un owner (règle
  `deleteRule`), suppression d'équipe (cascade `team_pages` +
  `team_contact_requests`), et cron de rétention. Une demande d'effacement
  d'un visiteur avant 12 mois passe par la suppression de la demande dans le
  tableau de bord (owners) ou par l'email de l'association qui relaie.

### Événements publiés sur les pages d'équipe

- **Opt-in par équipe** : `events.publicTeams` (JSON `[{ id, name }]`, snapshot
  des équipes dont la page publique affiche l'événement) + les quatre champs
  publics (`publicDescription`, `publicDateStart`, `publicDateEnd`,
  `publicLocation`). Le snapshot existe pour le badge « Page publique : <nom> »
  affiché à tous les participants : `teams.listRule` ne rend une équipe qu'à
  ses membres. `listedPublicly` est un **miroir serveur** (`publicTeams` non
  vide), recalculé par `events-public-fields.pb.js` — qui force aussi le nom
  depuis le record `teams`, dédoublonne, retire une équipe inconnue et borne
  la liste à 50 ; les bornes des textes publics restent portées par le schéma
  (`max`). Décocher une équipe retire son entrée **sans vider** les champs
  publics ; au premier passage dans le public, la modale copie les valeurs
  internes (instantané sans lien) puis vit sa vie.
- **Éligibilité UI** : les équipes proposées sont celles de l'utilisateur actif
  (`teamsStore.myTeams`) dont la page publique est activée (`published &&
  publicEventsEnabled`) ; `team_pages` est lisible par les membres
  (`team.members ~ @request.auth.id`), l'édition reste aux owners. Aucune
  intersection avec `events.teams` : un membre publie sur la page de son
  équipe, invitée ou non à l'événement.
- **Prédicat pur** (`lib/team-page-events.js`) : visible sur une page si
  `status === "confirmed"` **et** `listedPublicly === true` **et**
  `publicDateStart` non vide **et** fin effective publique (`publicDateEnd` si
  renseigné, sinon `publicDateStart`) ≥ jour courant à **Europe/Paris**
  (arithmétique CET/CEST pure, indépendante du fuseau du processus ; couverte
  sous `TZ=UTC`, `Pacific/Kiritimati`, `Pacific/Pago_Pago`) **et** l'`id` de
  l'équipe figure dans `publicTeams` (`isPublicTeam` — l'appartenance à
  `events.teams` ne suffit plus). Requête PocketBase grossière `status =
  "confirmed" && listedPublicly = true && publicDateStart != ""` puis filtre
  JS par équipe.
- La page n'affiche que le **nom** + `publicDescription` + **dates publiques**
  formatées (journées locales Paris) + `publicLocation` ; un champ public vide
  n'affiche rien (aucun repli sur l'interne) ; jamais de lien `/event/:id`.
  Bloc « Nos prochaines cantines » conditionné au toggle
  `team_pages.publicEventsEnabled` (défaut vrai, backfill vrai sur les pages
  existantes ; faux = section entièrement absente et événements non chargés) :
  quand le toggle est vrai, il rend les cartes ou, sans événement, la phrase
  « Aucun événement confirmé à venir pour le moment » ; un événement coché
  pour plusieurs équipes apparaît sur chaque page publiée concernée et reste
  sur les autres si une équipe est dépubliée ; une équipe non publiée ne rend
  rien. Le `<lastmod>` de la page inclut `events.updated` des événements
  publiés pour elle seulement quand `publicEventsEnabled` est vrai.
- Droit d'écriture inchangé : le gate produit d'édition (`canUserEditEvent` :
  créateur + participants confirmés, `EventsStore.svelte.ts`) gouverne la
  modale d'édition et l'opt-in `publicTeams` ; `events.updateRule`
  (créateur, `guestUsers`, membres d'une équipe rattachée ; le registre RSVP
  `contributors` n'entre pas) reste la garde serveur grossière commune aux
  champs publics (ADR 0002, ADR 0028, amendement 27-12-2026).
