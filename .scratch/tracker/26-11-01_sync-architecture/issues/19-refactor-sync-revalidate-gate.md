# 19: Refactor — gate de revalidation partagé + helper de phase réseau

Type: refactor
Status: ready-for-agent
Blocked by: —

Né de la code-review globale du run (03-11). Zéro changement de comportement :
les deux opérations sont déjà épinglées par les suites existantes, le lot
supprime la duplication sans rouvrir de décision (voir `issues/18` pour le fix
fonctionnel qui a précédé).

## 1. Gate `#revalidatePromise` partagé (9 stores)

Le même bloc de 8 lignes (joindre le fetch en vol, nettoyer dans `finally` si
c'est la sienne) est copié à l'identique dans :

`EventsStore.svelte.ts:337`, `MaterielStore.svelte.ts:306`,
`RecipesStore.svelte.ts:189`, `TeamdocsStore.svelte.ts:150`,
`ProductsStore.svelte.ts:1795`, `RecipeDataStore.svelte.ts:321`,
`EventMaterielStore.svelte.ts:224`, `EventTodosStore.svelte.ts:229`,
`NativeTeamsStore.svelte.ts:177`.

Extrait : nouveau module `svelte-app/src/lib/db-sync/revalidate-gate.ts`
(exporté par le barrel) :

```ts
export function createRevalidateGate(): {
  run(exec: () => Promise<void>): Promise<void>;
};
```

Contrat : un appel concurrent retourne **la même promesse** ; nettoyage dans
`finally` si la promesse courante est la sienne ; le rejet remonte à tous les
joigneurs ; réutilisable séquentiellement. Les gardes préalables restent dans
le store (no-op `event-scoped` sans event actif, garde d'identité). La nuance
`forceFull` est conservée : un `forceFull` qui joint un delta en vol retourne
le fetch entamé (documenté — harmless, le full tournera à l'appel suivant).
`RecipesStore.syncReady` est hors périmètre (sémantique `syncInitial`
distincte).

Acceptance :
- [x] 9 stores migrés, plus aucun `#revalidatePromise` privé ni bloc dupliqué ;
- [x] test unitaire du gate (joint, nettoie, propage le rejet, réutilisable) ;
- [x] les suites `globalstate-*`, `events-store-*`, `event-scoped-store-join`,
  `pb-sync-*` restent vertes **sans modification**.

## 2. Helper de phase réseau dans `session-orchestrator`

Le bloc « collecter les rejets → détecter un refus 401/400 (`#isAuthRefusal`)
→ `onAuthError` ou log + `onStatus("unreachable")` » est dupliqué entre
`startSession` (`session-orchestrator.ts:185-204`) et `performResync`
(`:340-357`). Extraire un privé qui retourne un verdict
(`"complete" | "refused" | "incomplete"`) et garde les effets (logs,
`onAuthError`, `onStatus`) ; les appelants conservent leurs différences :
`startSession` continue vers le realtime même incomplet et rend `false` sur
refus ; `performResync` retourne sur refus/incomplet. Les messages de log sont
paramétrés pour rester identiques.

Acceptance :
- [x] tests orchestrateur/GlobalState existants verts **sans modification** ;
- [x] aucun changement de statut observable (table du contrat §6).

## Gate

`bun fmt` périmètre · `bun run check` depuis `svelte-app/` · **`bun run
check:cycles`** (nouveau module : aucun cycle runtime nouveau) · suite complète
UNE fois (log `/tmp/opencode`).

## Contraintes

- Ne pas toucher `docs/svelte-app.md` (WIP étranger non commité au moment de
  l'ouverture) ; la checklist sera mise à jour après.
- Commits Conventional Commits, stage par fichier, pas de push.
