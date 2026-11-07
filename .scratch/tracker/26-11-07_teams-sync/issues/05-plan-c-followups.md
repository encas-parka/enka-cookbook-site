# 05: Suites plan C — lifecycle du bridge et tests de contrat manquants

Type: task

**Spec:** [`../spec.md`](../spec.md) §5.1, §5.2 ; ticket 04.

**What to build:** corriger le lifecycle du bridge `TeamsStore` et le bug
d'invitation après création, compléter les tests de contrat, puis terminer le
click-through humain du ticket 04.

**Blocked by:** —

**Status:** resolved (click-through vert le 07-11)

**Surfaces :** `svelte-app/src/lib/stores/TeamsStore.svelte.ts`,
`svelte-app/src/lib/db-sync/aw-bridge.ts`,
`svelte-app/src/lib/stores/__tests__/native-teams-store-*.test.ts`.

- [x] Bridge créé dans `loadCache()` (idempotent), pas au champ/constructeur —
      `docs/svelte-app.md` § Pattern store et ADR 0009 §1 : un pont au
      constructeur vit avant la purge d'identité du boot. `destroy()` le
      désabonne ; le cache reste lisible après purge.
- [x] Test : un store neuf ne lit pas le cache Dexie avant `loadCache()` ; une
      nouvelle observation est armable après `destroy()`
      (`native-teams-store-identity.test.ts`).
- [x] Bug « invitation invisible après création » : la réponse de `create`
      n'a pas `expand` et le full suivant le restaure sans bumper `updated` —
      le pont ignorait la row. `BridgeOptions.version` étend la clé aux noms
      expandus ; test dans `native-teams-store-engine.test.ts`.
- [x] Test : `fetchTeam` passe par `revalidate` et ne fait aucun `getOne`
      (compteur `getOneCalls` du stub).
- [x] Test : une livraison SSE dont l'identité a changé n'écrit pas.
- [x] Test d'upgrade Dexie v11→v12 **abandonné** (décision du 07-11 : aucune
      base PocketBase en production) — spec §5.2 mise à jour.
- [x] `purgeLocal` aligné sur la spec (`clearLocal()` seul).
- [x] `initialize()` ne redéclare plus le SSE déjà posé par `loadCache()`.
- [x] `bun run check`, `bun run test` (1314 tests), `bun run check:cycles`
      verts.
- [x] Click-through humain (ticket 04) : reload après retrait serveur, départ
      volontaire, invitation owner/member, badge sur échec de lecture `teams`.
