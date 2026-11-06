# 01b: Pipeline Appwrite → PB — `owners`, `prefs`, invariants et rejeu dev

Type: task

**Spec:** [`../spec.md`](../spec.md) §3.2, §3.3, §6.3.

**What to build:** le pipeline Appwrite → PB émet `owners` depuis les
memberships, aplatit `prefs`, ne produit plus `roles`, et `validate-migration`
contrôle les invariants owners. Après le ticket 01, le rejeu dev
(cleanup + transforms + import + validate) est exécuté et les mots de passe dev
sont restaurés.

**Blocked by:** 01 (pour le rejeu et l'import). La partie transform est
indépendante du schéma et peut être écrite en premier.

**Status:** ready-for-agent

**Surfaces :** `scripts_dev/2-transform-data.ts`, `scripts_dev/3-import-pb.ts`,
`scripts_dev/validate-migration.ts`, `scripts_dev/doc_migrationPb.md`,
`scripts_dev/reset-dev-passwords.ts` (nouveau).

- [ ] `2-transform-data.ts` : `owners: string[]` (refIds) construit dans la même
      boucle que `members`, depuis `_memberships[].roles` contenant `"owner"` ;
      `owners ⊆ members` par construction ; plus de clé `roles` dans
      `pb-import/teams.json`.
- [ ] `2-transform-data.ts` : équipes orphelines / sans membership →
      `owners: null` ; `warn` catégorie `teams.ownerless` si une équipe non vide
      n'a aucun owner après filtrage `userMap`.
- [ ] `2-transform-data.ts` : `prefs` aplati → `description`, `city` ;
      `isPublic` importé (dormant, aucune règle) ; `location` abandonné.
- [ ] `3-import-pb.ts` : `RELATION_FIELDS.teams = { members: "multi",
      owners: "multi" }` ; suppression du bloc de remap des clés `teams.roles`.
- [ ] `validate-migration.ts` : remplace `structural.teams.roles` par
      `structural.teams.owners` — `owners ⊆ members` ; équipe avec membres ⇒
      au moins un owner ; ownerless listées nominativement. Ajoute
      `owners: "multi"` dans `RELATION_FIELDS` et `owners: "users"` dans
      `inferTargetCollection`.
- [ ] `scripts_dev/reset-dev-passwords.ts` : superuser via `.env.local` ;
      remet `REDACTED-DEV-PASSWORD` sur `dev-qaldek@example.org`, `dev-ghalb@example.org` et
      `dev-marionael@example.org` ; `PB_URL_OVERRIDE` supporté ; `--dry-run` ;
      users retrouvés par email (ids déterministes mais records recréés à chaque
      import). Jamais appelé par `migrate.ts` (dev uniquement).
- [ ] `doc_migrationPb.md` : teams (`members` + `owners`), `prefs`, invariants
      de validation, remise des mots de passe dev.
- [ ] Vérification transform : lancer `2-transform-data.ts`, inspecter
      `pb-import/teams.json` — 8 équipes, aucune clé `roles`, `owners` présents,
      `owners ⊆ members`, `admins` sans owner.
- [ ] Après 01 : rejeu dev (`migrate.ts`, ou cleanup + transforms + import),
      `validate-migration` vert, mots de passe dev fonctionnels.
- [ ] `rg` : le pipeline n'émet plus `roles` ni `createdBy` pour `teams`.

**Note :** au cutover, le même pipeline tourne avec un export Appwrite frais
(`1-export-appwrite.ts`). Une régression ici est bloquante : le transform est
la seule source des `owners`.
