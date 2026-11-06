# 02: Serveur — invariants `owners`, route `leave-team`, invitation owner-only avec rôle

Type: task

**Spec:** [`../spec.md`](../spec.md) §4.2-§4.5.

**What to build:** les hooks PocketBase garantissent `owners ⊆ members` et le dernier owner ; une route `POST /api/enka/leave-team` permet à un membre de partir ; `invite-to-team` devient owner-only et accepte `role: "owner" | "member"`, l'owner pouvant poser l'invité comme owner.

**Blocked by:** 01, 01b + rejeu dev.

**Status:** ready-for-agent

**Surfaces :** `pocketbase/pb_hooks/invite-to-team.pb.js`, nouveau hook `pocketbase/pb_hooks/leave-team.pb.js`, garde d'update de `teams` (`onRecordUpdateRequest`), `teams-resync-events.pb.js` (vérifier `team_left`).

- [ ] `owners ⊆ members` garanti sur create/update (hook ou route) ; un owner hors `members` est refusé.
- [ ] Le dernier owner ne peut être ni rétrogradé, ni retiré, ni quitter l'équipe sans transfert.
- [ ] Un non-owner ne peut ni modifier/supprimer l'équipe, ni inviter.
- [ ] `invite-to-team` body `{ teamId, userIds?, emails?, role? }` :
  - owner-only ;
  - `role: "owner"` → ajout dans `owners` **et** `members` ;
  - `role: "member"` (défaut) → ajout dans `members` ;
  - email sans compte → invitation member par défaut, pas d'owner avant création du compte.
- [ ] `leave-team` : auth requise, `auth.id ∈ members` ; dernier owner → 400 avec message ; retrait de `owners` puis `members` ; `$app.save`.
- [ ] `teams-resync-events.pb.js` émet `team_left` au retrait (vérifié, pas de nouveau canal).
- [ ] JSVM ES5 (`var`, pas d'arrow), `getString` + `JSON.parse` pour les champs JSON, `~` pour les relations.
- [ ] Tests curl avec deux comptes dev : owner/non-owner, invite member/owner, leave, dernier owner, owner hors members.
