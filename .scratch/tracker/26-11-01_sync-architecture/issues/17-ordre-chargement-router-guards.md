# 17: Ordre de chargement du router — cycle `guards ↔ index`, à évaluer

Type: task
Status: needs-triage

Handoff : ce ticket n'est **pas** une décision prise, c'est un constat à
instruire. Il est déposé pendant la revue des tickets déjà implémentés du run
(08, 09, 10) parce qu'il touche le même invariant qu'eux — l'ordre d'évaluation
des modules — mais il n'a été ni livré ni mesuré par eux.

## Le fait

Le router porte un cycle de **valeurs** (pas seulement de types) sur trois
fichiers, qui agrège deux stores :

| Arête | Source |
| --- | --- |
| `index.ts` → `routes.ts` | `import { routes } from "./routes"` puis `createRouter(routes)` au top-level (`index.ts:22`, `:28`) |
| `routes.ts` → `guards.ts` | `import { authGuard, eventGuard }` et lecture dans la constante `routes` (`routes.ts:20`, `hooks: authGuard` en `:61`) |
| `guards.ts` → `index.ts` | `import { navigate } from "$lib/router"` (`guards.ts:20`), utilisé dans `requireAuth` (`:38`) |
| `guards.ts` → `GlobalState` / `EventsStore` | `guards.ts:21-22` |
| `GlobalState` → `index.ts` | `import { route }` (`GlobalState.svelte.ts:23`), lu dans une fonction (`:563`) |

Composante fortement connexe mesurée : 6 fichiers —
`router/{index,routes,guards}.ts` + `stores/{GlobalState,EventsStore,NativeTeamsStore}.svelte.ts`.
Les deux derniers entrent par les cycles déjà connus de stores
(`GlobalState ⇄ EventsStore`, `GlobalState ⇄ NativeTeamsStore`).

## Pourquoi ça ne casse pas aujourd'hui

1. **Toutes les lectures croisées sont différées.** `navigate` n'est lu que
   dans le corps des guards ; `route` que dans une fonction de `GlobalState`.
   Aucun module ne lit une valeur du cycle pendant sa propre évaluation.
2. **Le point d'entrée est toujours `index.ts`** (`App.svelte` importe
   `$lib/router`). L'ordre `index → routes → guards → (index partiel) →
   guards finit → routes lit authGuard` est déterministe.
3. `authGuard` et `eventGuard` sont des `export const` (`guards.ts:44`, `:67`) :
   **pas** hissés comme le seraient des `function`. La TDZ est donc bien
   présente, elle n'est simplement jamais atteinte.

## Pourquoi le vert des tests ne le prouve pas

`router/__tests__/guards.test.ts` mocke `$lib/router` (voir son en-tête, « seam »)
— ce mock **coupe l'arête `guards → index`**. La suite passe sans jamais
évaluer le cycle tel qu'il existe en production. Un test qui importe
`guards.ts` en premier, sans mock, échouerait aujourd'hui en
`ReferenceError: Cannot access 'authGuard' before initialization`.

## Ce qui le casserait

Tout nouveau point d'entrée qui évalue `guards.ts` ou `routes.ts` avant
`index.ts` : un test unitaire de guard sans mock, un futur fichier de routes
scindé par domaine, un import ajouté en tête d'un module de store, un chunk
lazy dont la première évaluation ne passe plus par le router.

## Options (aucune n'est tranchée)

| Option | Ce qu'elle achète | Coût |
| --- | --- | --- |
| **A. Seam d'injection** : `index.ts` appelle `setNavigate(navigate)` après `createRouter`, `guards.ts` lit via `getNavigate()` | supprime l'arête `guards → index` ; le cycle devient un DAG, TDZ impossible | une indirection ; l'import direct de `navigate` disparaît de `guards.ts` |
| **B. Test d'ordre** : test important `guards.ts` en premier, sans mocker `$lib/router` | convertit l'invariant commenté en contrainte exécutable ; rouge avant A | un test rouge à faire passer — donc A en pratique |
| **C. Documenter l'ordre requis** dans `docs/svelte-app.md` | rien à coder | l'invariant reste une convention, tenue par un commentaire |

Correction de cadrage à conserver : ce n'est **pas** la classe de bug de
`register-sync-stores.ts`. Là-bas, aucun module du cycle ne s'évaluait — panne
silencieuse, d'où l'entrée déterministe imposée. Ici tout s'évalue, à condition
de partir du bon fichier.

## Pour la review en cours

- [ ] Le cycle est-il **antérieur** au run (08/09/10) ou introduit par lui ?
      `git log -S "import { route }" -- svelte-app/src/lib/stores/GlobalState.svelte.ts`
      et l'équivalent sur `guards.ts:20` donnent la réponse.
- [ ] Les reviewers de 09 confirment-ils que l'invariant « point d'entrée =
      `index.ts` » est vrai pour tous les chemins (tests compris, hors mock) ?
- [ ] Faut-il bloquer quoi que ce soit ? A priori non : A+B est un `refactor`
      isolé, sans effet runtime observable.
- [ ] Si l'option A est retenue, elle change la signature exposée par
      `router/index.ts` : à coordonner avec `docs/flux-session.md` § 2, qui
      documente `navigate` dans le chemin de garde.

## Comment ça a été trouvé

Deux mesures convergentes, reproductibles : `bunx madge --circular --extensions ts`
(sur `svelte-app/`) trouve 9 cycles dont les trois paires de stores, et une
analyse SCC maison via `svelte/compiler` (410 fichiers, dont 198 `.svelte`,
2,3 s) calcule la composante de 6 fichiers. Aucune des deux n'est installée
dans le dépôt — la question d'outillage est tranchée hors de ce ticket.
