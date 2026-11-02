# Sync review follow-ups — join-in-flight event-scoped + retry du drain

Type: bug
Status: ready-for-agent
Blocked by: —

Découverts par la code-review globale du run `26-11-01_sync-architecture`
(03-11), hors périmètre du lot 07-15 clos.

## 1. Join-in-flight manquant sur `EventMaterielStore` et `EventTodosStore`

ADR 0005 §5.4 / spec §5.4 : `syncRevalidate` doit **joindre** la promesse en
vol (modèle `RecipesStore.#revalidatePromise`), jamais skipper silencieusement.

Ancre : `svelte-app/src/lib/stores/EventMaterielStore.svelte.ts:221` et
`svelte-app/src/lib/stores/EventTodosStore.svelte.ts:226` —
`if (!this.#currentEventId || this.#revalidating) return;`.

Conséquence : un resync concurrent (orchestrateur + page event) rend `true` /
statut `connected` alors que le fetch représenté n'a pas tourné.

Fix : remplacer le booléen par la promesse partagée des deux stores (les 9
lignes identiques peuvent devenir un helper commun).

Acceptance :
- [x] un appel concurrent joint la promesse (test store)
- [x] l'issue du resync reflète un fetch réel
- [x] `bun run check` + tests verts

## 2. `drain()` consomme la tombstone avant la purge — un échec n'est jamais rejoué

Ancre : `svelte-app/src/lib/db-sync/deletions-channel.ts:150-168` —
`processed.add(row.id)` précède `purgeTarget` ; sur exception la tombstone reste
consommée pour la session.

Conséquence : une purge locale en échec (Dexie) laisse une row fantôme jusqu'à
la session full suivante (`reconcile`), contrairement à l'intention de la spec
§8.2.

Fix : n'ajouter au Set qu'après purge réussie (un échec sera rejoué au prochain
drain) ; borner les tentatives pour ne pas boucler sur une cible corrompue de
façon permanente.

Acceptance :
- [x] test canal — purge en échec une fois puis rejouée
- [x] pas de boucle infinie sur une cible en échec permanent
- [x] `deletions-channel.test.ts` vert

## Gate

`bun fmt` périmètre · check complet depuis `svelte-app/` · suite complète une
fois (log `/tmp/opencode`).
