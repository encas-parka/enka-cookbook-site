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
- Portail de la passe ciblée (HEAD `20016b96`) : **3 runs complets consécutifs
  verts, 196 fichiers / 1519 tests**, 121,16 s / 124,34 s / 118,40 s
  (`/tmp/agents/tests-waitfortick-run{1,2,3}.log`). Check complet
  **223 fichiers / 0 erreur / 0 warning**
  (`/tmp/agents/check-waitfortick-final.log`).
- Bilan de conversion : **104 attentes converties** (52 + 23 + 29), **78
  conservées** (absences, amorçages, souscriptions). Inventaire post-passe :
  **219** occurrences restantes — 73 positives, 44 d'absence, 94
  amorçages/autres, 6 déjà conditionnelles. Le résidu vit dans l'entrée de
  backlog.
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
| 02 | `issues/02-products.md` | products-store-create, products-store-update-upsert, products-store-url-filters | livré — `8f21a7b7` |
| 03 | `issues/03-identity-materiel-deletions.md` | globalstate-identity-cache, materiel-store-return-stock, materiel-store-loan-sync, deletions-channel | livré — `6e0d488a` |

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

## Ticket 02 — suites products (livré 14-11)

Commit `8f21a7b7` · suites ciblées **3 fichiers / 40 tests verts**
(`/tmp/agents/tests-waitfortick-products.log`) · check complet **223/0/0**
(`/tmp/agents/check-waitfortick-products.log`).

- **23 attentes converties** en `waitForCondition` : 10 dans
  `products-store-create` (store, transport, Dexie asynchrone), 7 dans
  `products-store-update-upsert` (store), 6 dans
  `products-store-url-filters` (filtres hydratés, URL écrite, retour au
  défaut).
- **28 attentes conservées** : tours d'amorçage avant action
  (`initialize` puis `createProduct` / `createPurchase` / `batchUpdateProducts`,
  deux `initialize` entrelacés du rejeu cross-event), tour du helper
  `initFresh`, non-changements de la convergence d'effet (test « non-boucle »)
  et assertions d'absence (`toBeNull` après `db.products.clear`, params URL
  vidés, pas de record fantôme après échec de lot, id inconnu).
- Écart avec l'estimation du ticket (10/9/6) : deux attentes de
  `products-store-update-upsert` comptées « positives » par l'inventaire sont
  restées bornées — la première (`batchUpdateProducts` sur id inconnu) n'est
  suivie que d'assertions d'absence de création fantôme, et la seconde
  (`updateProduct` sur id inconnu) est un amorçage avant l'assertion `rejects`.
  Les attentes mixtes (existence + non-synchronisé, URL écrite + filtres
  intacts) ont été converties par leur côté positif, conformément au
  précédent du ticket 01.
- Aucun test supprimé, aucune assertion retirée, aucun fichier de production.
- WIP étranger (`CatalogItemRow.svelte` modifié, tracker `avis-recettes`
  untracked) laissé intact et hors commit.
- Rien de durable à ajouter : le canon `waitForCondition` (ADR 0004 §3,
  `docs/svelte-app.md` § Canons de vérification) couvre déjà les conditions
  asynchrones.

## Ticket 03 — suites identité, matériel, suppressions (livré 14-11)

Commit `6e0d488a` · suites ciblées **4 fichiers / 53 tests verts**
(`/tmp/agents/tests-waitfortick-identity-materiel.log`) · check complet **223/0/0**
(`/tmp/agents/check-waitfortick-identity-materiel.log`).

- **29 attentes converties** en `waitForCondition` : 6
  `globalstate-identity-cache` (Dexie + store au chargement, déclarations
  `user_*` de la session, rafraîchissement du topic B), 8
  `materiel-store-return-stock` (stock serveur après retour/gestes, journal
  des écritures, sélecteurs de disponibilité), 10
  `materiel-store-loan-sync` (projection locale, miroir Dexie après réponse
  perdue, statut serveur refusé, sélecteur après revalidation), 5
  `deletions-channel` (déclaration accusée, tombstone miroitée et cible
  purgée).
- **36 attentes conservées** : tours d'amorçage avant action (seeds, création
  de prêt avant update ou échec injecté), assertions d'absence (atomicité,
  purge d'identité, voie fermée, tombstone tardive), non-changements (rollback
  de `deleteLoan`/`cancelLoan`, projection conservée) et tours de
  souscription (`waitForTick(1)` après `hydration`, `loadCache` avant `emit`).
  Les attentes bornées dont l'intention n'était pas évidente portent un
  commentaire d'une ligne.
- Écart avec l'estimation du ticket (10/8/7/7) : 6 dans
  `globalstate-identity-cache` (les attentes de purge et de non-déclenchement
  restent des absences bornées), 10 dans `materiel-store-loan-sync` (les
  préconditions positives — création propagée avant update/delete — comptent
  comme attentes observées), 5 dans `deletions-channel` (survie de la cible
  et retrait du miroir sont des absences/non-changements).
  `materiel-store-return-stock` correspond (8/9).
- Piège mesuré : `deleteLoan` lit `getLoanById().eventId` ; attendre la seule
  projection (`eventMaterielStore.items`) laissait le prêt local non propagé,
  la suppression sautait `stageLoanRemoval` et le serveur conservait les
  projections. La condition couvre désormais le prêt local et la projection.
  Fait durable noté dans `docs/svelte-app.md` § Canons de vérification.
- Aucun test supprimé, aucune assertion retirée (comptes `expect(` identiques
  à HEAD sur les quatre fichiers), aucun fichier de production.
- WIP étranger (`CatalogItemRow.svelte` modifié, tracker `avis-recettes`
  untracked) laissé intact et hors commit.

## Correctif de revue — ticket 03 (prêt local consommé)

Commit `f1d11da5` (14-11) · suite ciblée **16 tests verts**
(`/tmp/agents/tests-waitfortick-review-loan-sync.log`) · check complet
**223/0/0** (`/tmp/agents/check-waitfortick-review-loan-sync.log`).

- **Finding** : les tests d'échec attendaient `waitForTick(5)` après
  `createLoan`. Si le prêt local n'était pas propagé, `deleteLoan`,
  `cancelLoan`, `refuseLoan` et `completeLoanWithReturn` lisaient
  `getLoanById()` sans `eventId`, sautaient `stageLoanRemoval` et les
  assertions « projections restaurées » passaient sans avoir tenté le retrait
  (mesuré par la revue avec `getLoanById` forcé à `undefined`).
- **Correctif** : deux helpers près de `seedAndInitialize` —
  `waitForLocalLoan` (prêt créé sans event) et `waitForLoanProjection`
  (`getLoanById().eventId === TEST_EVENT_ID` + 2 lignes de projection) — dont
  la condition est l'état consommé par l'action, pas un délai. **11 sites** :
  `updateLoan` succès, liste vidée, échec de projection (`waitForLocalLoan`),
  deux réponses perdues ; `completeLoanWithReturn` succès et échec ;
  `deleteLoan` succès et échec ; `refuseLoan` ; `cancelLoan` échec. Les deux
  réponses perdues, hors liste initiale, consomment aussi le prêt local et
  sont couvertes pour la même raison.
- **Vérification** : la précondition établit `eventId` avant l'action, donc la
  branche `stageLoanRemoval` est exercée par construction ; une mutation du
  type « `getLoanById` undefined » ferait désormais échouer la condition au
  lieu de laisser le test vert. Les **7 attentes bornées restantes** sont le
  seed et les observations **après** action (absences/non-changements),
  conservées avec leur commentaire. Aucune assertion modifiée.
- `run.md` porte déjà des ajouts tiers non commités (état du monde, portail) ;
  ce correctif ne les touche pas et n'est pas commité ici. Claim de revue
  laissé actif.

## Constats différés

Aucun à la base.
