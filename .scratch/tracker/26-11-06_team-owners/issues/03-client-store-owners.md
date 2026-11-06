# 03: Client — payloads `owners`, dérivation des rôles, `leaveTeam`

Type: task

**Spec:** [`../spec.md`](../spec.md) §5.1-§5.2.

**What to build:** `NativeTeamsStore` écrit `members` + `owners` (plus de `createdBy`/`roles`/`isPublic`), dérive `member.roles` depuis `owners`, gère les départs par la route `leave-team`, et transmet le rôle d'invitation à `invite-to-team`. Le contrat `EnrichedNativeTeam.members[].roles` reste inchangé pour l'UI.

**Blocked by:** 01, 01b + rejeu dev.

**Status:** ready-for-agent

**Surfaces :** `svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts`, `svelte-app/src/lib/types/aw_native_team.d.ts`, `svelte-app/src/lib/types/pb-generated.ts`, tests du store.

- [ ] `createTeam` envoie `{ name, members: [userId], owners: [userId], description, city }` ; plus de `createdBy`, `roles`, `isPublic`.
- [ ] `enrichTeamFromPB` dérive `roles` depuis `owners` : `owners.has(user.id) ? ["owner"] : ["member"]`.
- [ ] `removeMember(teamId, userId)` met à jour `members` et, si nécessaire, `owners` ; garde client du dernier owner pour le message.
- [ ] `updateMemberRole(teamId, userId, role)` met à jour `owners` (ajout/retrait) ; garde client du dernier owner.
- [ ] `leaveTeam(teamId)` appelle `POST /api/enka/leave-team`, puis rafraîchit/revalide l'état.
- [ ] `inviteTeamMember` accepte `targets: { userIds?, emails?, role? }` et transmet `role` (`"member"` par défaut).
- [ ] `TeamPrefs` ne contient plus `isPublic` (et `location`/`region` restent hors périmètre de ce ticket).
- [ ] Tests unitaires : payload create, dérivation owner/member, remove/update owners, leave, rôle d'invitation.
- [ ] `bun run check` depuis `svelte-app/`.
