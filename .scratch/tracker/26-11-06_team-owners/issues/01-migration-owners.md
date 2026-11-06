# 01: Migration — relation `owners`, backfill strict, règles owner-only, suppression `createdBy`/`roles`

Type: task

**Spec:** [`../spec.md`](../spec.md) §2, §3.

**What to build:** une migration PocketBase ajoute `owners` (relation users), backfille les owners depuis `roles.owner` et `createdBy` (si membre), liste nominativement les équipes ownerless, bascule les règles sur les owners, puis supprime `createdBy` et `roles`. Les types générés sont régénérés. Aucune attribution automatique aux membres.

**Blocked by:** —

**Status:** ready-for-human

**Surfaces :** `pocketbase/pb_migrations/<timestamp>_teams_owners.js`, `svelte-app/src/lib/types/pb-generated.ts`, `docs/pocketbase_collections.md`.

- [ ] `owners` ajouté (`RelationField` → `_pb_users_auth_`, `maxSelect: 999`, `cascadeDelete: false`).
- [ ] Backfill : owners = `roles[userId] === "owner"` + `createdBy` s'il est non vide et présent dans `members` ; résultat filtré sur `members` (`owners ⊆ members`).
- [ ] Aucune attribution automatique aux membres : une équipe sans owner est **listée nominativement** (log/rapport de migration) et reprise manuellement, ou couverte par une clause temporaire datée avant activation des règles owner-only.
- [ ] Règles cibles :
  - create : `@request.auth.id != "" && @request.body.owners ~ @request.auth.id && @request.body.members ~ @request.auth.id` ;
  - update : `@request.auth.id != "" && owners ~ @request.auth.id` ;
  - delete : `@request.auth.id != "" && owners ~ @request.auth.id` ;
  - list/view inchangées (`members ~ @request.auth.id`).
- [ ] `createdBy` et `roles` supprimés du schéma ; `TeamsRecord` régénéré sans ces champs, avec `owners`.
- [ ] Down migration : recrée `createdBy` (premier owner) et `roles` (owners → `"owner"`, membres → `"member"`), restaure les anciennes règles ; perte d'attribution documentée.
- [ ] Dry-run sur une **copie** de `pb_data`, backup pris, comptages et `owners ⊆ members` vérifiés, migrations historiques non éditées.

**Risque :** migration destructive et lock-out possible si l'audit ownerless est ignoré. Ne pas appliquer sans dry-run ni reprise des équipes listées.
