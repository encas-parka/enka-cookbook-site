> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: light · Source: run 26-11-14 audit-suite-tests-p2 · Ancre: svelte-app/src/lib/stores/__tests__/{pb-sync-delta-realtime,globalstate-identity-cache,products-store-merge,products-store-recipe-recalc,events-store-create,globalstate-login-hydration,globalstate-tab-identity}.test.ts, svelte-app/src/lib/db-sync/__tests__/pb-collection-subscribe.test.ts, svelte-app/src/lib/routes/__tests__/LoanEditPage.journey.test.ts

# Attentes par ticks fixes après le bridge liveQuery

**Constat** — plusieurs suites de stores attendent `waitForTick(N)` puis
assertent l'état du bridge ou du store. Le harnais documente pourtant que la
propagation Dexie → liveQuery → SvelteMap → `$derived` n'a pas de budget de
ticks fiable : sous charge, elle peut dépasser n'importe quel compte figé. Deux
flakes l'ont confirmé au run du 14-11 (`LoansPage.journey` et
`pb-sync-fullchain`), corrigés par une attente conditionnelle (`6d414e15`).

**Passe ciblée livrée le 14-11** — 10 fichiers, **104 attentes converties**
(conditions sur le store, Dexie en forme async, transport, journaux d'appels,
diagnostics realtime) et **78 conservées** (assertions d'absence, amorçages,
tours de souscription). Le helper `waitForCondition` accepte désormais une
condition asynchrone (lecture Dexie). Aucun test supprimé, aucune assertion
retirée, aucun fichier de production. Inventaire post-passe : **219**
occurrences — 73 positives, 44 d'absence, 94 amorçages/autres, 6 déjà
conditionnelles.

**Résidu prioritaire** (assertions positives restantes) :
`pb-sync-delta-realtime` 6, `globalstate-identity-cache` 5,
`products-store-merge` 5, `products-store-recipe-recalc` 5,
`events-store-create` 4, `globalstate-login-hydration` 4,
`globalstate-tab-identity` 4, `pb-collection-subscribe` 3,
`globalstate-team-join-resync` 3, `native-teams-store-realtime` 3.
Puis les composants/routes (helpers de seed) et les amorçages « autres ».

**Warning observé** — 1 run complet sur 4 (14-11) : 2
`EnvironmentTeardownError` (« Closing rpc while onUserConsoleLog was
pending ») attribués à `LoanEditPage.journey.test.ts`, tests verts par
ailleurs. À reproduire et corriger avec la passe résiduelle (travail
asynchrone ou log après la fin du test).

**Reco** — poursuivre la même règle : condition observée pour une propagation
positive, budget de ticks borné et commenté pour une assertion d'absence,
tours d'amorçage conservés. Procédure canonique : `docs/svelte-app.md`
§ « Procédure d'attente dans les tests » ; JSDoc de `wait-for-tick.ts` et
`wait-for-condition.ts` à jour. Ne pas supprimer de test pour la vitesse.
