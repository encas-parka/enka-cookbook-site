# 03 — Identité, matériel et suppressions : attentes conditionnelles

Type: task · Status: resolved · Blocked by: none

## But

Convertir les attentes positives de propagation des suites d'identité, de
matériel et du canal de suppressions.

## Fichiers

- `src/lib/stores/__tests__/globalstate-identity-cache.test.ts` (18 waits, 10 positifs)
- `src/lib/stores/__tests__/materiel-store-return-stock.test.ts` (9, 8)
- `src/lib/stores/__tests__/materiel-store-loan-sync.test.ts` (26, 7)
- `src/lib/db-sync/__tests__/deletions-channel.test.ts` (12, 7)

## Règles

- `waitForTick(N)` suivi d'une assertion positive sur le store, Dexie, le
  transport ou les journaux d'appels → condition observée.
- **Assertions d'absence** (très présentes dans `materiel-store-loan-sync` et
  `deletions-channel`) : garder le budget de ticks borné, commentaire
  d'intention si absent.
- `waitForTick(1)` de souscription realtime : garder.
- Aucun test supprimé, aucune assertion retirée, aucun changement de production.
- Ne pas toucher à `CatalogItemRow.svelte` (WIP étranger).

## Critères

- [x] Attentes positives converties sur les quatre fichiers.
- [x] Assertions d'absence et tours de souscription conservés.
- [x] Suites ciblées vertes + check complet (223/0).
- [x] Commit path-scoped `test(stores): await observable state in identity, materiel and deletion suites`.

## Validation

```sh
bunx vitest run src/lib/stores/__tests__/globalstate-identity-cache.test.ts \
  src/lib/stores/__tests__/materiel-store-return-stock.test.ts \
  src/lib/stores/__tests__/materiel-store-loan-sync.test.ts \
  src/lib/db-sync/__tests__/deletions-channel.test.ts
```

Log : `/tmp/agents/tests-waitfortick-identity-materiel.log`.

## Résolution

Commit `6e0d488a` (14-11). 29 attentes converties, 36 conservées ; détail et
écarts d'estimation dans `.scratch/tracker/26-11-14_waitfortick-bridge/run.md`
§ Ticket 03.

## Correctif de revue

Commit `f1d11da5` (14-11). Préconditions d'action extraites en helpers
`waitForLocalLoan` / `waitForLoanProjection` : les chemins d'échec attendent
le prêt local (et sa projection) consommé par l'action, plus un délai. Détail :
`run.md` § Correctif de revue — ticket 03.
