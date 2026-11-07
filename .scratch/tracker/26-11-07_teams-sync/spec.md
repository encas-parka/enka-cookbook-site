# Spec — Plan C : `teams` comme participant du moteur de sync

> Effort `26-11-07_teams-sync`, suite de `26-11-06_team-owners` (lot B livré :
> `owners` serveur, pipeline Appwrite → PB, hooks, store, UI). Décisions actées
> avec le mainteneur les 06-11 et 07-11 : table brute `db.teams`, vue dérivée
> Svelte, SSE = signal de refetch (`revalidate`) et non application de
> l'événement, pas d'annuaire `usersLite`, suppression de `nativeTeams`,
> `#identityGeneration` et `#revalidateChain`, renommage `NativeTeamsStore` →
> `TeamsStore`. Ancres vérifiées sur l'arbre au 07-11 (commit `b7949f0d`).

---

## 0. Destination

`teams` devient un **participant ordinaire du moteur de synchronisation** :

- une seule table Dexie brute `db.teams` (record PocketBase + `expand`), plus
  aucune forme enrichie persistée ;
- la vue `EnrichedNativeTeam` est **dérivée** de cette table par un bridge
  `liveQuery` → `SvelteMap` et un `$derived` ;
- le fetch, le curseur delta, la purge de réconciliation, le SSE et la garde
  d'identité viennent de `createSyncCollection` — plus de `getFullList` manuel,
  plus de purge de fantômes à la main, plus de file locale ;
- le SSE `teams/*` reste une **déclaration de session** : il ne fait qu'armer
  une revalidation (`revalidate`) ; l'événement `delete` purge la ligne locale ;
- les écritures passent par la collection (`create`/`update`/`remove`) et
  revalident pour restaurer `expand` ; aucun `getOne`/`getFullList` direct ne
  subsiste dans le store ;
- le renommage `NativeTeamsStore` → `TeamsStore` et le nettoyage du modèle de
  vue (`joinedAt`, `confirmed`, `total`, `prefs`, bouton resend) suivent.

---

## 1. État actuel — constats avec ancres

### 1.1 La sync manuelle

Ancre : [`NativeTeamsStore.svelte.ts`](../../../svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts).

```mermaid
flowchart TD
  A["loadCache"] --> B["db.nativeTeams — forme enrichie"]
  C["syncInitial / syncRevalidate"] --> D["#revalidateChain — file locale FIFO"]
  D --> E["#loadTeams — getFullList + filter members + expand"]
  E --> F["purge fantômes — mémoire + Dexie"]
  F --> G["enrichTeamFromPB"]
  G --> B
  H["SSE teams/* — déclaration de session"] --> E
  I["create / update / invite / leave"] --> J["pb.collection direct — getOne/update/delete"]
  J --> K["fetchTeam"]
  K --> B
```

Constats, avec les ancres :

| Élément | Ancre | Rôle |
| --- | --- | --- |
| `#loadTeams` | L371-423 | full `getFullList({ filter: members ~ user, expand: members })`, purge des fantômes mémoire + Dexie, enrichissement, `put` |
| `#revalidateChain` | L98-104 | file locale qui remplace le gate retiré par ADR 0008 §8 |
| `#identityGeneration` | L88-96 | garde d'identité locale (capture avant réseau, revérifiée avant écriture) |
| `loadCache` | L191-221 | lit `db.nativeTeams` (enrichi) |
| `setupRealtime` | L303-341 | déclare `teams/*` et relance `#loadTeams` (full) à chaque événement |
| `fetchTeam` | L448-462 | `getOne({ expand: members })` + `put` enrichi |
| CRUD | L464-679 | écritures `pb.collection` directes + `fetchTeam` |
| `destroy` | L691-703 | incrémente la génération, vide la carte et `db.nativeTeams` |

### 1.2 Les exceptions au moteur

| Fichier | Ancre | Exception |
| --- | --- | --- |
| `pb-collection.ts` | L597-612 (`LOCAL_TABLES`) | `teams` absente du miroir local : les jambes batch sont server-only |
| `registry.ts` | L92-96 | `teams` est un participant **sans collection déclarée** |
| `architecture.test.ts` | L40-59 | 12 collections via `createSyncCollection` + `teams` en participant séparé |
| `docs/adr/0008…` | L39, L80-82, L95-96, L110-111, L118-119 | l'exception « teams à la main » est documentée comme dette |
| `db-sync/README.md` | L199, L228, L314 | sync manuelle, table enrichie, lectures hors seam |
| `docs/svelte-app.md` | L43 | inventaire « 12 collections + teams » |
| `aw-db.ts` | L166-167, L214-217 | table `nativeTeams` et version Dexie v5 |
| `cycles-baseline.json` | L19-22 | `NativeTeamsStore.svelte.ts` figure dans le cycle toléré routeur ↔ stores |

Le moteur sait déjà faire le nécessaire : `PbFetchOptions.expand` existe
([`pb-types.ts`](../../../svelte-app/src/lib/db-sync/pb-types.ts) L63-66) et
`createSyncCollection` accepte `sessionCursor`, `reconcile` et `scopeKey`
([`pb-collection.ts`](../../../svelte-app/src/lib/db-sync/pb-collection.ts) L878-903).
Le verrou historique était le **`transform`** absent : la table stockait une
forme enrichie. Plan C le lève en stockant le **record brut** et en dérivant la
vue.

### 1.3 Ce que la dette coûte

- `#loadTeams` est un full à chaque événement SSE et à chaque revalidation :
  pas de curseur, pas de delta, pas de file du moteur.
- La mécanique de sync (curseur, delta, SSE, reconcile, génération) est
  répliquée à la main : chaque évolution du moteur doit l'être aussi.
- Les fantômes F7 viennent de cette purge manuelle (source historique).
- Les lectures `getFullList`/`getOne` de `teams` n'alimentent pas le seam
  `read-observations` : une panne de transport n'allume pas « Serveur
  indisponible » (backlogs `26-11-03`, `26-11-05`, `26-11-06`).

---

## 2. Architecture cible

### 2.1 Table brute + vue dérivée

```mermaid
flowchart TD
  A["createSyncCollection teams — sessionCursor + reconcile"] --> B["runFetch — filter members ~ user + expand members"]
  B --> C["db.teams — record brut + expand"]
  C --> D["bridgeToMap — SvelteMap brute"]
  D --> E["$derived — EnrichedNativeTeam[]"]
  F["SSE teams/* — déclaration de session"] -->|"create / update"| G["revalidate — delta + TTL full"]
  F -->|"delete"| H["db.teams.delete(id)"]
  G --> B
  I["create / update / invite / leave"] --> J["collection.create/update/remove + revalidate"]
  J --> C
  K["team_joined / team_left — GlobalState"] --> L["resetCursorAndSync"]
  L --> B
```

**Table Dexie `teams`** (version 12) :

```ts
// aw-db.ts
teams: Table<TeamsRow, string>;
// version(12).stores({ teams: "id, updated", nativeTeams: null })
```

`TeamsRow = TeamsRecord & { expand?: { members?: UsersRecord[] } }` :
`members`/`owners` restent des ids ; `expand.members` porte les **noms**
affichés. L'email n'est visible que pour l'utilisateur courant
(`emailVisibility = false` le masque pour les autres) : il n'est jamais utilisé
pour résoudre une invitation (le serveur résout par `userId`). `expand` est un
champ **de cache uniquement** : les écritures ne le construisent jamais, il
n'est donc jamais envoyé à PocketBase.

Conséquences :

- la table `nativeTeams` est supprimée ; aucun transfert de données (cache
  jetable, reconstruit par le premier full) ;
- l'UI peut afficher un état vide le temps du premier fetch de session ;
- la vue est reconstruite à chaque changement de table par le bridge, sans
  copie enrichie persistée.

### 2.2 Participant du moteur

```ts
const teams = createSyncCollection<TeamsRow>(pb, db.teams, "teams", {
  sessionCursor: true, // full de session + filet TTL 24 h
  // reconcile: true par défaut — purge les équipes sorties du périmètre
});

const fetchOptions = (userId: string) => ({
  filter: pb.filter("members ~ {:userId}", { userId }),
  expand: "members",
});
```

- `syncInitial` → `revalidate(fetchOptions, true)` (full de session ;
  `forceFull` ignore le curseur).
- `syncRevalidate` → `revalidate(fetchOptions)` (delta ; full au TTL ou si
  aucun full de session n'a encore réussi).
- `resetCursorAndSync` → `resetCursor()` puis `revalidate(fetchOptions)` ; le
  fetch exhaustif déclenche `reconcile` (purge des équipes quittées).
- `purgeLocal` → `clearLocal()` (table + curseur + génération) ; le bridge
  liveQuery reste branché.
- `loadCache` → `setupRealtime()` puis marque l'initialisation ; aucune
  lecture Dexie manuelle (le bridge est déjà vivant).
- Pas de `scopeKey` : la collection est `auth-scoped` ; un changement
  d'identité exécute `purgeLocal` et remet le curseur à zéro. Un même
  utilisateur qui quitte/rejoint une équipe est couvert par
  `team_left`/`team_joined` → `resetCursorAndSync`.

### 2.3 Realtime — signal de refetch, pas application

La déclaration de session existante (`key: "teams"`, `topic: "teams/*"`) est
conservée. Le handler :

1. vérifie la déclaration (`#declarationRegistered()`) et l'identité ;
2. si `action === "delete"` : `db.teams.delete(record.id)` — l'événement est
   autoritaire et le delta ne verrait jamais la suppression ;
3. appelle `revalidate(fetchOptions)` — les événements `create`/`update`
   rafraîchissent la row avec `expand.members` (noms des nouveaux membres).

On n'appelle **pas** `collection.subscribe()` : l'événement SSE ne porte pas
`expand`, et `applyIfFresh` ferait un `table.update` (expand préservé pour une
row existante) ou un `put` sans expand pour une row nouvelle. Une équipe
fraîchement rejointe afficherait alors des membres sans nom jusqu'au prochain
fetch. Le refetch delta avec `expand` est la seule source correcte.

`team_joined` / `team_left` restent gérés par `GlobalState` : reset des
curseurs de tous les participants avant resync. Le participant `teams`
implémente `resetCursorAndSync` ; il n'ajoute aucun canal.

**Limite assumée** : un `delete` manqué (SSE coupé) n'est purgé qu'au prochain
full (TTL, session, ou `team_left`). La primitive `refresh(id)` du moteur
(refetch ciblé) reste une amélioration future, hors plan C.

### 2.4 Écritures

| Méthode | Chemin cible |
| --- | --- |
| `createTeam` | `createWithIntent(collection, data, intent?.key() ?? newPbId(), { accept })` puis `revalidate(fetchOptions, true)` — le `put(confirmed)` perd `expand`, le full (collection bornée) le restaure ; retourne la vue enrichie |
| `updateTeam` | `collection.update(id, data)` puis `revalidate(fetchOptions, true)` |
| `deleteTeam` | `collection.remove(id)` (delete optimiste + serveur) |
| `removeMember` | lire la row brute locale, calculer `members`/`owners`, `collection.update(id, data, { merge: false })`, puis `revalidate(fetchOptions, true)` |
| `updateMemberRole` | idem (ajout/retrait d'owner), `merge: false` |
| `inviteTeamMember` | route `POST /api/enka/invite-to-team`, puis `revalidate(fetchOptions, true)` |
| `leaveTeam` | route `POST /api/enka/leave-team`, `db.teams.delete(id)` (immédiat), puis `resetCursorAndSync()` best-effort |
| `fetchTeam` | conservé pour l'UI : `revalidate(fetchOptions, true)` puis retourne la vue par id (aucun `getOne` direct) |

- `merge: false` sur les écritures de membres : une union par clé ne sait pas
  exprimer un retrait (avertissement de `PbUpdateOptions`).
- Le full après écriture est volontaire : la collection est bornée (une
  poignée d'équipes par utilisateur) et `forceFull` restaure `expand` sans
  dépendre de l'horloge du curseur. Le SSE, lui, reste un delta.
- La lecture de la row locale remplace le `getOne` de fraîcheur. Une course
  avec un autre owner est tranchée par la garde serveur (`teams-owners-guard`)
  et le refus `400` ; c'est le même compromis que les routes JSVM
  read-modify-save.
- Aucun `pb.collection("teams").getOne/getFullList` ne subsiste dans le store :
  toutes les lectures passent par `runFetch`.

### 2.5 Registre, tables locales, architecture

- `declareSyncedCollection("teams")` est appelé par `createSyncCollection` ;
  le participant `teams` reste enregistré au registre (mêmes capacités).
- `LOCAL_TABLES` gagne `teams: db.teams` : le mapping devient complet, y
  compris pour les jambes batch et le canal `deletions` (même si `teams` reste
  exclue des tombstones serveur — voir §8).
- Le test d'architecture ajoute `teams` à `EXPECTED_COLLECTIONS` et retire le
  doublon de `EXPECTED_PARTICIPANTS`.
- Le commentaire d'exception de `registry.ts` L92-96 et les docs listées en
  §1.2 sont mis à jour.

### 2.6 Lectures et observations

`runFetch` émet `transport-failure`/`ok` via `read-observations`. Le full et
les deltas `teams` entrent donc dans le seam : la partie `teams` des backlogs
`26-11-05` et `26-11-06` est fermée. `pb-invitations` et `pb-locks` restent
hors périmètre (leurs lectures ne passent pas par le moteur).

---

## 3. Nettoyage du modèle de vue

Décisions actées, à livrer avec le refactor (le mapper de vue change de toute
façon) :

| Champ | Décision | Conséquence |
| --- | --- | --- |
| `joinedAt` | **Supprimé** — c'est `user.created`, pas la date d'adhésion | retirer la ligne « Membre depuis » de `TeamMembersList` |
| `confirmed` | **Supprimé** — codé en dur `true`, badges/filtres morts | retirer les filtres de `TeamCard` et `TeamMembersList`, le compteur « en attente » et la condition `isUserMember` |
| `total` | **Dérivé** côté UI (`members.length`) | retirer le champ de la vue ; `TeamSummaryCard` lit `team.members.length` |
| `prefs` | **Aplati** : `description`, `city` à la racine | retirer `prefs` de `EnrichedNativeTeam` ; `TeamPrefs = { description?, city? }` |
| `location` / `region` | **Supprimés** — collectés, jamais écrits, sans champ PB | retirer de `TeamDashboardCard`, `TeamDetailModal`, `TeamFormFields`, `CreateTeamModal` |
| `isPublic` | **Dormant en base**, absent de la vue/UI/payloads | conserver le champ schéma, ne plus le lire côté client |
| Bouton « Renvoyer l'invitation » | **Supprimé** — no-op pour un membre existant | retirer `resendInvite` de `TeamMembersList` |

Ancres UI : `TeamMembersList.svelte` L149 (filtre `confirmed`), L187
(`joinedAt`), L192-200 (resend) ; `TeamCard.svelte` L35-48 (`confirmed`) ;
`TeamSummaryCard.svelte` L132-134 (`total`) ; `TeamDashboardCard.svelte` L38
(`city || location || region`) ; `TeamDetailModal.svelte` L66/L78 (`location`).

---

## 4. Renommage `NativeTeamsStore` → `TeamsStore`

- Fichier `NativeTeamsStore.svelte.ts` → `TeamsStore.svelte.ts`.
- Classe `NativeTeamsStore` → `TeamsStore`, singleton `nativeTeamsStore` →
  `teamsStore`.
- Mettre à jour les imports (~40 fichiers : composants, routes, stores,
  `register-sync-stores.ts`, `storesReload.ts`, tests) et
  `cycles-baseline.json` L19-22.
- Les noms de types `EnrichedNativeTeam`, `NativeTeamMember`, `TeamPrefs` et le
  fichier `aw_native_team.d.ts` sont **conservés** dans ce lot : ils décrivent
  le contrat de vue, pas le backend. Un renommage de type serait du churn sans
  gain fonctionnel (à reconsidérer plus tard).
- Commit mécanique séparé, sans migration de données. `bun run check:cycles`
  après le renommage.

---

## 5. Tests

### 5.1 Store et moteur

- Table brute : après `syncInitial`, `db.teams` contient les records bruts
  (`members`/`owners` ids, `expand.members`), et **pas** de `nativeTeams`.
- Vue dérivée : `owners` → `roles` (`owner`/`member`), noms résolus depuis
  `expand`, `description`/`city` à la racine, absence de `prefs`/`joinedAt`/
  `confirmed`/`total`.
- Payloads : `createTeam` envoie `members`/`owners`/`description`/`city`, pas
  `createdBy`/`roles`/`isPublic`.
- Writes : `removeMember`/`updateMemberRole` mettent à jour `members`/`owners`
  avec la garde dernier owner ; `leaveTeam` appelle la route, purge la ligne
  locale et resynchronise ; `fetchTeam` ne fait aucun `getOne`.
- Delta : une équipe mise à jour après le curseur entre par `revalidate` sans
  full ; une équipe supprimée côté serveur est purgée par un full/reconcile
  (« équipe retirée → absente après reload »).
- SSE : un `update` déclenche `revalidate` (pas d'écriture brute) ; un `delete`
  supprime la ligne locale ; l'identité est revérifiée.
- Identité : une réponse tardive après `purgeLocal` n'écrit ni la table ni le
  curseur (garantie du moteur, testée via la génération).
- Observations : un échec de transport sur le fetch `teams` émet
  `transport-failure` (badge), un succès émet `ok`.
- Pont : une row dont seul `expand.members` change (même `updated`) rafraîchit
  la vue — la version du pont inclut les noms expandus. Contrat de sortie :
  après un `createTeam`, le propriétaire voit immédiatement l'UI d'invitation,
  sans reload.

### 5.2 Migration Dexie

- v12 : `teams` créée, `nativeTeams` supprimée. Pas de test d'upgrade
  v11→v12 : aucune base de production en PocketBase (décision du 07-11) ; le
  premier full repeuple, `ensureDbReady` reste le filet de reset défensif.

### 5.3 Architecture et cycles

- `architecture.test.ts` : `teams` dans `EXPECTED_COLLECTIONS`, participant
  unique, pas de doublon.
- `bun run check:cycles` : baseline mise à jour après le renommage, aucun
  nouveau cycle.

### 5.4 Commandes

- `cd svelte-app && bun run check`
- `bun run test` (suite complète, un run)
- `bun run check:cycles`
- `rg` de sortie : plus de `nativeTeams`/`NativeTeamsStore` hors historique ;
  aucun `pb.collection("teams").getFullList/getOne` dans le store.

---

## 6. Critères d'acceptation

- [x] `db.teams` est la seule table de cache `teams` ; `nativeTeams` a disparu.
- [x] `teams` est déclarée par `createSyncCollection` et couverte par le
      participant du registre ; le test d'architecture passe.
- [x] Aucun `getFullList`/`getOne` direct de `teams` dans le store ; les
      lectures passent par `runFetch`.
- [x] SSE `teams/*` : `create`/`update` → `revalidate` ; `delete` → purge
      locale ; aucune application brute d'événement.
- [x] Une équipe retirée côté serveur disparaît après reload ; un départ
      volontaire disparaît immédiatement puis est confirmé par resync.
- [x] `removeMember`/`updateMemberRole` préservent la garde dernier owner et
      l'invariant `owners ⊆ members` (garde serveur en dernier ressort).
- [x] `joinedAt`, `confirmed`, `total`, `prefs`, `location`/`region` et le
      bouton resend ont disparu de la vue/UI ; `TeamPrefs` = description + city.
- [x] `NativeTeamsStore` → `TeamsStore` renommé, imports et baseline cycles à
      jour.
- [x] `bun run check`, suite complète et `check:cycles` verts.
- [x] Docs et ADR à jour ; backlogs `26-11-03` et partie `teams` de
      `26-11-05`/`26-11-06` clos.

---

## 7. Séquencement et tickets proposés

| # | Ticket | Dépend de |
| --- | --- | --- |
| 01 | **Moteur** : Dexie v12 (`teams`, drop `nativeTeams`), `createSyncCollection`, bridge + vue dérivée, participant/registre, `LOCAL_TABLES`, fetch options, SSE revalidate/delete, écritures, `fetchTeam` | — |
| 02 | **Nettoyage de vue** : `joinedAt`, `confirmed`, `total`, `prefs` aplati, `location`/`region`, bouton resend ; composants et tests | 01 |
| 03 | **Renommage** `NativeTeamsStore` → `TeamsStore` + imports + baseline cycles | 01, 02 |
| 04 | **Validation et docs** : tests moteur/SSE/identité/observations, test Dexie v12, architecture, docs, ADR, clôture des backlogs, click-through | 01-03 |

Le ticket 01 est le seul structurant. Les tickets 02-04 sont mécaniques ou de
preuve. Le lot ne touche ni au schéma PB, ni aux règles, ni aux hooks.

---

## 8. Décisions et risques

| # | Décision | Statut |
| --- | --- | --- |
| 1 | Table brute `db.teams` + vue dérivée | Acté |
| 2 | Pas de `transform` dans le moteur | Acté — la vue dérive, la table reste brute |
| 3 | SSE = signal de refetch, pas d'application d'événement | Acté ; `delete` purge localement |
| 4 | Pas d'annuaire `usersLite` | Acté — `expand.members` fournit les noms |
| 5 | `sessionCursor: true` + `reconcile` | Acté |
| 6 | Renommage du store, types conservés | Acté (types à reconsidérer plus tard) |
| 7 | Tombstones `teams` | Reste exclue (politique full) ; le correctif du pipeline `b7949f0d` est indépendant |

Risques :

- **`expand` périmé** : un changement de nom d'utilisateur ne bump pas
  `teams.updated` ; le nom reste celui du dernier fetch. Acceptable (rare,
  même limite que l'annuaire évité) ; un full de session le rafraîchit.
- **Suppression manquée** : un `delete` SSE perdu attend le prochain full. La
  limite est documentée et le test de sortie est « après reload ».
- **Course de mutation de membre** : lecture locale + écriture complète des
  tableaux ; la garde serveur tranche. Même famille de course que les hooks
  JSVM read-modify-save.
- **Upgrade Dexie** : la perte du cache enrichi affiche un état vide jusqu'au
  premier full ; `loading`/skeleton le porte.
- **Fenêtre de transition** : le client doit être déployé avec le nouveau
  store ; l'ancien et le nouveau format de cache ne cohabitent pas (le drop
  `nativeTeams` est atomique).

---

## 9. Hors périmètre

- Les lectures `pb-invitations` et `pb-locks` hors seam d'observation
  (backlogs `26-11-05`/`26-11-06` : seule la partie `teams` est fermée).
- La primitive moteur `refresh(id)` (refetch ciblé post-SSE).
- Un annuaire `usersLite` ou un cache utilisateurs dédié.
- Les règles et le schéma PocketBase (`owners` est déjà livré).
- Le correctif tombstones du pipeline de migration (`b7949f0d`), indépendant.
- SvelteKit / SSR (abandonnés).

---

## 10. Points à trancher avant tickets

1. **`fetchTeam`** : conservé comme wrapper `revalidate` + lookup (recommandé,
   car `TeamMembersList`, `CreateTeamModal` et `TeamDetailModal` l'appellent
   encore) ou supprimé avec mise à jour des appelants ?
2. **`total`** : retiré de la vue au profit de `members.length` (recommandé,
   aligné sur la décision du 06-11) ou conservé comme dérivé de confort ?
3. **Fichier de types** : `aw_native_team.d.ts` conservé tel quel (recommandé,
   moins de churn) ou renommé `team.d.ts` dans le ticket 03 ?
