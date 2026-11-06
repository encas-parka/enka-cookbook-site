# 05: Validation — hooks/API, dry-run migration, click-through, doc

Type: task

**Spec:** [`../spec.md`](../spec.md) §6, §7.

**What to build:** la preuve que l'autorisation `owners` tient de bout en bout : matrice hooks/API avec deux comptes, rejeu complet du pipeline (export frais → transforms → import → validate), click-through deux navigateurs, et documentation à jour.

**Blocked by:** 01, 01b, 02, 03, 04.

**Status:** ready-for-human

**Surfaces :** tests de hooks/API, `docs/pocketbase_collections.md`, `docs/svelte-app.md`, rapport de click-through dans ce dossier.

- [ ] Matrice API deux comptes :
  - non-owner update/delete → 403 ;
  - owner update/delete → 200 ;
  - non-owner invite → 403 ;
  - owner invite member → 200, ajout dans `members` ;
  - owner invite owner → 200, ajout dans `owners` + `members` ;
  - `owners` hors `members` → refus ;
  - dernier owner rétrogradé/retiré → refus.
- [ ] `leave-team` : membre → 200 et `team_left` reçu ; dernier owner → 400 ; non-membre → 403/404.
- [ ] Rejeu complet du pipeline (export frais → transforms → import →
      `validate-migration`) vert : `owners ⊆ members`, aucune équipe non vide
      ownerless hors `admins`.
- [ ] Après rejeu : mots de passe dev restaurés (`REDACTED-DEV-PASSWORD`), comptes
      click-through fonctionnels.
- [ ] Click-through deux navigateurs/comptes :
  - owner promeut, rétrograde, retire, invite member/owner ;
  - non-owner ne voit pas les actions et est refusé via l'API ;
  - membre quitte l'équipe, elle disparaît après resync ;
  - dernier owner ne peut pas quitter ;
  - `isPublic` n'apparaît plus.
- [ ] Docs : règles `teams`, suppression `createdBy`/`roles`, invitation owner-only avec rôle, `isPublic` dormant, invariants.
- [ ] `bun run check`, suite complète et click-through verts.
