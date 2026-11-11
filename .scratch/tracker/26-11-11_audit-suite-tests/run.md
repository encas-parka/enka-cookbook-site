# Run — audit suite de tests composants (P1)

- **Base** : `89f9032b` — `chore(tracker): record test suite audit and close harness debts`
- **Profil** : delegated
- **Source** : `.agents/plans/26-11-11_audit-suite-tests.md` ; backlog
  `26-11-08_debt_audit-suite-tests.md`
- **Périmètre** : actions de valeur P1 — 10 réécritures de copie, 2–3 tests de
  page, 9 fusions de feuilles. P2 hors run.

## État du monde

- **HEAD** : `ca04e72d` (ticket 01 résolu) ; base `89f9032b` ; seed `1dd2979a`.
- Arbre propre, `.scratch/wip/` vide (aucune concurrence).
- Canon de test : suite complète **189 fichiers / 1412 tests verts, 156 s** à
  la base ; ticket 01 : 34/34 + 23/23 ciblés, typecheck `217 fichiers, 0 erreur`.
  Suite complète refaite **une fois** au HEAD final (portail).
- Tickets : 01 résolu (`9e1324b9`, `ed486a14`, `ca04e72d`) ; 02 open ; 03 bloqué.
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
| 02 | Tests de page / parcours (2–3) | open |
| 03 | Fusionner les tests feuilles (9 fichiers) | bloqué par 02 |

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
  cas « zéro saisi = 0, pas null » (5 et 8 tests). `ConfirmModal` passe de 6
  à 4 tests (libellés personnalisables et variant `danger` retirés).
- **Aucun seam parent nécessaire.** Les 10 fichiers se réécrivent sur place ;
  les CTA `LatestRecipesCard` et les boutons `ConfirmModal` sont adressés par
  position dans leur zone, les compteurs par valeur. Rien à créer pour le
  ticket 02 de ce côté.
- **Suites** : 6 fichiers / 34 tests (tier 1), 4 fichiers / 23 tests (tier 2),
  typecheck 217 fichiers / 0 erreur. Logs :
  `/tmp/agents/tests-01-tier1.log`, `/tmp/agents/tests-01-tier2.log`,
  `/tmp/agents/check-01.log`.

## Constats différés

- P2 : outlier `QuickAddEventCatalogModal` (10,7 s) ; `isolate: false` avec test
  de pollution.
- 18 occurrences `eventsStore` restantes.

## Journal du run

- **11-11** — Ticket 01 : réécriture des 10 fichiers. Deux tiers commités :
  `9e1324b9` (dashboard, eventTodo, recipes, teams) et `ed486a14` (ui,
  eventEdit). Ticket passé `resolved`. Prochain : 02 (tests de page), puis 03.
