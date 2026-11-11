# Run — audit suite de tests composants (P1)

- **Base** : `89f9032b` — `chore(tracker): record test suite audit and close harness debts`
- **Profil** : delegated
- **Source** : `.agents/plans/26-11-11_audit-suite-tests.md` ; backlog
  `26-11-08_debt_audit-suite-tests.md`
- **Périmètre** : actions de valeur P1 — 10 réécritures de copie, 2–3 tests de
  page, 9 fusions de feuilles. P2 hors run.

## État du monde

- HEAD = base, arbre propre, `.scratch/wip/` vide (aucune concurrence).
- Canon de test : suite complète **189 fichiers / 1412 tests verts, 156 s** au
  run du 11-11 ; typecheck `217 fichiers, 0 erreur, 0 warning`.
- Suite complète refaite **une fois** au HEAD final (portail).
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
| 01 | Réécrire les assertions de copie (10 fichiers) | open |
| 02 | Tests de page / parcours (2–3) | open |
| 03 | Fusionner les tests feuilles (9 fichiers) | bloqué par 02 |

Ordre : 01 → 02 → 03.

## Décisions par ticket

(à remplir par les implémenteurs)

## Constats différés

- P2 : outlier `QuickAddEventCatalogModal` (10,7 s) ; `isolate: false` avec test
  de pollution.
- 18 occurrences `eventsStore` restantes.

## Journal du run

(à remplir)
