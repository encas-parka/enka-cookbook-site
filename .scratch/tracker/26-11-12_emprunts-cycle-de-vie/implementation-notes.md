# Notes d'implémentation — carte du code, pièges et antécédents

> Fichier de travail, **non contractuel**. La spec `spec.md` fait foi.
> Objectif : éviter à l'agent d'implémentation de refaire les investigations
> déjà faites (code, tests, domaine, working tree). Scratch : à supprimer quand
> le run est clos et les faits durables reversés dans `docs/`.

## 0. À lire avant d'éditer

- La **spec** est le contrat : cycle de vie, politique champ × phase,
  disponibilité, dossier, liste, labels.
- Les **conventions UI** sont dans `docs/ui-conventions.md` (archétypes, largeurs,
  leftbar, actions navbar, surfaces). Les conventions Svelte/store sont dans
  `docs/svelte-app.md`.
- Le **glossaire** est `CONTEXT.md` : « Emprunt » (domaine), « Réservation »
  (UI), « Retour », « Fiche de retour », « Manquant ».
- Le **schéma et les règles API** sont `docs/pocketbase_collections.md` ; les
  types générés `svelte-app/src/lib/types/pb-generated.ts` font foi.
- Le **lot UI antérieur est commité** dans `32510452` (largeurs/`PageContent`,
  `MaterielTabs`, `HelpAction`/`InfoCollapse`, pages event/document/matériel,
  fiche de retour). La **spec et ces notes** sont commitées dans `89cdf579`
  avec la mise à jour du glossaire. Construire sur cette base ; ne pas reverter
  ces commits. Lire `git status --short` et `git diff` avant la première
  édition.

## 1. État du working tree — ce qui ne nous appartient pas

État attendu au démarrage (vérifié après `32510452` et `89cdf579`) : le working
tree ne doit contenir que le WIP tiers ci-dessous.

- WIP tiers à ne pas toucher :
  `.scratch/tracker/26-11-11_audit-suite-tests/`
  (`issues/02-page-integration-tests.md`, `run.md`) — modifications non
  commitées.
- Non suivis, hors périmètre :
  `svelte-app/src/lib/routes/__tests__/EventLayout.rsvp-journey.test.ts`
  (instable, échec préexistant) et
  `svelte-app/src/lib/routes/__tests__/EventMaterielPage.journey.test.ts`.
- `git status` doit donc montrer ces deux modifications et ces deux fichiers
  non suivis — plus, le cas échéant, la modification de ce fichier. Tout autre
  écart est un travail tiers : le signaler avant d'éditer.
- `.scratch/wip/` est vide. Si un autre agent travaille en parallèle, poser un
  claim avant d'éditer et ne jamais toucher le WIP tiers.
- Ne pas committer ni pusher sans demande explicite. Si commit demandé :
  `git commit --only -- <chemins>`, vérifier `git show --stat HEAD`, exclure les
  fichiers tiers ci-dessus.
- Ce fichier est désormais suivi par git : sa modification est un changement
  comme un autre, à inclure dans le commit path-scoped du lot.

## 2. Carte du code

### 2.1 Routes et pages

| Route | Page | Rôle |
| --- | --- | --- |
| `/dashboard/materiel/:teamId` | `MaterielPage.svelte` | Inventaire, leftbar de filtres matériel, toolbar Catalogue/Ajouter, `MaterielTabs`. |
| `/dashboard/loans/:teamId` | `LoansPage.svelte` | Liste des réservations, cartes, bouton de création actuel, `MaterielTabs`. |
| `/dashboard/loans/:teamId/new` | `LoanEditRoute` → `LoanEditPage.svelte` | Création d'une réservation. |
| `/dashboard/loans/:teamId/loan/:loanId` | `LoanEditRoute` → `LoanEditPage.svelte` | Dossier : réservation + fiche de retour. |
| `/dashboard/loans/return/:loanId` | `LoanReturnPage.svelte` | Redirection historique vers le dossier, `?tab=return`. |
| `/event/:id/materiel` | `EventMaterielPage.svelte` | Import/édition d'un prêt via `CreateLoanModal` (hors périmètre, lien éventuel backlog). |

`LoanEditRoute` remonte la page quand `teamId` ou `loanId` change : un montage =
un emprunt. La logique de vue par défaut ne doit pas s'appuyer sur un état local
qui survivrait à un changement d'identité.

### 2.2 Composants matériel

- `MaterielPage.svelte` : `activeTeamId` dérivé de `route.params.teamId`, équipes
  `teamsStore.myTeams`, `teamMateriels` (owner ou `shareableWith`), filtres
  locaux (`types`, `locations`, `statuses`), `groupByTypeOrder`, accordéon mobile
  `openType`. La navbar ne porte que le titre (`navBarStore.setConfig({ title })`) ;
  la toolbar a « Catalogue » et « Ajouter ».
- `LoansPage.svelte` : `activeTeamId`, `teamLoans` filtrés sur `loan.ownerId`,
  `isOldCompleted` (masque les `completed` depuis ≥ 7 jours),
  `showOldCompleted`, `LoanCard`, handlers `accept/cancel/complete/delete`.
  `onCancel` et `onComplete` sont passés à `LoanCard` mais **jamais utilisés**
  par la carte. Le bouton de création est un `btn-sm` en haut de liste ; l'état
  vide a son propre CTA.
- `LoanCard.svelte` : `timeStatus` (future/current/past), `statusConfig`
  calculé mais **jamais rendu**, `actions` par statut :
  `asked` → Confirmer ; `accepted` → Fiche retour ; `completed` → Fiche retour ;
  `refused`/`canceled` → Supprimer. Crayon d'édition affiché pour tous les
  statuts dès que `onEdit` est fourni. Export toujours présent.
  `getBadgeClass` sur les items d'un `completed` (perdu/cassé → badge).
- `LoanEditPage.svelte` : `teamId`, `loanId`, `isCreate`, `loan`,
  `isLoanFrozen` (`status === completed` ou `endDate < today`), `canReturn`
  (`accepted` ou `completed`), `statusConfig`, onglets locaux `tab`
  (`reservation`/`return`) sans mise à jour d'URL, effet de décision unique
  `tabDecided`, `navActions` (export, save, validate return), `PageBack`,
  leftbar `LoanMaterielFilters` montée seulement si
  `tab === reservation && !isLoanFrozen && (isCreate || loan)`.
  `handleSaved` ouvre le dossier après création ; `handleCancelled` revient à la
  liste.
- `LoanForm.svelte` : cœur du formulaire. `loanStatus` initialisé à `accepted`
  (la création envoie ce statut ; le défaut `asked` du store n'est pas utilisé
  par ce chemin). `isFrozen = mode === edit && (isEndDatePast || loanReturned)` ;
  `isEndDatePast` compare à minuit ; `loanReturned = status === completed`.
  `availableMateriels` dérive de
  `getAvailableMaterielsForPeriod(ownerId, startDate, endDate, loanId)` ;
  `allMaterielsWithAvailability` conserve les items à 0 pour détecter les
  conflits ; `availabilityMap`, `conflictSummary`, `hasConflicts` ;
  `handleSubmit` ouvre `showConflictConfirm` ; `applyConflictResolution` retire
  ou réduit les items de la réservation courante. Le champ « Responsable »
  affiche `globalState.userName` (bug : ce n'est pas le responsable du prêt).
- `LoanReturnForm.svelte` : `isReadOnly = loan.status === completed` ;
  `materielsReturns` initialisé une fois par `loan.id:status` ; validation des
  déclarations ; retour anticipé (`now < endDate`) via `ConfirmModal` ;
  `confirmSubmit` appelle `materielStore.completeLoanWithReturn` ; export
  Markdown ; pas de leftbar.
- `MaterielTabs.svelte` : barre accent Inventaire/Réservation. `activeIndex`
  lit `route.pathname?.startsWith("/dashboard/loans")`. Rendue aujourd'hui par
  `MaterielPage` et `LoansPage` seulement ; le dossier ne la monte pas encore.
- `PageContent.svelte` : `width` `reading` (5xl), `work` (6xl, défaut), `wide`
  (7xl), `full` ; `padded` ; `mx-auto` + `p-4 pb-20`.
- `LeftPanel.svelte` : sticky `top-12 h-[calc(100dvh-3rem)]`, props `icon` et
  `label` pour le FAB mobile. Ne rend rien si `globalState.isDesktop` est faux.
- `MaterielTypeGroup.svelte` : `border-base-300 bg-base-200 h-fit min-w-0 flex-1
  rounded-lg border sm:min-w-sm` ; `flex-wrap` pour les groupes.

### 2.3 Stores

- `MaterielStore.svelte.ts` :
  - `#raw` (`$state`), `#enrichedMateriels` / `#enrichedLoans` (`$derived`),
    `loans` getter, `getLoanById`, `getMaterielById`, `getMaterielsByOwner`,
    `getAvailableMaterielsByOwner`.
  - `getAvailableMaterielsForPeriod(teamId, startDate, endDate, excludeLoanId)`
    soustrait les prêts qui **chevauchent** la période via
    `calculateLoanedQuantityForPeriod`, puis `repairQuantity`.
  - `createLoan` : batch, `status: data.status || "asked"`.
  - `updateLoan` → `#stageLoanWrite` (écrit le prêt + synchronise la projection
    `event_materiel` via `EventMaterielStore`).
  - `acceptLoan` → `updateLoan(status: accepted)`.
  - `refuseLoan` / `cancelLoan` → `#closeLoanWithProjectionCleanup` :
    `eventMaterielStore.stageLoanRemoval(batch, loanId)` + `stageLoanUpdate`
    `status` dans le même lot ; sans event, update unitaire.
  - `completeLoanWithReturn` : pour chaque item, `quantity -= lost`,
    `repairQuantity += broken` (bornes 0), puis `#stageLoanWrite` avec
    `status: completed`, `returnedAt`, `returnNotes`, `materiels`. Aucun statut
    n'est écrit sur `materiel` (ADR 0003).
  - `completeLoan` : update simple `completed` + `returnedAt` (sans projections
    de stock ; utilisé par l'ancienne voie).
  - `deleteLoan` : hard delete + retrait des projections event dans le même lot.
  - `stageLoanUpdate` est la voie sans projection ; `updateLoan` est le seul
    point qui projette. Ne pas appeler `stageLoanUpdate` en croyant projeter.
- `EventMaterielStore.svelte.ts` :
  - `stageLoanRemoval(batch, loanId, eventId?)` retire les lignes de projection.
  - `syncFromLoan(loanId, eventId, items, ...)` met à jour/crée la projection.
  - Les ids `sourceMaterielId`/`loanId` sont des **références faibles texte**
    (ADR 0010), sans usage serveur.
- `GlobalState.svelte` : `userId`, `userName`, `isAuthenticated`, `isDesktop`.
  Le mock `isDesktop: true` est requis pour monter `LeftPanel` en test.
- `NavBarStore` : `title`, `actions` (snippet) ; plus de `stickyLeftPanel`.

### 2.4 Utils et types

- `materiel.utils.ts` :
  - `getLoanStatusConfig` : labels `asked` « En attente », `accepted`
    « Confirmée », `refused` « Refusée », `canceled` « Annulée », `completed`
    « Retour effectué » (à renommer « Retourné »), `archived` « Archivée »,
    `returned` « Retournée ».
  - `calculateLoanedQuantityForPeriod` : `isLoanValid` (`asked`/`accepted`),
    ignore les dates nulles, `doPeriodsOverlap` inclusif, somme les quantités
    des items du matériel.
  - `doPeriodsOverlap(start1, end1, start2, end2)` = `start1 <= end2 && end1 >= start2`
    (inclusif).
  - `enrichMateriel` / `enrichLoanFromDb` / `parseLoanItemsFromDb`.
  - `getMaterielDisplayState`, labels de types, `MATERIEL_TYPE_ORDER`.
- `materiel-list.utils.ts` : `summarizeSelection`, `groupByTypeOrder`,
  `EMPTY_LOAN_FILTERS`, `LoanListFilters`, `loanTypeLabel`.
- `materiel.types.ts` : `MaterielLoanItem` (`materielId`, `materielName`,
  `quantity`, `lostQuantity`, `brokenQuantity`), `EnrichedMaterielLoan`
  (`materielItems` parsé), `EnrichedMateriel`, `MaterielDisplayState`.
- `pb-generated.ts` : `MaterielLoanRecord` (champs listés ci-dessous),
  `MaterielLoanStatusOptions`.

## 3. Comportement actuel et bugs connus

### 3.1 Cycle de vie / gel

- `LoanEditPage.isLoanFrozen` et `LoanForm.isFrozen` gèlent ensemble dates,
  items et annulation dès que `endDate` est passée ou `completed`.
- `LoanForm.isEndDatePast` compare `new Date(endDate) < today` (minuit local).
- La logique d'onglet par défaut de `LoanEditPage` utilise
  `Date.now() > new Date(loan.endDate).getTime()` : le jour de fin, elle bascule
  sur « retour » alors que le formulaire est encore éditable. Incohérence à
  corriger avec la journée calendaire centralisée.
- `canReturn` inclut `completed` mais pas `asked` ; un `?tab=return` explicite
  n'est pas gardé par `canReturn` (un prêt non retournable peut ouvrir la fiche
  de retour).
- `LoanCard` calcule `statusConfig` mais ne le rend pas ; un `completed` peut
  afficher « En cours » via `timeStatus` si ses dates incluent aujourd'hui.
- Le crayon d'édition est affiché pour tous les statuts ; le bouton Supprimer
  est de premier niveau pour `refused`/`canceled`.
- `asked` est bloquant pour la disponibilité (`isLoanValid`) ; aucun parcours
  d'acceptation/refus n'est exposé.
- `returned`/`archived` existent dans le select PB mais ne sont pas produits par
  le flux actuel ; les normaliser en « Retourné » dans la phase.

### 3.2 Dossier

- Les onglets « Réservation / Fiche de retour » sont un état local, sans URL ;
  le bouton retour du navigateur ne revient pas sur l'onglet précédent.
- `MaterielTabs` n'est pas monté sur le dossier ; le dropdown navbar fournit
  déjà la bascule de section.
- La leftbar de filtres matériel est montée sur la vue réservation non figée ;
  elle doit disparaître dès que les items sont figés.
- Le formulaire affiche `globalState.userName` dans « Responsable », pas
  `loan.responsibleName`.
- `LoanEditPage` passe `framed` au `LoanForm` ; les sections sont des cards.
- `LoanReturnForm` n'a pas de chrome propre : la navbar porte l'export et
  « Valider le retour ».

### 3.3 Liste

- Pas de tri ni de filtre ; le seul masquage est `isOldCompleted` (≥ 7 jours).
- `teamLoans` filtre uniquement `ownerId === activeTeamId` ; pas de filtre
  responsable ni pertes/casses.
- `LoanCard` n'affiche pas le statut `statusConfig`, seulement l'icône
  temporelle (et rien pour `past`).
- `onCancel`/`onComplete` sont des props mortes côté carte ; `cancelLoan` et
  `completeLoan` sont donc inaccessibles depuis la liste.
- `handleDeleteLoan` est le seul geste destructif câblé.

### 3.4 Disponibilité

- `calculateLoanedQuantityForPeriod` ne compte que les prêts dont la période
  **chevauche** la période demandée. Un prêt `accepted` échu, non rendu, ne
  bloque pas les périodes futures. C'est la dette prioritaire du run 2.
- `completed` est exclu de `isLoanValid` : un retour libère immédiatement.
  La décision produit est « disponible le jour même de `returnedAt` ».
- `asked` bloque sa période (comportement conservé).
- `returnedAt` est un ISO timestamp ; `startDate`/`endDate` sont des dates.
  Comparer au niveau de la journée locale.

### 3.5 Navigation / chrome

- `MaterielTabs` et le dropdown navbar font la même bascule sur l'inventaire et
  la liste. Le dossier n'a pas `MaterielTabs` aujourd'hui ; le lot le teste.
- `sv-router` intercepte les clics sur les `<a href>` internes et exécute
  `blockNavigation` : le garde de navigation s'applique même aux liens bruts de
  `MaterielTabs`. La redondance est un sujet de lisibilité, pas de perte de
  saisie.
- Les largeurs sont `PageContent` : `work` 6xl pour les listes et pages à
  leftbar, `reading` 5xl pour les documents. Ne pas réintroduire de `container`
  ni de `max-w` ad hoc.
- Une page à leftbar : rangée `flex` sans `gap`, `LeftPanel` sticky, colonne
  `flex-1 min-w-0` portant `PageContent`. Le padding va sur la colonne, pas sur
  la rangée.

## 4. Chemins d'écriture et invariants

| Geste | Store | Effet |
| --- | --- | --- |
| Créer | `createLoan` | Batch `materiel_loan` ; `status` fourni par le formulaire (`accepted`), `responsibleId/Name` = utilisateur courant ; événement optionnel ; projection event si `eventId`. |
| Confirmer | `acceptLoan` → `updateLoan` | `status: accepted` + projection event. |
| Annuler | `cancelLoan` | `#closeLoanWithProjectionCleanup` : retrait des projections event + `status: canceled` dans le même lot. |
| Emprunt non effectué | `cancelLoan` (même chemin) | Même effet ; le libellé et la confirmation portent la différence. |
| Retour | `completeLoanWithReturn` | Stock : `quantity -= lost`, `repairQuantity += broken` ; prêt : `completed`, `returnedAt`, `returnNotes`, `materiels` ; projection event via `#stageLoanWrite`. |
| Supprimer | `deleteLoan` | Hard delete + retrait des projections event. À réserver aux `canceled`/`refused` dans l'UI. |
| Modifier dates/items | `updateLoan` → `#stageLoanWrite` | Écrit le prêt et resynchronise la projection event ; les conflits sont calculés avant. |

Invariants :

- Un item unique par `materielId` et par prêt ; `completeLoanWithReturn` suppose
  l'unicité (un doublon écraserait le premier décrément).
- Les écritures de stock sont **absolues**, pas des deltas : ne pas rejouer un
  retour sans relire l'état courant.
- Un retour « ok » n'écrit aucune ligne de stock ; le matériel est disponible.
- `stageLoanUpdate` ne projette pas ; `updateLoan` projette. Ne pas contourner
  la projection en écrivant directement.
- `materiel_loan` porte des snapshots `ownerName`, `responsibleName`,
  `eventName` : un changement de nom source ne se propage pas.
- Les règles API : list/view/update = `borrowerUser = auth ||
  ownerId.members ~ auth` ; create = `responsibleId = auth ||
  ownerId.members ~ auth` ; delete = `createdBy = auth ||
  ownerId.members ~ auth`. Le nouveau champ est couvert par l'update.

## 5. Schéma et migration

### 5.1 `materiel_loan` (existant)

Champs (`pb-generated.ts`) : `id`, `created`, `updated`, `createdBy`,
`borrowerUser`, `ownerId`, `ownerName`, `responsibleId`, `responsibleName`,
`startDate`, `endDate`, `returnedAt`, `completedAt`, `returnNotes`, `notes`,
`materiels` (JSON), `status`, `eventId`, `eventName`.

Statuts : `asked`, `accepted`, `refused`, `canceled`, `returned`, `completed`,
`archived`.

### 5.2 Nouveau champ

- `expectedReturnDate` : **date, nullable**, sur `materiel_loan`.
- Migration PocketBase dédiée dans `pocketbase/pb_migrations/`, timestamp
  supérieur au dernier (`1793729545`). Pattern : `migrate((app) => { const c =
  app.findCollectionByNameOrId("materiel_loan"); c.fields.add(new
  DateField({ name: "expectedReturnDate", required: false })); app.save(c); },
  (app) => { ... })`. Vérifier l'API JSVM avec la skill
  `pocketbase-best-practices` avant d'écrire.
- Pas de nouvelle règle API : l'update existant couvre le champ.
- Régénérer les types : `cd svelte-app && bun run generate-types`
  → `src/lib/types/pb-generated.ts`.
- Le champ est optionnel et rétrocompatible : `null` pour les prêts existants ;
  l'import Appwrite → PB le copie ; aucune résolution d'id.
- Respecter `scripts_dev/doc_migrationPb.md` § Contrat de migrabilité.

## 6. Tests : harnais, seams, prior art

### 6.1 Commandes

- Depuis `svelte-app/` : `bun run test` (vitest), `bun run check`
  (svelte-check + tsc).
- Depuis la racine : `bun run check` (TS seul), `bun run check:app` (gate
  complet), `bun run check:cycles` (seulement si l'ordre d'import ou la
  topologie changent ; 4 cycles tolérés dans
  `svelte-app/scripts/cycles-baseline.json`).
- Formatter : `bun fmt <fichiers du diff>` (bun natif ; prettier désinstallé).
- Logs : `mkdir -p /tmp/agents` puis
  `cd svelte-app && bun run test > /tmp/agents/tests-loans.log 2>&1` ; si la
  redirection est refusée, `bun run test 2>&1 | tee /tmp/agents/tests-loans.log | tail -n 30`.
  Lire ensuite par `grep`/`tail`, jamais tout le log dans le terminal.

### 6.2 Harnais existant

- `$lib/test/mount-svelte` : `mountSvelte`, `cleanupSvelte`, `getByText`,
  `queryByText`, `setInputValue`, `setSelectValue`. `flushSync` de Svelte.
  jsdom ne fait pas de layout : les assertions portent la structure et le texte,
  jamais le CSS (ADR 0004).
- `$lib/stores/__tests__/harness/` :
  - `stub-pb` : `FakePocketBase`, `currentFakePb()`, `pbDate`.
  - `wait-for-condition`, `wait-for-tick`.
  - `reset` : `resetTestState`.
  - `fixtures` : `makeEvent`, `makeLoanRecord`, `makeMaterielRecord`, `T0`,
    `TEST_LOAN_ID`, `TEST_TEAM_ID`, `TEST_MATERIEL_ID`.
  - `seed-dexie` : `clearDexie`.
- Pattern store : `vi.mock` de `GlobalState.svelte` et `pocketbase` **avant**
  l'import du store (hoisting Vitest), fake-indexeddb, `currentFakePb`,
  `waitForTick`, seeding Dexie.
- Pattern journey (`EventEditPage.journey.test.ts`) : mocks hoistés des stores,
  `mountSvelte`, `flushSync`, `waitForCondition`, `currentFakePb().seed(...)`,
  `db.*.put(...)`, `waitForTick(3)`, assertions sur le texte et les disabled.
- Tests de store existants à réutiliser :
  `materiel-store-return-stock.test.ts` (disponibilité, retour, réparation),
  `materiel-store-loan-sync.test.ts` (prêt ↔ event_materiel, resync),
  `materiel-store-delete.test.ts`, `materiel-store-identity.test.ts`.
- Tests d'utils : `materiel.utils.test.ts`, `materiel-list.utils.test.ts`.

### 6.3 Pièges de test

- `LeftPanel` ne rend rien si `globalState.isDesktop` est faux → mocker
  `isDesktop: true` (précédent : `EventCreatePage.email-flag.test.ts`).
- `MaterielTabs`/`EventTabs` lisent `route.pathname` → mocker un `pathname`
  (garde `0` ajoutée dans `EventTabs`).
- `LoanEditRoute` remonte la page au changement d'identité ; tester la création
  et le dossier avec des `loanId` distincts.
- `UnsavedChangesGuard`/`blockNavigation` : `sv-router` intercepte les liens
  internes ; le garde s'exécute.
- Un `$effect` qui arme un timer doit retourner son `clearTimeout` (sinon il
  tire après le démontage jsdom).
- Ne pas écrire de sync/Dexie depuis un `$effect` qui lit les mêmes données :
  handler, `onMount`, orchestrateur, ou `untrack()` + garde.
- Le test RSVP tiers est instable : ne pas le réparer, il n'appartient pas au
  lot.

## 7. Conventions et pièges UI/Svelte

- Svelte 5 : `$props`, `$derived`, `$state`, `$bindable` ; pas de `export let`.
  Une valeur `$state` relue tard doit passer par `$derived`.
- Champs PB : `id`, `created`, `updated` (pas `$id`, `$createdAt`).
- Requêtes : `pb.filter('champ = {:val}', { val })`, pas `Query.equal`.
- Icônes : `@lucide/svelte`, jamais `lucide-svelte`.
- `overflow-x-hidden` casse `sticky` → `overflow-x-clip`.
- `LeftPanel` sticky hérite du padding/centrage du conteneur : la rangée doit
  être à la racine de la page ; le padding va sur la colonne de contenu.
- `card-body` DaisyUI n'espace que de 8 px : les `h2.card-title` ont besoin de
  `mb-4` explicite.
- `min-w-sm` sur un composant partagé déborde en mobile :
  `min-w-0 sm:min-w-sm`.
- Un seul CTA plein par zone ; les actions secondaires restent `ghost`/`link`.
- Actions navbar : contexte/export à gauche, primaire à droite ; spinner sur le
  primaire en cours.
- Surfaces : N1 pour un objet autonome, N2 `base-200` pour un groupe dans une
  carte, fieldset **surface** pour un panneau de filtres, fieldset
  **séparateur** pour une fiche de consultation. Voir
  `docs/ui-conventions.md` § Surfaces.
- `bun check` depuis `svelte-app/` exécute le script local (svelte-check + tsc) ;
  depuis la racine, `bun run check` est TS seul. Le gate complet est
  `bun run check:app`.

## 8. Ordre d'implémentation suggéré

### Run 1 — UI du cycle de vie

1. **Seam domaine** : module pur `loan-lifecycle` (phase, politique d'édition,
   annulation/retour/non-effectué, suppression). Tests unitaires avant l'UI.
2. **Store** : exposer les gestes manquants (annulation depuis la carte,
   suppression encadrée), corriger le responsable affiché, vérifier les
   projections event.
3. **Liste** : `LoanFilters` (phase, responsable, pertes/casses), badge de phase,
   tri, actions de carte, menu secondaire, suppression encadrée.
4. **Dossier** : vue par défaut par phase, bouton header, suppression des
   onglets internes, leftbar conditionnelle, annulation dans la carte Période,
   « Emprunt non effectué ».
5. **Chrome** : action navbar « Nouvelle réservation » sur inventaire et liste,
   « Ajouter du matériel », `MaterielTabs` sur le dossier (test), labels.
6. **Tests UI** : `LoanEditPage` journey, `LoansPage` filtres/actions, puis
   click-through.

### Run 2 — Retard et disponibilité

1. Migration `expectedReturnDate` + types.
2. Champ dans le type/UI ; geste « Annoncer un retour tardif ».
3. `getAvailabilityEnd` : `returnedAt` dispo le jour même, `expectedReturnDate
   + 1`, `endDate + 1`, `unbounded`.
4. Liste des réservations impactées (`accepted` puis `asked`, tri par date).
5. Tests store de disponibilité et de conflits, puis click-through.

Le seam de domaine est le seul nouveau ; les seams store et UI existent déjà.
Écrire les tests du module pur d'abord, puis les tests store, puis l'UI.

## 9. Points à vérifier au click-through

- `MaterielTabs` + « Retour aux réservations » sur le dossier : redondance
  assumée, à réévaluer.
- Poids du bouton de bascule : primaire pour l'action attendue, secondaire pour
  la consultation.
- Leftbar de la liste vs barre compacte : la leftbar est retenue pour
  l'homogénéité de largeur.
- Libellé de l'annulation le jour J : « Annuler la réservation » (avec
  confirmation « aucun matériel retiré aujourd'hui ») vs « Emprunt non
  effectué ».
- Tri par urgence : retard, en cours, à venir, retourné, annulée.
- « Retourné » vs « Retour effectué ».
- `returnedAt` : disponibilité le jour même ; `endDate`/`expectedReturnDate` :
  première disponibilité le lendemain.
- Projection event après annulation et après retour.
- `asked` : retrait possible, pas de nouveau flux d'acceptation/refus.
- Responsable réel dans le formulaire.
- Absence de scroll horizontal, drawer mobile, lisibilité des badges.

## 10. Ce qu'il ne faut pas faire

- Ne pas réimplémenter un pickup explicite, des rôles, des notifications ou un
  cron dans ce lot : backlog.
- Ne pas ajouter d'ADR pré-implémentation ; la spec est scratch.
- Ne pas supprimer `MaterielTabs` du dossier avant le click-through : c'est un
  test assumé.
- Ne pas toucher aux fichiers WIP tiers ni aux tests instables listés en §1.
- Ne pas committer/pusher sans demande ; commits path-scoped uniquement.
- Ne pas mettre de chemins de fichiers ni de snippets dans `spec.md` : les
  détails de code vivent ici.

## 11. Docs et skills utiles

- `CONTEXT.md` — glossaire.
- `docs/ui-conventions.md` — archétypes, largeurs, leftbar, actions navbar,
  surfaces.
- `docs/pocketbase_collections.md` — schéma, règles API, relations vs
  références faibles.
- `docs/svelte-app.md` — stack, routing/guards, conventions de store, canons de
  vérification.
- `docs/flux-session.md` — boot, login, resync.
- `docs/adr/0003` (stock), `0004` (tests composants), `0006` (suppressions),
  `0010` (références faibles), `0007`/`0008` (sync/realtime).
- `svelte-app/src/lib/db-sync/README.md` — flux pb-sync, invariant d'identité du
  cache.
- `scripts_dev/doc_migrationPb.md` — pipeline et contrat de migrabilité.
- Skills : `pocketbase-best-practices` (backend), `svelte5-best-practices` (UI),
  `form-patterns` (DaisyUI), `browser-clickthrough` (recette), `implement`/`tdd`
  selon le mode de travail.
