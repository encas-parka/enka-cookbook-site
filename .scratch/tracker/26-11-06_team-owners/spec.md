# Spec — Autorisation des équipes : `owners` serveur, suppression de `createdBy` et `roles`

> Effort `26-11-06_team-owners` — né de la revue du correctif invitations (lot A)
> et de la préparation du refactor sync `teams` (plan C). Décisions actées avec
> le mainteneur le 06-11 : `owners` relation serveur, `owners ⊆ members`,
> suppression de `createdBy` et du JSON `roles`, `isPublic` commenté côté UI,
> et **rejeu complet du pipeline Appwrite → PB** (aucun backfill de données dans
> la migration de schéma). Ancres vérifiées sur l'arbre au 06-11.
> Prêt pour `/to-spec` → `/to-tickets`.

---

## 0. Destination

Une autorisation d'équipe **portée par le serveur** : `owners` est une relation
visible par les règles PocketBase, `members` reste le grant de visibilité, et
les rôles ne sont plus un JSON invisible. À la sortie :

- un non-owner ne peut ni modifier ni supprimer une équipe ;
- un membre peut quitter l'équipe sans droit d'admin ;
- `owners ⊆ members` et le dernier owner sont garantis côté serveur ;
- `createdBy` et `roles` ont disparu du schéma, du client et des types ;
- `isPublic` est commenté dans l'UI, le champ reste dormant en base ;
- les `owners` de production proviennent exclusivement du pipeline
  Appwrite → PB (rejeu) ; la migration de schéma ne transfère aucune donnée.

---

## 1. État actuel — constats avec ancres

### 1.1 Règles live de `teams`

| Règle | Valeur |
| --- | --- |
| `listRule` | `@request.auth.id != "" && members ~ @request.auth.id` |
| `viewRule` | idem `listRule` |
| `updateRule` | idem `listRule` |
| `createRule` | `@request.auth.id != "" && @request.body.createdBy = @request.auth.id` |
| `deleteRule` | `@request.auth.id != "" && (createdBy = @request.auth.id \|\| (createdBy = "" && members ~ @request.auth.id))` |

Sources : snapshot `pocketbase/pb_migrations/1791277647_collections_snapshot.js`
(list/view/update), `1791278800_rules_api_hardening.js` (delete),
`1791304200_create_identity_guards.js` (create). Vérifié dans `_collections` au
06-11.

### 1.2 Le trou d'autorisation

- `updateRule = members ~ auth` : **n'importe quel membre** peut modifier
  `members`, `roles`, et même `createdBy`. Aucun hook d'update ne garde
  `createdBy`.
- Un membre peut donc faire `update { createdBy: monId }`, puis `delete` : la
  règle de delete est contournable en deux appels.
- Les rôles `roles` sont **invisibles pour les règles PB**. Tout le contrôle
  « owner » est côté UI :
  - `GlobalState.isTeamOwner` / `hasTeamRole` (`GlobalState.svelte.ts`) ;
  - `TeamDetailModal.isOwner` (`canEdit = isOwner`) ;
  - `TeamMembersList.canManageMembers` ;
  - `ManageMemberModal` (garde « dernier owner » côté UI) ;
  - `InviteMembersForm.isOwner`.
- `invite-to-team.pb.js` vérifie seulement `members`, pas `owners` : un simple
  membre peut inviter.

### 1.3 `roles` : un rôle purement client

- Map JSON `{ userId: "owner" | "member" }`, backfillée pour les 8 équipes
  legacy (`1791500000_teams_roles_and_materiel_delete_rules.js`,
  `1791600000_teams_roles_backfill_reapply.js`).
- Écrite par `NativeTeamsStore.createTeam` (`roles: { [userId]: "owner" }`),
  `invite-to-team.pb.js` (`roles[userId] = "member"`), `removeMember`,
  `updateMemberRole`.
- Lue par `enrichTeamFromPB` (`roles[user.id] ? [roles[user.id]] : ["member"]`).
- Aucune règle API ne l'utilise.

### 1.4 `createdBy` : attribution et autorité de delete

- Alimenté par `createTeam` pour les nouvelles équipes ; vide sur les équipes
  legacy.
- Porte la règle de delete (avec la clause grand-père `createdBy = ""`).
- Présent dans `TeamsRecord` généré (`createdBy?: RecordIdString`).
- `enrichTeamFromPB` calcule `createdBy` mais ne le retourne pas : variable
  morte, résidu de l'adaptateur Appwrite.

### 1.5 Ancres

| Sujet | Ancre |
| --- | --- |
| Store | `svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts` — `enrichTeamFromPB`, `createTeam`, `removeMember`, `updateMemberRole` |
| Rôles UI | `GlobalState.svelte.ts` (`isTeamOwner`, `hasTeamRole`), `TeamDetailModal.svelte`, `TeamMembersList.svelte`, `ManageMemberModal.svelte`, `TeamCard.svelte`, `InviteMembersForm.svelte` |
| Invitation | `pocketbase/pb_hooks/invite-to-team.pb.js` |
| Resync | `pocketbase/pb_hooks/teams-resync-events.pb.js` (diff `members` → `team_joined` / `team_left` / `team_updated`) |
| Cascade | `pocketbase/pb_hooks/cascade-delete-teams.pb.js` |
| Types | `svelte-app/src/lib/types/pb-generated.ts` (`TeamsRecord`), `aw_native_team.d.ts` |
| Doc | `docs/pocketbase_collections.md` § teams, § invitation RSVP, § points surprenants |

---

## 2. Modèle cible

### 2.1 Schéma

```text
teams
  name, description, city, isPublic (dormant)
  members  relation users (multi, maxSelect 999)  ← grant de visibilité
  owners   relation users (multi, maxSelect 999)  ← autorité serveur
  created, updated
  // roles supprimé
  // createdBy supprimé
```

### 2.2 Invariants

1. **`owners ⊆ members`** : un owner est toujours membre. `members` reste la
   relation utilisée par les règles `events`, `materiel`, `teamdocs`, etc.
2. **Au moins un owner** pour toute équipe non vide, à l'issue de l'import
   (pipeline Appwrite → PB, §3.2-§3.3). Une équipe sans membre peut avoir
   `owners = []` (équipe orpheline, à documenter).
3. **Dernier owner** : impossible à rétrograder, retirer ou laisser partir sans
   avoir désigné un autre owner. Garde serveur, pas seulement UI.
4. **Autorité** : seuls les owners peuvent modifier/supprimer l'équipe, gérer
   les membres et inviter (décision à confirmer, §8).
5. **Sortie** : un membre non-owner peut quitter l'équipe via une route dédiée.
6. **Source unique des rôles** : `owners` est la seule source ; le client dérive
   `roles` pour l'UI (`owner` / `member`).

### 2.3 Règles API cibles

| Règle | Valeur |
| --- | --- |
| `listRule` / `viewRule` | inchangées : `@request.auth.id != "" && members ~ @request.auth.id` |
| `createRule` | `@request.auth.id != "" && @request.body.owners ~ @request.auth.id && @request.body.members ~ @request.auth.id` |
| `updateRule` | `@request.auth.id != "" && owners ~ @request.auth.id` |
| `deleteRule` | `@request.auth.id != "" && owners ~ @request.auth.id` |

`updateRule` owner-only bloque aussi la sortie volontaire d'un membre : c'est
la route `leave-team` (§4.3) qui la porte, avec vérification serveur.

### 2.4 Vue

```mermaid
flowchart LR
  U["Utilisateur authentifié"] -->|"list/view"| T["teams<br/>members ~ auth"]
  U -->|"update/delete"| O["owners ~ auth"]
  U -->|"POST /api/enka/leave-team"| L["Route serveur<br/>auth ∈ members<br/>pas dernier owner"]
  L --> T
  C["createTeam"] -->|"members + owners = [auth]"| CR["createRule<br/>owners ~ auth<br/>members ~ auth"]
  CR --> T
```

---

## 3. Migration de schéma et données

Deux mécanismes distincts, à ne pas confondre :

- `pocketbase/pb_migrations/<timestamp>_teams_owners.js` — **schéma et règles
  uniquement**, aucun transfert de données ;
- `scripts_dev/` — **pipeline Appwrite → PB**, seule source des `owners`
  (dev rejoué et production vierge).

### 3.1 Migration de schéma (aucun transfert)

1. Ajouter `owners` (RelationField → `_pb_users_auth_`, `maxSelect: 999`,
   `cascadeDelete: false`).
2. Mettre à jour les règles (§2.3).
3. Supprimer les champs `createdBy` et `roles` de la collection.
4. Régénérer `svelte-app/src/lib/types/pb-generated.ts`
   (`cd svelte-app && bun run generate-types`).

La migration ne lit ni `roles` ni `createdBy` et n'écrit aucune donnée. Sur une
base neuve (production), elle s'applique à des tables vides. Sur la base de dev,
elle laisse les équipes sans owner : le rejeu (§3.3) est la reprise, pas un
backfill. Le commentaire d'en-tête de la migration doit le dire explicitement.

### 3.2 Pipeline Appwrite → PB — seule source des `owners`

`2-transform-data.ts` produit `owners` depuis `_memberships[].roles` :

- `members` : tous les userIds mappés (inchangé) ;
- `owners` : ceux dont `roles` contient `"owner"` ;
- `owners ⊆ members` par construction (même boucle, même filtre `userMap`) ;
- équipes orphelines / sans membership : `owners: null` ;
- plus de clé `roles` dans `pb-import/teams.json` ;
- `prefs` aplati : `description`, `city` ; `isPublic` importé (dormant, aucune
  règle) ; `location` abandonné (pas de champ PB).

`3-import-pb.ts` : `RELATION_FIELDS.teams.owners = "multi"`, suppression du
remap des clés `roles` (devenu mort).

`validate-migration.ts` : `checkStructuralInvariants` remplace
`structural.teams.roles` par `structural.teams.owners` — `owners ⊆ members`,
équipe avec membres ⇒ au moins un owner, ownerless listées nominativement ;
ajout de `owners: "multi"` dans `RELATION_FIELDS` et `owners: "users"` dans
`inferTargetCollection`.

### 3.3 Rejeu et reprise des bases

- **Dev** : après 01 + 01b, rejouer `migrate.ts` (cleanup `--target=all` →
  transforms → import) puis `validate-migration`. Remettre les mots de passe
  dev à `REDACTED-DEV-PASSWORD` (users recréés avec un mot de passe aléatoire par le
  transform) : `dev-qaldek@example.org`, `dev-ghalb@example.org`,
  `dev-marionael@example.org`. C'est le point de départ des tickets 02-04.
- **Production** : même pipeline, avec un export Appwrite **frais**
  (`1-export-appwrite.ts`) au cutover.
- Aucune reprise manuelle d'équipe ownerless : l'audit est un verdict d'import.
  Seule `admins` (aucun membership) est attendue ownerless.
- Données locales de dev perdues (`Q-click`, events de test, modifications
  locales des records importés) : base jetable, acté.

### 3.4 Down migration

- Recréer `createdBy` (relation users, maxSelect 1) et `roles` (JSON).
- Restaurer les anciennes règles.
- **Ne restaure aucune donnée** : les valeurs viennent du pipeline. Retour
  complet = down schéma + rejeu du pipeline au commit précédent.

### 3.5 Vérifications avant application

- règles actives après migration (`_collections`) ;
- génération de types OK ;
- rejeu dev complet + `validate-migration` vert ;
- `owners ⊆ members` et aucune équipe non vide ownerless hors `admins`.

### 3.6 Ordre de déploiement

01 et 01b dans la même livraison, **avant le rejeu**. Client et serveur dans la
même release : après suppression des champs, l'ancien client envoie
`createdBy`/`roles` sans `owners` — la règle de create répond 403 et les
écritures de rôle sont des no-ops jusqu'au ticket 03. Prévoir un
reload/redeploy atomique. Le cache local `nativeTeams` est jetable : aucune
migration de données client.

---

## 4. Comportement serveur

### 4.1 Création

- `NativeTeamsStore.createTeam` envoie `members: [userId]`,
  `owners: [userId]` ; plus de `createdBy`, plus de `roles`.
- `createRule` exige que l'auth soit dans `owners` et `members`.
- Un hook de création vérifie `owners ⊆ members` (trivial ici) et refuse
  `owners` vide.

### 4.2 Mise à jour et gestion des membres

- `updateTeam` (nom, description, city) : owner-only via la règle.
- `removeMember(teamId, userId)` : owner-only. Lire la row, retirer l'userId de
  `members` et, s'il y est, de `owners`. Refuser si c'est le dernier owner.
- `updateMemberRole(teamId, userId, role)` : owner-only. Ajouter/retirer
  l'userId de `owners` ; refuser de retirer le dernier owner.
- Hook `onRecordUpdateRequest` (ou routes dédiées) pour garantir :
  - `owners ⊆ members` ;
  - dernier owner non retiré ;
  - un non-owner ne peut pas modifier `owners`/`members` (déjà couvert par la
    règle, mais le hook protège les écritures internes et les routes).
- `invite-to-team` : **owner-only**. Le body accepte `role: "owner" | "member"`
  (défaut `"member"`). Un owner peut donc inviter et poser l'invité comme
  owner : l'userId est alors ajouté à `owners` **et** `members`. Pour un email
  sans compte, le rôle ne peut pas être appliqué avant la création du compte ;
  l'email d'invitation reste member par défaut.

### 4.3 Route `leave-team`

`POST /api/enka/leave-team`, body `{ teamId }` :

1. auth requise ;
2. trouver l'équipe ; si `auth.id ∉ members` → 403/404 ;
3. si `auth.id ∈ owners` et `owners.length === 1` → 400 « désignez un autre
   owner avant de quitter » ;
4. retirer `auth.id` de `owners` puis de `members` ;
5. `$app.save(team)`.

Effet temps réel : `teams-resync-events.pb.js` détecte le retrait et envoie
`team_left` au topic `user_<id>` ; `GlobalState` reset les curseurs et resync
les collections concernées. Le client ne peut plus lire l'équipe (view rule),
donc la purge locale par `reconcile` fait le reste.

### 4.4 Suppression

- `deleteRule = owners ~ auth`.
- `cascade-delete-teams.pb.js` inchangé (materiel, teamdocs, share_links,
  materiel_loan, events.teams).
- Le bouton de suppression de `TeamDetailModal` est actuellement commenté :
  le laisser ainsi ou le réactiver pour les owners (hors périmètre minimal).

### 4.5 Realtime

- `teams-resync-events.pb.js` continue de diffuser `team_joined` / `team_left`
  sur changement de `members`.
- Un changement d'`owners` sans changement de `members` déclenche l'événement
  SSE `teams/*` (view rule `members ~ auth`) ; le client devra revalider pour
  voir le nouveau rôle (plan C : `revalidate()` post-SSE).
- Pas de nouveau message custom nécessaire.

### 4.6 `isPublic`

- Champ conservé en base, **commenté dans l'UI** (`CreateTeamModal`,
  `TeamDetailModal`, `TeamFormFields`) en attendant la feature.
- Le client cesse de l'envoyer (`createTeam`/`updateTeam`) ; la vue peut
  l'ignorer.
- Aucune règle ne l'utilise (constat existant de
  `docs/pocketbase_collections.md`).

---

## 5. Client

### 5.1 Store

- `createTeam` : payload `{ name, members: [userId], owners: [userId],
  description, city }` ; plus de `createdBy`, `roles`, `isPublic`.
- `inviteTeamMember` : `targets` gagne `role?: "owner" | "member"` (défaut
  `"member"`), transmis à la route.
- `removeMember` : mettre à jour `members` et `owners`.
- `updateMemberRole` : mettre à jour `owners`.
- Ajouter `leaveTeam(teamId)` → `POST /api/enka/leave-team`.
- `enrichTeamFromPB` : dériver `roles` depuis `owners` :
  ```ts
  const owners = new Set(raw.owners ?? []);
  // ...
  roles: owners.has(user.id) ? ["owner"] : ["member"],
  ```
  Le contrat `EnrichedNativeTeam.members[].roles` reste inchangé pour les
  composants et les guards.
- `TeamPrefs` : retirer `isPublic` (et, dans le lot de nettoyage de vue,
  `location`/`region`).

### 5.2 Types

- Régénérer `pb-generated.ts` : `TeamsRecord` perd `createdBy` et `roles`,
  gagne `owners?: RecordIdString[]`.
- `aw_native_team.d.ts` : pas de changement de forme pour l'UI ; `roles` reste
  dérivé.
- `TeamPrefs` : `{ description?, city? }` (isPublic retiré de l'UI/payload).

### 5.3 UI

- `GlobalState.isTeamOwner` / `hasTeamRole` : inchangés (lisent `member.roles`
  dérivé).
- `TeamDetailModal`, `TeamMembersList`, `ManageMemberModal`, `TeamCard` :
  inchangés sur la lecture des rôles ; vérifier que la dérivation donne les
  mêmes résultats.
- `TeamCard.leaveTeam` et `TeamMembersList.leaveTeam` : appeler
  `teamsStore.leaveTeam(teamId)` au lieu de `removeMember`.
- `InviteMembersForm` : le sélecteur de rôle est **conservé et câblé** : un
  owner peut inviter en `member` ou `owner`. `CreateTeamModal` (invitations
  post-création) reste en `member` par défaut.
- `CreateTeamModal` / `TeamDetailModal` / `TeamFormFields` : masquer
  `isPublic` ; retirer `location`/`region` si le lot de nettoyage de vue est
  inclus.
- Bouton « Renvoyer l'invitation » : no-op pour un membre déjà présent
  (`already_member`) ; le retirer avec `confirmed` dans le lot de nettoyage de
  vue, ou implémenter de vraies invitations en attente (`team_members`).

### 5.4 Docs

- `docs/pocketbase_collections.md` :
  - table des règles `teams` (owners) ;
  - suppression de `createdBy` et `roles` ;
  - flux d'invitation : owner-only si acté ;
  - `isPublic` dormant ;
  - invariants `owners ⊆ members` / dernier owner.
- `docs/svelte-app.md` si le contrat `EnrichedNativeTeam.roles` change de
  source (dérivé de `owners`).
- `AGENTS.md` : pas de changement structurel.

---

## 6. Tests

### 6.1 Unitaires / composants

- Dérivation `roles` depuis `owners` : owner → `["owner"]`, membre → `["member"]`.
- `createTeam` envoie `owners` et `members`, pas `createdBy`/`roles`.
- `removeMember`/`updateMemberRole` mettent à jour `owners` et `members`.
- `leaveTeam` appelle la route.
- UI : owner voit les actions de gestion ; non-owner ne les voit pas ; dernier
  owner ne peut pas se retirer (garde UI + message).
- `isPublic` absent du formulaire.

### 6.2 Hooks / API

Avec deux comptes dev (`ghald`, `marion`) :

- create : owners/members contiennent l'auth → 200 ; owners sans auth → 400
  (PB enveloppe l'échec de `createRule` en `BadRequestError`) ;
- update par un non-owner → 404 ; delete par un non-owner → 404 (la règle PB
  sert de filtre de fetch : PB ne répond pas 403) ;
- update par un owner → 200 ; delete par un owner → 204 ;
- `leave-team` par un membre → 200, retiré de `members`/`owners` ;
- `leave-team` par un non-membre → 403 ;
- `leave-team` par le dernier owner → 400 ;
- `removeMember` d'un owner par un owner → 200 ; dernier owner → refus ;
- `owners` contenant un non-membre → 400 (garde) ;
- `invite-to-team` par un non-owner → 403 ;
- invitation d'un membre déjà présent en owner → `already_member` (pas de
  promotion ; la promotion passe par `updateMemberRole`).

### 6.3 Migration et rejeu

- Rejeu complet : export frais → transforms → import → `validate-migration`
  vert.
- `owners ⊆ members` sur toutes les équipes ; aucune équipe non vide ownerless
  hors `admins` (verdict d'import).
- Vérifier que `createdBy`/`roles` ne sont plus dans `TeamsRecord` généré.
- Vérifier que les anciennes migrations restent lisibles (pas d'édition).
- Après rejeu : mots de passe dev restaurés (`REDACTED-DEV-PASSWORD`).

### 6.4 Click-through

Deux navigateurs / deux comptes :

1. Owner promeut un membre en owner, le rétrograde, le retire.
2. Membre non-owner tente de modifier l'équipe (UI absente) et via l'API
   (404, la règle PB sert de filtre de fetch).
3. Membre quitte l'équipe ; l'équipe disparaît de son UI après resync.
4. Dernier owner tente de quitter → message, action refusée.
5. `isPublic` n'apparaît plus dans les formulaires.
6. Vérifier le badge/owner dans `TeamCard`, `TeamDetailModal`,
   `TeamMembersList`.

---

## 7. Critères d'acceptation

- [ ] Un rejeu du pipeline produit `owners` non vide pour toute équipe non
      vide (hors `admins`, sans membership).
- [ ] `owners ⊆ members` pour toutes les équipes.
- [ ] Le transform n'émet plus `roles` ; `validate-migration` refuse une
      équipe non vide sans owner.
- [ ] Un non-owner ne peut ni modifier ni supprimer une équipe via l'API.
- [ ] Un owner peut modifier/supprimer.
- [ ] Un membre peut quitter ; le dernier owner ne peut pas.
- [ ] `createdBy` et `roles` absents du schéma, des types générés et des
      payloads client ; `rg` sur les anciens champs ne remonte que l'historique
      des migrations/docs.
- [ ] Un owner peut inviter en `member` ou en `owner` ; un non-owner ne peut
      pas inviter.
- [ ] Le rejeu dev a été exécuté après 01 + 01b, `validate` est vert et les
      mots de passe dev fonctionnent.
- [ ] `isPublic` masqué dans l'UI, plus envoyé par le client.
- [ ] Les rôles UI restent corrects (dérivés de `owners`).
- [ ] `bun run check`, suite complète et click-through deux comptes verts.
- [ ] `docs/pocketbase_collections.md` à jour.

---

## 8. Décisions actées et risques

| # | Décision | Statut |
| --- | --- | --- |
| 1 | Source des `owners` | Acté : pipeline Appwrite → PB exclusivement ; aucun backfill dans la migration de schéma ; `admins` seule ownerless attendue |
| 2 | `invite-to-team` | Acté : owner-only ; l'owner choisit `member` ou `owner` |
| 3 | Dernier owner qui quitte | Acté : refus explicite, pas d'auto-promotion |
| 4 | Découpage migration / données | Acté : 01 = schéma et règles seuls ; 01b = pipeline + rejeu ; aucun backfill |
| 5 | Sélecteur de rôle dans `InviteMembersForm` | Acté : conservé et câblé |
| 6 | Réactiver la suppression d'équipe dans `TeamDetailModal` | Hors périmètre minimal ; la règle est corrigée de toute façon |

Risques :

- **Lock-out** : migration appliquée sur une base non rejouée, ou dernier
  owner retiré. Mitigation : rejeu dev avant 02-04, `validate` bloque toute
  équipe non vide ownerless, garde serveur du dernier owner, backup `pb_data`.
- **Régression du pipeline** : `owners` non émis ou partiellement émis. Le
  transform est la seule source ; mitigation : invariant `owners ⊆ members` +
  contrôle ownerless dans `validate-migration`, inspection de
  `pb-import/teams.json` avant import.
- **Rejeu dev** : perte des données créées localement (`Q-click`, events de
  test) et rotation des mots de passe (aléatoires à l'import). Mitigation :
  base jetable actée, script de remise à `REDACTED-DEV-PASSWORD`.
- **Déploiement** : ancien client vs champs supprimés. Mitigation : release
  atomique, reload.
- **Comportement produit** : invitation owner-only peut surprendre. À valider.
- **`roles` consommé ailleurs** : `rg` sur `roles` avant suppression ; les
  lecteurs UI passent par la dérivation.
- **Plan C** : le mapper de vue dérivera `roles` depuis `owners` ; ne pas
  commencer plan C avant que ce lot soit stabilisé, sinon double rework.

---

## 9. Hors périmètre / séquencement

- **Plan C** (refactor sync `teams`) : table `db.teams`, `createSyncCollection`,
  vue dérivée Svelte, SSE → `revalidate()`. Ce lot B le précède. Spec :
  [`../26-11-07_teams-sync/spec.md`](../26-11-07_teams-sync/spec.md).
- **Nettoyage du modèle de vue** : `joinedAt`, `confirmed`, `total`, `prefs`,
  `location`/`region`, bouton resend. Peut être fusionné avec plan C.
- **Renommage** `NativeTeamsStore` → `TeamsStore`.
- **Architecture db-sync** : source unique des collections, observation des
  lectures ponctuelles, fidélité `emailVisibility` du harnais, doc
  `put`/`update`/`expand`.

Séquencement recommandé :

1. **01 + 01b** — schéma/règles et pipeline Appwrite → PB.
2. **Rejeu dev** — cleanup + transforms + import + `validate` + mots de passe.
3. **02, 03, 04** — hooks, store, UI contre une base en forme cible.
4. **05** — rejeu complet (export frais), `validate` vert, click-through.
5. Plan C + nettoyage de vue + renommage.
6. Tickets d'architecture db-sync.

---

## 10. Tickets proposés

| # | Ticket | Dépend de |
| --- | --- | --- |
| 01 | Migration de schéma : `owners`, règles owner-only, suppression `createdBy`/`roles` — **aucun transfert de données** | — |
| 01b | Pipeline Appwrite → PB : émettre `owners`, aplatir `prefs`, valider les invariants, rejeu dev + mots de passe | 01 (pour le rejeu ; transform indépendant) |
| 02 | Hooks d'invariants (`owners ⊆ members`, dernier owner) + route `leave-team` + rôle d'invitation | 01, 01b + rejeu |
| 03 | Store/types : create/remove/update/leave, dérivation `roles` depuis `owners` | 01, 01b + rejeu |
| 04 | UI : gating owner, `isPublic` masqué, sélecteur de rôle, départs | 01, 03 |
| 05 | Rejeu complet + tests hooks/API + click-through + doc | 01, 01b, 02-04 |

Le ticket 01 ne transfère aucune donnée ; la production est couverte par le
même pipeline, exécuté avec un export frais. Les tickets 02-05 sont additifs.
