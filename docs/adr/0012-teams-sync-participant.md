# ADR 0012 — `teams` rejoint le moteur de fetch : table brute, vue dérivée, SSE = signal de refetch

> Statut : accepté (07-11-2026). Lève l'exception `teams` de l'ADR 0008
> (exception `recipes`) et complète l'ADR 0001 (curseurs de session),
> l'ADR 0005 (registre), l'ADR 0006 (purge par diff) et l'ADR 0011
> (déclarations realtime).

> Règles opérantes : `svelte-app/src/lib/db-sync/README.md` § Registre de sync et
> § Topic des équipes, et `docs/pocketbase_collections.md` § Collection `teams`.

## Contexte

`teams` était le dernier store hors du moteur `createSyncCollection` : un
`getFullList` manuel, une purge Dexie manuelle, une table `nativeTeams` qui
persistait une forme **enrichie**, une file de revalidation locale et une
relance sur `team_left`/`team_joined`. Chaque évolution du moteur devait être
répliquée à la main.

L'ADR 0008 — exception recipes justifiait l'exception par l'absence d'un hook
`transform` (record brut → forme enrichie). Ce hook n'est pas nécessaire : le
moteur stocke le record serveur brut et le store dérive sa vue avec `bridgeToMap`
+ `$derived`. La condition d'entrée devient un simple champ de cache,
`expand.members`, que la requête de fetch rapporte déjà.

Trois faits du domaine contraignent la décision :

- **Le SSE ne porte pas `expand`.** Appliquer un événement brut laisserait une
  équipe fraîchement rejointe avec des membres sans nom jusqu'au prochain fetch.
- **`owners` est la seule autorité de rôle** ; `members` reste le grant de
  lecture. La vue dérive `roles` de `owners`, jamais d'un champ legacy.
- **Les emails des autres membres sont masqués** : les noms viennent de
  `expand.members`, et le serveur résout une invitation par `userId`.

## Décision

Quatre arbitrages. Le câblage des capacités, les écritures, la déclaration de
session et le pont sont intégralement dans le README db-sync et dans
`docs/pocketbase_collections.md`.

1. **Table brute unique `db.teams`.** `members`/`owners` restent des ids ;
   `expand` est un champ de cache, jamais construit par une écriture, donc jamais
   envoyé à PocketBase. La table enrichie est supprimée sans transfert.
2. **Vue dérivée, pas de `transform`.** Le moteur garde le record serveur, le
   store construit la vue au lecture. Un `transform` ferait entrer un contrat
   d'UI dans le cache et couplerait la vue au moteur.
3. **Participant ordinaire du moteur** (`createSyncCollection`,
   `sessionCursor: true`, `reconcile` par défaut, filtre `members ~ userId`) :
   `teams` hérite de la file, de la génération d'identité, de l'upsert
   conditionnel et du reconcile au lieu de réimplémenter chaque mécanique.
4. **SSE = déclaration de session, signal de refetch, jamais événement brut.**
   Un `delete` purge la ligne locale, `create`/`update` revalident avec `expand` :
   c'est la seule source correcte pour les noms de membres.

Pas d'annuaire `usersLite` : `expand.members` fournit les noms dans la même
requête, et un second périmètre de sync coûterait plus qu'il n'apporterait.
`owners` reste la seule autorité, les emails masqués interdisant la résolution
par email.

## Amendement 07-11 — version du pont étendue à `expand`

`bridgeToMap` sautait les rows dont le couple `(updated, _rev)` était inchangé,
alors que `expand.members` change sans bump d'`updated` : la vue restait périmée
au lendemain d'un create. Le pont accepte désormais une clé `version` que
`TeamsStore` étend aux `id:name` des membres. Le détail et la nouvelle borne
(prochain fetch `teams`) sont dans le README db-sync § Lectures réactives.

## Alternatives rejetées

- **Hook `transform` record brut → forme enrichie dans le moteur** : couplerait
  chaque évolution de la vue au moteur et devrait reconstruire `expand`.
- **Table enrichie persistée** : deux sources de vérité, purge manuelle, et
  aucune place pour le reconcile ni l'upsert conditionnel.
- **Annuaire `usersLite`** : périmètre de sync supplémentaire pour des noms déjà
  portés par `expand.members`, et `emailVisibility = false` le rend inutilisable
  pour les emails.
- **`collection.subscribe()` appliquant les événements sans `expand`** : une
  équipe fraîchement rejointe afficherait des membres sans nom.
- **Conserver la sync manuelle** : répliquer curseur, delta, reconcile et garde
  d'identité dans le store, précisément la dette que cet ADR ferme.

## Conséquences

- La dette `teams` est fermée : le store ne porte plus de mécanique de fetch
  propre et hérite des évolutions du moteur.
- Les lectures `teams` entrent dans le seam d'observation : un échec de
  transport allume le badge comme pour les autres collections.
- Limite assumée : un `delete` SSE manqué n'est purgé qu'au prochain full
  (TTL, reload ou `resetCursorAndSync`) ; la primitive `refresh(id)` reste une
  amélioration future.
- Limite assumée : un renommage d'utilisateur ne bump pas `teams.updated` ; la
  borne est désormais le prochain fetch `teams` (voir l'amendement).
