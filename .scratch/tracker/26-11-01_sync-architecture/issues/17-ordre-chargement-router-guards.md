# 17: Ordre de chargement du router — cycle `guards ↔ index`, à évaluer

Type: refactor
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

## Pourquoi le vert des tests ne le prouve pas — et pourquoi le rouge attendu n'arrive pas

`router/__tests__/guards.test.ts` mocke `$lib/router` (`:110-113`) — ce mock
**coupe l'arête `guards → index`**. La suite passe sans jamais évaluer le cycle
tel qu'il existe en production.

**Correction mesurée (03-11).** L'affirmation « un test qui importe `guards.ts`
en premier, sans mock, échouerait en `ReferenceError: Cannot access 'authGuard'
before initialization` » est fausse sous Vitest. Sonde jetable (import de
`guards` puis de `routes`, sans mock) :

```
authGuard = { beforeLoad: [Function] }     // chargé
routes["/dashboard"].hooks = undefined     // silencieux
```

Vitest exécute les modules via un registre à sémantique proche de CJS : un
export non encore initialisé se lit `undefined`, il ne lève pas. Le test
**passe** avec un arbre de routes dont les guards ont disparu. En ESM natif
(Vite dev, bundle), le TDZ est en revanche bien réel et bruyant. Les deux
couches divergent :

| Couche | Comportement | Conséquence |
| --- | --- | --- |
| Prod / dev natif | `ReferenceError` | panne immédiate, visible |
| Vitest | `hooks: undefined` | tests verts, guards morts |

C'est donc la classe « panne silencieuse » de `register-sync-stores` **dans les
tests**, et la classe TDZ en production. Un test d'ordre doit **asserter le
câblage** (`routes["/dashboard"].hooks === authGuard`, après import de `guards`
en premier) : c'est cette forme-là qui est rouge aujourd'hui.

## Ce qui le casserait

Tout nouveau point d'entrée qui évalue `guards.ts` ou `routes.ts` avant
`index.ts` : un test unitaire de guard sans mock, un futur fichier de routes
scindé par domaine, un import ajouté en tête d'un module de store, un chunk
lazy dont la première évaluation ne passe plus par le router.

## Options (aucune n'est tranchée)

| Option | Ce qu'elle achète | Coût réel |
| --- | --- | --- |
| **A. Feuille d'instance** : `router/instance.ts` (aucun import interne) détient `route`/`navigate`, écrit par `createRouter` dans `index.ts`, lu par `guards.ts` **et** `GlobalState` | supprime les **deux** arêtes store → index, la SCC se dissout, TDZ impossible, entrée de baseline supprimable | 4 fichiers + le mock de `guards.test.ts` ; change la surface du router pour ses consommateurs |
| **B. Test de câblage** : test important `guards.ts` en premier, sans mock, assertant `routes[...].hooks === authGuard` | convertit l'invariant en contrainte exécutable ; rouge aujourd'hui | un test rouge à faire passer — donc A en pratique |
| **C. Documenter l'ordre requis** dans `docs/svelte-app.md` | rien à coder | l'invariant reste une convention, tenue par un commentaire |

**Correction mesurée (03-11) — A ne peut pas se limiter à `navigate`.** Le
ticket annonçait qu'un `setNavigate` suffisait à « transformer le cycle en
DAG ». Faux : `GlobalState` lit `route` depuis `index.ts:23`, donc le chemin
`guards → GlobalState → index` subsiste et la composante de 6 fichiers reste
intacte. Couper la seule arête `guards → index` ne change rien à la SCC.

## Instruction (03-11)

Ne pas implémenter pendant que le run est ouvert : la passe click-through doit
valider des fichiers stables, et rien ici n'est cassé en production (prod : le
point d'entrée est toujours `index.ts` ; le gate `check:cycles` baseline la
composante et signale tout cycle **nouveau**). Au portal de clôture : soit
A+B en lot `refactor` isolé, soit `backlog/` — c'est une décision qui survit au
run. Le trou réel d'ici là est côté tests : un test de guard sans mock peut
valider une app sans guards.

Correction de cadrage à conserver : ce n'est **pas** la classe de bug de
`register-sync-stores.ts`. Là-bas, aucun module du cycle ne s'évaluait — panne
silencieuse, d'où l'entrée déterministe imposée. Ici tout s'évalue, à condition
de partir du bon fichier.

## Pour la review en cours

- [x] **Antérieur au run** (mesuré le 03-11) : `import { route }` dans
      `GlobalState` date de `6aa86897` (04-02-2026), `from "$lib/router"` dans
      `guards` de `eeabfc7b` (17-04-2026) ; le run commence à `76718089`
      (01-11-2026). Ni 08, ni 09, ni 10 ne l'ont introduit.
- [x] Point d'entrée vérifié le 03-11 : aucun import de `router/routes` ni
      `router/guards` en production — seul `App.svelte` (et des composants)
      importe `$lib/router` ; `guards.test.ts` est le seul import direct, avec
      mock. L'invariant tient aujourd'hui.
- [ ] Faut-il bloquer quoi que ce soit ? A priori non : A+B est un `refactor`
      isolé, sans effet runtime observable.
- [ ] Si l'option A est retenue, elle change la surface du router pour ses
      consommateurs (`guards`, `GlobalState`) et le mock de `guards.test.ts`.
      Vérifié le 03-11 : `docs/flux-session.md` ne mentionne ni `navigate` ni
      les guards — rien à y coordonner.

## Comment ça a été trouvé

Deux mesures convergentes, reproductibles : `bunx madge --circular --extensions ts`
(sur `svelte-app/`) trouve 9 cycles dont les trois paires de stores, et une
analyse SCC maison via `svelte/compiler` (410 fichiers, dont 198 `.svelte`,
2,3 s) calcule la composante de 6 fichiers. Aucune des deux n'est installée
dans le dépôt — la question d'outillage est tranchée hors de ce ticket.
