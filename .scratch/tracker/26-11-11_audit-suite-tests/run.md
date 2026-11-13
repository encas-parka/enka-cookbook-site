# Run — audit suite de tests composants (P1)

- **Base** : `89f9032b` — `chore(tracker): record test suite audit and close harness debts`
- **Profil** : delegated
- **Source** : `.agents/plans/26-11-11_audit-suite-tests.md` ; backlog
  `26-11-08_debt_audit-suite-tests.md`
- **Périmètre** : actions de valeur P1 — 10 réécritures de copie, 2–3 tests de
  page, 9 fusions de feuilles. P2 hors run.

## État du monde

- **HEAD final** : ce commit de rapport, après `4a50c069` ; base
  `89f9032b`. Commits du run : `77f14a10`, `cb684946`, `4878469d`,
  `10761c94`, `2125c79c`, `0a0d2acc`, `18380937`, `0f2d5b0d`, `4a50c069`.
- **WIP utilisateur commité hors tickets** : de `78ab9c3b` à `b601e3af`
  (9 commits, après le tier 1 `64e590d9`) — cadres de page, barre d'onglets
  event (`78ab9c3b`), `FilterChips`, aide contextuelle, cycle de vie des
  emprunts. Tests associés : `LoansPage.journey`, `LoanEditPage.journey`,
  `LoanCard`, `LoanFilters`, `LoanReturnForm`, `FilterChips`, `PageHeader`,
  `InfoCollapse`. `32510452` a retiré `EventDocumentsFieldset` (et son test)
  et la partie documents de `EventEditPage.journey.test.ts`.
- **WIP doc utilisateur non commité** :
  `.scratch/tracker/26-11-12_emprunts-cycle-de-vie/implementation-notes.md` —
  laissé tel quel, non commité.
- **Arbre** : propre hors ce doc utilisateur ; aucun claim WIP.
- **Canon complet à HEAD final** : **194 fichiers / 1508 tests / 157,5 s**
  (`/tmp/agents/tests-03-full.log`) — mesure de revue 1506 tests / 165 s
  avant les deux assertions ajoutées. Typecheck **223 fichiers / 0 erreur**
  (`check-03-review-fix.log`). Cycles : 0 nouveau runtime.
- **Comptes de parcours** : `EventEditPage.journey` 2, `EventMaterielPage.journey`
  7, `EventLayout.rsvp-journey` 2, `MaterielPage.journey` 2.
- Tickets : 01 résolu (`9e1324b9`, `ed486a14`, `ca04e72d`) ; 02 résolu
  (`64e590d9`, `f8ada471`, `31445db6`, `13f6a227`, `9910f19b`, `d65d8fbf`,
  `4075ab5b`) ; 03 résolu (`77f14a10`, `cb684946`, `4878469d`, `10761c94`,
  `18380937`, `0f2d5b0d`, `4a50c069`).
- Pas de push, pas de deploy.

## Faits et décisions

- **Gate ADR 0004** : copie, placeholder, tooltip, classe CSS décorative ne
  sont pas des contrats. On asserte le comportement, le rôle ou la sémantique.
  Un libellé produit, s'il est réellement contractuel, vit **une fois** au
  niveau page, jamais dupliqué par composant.
- « Tous vos événements » est la référence produit ; le titre n'est pas testé.
- jsdom : pas de layout ; une interaction déléguée fiable par montage sur un
  composant qui réassigne une prop `$bindable` ; `flushSync()` après un clic
  qui change l'état ; chaînes async attendues par condition
  (`waitForCondition`), jamais par un nombre de ticks figé.
- Pas de snapshots.
- Harnais disponibles : `mountSvelte` / `cleanupSvelte` / `getByText`
  (`src/lib/test/mount-svelte.ts`), `bindableProps`, `resetTestState`
  (`stores/__tests__/harness/reset.ts`), `mockEventsStoreModule`
  (`stores/__tests__/harness/mock-events-store.ts`), `stub-pb`, `fixtures`,
  `waitForCondition`, `waitForTick`, `modal-harness`.
- `eventsStore` : 18 occurrences de mock restantes (tests stores/composants),
  hors périmètre de ce run — migration opportuniste.

## Tickets

| # | Ticket | État |
|---|---|---|
| 01 | Réécrire les assertions de copie (10 fichiers) | résolu |
| 02 | Tests de page / parcours (2–3) | résolu (édition, matériel, RSVP ; `[!]` documents) |
| 03 | Fusionner les tests feuilles (9 fichiers) | résolu |

Ordre : 01 → 02 → 03.

## Décisions par ticket

### 01 — Réécrire les assertions de copie (résolu)

- **Une seule couture de composant** : `ExternalEventsCard.svelte` expose
  `data-scope="all" | "external"` sur le bouton de bascule. La copie du
  toggle ayant disparu du test, il fallait un sélecteur indépendant du
  libellé : les autres candidats étaient une classe CSS (`btn-link`) ou
  l'ordre des boutons, tous deux plus fragiles. Le marqueur est le « jeu de
  données » explicitement visé par le ticket.
- **Compteurs par valeur** : `ExternalEventsCard` (`h2 + p`, `^3` → `^2`),
  `TeamCard` (`\b2\b` / `\b1\b`), `EventTodoItem` (`2/2`, `0/2`),
  `EventRecipeCard` (`\b80\b`, `\b100\b`). Un changement de wording
  (singulier/pluriel, « couverts », « membres ») ne rougit plus.
- **Sélecteurs sans copie** : `[role="button"]` (cartes), `[role="status"]`
  (alerte vide), `button` unique (relance en état d'erreur), ordre des
  boutons d'en-tête/pied pour les CTA `LatestRecipesCard` et
  `ConfirmModal` (libellés fournis en props par le harnais). Les titres
  d'action (`Marquer fait`, `Modifier la tâche`, `Quitter l'équipe`) restent
  des sélecteurs : ce sont des actions, pas des assertions de libellé.
- **États dérivés conservés par le comportement** : dans `EventTodoItem`, les
  assertions `.line-through` / `shadow-success/40` / `.text-warning` sont
  parties ; la tâche faite est couverte par la bascule `done → todo`
  (`updateTodo { status: "todo" }`), le sous-effectif par le compteur `0/2`.
- **`null` vs `0` renforcé** : `PriceInput` et `QuantityInput` ont gagné un
  cas « zéro saisi = 0, pas null » (5 et 7 tests). `ConfirmModal` passe de 6
  à 4 tests (libellés personnalisables et variant `danger` retirés).
- **Aucun seam parent nécessaire.** Les 10 fichiers se réécrivent sur place ;
  les CTA `LatestRecipesCard` et les boutons `ConfirmModal` sont adressés par
  position dans leur zone, les compteurs par valeur. Rien à créer pour le
  ticket 02 de ce côté.
- **Suites** : 6 fichiers / 34 tests (tier 1), 4 fichiers / 23 tests (tier 2),
  typecheck 217 fichiers / 0 erreur. Logs :
  `/tmp/agents/tests-01-tier1.log`, `/tmp/agents/tests-01-tier2.log`,
  `/tmp/agents/check-01.log`.

### 02 — Tests de page / parcours (résolu)

- **Trois fichiers de parcours**, un par tier :
  `routes/__tests__/EventEditPage.journey.test.ts` (`64e590d9` + nettoyage
  `13f6a227`), `routes/__tests__/EventMaterielPage.journey.test.ts`
  (`f8ada471`), `routes/__tests__/EventLayout.rsvp-journey.test.ts`
  (`31445db6`).
- **Seams réelles** : vraie page/layout, vrais `eventsStore`,
  `eventMaterielStore`, pb-sync et Dexie, sur `stub-pb`. Doublés uniquement :
  route, session, équipes, recettes, navbar, status bar, toast (tiers 1–2),
  `MaterielStore` (inventaire d'équipe, hors contrat). Aucun mock
  `eventsStore` écrit à la main ; `teamdocsStore` a quitté le tier 1 avec le
  retrait du fieldset documents.
- **Tier 1 — édition** (2 tests, `2/2` verts) : invité non confirmé → lecture
  seule, aucun verrou créé ; éditeur → verrou pris, renommage, écriture
  confirmée côté serveur ET dans le store, titre relu, verrou rendu. Piège
  mesuré : `handleNameInput` attend `startEditing()`, donc une saisie pendant
  l'acquisition du verrou est perdue — attendre le mode édition (bouton
  Enregistrer rendu) puis l'état dirty (bouton actif) avant de cliquer.
- **Critère « édition + documents » : `[!]`.** `32510452` a supprimé
  `EventDocumentsFieldset` et son test, et l'a retiré d'`EventEditPage` : le
  parcours combiné n'existe plus. Les documents vivent désormais dans l'onglet
  « Documents » (`/event/:id/documents`, `EventDocumentsPage`) et dans les
  blocs `EventDocumentsBloc` des pages (`materiel` notamment). Cette surface
  est déjà couverte au niveau page par `EventDocumentsPage.init-failure`
  (ouverture + relance), `EventDocumentEditPage.edit-gate` (gate + refus
  d'écriture) et `EventDocumentCreatePage.create-gate` — vérifiés verts à HEAD
  (3 fichiers / 6 tests). Aucun composant ni test supprimé n'a été restauré.
- **Tier 2 — allocation + liveQuery** (4 tests, `4/4` verts) : allocation
  confirmée depuis la modale de la page → store + serveur + rendu ; row
  distante livrée par `emit("event_materiel", "create", …)` → cache + bridge +
  page ; tri par nom, filtre type + retrait du badge, deux filtres + remise à
  zéro. Piège mesuré : `LeftPanel` portale le drawer si
  `globalState.isDesktop` est faux — la session de test doit être desktop pour
  que les filtres soient dans la cible montée. Les deux clics de filtre dans
  un même montage sont fiables sur cette page (état possédé par la page).
- **Tier 3 — RSVP** (2 tests, `2/2` verts) : layout de route réel (barre
  d'onglets comprise) + vrai store ; accepter → entrée `accepted` confirmée
  côté serveur, statut `accepted`, bandeau fermé, édition ouverte ; refuser →
  `declined`, bandeau conservé (retour possible), édition refusée. La
  sous-page est un snippet inerte. Deux ajustements de reprise : le mock de
  route fournit `pathname` (`EventTabs` lit l'onglet actif) et l'attente porte
  sur l'entrée **confirmée côté serveur**, pas seulement sur l'optimiste du
  store.
- **Mapping ticket 03** (feuille → assertion parente → fichier parent) :

| Fichier feuille | Assertion parente | Fichier de test parent |
|---|---|---|
| `eventMateriel/EventMaterielControls` | tri par nom réordonne ; badge retiré ; `Réinitialiser` à 2 filtres ; snippet `addAction` rendu | `routes/__tests__/EventMaterielPage.journey.test.ts` (`f8ada471`) |
| `eventMateriel/EventMaterielFilters` | cocher un type filtre la liste ; retrait du badge restaure ; remise à zéro à 2 filtres | `routes/__tests__/EventMaterielPage.journey.test.ts` |
| `teamMatos/MaterielFilters` | **seam toujours absente** : `MaterielPage` existe (avec `MaterielTabs`) mais n'a pas de test de page ; ticket 03 crée ce parcours ou garde la feuille | `routes/__tests__/MaterielPage…` (à créer) |
| `teams/TeamFormFields` | nom/description/ville remontés, compteurs, disabled, Entrée, bandeau admins | `teams/__tests__/CreateTeamModal.test.ts` / `TeamDetailModal.test.ts` (existants) |
| `ui/CheckboxBadge` | coché → filtre appliqué ; clic → parent ; désactivé à couvrir | `routes/__tests__/EventMaterielPage.journey.test.ts` ; `teamMatos/__tests__/LoanFilters.test.ts` (WIP utilisateur) couvre deux cases contrôlées au parent emprunts |
| `ui/RadioBadge` | sélection unique dans le groupe (coche/trait = présentation) | `teamMatos/__tests__/MaterielForm.test.ts` (existant, à compléter : il n'asserte pas encore le groupe) |
| `ui/RadioBadgeGroup` | cliquer un item sélectionne son id ; disabled | `teamMatos/__tests__/MaterielForm.test.ts` (à compléter) |
| `ui/RetryNotice` | état d'erreur → `Réessayer` → reprise (message = copie, click-through) | `routes/__tests__/EventDocumentsPage.init-failure.test.ts`, `EventTodosPage.init-failure.test.ts` (existants) |
| `ui/Suggestions` | **correction d'audit confirmée** : parent ≠ `AutocompleteInput`. Parents réels : `StoreInput`/`WhoInput` (via `EventMaterielForm`), `AddProductModal`, `InviteMembersForm`, `MaterielForm`. Aucun ne peint `maxSuggestions`/`disabled` : ticket 03 ajoute ces assertions à un parent ou garde la feuille | `eventMateriel/__tests__/EventMaterielForm.test.ts` / `teams/__tests__/InviteMembersForm.test.ts` / `eventProducts/__tests__/AddProductModal.test.ts` |

> **As-built (03)** : deux erreurs dans ce mapping — `InviteMembersForm`
> importe `Suggestions` sans le rendre (pas un parent) et `EventMaterielForm`
> utilise `MaterielNameSuggest`, pas `StoreInput`/`WhoInput`. `MaterielFilters`
> importe `RadioBadgeGroup` sans le rendre : le seul parent réel du groupe est
> `MaterielForm`. Voir le mapping as-built du § 03.

- **`FilterChips` ne supersède pas les feuilles.** Le nouveau primitif contrôlé
  (testé par `ui/__tests__/FilterChips.test.ts`) sert les facettes de
  `ProductsFilters` et `LoanFilters`, mais `CheckboxBadge` reste utilisé dans
  `EventMaterielFilters`, `EventTodoItem`, `RecipeFilters`, `MaterielFilters`,
  `LoanMaterielFilters`, `LoanFilters` et `BtnGroupCheck` ; `RadioBadgeGroup`
  reste utilisé dans `MaterielForm` (seul parent réel ; `MaterielFilters`
  l'importait sans le rendre, import mort retiré au 03). Aucune des deux
  feuilles ne peut être supprimée au motif que `FilterChips` existe.
- **Suites et logs** : 3 fichiers / 8 tests verts —
  `/tmp/agents/tests-02-all.log` ; pages documents existantes 3 fichiers /
  6 tests verts — `/tmp/agents/tests-02-docs.log` ; typecheck `223 fichiers,
  0 erreur` — `/tmp/agents/check-02.log`.

### 03 — Fusionner les tests feuilles (résolu)

- **Neuf feuilles supprimées, aucune conservée.** Chaque assertion parente a
  été ajoutée (ou vérifiée) avant la suppression, puis le comportement a été
  cassé dans le composant pour prouver le rouge du parent, puis restauré
  (fichiers source identiques à HEAD après restauration, vérifié par `git diff`).
- **Mapping as-built** — feuille → assertion parente → fichier parent →
  preuve de rouge :

| Feuille | Assertion parente | Fichier parent | Preuve de rouge |
|---|---|---|---|
| `eventMateriel/EventMaterielControls` | tri type/nom/lieu réordonne ; `Réinitialiser` absent à 1 filtre, présent à 2 et opérant ; `addAction` rendu ; badges retirables | `routes/__tests__/EventMaterielPage.journey.test.ts` | `tests-03-tier1-red.log` |
| `eventMateriel/EventMaterielFilters` | recherche filtre ; type/statut/qui/où filtrent ; case cochée ; sections vides absentes ; `Effacer` restaure | idem | idem |
| `teamMatos/MaterielFilters` | six états proposés ; un état filtre puis se retire ; cumul (OU) ; `Effacer` restaure | `routes/__tests__/MaterielPage.journey.test.ts` (nouveau) | `tests-03-tier3-red.log`, `tests-03-tier3-red-reset.log` |
| `teams/TeamFormFields` | nom/description/ville dans le payload ; Entrée ; pas d'`isPublic` ; champs verrouillés non-owner | `teams/__tests__/CreateTeamModal.test.ts`, `TeamDetailModal.test.ts` | `tests-03-tier2-red1.log` |
| `ui/CheckboxBadge` | coché, délégation unique, désactivé ; onchange → filtre appliqué | `ui/__tests__/BtnGroupCheck.test.ts`, `EventMaterielPage.journey.test.ts` | `tests-03-tier1-red.log` |
| `ui/RadioBadge` | sélection unique dans le groupe → type du payload | `teamMatos/__tests__/MaterielForm.test.ts` | `tests-03-tier2-red1.log` |
| `ui/RadioBadgeGroup` | clic sélectionne l'id → type du payload | idem | `tests-03-tier2-red2.log` |
| `ui/RetryNotice` | message + relance ; bouton verrouillé pendant la relance (`deferFetch`) | `routes/__tests__/EventTodosPage.init-failure.test.ts`, `EventDocumentsPage.init-failure.test.ts` | `tests-03-tier3-red.log` |
| `ui/Suggestions` | clic → champ lieu/magasin ; `maxSuggestions` défaut 15 ; chemin `Infinity` (20 types) ; valeur courante désactivée ; toutes les puces de type désactivées pendant une soumission en vol | `teamMatos/__tests__/MaterielForm.test.ts`, `eventProducts/__tests__/AddProductModal.test.ts` | `tests-03-tier2-red3.log`, `tests-03-tier2-red4.log`, `tests-03-review-red-disabled.log`, `tests-03-review-red-cap.log` |

- **Assertions retirées au gate ADR 0004** (présentation, sans conséquence) :
  classe `btn-active`, libellé « Filtres : », compteurs de caractères,
  bandeau admins, badge numérique, tooltip, coche/trait discontinu, titre de
  `Suggestions`.
- **Branches `disabled`** : `EventMaterielFilters.disabled` est atteignable
  (page en chargement) mais sans conséquence de données — non asserté.
  `RadioBadge`/`RadioBadgeGroup` : aucun parent ne passe `disabled = true`
  (`MaterielForm` ne modifie jamais `loading` ; `MaterielFilters` importait le
  groupe sans le rendre) — non asserté. `CheckboxBadge.disabled` est couvert
  par `BtnGroupCheck` ; `RetryNotice.retrying` par la relance en vol des
  todos ; `Suggestions.disabled` global par `AddProductModal` pendant une
  soumission en vol.
- **`Suggestions`** : `maxSuggestions` est porté par le défaut de
  `MaterielForm` (20 lieux → 15 puces) et par le chemin `Infinity`
  d'`AddProductModal` (20 types → 20 puces) ; `disabled` global couvert
  pendant la soumission (write en vol), valeur courante désactivée dans
  `StoreInput`. **`[!]` sur le `title`** : aucun parent de production ne le
  passe (prop morte), l'assertion de copie est retirée.
- **Imports morts corrigés** (`10761c94`) : `RadioBadgeGroup` dans
  `MaterielFilters.svelte` et `Suggestions` dans `InviteMembersForm.svelte`
  n'étaient importés par aucun template.
- **Suites et logs** : tier 1 — 2 fichiers / 12 tests verts
  (`/tmp/agents/tests-03-tier1-green.log`) ; tier 2 — 4 fichiers / 34 tests
  (`...-tier2-green.log`) ; tier 3 — 3 fichiers / 4 tests
  (`...-tier3-green.log`, documents inclus) ; chore — 2 fichiers / 14 tests
  (`...-chore.log`) ; revue — 4 fichiers / 24 tests (`...-review-fix.log`) ;
  suite complète 194 / 1508 (`...-full.log`). Typecheck `223 fichiers,
  0 erreur` à chaque tier et à la revue.
- **Revue de fin de run** (`18380937`, `0f2d5b0d`, `4a50c069`) :
  `Suggestions.disabled` global et chemin `Infinity` couverts au parent
  (`AddProductModal`), preuves de rouge
  `tests-03-review-red-disabled.log` / `...-red-cap.log` ; set complet des
  options de type asserté dans `MaterielForm` — 8 libellés réels (la consigne
  de revue disait « les 4 ») ; imports morts `pbDate`/`T0` retirés
  d'`EventEditPage.journey` ; référence de ticket retirée du commentaire
  `RecipeAlternatives` (intention conservée) ; canons : « état dérivé **à
  conséquence** » restauré, pièges `LeftPanel` desktop et `EventEditPage`
  mode édition/dirty ajoutés. Comptes corrigés : `QuantityInput` 7 (pas 8),
  « 10 fichiers de copie » (pas 9) dans le plan d'audit et le backlog.
- **Commits 03** : `77f14a10`, `cb684946`, `4878469d`, `10761c94`,
  `18380937`, `0f2d5b0d`, `4a50c069`.

## Constats différés

- P2 : outlier `QuickAddEventCatalogModal` (10,7 s) ; `isolate: false` avec test
  de pollution.
- 18 occurrences `eventsStore` restantes.

## Journal du run

- **11-11** — Ticket 01 : réécriture des 10 fichiers. Deux tiers commités :
  `9e1324b9` (dashboard, eventTodo, recipes, teams) et `ed486a14` (ui,
  eventEdit). Ticket passé `resolved`. Prochain : 02 (tests de page), puis 03.
- **11-11** — Ticket 02 : trois parcours écrits. Tier 1 commité (`64e590d9`,
  `EventEditPage.journey.test.ts`), typecheck vert. Tier 2 vert mais non commité.
  Tier 3 rouge. **STOP** : des modifications tierces non commitées sont
  apparues pendant le run sur les pages/layout testés ; reprise après
  arbitrage de la concurrence.
- **13-11** — Ticket 02 repris après décision A : le WIP utilisateur est
  commité (`78ab9c3b..b601e3af`). Tiers 2–3 rejoués verts sur le nouveau
  layout, tier 1 nettoyé des restes documents, mapping ticket 03 requalifié.
  Commits `f8ada471`, `31445db6`, `13f6a227`. Ticket passé `resolved` avec
  `[!]` documents (fieldset supprimé par `32510452`).
- **13-11** — Ticket 03 : les neuf feuilles fusionnées en trois tiers,
  preuves de rouge par composant, aucune feuille conservée. Commits
  `77f14a10`, `cb684946`, `4878469d`, puis `10761c94` (imports morts).
  Parcours `MaterielPage.journey.test.ts` créé pour la seam inventaire ;
  ticket passé `resolved`.
- **13-11** — Revue de fin de run : couverture `Suggestions` complétée au
  parent (`disabled` global pendant la soumission, chemin `Infinity`),
  set complet des options de type, hygiène des imports/commentaires,
  canons complétés (`à conséquence`, pièges `LeftPanel` et `EventEditPage`).
  Commits `18380937`, `0f2d5b0d`, `4a50c069` + ce rapport ; suite complète
  194 / 1508 / 157,5 s.
