# ADR 0033 — Projection `event_materiel` écrite exclusivement côté serveur + lien emprunteur → événement

> Statut : accepté (26-12-2026). Complète
> [ADR 0029](0029-emprunteurs-equipe-hors-sync.md) (amendé le 26-12-2026 — lien
> emprunteur → événement), [ADR 0010](0010-weak-references-and-relations.md)
> (références faibles `sourceMaterielId`/`loanId`) et
> [ADR 0030](0030-duplication-emprunteurs-primitives-parite.md) (parité libs
> copiées). La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Projection
> serveur `event_materiel`, § Hooks et routes serveur, § Routes emprunteur et
> gestion des emprunteurs ; côté SPA :
> [`svelte-app.md`](../svelte-app.md) § Espace emprunteur d'équipe et
> [`db-sync/README.md`](../../svelte-app/src/lib/db-sync/README.md) § Exemple.

## Contexte

Un `materiel_loan` lié à un événement (`eventId`/`eventName`) est projeté dans
`event_materiel` : un header de besoin et une allocation par matériel
(`loanId`, `sourceMaterielId`, `fromTeamName`, `who`, `where`…). Cette
projection alimente l'écran Matériel de l'événement et la route
`event-loan-reduce`.

Deux autorités ne se recouvrent pas : `materiel_loan` est écrit par les membres
de l'équipe propriétaire (règle API `ownerId.members ~ auth`) et, pour un
emprunteur, par les routes serveur `borrower-loan-*` ; `event_materiel` n'est
lisible/modifiable que par le prédicat participant de l'événement
(`eventId.teams.members ?~ auth || eventId.guestUsers ~ auth ||
eventId.createdBy = auth`).

Quand le client sync écrivait les deux côtés dans un même lot, un acteur non
participant de l'événement lié ne pouvait pas entretenir la projection : lecture
filtrée à 0 ligne, écritures refusées (édition/retour en échec, lot atomique),
refus/annulation qui ne supprimaient rien (projection orpheline). Le cas existait
déjà quand un collègue avait posé le lien ; il devenait systématique en ouvrant
le lien à un emprunteur (participant de l'événement, hors équipe prêteuse). La
décision produit `asked` → allocation `to_check`, `accepted` → `confirmed`
demandait aussi une transition sur acceptation, geste de l'équipe prêteuse.

## Décision

1. **Écrivain unique serveur** de la projection `event_materiel` des lignes de
   prêt (`loanId` non vide : allocations et headers auto-créés). Le client ne
   crée plus, ne supprime plus ces lignes et ne fixe plus leur `quantity` /
   `status` ; il lit la projection (Dexie/SSE/delta), écrit les besoins manuels
   (`loanId` vide) et édite `who`/`where`/`notes`. Un planificateur pur CJS
   (`pocketbase/pb_hooks/lib/event-materiel-projection.js`) décide en modes
   `upsert`, `reduce` et `remove` ; les handlers l'appliquent dans la
   transaction de l'écriture du prêt, via le `txApp` frais.
2. **Statut d'allocation dérivé du prêt à chaque planification** : `asked`/vide
   → `to_check`, `accepted` → `confirmed`, `completed`/`returned`/`archived` →
   `confirmed` conservé, `canceled`/`refused` → lignes retirées ; jamais
   `to_find`. Un retour conserve donc la projection `confirmed` (l'apport a eu
   lieu) et un refus/une annulation la retire.
3. **Règle unique du header partagé** : un header auto-créé (porteur d'un
   `loanId`) est supprimé dès qu'il n'a plus d'allocation ; encore référencé, il
   est conservé tel quel et son `loanId` reste le marqueur d'auto-création
   (jamais effacé) ; un header manuel (`loanId` vide) n'est jamais supprimé par
   le planificateur ; chaque plan balaie en plus les headers auto-créés vides
   de l'événement planifié.
4. **Lien emprunteur → événement sous prédicat participant** : une demande
   d'emprunt ou une édition emprunteur peut porter un `eventId` si l'appelant
   est participant de l'événement (créateur, `guestUsers`, membre d'une équipe
   liée — source unique `pocketbase/pb_hooks/lib/event-participant.js`),
   événement existant, non `canceled`/`archive`, non passé ; `eventName` est
   toujours forcé côté serveur depuis le record `events`. Un `eventId` inchangé
   n'est jamais revalidé ni refusé. Fenêtre d'édition `canEditEvent` =
   `reservationEditable`, miroir client/serveur testé en parité. Aucune règle
   API de `events` n'est élargie : l'emprunteur reçoit ses seuls événements
   participants via la réponse `borrower-space.events` (Dexie n'est pas lu pour
   le sélecteur).
5. **Cascades serveur** : à la suppression d'un événement, `asked` (toute date)
   et `accepted` à venir passent `canceled` avec tampon de clôture sans entrée
   `modifications` ; `accepted` commencé et `completed`/`returned`/`archived`
   sont conservés, `eventId` vidé explicitement, snapshot `eventName` gardé ;
   `canceled`/`refused` inchangés. À la suppression d'une équipe, les
   projections des prêts supprimés sont nettoyées pour les événements non
   passés seulement (`dateEnd` vide ou ≥ jour serveur UTC) par l'index
   `loanId` ; les événements passés gardent la trace (`loanId` mort toléré,
   référence faible).
6. **Index `event_materiel.loanId`** ajouté par migration pour la cascade
   d'équipe et les recherches par prêt. Règles API inchangées : la règle
   participant reste la borne grossière des écritures directes ; les écritures
   serveur passent par `$app`.
7. **Collision d'id dérivé d'un header partagé** : lorsqu'un prêt créateur
   change d'événement A→B et que l'id dérivé `loan-header:{loanId}:{nom}` est
   déjà pris dans l'événement cible (header partagé resté dans A avec son
   `loanId`), l'application du plan re-dérive l'id du header créé et le
   `groupId` de ses allocations avec l'événement cible, uniquement en cas de
   collision constatée.

## Alternatives rejetées

- **Serveur ciblé + garde client** : garde deux écrivains ; la garde locale
  s'appuie sur un cache `events` pas encore rempli et l'appariement client
  dépend de l'ordre des lignes.
- **Garde API serveur sur les écritures `event_materiel` des lignes de prêt** :
  les règles PocketBase ne peuvent pas distinguer finement le prêt et son
  contexte d'écriture ; la tolérance des PATCH/DELETE directs reste assumée,
  bornée à ce que la planification suivante rétablit (`quantity`/`status`,
  allocation supprimée).
- **Backfill `to_check` des projections existantes** : mesuré sans objet (aucun
  prêt `asked` lié existant, création membre en `accepted` par défaut, demande
  emprunteur sans `eventId`).
- **Audit des projections orphelines en v1** (en plus du backfill) : écarté —
  aucun cas mesuré ; une projection orpheline éventuelle est tolérée et laissée
  à la planification suivante du prêt ou à une migration dédiée, sans contrôle
  ni audit en v1.
- **Accès emprunteur étendu aux événements de l'équipe prêteuse, aux documents
  ou aux recettes** : élargirait les règles API et les surfaces de visibilité
  hors du besoin (ADR 0029 reste, seul le lien vers un événement dont
  l'emprunteur est déjà participant est admis).
- **Rôle distinct pour l'emprunteur** : le rôle `team_borrowers` hors équipe
  suffit ; pas de troisième nature de compte.
- **Raccourci d'édition de quantité depuis l'événement** : resterait une
  commande serveur sur le prêt ; le verrou de la modale événement est conservé
  (la réservation est la source).

## Conséquences

- Les gestes membres sur un prêt (création, édition d'items, changement
  d'événement A→B, retour, refus/annulation, suppression) et les gestes
  emprunteur (création, édition, annulation, retour, révocation) passent par le
  planificateur dans la transaction du prêt ; la projection arrive au client
  par delta/SSE, comme toute collection synchronisée.
- `MaterielStore` n'écrit plus `event_materiel` ; `EventMaterielStore` ne garde
  que la lecture et les écritures manuelles/participant. La suppression d'une
  allocation liée à un prêt met à jour le prêt local (`stageLoanUpdate`) ou,
  pour un prêt étranger/non chargé, appelle la route `event-loan-reduce`
  (quantité 0) ; aucun succès silencieux sans écriture.
- **Gestes client restants sur une ligne de prêt** : le rattachement
  d'allocation à un autre besoin (`groupId` via `linkToHeader` /
  `reattachAndCleanup`, qui peut supprimer un header auto-créé devenu vide) et
  l'édition de quantité d'un header dans la modale des besoins restent des
  écritures client ; le planificateur ne réécrit sur une allocation existante
  que `quantity`/`status` et ne recrée pas un header supprimé.
- **Tolérance API directe** : un PATCH/DELETE direct d'une allocation par un
  participant n'est pas gardé ; la planification suivante rétablit
  `quantity`/`status` et recrée une allocation supprimée avec son id dérivé,
  mais ne répare ni les autres champs possédés (`groupId`, `name`, `type`,
  `loanId`, `sourceMaterielId`) ni la suppression directe d'un header
  auto-créé.
- La couche d'application du planificateur est portée par les handlers
  (`require(__hooks + "/lib/…")` par handler, contrainte JSVM) ; sa
  factorisation en lib d'application autonome est un chantier de dette
  identifié, distinct du planificateur pur.
- L'index `idx_event_materiel_loanId` est créé par migration ; `generate-types`
  reste sans diff (un index ne change pas les types).

## Conditions de réouverture

- **Besoin d'écrire d'autres champs de la projection des lignes de prêt côté
  client** (au-delà de `who`/`where`/`notes`) ou de modifier la frontière des
  gestes participant (rattachement, quantité de header) : rouvre la décision
  d'écrivain unique et la possession de `groupId`.
- **Exigence de garde serveur sur les PATCH/DELETE directs d'`event_materiel`**
  ou de réparation complète après tolérance API : dépasse les règles API
  grossières et demande une route dédiée ou une règle serveur.
- **Changement de moteur ou de runtime des hooks** (abandon de JSVM/goja ou
  chargement de modules partagés entre handlers) : permet de factoriser la
  couche d'application, jusqu'ici recopiée par contrainte.
- **Extension de l'accès emprunteur** (événements de l'équipe prêteuse,
  documents, recettes, ou rôle distinct) : rouvre ADR 0029 et cet arbitrage.
- **Suppression d'événement avec prêts en cours** : toute évolution de la
  politique d'annulation/détachement des prêts liés ou du nettoyage des
  projections des événements passés rouvre cette décision.

## Amendement 26-12-2026 — frontière des gestes participants et tolérance API

Le point 1 de la décision se lit ainsi : le serveur est l'écrivain unique de
ce qu'il possède réellement — le cycle de vie des lignes de prêt (création,
retrait, ids dérivés, headers auto-créés), les champs dérivés du prêt
(`quantity`/`status` d'une allocation) et l'identité de la ligne (`name`,
`type`, `loanId`, `sourceMaterielId`, `fromTeamName`). Les gestes de
planification événementielle — à quel besoin sert un apport (`groupId`
d'allocation) et combien l'événement en a besoin (`quantity` d'un header,
auto-créé compris) — sont des gestes participants admis sur la projection ;
le planificateur les préserve (`planUpsert` ne réécrit sur une allocation
appariée que `quantity`/`status` et ne réécrit jamais la `quantity` d'un
header existant ; la valeur initiale d'un header auto-créé est la quantité de
l'item du prêt).

Gestes participants admis : `who`/`where`/`notes` ; `groupId` d'une
allocation de prêt (regroupement) ; `quantity` d'un header (besoin) ; la
suppression directe d'un header auto-créé devenu vide par le regroupement
(`reattachAndCleanup`), bornée au marqueur `loanId` — convergente avec le
balayage `sweepEmptyAutoHeaders`, un header manuel vide n'étant jamais
supprimé implicitement. Le rattachement d'un emprunt à un besoin existant
(« Lier à un besoin existant ») porte sur les **allocations** du header
auto-créé : elles sont rattachées à la cible, puis le header vidé est
supprimé. Aucune écriture client de `status` ni de `quantity` d'allocation :
`linkToHeader` ne fixe pas `to_check` sur une ligne de prêt (le statut
d'allocation est dérivé du prêt à chaque planification).

Tolérance API directe, par champ : la planification suivante du prêt rétablit
`quantity`/`status` d'une allocation appariée et recrée une allocation
supprimée (id dérivé) ; elle ne répare ni `name`/`type`/`loanId`/
`sourceMaterielId` d'une allocation existante ni la suppression directe d'un
header auto-créé (l'allocation restante garde un `groupId` pendard, invisible
du regroupement) ; `groupId`, `quantity` de header, `who`/`where`/`notes`
sont participants — ni gardés ni rétablis par conception.

Alternative rejetée : faire du serveur le propriétaire strict de `groupId` et
de la quantité de header (route serveur dédiée, verrou UI sur `isLoanLinked`,
recréation/rattachement du header par `planUpsert`, réécriture du test
contrat de rattachement) — coût élevé pour aucun gain de garantie serveur,
les règles API restant grossières (§ Alternatives rejetées).

Le déclencheur « modifier la frontière des gestes participant (rattachement,
quantité de header) » de § Conditions de réouverture est consommé par cet
amendement ; les autres conditions restent ouvertes. Détail opérant :
[`pocketbase_collections.md`](../pocketbase_collections.md) § Projection
serveur `event_materiel`.

## Références

- Règle opérante : [`pocketbase_collections.md`](../pocketbase_collections.md)
  § Projection serveur `event_materiel`, § Hooks et routes serveur, § Route
  `event-loan-reduce`, § Routes emprunteur et gestion des emprunteurs.
- Génération et parité : `scripts_dev/probe-event-materiel-projection.ts`,
  `scripts_dev/probe-borrower-loan-event-link.ts`,
  `scripts_dev/probe-event-cascades-projection.ts`.
- Flux métier : [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) §
  Projection `event_materiel` et lien emprunteur.
- SPA : [`svelte-app.md`](../svelte-app.md) § Espace emprunteur d'équipe.
