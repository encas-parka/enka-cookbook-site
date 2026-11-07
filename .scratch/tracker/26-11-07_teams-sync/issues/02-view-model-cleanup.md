# 02: Nettoyage du modèle de vue `teams`

Type: task

**Spec:** [`../spec.md`](../spec.md) §3, §5.1.

**What to build:** la vue dérivée perd les champs morts ou redondants :
`joinedAt`, `confirmed`, `total`, `prefs` (aplati en `description`/`city`),
`location`/`region`, bouton « Renvoyer l'invitation ». `TeamPrefs` devient
`{ description?, city? }`.

**Blocked by:** 01.

**Status:** ready-for-agent

**Surfaces :** `svelte-app/src/lib/types/aw_native_team.d.ts`,
`svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts` (mapper + `TeamPrefs`),
`svelte-app/src/lib/components/teams/*`,
`svelte-app/src/lib/components/dashboard/TeamSummaryCard.svelte`,
`svelte-app/src/lib/components/dashboard/TeamDashboardCard.svelte`,
tests et fixtures associés.

- [ ] `EnrichedNativeTeam` : membres `{ id, userId, name, userEmail, roles }` ;
      `description` et `city` à la racine ; plus de `prefs`, `total`,
      `joinedAt`, `confirmed`.
- [ ] `TeamPrefs` = `{ description?, city? }` (store + type) ; plus de
      `location`/`region`/`isPublic`.
- [ ] `TeamMembersList` : retirer le filtre `confirmed`, la ligne « Membre
      depuis » et `resendInvite`.
- [ ] `TeamCard` : retirer les filtres/compteurs `confirmed` ; `isUserMember`
      ne dépend plus de `confirmed`.
- [ ] `TeamSummaryCard` : utiliser `team.members.length` au lieu de `total`.
- [ ] `TeamDashboardCard` : utiliser `team.city` (plus de fallback
      `location`/`region`).
- [ ] `TeamDetailModal`/`CreateTeamModal`/`TeamFormFields` : retirer
      `location`/`region` de l'état, des props et des payloads ; `isPublic`
      reste absent.
- [ ] Tests composants/fixtures/store mis à jour ; `rg` ne remonte plus ces
      champs dans `svelte-app/src` (hors historique/types PB).
- [ ] `bun run check` et tests ciblés verts.

**Risque :** le retrait de `prefs` touche plusieurs composants ; vérifier que
`description`/`city` restent alimentés par le pipeline (import `prefs` aplati).
