# 04: UI — gating owner, `isPublic` masqué, rôle d'invitation, départs

Type: task

**Spec:** [`../spec.md`](../spec.md) §4.6, §5.3.

**What to build:** l'UI reflète l'autorité `owners` : seul un owner voit les actions de gestion et d'invitation ; le sélecteur de rôle de `InviteMembersForm` est câblé jusqu'au payload ; les boutons « Quitter » passent par `leaveTeam` ; `isPublic` est commenté dans les formulaires.

**Blocked by:** 01, 03.

**Status:** ready-for-agent

**Surfaces :** `svelte-app/src/lib/components/teams/InviteMembersForm.svelte`, `TeamDetailModal.svelte`, `CreateTeamModal.svelte`, `TeamMembersList.svelte`, `TeamCard.svelte`, `TeamFormFields.svelte`.

- [ ] `InviteMembersForm` : le sélecteur de rôle (déjà owner-only) est **câblé** — `TeamDetailModal` et `CreateTeamModal` bindent `role` et le transmettent à `inviteTeamMember`.
- [ ] Un owner peut inviter en `member` ou `owner` ; un non-owner ne voit ni le sélecteur ni les actions d'invitation/gestion.
- [ ] `TeamCard.leaveTeam` et `TeamMembersList.leaveTeam` appellent `teamsStore.leaveTeam(teamId)`, plus `removeMember`.
- [ ] `isPublic` masqué dans `CreateTeamModal`, `TeamDetailModal` et `TeamFormFields` ; plus envoyé dans les payloads.
- [ ] Les badges/actions owner (`TeamCard`, `TeamDetailModal`, `TeamMembersList`, `ManageMemberModal`) restent corrects via `member.roles` dérivé.
- [ ] Tests composants : gating owner/non-owner, sélecteur de rôle, départs, `isPublic` absent.
- [ ] Hors périmètre : bouton « Renvoyer l'invitation » (no-op pour un membre existant), `location`/`region`, réactivation du bouton de suppression d'équipe.
