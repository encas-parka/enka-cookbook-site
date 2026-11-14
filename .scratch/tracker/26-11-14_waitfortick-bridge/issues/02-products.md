# 02 — Suites products : attentes conditionnelles

Type: task · Status: resolved · Blocked by: none

## But

Convertir les attentes positives de propagation des stores produits en
`waitForCondition`, sans changer les contrats.

## Fichiers

- `src/lib/stores/__tests__/products-store-create.test.ts` (24 waits, 10 positifs)
- `src/lib/stores/__tests__/products-store-update-upsert.test.ts` (17, 9)
- `src/lib/stores/__tests__/products-store-url-filters.test.ts` (10, 6)

## Règles

- `waitForTick(N)` suivi d'une assertion positive sur `productsStore`, Dexie,
  le transport ou les journaux d'appels → condition observée.
- Les assertions d'absence et les `waitForTick(1)` de souscription restent.
- Aucun test supprimé, aucune assertion retirée, aucun changement de production.
- Ne pas toucher aux autres fichiers `products-store-*.test.ts` (hors top 10).

## Critères

- [x] Attentes positives converties sur les trois fichiers.
- [x] Suites ciblées vertes + check complet (223/0).
- [x] Commit path-scoped `test(stores): await observable state in products suites`.

## Validation

```sh
bunx vitest run src/lib/stores/__tests__/products-store-create.test.ts \
  src/lib/stores/__tests__/products-store-update-upsert.test.ts \
  src/lib/stores/__tests__/products-store-url-filters.test.ts
```

Log : `/tmp/agents/tests-waitfortick-products.log`.

## Résolution

Commit `8f21a7b7` (14-11). 23 attentes converties, 28 conservées ; détail et
écarts d'estimation dans `.scratch/tracker/26-11-14_waitfortick-bridge/run.md`
§ Ticket 02.
