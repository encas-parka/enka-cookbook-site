# Schéma PocketBase ↔ API rules

> État des lieux au 24-10-2026 (worktree `enka-cookbook-mig`, phase 1) ;
> sync `teams` mise à jour le 07-11-2026 ; avis et notes de recettes le
> 14-11-2026 ; prix des ingrédients le 25-11-2026 ; catalogue matériel le
> 11-12-2026 ; règles de traversée
> multi-racine corrigées le 10-12-2026 (migration `1796897051`) ; besoins
> génériques matériel et matériel de recette le 20-12-2026 ; pages
> publiques d'équipes le 24-12-2026.
> Méthode : extraction directe de `_collections` dans `pocketbase/pb_data/data.db`,
> croisée avec l'usage runtime (stores, services, hooks JSVM, routes).
> Ce document signale les **champs et collections inutilisés** et les points
> **surprenants** du couplage schéma / règles / app. Les règles font foi dans
> `pocketbase/pb_migrations/` ; `.agents/plans/1_pocketbase-schema.md` en décrit
> le modèle d'ensemble.

Scope: schéma des collections, règles API, champs morts et asymétries, hooks et
routes serveur, checklist d'ajout au sync. Lire avant d'écrire une migration ou
de toucher une règle.
Maintenance: mettre à jour à chaque migration qui change une collection, une
règle ou un hook.

Les flux métier (stock, emprunts, ingrédients, RSVP, références faibles,
suppressions) vivent dans [pocketbase-flux-metier.md](pocketbase-flux-metier.md) ;
les avis, les notes et l'historique des recettes dans
[avis-et-notes.md](avis-et-notes.md).

## Vue d'ensemble

18 collections applicatives (+ `users` built-in), plus `ingredient_prices`,
`ingredient_nutrition`, `materiel_catalog`, `mailings`, `team_pages` et
`team_contact_requests` (hors sync). Modèle d'accès dominant : règles OR
participant (`?~` sur traversée de relation multi, `~` sur champ multi
direct, `=` sur relation mono). Le `~` direct sur un champ multi est un LIKE
sur le JSON des ids (non indexable) ; sur une traversée à racine multiple il
serait un match-all et est donc proscrit (voir § Notes de lecture). Index de
requête posés par le snapshot (delta sync `updated`, composites
`(eventId, updated)`, `share_links (target_id, link_type)`).

| Collection         | Sync app                       | Règles (résumé)                                                                                                                                                                  |
| ------------------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `events`           | EventsStore                    | membres/guests/créateur sur list/view/update ; create = self ; delete = créateur                                                                                                 |
| `teams`            | TeamsStore (table brute)       | lecture = membres ; update/delete = owners ; create = owners + membres = self                                                                                                    |
| `products`         | ProductsStore                  | via `eventId.*` ; unique `(eventId, productName)`                                                                                                                                |
| `purchases`        | ProductsStore                  | via `eventId.*`                                                                                                                                                                  |
| `event_materiel`   | EventMaterielStore             | via `eventId.*`                                                                                                                                                                  |
| `event_todos`      | EventTodosStore                | via `eventId.*` (membre/invité/créateur)                                                                                                                                         |
| `materiel`         | MaterielStore                  | owner ou équipe                                                                                                                                                                  |
| `materiel_loan`    | MaterielStore                  | emprunteur / équipe propriétaire ; create = responsable ou équipe                                                                                                                |
| `recipes`          | RecipesStore                   | **lecture publique** (list/view vides) ; update = créateur, `permissionWrite ~` ou participant d'un `eventIds` lié — non-auteur : `createdBy`/`permissionWrite`/`eventIds` figés |
| `recipe_reviews`   | service `pb-reviews`           | lecture publique hors brouillon ; create = auteur revendiqué ; update = auteur ; delete = auteur ou créateur de la recette                                                       |
| `recipe_stats`     | service `pb-reviews`           | **lecture publique** ; écriture serveur uniquement (`null`)                                                                                                                      |
| `recipe_revisions` | lecture à la demande (éditeur) | lecture = authentifié ; écriture serveur uniquement (`null`) — hook d'update des recettes                                                                                        |
| `ingredients`      | RecipeDataStore                | **lecture publique** ; écriture authentifiée                                                                                                                                     |
| `ingredient_prices`| lecture à la demande (hors sync) | **lecture publique** ; écriture serveur uniquement (`null`) ; unique `(ref, country, quality)`                                                                                  |
| `ingredient_nutrition`| lecture à la demande (hors sync) | **lecture publique** ; écriture serveur uniquement (`null`) ; unique `ref`                                                                                                      |
| `materiel_catalog`  | cache public Dexie (hors sync)   | **lecture publique** ; écriture serveur uniquement (`null`) ; unique `slug` ; `ref` auto-référent (profondeur 1)                                        |
| `categories`       | RecipeDataStore                | **lecture publique** ; create authentifié ; **update/delete : None**                                                                                                             |
| `teamdocs`         | TeamdocsStore                  | team OU event (membres/guests/créateur)                                                                                                                                          |
| `locks`            | pb-locks.ts (PK directe)       | auth ; update = owner ou lock vide/expiré (takeover)                                                                                                                             |
| `share_links`      | pb-invitations.ts              | strictement `createdBy =`                                                                                                                                                        |
| `deletions`        | canal `deletions`              | lecture par grant ; écriture `null`                                                                                                                                              |
| `mailings`         | console superuser (hors sync)  | 5 règles `null` — lecture/écriture superuser uniquement ; envoi par hook sur transition de statut                                                                                |
| `team_pages`       | service `pb-team-pages` (hors sync) | lecture/écriture owners seuls (`team.owners ~`) ; `delete: null` ; aucune règle anonyme — lecture publique par routes HTML serveur                                          |
| `team_contact_requests` | service `pb-contact-requests` (hors sync) | lecture/statut membres (`team.members ~`) ; `create: null` (route POST publique) ; `replies` et champs visiteur figés ; `delete` owners                             |

## Modèle de règles API

Les règles sont écrites **exclusivement** par la migration de
`pocketbase/pb_migrations/`, appliquée au boot : c'est la source de vérité. La
table ci-dessus résume ; cette section donne le modèle et les prédicats par
famille.

### Principes

- **Authentification requise partout**, sauf la lecture publique de `recipes`,
  `ingredients`, `categories`, `recipe_stats`, `ingredient_prices` et
  `ingredient_nutrition` (`listRule`/`viewRule` vides = accès anonyme), et
  celle des avis de recettes publiées
  (`@request.auth.id != "" || recipe.draft != true`).
- **Prédicat participant** (event et ses enfants) : membre d'une équipe
  (`teams.members ?~` sur `events`, racine multi ; `?~` aussi sous
  `eventId.teams.members` chez les enfants), invité (`guestUsers ~`, champ
  multi direct), ou créateur (`createdBy =`). Les enfants le rejouent via
  `eventId.*` ; `teamdocs` ajoute `teamId.members ~` (racine mono, feuille
  multi → LIKE). C'est la **garde serveur grossière de visibilité** (ADR 0002) ;
  le droit d'édition produit est côté client
  `EventsStore.svelte.ts::canUserEditEvent` (créateur + participants
  confirmés), appliqué à la modale d'édition, au partage et à `listedPublicly`
  (ADR 0028 § Conséquences) ; `eventIsEditableByUser` (`recipe-share-view.ts`)
  gouverne le grant de recette par audience, pas l'édition d'un événement.
- **Garde d'identité au create** : le client revendique sa propre identité
  (`@request.body.createdBy = @request.auth.id`, ou `userId` /
  `responsibleId` selon la collection).
- **Aucun champ d'emails dénormalisé** : la visibilité invité est une relation
  (`events.guestUsers`), l'état RSVP un json (`events.contributors`, non
  traversable par le moteur de règles). Il n'y a pas de `guestEmails` ni de
  `joinToken` :
  le partage est un record `share_links` dont l'`id` sert de token.

### Règles par famille

- **`events`** — `list`/`view`/`update` = prédicat participant
  (`teams.members ?~ auth` — `?~` car la racine `teams` est multi ; `~` serait
  match-all sur un event multi-équipes) ; `create` =
  `@request.body.createdBy = auth` ; `delete` = `createdBy = auth`.
- **`products`, `purchases`, `event_materiel`, `event_todos`** — les 5 règles :
  `@request.auth.id != "" && (eventId.teams.members ?~ auth || eventId.guestUsers
~ auth || eventId.createdBy = auth)`. Le `?~` porte sur la traversée `eventId`
  (mono) → `teams` (multi) : sans lui, un event à deux équipes masquerait ses
  enfants au membre d'une seule équipe. Le snapshot porte encore `~` sur ces
  25 occurrences ; la migration de suivi `1796897051` les corrige au boot.
- **`teamdocs`** — 5 règles = `teamId.members ~ auth` (LIKE sur champ multi
  direct, racine mono) OU prédicat participant via `eventId` (`?~`) ; le
  `create` évalue la clause team sur `@request.body.teamId` (le record
  n'existe pas encore).
  **Contenu** : `content` est limité à **10 000 points de code** (runes) —
  le snapshot porte `max: 10000` sur le champ `teamdocs.content`. Le client
  applique la même limite (`TEAMDOC_CONTENT_MAX_LENGTH` dans
  `$lib/utils/teamdocs.ts`) et compte en points de code, car `String.length`
  compte les unités UTF-16 (un emoji vaut 2) là où le serveur en compte 1.
- **`recipes`** — lecture publique ; `create` = `@request.body.createdBy =
auth` (peut pré-remplir `eventIds`) ; `update` = créateur, collaborateur
  (`permissionWrite ~ auth`) ou participant d'un event lié
  (`eventIds.guestUsers ?~ auth || eventIds.teams.members ?~ auth`), avec
  gardes `:changed` sur `createdBy`/`permissionWrite`/`eventIds` pour les
  non-auteurs (compatibles avec l'envoi du record complet) ; `delete` =
  créateur, plus la garde de menu (hook `recipe-delete-guard.pb.js`).
- **`recipe_reviews`** — `list`/`view` = `@request.auth.id != "" ||
recipe.draft != true` (les brouillons restent réservés aux connectés) ;
  `create` = garde d'identité (`@request.body.createdBy = auth`) et exigence
  d'un contenu (`rating > 0 || comment != ""`) ; `update` = `createdBy = auth` ;
  `delete` = `createdBy = auth || recipe.createdBy = auth`.
- **`recipe_stats`** — `list`/`view` vides (public) ; `create`/`update`/
  `delete` = `null` (hooks serveur uniquement).
- **`ingredients`** — lecture publique ; `create`/`update`/`delete` =
  authentifié.
- **`categories`** — lecture publique ; `create` = authentifié ; `update`/
  `delete` = `null` (superuser/migrations).
- **`teams`** — voir § Collection `teams` — autorité `owners`.
- **`materiel`** — `list`/`view`/`update` = `ownerUser = auth || teamId.members
~ auth` ; `create` = `@request.body.teamId.members ~ auth ||
@request.body.ownerUser = auth`, plus la garde `@request.body.createdBy =
auth` ; `delete` = `createdBy = auth || teamId.members ~ auth`.
- **`materiel_loan`** — `list`/`view`/`update` = `borrowerUser = auth ||
ownerId.members ~ auth` ; `create` = `@request.body.responsibleId = auth ||
@request.body.ownerId.members ~ auth` ; `delete` = `createdBy = auth ||
ownerId.members ~ auth`.
- **`locks`** — `list`/`view`/`delete` = authentifié ; `create` =
  `@request.body.userId = auth` ; `update` = détenteur, lock libéré (`userId =
""`) ou expiré (`expiresAt < @now`).
- **`share_links`** — strictement `createdBy = auth` sur les 5 règles ;
  `create` ajoute `@request.body.createdBy = auth`.
- **`deletions`** — `list`/`view` = grant de lecture (users/teams/event/
  `publicData`) ; `create`/`update`/`delete` = `null` (hooks serveur
  uniquement). Les deux clauses de traversée multi (`event.teams.members`,
  `teams.members`) utilisent `?~` depuis la migration `1796897051` ; `users ~`
  reste un LIKE sur champ multi direct.

### Le snapshot fait foi

`1796832300_collections_snapshot.js` porte l'état complet du schéma — champs,
règles, index, options d'auth et templates email — et s'applique au premier boot
d'une base neuve. Les migrations antérieures ont été aplaties le 09-12-2026,
avant le cutover ; leur chronologie et le détail de chaque durcissement restent
lisibles dans l'historique git (`git log -p -- pocketbase/pb_migrations`). Les
arbitrages qu'elles portent vivent dans les ADR : RSVP client
([ADR 0002](adr/0002-client-side-rsvp.md)), suppressions
([ADR 0006](adr/0006-delete-semantics-tombstones.md)), avis et notes
([ADR 0013](adr/0013-recipe-reviews.md)), suppression de compte
([ADR 0014](adr/0014-suppression-de-compte.md)), prix
([ADR 0019](adr/0019-prix-estimation-graduee.md),
[ADR 0020](adr/0020-prix-donnees-separees-publiques.md)).

Le correctif `1796897051_rule-multi-root-any-element.js` est postérieur au
snapshot et s'applique **après** lui sur toute base, neuve ou déjà migrée : le
snapshot n'est pas réécrit (il a déjà été joué au cutover). Son `up` remplace
`~` par `?~` sur les 25 traversées `eventId.teams.members` de `products`,
`purchases`, `event_materiel`, `event_todos` et `teamdocs`, et sur les deux
clauses `event.teams.members` / `teams.members` de `deletions` ; son `down`
restitue l'état antérieur. Les règles décrites dans ce document sont celles
**après** correctif. Sur une base déjà au snapshot, l'ordre est donc
snapshot → correctif, sans réécriture de l'historique.

Une base de dev existante se resynchronise en deux gestes :

```bash
./pocketbase/pocketbase migrate history-sync --dir=pocketbase/pb_data \
  --migrationsDir=pocketbase/pb_migrations
```

puis un boot normal (le snapshot s'applique en mode *extend* : il ajoute et met
à jour, ne supprime rien, conserve les ids et les données).

### Notes de lecture

- **`~` sur un champ multi direct** (`teams.members`, `guestUsers`,
  `users`, `@request.body.owners`, …) est un LIKE sur le JSON des ids :
  « au moins un », non indexable.
- **`~` sur une traversée à racine multiple** (`eventId.teams.members`,
  `event.teams.members`, où `teams` est une relation multi) est un
  **match-all** : le record ne passe que si *chaque* élément de la racine
  satisfait le prédicat. Un event à deux équipes masque alors ses enfants à
  un membre d'une seule équipe — sur-restriction, pas fuite.
- **`?~` est any-element** : le record passe dès qu'un élément correspond.
  C'est l'opérateur requis sur ces traversées ; le `~` y est proscrit. Une
  racine mono dont la feuille est multi (`teamId.members`,
  `eventId.guestUsers`) retombe dans le cas du LIKE direct.
  Mesure : event `[T1, T2]`, A membre de T1 seul — `~` rend 404 en lecture
  directe et une liste vide ; `?~` rend 200 avec le bon id, indépendamment
  de l'ordre des équipes. Correctif : migration `1796897051`.
- L'opérateur `?=` est cassé dans ce projet : les règles utilisent `~` sur
  les champs multi directs et `?~` sur les traversées multi. Index de
  requête : voir la vue d'ensemble et le snapshot.
- Un update/delete refusé par une règle répond **404** (leak-protection).
  Côté client : un `update` re-fetch (`getOne`) pour trancher — record resté
  lisible → perte d'accès en écriture (`RecordWriteDeniedError`, copie locale
  conservée, canal silencieux) ; record disparu → suppression réelle
  (`RecordDeletedError`, purge locale). Un `remove` traite le 404 comme
  idempotent (déjà supprimé).
- Les superusers (Admin UI) **contournent** les API rules : une règle `null`
  signifie « superuser/migrations uniquement ».

## Collection `teams` — autorité `owners`

Depuis le durcissement des rôles, l'autorité d'équipe est portée par la
relation `owners` (users, multi, `maxSelect: 999`) :

| Règle    | Valeur                                                                                                          |
| -------- | --------------------------------------------------------------------------------------------------------------- |
| `list`   | `@request.auth.id != "" && members ~ @request.auth.id`                                                          |
| `view`   | `@request.auth.id != "" && members ~ @request.auth.id`                                                          |
| `create` | `@request.auth.id != "" && @request.body.owners ~ @request.auth.id && @request.body.members ~ @request.auth.id` |
| `update` | `@request.auth.id != "" && owners ~ @request.auth.id`                                                           |
| `delete` | `@request.auth.id != "" && owners ~ @request.auth.id`                                                           |

Invariants :

1. **`owners ⊆ members`** — un owner est toujours membre ; `members` reste la
   relation utilisée par les règles des collections enfants (`events`,
   `materiel`, `teamdocs`, …).
2. **Source unique** — `owners` est la seule source des rôles ; le client
   dérive l'affichage `owner` / `member`.
3. **Au moins un owner** pour toute équipe non vide à l'issue de l'import. Une
   équipe sans membre peut avoir `owners = []` (équipe orpheline).
4. **Sortie** — `update` owner-only bloque le départ volontaire d'un membre ;
   il passe par la route serveur `leave-team`, qui vérifie l'appartenance et
   le statut de dernier owner.

**Sync.** `TeamsStore` déclare `teams` via `createSyncCollection`
(`sessionCursor`, `reconcile` par défaut). La table locale `db.teams` stocke le
record brut — `members`/`owners` en ids, `expand.members` en **champ de cache**
— et le fetch est filtré `members ~ userId`. La vue `EnrichedNativeTeam` est
dérivée (`bridgeToMap` + `$derived`), jamais persistée ; le SSE `teams/*` est un
signal de refetch (un `delete` purge la ligne locale). `expand` n'est jamais
renvoyé vers PocketBase.

`owners` provient **exclusivement du pipeline Appwrite → PB** : la migration
ne lit ni `roles` ni `createdBy` et n'écrit aucune donnée. Sur une base déjà
peuplée, les équipes restent sans owner jusqu'au rejeu du pipeline — la
reprise est un rejeu, pas un backfill. Les champs `createdBy` et `roles` sont
supprimés du schéma (la down migration les recrée vides, sans données).

`isPublic` reste **dormant** : aucune règle ne l'utilise et aucune UI ni store
ne l'écrit (`CreateTeamModal`, `TeamDetailModal.saveSettings`,
`TeamsStore.createTeam/updateTeam` n'écrivent que `name`/`description`, figé
par les tests `native-teams-store-owners.test.ts`,
`CreateTeamModal.test.ts`, `TeamDetailModal.test.ts`) — une équipe « publique »
reste visible de ses seuls membres. Le champ n'est réutilisé par aucune
fonctionnalité : la page publique d'équipe vit dans sa collection dédiée
`team_pages` (ci-dessous).

`city` a été **retirée** de `teams` par la migration
`1797800400_team_pages_public_identity.js` : l'identité publique (nom, ville,
département, annonces) vit désormais sur `team_pages`. La migration backfill
les pages existantes depuis `teams.name`/`teams.city` (champ vide seulement,
équipe lisible) avant le retrait ; la ville Appwrite d'une équipe n'est donc
pas reportée au cutover (`scripts_dev/2-transform-data.ts` ne la produit
plus).

## Collection `materiel_loan` — traçabilité des acteurs

Migration `1796910800` (postérieure au snapshot, jamais réécrit) : trois champs
sur une collection déjà synchronisée — aucun changement de règle API.

| Champ            | Type                | Rôle                                                                                                                                 |
| ---------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `modifications`  | json, non requis    | Journal append-only `{entryId, at, actorId, actorName, action}` des modifications par un acteur tiers — **sans détail de diff**. Vocabulaire : `amended`, `accepted`, `event_reduced` (posé uniquement par la route de réduction en interne — jamais par un client via l'API, voir ci-dessous). |
| `completedById`  | relation `users`, simple, optionnelle | Qui a clos le prêt (patron `responsibleId`, `cascadeDelete: false`).   |
| `completedByName` | texte              | Snapshot du nom de qui a clos (patron `responsibleName`).                 |

`completedAt` existait déjà dans le snapshot (date optionnelle, jamais posée
en runtime) : il est réhabilité, **sans backfill** — un prêt clos avant la
migration garde le trio vide (abstention historique, jamais déduit des autres
champs). Sémantique du tampon : rempli à toute clôture, **responsable inclus**
(`null`/vide = inconnu ou historique, jamais « clos par le responsable »
déduit) ; c'est l'affichage qui filtre le responsable si besoin, pas le
stockage. `returnedAt` reste distinct : le fait du retour seul (même instant
que `completedAt` quand le retour clôt le prêt).

**Hook `materiel-loan-trace.pb.js`** (`onRecordUpdateRequest`, module pur
`lib/materiel-loan-trace.js`) — l'autorité, quel que soit le client :

- **Journal** : lecture-fusion-écriture **atomiques** — le hook enveloppe
  relecture, fusion et `e.next()` dans `e.app.runInTransaction` (app
  transactionnelle assignée à `e.app` avant la relecture du stocké frais) :
  deux PATCH concurrents sont sérialisés par la transaction et ne perdent
  plus leurs entrées par écrasement (prouvé par la sonde versionnée
  `scripts_dev/probe-materiel-loan-trace-race.ts` : 8 PATCH concurrents
  borrower/owner, 8 entrées conservées). Le tableau final = stocké intact
  (ordre compris) + **au plus une** entrée nouvelle présentée par le client,
  **reconstruite serveur** : `actorId`/`actorName` forcés depuis la session
  (`e.auth`, nom du compte — jamais d'email stocké), `at` = maintenant
  serveur, `action` **dérivée de la transition constatée** (stocké vs soumis,
  hors `modifications`) : seul le passage du statut à `accepted` vaut
  `accepted`, tout autre changement métier vaut `amended`, aucun changement
  → aucune entrée ajoutée même soumise. L'`action` soumise ne fait jamais
  foi (`accepted` fantôme → `amended` ou rien ; `event_reduced` client →
  action dérivée réelle ; seul le save interne de la route pose
  `event_reduced`). L'`entryId` conservé est celui de la première entrée
  nouvelle valide (chaîne non vide ≤ 64 caractères) — clé d'idempotence du
  rejeu. Suppressions, réordonnancements et réécritures d'entrées existantes
  sont ignorés par la fusion ; une entrée sans `entryId` valide est écartée.
  Champ absent/`null` (ancien client) = `[]` soumis, le stocké est réarmé —
  aucun update légitime cassé.
- **Clôture** : transition vers un statut terminal depuis un non-terminal
  pose le tampon serveur et écrase toute valeur client. Terminaux :
  `completed`/`canceled`/`refused` (les seuls produits par le client) plus
  `returned`/`archived` (terminaux historiques de la phase « Retourné »,
  qu'aucun écrivain actuel ne pose). Déjà clos (terminal → terminal) : le
  tampon stocké est réarmé tel quel. Sortie de terminal (réouverture
  manuelle) ou prêt ouvert : tampon effacé — aucun reste périmé.
- **Superuser** (Admin UI, imports) : aucun forçage — l'auth hors collection
  `users` ne peut pas porter la relation `completedById`, et la maintenance
  n'est pas de la trace applicative (même choix que `recipe-revisions`). Sans
  auth `users`, le hook passe l'update tel quel plutôt que d'imposer un
  acteur invalide. La garantie append-only + atomique vaut donc pour les
  clients `users` via l'API ; le save interne (celui de la route
  `event-loan-reduce`, qui pose elle-même son entrée `event_reduced` hors
  hook de requête) et le superuser restent hors hook, documentés comme tels.

Côté client, `MaterielStore` est l'écrivain unique du payload : entrée de
journal seulement si l'acteur diffère de l'identité de référence
(`responsibleId ?? borrowerUser ?? createdBy`), jamais sur une transition
terminale ; tampon optimiste posé aux trois sites de clôture (le serveur le
re-force). Voir `docs/pocketbase-flux-metier.md` § Cycle de vie des emprunts
pour la sémantique métier (`completedAt` vs `returnedAt`, prêt vidé conservé).

## Collection `ingredient_prices` — hors sync, lecture publique

Une ligne par `ref` × `country` × `quality`, index unique
`idx_ingredient_prices_ref_country_quality`. Produite par
[`scripts_dev/prices/build.ts`](../scripts_dev/prices/build.ts) depuis les
dumps Open Prices, poussée par
[`import.ts`](../scripts_dev/prices/import.ts) (idempotent : une seconde passe
n'écrit rien). Schéma : collection `ingredient_prices` du snapshot.
L'import filtre le seed sur le catalogue `ingredients` et ne purge que les
refs mortes (voir [`doc_migrationPb.md`](../scripts_dev/doc_migrationPb.md),
phase E).

- Règles : `listRule` / `viewRule` vides ; `create` / `update` / `delete` à
  `null` (superuser et migrations seulement).
- **Hors moteur de sync, lecture publique, cache Dexie public côté app** : ni
  tombstone, ni inscription au registre. Le calcul du coût la lit en cache-first
  et la rafraîchit en arrière-plan ; le cache survit hors ligne et n'est jamais
  purgé aux transitions d'identité.
- Piège PocketBase : pas de `null` dans un champ number. En régime `CATEGORY`,
  `productCount` vaut `null` dans le seed et `0` en base ; l'import traite
  `null ↔ 0` comme égal — sinon chaque passe produirait des mises à jour
  infinies. Ce compteur reste dans la collection pour l'audit ; l'app ne le lit
  pas.
- Un ré-import ne réécrit `updated` que sur les lignes dont un champ change
  (`computedAt` à chaque build).

Contrat de données, sémantique des grades et limites :
[`ingredient-prices.md`](ingredient-prices.md). Arbitrages :
[ADR 0019](adr/0019-prix-estimation-graduee.md) et
[ADR 0020](adr/0020-prix-donnees-separees-publiques.md).

## Collection `ingredient_nutrition` — hors sync, lecture publique

Une ligne par `ref`, index unique `idx_ingredient_nutrition_ref`. Produite par
[`scripts_dev/nutrition/build.ts`](../scripts_dev/nutrition/build.ts) et poussée
par [`scripts_dev/nutrition/import.ts`](../scripts_dev/nutrition/import.ts),
idempotent. Schéma : collection `ingredient_nutrition` du snapshot.

- L'import **filtre le seed sur le catalogue** : une ligne dont la `ref`
  n'existe pas dans `ingredients` est ignorée. Le prune ne supprime que ces
  lignes mortes ; une ligne valide au catalogue mais absente du seed est
  conservée (transfert de fusion).

- Règles : `listRule` / `viewRule` vides ; `create` / `update` / `delete` à
  `null` (superuser et migrations seulement).
- **Hors moteur de sync, lecture publique, cache Dexie public côté app** : ni
  tombstone, ni inscription au registre. La fiche recette la lit en cache-first
  et la rafraîchit en arrière-plan ; le cache survit hors ligne et n'est jamais
  purgé aux transitions d'identité, comme pour les prix.
- `values` est un **JSON** : PocketBase ne stocke pas `null` dans un champ
  number, et `0` ne doit pas confondre « non mesuré » avec « nul ». Le client
  propage le `null` jusqu'à l'affichage.
- `state`, `method`, `sourceId` et les notes de décision restent dans la
  curation, jamais en base.

Contrat de données, sémantique des grades et limites :
[`ingredient-nutrition.md`](ingredient-nutrition.md).

## Collection `materiel_catalog` — hors sync, lecture publique, main + variantes

Catalogue matériel curé (ADR 0022) : une ligne par entrée, `slug` stable
(index unique `idx_materiel_catalog_slug`), `name` riche humain, `type`
nominal (select des 8 types), `aliases` JSON (mains et variantes — pont de
recherche seul, jamais appariement ; ADR 0022), `ref`
relation simple optionnelle auto-référente vers le main (index
`idx_materiel_catalog_ref`, profondeur 1 : `ref` vide = main ou standalone).
Source de vérité versionnée : `svelte-app/src/lib/constants/materiel-catalog.ts`,
projetée par [`scripts_dev/materiel-catalog/import.ts`](../scripts_dev/materiel-catalog/import.ts)
(upsert par slug — mains d'abord, puis variantes avec `ref` résolu — prune des
lignes mortes, idempotent ; rejet des cibles non locales sans `--allow-remote`).

- Règles : `listRule` / `viewRule` vides ; `create` / `update` / `delete` à
  `null` (superuser et seed uniquement). Aucune écriture utilisateur.
- **Hors moteur de sync, cache Dexie public** (`materielCatalog`, schéma v14,
  clé métier `slug`) : ni registre, ni tombstone, jamais purgé aux transitions
  d'identité — même patron que `ingredient_prices`. Le service
  `pb-materiel-catalog` lit cache-first et ne rafraîchit le réseau que depuis
  un handler (jamais un `$effect` lecteur) ; la source TS sert de repli.
- **Main cross-type** : un main peut porter un type nominal neutre différent de
  celui d'une variante (« Gamelle » `cooking` / « Marmite Bain-Marie » `gaz`) ;
  le type utile est celui de la variante et aucune surface ne filtre une
  déclaration par le type du main.
- `catalogRef` (slug, texte optionnel) posé par la migration `1796920000` sur
  `materiel` et `event_materiel` : dérivé du nom exact à la création par les
  stores, vide hors catalogue. **Aucun backfill des inventaires existants** :
  la requalification des lignes préexistantes (renommages et item absorbé de
  la curation) est consignée pour un chantier séparé, jamais exécutée ici.
- **Besoins génériques hors collection** : « Four » et « Friteuse » vivent
  dans la source TS compagnon
  `svelte-app/src/lib/constants/materiel-generic-needs.ts`
  (`MATERIEL_GENERIC_NEEDS`), jamais en lignes `materiel_catalog`, ni seed,
  ni cache Dexie. `type: "other"` en données, champ `couvre` séparé de `ref`
  (familles de mains couvertes, variantes incluses, profondeur 1 inchangée).
  Ce sont des **besoins** : sélectionnables en recette et en déclaration de
  besoin événement, jamais proposés à l'inventaire d'équipe (ADR 0024).

Arbitrage complet (règle des trois questions, matrice descendante) :
[ADR 0022](adr/0022-catalogue-materiel-main-variantes.md) ; besoins génériques :
[ADR 0024](adr/0024-besoins-generiques-materiel.md).

## Collection `team_pages` — hors sync, page publique d'équipe

Une ligne au plus par équipe (index unique `idx_team_pages_team`), un slug
public unique et immuable (index unique `idx_team_pages_slug`, pattern
`^[a-z0-9]+(-[a-z0-9]+)*$`, max 60). Migrations `1797800000_team_pages.js`,
`1797800400_team_pages_public_identity.js` et
`1797800600_team_pages_summary_events_toggle.js`. **Hors moteur de sync**
(ADR 0027) : ni registre, ni tombstone, ni table
Dexie ; service direct `svelte-app/src/lib/services/pb-team-pages.ts` + store
mémoire TTL 60 s (`TeamPageStore.svelte.ts`, vidé au changement d'identité).
La suppression d'une équipe purge ses `team_pages`
(`cascade-delete-teams.pb.js`).

La page est un **objet public à part entière** : son rendu ne lit plus aucun
champ de `teams` (`name`, `city`, `department`, `annonces`, `region`, `summary`,
`body` viennent tous de la page) ; la relation `team` ne sert qu'à
l'appartenance (règles API owners), au slug de création, au `lastmod` du
sitemap et aux données internes (owners de l'aperçu, emails de contact).

| Champ               | Type                | Rôle / contrainte                                                                                                              |
| ------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `team`              | relation mono `teams` | requis ; immuable sur update                                                                                                  |
| `slug`              | text                | requis, unique, pattern ci-dessus, max 60 ; **généré côté serveur** à la création (`teams.name`), immuable ensuite           |
| `published`         | bool                | défaut faux ; **forcé faux à la création** (la publication est une écriture explicite `published = true`)                      |
| `name`              | text                | max 50 ; nom public affiché (page, annuaire, titre, JSON-LD, merci) ; **requis pour publier**                                 |
| `city`              | text                | max 50 ; ville publique (titre, meta, annuaire, JSON-LD `addressLocality`)                                                    |
| `department`        | text                | max 60 ; libellé libre du département tel que saisi (ex. Gironde), aucune liste serveur ; omis des meta s'il est vide         |
| `annonces`          | text                | max 1200 ; annonces multi-ligne optionnelles, section « Annonces » juste après « À propos »                                   |
| `summary`           | text                | max 250 ; résumé public (meta description, carte d'annuaire)                                                                    |
| `body`              | text                | max 2000 ; présentation publique en texte simple (paragraphes sur lignes vides)                                               |
| `contactEmail`      | email               | adresse de réponse de l'équipe ; requis pour publier **si le formulaire est actif** ; jamais rendu sur la page publique       |
| `contactFormEnabled`| bool                | défaut effectif vrai (posé par le hook de création sauf `false` explicite) ; faux = page publiée sans section de contact et routes `/contact` et `/merci` en 404 |
| `publicEventsEnabled`| bool               | défaut effectif vrai (posé par le hook de création sauf `false` explicite ; backfill vrai) ; faux = bloc « Nos prochaines cantines » absent de la page publique et événements exclus du `<lastmod>` |
| `region`            | select mono         | 18 régions françaises (slugs ci-dessous) ; facultative, y compris à la publication ; utilisée par le filtre par région de l'annuaire |
| `created`/`updated` | autodate            | —                                                                                                                              |

Régions (`region`) : `auvergne-rhone-alpes`, `bourgogne-franche-comte`,
`bretagne`, `centre-val-de-loire`, `corse`, `grand-est`, `hauts-de-france`,
`ile-de-france`, `normandie`, `nouvelle-aquitaine`, `occitanie`,
`pays-de-la-loire`, `provence-alpes-cote-d-azur`, `guadeloupe`, `guyane`,
`martinique`, `mayotte`, `la-reunion`.

Règles API (owners seuls — aucune règle anonyme, la lecture publique passe par
les routes HTML serveur qui contournent les règles via `$app`) :

| Règle    | Valeur                                                                                     |
| -------- | ------------------------------------------------------------------------------------------ |
| `list`   | `@request.auth.id != "" && team.owners ~ @request.auth.id`                                 |
| `view`   | idem `list`                                                                                |
| `create` | `@request.auth.id != "" && @request.body.team.owners ~ @request.auth.id`                   |
| `update` | `@request.auth.id != "" && team.owners ~ @request.auth.id && @request.body.slug:changed = false && @request.body.team:changed = false` |
| `delete` | `null` — suppression réservée au superuser ; masquer (`published = false`) est le geste courant |

Hooks (`pocketbase/pb_hooks/team-pages.pb.js`, tag `team_pages`) :

- **`onRecordCreateRequest`** : force `slug = slugify(teams.name)` (patron
  `lib/team-page-slug.js` — NFD/diacritiques → ASCII minuscules, `-`, troncature
  ≤ 60, repli `equipe`, slugs réservés `contact`/`merci` suffixés, collision →
  `-2`, `-3`… calculée sur la base unique), force `published = false` et pose
  `contactFormEnabled = true` et `publicEventsEnabled = true` sauf envoi
  explicite de `false`. Mesuré sur 0.41.1 : s'exécute avant la validation du
  champ requis, tout `slug` client est ignoré ; le superuser passe aussi par le
  hook.
- **`onRecordValidate`** (toute sauvegarde) : bornes `name` ≤ 50, `city` ≤ 50,
  `department` ≤ 60, `annonces` ≤ 1200, `summary` ≤ 250, `body` ≤ 2000 ;
  `published = true` exige un `name` non vide (message « Renseignez un nom
  public pour publier la page. ») et, si `contactFormEnabled = true`, un
  `contactEmail` non vide et valide (format simple, sans CR/LF, ≤ 254 —
  `lib/public-base-url.js::isValidEmailAddress`) ; la `region` reste
  facultative à la publication ; `slug` et `team` immuables sur update
  (comparaison à `record.original()`) ; rejet `throw new
  BadRequestError(message)` → HTTP 400 + message (`ValidationError` non
  utilisé). Formulaire désactivé : `contactEmail` non requis pour publier.
  `name`, `city`, `department` et `annonces` restent facultatifs au brouillon.

## Collection `team_contact_requests` — hors sync, demandes de contact

Une ligne par demande de contact envoyée depuis une page publique. Index
`idx_team_contact_requests_team_updated (team, updated)`. Migrations
`1797800100_team_contact_requests.js` et
`1797800500_team_contact_request_type.js` (type de demande et champs
d'événement, aucune règle API modifiée). **Hors moteur de sync** (ADR 0027) :
service direct `svelte-app/src/lib/services/pb-contact-requests.ts` + store
mémoire TTL 60 s (`ContactRequestsStore.svelte.ts`, vidé au changement
d'identité) ; aucun email de visiteur dans Dexie ; aucune tombstone
(suppression réelle). La suppression d'une équipe purge ses demandes
(`cascade-delete-teams.pb.js`).

| Champ           | Type          | Rôle / contrainte                                                                                     |
| --------------- | ------------- | ------------------------------------------------------------------------------------------------------- |
| `team`          | relation mono `teams` | requis (équipe destinataire)                                                                   |
| `senderName`    | text          | requis, max 100                                                                                        |
| `senderEmail`   | email         | requis ; borne 254 portée par la validation de route (`lib/team-contact.js::isValidEmail`)             |
| `message`       | text          | requis, max 4000                                                                                       |
| `requestType`   | select mono   | `event`, `other` ; facultatif — défaut effectif `other` si vide/absent (enregistrements antérieurs)    |
| `eventDate`     | date          | date de l'événement proposé ; requise pour `requestType = "event"`, jetée sinon                        |
| `eventCovers`   | number        | entier 0..10000 ; `0` ou absent = non renseigné ; optionnel                                            |
| `eventLocation` | text          | lieu de l'événement proposé ; optionnel, max 200                                                       |
| `status`        | select mono   | `new`, `read`, `answered`, `archived` ; requis, `new` à la réception                                   |
| `replies`       | json          | append-only `{ at, byName, body, emailOk }` ; pas de défaut en schéma : posé `[]` explicitement à l'écriture |
| `created`/`updated` | autodate  | `updated` est rafraîchi à toute sauvegarde (réponse, changement de statut) — base de la rétention    |

Règles API :

- `list` / `view` : `@request.auth.id != "" && team.members ~ @request.auth.id`.
- `create` : `null` — seule la route POST publique écrit via `$app.save`.
- `update` : membres + champs figés (`@request.body.team:changed = false`,
  `senderName`, `senderEmail`, `message`, `replies` :changed = false) +
  transitions de `status` : inchangé, `new → read` (`@request.body.status =
  "read" && status = "new"`), `→ archived` depuis tout état non archivé.
  `answered` n'est posé que par la route de réponse (qui contourne les règles),
  aucun retour depuis `archived`. L'update partiel `{ status: "read" }` fonctionne ;
  un record complet dont `replies` est périmé est refusé. Les quatre champs
  `requestType`/`eventDate`/`eventCovers`/`eventLocation` ne figurent pas
  dans la clause `:changed` de l'`updateRule` (règle inchangée à
  l'ajout) : ils sont écrits par la route publique, et un update API par un
  membre peut les modifier.
- `delete` : `@request.auth.id != "" && team.owners ~ @request.auth.id`
  (owners seuls ; effacement réel).

Cron `purge_team_contact_requests` (`30 3 * * *`, `team-contact.pb.js`,
déclenchement manuel `POST /api/crons/purge_team_contact_requests` → 204) :
suppression par lots de 500 des demandes dont `updated < cutoff` (cutoff =
maintenant − 365 jours, `lib/team-contact.js::computeRetentionCutoff`, format
PocketBase à espace). Lecture retenue de la rétention : `updated` suit la
dernière écriture, changement de statut compris (12 mois après le dernier
échange).

### Préférence utilisateur `users.notifyContactRequests`

Migration `1797800200_users_notify_contact_requests.js` : bool optionnel sur
`users`, défaut effectif faux (patron `notifyRecipeReviews`, sans curseur).
Les **owners** de l'équipe sont notifiés dans tous les cas ; les **membres** qui
activent cette préférence (interrupteur « Nouvelles demandes de contact de mes
équipes » dans `NotificationPreferencesCard.svelte`, service
`pb-auth.ts::updateContactNotifications`) reçoivent aussi la notification. La
préférence est globale à toutes les équipes de la personne (pas par équipe en
v1).

### Champs publics des événements (`events`)

Migration `1797800300_events_public_fields.js` : delta sur la collection
existante, cinq champs, **aucune règle API modifiée** — les champs publics
suivent `events.updateRule` (créateur, `guestUsers`, membres d'une équipe
rattachée ; le registre RSVP `contributors` n'entre pas), garde serveur
grossière ; l'opt-in `listedPublicly` est gouverné côté client par le gate
produit `canUserEditEvent` (créateur + participants confirmés), comme la
modale d'édition (ADR 0028 § Conséquences).

| Champ              | Type   | Contrainte / rôle                                                                |
| ------------------ | ------ | ---------------------------------------------------------------------------------- |
| `listedPublicly`   | bool   | opt-in par événement ; défaut effectif faux                                       |
| `publicDescription`| text   | max 2000                                                                          |
| `publicDateStart`  | date   | requis quand `listedPublicly = true`                                              |
| `publicDateEnd`    | date   | optionnel ; doit être ≥ `publicDateStart` si renseigné                            |
| `publicLocation`   | text   | max 200                                                                           |

Hook `pocketbase/pb_hooks/events-public-fields.pb.js` (`onRecordValidate`, tag
`events`) : bornes des textes publics dans tous les cas ; `listedPublicly =
true` exige `publicDateStart` non vide et `publicDateEnd ≥ publicDateStart`
(`BadRequestError` → 400). Décocher `listedPublicly` conserve les champs
publics. La page publique ne lit que le nom + ces quatre champs (jamais
`description`, `location`, `dateStart`, `dateEnd`, `meals`, `contributors`,
`guestUsers`, etc.) ; prédicat public et rendu :
[`pocketbase-flux-metier.md`](pocketbase-flux-metier.md) § Pages publiques
d'équipes — annuaire, formulaire, réponse et rétention ; arbitrage
[ADR 0028](adr/0028-evenements-publies-champs-publics.md).

## Collection `mailings` — campagnes superuser, hors sync

Une ligne par campagne d'emails. Les cinq règles API sont `null` : ni lecture,
ni écriture hors superuser ; l'envoi se pilote depuis la console PocketBase
(`/_/`), pas depuis l'app. **Hors moteur de sync** (ADR 0006) : ni registre, ni
tombstone, ni cache Dexie. Migration `1796900300_mailings.js`.

| Champ              | Type    | Rôle                                                                                                      |
| ------------------ | ------- | --------------------------------------------------------------------------------------------------------- |
| `subject`          | text    | Sujet de la campagne                                                                                      |
| `bodyHtml`         | editor  | Corps HTML                                                                                                |
| `audience`         | select  | `all` ou `groups`                                                                                         |
| `groups`           | select  | Groupes ciblés (multi, non vide requis à l'envoi pour `groups`)                                           |
| `status`           | select  | `draft` → `sending` → `sent` / `failed` ; `failed` → `sending` pour un rejeu                              |
| `dispatched`       | bool    | Verrou d'idempotence : posé par le hook avec la trace, remis à `false` par le superuser pour un rejeu    |
| `dispatchCount`    | number  | Nombre de transitions d'envoi effectivement traitées                                                     |
| `audienceSnapshot` | json    | Destinataires résolus au moment de l'envoi (`userId`, `email`)                                           |
| `results`          | json    | Issue par destinataire (`userId`, `email`, `ok`, `error`) ; source du rejeu                              |
| `sentAt`           | date    | Horodatage du dernier envoi                                                                               |
| `lastError`        | text    | Dernière erreur d'orchestration (vide si tout est envoyé)                                                |

`users` porte deux champs ajoutés par la même migration :

- `groupes` — select **multi** et **Hidden**. Un compte ordinaire ne voit pas
  le champ dans ses réponses API et ses écritures dessus sont ignorées ; le
  superuser le lit, l'écrit et filtre dessus (`groupes ?~ "vip"`). Valeurs :
  `vip`, `donnator` (modifiées depuis l'Admin UI, migrations de suivi
  `1796902660`, `1796902669` et `1796902728`). C'est un champ d'audience, pas
  un groupe d'appartenance aux équipes.
- **Cohérence des deux sélecteurs** : `users.groupes` et `mailings.groups`
  doivent porter exactement les mêmes valeurs et la même cardinalité, sinon un
  groupe attribué à un compte ne peut pas être ciblé par une campagne (ou
  l'inverse). `mailings-schema-coherence.test.ts` rejoue les migrations dans
  un app factice et vérifie l'état final des deux champs, les constantes
  générées dans `pb-generated.ts` et la présence des textes d'aide. Toute
  modification des choix depuis l'Admin
  UI doit donc être suivie d'un `bun run generate-types`.
- `mailingOptOut` — bool ordinaire, réglable dans « Mon compte »
  (`NotificationPreferencesCard.svelte`) via `updateMailingOptOut`. Un compte
  opt-out est exclu de toute campagne, même s'il appartient à un groupe ciblé.

Mesuré sur PocketBase **0.41.1**, serveur jetable sur copie de `pb_data`, API
réelle : un PATCH superuser sur un champ Hidden
est accepté et le champ est filtrable par le superuser ; un utilisateur
authentifié ne le voit pas dans son propre record, son PATCH est accepté (200)
sans modifier la valeur, et un filtre sur ce champ lui répond 400. Le hook
modèle `onRecordAfterUpdateSuccess` est ré-entrant : le `$app.save()` du hook
le redéclenche, d'où la garde `dispatched` (le verrou, pas le type de hook,
porte l'idempotence). `onRecordAfterUpdateRequest`, disponible côté Go,
n'est pas définie en JSVM 0.41.1 (`ReferenceError` au chargement) : le hook
modèle est le seul point d'entrée.

Flux complet, lots et rejeu : [`pocketbase-flux-metier.md`](pocketbase-flux-metier.md)
§ Campagnes d'emails.

## Champs inutilisés (morts à l'exécution)

| Champ                    | Collection  | État                                                                                                                                                                                                                                   |
| ------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `access_level`           | share_links | Jamais lu ni écrit hors pipeline d'import (`scripts_dev/2-transform-data.ts`) — héritage Appwrite. Candidat naturel pour des liens « read only » (cf. discussion 21-10), mais sans la chaîne règles + hook + front il reste décoratif. |
| `token`                  | share_links | Écrit à `""` à la création (`pb-invitations.ts`), jamais lu ; l'ID du record sert de token.                                                                                                                                            |
| `collection`, `recordId` | locks       | Vestiges de l'ancien schéma : jamais remplis ni requêtés. Le client locks travaille exclusivement par PK (`id = resourceId`).                                                                                                          |
| `lockedBy`               | recipes     | Texte coexistant avec la collection `locks` ; lu pour affichage mais le verrouillage effectif passe par `locks`. Statut ambigu, à clarifier (champ d'affichage dénormalisé ou vestige ?).                                              |

## Points surprenants / asymétries notables

1. **`events.todos` gelé** : le champ JSON reste dans le schéma serveur
   (drop prévu dans une release ultérieure) mais l'app ne le
   lit ni ne l'écrit plus — les todos vivent dans la collection `event_todos`
   (un record par todo, ids conservés par l'import one-shot). Aucun dual-write :
   le JSON est figé à l'état de la bascule.
2. **`categories` : asymétrie create vs update/delete assumée** —
   `createRule = '@request.auth.id != ""'`, `updateRule`/`deleteRule` restent
   `null` : la création est ouverte à tout authentifié, mais la modification et
   la suppression sont réservées au superuser ou aux migrations (les
   superusers contournent les API rules). L'app crée des catégories
   (`CreateCategoryModal`) mais ne les modifie ni ne les supprime ;
   la lecture reste publique (`listRule`/`viewRule` vides).
3. **Lecture publique** `recipes` / `ingredients` / `categories`, ainsi que
   `recipe_stats`, `ingredient_prices` et `ingredient_nutrition` :
   `listRule`/`viewRule` vides = accessibles sans authentification.
   Héritage de l'ère Hugo (recettes = contenu public). `recipes` est en
   plus la seule collection jamais purgée du cache local.
   **Asymétrie à connaître** : `recipes.listRule = ''` rend aussi les
   brouillons (`draft = true`) lisibles par l'API ; seul le client les masque
   (`filterRecipesForViewer`). À l'inverse `recipe_reviews` protège les avis
   des brouillons (`recipe.draft != true`). Le masquage côté client n'est pas
   une règle d'accès.
4. **`teams.isPublic`** : le champ existe en base, mais **aucune règle ne
   l'utilise et aucune UI ne l'écrit** — une team « publique » reste
   visible de ses seuls membres. Le champ est laissé dormant ; la page
   publique d'équipe vit dans `team_pages` (§ Collection `team_pages`). Voir
   § Collection `teams` — autorité `owners`.
5. **Soft-delete unifié** : `deleted: bool` sur `materiel` et
   `purchases` survit comme flag serveur, mais le client ne l'utilise plus
   pour masquer des rows. Les suppressions sont des hard deletes ; les
   collections suivies émettent une tombstone (`deletions`) que le canal
   client draine, et le `reconcile()` de la lib purge par diff les rows
   absentes d'un full fetch. `products` garde son filtrage client sur
   `deleted` (état du cycle de vie produit) — hors reconcile, les produits
   virtuels locaux sont exclus de la purge par id sémantique.
6. **Dénormalisation assumée sur `materiel_loan`** : `ownerName`,
   `responsibleName`, `eventName` (snapshots texte) doublent les
   relations `ownerId`, `responsibleId`, `eventId`. Idem
   `event_materiel.fromTeamName`. Choix de stabilité d'affichage, pas un
   accident — mais tout changement de nom source ne se propage pas.
7. **`locks`** : convention `id = resourceId` (pas de champ dédié), et
   la règle update encode le takeover (`userId = "" || expiresAt < @now`)
   alors que delete est réservé au propriétaire. La collection ne porte
   **aucun index** : inutile, tous les accès sont par PK (décision
   documentée dans la migration d'index).
8. **`events.date` (json) vs `dateStart`/`dateEnd` (date)** : les deux
   vivent et sont lus ; `date` est le format d'affichage/import, les
   bornes datées servent au filtrage. Redondance à connaître avant de
   toucher aux dates.
9. **`users.listRule = id = @request.auth.id`** mais `viewRule` ouvert à
   tout authentifié : la liste est verrouillée, le détail non — c'est ce
   qui permet l'expand des `members` dans les stores. Conséquence de
   confidentialité : `favorites` et `notifyRecipeReviews` sont des champs
   lisibles par tout authentifié (`emailVisibility = false` masque l'email,
   pas les champs JSON). Leur accès en écriture reste self-only.
10. **`users.passwordResetRequired`** : booléen, défaut faux, non masqué ;
    posé à l'import Appwrite, remis à faux à la confirmation de reset et par
    le script dev. Il signifie « l'utilisateur ne connaît pas de mot de passe
    valide ».

## Hooks et routes serveur

Runtime : **JSVM (goja, PocketBase 0.41.1)** — tous les hooks vivent dans
`pocketbase/pb_hooks/` en `.pb.js`. Le moteur accepte l'ES2020 courant
(`const`/`let`, arrows, template literals, déstructuration, optional
chaining, `Array.at`…) ; le style `var`/function des fichiers existants est
une cohérence locale, pas une contrainte moteur. Les vraies contraintes,
mesurées sur 0.41.1 : pas d'ESM (`require()` CommonJS uniquement) ;
handlers non-async, sérialisés puis rejoués isolément — toute aide se
charge **dans** le handler par `require(__hooks + "/lib/…")` (chemin absolu
`__hooks` : les chemins relatifs se résolvent depuis le répertoire de
travail du processus, pas depuis le fichier) ; pas d'état mutable partagé
entre handlers. Un `require` relatif inter-libs fonctionnerait en JSVM
réel, mais casserait l'import Vitest des libs (projet `type: module`) :
le découpage actuel — libs autonomes chargées dans le handler, faits
injectés — est un compromis double-runtime JSVM/Vitest, pas une
impossibilité moteur (voir `lib/json-field.js`, `lib/account-deletion.js`).
Le choix Go a été écarté : image custom requise, hors du périmètre de
déploiement.

Tous les hooks chaînables appellent `e.next()`, y compris sur une sortie
anticipée (un handler qui l'omet coupe silencieusement le reste de la chaîne).
Les helpers partagés sont chargés par `require(__hooks + "/lib/…")` **dans**
le handler : les handlers sont sérialisés puis rejoués isolément.

Canons d'accès aux champs de record (0.41.1, `pb_data/types.d.ts`) :
champ JSON → `record.getString(champ)` + `JSON.parse` (helper partagé
`lib/json-field.js` — `record.get()` renverrait les octets bruts) ;
relation/select **multi** → `record.getStringSlice(champ)` (l'accessor
natif des slices de chaînes ; jamais `record.get()` sur un multi connu
statiquement). Restent en `record.get(name)` générique, faute de type
connu au site : la boucle de snapshot de `recipe-revisions.pb.js` et
l'abstraction de `lib/mailings.js` (doubles de test sans record réel) ;
`query.get(...)` (lookup-*) et le message realtime (`teams-resync-events`)
ne sont pas des records. Aléatoire : `$security.pseudorandomStringWithAlphabet(n,
alphabet)` / `randomStringWithAlphabet` natifs, injectés dans les libs
pures (faux sous Vitest) plutôt que `Math.random` maison. Routes :
`$apis.bodyLimit(octets)` borne le payload d'une route avant le handler
(413 natif au-delà) — patron de la route `event-loan-reduce` (32 Ko).

Trois comportements mesurés sur **PocketBase 0.41.1 en JSVM**, sur des
instances jetables (hooks et migrations copiés, aucune configuration des
logs — gate du topic `user_<id>` pour les deux premiers, sondes du run
catalogue pour le troisième) — périmètre de mesure, pas une règle universelle
à généraliser sans re-mesure :

- lancer `$apis.newForbiddenError(...)` depuis un hook donne un **400 générique**
  (« Something went wrong while processing your request. »), alors que
  `throw new ForbiddenError(...)` donne le **403** attendu. Les hooks du dépôt
  utilisent les classes globales (`BadRequestError`, `ForbiddenError`, …) ;
- `$app.logger().warn(...)` n'apparaît ni dans la console du serveur ni dans
  `/api/logs` sur cette instance (collection `logs` vide), alors que
  `console.log(...)` écrit bien dans le log du serveur — c'est ce dernier qui a
  permis de consigner clientId, topic et identité lors des refus.
- à la **création d'une collection via JSVM** (migration), les champs doivent
  être des **objets nus** (`{name, type, …}`) : des instances `Field` passées
  au constructeur `new Collection({…})` perdent silencieusement leurs colonnes
  (le schéma enregistré ignore les types). Patrons vivants : `mailings` et
  `materiel_catalog` (`pb_migrations/1796920000_materiel_catalog.js`), prouvé
  par sondes sur copie jetable lors du run catalogue.

| Hook                                       | Déclencheur / route                             | Rôle                                                                                                                                                                                                  |
| ------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `join-event.pb.js`                         | POST `/api/enka/join-event`                     | Vérifie le `share_links` (type, actif, expiration, `maxUses`), ajoute l'utilisateur à `guestUsers`, pose l'entrée `contributors` en `invited` (ou rattache l'entrée existante), incrémente `useCount` |
| `send-emails.pb.js`                        | POST `/api/enka/send-emails`                    | Envoi d'emails par template (invitations)                                                                                                                                                             |
| `invite-to-team.pb.js`                     | POST `/api/enka/invite-to-team`                 | Invitation d'un compte (`userId`) ou d'un email dans une équipe — owner-only                                                                                                                          |
| `leave-team.pb.js`                         | POST `/api/enka/leave-team`                     | Sortie volontaire d'un membre (contourne `updateRule` owner-only)                                                                                                                                     |
| `lookup-user.pb.js` / `lookup-users.pb.js` | GET `/api/enka/lookup-user(s)`                  | Résolution email → compte / ids → comptes (la `listRule` users est self-only)                                                                                                                         |
| `teams-resync-events.pb.js`                | teams, after update                             | Signale `team_joined` / `team_left` / `team_updated` en SSE ciblé — signal de refetch, plus aucune dénormalisation                                                                                    |
| `user-topic-guard.pb.js`                   | realtime, onRealtimeSubscribeRequest            | Refuse (403) tout topic `user_*` dont l'identité diffère de `e.auth.id` ; laisse les topics de collection inchangés                                                                                  |
| `teams-owners-guard.pb.js`                 | teams, model hooks                              | Invariants `owners ⊆ members` / au moins un owner                                                                                                                                                     |
| `cascade-delete-event.pb.js`               | events, before delete                           | Purge les enfants et `share_links` de l'event                                                                                                                                                         |
| `cascade-delete-teams.pb.js`               | teams, before delete                            | Purge materiel, teamdocs, share_links, loans, `team_pages` et `team_contact_requests` de l'équipe et la retire des `events.teams`                                                                    |
| `materiel-delete-guard.pb.js`              | materiel, before delete                         | Refuse la suppression d'un matériel prêté (référence faible json)                                                                                                                                     |
| `recipe-delete-guard.pb.js`                | recipes, before delete (requête)                | Refuse (400 + noms) la suppression d'une recette référencée dans `meals` d'un event `proposition`/`confirmed` ; fail-closed sur tout autre statut, tolérance `archive`/`canceled`                     |
| `recipe-revisions.pb.js`                   | recipes, after update (requête)                 | Écrit une `recipe_revisions` attribuée (snapshot contenu seul) après un update réussi ; ignore superuser et les écritures de droits seuls                                                             |
| `account-deletion.pb.js`                   | users, before delete                            | Refuse un prêt actif ou un dernier owner sans successeur ; sinon supprime ou re-sauve les équipes (`team_left`) et nettoie les snapshots `events` ; route d'audit `account-deletion-audit` (ADR 0014) |
| `reviews.pb.js`                            | recipe_reviews, model / request / after success | Pose `authorName` (nom → email → chaîne vide) ; réinitialise `createdBy`/`recipe`/`authorName` sur update ; recale `recipe_stats` après create/update/delete (recette absente tolérée)                |
| `review-digest.pb.js`                      | cron `review_digest`, 07:00                     | Résumé quotidien opt-in des avis, un email groupé par auteur et par jour ; inactif sans `ENKA_REVIEW_DIGEST_ENABLED=1`                                                                                |
| `mailings.pb.js`                           | `mailings`, after update (modèle)               | Campagnes superuser : envoi par lots sur `sending` + `dispatched = false`, garde d'idempotence, trace et rejeu ; inactif sans `ENKA_MAILINGS_ENABLED=1`, transport fictif avec `ENKA_MAILINGS_DRY_RUN=1` |
| `tombstones.pb.js`                         | collections syncées, after delete               | Écrit la tombstone `deletions`                                                                                                                                                                        |
| `password-reset-marker.pb.js`              | users, onRecordConfirmPasswordResetRequest      | Repasse `passwordResetRequired` à faux avant la sauvegarde du nouveau mot de passe                                                                                                                     |
| `materiel-loan-trace.pb.js`                | materiel_loan, onRecordUpdateRequest            | Journal `modifications` append-only **atomique** (transaction du hook, fusion par `entryId` sur le stocké frais, acteur + action dérivés côté serveur) + tampon de clôture `completedAt`/`completedBy*` — voir § Collection `materiel_loan` — traçabilité des acteurs |
| `event-loan-reduce.pb.js`                  | POST `/api/enka/event-loan-reduce`              | Baisse seule (jamais de hausse) des items d'un prêt d'une autre équipe par un participant de l'événement lié, jour client borné et header partiel conservé — voir § Route event-loan-reduce ci-dessous                                                |
| `team-pages.pb.js`                         | hooks `team_pages` + GET `/cantines`, `/cantines/{slug}`, `/sitemap.xml`, `/api/enka/team-page-preview/{slug}`, attrape-tout `/cantines/{path...}` | Création (slug serveur, brouillon, formulaire et prochaines cantines par défaut), validation de publication (nom public, email si formulaire actif ; région facultative), rendu HTML `$template` de l'annuaire, des pages publiées, du sitemap et de l'aperçu owner — voir § Routes des pages publiques d'équipes |
| `team-contact.pb.js`                       | POST/GET `/cantines/{slug}/contact`, GET `/cantines/{slug}/merci`, POST `/api/enka/contact-reply`, cron `purge_team_contact_requests` | Formulaire public (honeypot, validation dont type/date d'événement, stockage `new`, notification owners ∪ opt-in, 303), re-rendu d'erreurs 200, page merci, réponse par email transactionnelle (`Reply-To`), purge de rétention 12 mois — voir § Routes des pages publiques d'équipes |
| `events-public-fields.pb.js`               | events, `onRecordValidate`                      | `listedPublicly = true` exige `publicDateStart` et `publicDateEnd ≥ publicDateStart` ; bornes `publicDescription`/`publicLocation` (400 + message)                                                                                                      |

### Route `event-loan-reduce` — baisse seule inter-teams

`POST /api/enka/event-loan-reduce` (auth requise), body borné
`{eventId, loanId, items: [{materielId, quantity}], clientToday}` où
`quantity` est la quantité **cible** (≥ 0) et `clientToday`
(`YYYY-MM-DD`, jour **local** du client) borne la phase éditable : le serveur
ne l'accepte qu'à ±1 jour de son jour UTC — borne de confiance documentée
dans `resolveClientToday` (un mensonge ne gagne qu'un jour de bord) ;
absent, invalide ou hors fenêtre → jour UTC serveur (repli, pas un rejet).
Décision pure dans `lib/event-loan-reduce.js` (testée côté app comme les
autres libs de hooks) ; le handler résout événement, participant et prêt
frais **dans** l'unique transaction (`runInTransaction` — tout est commit ou
rien, aucune résolution hors transaction ne peut berner l'écriture).
Garde-fous, dans l'ordre : participant de l'événement au sens exact de la
règle d'écriture `event_materiel` **vivante** (membre d'une team liée au sens
any-element `eventId.teams.members ?~` depuis la migration `1796897051` —
le `~` du snapshot, match-all sur la traversée multi, masquait l'événement
aux membres d'une seule équipe —, `guestUsers`, créateur — 403 sinon) ;
`loan.eventId === eventId` (400 sinon) ; phase éditable côté serveur sur le
jour résolu (réplique minimale de `canEditItems` : `asked` ou statut vide,
que `getLoanPhase` classe aussi en phase `asked`, ou `accepted` à venir / au
jour de début non échu / sans début non échu — terminal ou démarré : refus) ;
décroissance stricte (quantité entière ≥ 0, materiel présent dans le prêt,
doublon de `materielId` dans les `materiels` stockés refusé explicitement
en 400 plutôt que « le dernier gagne », hausse refusée en 400 ; égalité =
rejeu no-op accepté, aucune écriture). Les refus sont consignés en
`console.log` (`$app.logger()` est invisible sur 0.41.1, mesuré dans le
repo). Pas de rate-limit propre à la route (le rate-limiter reste le
réglage global) ; le payload est borné par le middleware natif
`$apis.bodyLimit(32 * 1024)` — 32 Ko, large pour des items
`{materielId, quantity}` (≈ 500 entrées), minuscule face à la limite
globale (~32 Mo), rejet 413 au-delà avant le handler. L'`entryId` du
journal `event_reduced` est tiré par `$security.pseudorandomStringWithAlphabet`
(15 × `[a-z0-9]`, bornes exportées par la lib) injecté dans la lib pure,
qui régénère sur collision avec les entrées déjà stockées du prêt. Les
relations multi de l'événement (`teams`, `guestUsers`) et des équipes
(`members`) sont lues par `getStringSlice`. La route reste derrière
l'auth requise et sa transaction.

Effets atomiques : `materiels` du prêt mis à jour (item retiré à 0,
**statut inchangé même si la liste est vidée**), entrée `modifications`
`event_reduced` appendée via la fusion du hook de traçabilité (acteur
reconstruit depuis la session — le save interne ne déclenche pas le hook de
requête, et sa fusion par `entryId` dédoublonnerait de toute façon),
projections `event_materiel` alignées sur **toutes** les lignes de
l'événement, chargées par l'API native `findAllRecords` filtrée `eventId`
(compromis assumé : lignes en mémoire dans la transaction, échelle
réaliste du domaine — les besoins d'un événement — très en dessous de
tout volume problématique ; plus de pagination manuelle par offset sur
ce chemin) : allocation supprimée à 0 ou
quantité cible, header auto-créé **conservé tel quel avec son `loanId`
inchangé** s'il reste un autre apport le référençant, supprimé seulement
s'il ne reste plus aucune allocation (sémantique partielle de
`stageLoanProjection` côté client — pas le détachement de `stageLoanRemoval`,
qui vise le retrait complet du prêt), header manuel conservé. Réponse
`200 {ok, loanId, items}`.

### Routes des pages publiques d'équipes

Sondes runtime sur PocketBase 0.41.1 (copie jetable de `pb_data` +
`pb_migrations` + `pb_hooks`, `--migrationsDir` sur la copie) ; preuves
rejouables : `scripts_dev/probe-team-pages.ts` (150 VERDICT) et
`scripts_dev/smoke-public-pages.sh`.

**Gabarits `$template` et rendu.** Les gabarits Go
(`pocketbase/pb_hooks/views/team-pages/{layout,team,directory,not-found,thanks}.html`)
sont chargés par `$template.loadFiles(...).render(model)` ; la logique
(numéros, canonical, Open Graph/Twitter, JSON-LD `Organization`, titres des
vues, cartes, filtre région, erreurs) vit dans la lib pure
`lib/team-pages-view.js` (view-model sans record PB). `html/template` échappe
automatiquement (aucun `raw` sur des données utilisateur) ; un objet simple
passé dans `<script type="application/ld+json">` rend un JSON valide avec
`<`/`>`/`&` échappés en `\u003c`/`\u003e`/`\u0026`. Le rendu n'est pas testable
en Vitest : vérifié par la sonde (contenu, title/canonical/OG, JSON-LD,
échappement XSS, 404/merci).

**Routes publiques** (`team-pages.pb.js`, `team-contact.pb.js`). Les fichiers de
hooks se chargent en ordre alphabétique : `team-contact.pb.js` avant
`team-pages.pb.js` ; ses routes `/contact` et `/merci` priment sur
l'attrape-tout `GET /cantines/{path...}`, enregistré en dernier dans
`team-pages.pb.js`. Paramètres lus par `e.request.pathValue("slug")` /
`pathValue("path")` (`{path...}` attrape-tout). `e.html(code, html)` et
`e.string(code, body)` conservent les en-têtes posés par
`e.response.header().set` (Content-Type, Cache-Control, CSP, sécurité) ; aucun
`Set-Cookie`. `/cantines/{slug}/` (slash final) tombe sur l'attrape-tout → 404
HTML, aucune redirection en v1.

| Route | Contrat |
| --- | --- |
| `GET /cantines` | 200 HTML annuaire des pages publiées (nom, ville, département, région, résumé ; tri nom) ; `?region=<slug>` connu filtre (`noindex, follow` + canonical auto-référent, titre dédié) ; région absente/inconnue = liste complète indexable ; états vides explicites ; `Cache-Control: public, max-age=60, s-maxage=300` |
| `GET /cantines/{slug}` | 200 HTML page publiée (title, meta — ville · département · région, canonical absolu, OG/Twitter, JSON-LD `Organization` avec `addressLocality` et `addressRegion`, sections À propos / Annonces / Nos prochaines cantines (conditionnelle à `publicEventsEnabled`) / Nous contacter, aucun `contactEmail`) ; 404 HTML `no-store` + `X-Robots-Tag: noindex` si inconnu/non publié |
| `GET /sitemap.xml` | 200 `application/xml; charset=utf-8` ; URLs absolues échappées ; `<lastmod>` = max réel (`team_pages.updated`, `teams.updated`, `events.updated` des événements publiés visibles de la page seulement si `publicEventsEnabled` est vrai ; `/cantines` = max des pages publiées, omis sans donnée) |
| `POST /cantines/{slug}/contact` | middlewares `$apis.bodyLimit(16 * 1024)` (413 JSON au-delà, avant handler) ; page publiée avec formulaire sinon 404 HTML ; corps urlencodé lu par `e.request.postFormValue(nom)` ; honeypot `website` non vide → 303 `/merci` sans écriture ; validation (`lib/team-contact.js`) : `requestType` `event` exige `eventDate` calendaire (`YYYY-MM-DD`), `eventCovers` entier 1..10000 optionnel (0/vide = non renseigné), `eventLocation` ≤ 200 optionnel ; `other` (ou type inconnu/vide) jette les champs événement (valeurs vidées, aucune écriture) ; erreurs : 200 HTML `no-store` + `noindex` (résumé `role="alert"`, messages `aria-describedby`, valeurs conservées, champ date marqué `aria-required="true"` sans `required` HTML, n'exige pas `ENKA_BASE_URL` mais exige `ENKA_PUBLIC_CONTACT_EMAIL`) ; valide : `$app.save` du record `status: "new"`, `replies: []`, `requestType` puis, pour `event` seulement, `eventDate`, `eventCovers` si > 0 et `eventLocation` si non vide, notification best-effort (dry-run `ENKA_CONTACT_MAIL_DRY_RUN=1` loggé `[contact][dry-run]`), `e.redirect(303, "/cantines/{slug}/merci")` (`Location` relatif, `no-store`, `noindex`) — base URL absente : demande enregistrée, notification sautée avec log |
| `GET /cantines/{slug}/contact` | 405 `text/plain` `no-store` + `noindex` + `Allow: POST` si page publiée avec formulaire ; 404 HTML sinon |
| `GET /cantines/{slug}/merci` | 200 HTML `thanks.html` (titre sur le nom public `team_pages.name`, `no-store`, `X-Robots-Tag: noindex`) si page publiée avec formulaire ; 404 sinon |
| `GET /cantines/{path...}` | attrape-tout → 404 HTML autonome « Page introuvable » (`no-store`, `noindex`) |
| `GET /api/enka/team-page-preview/{slug}` | auth requise (401) + owner (403) ; 404 si pas de record/équipe ; 200 HTML aperçu (`no-store`, `noindex`, formulaire sans `action`, `<meta http-equiv="Content-Security-Policy">` dans le document, URLs d'assets absolues via la base publique) ; échec fermé 500 sur `ENKA_BASE_URL`/`ENKA_PUBLIC_CONTACT_EMAIL` absentes |
| `POST /api/enka/contact-reply` | `$apis.requireAuth()` + `bodyLimit(16 * 1024)` ; corps `{ requestId, body }` (`body` requis ≤ 2000) ; 404 demande inconnue, 403 non-membre ; `contactEmail` de la page de l'équipe requis et valide ; dans `e.app.runInTransaction(txApp)` : relecture fraîche, email au visiteur (`From` = expéditeur applicatif `getSenderAddress()`, `Reply-To` = `team_pages.contactEmail`, sujet « Re : votre demande à {team.name} », corps échappé), ajout `{ at, byName, body, emailOk: true }` à `replies`, `status = "answered"`, `txApp.save` ; échec d'envoi → transaction avortée (500, aucune écriture) ; dry-run → succès simulé loggé `[contact][dry-run] réponse …`, `answered` posé |

**En-têtes.** Pages publiques 200 : `Content-Type: text/html; charset=utf-8`,
`Content-Security-Policy: default-src 'none'; style-src 'self'; font-src
'self'; img-src 'self' data:; form-action 'self'; base-uri 'none';
frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, `Cache-Control: public,
max-age=60, s-maxage=300`. 404, erreurs, 303, 405 et aperçu : `Cache-Control:
no-store` ; `X-Robots-Tag: noindex` sur 404, merci, aperçu et 405.

**Échec fermé (`ENKA_BASE_URL`, `ENKA_PUBLIC_CONTACT_EMAIL`).**
`ENKA_BASE_URL` absente/invalide → 500 JSON/HTML + log sur `/cantines`,
`/cantines/{slug}`, `/sitemap.xml` et l'aperçu ; `ENKA_PUBLIC_CONTACT_EMAIL`
absente/invalide → 500 + log sur les pages HTML publiques (annuaire, page,
404 attrape-tout) et l'aperçu ; `/sitemap.xml` ne rend pas le pied de page et
n'en dépend pas. Le `POST /contact` valide stocke et redirige en relatif même
sans les deux (notification sautée avec log) ; son re-rendu d'erreurs 200
exige `ENKA_PUBLIC_CONTACT_EMAIL` (mention CNIL et canal de droits).

**Rate-limit (`_params.settings.rateLimits.rules`).** Deux règles `audience:
"@guest"` : `{ label: "/cantines", duration: 10, maxRequests: 20 }` et
`{ label: "/cantines/", duration: 10, maxRequests: 20 }` — compteurs
indépendants par label, `/sitemap.xml` épargné ; mesuré 20 × 200 puis 429. Le
429 porte un `Cache-Control` vide (aucun `no-store` ni `public`) : à vérifier
non caché au smoke Cloudflare. Valeurs proposées pour la prod, à relever au
déploiement.

**Réponse : `Reply-To` et transaction.** `lib/mailer.js::sendEmail` accepte
`replyTo` (validation stricte, sans CR/LF ni caractère de contrôle) et pose
`MailerMessage.headers = { "Reply-To": adresse }`, transmis jusqu'au SMTP
(mesuré via `scripts_dev/smtp-sink.mjs` étendu) ; `sendBatch` véhicule
`replyTo` dans la clé de regroupement. La voie nominale est donc retenue (le
repli « pas de `Reply-To`, `contactEmail` cité dans le corps » n'est pas
activé, couvert par les tests du template et du mailer). La transaction
enveloppe bien envoi + écriture (échec SMTP → 500, record intact).

**Notification.** `lib/contact-notifications.js::collectRecipientUserIds` =
owners (toujours, sans préférence) ∪ membres `users.notifyContactRequests ===
true`, dédoublonnés par identifiant ; emails résolus côté serveur
(`users.emailVisibility = false`), dédoublonnés par email (insensible à la
casse), contenu identique → `mailer.sendBatch` (BCC) ; une personne = un seul
email. Le contenu (`email-templates.js::buildContactRequestEmail`) annonce le
type (`Proposition d'événement` / `Autre demande`) et, pour un événement, la
date (`JJ/MM/AAAA`), les couverts et le lieu — toutes les données du visiteur
échappées. Ce module est appelé après l'enregistrement, best-effort (jamais
bloquant pour le visiteur).

### Gate des topics SSE custom

Le seul topic custom de l'application est `user_<auth.id>` : déclaré par
`GlobalState.svelte.ts` (`#setupUserRealtime`) et publié par
`teams-resync-events.pb.js`. Les autres topics sont des topics de collection
(`teams/*`, `deletions/*`, `locks/<id>`, ...) ou `PB_CONNECT` : ils ne portent
pas d'identité dans leur nom et ne sont pas concernés.

`user-topic-guard.pb.js` (`onRealtimeSubscribeRequest`) refuse avec un 403
toute souscription à un topic `user_*` dont l'identité n'est pas `e.auth.id`,
y compris une souscription anonyme. L'identité est lue avant le `?options=`
qu'ajoute le SDK. La garantie est serveur : un futur publieur qui dériverait
le topic du record ne pourrait pas exposer `user_<cible>` à un autre abonné.
Les topics de collection restent inchangés — un utilisateur authentifié peut
souscrire `teams/*` en même temps que son `user_<id>`, et un renommage
d'équipe délivre bien `team_updated` sur ce topic.

Mesuré sur PocketBase 0.41.1 (serveur jetable, hooks et migrations copiés,
deux comptes A et B) : sans le hook, B s'abonne à `user_<A>` en 204 et la
souscription est enregistrée ; avec le hook, anonyme et B sont refusés en
403 sans souscription enregistrée, A accepte son topic en 204, le message
envoyé à `user_<A>` n'est reçu que par A, et le signal `team_updated` arrive
par le chemin réel de `teams-resync-events`.

Les routes qui écrivent passent par `$app.save()`, qui contourne les API
rules — la garde d'autorisation est donc portée par la route elle-même ;
toutes vérifient `e.auth` (401 sans session).

## Checklist — ajouter une collection au sync

Toute nouvelle collection synchronisée passe cette liste avant de fusionner
(référence : ADR 0006, spec §8.3) :

1. **Hook + transporteurs de tombstone :** implémenter le hook
   `onRecordAfterDeleteSuccess` dans `pocketbase/pb_hooks/tombstones.pb.js`
   (users/teams/event/publicData figés au delete) et remplir les champs de
   transport correspondants (voir § Mapping hooks ci-dessous).
2. **Clause de règle à vérifier :** la règle API de visibilité de la collection
   doit rester cohérente avec les transporteurs émis — une tombstone ne doit
   pas exposer de données au-delà du périmètre d'origine.
3. **Inscription registre + module d'amorçage :** enregistrer le store au
   registre (`syncRegistry.register`) avec les capacités adéquates
   (`loadCache`, `syncInitial`, `syncRevalidate`, `resetCursorAndSync`,
   `purgeLocal`) et l'invoquer depuis `stores/register-sync-stores.ts` (ne pas
   réordonner le module d'amorçage).
4. **Table `EnkaPB` (version Dexie) :** ajouter la table dans `aw-db.ts` et
   vérifier la version de schéma (bump de version si nécessaire).
5. **Mapping `deletions-channel.ts` :** déclarer comment les tombstones de
   cette collection purgent la table locale (cible, champ de scope).
6. **Règle d'authoring :** toute édition concurrente passe par des lignes
   (update/delete ciblés), pas par un JSON global — sinon `reconcile()` ne peut
   pas distinguer une row absente d'une row légitimement hors fenêtre.
7. **Exclusion `reconcile` :** si la collection gère ses propres purges (ex.
   miroir de tombstones `deletions`, produits virtuels locaux), passer
   `reconcile: false` ou un prédicat d'exclusion dans les options de collection.

### Mapping hooks `onRecordAfterDeleteSuccess` par collection

| Collection cible                                         | Transporteurs             |
| -------------------------------------------------------- | ------------------------- |
| `events`                                                 | users + teams             |
| `products`, `purchases`, `event_materiel`, `event_todos` | event                     |
| `teamdocs`                                               | teams + event             |
| `materiel`, `materiel_loan`                              | users + teams (PAS event) |
| `share_links`                                            | users                     |
| `recipes`, `ingredients`, `categories`                   | publicData                |
| `recipe_reviews`, `recipe_stats`                         | exclus (hors sync)        |
| `locks`, `teams`                                         | exclus                    |

### Rappels

- Les tombstones exigent l'authentification (règle API unique, cf. ADR 0006).
- Limites couvertes par le filet `reconcile()` : membre parti avant le delete,
  échec post-commit, absence > 90 jours.
- Le cron serveur purge le miroir `deletions` à 90 jours.

## Règle de maintenance

Toute évolution de schéma passe par une migration dans
`pocketbase/pb_migrations/` puis `bun run generate-types`. Si ce document
s'embarrasse (champ resuscité, collection supprimée), le mettre à jour
dans la même session que la migration.

Toute réécriture serveur de masse de `updated` (backfill) impose un signal client :
bump de version Dexie ou `resetCursor` diffusé. Sinon les curseurs delta restent
au-dessus des records réécrits et le rattrapage les saute.

**Changer le type d'un champ** : un champ s'identifie par son `id`, pas par son
nom. Retirer puis ré-ajouter un champ sous le même `id` avec un autre type est
refusé au save (`Field type cannot be changed`) et fait échouer le démarrage du
serveur — utiliser un `id` neuf (le `down` peut récupérer l'ancien, libre à ce
moment), et restaurer les valeurs en SQL brut pour ne pas réécrire les autodates
(patron : `event_materiel.sourceMaterielId` / `loanId`, passés de relation à
texte avec conservation des ids PB). **Passer une relation de
mono à multi** (`maxSelect > 1`) ne demande
pas de nouvel id : même type, PocketBase recrée la colonne en `JSON` et convertit
les valeurs existantes au save.
