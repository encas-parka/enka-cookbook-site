# Run — Attentes par ticks fixes après le bridge liveQuery

Profil : **delegated**. Base code : `01a72b06` (harnais `waitForCondition`
async inclus). Branche `mig/pocketbase`, 14-11-2026.

Source : `.scratch/tracker/backlog/26-11-14_debt_waitfortick-bridge.md`.
Périmètre : **tests et harnais uniquement** — aucun fichier de production.
Le helper `waitForCondition` accepte désormais une condition asynchrone
(lecture Dexie) ; 5 cas de harnais ajoutés (`wait-for-condition.test.ts`).

## État du monde

- Dernier run complet : **195 fichiers / 1514 tests verts, 132,66 s**
  (HEAD `6d414e15`, `/tmp/agents/tests-final-head-2.log`). Le test du harnais
  ajoute 5 cas : canon attendu **195 fichiers / 1519 tests** au portail.
- Check complet : 223 fichiers / 0 erreur / 0 warning (dernier run
  `/tmp/agents/check-flakes-fixed.log`).
- WIP étranger : `svelte-app/src/lib/components/teamMatos/CatalogItemRow.svelte`
  modifié (défaut `size` `xs` → `md`), hors périmètre — ne pas toucher, ne pas
  committer. `svelte-app/src/lib/components/CatalogItemRow` n'est pas dans nos
  fichiers. Untracked `.scratch/tracker/26-11-14_avis-recettes/` : idem.

## Inventaire (script transitoire `.scratch/waitfortick_inventory.py`)

| Forme | Occurrences |
|---|---:|
| Attente suivie d'une assertion positive | 156 |
| Attente suivie d'une assertion d'absence | 70 |
| Amorçage / autre | 91 |
| Déjà conditionnel | 4 |
| Montage | 2 |

Top 10 par assertions positives : `EventTodosStore` 27,
`pb-sync-delta-realtime` 12, `globalstate-identity-cache` 10,
`products-store-create` 10, `event-materiel-store-resync` 9,
`products-store-update-upsert` 9, `materiel-store-return-stock` 8,
`deletions-channel` 7, `materiel-store-loan-sync` 7,
`products-store-url-filters` 6.

## Règles de conversion

- Remplacer un `waitForTick(N)` **suivi d'une assertion positive de propagation**
  par `waitForCondition` sur la condition observée (store, Dexie, transport,
  journal d'appels). Condition async autorisée pour une lecture Dexie seule.
- **Garder** les `waitForTick` suivis d'une assertion d'absence
  (`toBeUndefined`, `toHaveLength(0)`…) : c'est une observation bornée
  volontaire ; ajouter un commentaire si l'intention n'est pas évidente.
- **Garder** les `waitForTick(1)` qui laissent une souscription realtime
  s'enregistrer avant un `emit` (usage documenté).
- Aucun test supprimé, aucune assertion retirée, aucun fichier de production.
- Ne pas modifier les corps de test au-delà de la mécanique d'attente.

## Tickets

| # | Ticket | Fichiers | État |
|---|---|---|---|
| 01 | `issues/01-event-scoped.md` | EventTodosStore, event-materiel-store-resync, pb-sync-delta-realtime | ouvert |
| 02 | `issues/02-products.md` | products-store-create, products-store-update-upsert, products-store-url-filters | ouvert |
| 03 | `issues/03-identity-materiel-deletions.md` | globalstate-identity-cache, materiel-store-return-stock, materiel-store-loan-sync, deletions-channel | ouvert |

## Constats différés

Aucun à la base.
