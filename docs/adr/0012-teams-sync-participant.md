# ADR 0012 — `teams` rejoint le moteur de fetch : table brute, vue dérivée, SSE = signal de refetch

> Statut : accepté (07-11-2026). Lève l'exception `teams` de l'ADR 0008
> (exception `recipes`) et complète l'ADR 0001 (curseurs de session),
> l'ADR 0005 (registre), l'ADR 0006 (purge par diff) et l'ADR 0011
> (déclarations realtime).

> Règles opérantes : `svelte-app/src/lib/db-sync/README.md` § Registre de sync,
> et `docs/pocketbase_collections.md` § Collection `teams` — autorité `owners`.

## Contexte

`teams` était le dernier store hors du moteur `createSyncCollection` : un
`getFullList` manuel, une purge Dexie manuelle, une table `nativeTeams` qui
persistait une forme **enrichie** (membres développés), une file de
revalidation locale (`#revalidateChain`) après la suppression des gates par
store, un compteur `#identityGeneration` et une relance sur
`team_left`/`team_joined`. Chaque évolution du moteur devait être répliquée à
la main.

L'ADR 0008 — exception recipes justifiait l'exception par l'absence d'un hook
`transform` (record brut → forme enrichie). Ce hook n'est pas nécessaire : le
moteur peut stocker le **record serveur brut** et le store dériver sa vue avec
`bridgeToMap` + `$derived`. La condition d'entrée devient un simple champ de
cache, `expand.members`, que la requête de fetch rapporte déjà.

Trois faits du domaine contraignent la décision :

- **Le SSE ne porte pas `expand`.** Appliquer un événement brut laisserait une
  équipe fraîchement rejointe avec des membres sans nom jusqu'au prochain
  fetch ; le refetch avec `expand` est la seule source correcte.
- **`owners` est la seule autorité de rôle** (migration
  `1793930000_teams_owners.js`) ; `members` reste le grant de lecture. La vue
  doit dériver `roles` de `owners`, jamais d'un champ `roles` legacy.
- **Les emails des autres membres sont masqués** (`emailVisibility = false`) :
  les noms affichés viennent de `expand.members`, et le serveur résout une
  invitation par `userId`, pas par email.

Le périmètre est une poignée d'équipes par utilisateur : un full après
écriture est borné et acceptable.

## Décision

1. **Table brute unique `db.teams`** (Dexie v12) :
   `TeamsRow = TeamsRecord & { expand?: { members?: UsersRecord[] } }`.
   `members`/`owners` restent des ids ; `expand` est un champ de **cache
   uniquement**, jamais construit par une écriture, donc jamais envoyé à
   PocketBase. La table `nativeTeams` est supprimée sans transfert — c'était un
   cache jetable, reconstruit par le premier full.
2. **Vue dérivée, pas de `transform`** : `bridgeToMap(() => db.teams.toArray())`
   alimente une `SvelteMap` brute, et un `$derived` produit
   `EnrichedNativeTeam[]` (`enrichTeamFromPB`). La vue n'est ni stockée ni
   envoyée ; elle est reconstruite à chaque changement de table.
3. **Participant ordinaire du moteur** :
   `createSyncCollection<TeamsRow>(pb, db.teams, "teams", { sessionCursor: true })`,
   `reconcile` par défaut. Fetch
   `filter: pb.filter("members ~ {:userId}", { userId })`, `expand: "members"`,
   sans `scopeKey` (collection `auth-scoped` : un changement d'identité passe
   par `purgeLocal`). `syncInitial` exécute `revalidate(fetchOptions, true)` ;
   `syncRevalidate` exécute `revalidate(fetchOptions)` (delta, full au TTL ou
   sans full de session réussi) ; `resetCursorAndSync` fait `resetCursor()`
   puis `revalidate`. `LOCAL_TABLES.teams = db.teams`,
   `declareSyncedCollection("teams")` est appelé par `createSyncCollection`, et
   le participant `teams` est enregistré au registre avec les mêmes capacités
   que les autres.
4. **SSE = déclaration de session, signal de refetch** : le store déclare
   `{ key: "teams", topic: "teams/*" }` depuis son chemin de données
   (`loadCache`). Le handler vérifie que la déclaration existe encore et que
   l'identité n'a pas changé, puis :
   - `delete` → `db.teams.delete(record.id)` : l'événement est autoritaire, le
     delta ne verrait jamais la suppression ;
   - `create`/`update`/`delete` → `revalidate(fetchOptions)` : le delta
     rapporte `expand.members`.

   Aucune application brute de l'événement : pas de `collection.subscribe()`.

5. **Écritures via la collection, puis full de revalidation** : `createTeam`
   (`createWithIntent`), `updateTeam`, `removeMember` et `updateMemberRole`
   passent par la collection et terminent par `revalidate(fetchOptions, true)` —
   le `put` confirmé perd `expand`, le full borné le restaure ;
   `inviteTeamMember` passe par la route serveur `invite-to-team` puis le même
   full. Les retraits de membres passent `merge: false` (une union par clé
   n'exprime pas un retrait). `deleteTeam` passe par `collection.remove`.
   `leaveTeam` = route serveur `leave-team` + `db.teams.delete(id)` +
   `resetCursorAndSync()` best-effort. `fetchTeam` =
   `revalidate(fetchOptions, true)` + lookup dans la vue (aucun `getOne`).
6. **Pas d'annuaire `usersLite`** : `expand.members` fournit les noms dans la
   même requête. Un second périmètre de sync serait à charger, purger et
   maintenir pour une donnée déjà présente ; l'email masqué interdit de toute
   façon d'en faire une clé de résolution.
7. **`owners` seule autorité, emails masqués** : la vue calcule `roles` de la
   relation `owners` (`owner`/`member`). Le client garde la garde « dernier
   owner » pour le message, le serveur tranche en dernier ressort. Les emails
   des autres membres ne sont pas retournés par l'API : seuls les noms sont
   affichés, et une invitation est résolue côté serveur par `userId`.
8. **Nettoyage de vue** : `joinedAt` (c'est `user.created`), `confirmed`
   (codé en dur), `total` (dérivé de `members.length`), `prefs` (aplati en
   `description`/`city`), `location`/`region` (sans champ PB) et le bouton
   « Renvoyer l'invitation » (no-op pour un membre existant) sont supprimés.
   `isPublic` reste dormant en base, absent de la vue.
9. **Lectures dans le seam d'observation** : les fulls et deltas `teams`
   passent par `runFetch` et émettent `transport-failure`/`ok` ; la partie
   `teams` des backlogs d'observation est close. Seules les lectures
   `pb-invitations` et `pb-locks` restent hors seam.

## Amendement 07-11 — version du pont étendue à `expand`

Le pont `bridgeToMap` sautait les rows dont le couple `(updated, _rev)` était
inchangé. Or `expand.members` change sans bump d'`updated` : la réponse d'un
`create` n'en porte pas, le full borné qui suit la restaure ; un renommage
côté `users` non plus. La vue restait donc sur la row brute jusqu'au reload —
au lendemain d'un create, le propriétaire ne voyait ni l'onglet Invitations ni
le formulaire d'invitation (`isTeamOwner` lit les membres expandus).

`bridgeToMap` accepte désormais une clé `version` optionnelle ; `TeamsStore`
l'étend aux `id:name` des membres expandus. Le défaut `(updated, _rev)` reste
en place pour les autres stores. Conséquence : la limite « renommage périmé
jusqu'au prochain full » devient « jusqu'au prochain fetch `teams` » — aucun
SSE ne signale le renommage, le resync/reload reste la borne.

## Alternatives rejetées

- **Hook `transform` record brut → forme enrichie dans le moteur** : ferait
  entrer un contrat d'UI dans le cache et couplerait chaque évolution de la
  vue au moteur. La dérivation au store est locale, gratuite et testable sans
  toucher la lib ; de plus un `transform` devrait reconstruire `expand`, que
  ni l'upsert ni l'événement SSE ne portent.
- **Table enrichie persistée (`nativeTeams` conservée)** : deux copies et deux
  sources de vérité (record + vue), purge manuelle, fantômes F7, et aucune
  place pour le reconcile ou l'upsert conditionnel du moteur. Le bridge
  reconstruit la vue sans stockage.
- **Annuaire `usersLite` ou cache utilisateurs dédié** : un périmètre de sync
  supplémentaire à charger, purger et maintenir, pour des noms que
  `expand.members` rapporte déjà ; `emailVisibility = false` rend l'annuaire
  inutilisable pour les emails.
- **`collection.subscribe()` appliquant les événements sans `expand`** :
  `applyIfFresh` met à jour une row existante (expand préservé) ou insère une
  row nouvelle sans `expand`. Une équipe fraîchement rejointe afficherait des
  membres sans nom jusqu'au prochain fetch. Le refetch delta avec `expand`
  est la seule source correcte.
- **Conserver la sync manuelle** : réplique curseur, delta, reconcile et
  garde d'identité dans le store ; chaque évolution du moteur doit être
  recopiée à la main. C'est précisément la dette que cet ADR ferme, sans
  avantage fonctionnel restant.

## Conséquences

- La dette `teams` est fermée : `#loadTeams`, `#revalidateChain` et
  `#identityGeneration` disparaissent ; le store ne porte plus de mécanique de
  fetch propre. `teams` suit les invariants communs (file FIFO par collection,
  génération d'identité, upsert conditionnel, reconcile, curseur monotone) et
  hérite automatiquement des évolutions du moteur.
- Les lectures `teams` entrent dans le seam d'observation : un échec de
  transport allume le badge serveur comme pour les autres collections.
- Le store est renommé `TeamsStore` (`teamsStore`) ; les types
  `EnrichedNativeTeam`, `NativeTeamMember`, `TeamPrefs` et
  `aw_native_team.d.ts` restent le contrat de vue.
- Limite assumée : un `delete` SSE manqué (socket coupée) n'est purgé qu'au
  prochain full — TTL de session, reload, ou `team_left`/`team_joined` via
  `resetCursorAndSync`. La primitive `refresh(id)` (refetch ciblé) reste une
  amélioration future.
- Limite assumée : un renommage d'utilisateur ne bump pas `teams.updated` ;
  `expand.members` reste périmé jusqu'au prochain full de session. C'est la
  même limite que l'annuaire évité, sans son coût.
- Upgrade Dexie v12 : la table enrichie disparaît sans transfert ; l'UI peut
  afficher un état vide jusqu'au premier full, porté par `loading`/skeleton.
- `teams` reste exclue des tombstones serveur (politique full) ; les règles et
  le schéma PocketBase ne changent pas.
