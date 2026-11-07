# 01: Moteur — `teams` participant de `createSyncCollection`

Type: task

**Spec:** [`../spec.md`](../spec.md) §2.1-§2.6, §5.1-§5.3.

**What to build:** `teams` passe de la sync manuelle à un participant ordinaire
du moteur : table Dexie brute `db.teams` (record + `expand`), collection
`createSyncCollection` avec `sessionCursor` et `reconcile`, vue dérivée
`bridgeToMap` + `$derived`, SSE `teams/*` = `revalidate` (delete local),
écritures via la collection, `LOCAL_TABLES` complété. La forme
`EnrichedNativeTeam` reste **inchangée** dans ce ticket (le nettoyage de vue
est le ticket 02).

**Blocked by:** —

**Status:** ready-for-agent

**Surfaces :** `svelte-app/src/lib/db-sync/aw-db.ts`,
`svelte-app/src/lib/db-sync/pb-collection.ts` (`LOCAL_TABLES`),
`svelte-app/src/lib/db-sync/registry.ts` (commentaire),
`svelte-app/src/lib/db-sync/__tests__/architecture.test.ts`,
`svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts`,
`svelte-app/src/lib/stores/__tests__/native-teams-store-*.test.ts`,
`svelte-app/src/lib/stores/__tests__/harness/fixtures.ts`.

- [ ] Dexie v12 : `teams: "id, updated"`, suppression de `nativeTeams` ;
      `TeamsRow = TeamsRecord & { expand?: { members?: UsersRecord[] } }`.
- [ ] `createSyncCollection<TeamsRow>(pb, db.teams, "teams", { sessionCursor:
      true })` ; fetch options `{ filter: members ~ userId, expand: "members" }`.
- [ ] `syncInitial` = `revalidate(opts, true)` ; `syncRevalidate` =
      `revalidate(opts)` ; `resetCursorAndSync` = `resetCursor()` +
      `revalidate(opts)` ; `purgeLocal` = `clearLocal()` ; `loadCache` =
      `setupRealtime()` (aucune lecture Dexie manuelle).
- [ ] Bridge `bridgeToMap<TeamsRow>(() => db.teams.toArray())` + `$derived`
      vers la vue enrichie actuelle (`enrichTeamFromPB` réutilisé) ; `teams`,
      `getTeamById`, `myTeams`, `teamNames`, `getTeamMemberNames`,
      `isUserInAnyTeam`, `count`, `loading`, `error`, `syncFailed` conservés.
- [ ] SSE : conserver la déclaration `key: teams`, `topic: teams/*` ; handler
      = delete → `db.teams.delete(id)` puis `revalidate(opts)` ; create/update
      → `revalidate(opts)`. Ne pas appeler `collection.subscribe()`.
- [ ] Écritures : `createWithIntent` + `revalidate(opts, true)` ; `update` +
      `revalidate(opts, true)` ; `remove` ; `removeMember`/`updateMemberRole`
      depuis la row brute locale, `merge: false`, puis full ; `leaveTeam` =
      route + `db.teams.delete(id)` + `resetCursorAndSync()` best-effort ;
      `fetchTeam` = `revalidate(opts, true)` + lookup (aucun `getOne`).
- [ ] Suppression de `#loadTeams`, `#revalidateChain`, `#identityGeneration`
      et de la purge de fantômes manuelle ; `destroy`/`softReset` alignés sur
      le pattern `TeamdocsStore` (le bridge reste vivant hors `destroy`).
- [ ] `LOCAL_TABLES.teams = db.teams` ; commentaire d'exception de
      `registry.ts` retiré ; `teams` ajouté à `EXPECTED_COLLECTIONS` et retiré
      du doublon de `EXPECTED_PARTICIPANTS`.
- [ ] Tests : adapter ghost/realtime/owners ; ajouter table brute + vue,
      delta sans full, suppression serveur purgée par full/reconcile, delete
      SSE local, garde d'identité, observation `transport-failure`/`ok`.
- [ ] `bun run check`, `bun run test`, `bun run check:cycles` verts.

**Risque :** le cycle de vie du bridge en test (`destroy` désabonne le
liveQuery ; utiliser `softReset`/`clearLocal` pour l'isolation) et la
conservation exacte du contrat `EnrichedNativeTeam` jusqu'au ticket 02.
