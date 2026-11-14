# 01 — Suites event-scoped : attentes conditionnelles

Type: task · Status: resolved · Blocked by: none

## But

Convertir les attentes positives de propagation après le bridge liveQuery en
`waitForCondition`. Garder les assertions d'absence et les tours de
souscription realtime.

## Fichiers

- `src/lib/stores/__tests__/EventTodosStore.test.ts` (34 waits, 27 positifs)
- `src/lib/stores/__tests__/event-materiel-store-resync.test.ts` (14, 9)
- `src/lib/stores/__tests__/pb-sync-delta-realtime.test.ts` (18, 12)

## Règles

- `await waitForTick(N)` suivi d'une assertion positive sur le store, Dexie, le
  transport ou un journal d'appels → `waitForCondition(() => condition, "…")`.
  Si la seule observable est Dexie, utiliser la condition asynchrone
  (`async () => (await db.x.count()) === n`).
- `waitForTick` suivi de `toBeUndefined` / `toHaveLength(0)` / `not.toContain` :
  garder, commentaire d'une ligne si l'intention n'est pas déjà claire.
- `waitForTick(1)` avant un `emit` pour laisser la souscription s'enregistrer :
  garder.
- Aucun test supprimé, aucune assertion retirée, aucun changement de production.

## Critères

- [x] Attentes positives converties sur les trois fichiers.
- [x] Assertions d'absence et tours de souscription conservés.
- [x] Suites ciblées vertes + check complet (223/0).
- [x] Commit path-scoped `test(stores): await observable state in event-scoped suites`.

## Validation

```sh
bunx vitest run src/lib/stores/__tests__/EventTodosStore.test.ts \
  src/lib/stores/__tests__/event-materiel-store-resync.test.ts \
  src/lib/stores/__tests__/pb-sync-delta-realtime.test.ts
```

Log : `/tmp/agents/tests-waitfortick-event-scoped.log`.

## Résolution

Commit `dbeda59a` (14-11). 52 attentes converties, 14 conservées ; détail et
écarts d'estimation dans `.scratch/tracker/26-11-14_waitfortick-bridge/run.md`
§ Ticket 01.
