# Spec — Autorisation des équipes : `owners` serveur, suppression de `createdBy` et `roles`

> Effort `26-11-06_team-owners` — né de la revue du correctif invitations (lot A)
> et de la préparation du refactor sync `teams` (plan C). Décisions actées avec
> le mainteneur le 06-11 : `owners` relation serveur, `owners ⊆ members`,
> suppression de `createdBy` et du JSON `roles`, `isPublic` commenté côté UI.
> Ancres vérifiées sur l'arbre au 06-11. Prêt pour `/to-spec` → `/to-tickets`.

---

## 0. Destination

Une autorisation d'équipe **portée par le serveur** : `owners` est une relation
visible par les règles PocketBase, `members` reste le grant de visibilité, et
les rôles ne sont plus un JSON invisible. À la sortie :

- un non-owner ne peut ni modifier ni supprimer une équipe ;
- un membre peut quitter l'équipe sans droit d'admin ;
- `owners ⊆ members` et le dernier owner sont garantis côté serveur ;
- `createdBy` et `roles` ont disparu du schéma, du client et des types ;
- `isPublic` est commenté dans l'UI, le champ reste dormant en base.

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
2. **Au moins un owner** pour toute équipe non vide, à l'issue de la reprise
   manuelle des équipes ownerless listées par l'audit (§3.2). Une équipe sans
   membre peut avoir `owners = []` (équipe orpheline, à documenter).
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

## 3. Migration et backfill

### 3.1 Algorithme

Nouvelle migration `pocketbase/pb_migrations/<timestamp>_teams_owners.js` :

1. Ajouter `owners` (RelationField → `_pb_users_auth_`, `maxSelect: 999`,
   `cascadeDelete: false`).
2. Backfiller chaque équipe :
   - lire `members` (`getStringSlice("members")`) ;
   - lire `roles` via `getString("roles")` + `JSON.parse` (piège JSVM : `get()`
     renvoie le wrapper goja du `[]byte`) ;
   - `owners` = user ids dont la valeur est `"owner"` ;
   - ajouter `createdBy` s'il est non vide et présent dans `members` ;
   - filtrer `owners` sur `members` (invariant `owners ⊆ members`) ;
   - si `owners` est vide et `members` non vide : **ne pas élargir aux
     membres** ; consigner l'équipe comme ownerless pour reprise manuelle
     (§3.2) ;
   - `team.set("owners", owners)`, `app.save(team)`.
3. Mettre à jour les règles (§2.3).
4. Supprimer les champs `createdBy` et `roles` de la collection.
5. Régénérer `svelte-app/src/lib/types/pb-generated.ts`
   (`cd svelte-app && bun run generate-types`).

### 3.2 Équipes ownerless — décision actée

Les owners sont **uniquement** les utilisateurs dont `roles[userId] === "owner"`
(plus `createdBy` s'il est membre). On **n'élargit pas** aux membres.

Conséquence : une équipe legacy sans `roles.owner` et sans `createdBy` reste
avec `owners = []`. Elle est **listée par l'audit de migration** et doit être
reprise manuellement avant l'activation des règles owner-only. Deux issues :

- le mainteneur désigne un owner via l'admin UI / un script de mapping ;
- ou, si la reprise ne peut pas être immédiate, une clause temporaire
  `(owners = "" && members ~ auth)` est conservée dans `updateRule`/`deleteRule`
  **pour ces équipes uniquement**, avec une date de retrait. À éviter si
  l'audit ne remonte aucune équipe.

L'équipe `admins` (`0q36k20d7n41h5n`) n'a aucun membership exporté : owners
vide est acceptable.

### 3.3 Suppression des champs

- `createdBy` : supprimé du schéma, du payload `createTeam`, de la variable
  morte d'`enrichTeamFromPB`, des types générés.
- `roles` : supprimé du schéma, des écritures (`createTeam`,
  `invite-to-team`, `removeMember`, `updateMemberRole`) et de la lecture
  (`enrichTeamFromPB` → dérivation depuis `owners`).
- Les migrations historiques qui référencent `createdBy`/`roles` restent
  inchangées (append-only) ; la nouvelle migration est l'autorité.

### 3.4 Down migration

- Recréer `createdBy` (relation users, maxSelect 1) et `roles` (JSON).
- Backfiller `createdBy` depuis le premier owner (ou vide), `roles` depuis
  `owners` (`"owner"`) et `members` (`"member"`).
- Restaurer les anciennes règles.
- Documenter la perte d'attribution d'origine (`createdBy` réel) : le down est
  un retour de schéma, pas une restauration de données.

### 3.5 Vérifications avant application

Sur une **copie** de `pb_data` :

- nombre d'équipes avant/après ;
- équipes non vides sans owner : **liste nominative** à reprendre manuellement
  (§3.2) ; aucune attribution automatique aux membres ;
- `owners ⊆ members` pour toutes les équipes ;
- équipes où `createdBy` n'était pas membre (non ajouté à owners) ;
- règles actives après migration (`_collections`) ;
- génération de types OK.

### 3.6 Ordre de déploiement

Client et serveur dans la même release. Après suppression des champs, un ancien
client qui envoie `createdBy`/`roles` peut être ignoré ou rejeté selon PB ;
prévoir un reload/redeploy atomique. Le cache local `nativeTeams` est jetable :
aucune migration de données client.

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

- create : owners/members contiennent l'auth → 200 ; owners sans auth → 403 ;
- update/delete par un non-owner → 403 ;
- update/delete par un owner → 200 ;
- `leave-team` par un membre → 200, retiré de `members`/`owners` ;
- `leave-team` par le dernier owner → 400 ;
- `removeMember` d'un owner par un owner → 200 ; dernier owner → refus ;
- `owners` contenant un non-membre → refus du hook ;
- `invite-to-team` par un non-owner → 403 si owner-only.

### 6.3 Migration

- Dry-run sur copie de `pb_data` : comptages, `owners ⊆ members`, équipes non
  vides sans owner, règles finales.
- Vérifier que `createdBy`/`roles` ne sont plus dans `TeamsRecord` généré.
- Vérifier que les anciennes migrations restent lisibles (pas d'édition).

### 6.4 Click-through

Deux navigateurs / deux comptes :

1. Owner promeut un membre en owner, le rétrograde, le retire.
2. Membre non-owner tente de modifier l'équipe (UI absente) et via l'API
   (403).
3. Membre quitte l'équipe ; l'équipe disparaît de son UI après resync.
4. Dernier owner tente de quitter → message, action refusée.
5. `isPublic` n'apparaît plus dans les formulaires.
6. Vérifier le badge/owner dans `TeamCard`, `TeamDetailModal`,
   `TeamMembersList`.

---

## 7. Critères d'acceptation

- [ ] `owners` existe, non vide pour toute équipe non vide (hors équipes
      orphelines documentées).
- [ ] `owners ⊆ members` pour toutes les équipes.
- [ ] Un non-owner ne peut ni modifier ni supprimer une équipe via l'API.
- [ ] Un owner peut modifier/supprimer.
- [ ] Un membre peut quitter ; le dernier owner ne peut pas.
- [ ] `createdBy` et `roles` absents du schéma, des types générés et des
      payloads client ; `rg` sur les anciens champs ne remonte que l'historique
      des migrations/docs.
- [ ] Un owner peut inviter en `member` ou en `owner` ; un non-owner ne peut
      pas inviter.
- [ ] Les équipes ownerless listées par l'audit ont été reprises manuellement
      (ou la clause temporaire est documentée et datée).
- [ ] `isPublic` masqué dans l'UI, plus envoyé par le client.
- [ ] Les rôles UI restent corrects (dérivés de `owners`).
- [ ] `bun run check`, suite complète et click-through deux comptes verts.
- [ ] `docs/pocketbase_collections.md` à jour.

---

## 8. Décisions actées et risques

| # | Décision | Statut |
| --- | --- | --- |
| 1 | Équipes sans owner ni `createdBy` | Acté : uniquement `roles.owner` + `createdBy` ; ownerless listées et reprises manuellement |
| 2 | `invite-to-team` | Acté : owner-only ; l'owner choisit `member` ou `owner` |
| 3 | Dernier owner qui quitte | Acté : refus explicite, pas d'auto-promotion |
| 4 | Migration en un pas ou deux | Acté : un pas après dry-run sur copie |
| 5 | Sélecteur de rôle dans `InviteMembersForm` | Acté : conservé et câblé |
| 6 | Réactiver la suppression d'équipe dans `TeamDetailModal` | Hors périmètre minimal ; la règle est corrigée de toute façon |

Risques :

- **Lock-out** : un backfill erroné ou un dernier owner retiré. Mitigation :
  dry-run, audit nominatif des équipes ownerless + reprise manuelle, garde
  serveur du dernier owner, backup `pb_data`.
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
  vue dérivée Svelte, SSE → `revalidate()`. Ce lot B le précède.
- **Nettoyage du modèle de vue** : `joinedAt`, `confirmed`, `total`, `prefs`,
  `location`/`region`, bouton resend. Peut être fusionné avec plan C.
- **Renommage** `NativeTeamsStore` → `TeamsStore`.
- **Architecture db-sync** : source unique des collections, observation des
  lectures ponctuelles, fidélité `emailVisibility` du harnais, doc
  `put`/`update`/`expand`.

Séquencement recommandé :

1. Lot B (cette spec) — schéma, règles, hooks, client, tests.
2. Vérification sur copie + click-through.
3. Plan C + nettoyage de vue + renommage.
4. Tickets d'architecture db-sync.

---

## 10. Tickets proposés

| # | Ticket | Dépend de |
| --- | --- | --- |
| 01 | Migration `owners` + backfill strict `roles.owner`/`createdBy` + audit ownerless + règles + suppression `createdBy`/`roles` | — |
| 02 | Hooks d'invariants (`owners ⊆ members`, dernier owner) + route `leave-team` + rôle d'invitation | 01 |
| 03 | Store/types : create/remove/update/leave, dérivation `roles` depuis `owners` | 01 |
| 04 | UI : gating owner, `isPublic` masqué, sélecteur de rôle, départs | 01, 03 |
| 05 | Tests hooks/API + migration dry-run + click-through + doc | 01-04 |

Le ticket 01 est le seul destructif ; il doit être validé sur une copie avant
application. Les tickets 02-05 sont additifs.
