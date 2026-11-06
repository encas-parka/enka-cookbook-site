# 01: Migration — relation `owners`, règles owner-only, suppression `createdBy`/`roles` (schéma seul)

Type: task

**Spec:** [`../spec.md`](../spec.md) §2, §3.1, §3.4.

**What to build:** une migration PocketBase ajoute `owners` (relation users),
bascule les règles sur les owners, puis supprime `createdBy` et `roles`.
**Aucun transfert de données** : les `owners` viennent exclusivement du pipeline
Appwrite → PB (ticket 01b). Les types générés sont régénérés.

**Blocked by:** —

**Status:** ready-for-agent

**Surfaces :** `pocketbase/pb_migrations/<timestamp>_teams_owners.js`,
`svelte-app/src/lib/types/pb-generated.ts`, `docs/pocketbase_collections.md`.

- [ ] `owners` ajouté (`RelationField` → `_pb_users_auth_`, `maxSelect: 999`,
      `cascadeDelete: false`).
- [ ] Règles cibles :
  - create : `@request.auth.id != "" && @request.body.owners ~ @request.auth.id && @request.body.members ~ @request.auth.id` ;
  - update : `@request.auth.id != "" && owners ~ @request.auth.id` ;
  - delete : `@request.auth.id != "" && owners ~ @request.auth.id` ;
  - list/view inchangées (`members ~ @request.auth.id`).
- [ ] `createdBy` et `roles` supprimés du schéma ; `TeamsRecord` régénéré sans
      ces champs, avec `owners`.
- [ ] En-tête de la migration : « `owners` provient exclusivement du pipeline
      Appwrite → PB ; cette migration ne lit ni `roles` ni `createdBy` et
      n'écrit aucune donnée ».
- [ ] Down migration : recrée `createdBy` (relation users, `maxSelect: 1`) et
      `roles` (JSON), restaure les anciennes règles. **Aucune donnée
      restaurée** (documenté : le retour complet est down schéma + rejeu du
      pipeline au commit précédent).
- [ ] Migrations historiques non éditées (append-only).
- [ ] `docs/pocketbase_collections.md` : règles `teams` owners, suppression de
      `createdBy`/`roles`, `isPublic` dormant, invariant `owners ⊆ members`.
- [ ] `cd svelte-app && bun run generate-types` après application.

**Risque :** appliquée sur une base non rejouée, les équipes restent sans owner
et deviennent non manageables (lock-out). Le rejeu du ticket 01b est la
reprise ; ne pas appliquer sur une base qui ne peut pas être rejouée.
