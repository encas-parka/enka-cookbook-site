# Run report — sync hardening (05–20)

> Journal opératoire du run orchestré. Le cadrage produit reste dans `run.md`.
> Ce fichier est supprimé à la clôture ; l'archive durable vit dans `docs/`.

## Header — état du monde

- **Profil** : mode chaîne depuis le 04-11 (décision utilisateur) — pas de portail entre tickets ; seuls les arbitrages hors enveloppe remontent.
- **Base** : `9e89a9b0` (`docs(sync): audit and plan sync hardening`), branche `mig/pocketbase` (`mesuré`).
- **HEAD** : `36898bfa` (ticket 20, dernier ticket du run ; le présent amendement du rapport suit) — `mesuré`.
- **HEAD après 11** : `0bee3ee9` (cache-first `MaterielStore`), `377b6a55` (verdicts stores + observation `ProductsStore`), `f75c4274` (pages + `RetryNotice` + helper + stub jsdom), `efe70b2c` (docs + clôture du ticket), `c74e307b` (reset du scope produits après init en échec), `cb90548e` (JSDoc du contrat `initialize`/`retry`) — `mesuré`.
- **HEAD après 12** : `90df2aa9` (révision locale dans le moteur), `b1390a0d` (pont + empreinte `ProductsStore`), `a399dc05` (docs) — `mesuré`.
- **HEAD après 13** : `c4cebdc8` (messages), `0ed8426b` (contenu conservé), `bc230798` (bannière), `bf59febd` (garde hors ligne), `7d342b87` (formulaires restants), `87624b8b` (création en série hors ligne), `11ec376e` (cartes/éditeur), `418ed313` + `03db8106` (docs), puis le commit de clôture — `mesuré`.
- **HEAD après review 13** : `6c51ed70` (vide vérifié vs non chargé), `2634b5a4` (message de boot), `baae1993` (`#error` hors contrat), `c4aa63bd` + `a8a5c2d0` (docs), puis le commit de clôture — `mesuré`.
- **HEAD après review finale 13** : `3149f4bc` (messages d'écriture), `8a2ba210` (deleteLoan sans `#error`), `be1469f0` (bannière datée du cache), `e842ade6` (toast de boot discriminé), `5557c369` (docs), puis le commit de clôture — `mesuré`.
- **HEAD après 16** : `0f426e9a` (primitive `createSyncBatch` + refactor mono + types + export + tests), `b72bb7b8` (limite 50 + JSDoc + découpage bulk), `26fe0d08` (README), puis le commit de clôture — `mesuré`.
- **HEAD après 17** : `60a783c6` (helper `intent-key` + 12 tests unitaires + README), `bf0483a8` (stores de création + tests todos/produits), `38118b06` (formulaires coûteux et anodins + tests), puis le commit de clôture — `mesuré`.
- **HEAD après 18** : `b66edee2` (`PartialBatchError` + `bulk*` + test), `38952ec1` (compteurs/pré-filtrage `ProductsStore` + `EventTodosStore` + tests), `50bdcaf5` (modal + README + backlog clos), `fc5b033c` (contrat de signe des manques), puis le commit de clôture — `mesuré`.
- **HEAD après 19** : `2a98599c` (helper tombstone chargé dans les handlers — prérequis), `ebbebe3e` (erreurs domaine + mapping + tests), `a4f20993` (décision pure + hook + test + probe), `c74a6b66` (`MaterielStore`/`MaterielModal` + tests composant + docs), puis le commit de clôture — `mesuré`.
- **HEAD après 20** : `c40bed3d` (id dérivé + tests), `7537d9ed` (écriture prêt + projection en un lot + tests), `e146b2ea` (probe serveur), `d044c781` (docs), `dd6e06b8` (clôture tracker), `5f80a982` (liste de matériels vidée → projection retirée) — `mesuré`.
- **HEAD après review finale 20** : `76a508b4` (réconciliation d'une réponse perdue sur `updateLoan` + harnais), `6cb73cf4` (appariement à cache froid), `bc8ab7a1` (plafond de lot par opération + message métier), puis le commit de clôture — `mesuré`.
- **Canon après P0** : **125 fichiers / 888 tests verts** (`/tmp/orchestrate/tests-p0.log`) ; check **200 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-p0.log`) ; cycles **428 fichiers / 1813 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-p0.log`).
- **Canon après P0.5** : **128 fichiers / 905 tests verts** (`/tmp/orchestrate/tests-p05.log`) ; check **200 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-p05.log`) ; cycles **431 fichiers / 1827 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-p05.log`).
- **Périmètre** : tickets `05` … `20` (16 tickets).
- **Arbre** : **non propre** — `docs/ui-conventions.md` modifié (WIP étranger, non commité, hors run) ; tout le reste est propre (`mesuré`). Pendant 19 : copie de hooks de debug supprimée, instance jetable arrêtée, aucune trace dans l'arbre.
- **Fences** : RUN-CONTRACT.md + COORDINATION.md en vigueur ; pas de push, pas de deploy, pas d'op destructive sur WIP étranger.
- **Parallélisme** : séquentiel (choix utilisateur « au plus simple »).
- **Déviations non arbitrées** : 08 — `NativeTeamsStore` conserve une file locale `#revalidateChain` (collection `teams` hors moteur, ADR 0008 §8) ; la garantie de sérialisation survit, la sémantique « join » non.
- **Claim étrangère** : `.scratch/wip/ticket15-ui-frontiere.md` — `status: AWAITING-OK`, mtime 2026-11-02 13:44, périmètre `services/pb-auth.ts`, `pb-invitations.ts`, routes `ResetPassword`/`UserPage`/`VerifyEmailPage`/`JoinPage`, `EmailVerificationAlert.svelte`. **Zones disjointes du ticket 15 de ce lot** (harnais), mais **recouvrement avec le ticket 17** sur `pb-invitations.ts` (voir § Carte des écritures). Ne pas supprimer.
- **WIP étranger daté (03-11 19:22)** : worktree lié `.scratch/proto-surfaces` sur la branche `proto/ui-surfaces`, posé sur `edc7217e` (ancêtre de HEAD) — travail parallèle de l'utilisateur, hors zones du run ; ne pas toucher.
- **WIP étranger (amendement 07b, 03-11)** : `docs/ui-conventions.md` modifié dans l'arbre pendant la session (section « Surfaces et profondeur », chantier UI hors run) — non touché, non committé, laissé à son auteur.
- **Base de dev PocketBase** : la migration `1793729545_event_materiel_weak_refs.js` **est appliquée en place** (vérifié : `_migrations`, `_collections.fields` = `text/text`, serveur PID 268690) — la note « non appliquée » du ticket 14 est périmée. Typegen et sonde 14 avaient tourné sur une copie `".backup"` (`mesuré`).
- **Baseline** : les 3 migrations `updated_users.js` (`30 j → 6 j → 10 s → 30 j`) sont dans le commit de baseline. Net no-op (état final `30 j`). Laissées en place ; pas de réécriture d'historique.

### Canon de tests (une seule exécution)

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-baseline.log` | **120 fichiers / 808 tests, tous verts**, 132,32 s (`mesuré`) |
| Types + Svelte | `bun run check` (depuis `svelte-app/`) | `/tmp/orchestrate/check-baseline.log` | **199 fichiers, 0 erreur, 0 warning** (`mesuré`) |
| Cycles | `bun run check:cycles` (racine) | `/tmp/orchestrate/cycles-baseline.log` | **421 fichiers (198 `.svelte`), 1775 arêtes, 4 SCC tolérées, aucun nouveau cycle** (`mesuré`) |

**Canon courant (après 05)** : **122 fichiers / 835 tests verts** (`/tmp/orchestrate/tests-05.log`) ; check 199 fichiers, 0 erreur / 0 warning (`/tmp/orchestrate/check-05.log`) ; cycles **423 fichiers / 1783 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-05.log`).

**Canon courant (après 06)** : **122 fichiers / 842 tests verts** (`/tmp/orchestrate/tests-06.log`) ; check 199 fichiers, 0 erreur / 0 warning (`/tmp/orchestrate/check-06.log`) ; cycles **423 fichiers / 1784 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-06.log`).

**Canon courant (après 07)** : **124 fichiers / 870 tests verts** (`/tmp/orchestrate/tests-07.log`) ; check 200 fichiers, 0 erreur / 0 warning (`/tmp/orchestrate/check-07.log`) ; cycles **427 fichiers / 1804 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-07.log`).

**Canon courant (après 07b)** : **124 fichiers / 872 tests verts** (`/tmp/orchestrate/tests-07b.log`) ; check 200 fichiers, 0 erreur / 0 warning (`/tmp/orchestrate/check-07b.log`) ; cycles **427 fichiers / 1804 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-07b.log`).

**Canon courant (après 08)** : **128 fichiers / 909 tests verts** (`/tmp/orchestrate/tests-08.log`) ; check 200 fichiers, 0 erreur / 0 warning (`/tmp/orchestrate/check-08-final.log`) ; cycles **430 fichiers / 1831 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-08.log`).

**Canon courant (après 09)** : **128 fichiers / 917 tests verts** (`/tmp/orchestrate/tests-09-full.log`) ; check 200 fichiers, 0 erreur / 0 warning (`/tmp/orchestrate/check-09-final.log`) ; cycles **430 fichiers / 1833 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-09.log`).

**Canon courant (après 10)** : **130 fichiers / 920 tests verts** (`/tmp/orchestrate/tests-10-full.log`) ; check 200 fichiers, 0 erreur / 0 warning (`/tmp/orchestrate/check-10-tierB.log`) ; cycles **432 fichiers / 1843 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-10.log`).

**Canon courant (après 11)** : **134 fichiers / 937 tests verts** (`/tmp/orchestrate/tests-11-full-final.log`) ; check **202 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-11-final.log`) ; cycles **440 fichiers / 1887 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-11.log`).

**Canon courant (après 12)** : **136 fichiers / 949 tests verts** (`/tmp/orchestrate/tests-12-full.log`) ; check **202 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-12-final.log`) ; cycles **443 fichiers / 1905 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-12.log`).

**Canon courant (après 13)** : **141 fichiers / 972 tests verts** (`/tmp/orchestrate/tests-13-full-final.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-13-final.log`) ; cycles **453 fichiers / 1969 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-13.log`).

**Canon courant (après review 13)** : **143 fichiers / 981 tests verts** (`/tmp/orchestrate/tests-13-review-full.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-13-review.log`) ; cycles **455 fichiers / 1998 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-13-review.log`).

**Canon après review finale 13** : **150 fichiers / 1072 tests verts** (`/tmp/orchestrate/tests-final-review-13-full.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-final-review-13.log`) ; cycles **463 fichiers / 2069 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-final-review-13.log`).

**Canon après révision review 08–13 (04-11)** : **141 fichiers / 974 tests verts** (`/tmp/orchestrate/tests-review-08-13.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-review-08-13.log`) ; cycles **453 fichiers / 1969 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-review-08-13.log`).

**Canon courant (après 16)** : **144 fichiers / 987 tests verts** (`/tmp/orchestrate/tests-16-full.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-16-final.log`) ; cycles **456 fichiers / 2003 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-16.log`).

**Canon courant (après 17)** : **145 fichiers / 1007 tests verts** (`/tmp/orchestrate/tests-17-full.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-17-final.log`) ; cycles **458 fichiers / 2036 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-17.log`).

**Canon courant (après 18)** : **146 fichiers / 1015 tests verts** (`/tmp/orchestrate/tests-18-full.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-18-tierC.log`) ; cycles **459 fichiers / 2041 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-18.log`).

**Canon courant (après 19)** : **149 fichiers / 1037 tests verts** (`/tmp/orchestrate/tests-t19-full-final.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-t19-tierC.log`) ; cycles **462 fichiers / 2059 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-t19.log`). Probe serveur 19 verte sur copie jetable (`/tmp/orchestrate/probe-t19-realhooks.log`).

**Canon courant (après 20)** : **150 fichiers / 1052 tests verts** (`/tmp/orchestrate/tests-t20-full-final.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-t20-final.log`) ; cycles **463 fichiers / 2061 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-t20.log`). Probe serveur 20 verte sur copie jetable (`/tmp/orchestrate/probe-t20-realhooks.log`, port 8092, hooks et règles réels) — 8/8 verdicts : lot prêt+projection 200, lot invalide 400, prêt/projection absents, lot suivant sain.

**Canon après review finale 20** : **150 fichiers / 1068 tests verts** (`/tmp/orchestrate/tests-t20-rf-full.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-t20-c3.log`) ; cycles **463 fichiers / 2063 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-t20-rf.log`).

**Canon après review finale moteur (04-11)** : **150 fichiers / 1073 tests verts** (`/tmp/orchestrate/tests-final-review.log`) ; check **204 fichiers, 0 erreur / 0 warning** (`/tmp/orchestrate/check-final-review.log`) ; cycles **463 fichiers / 2069 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-final-review.log`).

### Harnais disponible pour les zones en jeu (`mesuré`)

| Pièce | Chemin | Ce qu'elle couvre déjà |
|---|---|---|
| Faux transport PB | `svelte-app/src/lib/stores/__tests__/harness/stub-pb.ts` | filtre PB (lexical), `getFullList`/`getList`/`getOne`, CRUD, `subscribe` (topic **et** filtre évalué à l'emit depuis le ticket 15), `realtime.subscribe` (topics custom), batch **transactionnel multi-collections** (`createBatch` → ombre + commit seulement si tout passe), injection d'échec de sous-requête (`failNextBatch`/`failBatchAt`, enveloppe `data.requests.N`), rejet d'id client dupliqué (`validation_not_unique`), validation relationnelle opt-in (`defineRelations`), index uniques (`defineUniqueIndexes`), actions d'écriture seed/patch ; contrat épinglé par `harness/stub-pb.test.ts` |
| Seed Dexie | `harness/seed-dexie.ts` | `clearDexie()` sur 15 tables, `seedProductNeeds()` |
| Fixtures | `harness/fixtures.ts`, `harness/reactive-fixtures.svelte.ts` | records events/products/purchases/materiel/loans/teamdocs/event_materiel |
| Attentes | `harness/wait-for-tick.ts`, `harness/wait-for-condition.ts` | ticks Dexie/liveQuery, polling conditionnel |
| Setup jsdom | `harness/setup.ts` | `fake-indexeddb/auto`, `matchMedia`, `scrollIntoView`, `getAnimations`, `IntersectionObserver` |
| Composants | `$lib/test/mount-svelte.ts`, `toast-stub.ts`, `bindable-props.svelte.ts`, `modal-harness.ts` | ADR 0004 |
| Config | `svelte-app/vitest.config.ts` | `resolve.conditions: ["browser"]` (réactivité Svelte 5) |

**Trou de harnais — fermé par le ticket 15** : `stub-pb.collection().subscribe(topic, cb, options)` ignore désormais le 3ᵉ argument ? **Non** : `options.filter` est évalué à l'`emit` par l'évaluateur lexical des listes, et `emit()` n'atteint que les abonnés du topic (`*` ou id du record) dont le filtre matche (`mesuré`, `harness/stub-pb.test.ts`). L'injection d'échec de lot (`failNextBatch({ at })` / `failBatchAt(collection, index)`) est disponible pour 16/18/20. **Toujours absent** : `pb.realtime.isConnected` / `onDisconnect` / `unsubscribe` (décision de périmètre A : les tests SSE réels passent par des mocks de module, `pb-realtime-signals`, `session-orchestrator`).

---

## Faits ancrés

Légende : `mesuré` = exécuté ou lu dans le code à HEAD ; `inféré` = déduction non exécutée ; `doc` = affirmation d'un document.

### Base et périmètre

| # | Fait | Étiquette | Preuve |
|---|---|---|---|
| 1 | `9e89a9b0` est HEAD ; le diff `e3db666a..9e89a9b0` ne touche **que** des docs/trackers et 3 migrations `updated_users` | `mesuré` | `git --no-pager log --oneline -n 12` ; `git --no-pager diff --stat e3db666a 9e89a9b0` |
| 2 | L'audit `e3db666a` décrit donc **le code encore présent** : aucun finding F1–F16 n'a été corrigé entre le snapshot et HEAD | `mesuré` | même diff (aucun fichier `svelte-app/src/**`) |
| 3 | Le WIP étranger est `AWAITING-OK` (attente de la passe humaine sur son critère 2) : aucune édition en cours, mais les fichiers de son périmètre restent réservés | `mesuré` | `ls -lt .scratch/wip/` ; contenu de `ticket15-ui-frontiere.md` |

### D1 — realtime / identité (05, 06, 07)

| # | Fait | Étiquette | Preuve |
|---|---|---|---|
| 4 | `endSession`, `isRegistered`, `isLive`, `lastError`, `established` **n'existent pas** | `mesuré` | `grep -rn "endSession\|isLive\|isRegistered\|lastError" svelte-app/src/lib/db-sync svelte-app/src/lib/stores` → 0 |
| 5 | `GlobalState.logout()` fait : `#userRealtimeUnsub()` → `teardownRealtimeSignals()` → `pbLogout()` → `#ensureCacheForIdentity(null)`. Aucun `pb.realtime.unsubscribe()`, aucune purge avant `pbLogout()` | `mesuré` | `GlobalState.svelte.ts` :: `logout` |
| 6 | `startSession` arme le realtime pour tous les participants non event-scoped **après** la phase réseau, mais n'appelle jamais `#ensureRealtime()` ; seule `performResync` le fait, et `#ensureRealtime` **exclut** `event-scoped` | `mesuré` | `session-orchestrator.ts` :: `startSession`, `performResync`, `#ensureRealtime` |
| 7 | `#isAuthRefusal` classe tout `400` et `401` en refus d'auth ; `403/404` tombent dans `incomplete` → `unreachable` | `mesuré` | `session-orchestrator.ts` :: `#isAuthRefusal`, `#handleNetworkPhase` |
| 8 | `subscribeToCollection` retourne une ref synchroniquement sans consommer le rejet SDK (pas de `.catch`) et laisse l'entrée dans la map en cas d'échec ; les stores posent leur flag `realtimeActive` immédiatement après l'appel, avant toute résolution | `mesuré` | `pb-collection.ts` :: `subscribeToCollection` ; `setupRealtime` des stores |
| 9 | Les trois stores event-scoped appellent `subscribe()` **sans filtre** : `EventMaterielStore.initializeForEvent`, `EventTodosStore.initializeForEvent`, `ProductsStore.initialize` | `mesuré` | `grep -n "this.#collection.subscribe()" svelte-app/src/lib/stores` |
| 10 | Aucun listener `storage` (transition inter-onglets absente) ; `onAuthChange` n'est pas différé | `mesuré` | `grep -rn "addEventListener(\"storage\"" svelte-app/src` → 0 ; `GlobalState` constructeur |
| 11 | Le statut affiché est `disconnected` (« Connexion perdue ») ; `realtime-unavailable` n'existe pas | `mesuré` | `pb-realtime.ts`, `StatusBarStore.svelte.ts`, `StatusBar.svelte` |
| 12 | Le fake transport n'évalue pas les filtres d'abonnement (trou de fidélité pour 06) | `mesuré` | `stub-pb.ts` :: `collection().subscribe`, `emit` |

### D2 — moteur de fetch (08, 09, 10)

| # | Fait | Étiquette | Preuve |
|---|---|---|---|
| 13 | `runFetch` n'a **aucune génération d'identité** ; le curseur est calculé hors transaction et écrit dedans ; l'upsert est **inconditionnel** ; `exhaustive = !meta?.lastSync` ; la purge lit la table entière (ou le scope) | `mesuré` | `pb-collection.ts` :: `runFetch`, `reconcileLocalRows` |
| 14 | Aucune file de fetch : les stores joignent via `createRevalidateGate` (9 stores), `initialFetch` et `resetCursor` échappent au gate | `mesuré` | `revalidate-gate.ts` ; `grep -rln createRevalidateGate svelte-app/src/lib/stores/*.svelte.ts` → 9 fichiers |
| 15 | `reconcileFilter` n'existe pas ; la purge d'un fetch borné (`epochFilter`) peut sortir de la fenêtre | `mesuré` | `grep -rn "reconcileFilter" svelte-app/src` → 0 ; `pb-collection.ts` :: `reconcileLocalRows` |
| 16 | `#scheduleResync` **droppe** (avec `warn`) tout déclencheur pendant une passe ; aucun `pendingTrigger` | `mesuré` | `session-orchestrator.ts` :: `#scheduleResync` |
| 17 | `NativeTeamsStore.#loadTeams` supprime les équipes absentes **en mémoire seulement**, pas dans `db.nativeTeams` ; le participant `teams` ne déclare pas `resetCursorAndSync` | `mesuré` | `NativeTeamsStore.svelte.ts` :: `#loadTeams`, constructeur |
| 18 | `recipes` est créée **sans** `sessionCursor` → après le premier full, seuls des deltas ; une recette supprimée n'est jamais vue par un visiteur | `mesuré` | `RecipesStore.svelte.ts` :: `#collection` ; `grep -n sessionCursor RecipesStore.svelte.ts` → vide |
| 19 | Le canal `deletions` est `auth-scoped` ; un visiteur ne le lit pas | `mesuré` | `deletions-channel.ts` |

### D3 — lecture / erreurs / optimisme (11, 12, 13)

| # | Fait | Étiquette | Preuve |
|---|---|---|---|
| 20 | `MaterielStore.loadCache` ne lit rien et ne démarre rien ; `#startObservation` n'est appelé qu'à la fin de `#runRevalidation` | `mesuré` | `MaterielStore.svelte.ts` :: `loadCache`, `#startObservation`, `#runRevalidation` |
| 21 | `ProductsStore.initialize` démarre `#startDataSubscription` **après** les deux `initialFetch` ; un échec réseau rejette avant l'observation | `mesuré` | `ProductsStore.svelte.ts` :: `initialize` |
| 22 | `EventMaterielStore.initializeForEvent` et `EventTodosStore.initializeForEvent` créent le bridge **avant** le fetch (cache-first de fait) mais avalent l'erreur et retournent `void` ; la page marque « initialisé » malgré l'échec | `mesuré` | stores `initializeForEvent` ; `EventMaterielPage` effet d'init |
| 23 | `EventProductsPage` pose `initializedFor = eventId` **avant** `await productsStore.initialize` | `mesuré` | `EventProductsPage.svelte` effet d'init |
| 24 | `bridgeToMap` compare `existing.updated !== item.updated` ; le fingerprint de `ProductsStore.#onDataChange` ne contient que des `updated` ; aucun `_rev` n'existe | `mesuré` | `aw-bridge.ts` :: `bridgeToMap` ; `ProductsStore.svelte.ts` :: `#onDataChange` ; `grep -rn "_rev" svelte-app/src` → 0 |
| 25 | `App.svelte` promeut `initError \|\| productsStore.error` en alerte globale authentifiée ; 8 pages remplacent leur contenu par `alert-error` | `mesuré` | `App.svelte` :: `displayError` ; `grep -rn "\.error}" svelte-app/src/lib/routes` |
| 26 | Aucune fonction `describeSyncError` ; « Something went wrong. » est le message SDK status 0 | `mesuré` | `grep -rn describeSyncError svelte-app/src` → 0 ; `docs/adr/0009` |
| 27 | `MaterielStore` affiche l'optimisme (remplace `#raw`), `ProductsStore` ne le voit pas (fingerprint) | `mesuré` | audit F5 ; code |

**État après 11** : les faits 20–23 sont corrigés (voir § 11 — faits ancrés à la livraison).

**État après 12** : les faits 24 et 27 sont corrigés (voir § 12 — faits ancrés à la livraison) ; 25–26 relèvent du ticket 13.

### D4 — écriture (14, 15, 16, 17, 18, 19, 20)

| # | Fait | Étiquette | Preuve |
|---|---|---|---|
| 28 | `event_materiel.sourceMaterielId` et `loanId` sont des **relations** dans la migration de snapshot ; `pb-generated.ts` les type `RecordIdString` | `mesuré` | `1791277647_collections_snapshot.js` (champs `relation…`) ; `grep -n "loanId\|sourceMaterielId" svelte-app/src/lib/types/pb-generated.ts` |
| 29 | Les deux scripts d'import les déclarent dans `RELATION_FIELDS` (`3-import-pb.ts`, `validate-migration.ts`) ; `2-transform-data.ts` les remappe via `resolveRelation` | `mesuré` | `grep -rn "sourceMaterielId" scripts_dev/*.ts` |
| 30 | `pb.d.ts` les type déjà `string \| null` (alignement manuel) ; seul `pb-generated.ts` porte le type relation | `mesuré` | `grep -n "sourceMaterielId" svelte-app/src/lib/types/pb.d.ts` |
| 31 | Le fake transport est **déjà** transactionnel multi-collections, rejette un id client dupliqué et valide les relations opt-in | `mesuré` | `stub-pb.ts` :: `createBatch().send` (ombre + commit global), `opCreate`/`duplicateIdError`, `validateWriteRelations` |
| 32 | La constante client vaut **100** (`PB_BATCH_MAX_REQUESTS`) ; le README dit « mirrors the deployment setting (checklist S2) » — **périmé par le ticket 16** : constante à 50, alignement S2 retiré | `mesuré` | `pb-collection.ts` :: `PB_BATCH_MAX_REQUESTS` ; `db-sync/README.md` § Bulk chunking |
| 33 | Seules `RecordDeletedError` et `RecordNotFoundError` existent ; pas de `createSyncBatch`, `PartialBatchError`, erreurs domaine | `mesuré` | `grep -rn "createSyncBatch\|PartialBatchError\|RecordReferencedError" svelte-app/src` → 0 |
| 34 | `newPbId()` existe (`utils/pb-id.ts`) mais n'est utilisé que par `EventCreatePage` (via `EventsStore.createEventWithTeams`) | `mesuré` | `grep -rn newPbId svelte-app/src` |
| 35 | `createGroupPurchase` renvoie `totalProductsCreated: productsData.length` **même en échec** ; les achats sont un `bulkCreate` découpé + une dépense séparée | `mesuré` | `ProductsStore.svelte.ts` :: `createGroupPurchase` ; backlog `26-10-13_debt_t04-total-products-created.md` (supprimé au ticket 18) |
| 36 | `createLoan` compense déjà un échec de projection (remove loan + remove projections) ; `updateLoan` lève déjà `EventMaterielSyncError` | `mesuré` | `MaterielStore.svelte.ts` :: `createLoan`, `updateLoan` |
| 37 | Aucun hook `beforeDelete` / `onRecordDeleteRequest` sur `materiel` ; PB 0.37.5 expose `onRecordDeleteRequest` (JSVM), pas `onRecordBeforeDelete…` | `mesuré` | `grep -rn "onRecordDeleteRequest" pocketbase/pb_hooks` → 0 ; `pocketbase/pb_data/types.d.ts` |
| 38 | `materiel_loan.materiels` est un JSON (pas une relation) ; `materiel.storeIn` est une relation | `mesuré` | migration snapshot ; `docs/adr/0010` |
| 39 | Les IDs d'import de `event_materiel.sourceMaterielId`/`loanId` sont des refIds remappés (`aw_…` dans l'export, ids PB en sortie) : une conversion en texte doit **conserver la valeur remappée**, pas la valeur Appwrite brute | `mesuré` | `scripts_dev/pb-import/event_materiel.json` ; `2-transform-data.ts` :: `resolveRelation` |
| 40 | Base dev : `event_materiel` = 447 lignes, **164** avec `sourceMaterielId` (= `loanId`), **0 orpheline** avant conversion ; les 86 lignes du JSON source portant ces champs ont leurs valeurs **égales** au remap `id-map.json` (id déterministe `hash15(_refId)`) — fait 39 confirmé | `mesuré` | `sqlite3` sur copie ; comparaison JSON ↔ base (0 mismatch / 86) |
| 41 | **Bug préexistant** : les DELETE des collections tombstonées échouent en `400` sur l'instance dev — `ReferenceError: createTombstone is not defined`. `tombstones.pb.js` est le **seul** hook déclarant un helper top-level appelé depuis un handler (les autres inlinent). 2 occurrences réelles 03-11 11:17–11:18 sur des DELETE `materiel`, reproduites sur une instance neuve (DELETE `event_materiel`) | `mesuré` | `_logs` de `pb_data/auxiliary.db` ; `_logs` de la copie jetable |
| 42 | Un serveur PocketBase de dev tourne sur `8090` (PID 198026, lancé à 11:02) pendant le ticket : migration, typegen et sonde ont été joués sur une **copie** SQLite (`.backup`) ; le prochain démarrage de `bun run dev:pb` appliquera la migration à la base de dev | `mesuré` | `ss -ltnp` ; `ps aux` ; `sqlite3 … ".backup"` |
| 43 | Le stub injecte l'échec d'une sous-requête de lot (`failNextBatch({ at })`, `failBatchAt(collection, index)`, un échec consommé par `send()`) et répond l'enveloppe documentée du serveur : `400 Batch transaction failed.` → `data.requests.N` ; l'ombre n'est jamais committée | `mesuré` | `harness/stub-pb.test.ts` (3 cas d'atomicité + hors-bornes) |
| 44 | `collection().subscribe(topic, cb, { filter })` évalue le filtre **à l'emit** avec l'évaluateur lexical de `getFullList`/`getList` (interpolation `pb.filter()` incluse) ; sans filtre, tout le topic est délivré, un topic id ne vise qu'un record | `mesuré` | `harness/stub-pb.test.ts` (match, non-match, désabonnement, topic id) |
| 45 | La validation relationnelle reste opt-in : aucune déclaration existante ne vise `event_materiel.sourceMaterielId`/`loanId` ; un id texte libre est accepté, alors qu'un champ déclaré (`products.mergedInto`, `event_materiel.eventId`) rejette une valeur pendante **et annule le lot** | `mesuré` | `grep defineRelations` (products.mergedInto seul) ; `harness/stub-pb.test.ts` § relations |
| 46 | En JSVM 0.37.5, un champ JSON lu par `record.get("materiels")` arrive comme un `[]uint8` (les octets de la chaîne JSON : `[91,123,34,…]`), pas comme un objet JS — toute lecture doit décoder cette forme | `mesuré` | log serveur `/tmp/orchestrate/pb-t19-debug4.log` (`T19 loan … materiels=[91,123,…]`) ; doc `docs/pocketbase_collections.md` § Suppression d'un matériel |
| 47 | `onRecordDeleteRequest(handler, "materiel")` est déclenché par le DELETE API **avant** le delete ; un `BadRequestError` y répond 400 et annule la suppression, sans tombstone | `mesuré` | probe 19 (`/tmp/orchestrate/probe-t19-realhooks.log`) : refus actif → 400, GET 200, 0 tombstone |

---

## Ponts d'implémentation par ticket

> Les sites sont donnés par symbole. Aucun numéro de ligne.

### 05 — Temps réel : cycle de vie, ré-armement, statut

- **Sites** :
  - `db-sync/pb-realtime.ts` : union `onStatus` (`"disconnected" | null` → `"realtime-unavailable" | null`), debounce 3 s ; en-tête à réaligner.
  - `db-sync/pb-collection.ts` : `subscribeToCollection` (ref `established`, `.catch` qui retire l'entrée, `onSubscriptionChange`), `unsubscribe`/`unsubscribeAll`, nouveaux `isRegistered()`, `isLive()`, `lastError()`.
  - `db-sync/pb-types.ts` : `PbSubscriptionRef` (champ `established`).
  - `db-sync/registry.ts` : sémantique `realtimeActive` (enregistrée, pas vivante) — commentaire/type.
  - `db-sync/session-orchestrator.ts` : nouveau `endSession()` (`teardownRealtimeSignals` → `purgeIdentity` → `pb.realtime.unsubscribe`), `ensureRealtimeSignals()`, appel de `#ensureRealtime()` en fin de `startSession` y compris phase incomplète, `#ensureRealtime` **sans** filtre event-scoped, statut `realtime-unavailable` quand phase réseau réussie et `!pb.realtime.isConnected`.
  - `stores/GlobalState.svelte.ts` : `logout()` → `endSession()` avant `pbLogout()`, purge avant effacement d'auth ; participant `user-topics` à intégrer au teardown.
  - `stores/StatusBarStore.svelte.ts` + `components/ui/StatusBar.svelte` : état `realtime-unavailable`, libellé « Temps réel indisponible », priorité `expired > unreachable > realtime-unavailable > connected`.
  - `setupRealtime` de `EventsStore`, `MaterielStore`, `TeamdocsStore`, `NativeTeamsStore`, `RecipesStore`, `deletions-channel` : idempotence par `collection.isRegistered()` (plus de `#realtimeInitialized`).
- **Tests** :
  - `__tests__/pb-realtime-signals.test.ts` : renommer le statut attendu ; le test « teardown » doit vérifier `pb.realtime.unsubscribe` si le fake l'expose.
  - `__tests__/session-orchestrator.test.ts` : nouveaux cas `endSession` (ordre, socket fermée), `ensureRealtime` après phase réseau incomplète, event-scoped ré-armé, `realtime-unavailable` ; le mock `pb` doit gagner `unsubscribe`.
  - `stores/__tests__/globalstate-identity-cache.test.ts` : ordre logout (unsubscribe → purge → pbLogout), événement A émis pendant la séquence non écrit.
  - `stores/__tests__/globalstate-login-hydration.test.ts` : logout pendant l'hydratation sans souscription résiduelle.
  - Nouveau test lib `pb-collection-subscribe.test.ts` : rejet → `isRegistered()` faux, aucun unhandled rejection, ré-armement.
- **Seam** : mocks de module `$lib/db-sync/pb` (patron `pb-realtime-signals`) ; pour le scénario logout→login B avec livraison réelle, le fake transport doit modéliser `pb.realtime.isConnected/onDisconnect/unsubscribe` et l'auth figée 403 (extension de `stub-pb.ts`, cf. ticket 15).
- **Docs** : `docs/flux-session.md` §4–6 (ordre logout, statut, limite redémarrage serveur sans `online`), `db-sync/README.md` § Session orchestrator / contrat `subscribe`, conséquence ADR 0005.
- **Backlog à clore** : `26-10-12_debt_logout-sans-desabonnement-sse.md` (suppression du fichier à la livraison).

### 06 — Temps réel : filtres event-scoped

- **Sites** : `EventMaterielStore.initializeForEvent`, `EventTodosStore.initializeForEvent`, `ProductsStore.initialize` → `subscribe({ filter: ["eventId = {:eventId}", { eventId }] })` ; au changement d'event, `unsubscribeAll()` avant la nouvelle souscription (les stores event-scoped ne le font pas aujourd'hui ; `ProductsStore.reset()` le fait déjà).
- **Tests** : `event-materiel-store-resync.test.ts`, `event-scoped-store-join.test.ts`, `EventTodosStore.test.ts` ; nouveau test « une modification d'un autre event n'entre pas dans Dexie » + « changement d'event re-souscrit avec le nouveau filtre ».
- **Seam** : le fake transport doit **évaluer les filtres d'abonnement** à l'`emit` (aujourd'hui ignorés). Sans cette fidélité, le test ne prouve que le handler, pas le filtre serveur.
- **Docs** : `db-sync/README.md` § Query options (`PbSubscribeOptions.filter` déjà présent) ; éventuellement `docs/flux-session.md`.
- **Piège** : `EventMaterielStore`/`EventTodosStore` gardent `#realtimeInitialized` et ne se désabonnent jamais au changement d'event ; la garde actuelle empêche la ré-souscription.

### 07 — Temps réel : taxonomie d'erreur et transitions inter-onglets

- **Sites** :
  - `session-orchestrator.ts` : `#isAuthRefusal` → classification par opération (`authRefresh` seul accepte `400`), `#handleNetworkPhase` → `forbidden` pour 403/404, `NetworkPhaseOutcome` gagne `forbidden` ; `#ensureRealtime` borné sur `RealtimeAuthMismatchError`.
  - `pb-collection.ts` : classer le 403 `isSameAuth` du handler/abonnement en `RealtimeAuthMismatchError` (nouvelle classe exportée).
  - `stores/GlobalState.svelte.ts` : watcher `storage` (ou câblage `main.ts`), microtask de report de `onAuthChange`, `suspended` sur l'orchestrateur, modal impératif à deux actions (nouveau composant ou réutilisation du patron `authModal.expired`).
  - `session-orchestrator.ts` : `suspend()` / garde `isSuspended` court-circuitant `startSession`/`performResync`.
  - `StatusBarStore` / `StatusBar` : 403/404 ne produisent **ni** `expired` **ni** `unreachable` (aucun statut).
- **Tests** : `session-orchestrator.test.ts` (400 sur fetch ≠ expired ; 403 → forbidden, pas unreachable ; 404 idem), nouveau test `globalstate-tab-identity.test.ts` (`StorageEvent` autre identité → suspension, aucun fetch, modal ; même identité → no-op ; logout externe → logout local), test `pb-collection` 403 `isSameAuth` → une seule récupération.
- **Seam** : `StorageEvent` simulé + fake `pb.realtime` 403 ; mock `pb-auth` existant dans les tests GlobalState.
- **Docs** : `docs/flux-session.md` §5 (tableau des statuts et l'« écart connu » `startSession` → booléen), ADR 0007 (déjà écrit).
- **Ambiguïté à remonter** : l'outcome `forbidden` reste-t-il un log sans UI (lecture du record) ? Si oui, aucun changement de frontière app ; sinon, il faut exposer l'union discriminée (le doc `flux-session.md` la dit « en retard d'un cran »).

### 08 — Fetch : barrière d'identité et file par collection

- **Sites** :
  - `pb-collection.ts` : `clearLocal()` incrémente une `generation` **synchroniquement** ; `runFetch` capture la génération avant le réseau et la revérifie **dans** `db.transaction` avant upsert/purge/curseur ; même contrôle dans le handler SSE.
  - `pb-collection.ts` : file par `collection + scopeKey` couvrant `initialFetch`, `revalidate`, `resetCursor` ; `resetCursor` passe par la file.
  - `revalidate-gate.ts` : suppression du module et de ses exports ; retrait des 9 `#revalidateGate` de stores (`EventsStore`, `MaterielStore`, `NativeTeamsStore`, `ProductsStore`, `RecipeDataStore`, `RecipesStore`, `TeamdocsStore`, `EventMaterielStore`, `EventTodosStore`).
  - `pb-sync.ts` : barrel (retrait `createRevalidateGate`).
- **Tests** : `pb-sync-scoped-cursor.test.ts` (transaction avortée), nouveau `pb-collection-queue.test.ts` (full+deltas sérialisés, reset non annulé, logout pendant fetch), `revalidate-gate.test.ts` supprimé/re-ciblé, `globalstate-login-hydration.test.ts` § « joindre au lieu de skipper » re-ciblé sur la file.
- **Seam** : `FakePocketBase` avec un `getFullList` différé/pilotable (le stub est synchrone aujourd'hui — un `deferred` sur `collection().getFullList` est nécessaire pour prouver l'ordre).
- **Docs** : `db-sync/README.md` § Session cursor / Flow 1 ; ADR 0008 (déjà écrit).
- **Backlog à clore** : `26-10-12_debt_initial-fetch-sans-epoch-abort.md`.
- **Piège** : la génération doit être incrémentée **avant** toute opération Dexie de `clearLocal`, sinon une transaction déjà ouverte peut gagner ; vérifier la sérialisation Dexie.

### 09 — Fetch : fraîcheur, tombstone, curseur, périmètre, déclencheur

- **Sites** :
  - `pb-collection.ts` :: `runFetch` : upsert conditionnel (`existing.updated > incoming.updated` → skip, égalité écrite), lecture des tombstones `db.deletions` (`targetCollection === collectionName`) dans la transaction, curseur `max(existant, capToClientClock(maxUpdated))`.
  - `pb-collection.ts` :: handler SSE : même upsert conditionnel + précédence tombstone.
  - `pb-types.ts` : `PbFetchOptions.reconcileFilter?: (row: T) => boolean` ; `reconcileLocalRows` reçoit le prédicat.
  - `EventsStore.#sessionFetchOptions()` : ajouter `reconcileFilter` avec **le même `floor`** que `epochFilter`.
  - `session-orchestrator.ts` :: `#scheduleResync` : `pendingTrigger` (raison la plus récente, `forceReconnect` en OU), rejeu une seule fois en fin de passe, drop du déclencheur arrivé pendant le rejeu.
- **Tests** : `pb-collection-reconcile.test.ts` (event J-120 conservé), `pb-sync-session-cursor.test.ts`, `pb-sync-delta-realtime.test.ts` (record plus vieux ignoré / égalité écrite / tombstone gagnante), `session-orchestrator.test.ts` (rejeu une fois, pas de boucle) — le test actuel « droppé » est à inverser.
- **Seam** : `FakePocketBase.putRecord` avec `updated` explicite ; `db.deletions` seedé directement.
- **Docs** : ADR 0006 (règle « périmètre réellement interrogé »), ADR 0008 (déjà écrit), `db-sync/README.md` § Query options + Flow 1.
- **Piège** : le curseur `max()` doit être calculé **dans** la transaction avec l'existant lu dedans (sinon course) ; `meta` est aujourd'hui lu hors transaction.

### 10 — Fetch : équipes fantômes et suppressions publiques

- **Sites** :
  - `NativeTeamsStore.#loadTeams` : supprimer de `db.nativeTeams` les ids absents de la réponse.
  - `NativeTeamsStore` constructeur : déclarer `resetCursorAndSync: () => store.syncRevalidate()` (les handlers `team_joined`/`team_left` de `GlobalState.#setupUserRealtime` itèrent déjà cette capacité).
  - `RecipesStore.#collection` : `createSyncCollection(..., "recipes", { sessionCursor: true })` (TTL 24 h par défaut).
- **Tests** : `globalstate-team-join-resync.test.ts` (le pin `["events","materiel","materiel_loan","teamdocs"]` gagne `teams` ; séparer `team_left` de `team_updated` — `team_updated` ne doit toujours pas reset), nouveau test équipe fantôme (`db.nativeTeams` absent au boot), nouveau test recette supprimée rattrapée au boot visiteur.
- **Seam** : `seed-dexie` + `putRecord` ; `recipes` `sessionCursor` se teste via `pb-sync-session-cursor` (patron existant).
- **Docs** : `db-sync/README.md` § Session cursor (recettes), ADR 0008 conséquence.
- **Piège** : `#loadTeams` écrit `db.nativeTeams.put` en boucle après la purge ; l'ordre purge-puis-put doit rester.

### 11 — Lecture : cache-first et verdict d'initialisation

- **Sites** :
  - `MaterielStore.loadCache` : appeler `#startObservation()` (après purge, avant réseau) ; rendre `#startObservation` idempotent ; le retirer de `#runRevalidation`.
  - `ProductsStore.initialize` : `#startDataSubscription(eventId)` au début (dès le scope posé), avant `initialFetch` ; retourner un verdict `ready | stale | failed` ; `retry(eventId)`.
  - `EventMaterielStore.initializeForEvent` / `EventTodosStore.initializeForEvent` : retourner le même verdict (le bridge est déjà avant le fetch) ; `failed` si aucun cache et réseau KO.
  - Pages `EventMaterielPage`, `EventTodosPage`, `EventProductsPage` : marquer `initialisedFor` pour `ready`/`stale`, afficher « Réessayer » sur `failed` sans re-marquer.
- **Tests** : `stores-session-fullsync.test.ts` (boot hors ligne avec cache Materiel), `event-materiel-store-resync.test.ts`, nouveau test verdict (les trois états), test composant du bouton « Réessayer » (ADR 0004).
- **Seam** : `FakePocketBase` dont `getFullList` rejette (réseau), Dexie seedé ; montage de page/composant via `mountSvelte`.
- **Docs** : ADR 0009 (déjà écrit), `docs/svelte-app.md` § Pattern store (contrat verdict), `docs/flux-session.md` §1.
- **Piège** : les pages keyées par `eventId` doivent lire le verdict sans créer de boucle d'effet (marquage seulement sur `ready`/`stale`).
- **Livré** : voir § 11 — faits ancrés à la livraison. Écarts au pont : le verdict est porté par les stores (type partagé `stores/init-verdict.ts`) et non par les pages ; le marquage vit dans un helper commun `utils/scoped-init.svelte.ts` (les trois pages le consomment) ; le retry UI est un composant `RetryNotice`.

### 12 — Lecture : visibilité de l'optimisme (`_rev`)

- **Sites** :
  - `pb-collection.ts` : `SYSTEM_FIELDS`/`stripSystemFields` excluent `_rev` de l'envoi ; `update()` écrit `{ ...data, _rev: (current._rev ?? 0) + 1 }` en optimiste (rollback = `table.put(current)` restitue l'ancien `_rev`) ; `createBatch.send` incrémente aussi `_rev` sur ses écritures optimistes.
  - `aw-bridge.ts` : comparaison `(updated, _rev)`.
  - `aw-types.ts` / types app : `_rev?: number` sur `PbDoc` (ou type local).
  - `ProductsStore.#onDataChange` : fingerprint inclut `raw?._rev` et les `_rev` des purchases.
- **Tests** : `products-store-reactivity.test.ts`, `pb-sync-fullchain.test.ts`, nouveau test `aw-bridge` (`table.update` sans bump `updated` → map change ; rollback → retour).
- **Seam** : Dexie direct + bridge (pas de transport nécessaire).
- **Docs** : ADR 0009 (déjà écrit), `db-sync/README.md` § Flow 3 (optimistic).
- **Piège** : `_rev` ne doit jamais atteindre PocketBase (un champ inconnu → 400) ; vérifier le strip sur `create`, `update`, `createBatch`, `upsert`.
- **Livré** : voir § 12 — faits ancrés à la livraison.

### 13 — Lecture : canaux d'erreur et bannière de fraîcheur

- **Sites** :
  - `App.svelte` : `displayError` supprimé (garder `initError` pour l'écran `ERROR`) ; retirer l'`ErrorAlert` globale authentifiée.
  - Nouveau helper app-side `describeSyncError(err)` (emplacement à trancher : `$lib/services/` ou `$lib/utils/`).
  - Stores : effacer `#error` au début de chaque passe (`EventsStore.#runRevalidation`, `RecipesStore.#fetchAndMerge`, `ProductsStore.#runRevalidation`, `RecipeDataStore.#runRevalidation`) ; `#error` réservé aux pages non rendables.
  - Pages : `RecipesListPage`, `DocumentListPage`, `EventDocumentsPage`, `MaterielPage`, `LoansPage`, `DashboardPage`, `TeamsManagement`, `EventMaterielPage` → ne plus remplacer le contenu sur erreur de transport.
  - Nouvelle bannière de fraîcheur globale (composant + état `lastSyncAt`/verdict de l'orchestrateur) ; écrire `lastSyncAt` en fin de passe complète.
  - Hors ligne : désactiver les écritures avec toast (emplacement de la garde à trancher).
- **Tests** : tests composants ADR 0004 (bannière, absence de toast de sync, « Réessayer »), tests stores (erreur collante effacée), `App` non promu global, test helper messages (status 0/401/403/404/400/5xx).
- **Seam** : `mountSvelte` + `toast-stub` + `wait-for-condition` ; pour la bannière, état d'orchestrateur pilotable.
- **Docs** : ADR 0009, `docs/ui-conventions.md` (canaux), `docs/flux-session.md` §5-6.
- **Arbitrage à remonter** : la garde « écritures désactivées hors ligne » n'a pas de propriétaire désigné (lib vs UI). Sans décision, risque de disperser la règle dans chaque store.

### 14 — Schéma : références faibles des projections

> **Implémenté** (voir § Décisions et § Vérifications). Deux écarts au pont :
> valeurs sauvegardées/restaurées en SQL brut (un save record par record
> réécrirait les autodates `updated` des 164 lignes et casserait les curseurs
> delta des clients) ; les deux champs passent par `TEXT_REF_FIELDS` de
> `3-import-pb.ts` (c'est ce remap qui garantit l'id PB en sortie, jamais le
> refId `aw_…`). Le typegen a tourné sur une copie migrée (fait 42).

- **Sites** :
  - Nouvelle migration `pocketbase/pb_migrations/<ts>_event_materiel_weak_refs.js` : sauvegarder `sourceMaterielId`/`loanId`, **supprimer** les champs (type change interdit sur le même id — `docs/pocketbase_collections.md` § Règle de maintenance), recréer en `text` avec des **ids neufs**, restaurer les valeurs ; `down` inverse.
  - `scripts_dev/3-import-pb.ts` :: `RELATION_FIELDS` (retirer les deux champs) ; `-order`/commentaires.
  - `scripts_dev/validate-migration.ts` :: `RELATION_FIELDS` et `inferTargetCollection` (retirer les deux entrées de validation relationnelle).
  - `scripts_dev/2-transform-data.ts` :: `resolveRelation` **reste** (il produit l'id PB cible, qui devient la valeur texte).
  - `svelte-app/src/lib/types/pb-generated.ts` : régénérer (`bun run generate-types`, lit `pocketbase/pb_data/data.db` migrée) ; `pb.d.ts` déjà `string | null`.
  - `docs/pocketbase_collections.md` : règle « relation ou référence faible » + renvoi ADR 0010.
- **Tests/probe** : un test d'import ou un probe (`scripts_dev/probe-t12-…`) vérifie qu'une projection avec id orphelin est acceptée et qu'un id existant n'est plus validé relationnellement.
- **Seam** : probe contre PB de dev (le typegen exige une base migrée) ; sinon test de la fonction de transformation (`2-transform-data`) sans serveur.
- **Piège** : l'import d'un `event_materiel` référence `sourceMaterielId`/`loanId` **avant** que la conversion ne soit appliquée côté données locales ; vérifier que la valeur `aw_…` du JSON export est bien le refId remappé en id PB (`resolveRelation`), pas la valeur brute.
- **Finding différé (hors ticket)** : `scripts_dev/3-import-pb.ts` déclare `event_materiel.groupId` comme relation alors que le schéma le type `text` (anomalie préexistante ; ne pas la corriger dans 14 sans décision).

### 15 — Harnais : faux transport transactionnel

- **Sites** : `stores/__tests__/harness/stub-pb.ts`.
  - **Déjà présent** : batch transactionnel multi-collections (ombre + commit si tout passe), id client dupliqué → échec du lot, validation relationnelle et index uniques.
  - **À ajouter** : injection d'échec de la n-ième sous-requête (`failBatchAt` / `failNextBatch({ collection, index })`) pour prouver « rien n'est committé » ; `unsubscribeAll`/`isConnected`/`onDisconnect` sur `pb.realtime` (si 05 l'exige) ; **évaluation des filtres d'abonnement** à l'`emit` (si 06 l'exige) ; documenter le contrat et les limites (fichier d'en-tête ou `harness/README`).
- **Tests** : nouveau `stub-pb.test.ts` (contrat du harnais), `pb-collection-bulk-chunking.test.ts`, `pb-collection-upsert.test.ts`.
- **Seam** : le harnais est le seam ; les nouveaux comportements doivent être exportés/paramétrables pour les tests de stores et de composants.
- **Docs** : commentaire de module du stub (fidélité + limites), `docs/svelte-app.md` § Canons de vérification si le contrat change.

### 16 — Écriture : lot multi-collections atomique

- **Sites** :
  - `pb-collection.ts` : nouvelle primitive `createSyncBatch()` (un seul `pb.createBatch()`, sous-requêtes sur plusieurs collections, transaction serveur, écritures optimistes + rollback **par collection**) ; refactor de `createBatch` mono-collection pour la réutiliser ; `PB_BATCH_MAX_REQUESTS` passe à **50** ; refus explicite au-delà de 50 (jamais de découpage) ; `bulk*` conservent leur découpage et signalent l'échec par lot.
  - `pb-types.ts` : types des opérations multi-collections.
  - `pb-sync.ts` : export.
  - `db-sync/README.md` : nouvelle section « Deployment prerequisites » (activation du batch, `maxRequests`, timeout, conséquence d'un serveur non configuré), JSDoc de la constante, retrait de l'item S2 et mise à jour du § Bulk chunking.
- **Tests** : `pb-collection-bulk-chunking.test.ts` (les attentes utilisent la constante — elles suivent ; vérifier le commentaire 100), nouveau test multi-collections (échec 2ᵉ collection → aucune des deux committée, cache restauré), test refus > 50.
- **Seam** : `stub-pb` batch transactionnel (déjà) + injection d'échec (ticket 15).
- **Piège** : `PB_BATCH_MAX_REQUESTS` sert aussi de borne aux `bulk*` existants ; le passage à 50 change le nombre de requêtes des flux d'achat/todos (tests au spy `createBatch` : vérifier les compteurs).
- **Livré** : `createSyncBatch(pb)` reçoit le client explicitement (même injection que `createSyncCollection`, pas de singleton créé dans la primitive) ; le mono `createBatch()` et le multi partagent un cœur unique `sendBatch()` (transaction, optimisme, rollback) — le mono hérite donc aussi du refus au-delà de 50. Les collections sans miroir Dexie (`teams`, `notifications`) sont server-only : rien à écrire ni à annuler localement. Aucun module neuf, les types vivent dans `pb-types.ts`. Seul écart de compteur : aucun test ne comptait les `createBatch` en dehors de `pb-collection-bulk-chunking` (commentaires 100 → 50, attentes déjà pilotées par la constante).

### 17 — Écriture : ids client et clé d'intention

- **Sites** :
  - Nouveau module partagé (ex. `svelte-app/src/lib/db-sync/intent-key.ts` ou `$lib/utils/intent-key.ts`) : `newPbId()`, réutilisation, mode mémoire vs `sessionStorage` (clé par écran/formulaire, effacée au succès), réconciliation par relecture (`view(id)`), rejet si la clé est inconnue du serveur.
  - `pb-collection.create`/`upsert` : déjà `keepId` — pas de changement de primitive.
  - Sites de création du périmètre : `EventTodosStore.addTodo/addTodos`, `ProductsStore.createPurchase/createGroupPurchase/createExpense/createProduct`, `TeamdocsStore.createDocument/createEventDocument`, `MaterielStore.createMateriel/createLoan`, `RecipesStore.createRecipe`, `RecipeDataStore.addIngredient/addCategory`, `EventMaterielStore.addItem`, `NativeTeamsStore.createTeam` (appel PB direct), `pb-invitations.createShareLink`.
  - Formulaires des flux coûteux : `LoanForm`, `GroupPurchaseModal`, `AddProductModal`/`PurchaseManager`, invitation (`InviteMembersForm`), référence `EventCreatePage` (déjà en mémoire — anodin).
- **Tests** : `events-store-create.test.ts` (référence), nouveaux tests « réponse perdue → resoumission même session », « resoumission après rechargement (sessionStorage) », « clé inconnue → erreur d'origine ».
- **Seam** : `FakePocketBase` (id préservé + rejet dupliqué déjà fidèle) ; `sessionStorage` jsdom.
- **Docs** : `db-sync/README.md` § Create idempotency seam (généralisation), ADR 0004 si un formulaire change de contrat.
- **Piège** : les produits virtuels portent un **id sémantique** (`slug_eventId`, underscore) — ne pas leur appliquer `newPbId()` (format `[a-z0-9]{15}`) ; `#ensureSyncedProduct` doit rester maître.
- **Recouvrement WIP** : `services/pb-invitations.ts` est dans la claim étrangère `AWAITING-OK` ; ne pas éditer ce fichier pour 17 tant que la claim n'est pas levée (ou traiter les invitations hors périmètre de 17).
- **Livré** : module `svelte-app/src/lib/db-sync/intent-key.ts` — `IntentKey` (scope, slots, mémoire ou `sessionStorage`, `clear`), `createWithIntent` (id client + relecture sous la clé), `reconcileIntent(s)` (tout ou rien, miroir Dexie via `getTable()`), `clearPersistedIntentKeys()` appelé au logout. Les 8 stores de création prennent un `IntentKey` optionnel ; les méthodes multi-lignes dérivent les slots (`line:i`, `expense`, `header`/`allocation`, `catalog:<nom>`). `EventsStore` délègue au même geste en gardant sa signature `submissionKey?: string`. Produits virtuels : `#ensureSyncedProduct` reste maître, aucun `newPbId()` sur un id sémantique. Formulaires coûteux (`LoanForm`, `GroupPurchaseModal`, `AddProductModal`, validation rapide, dépenses) en `sessionStorage` avec effacement au succès ; l'`invoiceId` FACTURE_/VALID_ dérive de l'intention. Formulaires anodins en mémoire. `services/pb-invitations.ts` non touché (claim).

### 18 — Écriture : échec partiel explicite et compteurs exacts

- **Sites** :
  - `pb-collection.ts` : `bulkCreate/bulkUpdate/bulkUpsert/bulkDelete` accumulent le committé et lèvent `PartialBatchError { committed, failedAt, cause }` au premier lot en échec.
  - `ProductsStore.createGroupPurchase` : compteurs exacts (produits **matérialisés**, achats committés, dépense), `success: false` + compteurs réels ; rejeu par **pré-filtrage** des ids déjà présents (pas d'upsert de rejeu).
  - `ProductsStore.batchUpdateProducts` : conserver `updatedCount` = committé, remonter l'erreur typée.
  - `EventTodosStore.addTodos` : même sémantique.
  - `GroupPurchaseModal` : message distinguant lignes enregistrées / manquantes (et non un succès générique).
- **Tests** : `GroupPurchaseModal.test.ts` (le test épinglé « les achats sont vides » est un bug connu — lire avant de casser), `products-store-create.test.ts`, nouveau test `pb-collection-bulk-partial`.
- **Seam** : injection d'échec du harnais (ticket 15) + spy `createBatch`.
- **Docs** : `db-sync/README.md` § Bulk chunking (rollback par lot + erreur typée), backlog `26-10-13_debt_t04-total-products-created.md` clos (fichier supprimé au ticket 18).
- **Arbitrage tranché** : `totalProductsCreated` compte les **upserts réellement matérialisés** (pas `productsData.length`) ; `totalPurchasesCreated` compte les lignes **présentes** (pré-existantes miroitées + lots committés de la tentative), ce qui rend le rejeu idempotent sans gonfler le compteur ; `totalExpensesCreated` reste 0/1. Le test épinglé « les achats sont vides » avait pour cause la date de service du fixture (jour vs ISO), pas le filtre `q < 0` — le filtre est neutralisé en `q !== 0` + valeur absolue.

### 19 — Écriture : erreurs domaine et suppression de matériel

- **Sites** :
  - `pb-collection.ts` : classes `RecordReferencedError`, `RecordConflictError`, `RecordForbiddenError`, `RecordValidationError` ; mapping best-effort **par opération + status + forme `response`**, sans texte de message (400 sur `remove` → `RecordReferencedError` ; 400 create/update → `RecordValidationError` ; 409/unicité → `RecordConflictError` ; 403 → `RecordForbiddenError`).
  - `pb-sync.ts` : exports des classes.
  - `MaterielStore.deleteMateriel` : laisser remonter l'erreur typée (ne pas la noyer en `#error` global) ; `MaterielModal` affiche le message métier.
  - Nouveau hook `pocketbase/pb_hooks/` (ex. `materiel-delete-guard.pb.js`) sur **`onRecordDeleteRequest`** (nom JSVM 0.37.5) : refuser si un `materiel_loan` `asked`/`accepted` référence le matériel **via le JSON `materiels`** (scan JSVM, JSON non traversable) ; détacher les enfants `storeIn` (`storeIn → ""`) + log ; laisser passer `completed`/`refused`/`canceled`.
  - Fonction de décision pure extraite (ES5, `module.exports`, patron `pb_hooks/lib/mailer.js`) pour test vitest.
  - Probe serveur (patron `probe-t03-loan-eventmateriel.ts`) : delete réel, tombstone produite, refus actif, détachement rangement.
- **Tests** : `pb-collection-errors-remove.test.ts` (ajouter 400 référence → type), `materiel-store-*` (message, état local cohérent), test pur de la décision du hook, probe.
- **Seam** : seam 1 pour les classes et la décision ; probe live pour le branchement `onRecordDeleteRequest` + tombstone.
- **Docs** : `docs/pocketbase_collections.md` (hook + références faibles), ADR 0006/0010 (déjà écrits).
- **Piège / risque** : un module JS hors de `svelte-app/` importé par un test vitest (`include: src/**`) peut être bloqué par la racine Vite — prévoir le chemin/alias ou un test de la copie TS de la décision (à trancher).
- **Livré** :
  - `pb-collection.ts` expose les quatre classes (`RecordReferencedError`, `RecordConflictError`, `RecordForbiddenError`, `RecordValidationError`) ; `toDomainWriteError` classe **par opération + statut + forme `response`**, jamais sur le texte : `400` sur `remove` → référencé, `400` create/update → validation, `validation_not_unique`/`409` → conflit, `403` → interdiction. Les erreurs typées conservent `status`, `response` et `cause`, donc les mappings existants (`isUniqueNameRejection` de `ProductsStore`) continuent de fonctionner. Les échecs de lot restent bruts (`PartialBatchError.cause`).
  - Hook `pocketbase/pb_hooks/materiel-delete-guard.pb.js` sur `onRecordDeleteRequest` : pré-filtre `status = asked || accepted`, balaie le JSON des prêts (non traversable), refuse par `BadRequestError` (400, delete annulé) ; détache les enfants `storeIn` (`storeIn → ""`) + log `Materiel children detached` ; laisse passer tout statut non actif. Décision pure dans `pb_hooks/lib/materiel-delete-guard.js`, chargée par `require()` **dans** le handler (patron `tombstones.js`).
  - **Piège mesuré** : `record.get("materiels")` rend les **octets** du JSON (`[]uint8`), pas un objet ; la fonction pure décode tableau d'items / chaîne / octets (fait 46).
  - Seam vitest tranché **par la mesure** : un test sous `svelte-app/src` importe directement `../../../../../pocketbase/pb_hooks/lib/materiel-delete-guard.js` — Vitest le transforme (CJS → interop) sans alias ni changement de config ; pas de copie TS. Vérifié par `tmp-import-hook-lib.test.ts` jetable (`/tmp/orchestrate/tests-t19-import-measure.log`), supprimé ensuite.
  - App : `MaterielStore.deleteMateriel` ne touche plus `#error` (l'échec typé appartient à l'appelant) ; `resolveMaterielDeleteError` porte les messages métier ; `MaterielModal` passe le résolveur au toast et absorbe le rejet en gardant la modale ouverte (plus de rejet non géré).
  - Probe `scripts_dev/probe-t19-materiel-delete.ts` : refuse le port 8090 et exige `PB_PROBE_URL`/`--url=` ; sur copie jetable (`/tmp/orchestrate/pb-t19`, port 8091), vérifie refus actif (400, record intact, 0 tombstone), delete `completed` (204, tombstone, projection conservée), détachement `storeIn`, et refus-avant-détachement. Verte sur les hooks réels (`/tmp/orchestrate/probe-t19-realhooks.log`).
  - Tests : `pb-collection-errors-remove.test.ts` +5, `materiel-delete-guard.test.ts` (12), `materiel-store-delete.test.ts` (4), `MaterielModal.test.ts` (1) ; un test de 17 (`materiel-store-loan-sync`) épingle désormais `RecordValidationError` au lieu du texte serveur brut.
  - Docs : `docs/pocketbase_collections.md` § Suppression d'un matériel (hook, décision pure, piège JSVM, probe) ; `db-sync/README.md` § Error Handling (quatre erreurs domaine, best-effort, hook autoritaire) et API `remove` (400 → référencé). ADR 0006/0010 relus : rien de faux, aucune modification.

### 20 — Écriture : prêt et projection atomiques

- **Sites** :
  - `MaterielStore.createLoan` : remplacer `create` + compensation par un `createSyncBatch()` unique (`materiel_loan` create + `event_materiel` créations/mises à jour).
  - `MaterielStore.updateLoan` : batch `materiel_loan.update` + `event_materiel` (update/delete/create) ; en cas d'échec, `PartialBatchError`/erreur partielle typée — plus de prêt « source de vérité » avec projection divergente.
  - `MaterielStore.completeLoanWithReturn` : N updates de stock `materiel` + update du prêt dans le même batch.
  - `EventMaterielStore.addHeaderWithAllocation` : deux créations dans le même batch.
  - `EventMaterielStore.syncFromLoan` : batch des creates/updates/removes ; `#removeItemAndUpdateLoan` : batch remove + update du prêt ; `deleteLoan`/`refuseLoan`/`cancelLoan` : nettoyage des projections dans le batch.
- **Tests** : `materiel-store-loan-sync.test.ts` (le test de compensation devient test d'atomicité : aucun prêt fantôme, aucune projection orpheline), `event-materiel-store-resync.test.ts`, nouveau test échec 2ᵉ collection, probe serveur d'atomicité.
- **Seam** : `stub-pb` batch transactionnel + injection d'échec ; probe live.
- **Docs** : `db-sync/README.md` § Batch (multi-collections), ADR 0003/0006/0010.
- **Piège majeur** : récursion `#removeItemAndUpdateLoan` → `materielStore.updateLoan` → `eventMaterielStore.syncFromLoan`/`removeByLoanAndEvent` → `#removeItemAndUpdateLoan`. L'atomicité exige une **voie interne** de mise à jour du prêt qui ne redéclenche pas la projection (sinon boucle ou double écriture dans le batch).
- **Livré** :
  - `MaterielStore.createLoan` : un lot `materiel_loan.create` + `event_materiel` (header/allocation) ; réconciliation par la clé d'intention, puis réparation de la projection par **relecture serveur** (`repairLoanProjection`) — aucun rejeu d'écriture, aucun doublon.
  - `MaterielStore.updateLoan` : un lot dès qu'un event ou des matériels changent (retrait ancien event + upserts/retraits du nouvel event ; une liste de matériels vidée retire la projection) ; sans projection, la voie unitaire garde les erreurs typées de 19. `completeLoanWithReturn` ajoute les updates de stock `materiel` au **même** lot ; `deleteLoan`/`refuseLoan`/`cancelLoan` y joignent le delete/update du prêt et le retrait des projections.
  - **Voie interne** : `MaterielStore.stageLoanUpdate` (écrit le prêt sans projection) et `EventMaterielStore.stageLoanProjection`/`stageLoanRemoval` (enregistrent les jambes de projection). `#removeItemsAndUpdateLoans` groupe les retraits par prêt et n'émet qu'un update par prêt — plus de récursion ni de double écriture.
  - **Appariement stable** : ids de projection dérivés de `(prêt, matériel, rôle)` (`derivePbId`) et écrits en `upsert` ; le header auto-créé porte `loanId` (provenance) et part avec le prêt, sauf s'il reste référencé par un apport non lié (alors détaché `loanId: null`).
  - **Erreur** : `EventMaterielSyncError` (message métier « rien n'a été appliqué », cause conservée) pour tout échec d'un lot portant une projection ; `LoanForm` l'affiche en **erreur** (plus en avertissement de succès partiel).
  - **Limite** : 1 prêt + 2N lignes → 24 matériels est le plafond pratique d'un prêt (au-delà, refus `SyncBatchLimitError`, jamais découpé). Documenté dans `db-sync/README.md`.

---

## Carte des ensembles d'écriture (séquencement / conflits)

| Ticket | Fichiers / modules touchés | Zones partagées |
|---|---|---|
| **05** | `db-sync/pb-realtime.ts`, `pb-collection.ts`, `pb-types.ts`, `registry.ts`, `session-orchestrator.ts`, `pb-sync.ts` ; `stores/GlobalState`, `StatusBarStore`, `EventsStore`, `MaterielStore`, `TeamdocsStore`, `NativeTeamsStore`, `RecipesStore`, `deletions-channel` ; `components/ui/StatusBar.svelte` | **`pb-collection` (hot)**, `session-orchestrator`, `GlobalState`, tous les `setupRealtime` |
| **06** | `stores/EventMaterielStore`, `EventTodosStore`, `ProductsStore` ; `db-sync/pb-collection.ts` (ref/ref-count) | `pb-collection`, stores event-scoped, `stub-pb` (filtres) |
| **07** | `db-sync/session-orchestrator.ts`, `pb-collection.ts`, `pb-types.ts` ; `stores/GlobalState`, `StatusBarStore` ; `components/AuthModal` (ou nouveau modal) ; `main.ts` ou `GlobalState` (listener `storage`) | `pb-collection`, `session-orchestrator`, `GlobalState`, StatusBar |
| **08** | `db-sync/pb-collection.ts`, `pb-types.ts`, `pb-sync.ts` ; `revalidate-gate.ts` (suppression) ; 9 stores (retrait gate) | **`pb-collection` (hot)**, tous les stores |
| **09** | `db-sync/pb-collection.ts`, `pb-types.ts`, `session-orchestrator.ts` ; `stores/EventsStore` | **`pb-collection` (hot)**, `session-orchestrator`, `EventsStore` |
| **10** | `stores/NativeTeamsStore`, `RecipesStore` ; `stores/GlobalState` (capacité seulement) | `GlobalState` (07), `RecipesStore` (13, 17) |
| **11** | `stores/MaterielStore`, `ProductsStore`, `EventMaterielStore`, `EventTodosStore` ; `stores/init-verdict.ts` ; `utils/scoped-init.svelte.ts` ; routes `EventMaterielPage`, `EventTodosPage`, `EventProductsPage` ; `components/ui/RetryNotice.svelte` ; harnais `setup.ts` (stub `element.animate`) | `MaterielStore` (17, 19, 20), `ProductsStore` (06, 12, 13, 17, 18), pages (13) |
| **12** | `db-sync/aw-bridge.ts`, `pb-collection.ts`, `aw-types.ts` ; `stores/ProductsStore` ; types | **`pb-collection` (hot)**, `ProductsStore` |
| **13** | `App.svelte` ; 6–8 stores (`#error`) ; 8 routes/pages ; nouveau helper ; nouvelle bannière ; `StatusBar` | `App.svelte` (nouveau), stores, pages, `StatusBar` (05, 07) |
| **14** | nouvelle migration `pb_migrations` ; `scripts_dev/3-import-pb.ts`, `validate-migration.ts`, `2-transform-data.ts` (lecture) ; `types/pb-generated.ts` ; `docs/pocketbase_collections.md` | `pb-generated.ts` (types partagés), docs schéma |
| **15** | `stores/__tests__/harness/stub-pb.ts` (+ helpers) | harnais (05, 06, 16, 18, 20) |
| **16** | `db-sync/pb-collection.ts`, `pb-types.ts`, `pb-sync.ts` ; `db-sync/README.md` | **`pb-collection` (hot)**, README |
| **17** | `db-sync/intent-key.ts` (nouveau) ; 8 stores de création (`EventsStore`, `EventTodosStore`, `ProductsStore`, `TeamdocsStore`, `MaterielStore`, `RecipesStore`, `RecipeDataStore`, `EventMaterielStore`, `NativeTeamsStore`) ; formulaires `LoanForm`, `GroupPurchaseModal`, `AddProductModal`, `EventProductsPage`, `GlobalPurchasesModal`, `InvoiceDetailModal`, todos, matériel, équipes, ingrédients, catégories, documents, recettes ; `GlobalState` (purge au logout) ; `docs/svelte-app.md` | stores (11, 12, 13, 18, 19, 20), formulaires (18), **`services/pb-invitations.ts` exclu** (claim étrangère `AWAITING-OK`) |
| **18** | `db-sync/pb-collection.ts`, `ProductsStore`, `EventTodosStore`, `GroupPurchaseModal`, `db-sync/README.md`, backlog T04 | **`pb-collection` (hot)**, `ProductsStore`, `EventTodosStore` |
| **19** | `db-sync/pb-collection.ts`, `pb-sync.ts` ; `MaterielStore` ; `MaterielModal` ; nouveau hook + `pb_hooks/lib` ; probe | **`pb-collection` (hot)**, `MaterielStore` (11, 17, 20), hooks |
| **20** | `MaterielStore`, `EventMaterielStore`, `db-sync/pb-collection.ts` (primitive) ; probe | **`pb-collection` (hot)**, `MaterielStore`, `EventMaterielStore` |

**Chevauchements structurants** :

1. **`db-sync/pb-collection.ts`** est édité par 05, 07, 08, 09, 12, 16, 18, 19, 20 (et 06 pour la ref) : c'est le point chaud du run. Un seul propriétaire à la fois ; l'ordre proposé ci-dessous le sérialise.
2. **`session-orchestrator.ts`** : 05, 07, 08 (contrôle), 09. Après 09, plus aucun ticket D4 n'y touche.
3. **`stores/GlobalState.svelte.ts`** : 05, 07, 10. Finir 10 après 07.
4. **`ProductsStore.svelte.ts`** : 06, 11, 12, 13, 17, 18 — le plus gros recouvrement de stores ; séquencer 06 → 11 → 12 → 13 → 17 → 18.
5. **Harnais** : 15 doit précéder les tests de 06 (filtres), 16 (échec du lot), 18 et 20 (échec partiel) ; 05 si le fake realtime est étendu.
6. **Claim étrangère** : `services/pb-invitations.ts` (ticket 17) et `services/pb-auth.ts` (aucun ticket de ce lot) sont revendiqués `AWAITING-OK` ; ne pas les éditer sans levée de claim.

**Fenêtres réellement disjointes** (si parallélisme souhaité malgré le choix séquentiel) :

- `14` (migrations/scripts/types/docs) ∥ `05` (cœur D1) : aucun fichier commun. La seule dépendance est `pb-generated.ts`, que 14 régénère et que 12 (typage `_rev`) ne touche pas.
- `15` (harnais) ∥ `14` : disjoints.
- `15` ∥ `05`/`07` : le harnais est un fichier de test ; les tests de 05/07 utilisent des mocks de module, pas le stub. Dès que 06 arrive, 15 devient un prérequis de **test** (filtres) — donc fenêtre fermée.
- Aucune autre paire n'est réellement disjointe (stores, pages, `pb-collection`).

### Ordre séquentiel proposé

| Rang | Ticket | Justification de l'ordre |
|---|---|---|
| 1 | **14** | Indépendant, requis par la spec avant les écritures D4 ; lead time long (migration + import + typegen) ; aucun conflit de fichier. |
| 2 | **15** | Indépendant, requis avant 06 (filtres), 16/18/20 (échec du lot) ; ne touche que le harnais. |
| 3 | **05** | Tête de la chaîne D1 ; possède `pb-realtime`, le contrat `subscribe`, l'orchestrateur et le logout. |
| 4 | **06** | Dépend de 05 (contrat `subscribe`, ids de souscription) et de 15 (filtres du faux transport). |
| 5 | **07** | Dépend de 05 ; termine les modifications de l'orchestrateur (taxonomie, suspension, modal). |
| 6 | **08** | Dépend de 07 ; point chaud `pb-collection` (génération + file), retire les gates des 9 stores. |
| 7 | **09** | Dépend de 08 ; même `runFetch` ; dernier ticket à modifier `session-orchestrator` (`pendingTrigger`). |
| 8 | **10** | Dépend de 08 ; stores seulement (`NativeTeamsStore`, `RecipesStore`) — profite de 09 pour ne plus toucher `pb-collection`. |
| 9 | **11** | Dépend de 10 ; ouvre D3 (cache-first, verdicts, pages). |
| 10 | **12** | Dépend de 11 ; `aw-bridge` + `pb-collection.update`/`createBatch` + fingerprint `ProductsStore`. |
| 11 | **13** | Dépend de 11 ; canaux d'erreur, bannière, suppression de `displayError`, pages. Gate d'entrée de 17. |
| 12 | **16** | Dépend de 12 + 15 ; **et de 09 de fait** (même fichier `pb-collection`) ; passe la constante à 50 et documente le déploiement. |
| 13 | **17** | Dépend de 13 + 16 ; helper d'intention, ids client, formulaires ; éviter `pb-invitations.ts` (claim). |
| 14 | **18** | Dépend de 16 + 17 ; `PartialBatchError`, compteurs, pré-filtrage. |
| 15 | **19** | Dépend de 14 + 16 + 17 ; erreurs domaine, hook `onRecordDeleteRequest`, probe. |
| 16 | **20** | Dépend de 16 + 17 + 19 ; prêt + projection atomiques, via une voie interne anti-récursion. |

---

## Vérifications empiriques

| # | Commande exacte | Log | Verdict |
|---|---|---|---|
| 1 | `mkdir -p /tmp/orchestrate` | — | répertoire créé |
| 2 | `cd svelte-app && bun run test 2>&1 \| tee /tmp/orchestrate/tests-baseline.log` | `/tmp/orchestrate/tests-baseline.log` | 120 fichiers / 808 tests verts, 132,32 s |
| 3 | `cd svelte-app && bun run check 2>&1 \| tee /tmp/orchestrate/check-baseline.log` | `/tmp/orchestrate/check-baseline.log` | 199 fichiers, 0 erreur, 0 warning |
| 4 | `bun run check:cycles 2>&1 \| tee /tmp/orchestrate/cycles-baseline.log` | `/tmp/orchestrate/cycles-baseline.log` | 421 fichiers, 1775 arêtes, 4 SCC baseline, aucun nouveau |
| 5 | `git --no-pager log --oneline -n 12 --decorate` | — | HEAD = `9e89a9b0` |
| 6 | `git --no-pager diff --stat e3db666a 9e89a9b0` | — | docs/trackers + 3 migrations `updated_users` uniquement (aucun code `svelte-app/src`) |
| 7 | `git --no-optional-locks status --short` | — | seul `run-report.md` non suivi |
| 8 | `ls -lt .scratch/wip/` + lecture | — | une claim étrangère `AWAITING-OK`, zones listées |
| 9 | `grep -rn "endSession\|isLive\|isRegistered\|lastError" svelte-app/src/lib/db-sync svelte-app/src/lib/stores` | — | 0 occurrence (non implémenté) |
| 10 | `grep -rn "reconcileFilter" svelte-app/src` | — | 0 occurrence |
| 11 | `grep -rn "addEventListener(\"storage\"" svelte-app/src` | — | 0 occurrence |
| 12 | `grep -rn "onRecordDeleteRequest\|beforeDelete" pocketbase/pb_hooks` | — | 0 occurrence |
| 13 | `grep -rn "totalProductsCreated: productsData.length" svelte-app/src/lib/stores/ProductsStore.svelte.ts` | — | 2 occurrences (bug de compteur présent) |
| 14 | `grep -n "shadow\|commit only if ALL" svelte-app/src/lib/stores/__tests__/harness/stub-pb.ts` | — | batch transactionnel déjà implémenté |
| 15 | `grep -rn "displayError" svelte-app/src/App.svelte` | — | 4 occurrences (erreur globale présente) |
| 16 | `grep -n "sessionCursor" svelte-app/src/lib/stores/RecipesStore.svelte.ts` | — | aucune (recettes sans sessionCursor) |
| 17 | `sqlite3 pocketbase/pb_data/data.db ".backup /tmp/orchestrate/pb-t14/pristine/data.db"` puis `pocketbase migrate up --dir=/tmp/orchestrate/pb-t14/up --migrationsDir=pocketbase/pb_migrations` | — | migration appliquée sur copie ; schéma `text`/`text` ; 164 valeurs conservées |
| 18 | `pocketbase migrate down 1` (copie) puis `migrate up` | — | round-trip exact : champs relation retrouvés (`relation3822674676`, `relation2132912479`), diff `EXCEPT` = 0 sur `(id, sourceMaterielId, loanId, created, updated)` |
| 19 | `cd svelte-app && bun x pocketbase-typegen --db /tmp/orchestrate/pb-t14/up/data.db --out src/lib/types/pb-generated.ts` | — | diff de 2 lignes (`RecordIdString` → `string`), rien d'autre |
| 20 | `bash -c 'timeout 60 pocketbase serve --http=127.0.0.1:8091 --dir=…/up --hooksDir=…/nohooks … ; env PB_URL=http://127.0.0.1:8091 bun run scripts_dev/probe-t14-weak-refs.ts'` | — | 5/5 VERDICT ok : schéma texte, cibles existantes acceptées, ids orphelins acceptés ; nettoyage 204 |
| 21 | `cd svelte-app && bun run check 2>&1 \| tee /tmp/orchestrate/check-14.log` | `/tmp/orchestrate/check-14.log` | 199 fichiers, 0 erreur, 0 warning |
| 22 | `cd svelte-app && bun run test 2>&1 \| tee /tmp/orchestrate/tests-14.log` | `/tmp/orchestrate/tests-14.log` | 120 fichiers / 808 tests verts, 106,13 s |
| 23 | comparaison import ↔ base (86 lignes JSON ↔ ids déterministes) | — | 0 mismatch : valeur importée = id PB remappé |
| 24 | `cd svelte-app && bun run test -- src/lib/stores/__tests__/harness/stub-pb.test.ts` | `/tmp/orchestrate/tests-15-targeted.log` | 12 tests verts (atomicité, conflit d'id, filtres, relations) |
| 25 | `cd svelte-app && bun run test -- src/lib/db-sync/__tests__/pb-collection-bulk-chunking.test.ts src/lib/db-sync/__tests__/pb-collection-upsert.test.ts src/lib/db-sync/__tests__/deletions-channel.test.ts` | `/tmp/orchestrate/tests-15-stub-consumers.log` | 3 fichiers / 19 tests verts, aucune attente modifiée |
| 26 | `cd svelte-app && bun run check 2>&1 \| tee /tmp/orchestrate/check-15.log` | `/tmp/orchestrate/check-15.log` | 199 fichiers, 0 erreur, 0 warning |
| 27 | `cd svelte-app && bun run test 2>&1 \| tee /tmp/orchestrate/tests-15.log` | `/tmp/orchestrate/tests-15.log` | 121 fichiers / 820 tests verts, 103,13 s |
| 28 | `bun run check:cycles 2>&1 \| tee /tmp/orchestrate/cycles-15.log` | `/tmp/orchestrate/cycles-15.log` | 422 fichiers, 1776 arêtes, 4 SCC baseline, aucun nouveau cycle |
| 29 | `cd svelte-app && bun run test 2>&1 \| tee /tmp/orchestrate/tests-13-full-final.log` | `/tmp/orchestrate/tests-13-full-final.log` | 141 fichiers / 972 tests verts, 119,82 s |
| 30 | `cd svelte-app && bun run check 2>&1 \| tee /tmp/orchestrate/check-13-final.log` | `/tmp/orchestrate/check-13-final.log` | 204 fichiers, 0 erreur, 0 warning |
| 31 | `bun run check:cycles 2>&1 \| tee /tmp/orchestrate/cycles-13.log` | `/tmp/orchestrate/cycles-13.log` | 453 fichiers (203 `.svelte`), 1969 arêtes, 4 SCC baseline, aucun nouveau cycle |
| 32 | `cd svelte-app && bun run test <8 suites ciblées> 2>&1 \| tee /tmp/orchestrate/tests-13-review-targeted-2.log` | `/tmp/orchestrate/tests-13-review-targeted-2.log` | 8 fichiers / 25 tests verts |
| 33 | `cd svelte-app && bun run test 2>&1 \| tee /tmp/orchestrate/tests-13-review-full.log` | `/tmp/orchestrate/tests-13-review-full.log` | 143 fichiers / 981 tests verts, 118,27 s |
| 34 | `cd svelte-app && bun run check 2>&1 \| tee /tmp/orchestrate/check-13-review.log` | `/tmp/orchestrate/check-13-review.log` | 204 fichiers, 0 erreur, 0 warning |
| 35 | `bun run check:cycles 2>&1 \| tee /tmp/orchestrate/cycles-13-review.log` | `/tmp/orchestrate/cycles-13-review.log` | 455 fichiers (203 `.svelte`), 1998 arêtes, 4 SCC baseline, aucun nouveau cycle |
| 36 | `cd svelte-app && bun run test <6 suites ciblées> 2>&1 \| tee /tmp/orchestrate/tests-final-review-13-targeted.log` | `/tmp/orchestrate/tests-final-review-13-targeted.log` | 6 fichiers / 43 tests verts |
| 37 | `cd svelte-app && bun run test 2>&1 \| tee /tmp/orchestrate/tests-final-review-13-full.log` | `/tmp/orchestrate/tests-final-review-13-full.log` | 150 fichiers / 1072 tests verts, 164,28 s |
| 38 | `cd svelte-app && bun run check 2>&1 \| tee /tmp/orchestrate/check-final-review-13.log` | `/tmp/orchestrate/check-final-review-13.log` | 204 fichiers, 0 erreur, 0 warning |
| 39 | `bun run check:cycles 2>&1 \| tee /tmp/orchestrate/cycles-final-review-13.log` | `/tmp/orchestrate/cycles-final-review-13.log` | 463 fichiers (203 `.svelte`), 2069 arêtes, 4 SCC baseline, aucun nouveau cycle |

---

## Pièges

1. **PocketBase JSVM** : ES5 strict (pas d'arrow, pas de `let`/`const` dans les hooks), `?=` cassé en 0.37.5 (`~` à la place), ids système `_pb_users_auth_`. Le nom du hook de suppression est **`onRecordDeleteRequest`** (vérifié dans `pb_data/types.d.ts`), pas `onRecordBeforeDelete…`.
2. **JSON non traversable côté serveur** : `materiel_loan.materiels` ne peut pas être filtré par `findRecordsByFilter` ; le hook 19 doit charger les prêts actifs puis tester le JSON en JS.
3. **Changement de type de champ** : PocketBase interdit de changer le type sur le même `id` (échec au save/au boot) — la migration 14 doit créer des champs neufs et restaurer les valeurs.
4. **`generate-types` lit la base live** (`pocketbase/pb_data/data.db`) : après migration, il faut une instance migrée ou un équivalent ; `pb-generated.ts` ne se corrige pas à la main.
5. **Dexie mono-identité** : toute purge passe par `GlobalState` ; `purgeLocal` doit désabonner **avant** de vider (ticket 05) ; un fetch en vol doit être coupé par la génération (ticket 08).
6. **Boucle de sync depuis `$effect`** : ne jamais déclencher un sync/écriture Dexie depuis un effet qui lit ces données ; utiliser handler/`onMount`/orchestrateur ou `untrack()` + garde.
7. **Fidélité du faux transport** : `subscribe` évalue désormais `options.filter` à l'emit (ticket 15) ; restent hors stub le cycle de vie SSE (`pb.realtime.isConnected`/`onDisconnect`) et l'enveloppe `data.requests.N` des échecs **naturels** de lot (un 404/validation y sort brut ; seule l'injection utilise l'enveloppe) — les scénarios SSE réels exigent des mocks de module.
8. **Svelte 5** : `$props()`, `$derived()`, `$state` relu tard interdit ; un `$bindable` remonté en test exige un proxy `$state` (`bindableProps`) ; en jsdom, `flushSync()`/attente par condition après un clic, jamais un nombre de ticks figé.
9. **Ordre d'amorçage** : `stores/register-sync-stores.ts` doit rester le premier import de `main.ts` ; ajouter/retirer un participant change `architecture.test.ts` (égalité exacte de l'inventaire).
10. **`PB_BATCH_MAX_REQUESTS`** : fixée à 50 par le ticket 16 (défaut PocketBase ; les settings dev/cible prod à 100 sont sans effet, le client ne s'aligne plus). `createSyncBatch` refuse au-delà plutôt que de découper ; les `bulk*` découpent à cette borne. Un serveur réglé **sous** 50 impose de baisser la constante au build.
11. **Ids client vs ids sémantiques** : `newPbId()` = 15 chars `[a-z0-9]` ; les produits virtuels utilisent `slug_eventId` (underscore) — ne jamais écraser ces ids par un id client générique.
12. **Récursion prêt ↔ projection** : `updateLoan` déclenche `syncFromLoan`/`removeByLoanAndEvent`, eux-mêmes appelés par `#removeItemAndUpdateLoan` — l'atomicité du ticket 20 doit passer par une voie interne sans re-déclenchement.
13. **Formatter/check** : `bun fmt <fichiers du diff>` uniquement ; `bun run check` depuis `svelte-app/` (le builtin `bun check` ne voit pas les `.svelte` depuis ce dossier) ; `check:cycles` après tout refactor d'imports `db-sync`.
14. **Docs vivantes** : `docs/flux-session.md` §4 (drop du déclencheur) et §5 (statuts) deviennent faux dès 05/09 ; `db-sync/README.md` (S2, statut `disconnected`, contrat `subscribe`) doit être corrigé dans la même session que le code.
15. **File + génération (08)** : un fetch lent se pilote par `deferFetch` du stub, jamais par un spy local sur `pb.collection` — un spy laissé en place après une assertion rouge se ré-installe sur lui-même au test suivant (`RangeError: Maximum call stack size exceeded` déguisé en « sync partiel »). Une collection de test sans `scopeField` réconcilie **toute** la table : deux périmètres fetchés en parallèle s'y annulent mutuellement.

---

## Décisions par ticket

- **14** — Migration JS de type relation → texte avec sauvegarde/restauration **SQL** (`_t14_weak_refs`, transaction de migration), `down` récupérant les ids de champ d'origine ; import via `TEXT_REF_FIELDS` plutôt qu'une suppression sèche ; types régénérés depuis une copie migrée ; sonde HTTP `probe-t14-weak-refs.ts` jouée sans hooks (bug préexistant, fait 41).
- **15** — Injection d'échec FIFO, une par `send()`, à index global (`{ at }`) ou par collection (`{ collection, index }`), enveloppe batch documentée (`400` + `data.requests.N`) ; filtre d'abonnement évalué à l'emit par l'évaluateur des listes ; périmètre A respecté (aucun faux `pb.realtime`) ; contrat épinglé par `harness/stub-pb.test.ts`, limites en tête du stub et canon `docs/svelte-app.md` § Canons de vérification.
- **16** — Un seul `pb.createBatch()` pour N collections (transaction serveur) ; cœur `sendBatch` partagé avec le mono ; optimisme et rollback par collection avec suppression des lignes créées par un upsert optimiste ; `_rev` incrémenté puis restitué par le rollback, `SYSTEM_FIELDS` appliqué à chaque jambe ; `PB_BATCH_MAX_REQUESTS = 50` avec refus typé (`SyncBatchLimitError`) avant toute écriture, jamais de découpage ; `bulk*` découpent toujours à la même borne.
- **05** — Cycle de vie realtime possédé par la session : `startSession` arme les signaux (`ensureRealtimeSignals` app-side) puis `#ensureRealtime` (event-scoped compris), `endSession` = signaux → purge → transport, `logout` = `endSession` → `pbLogout`. Contrat `subscribe` synchrone départage `established` (indice), `isRegistered()` (enregistrée) et `isLive()` (socket haute + submit accepté) ; un rejet retire l'entrée, s'expose par `lastError()` et ne fuit aucune promesse. `purgeLocal` désabonne avant de vider ; les booléens `#realtimeInitialized` disparaissent. Statut `realtime-unavailable` (SSE bas, HTTP joignable) écrit par les signaux et par l'orchestrateur ; `connected` silencieux.
- **06** — Les souscriptions event-scoped portent le **même prédicat serveur** que leur fetch (`eventId = {:eventId}`) ; au changement d'event, `unsubscribeAll()` **attendu** avant la nouvelle inscription, et la garde de ré-armement lit le périmètre enregistré (`registeredFilters()`) au lieu du seul booléen `isRegistered()` — l'entrée du registre reste la même, elle gagne son filtre. **P0.5 : `registeredFilters()` a été retirée (aucun consommateur de production) ; l'idempotence est portée par `ensureSubscribed` (topic + filtre résolu + query).**
- **07** — Taxonomie par opération (`#isAuthRefusal(err, "authRefresh" | "fetch")`), `forbidden` pour 403/404 (log seul, aucun statut, session non interrompue) ; suspension possédée par l'orchestrateur (`suspend()`/`isSuspended`, sans purge) déclenchée par le listener `storage` de `GlobalState` sur autre identité, avec modal dédié non fermable à deux issues ; 403 `isSameAuth` classé `RealtimeAuthMismatchError` dans `pb-collection`, récupération **une fois par session** (transport fermé + ré-armement) puis `realtime-unavailable`. Le `storage` SDK réécrit l'authStore dans l'onglet ; l'action de `onAuthChange` est différée d'un microtask et barrée par le drapeau de transition/gel.
- **07 (amendement)** — La récupération ne fige plus le statut : `SyncParticipant.realtimeLive` expose la vivacité réelle (`isLive()` des collections, handle établi des topics custom ; `true` quand rien n'est à maintenir). `connected` exige une socket haute **et** toutes les déclarations vivantes — une souscription refusée par une règle laisse « temps réel indisponible ». Le garde `#realtimeAuthRecovered` ne borne que la seconde récupération ; après récupération, l'état observé est écrit (rien si rétabli, dégradé sinon), et le resync suivant repasse à `connected`.

### 05 — faits ancrés à la livraison

- `3d2666c4` (contrat de souscription) puis `fe244388` (cycle de vie + statut) sur `9b81fab0` : `mesuré`. Tests ciblés verts, `bun run check` 0/0 après chaque tier (`/tmp/orchestrate/check-05-tier1.log`, `/tmp/orchestrate/check-05-tier2.log`).
- Le fake transport n'a **pas** été étendu (décision d'orchestration respectée) : les tests GlobalState posent localement `pb.realtime.unsubscribe` (`Object.assign`) pour observer l'ordre du teardown, et `pb-realtime`/`session-orchestrator` restent prouvés par mocks de module.
- Le canal `deletions` garde son handler SSE propre (il purge la cible, pas le miroir) : son état « enregistrée » est le handle d'abonnement, pas `collection.isRegistered()` (la collection générique n'est pas souscrite). Écart assumé avec la formulation du pont.
- Limite documentée : aucun cinquième déclencheur ; un redémarrage serveur sans `PB_CONNECT` ni `online` ne se ré-arme qu'au `visibilitychange` (≥ 30 s) ou au filet 24 h (`docs/flux-session.md` §4).
- Course fermée : si la session est fermée pendant l'armement des signaux (`ensureRealtimeSignals` en vol), `startSession` referme les signaux et rend `false` — sinon le teardown de `endSession` pouvait passer avant la résolution du `subscribe` PB_CONNECT (test dédié).
- Backlog **réglé par 05** : `.scratch/tracker/backlog/26-10-12_debt_logout-sans-desabonnement-sse.md` (le logout ferme désormais signaux + souscriptions avant l'effacement d'auth). Fichier laissé en place — purge à la clôture par l'orchestrateur.

### 06 — faits ancrés à la livraison

- `c909f4eb` (filtres + désabonnement au changement d'event) puis `d3b8af29` (README), puis le commit de clôture (ticket + rapport) sur `ce8c0986` : `mesuré`.
- `pb-collection` expose `registeredFilters(): ReadonlyArray<string | null>` (une entrée par souscription enregistrée, `null` = non filtrée, `[]` = rien) : `isRegistered()` garde son contrat booléen, le périmètre s'observe à côté. Les stores n'utilisent plus `isRegistered()` comme seule garde mais `registeredFilters().includes(<filtre courant>)` — une souscription déjà au bon scope n'est pas dupliquée, y compris quand `ProductsStore.initialize` reprend après un init en échec. **P0.5 : `registeredFilters()` retirée (API morte) ; les stores passent par `ensureSubscribed`, dont l'identité est `topic + filtre résolu + query`.**
- `ProductsStore.initialize` ferme **toujours** les deux souscriptions avant le fetch (pas seulement via `reset()`, qui ne tourne que si `#isInitialized`) : un init précédent en échec laissait sinon la paire de filtres de l'ancien event vivante en plus de la nouvelle.
- Preuve de bout en bout par le stub (qui évalue `options.filter` à l'`emit`, ticket 15) : `event-materiel-store-resync.test.ts` (2), `EventTodosStore.test.ts` (2), `pb-sync-delta-realtime.test.ts` (2, `products` + `purchases`), `pb-collection-subscribe.test.ts` (1, filtre passé au transport ; **P0.5 : assertion re-ciblée sur le filtre + la query, `registeredFilters` retirée**) — 7 tests neufs, aucune attente existante modifiée.
- `ProductsStore` est **entièrement** event-scoped (participants `products`/`purchases` déclarés `event-scoped`, `initialize(eventId)` seule entrée, `scopeField: "eventId"`) : pas de catalogue global servi par ce store à HEAD, la distinction demandée par le ticket ne s'applique pas. `mesuré` (`grep` des consommateurs des collections `products`/`purchases` → aucune souscription hors `ProductsStore`).
- Ajout d'arête `check:cycles` (1783 → 1784) : import de `pb` par le test `event-materiel-store-resync` (module déjà chargé par le store) — aucun cycle, aucune arête runtime nouvelle.

### 07 — faits ancrés à la livraison

- `9e0d0f42` (taxonomie + re-ciblage), `6b60a05c` (transitions inter-onglets + modal + test composant), `b6446d18` (récupération bornée + docs) : `mesuré`. Chaque tier a passé `bun run check` 0/0 (`/tmp/orchestrate/check-07-tier1.log`, `-tier2.log`, `-tier3.log`).
- **Taxonomie** : `#isAuthRefusal(err, "authRefresh" | "fetch")` ; `400` n'est un refus d'auth que sur `authRefresh` ou si `response.code === 401`. `NetworkPhaseOutcome` gagne `forbidden` ; `#handleNetworkPhase` le rend seulement quand **toutes** les erreurs sont `403`/`404` — un mélange 403 + transport reste `incomplete` (la panne mérite d'être vue). `startSession` n'abandonne plus sur `forbidden` : realtime armé, issue `false`, aucun statut, aucun modal.
- **Suspension** : `SessionOrchestrator.suspend()` / `isSuspended` coupent signaux + transport **sans purge** ; `startSession`, `performResync`, `#scheduleResync` et `#ensureRealtime` court-circuitent quand suspendu. `endSession` lève la suspension (le login suivant repart d'un état neuf).
- **Listener `storage`** : le SDK PocketBase (`LocalAuthStore._bindStorageEvent`) réécrit son authStore sur le même événement ; `GlobalState` écoute la même clé (`pocketbase_auth`) et marque la transition. L'action de `onAuthChange` est différée d'un microtask et barrée par `#externalTransition`/`#identityFrozen` — sinon la purge du nouveau compte démarrait avant la décision. Même identité = no-op, `null` = logout local, autre id = gel + modal.
- **Modal** : composant dédié `IdentityConflictModal.svelte` (le `AuthModal` existant porte le formulaire de connexion ; le détourner pour un écran à deux boutons aurait charrié son état de formulaire). Réutilise `ModalContainer`/`ModalHeader` (`dismissible={false}`) et le langage visuel (`alert alert-warning`), monté dans `App.svelte`. 6 tests composants (ADR 0004).
- **403 realtime** : `pb-collection` classe tout `403` d'établissement en `RealtimeAuthMismatchError` (nouveau module `realtime-auth-mismatch.ts`, sans dépendance Dexie) et le signale au listener unique de la lib ; `#ensureRealtime` le détecte aussi dans ses rejets. Récupération : `pb.realtime.unsubscribe()` + un ré-armement (`#ensureRealtime(false)`). Compteur `#realtimeAuthRecovered` remis à zéro à l'ouverture/fermeture de session : un second 403 ne récupère plus.
- **Amendement 07b — statut véridique, pas de latch** : la première livraison écrivait `realtime-unavailable` inconditionnellement après la récupération et court-circuitait le verdict de resync dès `#realtimeAuthRecovered` (statut figé jusqu'au reload). Corrigé : `SyncParticipant.realtimeLive` (getter) est consommé par `#realtimeIsLive()` — socket haute **et** toutes les déclarations vivantes (`isLive()` des collections ; handle établi + socket pour `user-topics` et `deletions` ; `true` pour un event-scoped hors scope ou un visiteur, rien à maintenir). `connected` n'est plus écrit sur la seule socket : une souscription refusée par règle (socket haute, submit 403) reste `realtime-unavailable`. Le garde ne borne que la seconde récupération ; la récupération écrit l'état observé via `#writeObservedRealtimeStatus()` (rien si rétabli), et `performResync` tranche normalement ensuite. `performResync` n'écrit plus de statut realtime en mode visiteur (aucune déclaration à maintenir). 5 tests de récupération réécrits (+2 nets) : réussie → `connected` au resync suivant ; règle refusée → `realtime-unavailable` ; second 403 → une seule fermeture, pas de boucle ; récupération pendant une phase → un seul statut.
- **Tests** : +28 (842 → 870), puis +2 (872 après l'amendement 07b). `session-orchestrator.test.ts` : 6 cas taxonomie, 4 suspension, 5 récupération bornée ; `pb-collection-subscribe.test.ts` +2 (403 classé/signalé, 500 brut) ; `globalstate-tab-identity.test.ts` (6) ; `IdentityConflictModal.test.ts` (6). Aucun test existant ne pinçait « 400 = expirée » ou « 403 = injoignable » — le `400` testé était celui d'`authRefresh`, conservé.
- **Cycles** : 1784 → 1804 arêtes (nouveau module importé par `pb-collection` et `session-orchestrator` ; composant + tests dans le graphe). Aucun cycle nouveau.
- **Limite** : la barrière de génération du moteur de fetch (ticket 08) reste la garde des fetches déclenchés hors orchestrateur (init event-scoped, pages). Ici, la suspension couvre `startSession`/`performResync`/déclencheurs/ré-armement — le périmètre possédé par l'orchestrateur.

### 08 — faits ancrés à la livraison

- `7eccef10` (moteur : file + génération), `39352bd6` (retrait des 9 gates + re-ciblage des tests), `901f69f7` (docs + clôture du backlog), `4eb2e5ca` (clôture ticket + rapport), `cf434937` (coquille de commentaire) : `mesuré`. `bun run check` 0/0 après chaque tier (`/tmp/orchestrate/check-08-tier1.log`, `/tmp/orchestrate/check-08-tier2.log`, `/tmp/orchestrate/check-08.log`).
- **File** : `enqueueFetch(scopeKey, exec)` dans `createSyncCollection` — une map `syncMetaKey → Promise`, FIFO, chaque appel exécute son travail ; l'entrée est retirée quand elle est la dernière. `initialFetch`, `revalidate` et `resetCursor` la partagent. `revalidate` tranche full/delta **à l'exécution**, pas à l'appel : une passe en file profite du full que la précédente vient de terminer.
- **Génération** : `generation++` en première ligne de `clearLocal()` ; capture en entrée de `runFetch` (avant toute lecture Dexie), revérifiée DANS `db.transaction` avant upsert/purge/curseur ; handler SSE : capture par livraison, revérifiée avant le delete et après le `get`. Le stamp `lastSessionFullAt` est également gardé : une purge ne dote pas la session suivante d'un full « déjà fait ».
- **Composition avec P0.5** : la génération de collection est distincte de `#sessionGeneration`, et le rester est délibéré. La seconde abandonne les protocoles realtime d'une session remplacée **avant** tout fetch ; la première barre le dernier point d'écriture, y compris les fetchs qu'aucune session ne possède (init event-scoped, pages) et les livraisons SSE déjà planifiées. Elles sont par collection Dexie pour l'une (elle couvre aussi `deletions` via son `clearLocal`), par session pour l'autre. Documenté en tête de `pb-collection.ts` et dans `db-sync/README.md` § Session cursor.
- **Gate** : `revalidate-gate.ts` et son test supprimés, export du barrel retiré ; les 9 champs `#revalidateGate` ont disparu. `NativeTeamsStore` garde une **file locale** (`#revalidateChain`) : teams est hors du moteur (ADR 0008 §8) et, sans elle, le retrait du gate supprimait la sérialisation de son full manuel — la garantie survit, la sémantique « join » non.
- **Seam** : `FakePocketBase.deferFetch(collection)` (retient tous les `getFullList` de la collection jusqu'au `release()`, libéré par `reset()`) + `fetchCalls(collection)` (journal ordonné des départs, filtre inclus). Contrat épinglé par `harness/stub-pb.test.ts` (+3).
- **Tests** : `pb-collection-queue.test.ts` (5 : full + delta sérialisés avec preuve que le delta lit le curseur du full ; périmètres indépendants ; reset non annulé ; échec qui libère la file ; purge pendant un fetch) ; `pb-collection-subscribe.test.ts` +1 (purge intercalée dans le handler SSE) ; re-ciblés : `event-scoped-store-join.test.ts` (2, deux passes sérialisées au lieu d'une jointe), `pb-sync-delta-realtime.test.ts` (2, concurrence → deux passes ; logout → discard), `globalstate-login-hydration.test.ts` (libellés seulement). Aucune attente de données modifiée ; 905 − 5 (gate) + 9 = 909.
- **Piège rencontré** : l'ancien helper `gateGetFullList` de `pb-sync-delta-realtime.test.ts` (spy sur `pb.collection`) reste installé quand une assertion rouge court-circuite son `restore()` ; il se spy alors lui-même au test suivant (`RangeError: Maximum call stack size exceeded`, présenté comme un « sync partiel »). Le seam `deferFetch` supprime la classe d'erreur (la barrière est libérée par `reset()`), d'où sa préférence à un spy local.
- **Piège de test** : une collection créée sans `scopeField` réconcilie **toute** la table ; deux périmètres fetchés en parallèle s'y annulent mutuellement. Le test de file déclare `scopeField: "eventId"`, comme `ProductsStore` ; `pb-sync-scoped-cursor.test.ts` vit avec cette propriété parce que ses fetchs sont séquentiels.
- **Limite** : la génération est portée par l'instance de collection ; deux instances sur la même table ne partageraient pas la barrière. Aucune n'existe aujourd'hui — le test d'architecture épingle l'inventaire, mais `registeredCollectionNames()` est un Set et ne détecterait pas un doublon.
- **Coût assumé** : deux `syncRevalidate()` concurrents exécutent désormais deux passes séquentielles au lieu d'une partagée — c'est la sémantique actée par ADR 0008 §1 (« rejoindre et mettre en file sont incompatibles ») ; chaque appelant attend sa propre passe.
- **Hors périmètre** : `pb-types.ts` n'est pas touché (la file et la génération sont internes à `createSyncCollection`) ; `docs/ui-conventions.md` (WIP étranger) non touché.
- **Backlog réglé** : `.scratch/tracker/backlog/26-10-12_debt_initial-fetch-sans-epoch-abort.md` — le fix candidat qu'il décrivait (« epoch de purge consulté par la transaction d'écriture de pb-collection ») est exactement la génération livrée. Fichier supprimé dans `901f69f7`.

### 09 — faits ancrés à la livraison

- `c129fd58` (moteur + SSE + tests de fraîcheur/tombstone/curseur), `eb216fda`
  (`reconcileFilter` + `EventsStore` + test), `70c8cfac` (`pendingTrigger` +
  tests), `4d29c303` (docs) : `mesuré`.
- **Upsert conditionnel** : `applyIfFresh` saute le record strictement plus
  vieux (`existing.updated > incoming.updated`), écrit l'égalité. Appliqué dans
  la transaction de `runFetch` ET dans le handler SSE. Les deux chemins lisent
  les tombstones de `targetCollection` : dans la transaction pour le fetch, par
  lecture + re-scan après écriture pour le handler (qui n'ouvre pas de
  transaction englobante, le teardown d'identité devant pouvoir s'intercaler).
- **Miroir tombstone côté canal** (extension hors sites listés, voir
  Déviation) : une tombstone reçue en SSE est `put` dans `db.deletions` AVANT
  la purge de sa cible. Sans elle, une réponse de fetch en vol ne voyait pas la
  suppression et pouvait ressusciter la ligne. `deletions-channel.test.ts`
  change une attente (« pas de miroir local » → miroir conservé) ; pas d'autre
  régression : le Set `processed` évite le double-drain, le cron serveur et
  `purgeLocal` nettoient le miroir.
- **Curseur monotone** : `max(stored, capToClientClock(maxUpdated(records)))`
  relu et écrit dans la transaction. Le test « initialFetch ignore un curseur
  persisté » attendait la guérison d'un curseur futur hérité (U1) ; il vérifie
  maintenant qu'il n'est PAS abaissé (monotone) et un test dédié (records
  anciens) couvre le non-recul. Conséquence durable documentée dans ADR 0008
  Conséquences : `resetCursor` reste la sortie pour un curseur empoisonné.
- **`reconcileFilter`** : `PbFetchOptions<T extends PbDoc = PbDoc>` porte
  `(row: T) => boolean` ; true = row dans le périmètre interrogé donc
  purgeable. `EventsStore.#sessionFetchOptions()` partage le MÊME `floor` que
  `epochFilter` : `!row.dateEnd || row.dateEnd >= floor` (le null local doit
  survivre ; l'égalité stricte de la décision aurait purgé les events sans
  date). Un event sans date reste dans le périmètre serveur (`dateEnd = ''`) :
  absent de la réponse, il est purgeable — le test l'affirme explicitement.
- **Déclencheur** : `#pendingTrigger` (raison la plus récente,
  `forceReconnect` en OU) consommé par `#runResyncPasses` après la passe ;
  `#isReplaying` abandonne avec log ce qui arrive pendant le rejeu. État
  remis à zéro par `startSession`/`endSession`/`suspend`. Le test « droppé »
  est inversé (rejeu), +1 test « pas de troisième passe ».
- **Tests** : +8 (909 → 917) — `pb-collection-reconcile.test.ts` +2 (event
  hors fenêtre, tombstone locale), `pb-sync-session-cursor.test.ts` +1
  (monotone), `pb-sync-delta-realtime.test.ts` +4 (delta plus ancien, égalité,
  tombstone, SSE plus ancien), `session-orchestrator.test.ts` +1 net (un test
  inversé + un neuf). `pb-collection-queue.test.ts` et
  `pb-collection-subscribe.test.ts` inchangés et verts (l'upsert conditionnel
  n'altère ni la file ni la barrière).
- **Seam** : `FakePocketBase.putRecord` acceptait déjà un `updated` explicite
  (aucune extension) ; `db.deletions` seedé directement ; `clearDexie` gagne
  `db.deletions` (helper de harnais, pas le stub) pour éviter les fuites
  inter-tests.
- **Déviation 1 — fenêtre** : le ticket et le dispatch disent « J-120 » ; la
  constante réelle est `EVENTS_EPOCH_FLOOR_DAYS = 90` (+ README/ADR 0001
  « 90 j »). Le prédicat utilise la constante, donc J-90 : le critère (hors
  fenêtre survit) est rempli, le chiffre du ticket était périmé.
- **Déviation 2 — channel `deletions`** : deux lignes ajoutées hors des
  surfaces listées pour rendre vraie la précédence tombstone sur une
  suppression REÇUE (pas seulement rattrapée en delta). Justification et
  attente de test modifiée ci-dessus ; le périmètre visiteur (fait 19) n'est
  pas élargi.
- **Docs** : README `db-sync` § « Fetch write invariants (ADR 0008 §3-7) » +
  Flow 1 + Query options ; ADR 0006 révision « périmètre réellement
  interrogé » ; ADR 0008 §4 (miroir source, handler sans transaction) +
  Conséquences (curseur hérité) ; ADR 0001 conséquence « upsert inconditionnel »
  amendée ; `docs/flux-session.md` §4 (rejeu unique). Pointers durables :
  miroir = source de la précédence, tombstone SSE miroirée avant purge,
  `reconcileFilter` true = purgeable, conséquence du curseur monotone.

### 10 — faits ancrés à la livraison

- `1f221d5a` (équipes : purge persistée + capacité + tests), `b31e65fa`
  (recettes : `sessionCursor` + test visiteur + doc) : `mesuré`. `bun run check`
  0/0 après chaque tier (`/tmp/orchestrate/check-10-tierA.log`,
  `/tmp/orchestrate/check-10-tierB.log`).
- **Équipes — purge persistée** : `#loadTeams` supprime désormais les ids
  absents de la réponse **dans `db.nativeTeams`** (`toCollection().primaryKeys()`
  → `bulkDelete`), en plus de la carte mémoire. L'ordre purge-puis-put reste
  porteur : la boucle d'enrichissement ne réécrit jamais un id fantôme. Le test
  `native-teams-store-ghost.test.ts` seed le cache d'un boot précédent (équipe
  vivante + équipe dont l'utilisateur a été retiré), joue `loadCache()` puis
  `syncInitial()` : le fantôme quitte la table, la vivante reste.
- **Équipes — capacité** : `resetCursorAndSync: () => store.syncRevalidate()`
  déclarée au registre. `teams` n'ayant pas de curseur, sa revalidation est
  déjà le full qui purge ; le handler `team_joined`/`team_left` l'itère sans
  aucun changement de protocole. Pin du registre :
  `["events","materiel","materiel_loan","teamdocs","teams"]`.
- **`team_left` vs `team_updated`** : le test scindé pin la vraie sémantique —
  `team_left` reset les curseurs et purge le cache hors nouveau périmètre (event
  d'équipe retiré côté serveur, `updated` inchangé : seul un full le voit),
  `team_updated` ne reset toujours pas. Le libellé « team_left ne reset pas »
  du test précédent était périmé (le handler resette depuis le run 07-15).
- **Recettes — sessionCursor + moteur** : `createSyncCollection(..., {
  sessionCursor: true })`, et le store passe de `initialFetch()` à
  `revalidate(undefined, forceFull)` (`syncInitial` → `forceFull = true`),
  sinon l'option aurait transformé chaque `syncRevalidate` en full. Régime
  obtenu : full au boot, delta intra-session, full au TTL 24 h.
- **Recettes — preuve visiteur** : `recipes-store-session-cursor.test.ts`
  (session non authentifiée) — boot full (deux recettes en cache), hard delete
  serveur, delta muet, boot suivant full + reconcile → la supprimée est purgée,
  l'autre reste.
- **Limite documentée** : `db-sync/README.md` § Session cursor — `recipes` est
  l'exception délibérée (grant public, deletes non lisibles par un visiteur) ;
  le rattrapage est le full de session (boot + TTL), une suppression survenue
  pendant une longue session visiteur attend le TTL ou le redémarrage.
  ADR 0008 §8 et ses Conséquences portaient déjà la décision : pas de
  duplication, le README reflète désormais le code.
- **Tests** : +3 (917 → 920) — `native-teams-store-ghost.test.ts` (1),
  `recipes-store-session-cursor.test.ts` (1), `globalstate-team-join-resync.test.ts`
  +1 net (scission `team_left`/`team_updated`). Aucune attente existante
  modifiée hors le pin du registre et le libellé du test scindé. Suite
  complète : 130 fichiers / 920 tests (`/tmp/orchestrate/tests-10-full.log`).
- **Cycles** : 1833 → 1843 arêtes (deux fichiers de test neufs), 4 SCC
  baseline, aucun nouveau (`/tmp/orchestrate/cycles-10.log`).
- **Amendement review (04-11) — barrière d'identité** : `destroy()` incrémente
  désormais `#identityGeneration` **synchroniquement, avant sa première
  opération Dexie** ; `#loadTeams` capture génération + `userId` avant le réseau
  et les revérifie avant chaque purge mémoire, purge Dexie et `put` ; une
  réponse tardive est abandonnée au lieu de repeupler la table ou la carte de
  l'identité sortante. `loadCache` ne restaure pas non plus un instantané lu
  avant une purge. Test : full différé → `destroy()` → libération → 0 ligne et
  carte vide (`native-teams-store-ghost.test.ts` § barrière). `19fe1b8e`.
  `#revalidateChain` conservée : la régularisation complète de `teams` reste au
  backlog `26-11-03_debt_teams-singular-sync.md`.
- **Hors périmètre** : `#revalidateChain` de `NativeTeamsStore` reste en place
  (régularisation complète au backlog `26-11-03_debt_teams-singular-sync.md`) ;
  `session-orchestrator.ts` non touché ; `docs/ui-conventions.md` (WIP étranger)
  non touché, non committé.

### 11 — faits ancrés à la livraison

- `0bee3ee9` (cache-first `MaterielStore`), `377b6a55` (verdicts des stores +
  observation `ProductsStore`), `f75c4274` (pages + `RetryNotice` + helper
  `scoped-init` + stub jsdom), puis le commit de clôture : `mesuré`. `bun run
  check` 0/0 après chaque tier (`/tmp/orchestrate/check-11-tierA.log`,
  `-tierB.log`, `-tierC-final.log`).
- **Cache-first session** : `MaterielStore.#startObservation` est idempotent
  (une souscription vivante n'est pas remplacée) ; `loadCache` l'appelle après
  le garde d'identité, donc après la purge faite par l'orchestrateur et avant
  tout fetch ; l'appel en fin de `#runRevalidation` disparaît. Test
  `stores-session-fullsync.test.ts` § cache-first : boot hors ligne, cache
  affiché avec **zéro** `getFullList`, puis passe en échec qui laisse le cache
  rendu.
- **Verdict** : `stores/init-verdict.ts` (`ready | stale | failed`).
  `EventMaterielStore` / `EventTodosStore` rendent `ready` après un fetch
  réussi, sinon `stale` si la table Dexie du scope a au moins une row, `failed`
  sinon ; `#lastVerdict` rend le même verdict à une ré-initialisation du même
  event ; `retry(eventId)` relance l'init. `ProductsStore.initialize` porte le
  même contrat, `#hasCacheForEvent` lisant le snapshot des trois tables
  (produits, achats, besoins). Contrat `initialize`/`retry` documenté pour les
  tickets qui partagent `ProductsStore` (12, 13, 17, 18).
- **ProductsStore — contrat modifié** : le liveQuery est ouvert juste après la
  pose du scope, **avant** les deux `initialFetch` ; un échec réseau ne jette
  plus, il rend `failed`/`stale`. `products-store-scope-guard.test.ts` inverse
  l'ancienne attente (`rejects.toThrow` → verdict `failed`, garde libérée).
  `#syncing` est remis à `false` dans le catch — il restait vrai après un échec
  (fuite trouvée en passant, sans consommateur UI). `hasDataFor(eventId)` est
  ajouté pour que la page produits lève ses squelettes dès que le cache du
  périmètre est rendu. Le changement d'event resette désormais aussi un
  périmètre **non** initialisé (`#currentEventId` posé) : sans cela les modèles
  de l'event quitté restaient affichés et `hasDataFor` les attribuait au
  nouveau.
- **Pages** : les trois effects d'init passent par `createScopedInit`
  (`utils/scoped-init.svelte.ts`) — un essai par id, `doneFor` seulement pour
  `ready`/`stale`, `failedFor` pour offrir le retry, `inFlightFor` non réactif
  contre le doublon, abandon si l'id a changé pendant la passe. Le retry
  (`RetryNotice` → `helper.retry()` → `store.retry(id)`) ne re-marque pas
  lui-même : le helper marque au succès. `EventMaterielPage` masque son alerte
  d'erreur historique quand le retry est affiché (pas de double canal ; le
  reste des canaux appartient à 13).
- **Écart assumé — retry complet** : `retry` rejoue `initialize` /
  `initializeForEvent` (pont recréé) au lieu d'une passe fetch seule. Seul
  `failed` expose le bouton, donc il n'y a pas de contenu caché à faire
  clignoter ; une reprise réussie rend `ready`.
- **Preuve page** : `EventTodosPage.init-failure.test.ts` monte la vraie page
  (route et stores de session doublés, transport factice) : un seul essai
  réseau après 20 ticks, texte « aucune copie locale », puis clic sur
  « Réessayer » avec le réseau rétabli → la row apparaît sans navigation.
  `scoped-init.test.ts` couvre les trois états + changement de périmètre ;
  `RetryNotice.test.ts` le clic et l'état désactivé.
- **Harnais** : jsdom n'implémente pas `Element.prototype.animate` ; une
  transition (`transition:fade`) d'une page montée en test le déclenche. Stub
  central ajouté à `harness/setup.ts` (à côté de `getAnimations`) et canon
  `docs/svelte-app.md` § Canons de vérification mis à jour.
- **Tests** : +17 (920 → 937), fichiers 130 → 134. Détail :
  `stores-session-fullsync` +1, `EventTodosStore` +3,
  `event-materiel-store-resync` +3, `products-store-init-verdict` +3 (neuf),
  `products-store-scope-guard` −1/+1 (inversion), `scoped-init` +4,
  `RetryNotice` +2, `EventTodosPage.init-failure` +1. Suite complète :
  134 fichiers / 937 tests (`/tmp/orchestrate/tests-11-full-final.log`).
- **Cycles** : 1843 → 1887 arêtes (modules neufs + test de page), 4 SCC
  baseline, aucun nouveau (`/tmp/orchestrate/cycles-11.log`).
- **Docs** : `docs/svelte-app.md` § Pattern store (cache-first + contrat de
  verdict + pointeur helper) et § Canons de vérification (stub `animate`) ;
  `docs/flux-session.md` §1 (« L'observation démarre au cache »). ADR 0009
  relu : rien de faux, aucune réécriture. Pointers durables : verdict porté par
  les stores, marquage par le helper, retry marqué au succès, `failed` seul
  expose l'action.
- **Hors périmètre** : `docs/ui-conventions.md` (WIP étranger) non touché, non
  committé ; les canaux d'erreur de page (suppression des `alert-error`,
  `describeSyncError`, bannière) restent au ticket 13.

### 12 — faits ancrés à la livraison

- `90df2aa9` (moteur : `_rev` typé, strip, écritures optimistes + tests),
  `b1390a0d` (pont `(updated, _rev)` + empreinte `ProductsStore` + tests),
  `a399dc05` (docs). `bun run check` 0/0 après les tiers A et B
  (`/tmp/orchestrate/check-12-tierA.log`, `-tierB.log`, `-final.log`).
- **`_rev` = révision locale entière** : `PbDoc._rev?: number`. `update()`
  écrit `{ ...data, _rev: (current._rev ?? 0) + 1 }` et laisse `updated`
  intact ; le rollback (`table.put(current)`) restitue la valeur **et** la
  révision. `createBatch.send` incrémente aussi `_rev` sur ses jambes
  optimistes `update`/`upsert` (la jambe `create` n'écrit rien localement
  avant confirmation). La confirmation serveur avance `updated` ; la
  révision locale est monotone et survit à une confirmation unitaire (le
  `bulkPut` de confirmation d'un lot remplace la ligne — sans effet visible,
  le couple a déjà changé par `updated`).
- **Strip systématique** : `SYSTEM_FIELDS` et `SYSTEM_FIELDS_KEEP_ID`
  contiennent `_rev`, donc `create`, `update`, `upsert` et les charges
  `create`/`update`/`upsert` de `createBatch` sont couverts (la jambe
  `delete` n'en porte pas). Preuve : les records du faux transport ne
  portent jamais `_rev` (`pb-collection-local-revision.test.ts`).
- **Pont** : `bridgeToMap` compare `existing.updated !== item.updated ||
  existing._rev !== item._rev` — une écriture optimiste sans bump d'`updated`
  change la map, un rollback la ramène. Un couple identique ne réapplique
  rien (stabilité de référence, `aw-bridge.test.ts`).
- **`ProductsStore.#onDataChange`** : l'empreinte inclut `raw._rev` et, pour
  chaque achat, `${p.updated}|${p._rev ?? ""}`. Les besoins restent hors
  empreinte de révision : `ProductNeedRow` est dérivé localement, jamais
  écrit par le moteur, donc ne porte pas `_rev`.
- **Preuves** : `aw-bridge.test.ts` (neuf, 4 tests),
  `pb-collection-local-revision.test.ts` (neuf, 4 tests),
  `products-store-reactivity` +3, `pb-sync-fullchain` +1. Suite complète :
  136 fichiers / 949 tests (`/tmp/orchestrate/tests-12-full.log`).
- **Harnais** : `harness/defer-update.ts` (`deferNextUpdate`) retient la
  prochaine requête `update` d'une collection du faux transport — fenêtre
  « écriture Dexie faite, réponse absente » plus inspection de la charge
  réellement envoyée. Réutilisable par 16/18/20. Piège rencontré : le pont
  peut observer l'écriture optimiste avant que la continuation JS n'atteigne
  le transport ; attendre `payload !== undefined` par condition avant
  d'inspecter ou rejeter, sinon le `finally` restaure le wrapper trop tôt
  (et le rejet de la barrière remonte en rejet non géré).
- **Docs** : `db-sync/README.md` § Flow 3 (paragraphe « Local revision »,
  diagramme `update optimistic (+ _rev)` / `update confirmed`) et § Upsert
  primitive ; `docs/svelte-app.md` (couple `(updated, _rev)`). ADR 0009 relu :
  rien de faux, aucune réécriture.
- **Cycles** : 440 → 443 fichiers, 1887 → 1905 arêtes, 4 SCC baseline, aucun
  nouveau (`/tmp/orchestrate/cycles-12.log`).
- **Hors périmètre** : `docs/ui-conventions.md` (WIP étranger) non touché,
  non committé ; les canaux d'erreur restent au ticket 13.

### 13 — faits ancrés à la livraison

- `c4cebdc8` (messages), `0ed8426b` (contenu conservé), `bc230798`
  (bannière), `bf59febd` (garde hors ligne), `7d342b87` (formulaires
  restants), `87624b8b` (création en série hors ligne), `11ec376e`
  (cartes/éditeur), `418ed313` + `03db8106` (docs), puis le commit de
  clôture — `mesuré`.
- **Un canal par information** : `describeSyncError`
  (`utils/sync-error-messages.ts`) traduit réseau/0, 401, 403, 404, 400,
  5xx et l'inconnu ; le boot fatal (`App.svelte`) est le seul écran
  d'erreur et utilise `describeBootError` (message de démarrage, sans
  mention du cache), `displayError` a disparu. `App-error-channels.test.ts`
  monte la racine avec un `productsStore.error` fautif et prouve qu'il
  n'atteint plus le DOM.
- **Erreurs de passe effacées** : les neuf `#runRevalidation` /
  `#runRevalidate` (session et event) effacent `#error` au départ et au
  succès ; un échec de transport ne la réécrit jamais.
  `stores-error-channels.test.ts` couvre la disparition d'une erreur
  collante et l'absence de toast ; `recipe-data-store-realtime.test.ts`
  couvre le store catalogue ; `products-store-init-verdict.test.ts`
  vérifie l'effacement après une reprise réussie.
- **Contenu conservé** : les huit pages du pont ne remplacent plus leur
  contenu par `alert-error` ; `LatestRecipesCard` et `DocQuickAccess` ne
  branchent plus sur `store.error` ; `RecipeIngredientsEditor` ne montre
  l'erreur que si le catalogue est vide (`count === 0`). `EventMaterielPage`
  garde `RetryNotice` du ticket 11 pour le seul cas `failed`.
- **Fraîcheur** : `SessionOrchestrator` expose `lastSyncAt`/`lastOutcome`
  et notifie `onSyncPass` après chaque phase réseau ; `endSession` remet
  l'état à zéro. `SyncFreshnessStore` (app-side) miroite le verdict : seule
  une passe `complete` avance l'horodatage, `incomplete` ouvre la bannière,
  `refused`/`forbidden` sont ignorés. `SyncFreshnessBanner` affiche
  « Données du cache — dernière synchro : HH:MM » et disparaît au succès
  suivant (`SyncFreshnessBanner.test.ts` ; `session-orchestrator.test.ts`
  § fraîcheur).
- **Garde hors ligne unique** : `utils/write-guard.svelte.ts`
  (`isOnline`/`allowWrite`, toast « Connexion requise pour enregistrer »),
  appliquée aux formulaires, aux boutons d'action et aux cartes ;
  `pb-collection` ne l'importe pas (les passes et les tests écrivent sans
  navigateur). L'audit d'écriture a trouvé une action non couverte —
  `EventTodoModal.handleBulkSave` — corrigée avec un test de composant
  (`87624b8b`).
- **Interprétations / hors périmètre** : le toast de boot/login (« Mode
  hors ligne : données mises en cache ») reste le retour de l'action de
  chargement, documenté dans `docs/flux-session.md` §1 ; les messages
  inline des erreurs d'action (`err.message` dans les modales) restent le
  canal action et seront typés côté D4 (tickets 19/20) ;
  `docs/ui-conventions.md` (WIP étranger) n'est pas touché — la doctrine de
  canaux vit dans ADR 0009 et `docs/svelte-app.md`.
- **Piège** : les gestes d'écriture se multiplient hors des formulaires
  (création en série, actions de carte) ; un `allowWrite` posé sur le
  submit principal ne couvre pas les handlers secondaires. Vérifier chaque
  entrée d'écriture du composant, pas chaque composant.
- **Tests** : +5 fichiers, +23 tests (136 → 141 fichiers, 949 → 972).
  Détail : `App-error-channels` (1), `SyncFreshnessBanner` (3),
  `sync-error-messages` (8), `write-guard` (3), `stores-error-channels`
  (3), `EventTodoModal` hors ligne (1), `CreateCategoryModal` hors ligne
  (1), `recipe-data-store-realtime` (+1), `session-orchestrator` (+2), plus
  les assertions de `stores-session-fullsync` et
  `products-store-init-verdict`.

### 16 — faits ancrés à la livraison

- `0f426e9a` (cœur atomique + `createSyncBatch` + refactor mono + types + export + 6 tests), `b72bb7b8` (constante 50 + JSDoc + commentaires de découpage), `26fe0d08` (README), puis le commit de clôture — `mesuré`. `bun run check` 0/0 après les tiers A et B (`/tmp/orchestrate/check-16-tierA.log`, `-tierB.log`, `-final.log`).
- **Un seul cœur** : `sendBatch(pb, ops, tableFor)` porte la transaction, l'optimisme et le rollback ; le `createBatch()` mono lui passe sa table, `createSyncBatch(pb)` résout chaque collection via `LOCAL_TABLES`. Les opérations gardent l'ordre d'appel ; la confirmation est groupée par collection (un lot mixte ne peut pas écrire les lignes d'une collection dans une autre table).
- **Local** : snapshots lus par collection avant toute écriture ; écritures optimistes dans l'ordre de la file (une jambe ultérieure voit la précédente) avec `_rev` incrémenté ; au rollback, chaque collection restaure ses snapshots puis supprime les lignes qu'un upsert optimiste avait créées (pas de snapshot = la ligne n'existait pas). Les créations ne touchent jamais le local avant la confirmation : aucune ligne orpheline.
- **Strip** : `SYSTEM_FIELDS` / `SYSTEM_FIELDS_KEEP_ID` s'appliquent à chaque jambe multi comme mono (`_rev` et `created`/`updated` retirés, id client conservé sur create/upsert) — les records du faux transport n'en portent jamais.
- **Limite** : `PB_BATCH_MAX_REQUESTS = 50` ; `sendBatch` refuse AVANT les snapshots via `SyncBatchLimitError { count, limit }`. Le mono `createBatch` hérite du même refus (cœur partagé), ce qui remplace un 400 serveur par une erreur typée côté client. `bulk*` continuent de découper à 50 ; les compteurs au spy restent 2 et 3 lots (attentes déjà pilotées par la constante, seuls les commentaires 100 → 50 ont changé).
- **Preuves** : `pb-collection-sync-batch.test.ts` (6) — échec `failBatchAt("purchases", 0)` sur la seconde collection (serveur intact, valeurs et `_rev` restaurés), succès en un seul `createBatch` avec optimisme observable dans les deux tables et résultats dans l'ordre, ligne d'upsert optimiste retirée au rollback, refus au-delà de la limite sans écriture, passage à la limite exacte, refus hérité par le mono. Suites de non-régression : upsert, révision locale, découpage bulk, erreurs/suppression — vertes sans attente modifiée.
- **Docs** : README § Deployment prerequisites (valeurs par défaut mesurées dans la source PocketBase v0.37.5 : `batch.enabled=false`, `maxRequests=50`, `timeout=3 s`, `maxBodySize` ≈128 Mo si absent, `403 Batch requests are not allowed.` quand désactivé, aucun fallback mono-écriture, aucune sonde runtime) ; § Bulk chunking (S2 retiré, 50 assumé) ; § Batch Operations (multi-collections) ; API Reference `createSyncBatch(pb)` ; JSDoc de la constante avec pointeur vers la section.
- **Hors périmètre** : `docs/ui-conventions.md` (WIP étranger) non touché, non committé ; aucun autre store migré vers `createSyncBatch` (ticket 20).

### 17 — faits ancrés à la livraison

- `60a783c6` (helper + tests + README), `bf0483a8` (stores + tests), `38118b06` (formulaires + tests), puis le commit de clôture — `mesuré`.
- **Un seul geste** : `createWithIntent(target, payload, key, { accept })` envoie la clé comme `id`, puis après un échec relit `view(key)`, vérifie `accept`, miroite dans Dexie (`getTable().put`) et retourne le record ; clé inconnue (404) → l'erreur d'origine est relancée, aucun miroir. `reconcileIntents` est l'équivalent lot (toutes les clés ou rien — un lot PB est transactionnel). Aucun rejeu automatique.
- **Cycle de vie par écran** : `IntentKey(scope, { persist })`, `key(slot)` génère au premier appel puis réutilise ; `persist` écrit dans `sessionStorage` sous `enka:intent:<scope>:<slot>` (repli mémoire si le stockage est indisponible), `clear()` efface le scope au succès, `clearPersistedIntentKeys()` à la déconnexion (`GlobalState.logout`) — une intention ne survit pas à un changement d'identité. `newPbId()` reste l'unique générateur (ré-exporté, pas dupliqué).
- **Stores** : les 8 sites du ticket prennent `intent?: IntentKey` ; les méthodes multi-lignes dérivent les slots (`line:i`, `expense`, `header`/`allocation`, `catalog:<nom>`) pour que le rejeu retrouve les mêmes ids. `EventsStore` garde sa signature (`submissionKey?: string`) et délègue au helper — la création d'event génère désormais un id client même sans clé d'appelant. `NativeTeamsStore.createTeam` passe par le même helper (target SDK brut, pas de miroir Dexie propre : le `fetchTeam` existant enrichit). Les produits virtuels ne reçoivent jamais `newPbId()` (`#ensureSyncedProduct` reste maître).
- **Formulaires** : coûteux en `sessionStorage` — `LoanForm` (scope par event), `GroupPurchaseModal` (facture dérivée de l'intention), `AddProductModal` (scope par event, nouveau produit à chaque succès), validation rapide par couple (event, produit), dépenses (`GlobalPurchasesModal`, `InvoiceDetailModal`) ; anodins en mémoire (todos, matériel, équipes, ingrédients, catégories, documents, recettes). Une resoumission après rechargement retrouve ses ids ; un succès efface la clé.
- **Tests** : `intent-key.test.ts` (12 — génération/slots, mémoire vs session, clear, purge logout, clé inconnue, accept refusé, lot tout ou rien) ; `EventTodosStore.test.ts` +4 (réponse perdue, rechargement, clé inconnue, lot resoumis) ; `products-store-create.test.ts` +2 (achat et achat groupé resoumis) ; `materiel-store-loan-sync.test.ts` +1 (prêt resoumis) ; `AddProductModal.test.ts` +1 (rechargement simulé par `sessionStorage` pré-rempli + record serveur sous la clé). Suite : 145 fichiers / 1007 tests.
- **Docs** : `db-sync/README.md` § Create idempotency seam généralisé (helper, `IntentKey`, purge logout, aucun rejeu) ; `docs/svelte-app.md` ajoute la règle de création idempotente. ADR 0004 relu : aucun formulaire ne change de contrat de données, pas d'amendement.
- **Hors périmètre / limites** : `services/pb-invitations.ts` (claim `AWAITING-OK`) non modifié — `createShareLink` garde son comportement ; la resoumission d'un `createLoan` rejoue `syncFromLoan` (le prêt est unique, la projection sera atomique au ticket 20) ; la resoumission d'un achat groupé partiel reste au ticket 18 ; `docs/ui-conventions.md` (WIP étranger) non touché.

### 18 — faits ancrés à la livraison

- `b66edee2` (primitive + tests), `38952ec1` (stores + tests), `50bdcaf5` (modal + README + backlog clos), `fc5b033c` (contrat de signe des manques), puis le commit de clôture — `mesuré`.
- **Primitive** : `PartialBatchError<C> { committed, failedAt, cause }` (cause portée par `Error.cause`), levée par un cœur `chunked()` commun aux quatre `bulk*`. `committed` = ce que les lots précédents ont réellement écrit (records pour create/update/upsert, ids pour delete), `failedAt` = offset du premier item du lot fautif dans l'entrée. Aucune compensation : les lots committés restent (serveur + miroir), le lot fautif est rollbacké par `sendBatch`. `bulkCreate` accepte désormais un `id` client optionnel (clé d'intention portée par le lot).
- **Stores** : `#ensureSyncedProduct` retourne `true` seulement quand il matérialise (un produit déjà miroité n'est pas réécrit — pré-filtre du rejeu) ; `createGroupPurchase` compte les upserts matérialisés, les achats présents/committés (dont `PartialBatchError.committed`) et la dépense, pré-filtre les clés d'achat/dépense déjà dans Dexie et laisse `success: false` en échec partiel ; `batchUpdateProducts` ajoute le committé partiel à `updatedCount` ; `addTodos` passe de `createBatch` (atomique, refus > 50) à `bulkCreate` découpé + pré-filtrage, même sémantique de committé/échec.
- **Modal** : filtre des manques neutralisé (`q !== 0` + valeur absolue — `stats.missingQuantities` porte le solde **négatif**, seul le formatage est absolu) ; message d'échec « N ligne(s) enregistrée(s), M manquante(s) » + état de la dépense. **Le test épinglé « les achats sont vides » n'était pas un bug du filtre** : la date de service du fixture (`2026-12-19T18:00:00.000Z`) ne correspondait pas à la clé `byDate` (`2026-12-19`), donc la plage excluait le besoin. Fixture aligné (jour seul) ; le test vérifie désormais un achat par manque.
- **Tests** : `pb-collection-bulk-partial.test.ts` (4 — update/create/upsert/delete, injection du harnais sur le 2ᵉ `createBatch`) ; `GroupPurchaseModal.test.ts` (6, dont échec partiel du message) ; `products-store-create.test.ts` +1 (55 lignes, échec du 2ᵉ lot, rejeu pré-filtré et ligne committée modifiée intacte) ; `products-store-update-upsert.test.ts` +1 (51 produits, `updatedCount` 50) ; `EventTodosStore.test.ts` +1 (55 todos, rejeu 50+5). Suite : 146 fichiers / 1015 tests.
- **Docs / dettes** : `db-sync/README.md` § Bulk chunking réécrit (committé, `failedAt`, `cause`, pré-filtrage obligatoire au rejeu) + `PartialBatchError` dans § Error Handling ; contrat de signe des manques corrigé dans `store.types.ts` et `dateRange.ts` ; backlog `26-10-13_debt_t04-total-products-created.md` **supprimé** (compteur réglé), trace au commit `50bdcaf5`.
- **Limites** : le pré-filtrage de rejeu s'appuie sur le miroir Dexie (chaque lot confirmé y est écrit avant le suivant) — un miroir purgé entre deux tentatives renverrait le lot complet, ids stables à l'appui, sans doublon ; `createGroupPurchase` n'expose pas `batchSize` (la constante 50 gouverne) ; `docs/ui-conventions.md` (WIP étranger) non touché, non committé.

### 19 — faits ancrés à la livraison

- `ebbebe3e` (erreurs domaine + mapping + tests), `a4f20993` (décision pure + hook + test + probe), `c74a6b66` (`MaterielStore`/`MaterielModal` + tests + docs), puis le commit de clôture — `mesuré`. Check 0/0 après le tier A (`/tmp/orchestrate/check-t19-tierA.log`), le tier B (`-tierB2.log`) et le tier C (`-tierC.log`) ; suite complète **149 fichiers / 1037 tests** (`/tmp/orchestrate/tests-t19-full-final.log`) ; cycles **462 fichiers / 2059 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-t19.log`).
- **Erreurs domaine** : les quatre classes portent `collectionId`, `recordId`, `status`, `response`, `cause` (base commune non exportée). `toDomainWriteError` ne lit **jamais** le message : `403` → interdiction, `409` ou champ `validation_not_unique` → conflit, `400` sur `remove` → référence, autre `400` → validation. `create`, `update` et `remove` passent par le mapping ; un lot reste brut (`PartialBatchError.cause`), l'opération unitaire fautive n'étant pas connue de la primitive. Conséquence assumée du best-effort : un `400` de règle sur `remove` serait classé « référencé » — le hook est la garantie, le message reste générique côté app.
- **Hook** : `onRecordDeleteRequest` pré-filtre les statuts actifs puis balaie le JSON (2 prêts actifs dans la probe) ; refus `BadRequestError` → 400, delete annulé, aucune tombstone ; enfants `storeIn` détachés + log ; statuts non actifs ignorés. La décision pure est chargée par `require()` dans le handler. **Mesure clé** : `record.get("materiels")` rend `[91,123,34,…]` (octets `JSONRaw`), pas un objet — la fonction décode tableau d'items, chaîne et octets (fait 46) ; sans cela le hook laissait passer (première probe : 5 verdicts rouges, cause isolée par instrumentation d'une copie de hooks).
- **Seam vitest** : import direct du module `pb_hooks/lib` depuis un test `svelte-app/src` — Vitest applique l'interop CJS, aucun alias ni config ; mesure jetable (`/tmp/orchestrate/tests-t19-import-measure.log`), fichier supprimé. Pas de copie TS, pas de STOP de configuration.
- **App** : `MaterielStore.deleteMateriel` laisse remonter l'erreur typée sans écrire `#error` ; `resolveMaterielDeleteError` porte les deux messages métier (référencé / interdit) ; `MaterielModal` fournit le résolveur au toast et **absorbe** le rejet (catch) en gardant la modale ouverte. Le test composant vérifie que le résolveur rend le message et que la modale reste ouverte.
- **Probe** : `probe-t19-materiel-delete.ts` refuse 8090 et exige une URL explicite ; tournée sur copie `pb_data` (`/tmp/orchestrate/pb-t19`, port 8091, hooks réels) — 10 verdicts verts : refus actif 400 + record intact + 0 tombstone, `completed` 204 + tombstone + projection conservée, parent 204 + enfant `storeIn=""`, refus avant détachement (enfant toujours attaché). Log : `/tmp/orchestrate/probe-t19-realhooks.log`. Copie et serveur supprimés ensuite.
- **Tests** : `pb-collection-errors-remove.test.ts` 9 (dont 400 remove → référencé + row restaurée, 400 validation/unicité, 403, 409) ; `materiel-delete-guard.test.ts` 12 ; `materiel-store-delete.test.ts` 4 ; `MaterielModal.test.ts` 1 ; `materiel-store-loan-sync.test.ts` aligné sur `RecordValidationError` (le test épinglait le texte serveur brut).
- **Docs** : `docs/pocketbase_collections.md` § Suppression d'un matériel (hook, décision, piège JSVM, probe) ; `db-sync/README.md` § Error Handling + API `remove`. ADR 0006/0010 relus : aucune affirmation devenue fausse, non modifiés.
- **Limites / risques** : le balayage JSON est borné à 999 prêts actifs (comme les cascades existantes) ; les deletes programmatiques d'une cascade de team (`$app.delete`) ne passent pas par le hook de requête — comportement préexistant, documenté dans l'en-tête du hook ; le détachement `storeIn` est une écriture préalable dans une autre transaction (si le delete échoue ensuite, les enfants restent détachés) — trade-off imposé par la feature rangement absente, consigné dans le hook.

### 20 — faits ancrés à la livraison

- `c40bed3d` (id dérivé `derivePbId` + 4 tests), `7537d9ed` (écriture prêt + projection en un lot, staging, nettoyage, tests), `e146b2ea` (probe serveur), `d044c781` (README § Batch, `pocketbase_collections.md`, ADR 0010), `dd6e06b8` (clôture tracker), `5f80a982` (liste vidée → projection retirée) — `mesuré`. Check 0/0 après les tiers (`/tmp/orchestrate/check-t20-final.log`) ; suite complète **150 fichiers / 1052 tests** (`/tmp/orchestrate/tests-t20-full-final.log`) ; cycles **463 fichiers / 2061 arêtes, 4 SCC baseline, aucun nouveau** (`/tmp/orchestrate/cycles-t20.log`).
- **Primitive réutilisée** : `createSyncBatch` (16) sans modification — le ticket n'ajoute aucune primitive ; les jambes de projection sont planifiées par `EventMaterielStore` et envoyées par l'appelant (prêt + stock + projection dans un seul `send()`). Le rollback par collection (16) couvre les trois collections du retour.
- **Idempotence** : la clé d'intention de 17 reste la clé du prêt ; les projections dérivent leur id de `(prêt, matériel, rôle)` et utilisent `upsert`, donc un rejeu ou une réponse perdue réécrit les mêmes lignes. Le rejeu `createLoan` teste 1 prêt / 2 lignes après deux appels.
- **Appariement stable** : lecture Dexie par `eventId` (pas le bridge de l'event ouvert), appariement par `sourceMaterielId`, headers planifiés dans le même lot pour deux lignes de même nom. Un header auto-créé porte `loanId` ; un header partagé/manuel reste sans `loanId`. `stageLoanRemoval` détache (`loanId: null`) un header encore référencé par un apport non lié au lieu de le supprimer.
- **Anti-récursion** : `MaterielStore.stageLoanUpdate` écrit le prêt seul ; `EventMaterielStore.#removeItemsAndUpdateLoans` l'utilise pour grouper les retraits d'un prêt en un update, sans passer par `updateLoan` (qui aurait redéclenché la projection). Le public `updateLoan` reste le seul point qui projette.
- **Probe** : `scripts_dev/probe-t20-loan-projection-atomic.ts` refuse 8090 et exige `PB_PROBE_URL`/`--url=`. Sur copie jetable (`/tmp/orchestrate/pb-t20`, port 8092, hooks et règles réels) : lot prêt+projection → 200 et projection liée (`loanId`/`sourceMaterielId`) ; lot invalide (`event_materiel.eventId` inexistant) → 400, prêt et projection absents ; lot suivant → 200 et premier lot intact. 8/8 verdicts verts, log `/tmp/orchestrate/probe-t20-realhooks.log`. Copie et serveur supprimés ensuite.
- **Tests** : `materiel-store-loan-sync.test.ts` (13 — création, rejeu, échec de la 2ᵉ collection, update heureux/échoué, liste vidée, retour, delete, refus, annulation, fraîcheur) ; `event-materiel-store-resync.test.ts` +3 (idempotence `syncFromLoan`, échec de la 2ᵉ ligne, deux créations du header atomiques) ; `materiel-store-return-stock.test.ts` (spy étendu au lot) ; `pb-id.test.ts` (4).
- **Limites** : 24 matériels par prêt (plafond du lot, refusé) ; un header partagé entre plusieurs prêts peut rester vide après le dernier retrait si son `loanId` a été détaché (besoin `to_find` vide, pas une projection orpheline) ; la réparation après réponse perdue d'un `updateLoan` repose sur les ids dérivés — une ligne créée par une version antérieure (id aléatoire) pourrait être dupliquée par un rejeu après perte de réponse, cas transitoire accepté.
- **WIP étranger** : `docs/ui-conventions.md` non touché, non stagé (modification présente avant le ticket).

## Code review intermédiaire — propositions (non tranchées)

Review `9e89a9b0..166f998c` (axes Standards + Spec). Findings convergents des deux axes ; **aucune application sans décision**.

> **Statut après révision P0 (03-11)** : voir § « Révision review P0 — appliquée »
> en fin de fichier. Fermés : 1, 3, 4, 8, 9 ; 2 corrigé par late-close ; 5, 6,
> 7 et 10 traités selon la décision (P1/documentaire/backlog).

- **CRITIQUE — la récupération 403 ne ré-arme rien** : `pb.realtime.unsubscribe()` sans topic vide la map SDK (y compris `PB_CONNECT`) ; les entrées app-side restent `accepted`, `realtimeActive` reste vrai, `#ensureRealtime` ne rejoue donc personne. Le statut peut afficher `connected` sur un direct mort. Les tests 07b ne modélisent pas la fermeture SDK, donc ne peuvent pas rougir.
- **ÉLEVÉ — `unsubscribe` pendant l'établissement fuit la souscription SDK** : `entry.unsub` encore null → on attend `established` sans jamais appeler le handle résolu.
- **ÉLEVÉ — ré-armement event-scoped absent alors que les docs le revendiquent** (`README`, décision 05, ADR 0007 Conséquences) : `EventMaterielStore` / `EventTodosStore` / `ProductsStore` n'exposent pas `setupRealtime`.
- **MOYEN — signaux SSE jamais ré-armés après un démarrage hors-ligne** : seul `startSession` appelle `ensureRealtimeSignals`.
- **MOYEN — tout 403 d'établissement classé `isSameAuth`** : élargissement de fait, à documenter ou discriminer.
- **MOYEN — la suspension 07 ne couvre pas les fetchs déclenchés par les pages** : la barrière est le ticket 08, la doc sur-affirme.
- **FAIBLE — docs de statut périmées** (`401/400 → expired` dans `docs/svelte-app.md` / `StatusBarStore`), **ADR 0007 §2** désaligné, **`accepted` ≠ submit accepté**, **`realtimeLive` optionnel sans assertion d'architecture**, **bloc de filtre dupliqué** (3 stores).
- **LATENT — import weak-ref** : `2-transform-data.ts` passe encore par `resolveRelation` (orphelin → `null` + warn), alors que l'ADR 0010 le rend légitime.
- **Superviseur realtime unique (ADR 0011)** : décision de le différer après le run, mais **tracé maintenant** dans `.scratch/tracker/backlog/26-11-03_debt_realtime-supervisor-unique.md` (urgence `soon`) — pont P0 = protocole de reset, destination = propriétaire unique.

## Findings différés

- **`!` — souscription event-scoped rejetée jamais ré-armée** (`mesuré`, **pas mineur** : les pages event sont le cœur de la sync inter-utilisateurs) : `EventMaterielStore`, `EventTodosStore`, `ProductsStore` n'exposent pas `setupRealtime`, donc `ensureRealtime` ne peut pas ré-armer une souscription event-scoped dont le submit initial a été rejeté (login hors-ligne, 403) ; seule une ré-ouverture de page (`initializeForEvent`/`initialize`) reprend. Préexistant, hors périmètre 06 et hors périmètre 07 (07 ne possède pas l'initialisation event-scoped). **À filer en entrée backlog à la clôture, priorité haute.**
- **`event_materiel.groupId`** (confirmé, `mesuré`, **dette légère**) : `scripts_dev/3-import-pb.ts` le déclare en relation (`RELATION_FIELDS.event_materiel.groupId`) alors que le schéma le type `text` — le remap y produit bien un id PB, donc l'anomalie est de déclaration, pas de valeur. `validate-migration.ts` ne le liste pas. Hors périmètre 14 ; laissé en l'état.
- ~~**`!` DELETE cassés sur les collections tombstonées**~~ — **corrigé** par `2a98599c` (`mesuré`) : le helper vit dans `pocketbase/pb_hooks/lib/tombstones.js` et chaque handler le charge par `require()` **dans** le handler. Probe 19 sur copie jetable : delete `materiel` accepté → 204 + tombstone réelle ; refus actif → 400 sans tombstone (`/tmp/orchestrate/probe-t19-realhooks.log`). La leçon (scope JSVM) vit dans `docs/pocketbase_collections.md` § Collection `deletions` ; le fait 41 reste l'historique de la panne.
- **05 — double purge au logout** (mineur, `mesuré`) : `endSession` purge avant `pbLogout`, puis le watcher `onAuthChange` et l'appel explicite `#ensureCacheForIdentity(null)` re-purpent tant que le marqueur de cache porte encore l'identité sortante (ADR 0007 impose l'ordre endSession → pbLogout → marqueur). Les purges sont idempotentes (unsubscribeAll/clearLocal no-op) ; aucun impact fonctionnel, optimisation possible en écrivant le marqueur au début de `endSession`.
- **13 — bannière et dégradation SSE seule** (finding différé, `mesuré`) : l'ADR 0009 §6 promettait une bannière quand le SSE reste bas au-delà d'un seuil sans passe réussie ; l'implémentation ne couvre que la dernière passe réseau incomplète. Le canal SSE reste la StatusBar ; le seuil (durée, sortie de l'état) n'est pas spécifié. ADR 0009 §6 amendé pour dire ce qui est réellement garanti ; aucune implémentation dans ce lot.
- **16 — backlog de déploiement périmé sur la constante** (mineur, `mesuré`) : `.scratch/tracker/backlog/26-10-21_debt_porter-settings-serveur-pb-prod.md` décrit encore « constante client PB_BATCH_MAX_REQUESTS = 100, a garder alignee ». Le ticket 16 inverse la règle (client conservateur à 50, aucun alignement) ; l'entrée reste valable pour porter `batch.enabled/maxRequests/timeout` en prod, mais sa parenthèse doit être corrigée au housekeeping de clôture.
- **17 — invitations hors périmètre** (`mesuré`) : `services/pb-invitations.ts` est couvert par la claim étrangère `AWAITING-OK` (`ticket15-ui-frontiere`) ; `createShareLink` n'a pas reçu de clé d'intention et garde son comportement. À traiter par le propriétaire de la claim ou dans un follow-up quand elle sera levée.
- ~~**17 — prêt resoumis et projection**~~ — **corrigé par le ticket 20** (`mesuré`) : la projection a des ids dérivés et le lot prêt+projection est transactionnel ; le rejeu ne duplique plus (`materiel-store-loan-sync.test.ts`, test de rejeu à 1 prêt / 2 lignes).
- **17 — achat groupé partiel au rejeu** (`mesuré`, limite assumée) : `createGroupPurchase` réconcilie l'intention entière (achats + dépense) ; un lot partiellement committé (plus de 50 lignes, échec au 2ᵉ chunk) reste en échec et attend le pré-filtrage des ids du ticket 18. Aucun doublon n'est créé.

---

## Révision review P0 — appliquée (03-11)

Base du run : `9e89a9b0`. Review : `9e89a9b0..166f998c`. Code de la
révision : `37d4c172` (le commit tracker qui porte cette section suit).

### Commits

| Commit | Contenu |
|---|---|
| `fdc12234` | ADR 0007 (protocole de reset, ordre logout, `realtimeActive`, suspension bornée) + README lib + `flux-session` |
| `4c184ee8` | `pb-collection` : `ensureSubscribed` (topic + filtre), `forgetSubscriptions`, late-close non bloquant |
| `3fcfb3df` | `pb-realtime` : `resetRealtimeSignals`, guard d'init concurrent, nettoyage `PB_CONNECT` sur échec, handle tardif |
| `2a444414` | Registre : capability `resetRealtime` ; stores event-scoped + `RecipeDataStore` : `setupRealtime`, `realtimeActive` « rien à armer », garde de scope |
| `1cd462a2` | Orchestrateur : protocole de récupération complet, resync `realtime-recovery`, signaux en préambule de `performResync`, guard `#isRecoveringRealtime` + test d'intégration faux SDK fidèle |
| `37d4c172` | Docs de statut 401/400 + assertion d'architecture `setupRealtime ⇒ realtimeLive + resetRealtime` |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | Récupération 403 ne ré-arme rien | **Fermé** — protocole reset déclarations → wipe SDK → signaux → ré-armement ; resync de constatation seul écrivain du statut ; test `realtime-recovery` (wipe réel de la map). |
| 2 | `unsubscribe` pendant l'établissement fuit le handle | **Fermé** — late-close non bloquant, handle tardif refermé par le `.then`, test dédié. Résidu SDK documenté : un `subscribe` rejeté garde son listener jusqu'au wipe global. |
| 3 | Ré-armement event-scoped absent | **Fermé** — `EventMaterielStore`, `EventTodosStore`, `ProductsStore` + `RecipeDataStore` déclarent `setupRealtime`/`resetRealtime` ; tests des trois stores. |
| 4 | Signaux jamais ré-armés après démarrage hors-ligne | **Fermé** — `ensureRealtimeSignals` en préambule de `performResync`, guard in-flight, nettoyage ciblé ; tests. |
| 5 | Tout 403 classé `isSameAuth` | **Différé P1** — décision : probe serveur puis discrimination ; le protocole traite tout 403 d'établissement comme convenu. |
| 6 | Suspension ne couvre pas les fetchs de page | **Documentaire** — `flux-session` §6 ne sur-affirme plus ; la barrière de génération reste le ticket 08. |
| 7 | `accepted` ≠ submit accepté | **Atténué** — le faux vert post-wipe est fermé par l'invalidation des déclarations ; le modèle profond (`accepted`/superviseur) reste au backlog. |
| 8 | Duplication du bloc de filtre | **Fermé** — `ensureSubscribed` côté collection ; les stores ne manipulent plus `pb.filter`/`registeredFilters`. |
| 9 | `realtimeLive` optionnel sans assertion | **Fermé** — assertion d'architecture dans les deux sens. |
| 10 | Docs de statut / ADR §2 / import weak-ref | **Docs fermées** (StatusBarStore, `svelte-app.md`, ADR §2, README cache identity, `flux-session` §6) ; import weak-ref laissé au backlog. |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-p0.log` | **125 fichiers / 888 tests verts**, 105,99 s — +1 fichier / +16 tests vs canon 872 |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-p0.log` | **200 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-p0.log` | **428 fichiers (199 `.svelte`), 1813 arêtes, 4 SCC baseline, aucun nouveau cycle** |

Tests neufs : `realtime-recovery.test.ts` (1, faux SDK fidèle), `pb-realtime-signals`
(+3), `pb-collection-subscribe` (+3), `session-orchestrator` (+4), architecture
(+2), les trois stores event-scoped (+3).

### Reste au backlog / hors lot

- **Superviseur realtime unique** : déjà tracé (`26-11-03_debt_realtime-supervisor-unique`, urgence `soon`).
- **Probe 403 + discrimination `isSameAuth` / règle** (P1).
- **Barrière de génération + file de fetch** : ticket 08, y compris `suspend()`.
- **Import weak-ref** (`2-transform-data` orphelins) : décision de données, backlog.
- **Modèle `accepted` profond** et fuite SDK sur `subscribe` rejeté : couverts par le superviseur.

## Review P0 ciblée — findings (propositions, non tranchées)

> **Statut après révision P0.5 (03-11)** : tous les findings sont fermés —
> protocole appliqué à toutes les surfaces, courses fermées, fallback 403 livré.
> Détail, commits et preuves au § « Révision review P0.5 — appliquée » en fin
> de fichier.

Review `a8cc48d0..ad3f8927` (Standards + Spec). Le P0 ferme le finding critique, mais laisse deux écarts élevés et des courses réelles.

- **ÉLEVÉ — `RecipeDataStore` se croit vivant après un wipe de logout** : `endSession` ferme le transport sans `resetRealtime()` sur les participants non purgés (`RecipeDataStore` est `public`, sans `purgeLocal`, `#realtimeWanted` reste vrai). Ses entrées app-side restent `registered`, `realtimeActive` vrai, et il n'est jamais ré-armé au login suivant ; le statut peut afficher `connected` sur un direct mort.
- **ÉLEVÉ — `resetRealtime` des topics custom n'est pas late-close** : `user-topics`, `NativeTeamsStore`, `deletions-channel` se contentent de `handle = null`. Un `setupRealtime` en vol peut résoudre après le reset et réassigner un handle mort (voire un second listener) ; le teardown ne ferme plus le listener vivant.
- **MOYEN — `performResync` ré-arme les signaux sans garde de session** : `ensureRealtimeSignals` peut démarrer après `endSession`/`suspend` et réinstaller un transport pour une session fermée.
- **MOYEN — garde de scope non ré-entrante** : `#scoping` booléen, posé hors `try/finally` ; deux `initialize*` entrelacés ou un throw d'`unsubscribeAll()` peuvent ré-armer l'ancien filtre ou bloquer la garde.
- **MOYEN — le 403 des re-soumissions SDK au `PB_CONNECT` est invisible** : `classifySubscriptionError` ne voit que la promesse initiale ; un 403 `isSameAuth` sur `submitSubscriptions` ne déclenche pas le protocole (le statut devient honnête, mais le reset ne tourne pas).
- **MOYEN — récupération non bornée à la session** : listener module-level ; un 403 tardif d'une entrée oubliée peut relancer le protocole après `endSession` et ré-armer `PB_CONNECT`.
- **FAIBLE — `ensureSubscribed` ignore `query`** (aucun appelant actuel) ; `registeredFilters()` devenue API morte ; docs/commentaires périmés ; critère 07 « une récupération puis statut dégradé » désaligné de la décision 7 ; ADR §3 « dernier submit accepté » sur-affirme (`accepted` posé une fois).

**Vérifié sain** : le protocole de reset lui-même, la fidélité du faux SDK, le late-close de `pb-collection`, `ensureSubscribed` topic+filtre, les trois stores event-scoped, l'assertion d'architecture, l'absence de scope creep.

**Triage proposé** : P0.5 pour les deux élevés + les trois courses + le fallback 403 ; docs/`query`/`registeredFilters` dans le même lot ; modèle `accepted` profond au superviseur. **À trancher par l'utilisateur.**

## Révision review P0.5 — appliquée (03-11)

Base : `4d0a9253`. Code de la révision : `e128672e` … `b0de218f` (le commit
tracker qui porte cette section suit).

### Commits

| Commit | Contenu |
|---|---|
| `e128672e` | `endSession` invalide **toutes** les déclarations (`resetRealtime` des participants non purgés, `RecipeDataStore` compris) entre la purge et le wipe SDK ; test store ré-armable |
| `90b62298` | Topics custom late-close par génération (`user-topics`, `teams`, `deletions`) : un subscribe résolu après reset referme son handle ; tests (subscribe différé, reset pendant l'attente) |
| `489f41b0` | Récupération bornée à la session (`isAuthenticated`, session fermée/génération) ; rejets d'une entrée inactive non signalés ; garde de session autour de l'init des signaux + teardown du PB_CONNECT d'une session morte |
| `321725ec` | Garde de scope ré-entrante + époque dans `EventMaterielStore`, `EventTodosStore`, `ProductsStore` (`try/finally`, abandon d'une init dépassée) |
| `641f6269` | Filet des 403 de re-soumission SDK (deux resyncs consécutifs constatent enregistré/non vivant, socket haute → une récupération bornée) + ADR §8, README, `flux-session` |
| `b0de218f` | `ensureSubscribed` intègre `query` dans l'identité ; `registeredFilters()` retirée ; README ; critère 07 reformulé |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | `RecipeDataStore` se croit vivant après un logout | **Fermé** — `endSession` reset toutes les déclarations, y compris sans `purgeLocal` ; `recipe-data-store-realtime`. |
| 2 | Reset des topics custom non late-close | **Fermé** — génération par surface, fermeture du handle tardif, un seul listener vivant ; `deletions-channel`, `native-teams-store-realtime`, `globalstate-identity-cache`. |
| 3 | Récupération non bornée à la session | **Fermé** — `entry.active` filtre le report ; `isAuthenticated()` + `#sessionClosed` + génération de session ; tests « 403 tardif » et « rejet inactif ». |
| 4 | `performResync` ré-arme les signaux sans garde | **Fermé** — garde après chaque await, teardown si l'init a été installée pour une session morte ; test « endSession pendant l'armement ». |
| 5 | Garde de scope non ré-entrante | **Fermé** — compteur + époque + `try/finally` ; tests entrelacement et échec libérant la garde sur les trois stores. |
| 6 | 403 des re-soumissions SDK invisible | **Fermé (fallback décidé)** — deux resyncs consécutifs, socket haute, déclaration enregistrée (`realtimeActive`) et non vivante (`realtimeLive === false`) → une récupération bornée ; la passe de constatation tranche. Limite `isConnected` faux documentée (ADR §8). |
| 7 | Docs, critère, `query`, `registeredFilters` | **Fermé** — identité `topic + filtre résolu + query`, API morte retirée, ADR §3 (« soumission initiale acceptée ») et §8 (fallback + limite SDK), README, `flux-session` §6, critère 07 reformulé. |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-p05.log` | **128 fichiers / 905 tests verts**, 112,57 s — +3 fichiers / +17 tests vs canon 888 |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-p05.log` | **200 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-p05.log` | **431 fichiers (199 `.svelte`), 1827 arêtes, 4 SCC baseline, aucun nouveau cycle** |

Tests neufs : `recipe-data-store-realtime` (1), `native-teams-store-realtime` (2),
`products-store-scope-guard` (2), `deletions-channel` (+1), `globalstate-identity-cache`
(+1), `session-orchestrator` (+5 : reset des participants non purgés, 403 tardif,
init tuée par la fermeture, fallback ×2, tout vivant), `pb-collection-subscribe`
(+1 net : rejet inactif ; 1 re-ciblé : filtre/query passés au transport),
`event-materiel-store-resync` (+2), `EventTodosStore` (+2) — 17 tests neufs au
total (888 → 905).

### Reste hors lot

- **Superviseur realtime unique** : backlog `26-11-03_debt_realtime-supervisor-unique`.
- **Probe 403 + discrimination `isSameAuth` / règle** : P1.
- **Modèle `accepted` profond** et reprise si l'EventSource est fermé par un 403 de re-soumission : couverts par le superviseur. Le filet P0.5 ne s'arme que socket haute, par décision produit.

## Révision review intermédiaire 08–13 — appliquée (04-11)

Review `79639cbd..HEAD` (08–13), cinq findings bornés dans les zones
fetch/tombstone (08–09) et équipes (10). Un commit par correctif.

### Commits

| Commit | Contenu |
|---|---|
| `38c17921` | Handler SSE branché sur `applyIfFresh` (garde `stillValid` + re-scan post-écriture restent propres au handler) ; le booléen retour est consommé |
| `b1ae132a` | `applyIfFresh` conserve les champs locaux quand `updated` est égal et `_rev > 0` ; test `pb-collection-local-revision` (curseur avancé par la réponse) |
| `4b7d25d5` | Canal `deletions` : génération de la souscription capturée à la livraison, revérifiée avant le miroir et avant `consumeTombstone` ; test de livraison tardive pendant `purgeLocal` |
| `e0fe5241` | README § Store Setup : `createRevalidateGate`/`revalidate-gate.ts` retirés, sémantique « join » remplacée par la file |
| `19fe1b8e` | `NativeTeamsStore` : génération d'identité incrémentée par `destroy()` avant toute opération Dexie, revérifiée avant chaque écriture de la passe ; test logout pendant un full en vol |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | `applyIfFresh` ignore `_rev` : un delta frontière réinstalle les champs serveur sur l'optimisme | **Fermé** — skip si `updated` égal et `_rev > 0`, curseur calculé sur la réponse ; vaut pour le fetch **et** le handler (règle partagée). ADR 0008 §3 et README amendés |
| 2 | Miroir `deletions` sans garde de génération | **Fermé** — token de la souscription capturé avant toute attente, revérifié avant `put` et avant `consumeTombstone` ; une livraison partie après `purgeLocal` diverge aussi (le token est celui de l'armement) |
| 3 | Règle de fraîcheur recopiée dans le handler | **Fermé** — un seul exemplaire, différence documentée en une ligne (pas de transaction englobante → re-scan post-écriture) |
| 4 | README périmé (`createRevalidateGate`, contrat de jointure rejeté par ADR 0008 §1) | **Fermé** |
| 5 | `teams` échappe à la barrière d'identité du 08 : `#loadTeams` écrit `db.nativeTeams.put` après ses awaits sans revérifier l'identité, `destroy()` ne barre que le realtime | **Fermé** — `#identityGeneration` incrémentée synchroniquement par `destroy()` ; `#loadTeams` capture génération + `userId` avant le réseau et les revérifie avant chaque purge mémoire, purge Dexie et `put` ; `loadCache` refuse un instantané lu avant une purge. Test : full différé → `destroy()` → libération → 0 ligne Dexie, carte vide. `#revalidateChain` conservée, régularisation au backlog `26-11-03_debt_teams-singular-sync.md` |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-review-08-13.log` | **141 fichiers / 974 tests verts**, +2 vs canon 13 |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-review-08-13.log` | **204 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-review-08-13.log` | **453 fichiers / 1969 arêtes, 4 SCC baseline, aucun nouveau** |
| Tests (barrière équipes) | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-10b-full.log` | **141 fichiers / 975 tests verts**, +1 vs révision 08–13 |
| Types + Svelte (barrière équipes) | `bun run check` | `/tmp/orchestrate/check-10b.log` | **204 fichiers, 0 erreur, 0 warning** |
| Cycles (barrière équipes) | `bun run check:cycles` | `/tmp/orchestrate/cycles-10b.log` | **453 fichiers / 1970 arêtes, 4 SCC baseline, aucun nouveau** |

## Révision review ciblée 13 — appliquée (04-11)

Review `79639cbd..HEAD` sur la zone du ticket 13, quatre findings bornés.
Un commit par correctif.

### Commits

| Commit | Contenu |
|---|---|
| `6c51ed70` | Stores de session : `syncFailed` (null/false/true) + `retry()` ; pages et cartes distinguent « non chargé » de « vide vérifié » ; cache Teamdocs non masqué par `isInitialized` ; tests de page session + event |
| `2634b5a4` | `describeBootError` dédié à l'écran `ERROR` (réseau/session → action de rechargement, jamais « données du cache ») ; test App fatal |
| `baae1993` | `#error` retiré de `ProductsStore.initialize` et `RecipeDataStore.initialize` ; éditeur d'ingrédients sur `isInitialized` + retry ; tests reciblés |
| `c4aa63bd` + `a8a5c2d0` | ADR 0009 §6 (bannière limitée à la passe en échec) ; docs app (boot + état vide vérifié) |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | « Aucun … » sur un boot hors ligne sans cache | **Fermé** — `syncFailed` dans Recipes/Materiel/Teamdocs/Events/NativeTeams, `retry()` ; pages session, page event et cartes dashboard n'affirment le vide qu'après une passe réussie ; tests `DocumentListPage` et `EventDocumentsPage` (non chargé → Réessayer → contenu). |
| 2 | Écran ERROR : message de cache / reconnexion sans porte | **Fermé** — `describeBootError` ne mentionne jamais le cache ; réseau → recharger, session → recharger pour se reconnecter, reste neutre ; test App + tests du helper. |
| 3 | `#error` hors contrat | **Fermé** — retiré de `ProductsStore.initialize` et `RecipeDataStore.initialize` (et `NativeTeamsStore.setupRealtime` dans le tier 1) ; `RecipeIngredientsEditor` passe par `isInitialized` ; `products-store-init-verdict`, `products-store-scope-guard` et `recipe-data-store-realtime` reciblés. Les `#runRevalidate` event effacent bien au départ et au succès (vérifié). |
| 4 | ADR 0009 §6 sur-affirme | **Fermé** — §6 limité à la dernière passe incomplète ; le cas « SSE bas sans passe en échec » est un finding différé (ci-dessus), pas une promesse. |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests ciblés | 8 suites (points 1–3) | `/tmp/orchestrate/tests-13-review-targeted-2.log` | 8 fichiers / 25 tests verts |
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-13-review-full.log` | **143 fichiers / 981 tests verts** |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-13-review.log` | **204 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-13-review.log` | **455 fichiers / 1998 arêtes, 4 SCC baseline, aucun nouveau** |

## Révision review finale — findings 17/18 (clé d'intention et rejeu) — appliquée (04-11)

Finding **critique** de la review finale : `IntentKey` dérivait ses slots de la position (`line:${index}`) et les modales d'achat groupé, de todo et de matériel gardaient un scope sans événement ; le pré-filtre de rejeu de `createGroupPurchase` et `addTodos` comptait toute row Dexie présente sans appliquer `accept`. Après un échec partiel, une resoumission depuis un autre événement ou avec une sélection/ordre modifiés retrouvait les lignes de l'ancienne cible, les comptait comme committées et rendait `success: true` sans écrire les nouvelles (perte silencieuse). Défaut secondaire : `key()` ne relisait pas `#memory` quand `#storage` existait mais que `setItem` avait échoué (quota, mode privé) — un nouvel id était généré au lieu de relire la mémoire.

### Commits

| Commit | Contenu |
|---|---|
| `ba36b9d6` | Helper `intentSlot`/`intentSlots` (cible + identité de ligne + rang d'occurrence) ; repli mémoire write-through de `IntentKey.key()` ; 3 tests unitaires (échec `setItem`, identité/ordre/rang) |
| `a3973a7c` | `createPurchase`/`createGroupPurchase` et `addTodo`/`addTodos` : clés dérivées de l'événement et de l'identité de ligne ; pré-filtre Dexie avec le prédicat `accept` (achats + dépense) ; scopes de modale portant l'événement (achat groupé, todo, matériel) ou la cible (dépense globale) ; README et docs app |
| `345fe14f` | 8 tests de non-régression : autre événement, sélection réduite/réordonnée, row étrangère sous la clé, réponse perdue — achats groupés et tâches |
| `ad68d3d7` | Hygiène du test de quota : `afterEach` restaure les mocks `Storage.prototype` même en cas d'échec d'assertion |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | Scope de l'intention sans cible | **Fermé** — `group-purchase:<eventId>`, `event-todo:modal:<eventId>`, `event-materiel:modal:<eventId>`, `expense:global-purchases:<eventId>` ; en plus, le store compose la cible dans le slot (défense en profondeur : un appelant qui garde un scope générique ne peut pas relire les clés d'un autre événement). |
| 2 | Slots dérivés de la position | **Fermé** — `intentSlots(target, identities)` : achats sur `(productId, unité, quantité)`, tâches sur `(moment, intitulé)`, rang d'occurrence pour les identités strictement égales. Réordonner ou retirer d'autres lignes ne déplace plus aucune clé. |
| 3 | Pré-filtre contournant `accept` | **Fermé** — le même prédicat (`record.eventId === eventId`) filtre Dexie et la réconciliation ; une row étrangère n'est ni committée ni réutilisée, elle est réenvoyée sous la clé (et échoue bruyamment si le serveur la connaît). Compteurs reconstruits sur les rows acceptées, plus sur `keys.length - sent.length`. |
| 4 | Repli mémoire non relu | **Fermé** — `key()` consulte `#memory` quand le stockage est présent mais vide/illisible, réécrit la valeur mémorisée si `setItem` recouvre sa capacité, et n'oublie plus la mémoire en cas de succès. |
| 5 | Couverture | **Fermé** — `intent-key.test.ts` 15 (dont échec `setItem` + slots), `products-store-create.test.ts` 17 (autre événement, sélection/ordre, row étrangère, réponse perdue), `EventTodosStore.test.ts` +4 (mêmes cas). Les tests 18 (compteurs exacts) et 17 (contrat `IntentKey`) restent verts sans modification. |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests ciblés helper | `bun x vitest run src/lib/db-sync/__tests__/intent-key.test.ts` | `/tmp/orchestrate/tests-intent-key-fix-2.log` | 1 fichier / 15 tests verts |
| Tests ciblés stores + modales | `bun x vitest run` (5 suites 17/18 + modales) | `/tmp/orchestrate/tests-intent-stores.log` | 5 fichiers / 65 tests verts |
| Tests ciblés correctif | `bun x vitest run` (`products-store-create`, `EventTodosStore`) | `/tmp/orchestrate/tests-intent-tiers-2.log` | 2 fichiers / 50 tests verts |
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-intent-full.log` | **150 fichiers / 1063 tests verts** |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-intent-tests.log` | **204 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-intent.log` | **463 fichiers / 2061 arêtes, 4 SCC baseline, aucun nouveau** |

### Notes

- WIP étranger `docs/ui-conventions.md` non touché, non stagé ; claim `ticket15-ui-frontiere.md` (`AWAITING-OK`) hors périmètre, fichiers intacts.
- Les clés écrites sous l'ancien schéma (`line:<index>`, `expense`) restent inertes : elles ne sont plus lues, et `clear()`/`clearPersistedIntentKeys()` les purgent avec le reste du scope. Aucune migration de `sessionStorage` n'est nécessaire.

## Révision review finale — prêts (points 1–3) — appliquée (04-11)

Trois findings bornés sur la zone du ticket 20 : mensonge après une réponse perdue sur `updateLoan`, duplication des projections legacy à cache froid, plafond de lot sous-estimé et opaque côté UI. Un commit par correctif ; `MaterielStore.svelte.ts` porte les points 1 et 3, le découpage est fait par comportement (le helper d'erreur naît générique au commit 1, étendu au cas limite au commit 3).

### Commits

| Commit | Contenu |
|---|---|
| `76a508b4` | `updateLoan` : après un échec de `send()`, relecture serveur du prêt ; si le record porte toute la mise à jour, miroir réconcilié (prêt + projections) et succès rendu. Seules une réponse 4xx ou le refus client de limite prouvent l'absence de commit. Harnais : `loseNextBatchResponse()` (commit puis rejet `status: 0`) + test de contrat |
| `6cb73cf4` | `stageLoanProjection`/`stageLoanRemoval` : relecture serveur ciblée par `loanId` quand le cache ne permet pas l'appariement (best effort), miroir additif ; `repairLoanProjection` devient un reconcile complet (purge des lignes locales absentes du serveur). Test cache froid + projection legacy, docs |
| `bc8ab7a1` | Plafond par opération documenté (README § Batch) ; `SyncBatchLimitError` mappé vers un message métier actionnable (`toLoanWriteError`), appliqué à création/mise à jour/retour/refus/annulation/suppression ; test de refus à 25 matériels, jamais découpé |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | `updateLoan` mensonger après réponse perdue | **Fermé** — `#reconcileLostLoanUpdate` relit le prêt, compare les champs demandés (`loanUpdateApplied` : texte vide ≡ null, dates comparées en instants, lignes de prêt par identité) et réconcilie prêt + projections. Deux tests : même event (quantité) et changement d'event (anciennes projections purgées du miroir). Un échec réel (400/limite) reste l'erreur typée « rien n'a été appliqué ». |
| 2 | Projections legacy dupliquées à cache froid | **Fermé** — lecture serveur par `loanId` avant planification quand un matériel n'a pas de correspondance locale ; la ligne legacy (id aléatoire) est mise à jour, pas dupliquée. Le même mécanisme remplit le retrait à cache froid. Test : cache event_materiel vide, allocation legacy, `updateLoan` → 2 lignes, id legacy conservé, id dérivé absent. La règle vit dans `db-sync/README.md` § Batch et `docs/pocketbase_collections.md` ; aucun changement de schéma ni migration. |
| 3 | Plafond de 24 sous-estimé/opaque | **Fermé** — table par opération dans le README (création 24, update même event 16, changement d'event 12, retour 24, delete/refus/annulation 24) ; `SyncBatchLimitError` mappé en message métier (« trop de matériels… réduisez… ») sur tous les chemins de prêt ; test de refus à 25 matériels (aucun envoi, aucun record). La règle « jamais découpé » est inchangée. |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests ciblés perdus | `bun x vitest run` (`materiel-store-loan-sync`, `stub-pb`) | `/tmp/orchestrate/tests-t20-rf2.log` | 2 fichiers / 32 tests verts |
| Tests ciblés cache froid | `bun x vitest run` (`event-materiel-store-resync`) | `/tmp/orchestrate/tests-t20-c2.log` | 1 fichier / 14 tests verts |
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-t20-rf-full.log` | **150 fichiers / 1068 tests verts** |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-t20-c3.log` | **204 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-t20-rf.log` | **463 fichiers / 2063 arêtes, 4 SCC baseline, aucun nouveau** |

### Notes

- WIP étranger `docs/ui-conventions.md` non touché, non stagé ; claim `ticket15-ui-frontiere.md` (`AWAITING-OK`) hors périmètre.
- Limite résiduelle assumée : `completeLoanWithReturn`, `refuseLoan`/`cancelLoan` et `deleteLoan` gardent leur enveloppe typée sans relecture après réponse perdue — hors demande bornée (le point 1 visait `updateLoan`) ; une réponse perdue y est résolue au prochain delta. À reprendre si la review suivante étend l'exigence.
- La probe serveur 20 n'a pas été rejouée : les correctifs sont client (réconciliation, appariement, mapping d'erreur) et ne changent aucune écriture serveur.

## Révision review finale — ticket 13 — appliquée (04-11)

Review finale de la zone du ticket 13, quatre findings bornés. Un commit par
correctif.

### Commits

| Commit | Contenu |
|---|---|
| `3149f4bc` | Résolveurs métier (`resolveMaterielWriteError`, `describeSyncError`) branchés sur `MaterielModal`, `GroupPurchaseModal` et `LoanForm` ; le détail de `PartialBatchError` ne sort plus du message partiel ; tests conflit + échec partiel |
| `8a2ba210` | `MaterielStore.deleteLoan` ne réécrit plus `#error` ; l'appelant porte le message ; test d'échec |
| `be1469f0` | Bannière : au premier boot hors ligne, `SyncFreshnessStore` restaure le dernier curseur `syncMeta` (lecture seule, génération anti-course) ; tests avec et sans cache datable |
| `e842ade6` | Toast de boot : `App.svelte` consomme `lastOutcome` ; `forbidden` → « Accès refusé », `refused` → session, `incomplete` → hors ligne ; test App |
| `5557c369` | ADR 0009 (messages, fraîcheur cache) + `flux-session` (cache, outcomes de boot) |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | `describeSyncError` mort, messages techniques bruts | **Fermé** — utilisé par `MaterielModal` (après `resolveMaterielWriteError`), `GroupPurchaseModal` et `LoanForm` ; `describePartialFailure` n'ajoute plus `result.error` ; tests `MaterielModal` (conflit) et `GroupPurchaseModal` (échec partiel) |
| 2 | Bannière absente au boot hors ligne avec cache | **Fermé** — `recordPassWithCache` lit `syncMeta.lastSync` (max, lecture seule) quand la passe est `incomplete` et `lastSyncAt` nul ; génération pour ne pas écraser une passe plus récente ; tests bannière avec cache et sans cache |
| 3 | Toast de boot « Mode hors ligne » sur `forbidden` | **Fermé** — `App.svelte` lit `lastOutcome` ; permission → « Accès refusé : données mises en cache », session → « Session expirée », sinon hors ligne ; test App |
| 4 | `deleteLoan` écrit `#error` | **Fermé** — affectation retirée ; `MaterielStore` laisse l'appelant porter le message ; assertion dans `materiel-store-loan-sync` |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests ciblés | 6 suites | `/tmp/orchestrate/tests-final-review-13-targeted.log` | 6 fichiers / 43 tests verts |
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-final-review-13-full.log` | **150 fichiers / 1072 tests verts** |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-final-review-13.log` | **204 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-final-review-13.log` | **463 fichiers / 2069 arêtes, 4 SCC baseline, aucun nouveau** |

## Révision review finale — moteur de fetch et contrats (04-11)

Cinq findings bornés dans la zone moteur/contrats, un commit par correctif.

### Commits

| Commit | Contenu |
|---|---|
| `9c3cc694` | `registry.ts` :: `syncRevalidate` documente la file (`collection + scope`, ADR 0008 §1), plus la jointure |
| `c23c2924` | `localTableFor(name)` exporté par le moteur, utilisé par `purgeTarget` : un seul mapping collection → table Dexie |
| `529ad1c4` | La confirmation d'`update()` remplace la ligne (`put`) : `_rev` disparaît, il ne marque que l'écriture en attente ; égalité frontière rejouée après confirmation (test) |
| `d33f0628` | `run.md` § Journal : arbitrage daté **J-90** (pas J-120), raison et conséquence |
| `f5c5aa37` | ADR 0008 + README : `resetCursor` cadré à sa surface réelle (`events`, `teamdocs`, `materiel`/`materiel_loan`, full `teams`) ; pas de reset ciblé pour `products`, `purchases`, `recipes`, event-scoped |

### Devenir des findings

| # | Finding | Statut |
|---|---|---|
| 1 | Commentaire `syncRevalidate` contradictoire (« doit joindre ») | **Fermé** — file, pas jointure |
| 2 | Mapping collection → table dupliqué (LOCAL_TABLES vs switch `purgeTarget`) | **Fermé** — `localTableFor` source unique ; no-op journalisé pour `teams`/`notifications`/inconnue |
| 3 | Contrat `_rev` imprécis (survit à la confirmation) | **Fermé par la mesure** — `table.put(confirmed)` efface `_rev` (aligné `create`/`bulkPut`) ; test de confirmation + égalité frontière rejouée ; ADR 0009 §3, README et JSDoc alignés |
| 4 | Arbitrage J-90/J-120 absent du cadrage produit | **Fermé** — ligne datée dans `run.md` § Journal (écart, raison, conséquence) |
| 5 | `resetCursor` promis comme recours universel | **Fermé (reformulation)** — l'ADR nomme la primitive et les 4 surfaces store ; dette assumée d'un reset générique absent (pas de nouvelle API) |

### Gates

| Gate | Commande | Log | Verdict |
|---|---|---|---|
| Tests | `bun run test` (depuis `svelte-app/`) | `/tmp/orchestrate/tests-final-review.log` | **150 fichiers / 1073 tests verts** (+1 test, aucun ré-ciblage) |
| Types + Svelte | `bun run check` | `/tmp/orchestrate/check-final-review.log` | **204 fichiers, 0 erreur, 0 warning** |
| Cycles | `bun run check:cycles` | `/tmp/orchestrate/cycles-final-review.log` | **463 fichiers / 2069 arêtes, 4 SCC baseline, aucun nouveau** |
