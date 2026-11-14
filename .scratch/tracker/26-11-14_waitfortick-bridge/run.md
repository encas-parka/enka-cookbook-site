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
| 01 | `issues/01-event-scoped.md` | EventTodosStore, event-materiel-store-resync, pb-sync-delta-realtime | livré — `dbeda59a` |
| 02 | `issues/02-products.md` | products-store-create, products-store-update-upsert, products-store-url-filters | ouvert |
| 03 | `issues/03-identity-materiel-deletions.md` | globalstate-identity-cache, materiel-store-return-stock, materiel-store-loan-sync, deletions-channel | ouvert |

## Ticket 01 — suites event-scoped (livré 14-11)

Commit `dbeda59a` · suites ciblées **3 fichiers / 61 tests verts**
(`/tmp/agents/tests-waitfortick-event-scoped.log`) · check complet **223/0/0**
(`/tmp/agents/check-waitfortick-event-scoped.log`).

- **52 attentes converties** en `waitForCondition` : 31 `EventTodosStore`,
  12 `event-materiel-store-resync`, 9 `pb-sync-delta-realtime`. Conditions
  prises sur le store, Dexie (forme asynchrone), le transport et les
  déclarations realtime (`state === "unacked"` pour les rejets de
  souscription).
- **14 attentes conservées** : tours d'amorçage/souscription (entrelacement
  des deux `initializeForEvent` dans les deux suites de store, réabonnement
  avant `emit`, `beforeEach` de `pb-sync`), assertions d'absence
  (`toHaveLength(0)`, `toBeUndefined`, ligne non ressuscitée) et
  non-changements (`.toBe("Eau")`, `.toBe("Écriture locale")`, `lastSync`
  inchangé, second fetch non parti). Les attentes bornées dont l'intention
  n'était pas évidente portent un commentaire d'une ligne.
- Écart avec l'estimation du ticket (27/9/12) : les attentes mixtes
  (absence + présence) ont été converties via leur côté positif ; les quatre
  attentes de journal/transport de `EventTodosStore` (rejet `unacked`, retour
  vivant après réconciliation, longueur du lot, rejeu après rechargement)
  relèvent de la même règle. Symétriquement, trois assertions de
  non-changement de `pb-sync` sont restées bornées, non converties.
- Aucun test supprimé, aucune assertion retirée, aucun fichier de production.
- Canon déjà documenté (`docs/svelte-app.md` § Canons de vérification,
  ADR 0004 §3) : rien de durable à ajouter.
- WIP étranger (`CatalogItemRow.svelte` modifié, tracker `avis-recettes`
  untracked) laissé intact et hors commit.

## Constats différés

Aucun à la base.
