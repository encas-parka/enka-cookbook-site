# 03: Renommage `NativeTeamsStore` → `TeamsStore`

Type: task

**Spec:** [`../spec.md`](../spec.md) §4.

**What to build:** renommer le store (fichier, classe, singleton) et mettre à
jour tous les imports. Aucune migration de données, aucun changement de contrat
de vue. Les types `EnrichedNativeTeam`, `NativeTeamMember`, `TeamPrefs` et le
fichier `aw_native_team.d.ts` sont conservés.

**Blocked by:** 01, 02.

**Status:** ready-for-agent

**Surfaces :** `svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts` →
`TeamsStore.svelte.ts`, `svelte-app/src/lib/stores/register-sync-stores.ts`,
`svelte-app/src/lib/utils/storesReload.ts`,
`svelte-app/src/lib/stores/GlobalState.svelte.ts`, composants/routes/tests
important le store, `svelte-app/scripts/cycles-baseline.json`.

- [ ] Fichier renommé `TeamsStore.svelte.ts` ; classe `TeamsStore` ; singleton
      `teamsStore`.
- [ ] Imports mis à jour (~40 fichiers) ; `rg` ne remonte plus
      `NativeTeamsStore`/`nativeTeamsStore` dans `svelte-app/src` (hors
      historique de docs).
- [ ] `cycles-baseline.json` : chemin `lib/stores/TeamsStore.svelte.ts`.
- [ ] `bun run check`, tests et `bun run check:cycles` verts.
- [ ] Aucun changement de comportement ni de forme de données.

**Risque :** cycle d'imports — ne pas réordonner `register-sync-stores.ts` ;
`check:cycles` est la preuve.
