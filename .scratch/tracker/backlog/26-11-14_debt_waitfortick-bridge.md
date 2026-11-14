> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: light · Source: run 26-11-14 audit-suite-tests-p2 · Ancre: svelte-app/src/lib/stores/__tests__/{EventTodosStore,event-materiel-store-resync,events-store-identity,materiel-store-availability}.test.ts

# Attentes par ticks fixes après le bridge liveQuery

**Constat** — plusieurs suites de stores attendent `waitForTick(5)` puis
assertent l'état du bridge ou du store (`eventMaterielStore.items`,
`db.eventMateriels`, `db.eventTodos`, disponibilité matériel). Le harnais
documente pourtant que la propagation Dexie → liveQuery → SvelteMap → `$derived`
n'a pas de budget de ticks fiable : sous charge (suite complète en parallèle),
elle peut dépasser n'importe quel compte figé. Deux flakes l'ont confirmé au
run du 14-11 (`LoansPage.journey` et `pb-sync-fullchain`), corrigés par une
attente conditionnelle (`6d414e15`).

**Impact** — flakes latents dans les suites de stores, rouges intermittents de
la suite complète, rejeux nécessaires ; la confiance dans le canon est
entamée.

**Reco** — inventorier les `waitForTick(` des tests de stores et remplacer les
attentes suivies d'une assertion de propagation par `waitForCondition` sur la
condition observée ; garder les ticks fixes pour le seul amorçage sans
assertion async. Ne pas supprimer de test pour la vitesse.
