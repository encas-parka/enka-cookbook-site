# Schéma PocketBase ↔ API rules

> État des lieux au 24-10-2026 (worktree `enka-cookbook-mig`, phase 1) ;
> sync `teams` mise à jour le 07-11-2026 ; avis et notes de recettes le
> 14-11-2026 ; prix des ingrédients le 25-11-2026 ; catalogue matériel le
> 11-12-2026 ; règles de traversée
> multi-racine corrigées le 10-12-2026 (migration `1796897051`) ; besoins
> génériques matériel et matériel de recette le 20-12-2026 ; pages
> publiques d'équipes le 24-12-2026 ; emprunteurs d'équipe et conversation de
> contact par lien le 25-12-2026.
> Méthode : extraction directe de `_collections` dans `pocketbase/pb_data/data.db`,
> croisée avec l'usage runtime (stores, services, hooks JSVM, routes).
> Ce document signale les **champs et collections inutilisés** et les points
> **surprenants** du couplage schéma / règles / app. Les règles font foi dans
> `pocketbase/pb_migrations/`.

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
`ingredient_nutrition`, `materiel_catalog`, `mailings`, `team_pages`,
`team_contact_requests`, `team_borrowers` et `team_borrower_settings` (hors sync). Modèle d'accès dominant : règles OR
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
| `materiel_loan`    | MaterielStore                  | équipe propriétaire (`ownerId.members ~`) ; create = équipe propriétaire ou `status = "asked"` (hook serveur autorité pour un non-membre)                                |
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
| `team_pages`       | service `pb-team-pages` (hors sync) | lecture membres de l'équipe (`team.members ~`), écriture owners seuls (`team.owners ~`) ; `delete: null` ; aucune règle anonyme — lecture publique par routes HTML serveur |
| `team_contact_requests` | service `pb-contact-requests` (hors sync) | lecture/statut membres (`team.members ~`) ; `create: null` (route POST publique) ; `messages` et champs visiteur figés ; `replyToken` caché unique ; `delete` owners |
| `team_borrowers`   | services `pb-borrowers-owner` / `pb-borrowers-space` (hors sync) | lecture owners seuls (`team.owners ~`) ; écritures `null` (routes et hooks serveur) ; unique `(team, user)`                                                      |
| `team_borrower_settings` | service `pb-borrowers-owner` (hors sync) | lecture owners seuls (`team.owners ~`) ; écritures `null` (route serveur) ; unique `team`, unique `token`                                                 |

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
  confirmés), appliqué à la modale d'édition, au partage et à `publicTeams`
  (ADR 0028 § Conséquences) ; `eventIsEditableByUser` (`recipe-share-view.ts`)
  gouverne le grant de recette par audience, pas l'édition d'un événement.
- **Garde d'identité au create** : le client revendique sa propre identité
  (`@request.body.createdBy = @request.auth.id`, ou `userId` /
  `responsibleId` selon la collection). Pour `materiel_loan`, la règle de
  création ne porte plus `responsibleId = auth` : la branche non-membre est
  bornée à `status = "asked"` et le hook requête est l'autorité (ADR 0029,
  § Collection `materiel_loan` — traçabilité des acteurs).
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
  Pour `event_materiel`, la règle reste la borne grossière des écritures
  directes ; les lignes de prêt (`loanId` non vide) sont écrites exclusivement
  par le serveur via le planificateur (§ Projection serveur `event_materiel`,
  ADR 0033).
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
- **`team_pages`** — `list`/`view` = `@request.auth.id != "" && team.members
~ @request.auth.id` (les membres lisent la configuration pour l'opt-in public
d'un événement) ; `create`/`update` = owners seuls (`team.owners ~`,
`slug`/`team` figés en update) ; `delete: null`. Migration
`1797801200_team_pages_members_can_read.js` (seul changement de règle).
- **`materiel`** — `list`/`view`/`update` = `ownerUser = auth || teamId.members
~ auth` ; `create` = `@request.body.teamId.members ~ auth ||
@request.body.ownerUser = auth`, plus la garde `@request.body.createdBy =
auth` ; `delete` = `createdBy = auth || teamId.members ~ auth`.
- **`materiel_loan`** — `list`/`view`/`update`/`delete` =
`@request.auth.id != "" && ownerId.members ~ @request.auth.id` ; `create` =
`@request.auth.id != "" && (@request.body.ownerId.members ~ @request.auth.id
|| @request.body.status = "asked")`. Plus aucun droit implicite
`borrowerUser = auth`, `responsibleId = auth` ou `createdBy = auth` : la
branche non-membre de `create` laisse passer la seule forme `asked`, puis le
hook requête `onRecordCreateRequest` est l'autorité (ADR 0029 ; § Collection
`materiel_loan` — traçabilité des acteurs et § Routes emprunteur et gestion des emprunteurs). Migration
`1797800700_materiel_loan_rules_hardening.js`. Les routes emprunteur
écrivent hors règles API (`$app.save`).
- **`team_borrowers` / `team_borrower_settings`** — lecture owners seuls
(`@request.auth.id != "" && team.owners ~ @request.auth.id`) ; `create`/
`update`/`delete` = `null` (routes et hooks serveur seuls). Voir § Collections
`team_borrowers` et `team_borrower_settings` — hors sync, emprunteurs d'équipe.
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

### Règles API durcies et création par un Emprunteur d'équipe

Migration `1797800700_materiel_loan_rules_hardening.js` (postérieure au
snapshot) : les règles ne portent plus que le droit de l'équipe propriétaire
(plus aucun droit implicite `borrowerUser = auth`, `responsibleId = auth`,
`createdBy = auth` — ADR 0029) :

| Règle | Valeur |
| --- | --- |
| `list` / `view` / `update` / `delete` | `@request.auth.id != "" && ownerId.members ~ @request.auth.id` |
| `create` | `@request.auth.id != "" && (@request.body.ownerId.members ~ @request.auth.id \|\| @request.body.status = "asked")` |

La règle API est évaluée **avant** le hook requête : une règle en échec
répond 400 sans exécuter le hook (mesuré). La branche non-membre de `create`
laisse donc passer toute forme `asked` et le hook `onRecordCreateRequest`
(`borrower-loan-create.pb.js`, décision pure `lib/borrower-loan-create.js`)
est l'autorité :

- superuser, session sans compte `users` ou membre de `ownerId.members` :
  l'appel passe inchangé (`e.next()`) ;
- appelant non membre : dans `e.app.runInTransaction` (`e.app = txApp`),
  l'équipe est relue fraîche et doit porter une ligne `team_borrowers`
  **active** pour l'appelant — sinon 403 « Accès emprunteur requis. » (ligne
  révoquée ou absente : même refus) ;
- champs forcés côté serveur : `status = "asked"`, `borrowerUser = auth`,
  `createdBy = auth`, `responsibleId = auth`, `responsibleName` = nom du
  compte (jamais l'email), `ownerName` = nom de l'équipe,
  `modifications = []`, `returnedAt = ""`, `returnNotes = ""`,
  `expectedReturnDate = ""`, tampons de clôture vides ;
- lien événement (`eventId`) : accepté (chaîne vide/absente = sans événement)
  si l'appelant est participant de l'événement cible (créateur, `guestUsers`,
  membre d'une équipe liée — prédicat unique `lib/event-participant.js`) et que
  l'événement existe, n'est ni `canceled`/`archive` ni passé au jour serveur
  UTC ; `eventName` est toujours forcé serveur depuis le record `events`
  (jamais cru du client) ; la projection `event_materiel` est planifiée dans la
  même transaction (`lib/event-materiel-projection.js`, ADR 0033) ;
- validation métier (400, messages français stables) : dates `YYYY-MM-DD`
  valides avec `startDate < endDate` strict ; `materiels` non vide, items à
  `materielId` uniques du catalogue `materiel` de l'équipe (relu frais),
  `quantity` entier ≥ 1 et ≤ stock exploitable (`quantity − repairQuantity`,
  stock exploitable ≤ 0 refusé), nom d'item écrasé par le nom courant du
  catalogue ; `notes` ≤ 500 points de code ; plafond de **5 Demandes
  d'emprunt `asked` simultanées** par couple (équipe, emprunteur) ; la
  disponibilité sur période n'est pas un contrôle serveur, ni de création ni
  d'édition (garde d'interface indicative, comme pour un membre — voir §
  Routes emprunteur et gestion des emprunteurs) ;
- un refus après écriture annule toute la transaction (aucun orphelin) ; la
  notification email aux responsables part après le commit seulement
  (`lib/borrower-notifications.js`).

Les routes emprunteur qui écrivent un prêt (`borrower-loan-update`,
`borrower-loan-cancel`, `borrower-loan-return`) ne déclenchent pas ce hook
requête : elles appliquent les mêmes invariants dans la lib partagée
`lib/borrower-loan-edit.js` (voir § Routes emprunteur et gestion des emprunteurs).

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
`1797800400_team_pages_public_identity.js`,
`1797800600_team_pages_summary_events_toggle.js`,
`1797800900_team_contact_conversation.js` (`replyViaContactEmail`),
`1797801200_team_pages_members_can_read.js` (lecture ouverte aux membres),
`1797801300_team_pages_personalisation.js` (textes, thème, titres) et
`1797801400_team_pages_images.js` (logo, bannière).
**Hors moteur de sync**
(ADR 0027) : ni registre, ni tombstone, ni table
Dexie ; service direct `svelte-app/src/lib/services/pb-team-pages.ts` + store
mémoire TTL 60 s (`TeamPageStore.svelte.ts`, vidé au changement d'identité).
La suppression d'une équipe purge ses `team_pages`
(`cascade-delete-teams.pb.js`).

La page est un **objet public à part entière** : son rendu ne lit plus aucun
champ de `teams` (`name`, `city`, `department`, `annonces`, `region`, `summary`,
`body` viennent tous de la page) ; la relation `team` ne sert qu'à
l'appartenance (règles API owners), au slug de création, au `lastmod` du
sitemap et aux données internes (emails de contact).

| Champ               | Type                | Rôle / contrainte                                                                                                              |
| ------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `team`              | relation mono `teams` | requis ; immuable sur update                                                                                                  |
| `slug`              | text                | requis, unique, pattern ci-dessus, max 60 ; **généré côté serveur** à la création (`teams.name`), immuable ensuite           |
| `published`         | bool                | défaut faux ; **honoré seulement s'il est envoyé explicitement vrai** — à la création comme à la mise à jour, la publication voyage avec l'enregistrement du formulaire |
| `name`              | text                | max 50 ; nom public affiché (page, annuaire, titre, JSON-LD, merci) ; **requis pour publier**                                 |
| `city`              | text                | max 50 ; ville publique (titre, meta, annuaire, JSON-LD `addressLocality`)                                                    |
| `department`        | text                | max 60 ; libellé libre du département tel que saisi (ex. Gironde), aucune liste serveur ; omis des meta s'il est vide         |
| `annonces`          | text                | max 1200 ; annonces multi-ligne optionnelles, section « Annonces » juste après « À propos »                                   |
| `summary`           | text                | max 250 ; résumé public (meta description, carte d'annuaire)                                                                    |
| `body`              | text                | max 2000 ; présentation publique en texte simple (paragraphes sur lignes vides)                                               |
| `contactEmail`      | email               | adresse de réponse de l'équipe ; requis pour publier **si `replyViaContactEmail` est actif sous un formulaire actif** ; jamais rendu sur la page publique |
| `contactFormEnabled`| bool                | défaut effectif vrai (posé par le hook de création sauf `false` explicite) ; faux = page publiée sans section de contact et routes `/contact` et `/merci` en 404 |
| `publicEventsEnabled`| bool               | défaut effectif vrai (posé par le hook de création sauf `false` explicite ; backfill vrai) ; faux = bloc « Nos prochaines cantines » absent de la page publique et événements exclus du `<lastmod>` |
| `replyViaContactEmail`| bool               | facultatif, défaut effectif faux ; vrai = opt-out de la conversation par lien : réponse de l'équipe avec `Reply-To = contactEmail`, sans bouton vers la page de conversation (la conversation quitte l'application) |
| `region`            | select mono         | 18 régions françaises (slugs ci-dessous) ; facultative, y compris à la publication ; utilisée par le filtre par région de l'annuaire |
| `theme`             | text                | slug de thème (enka, ocean, foret, ambre, aubergine, corail, ardoise, nuit, cave) ; vide/inconnu → enka au rendu ; max 40 |
| `headingSize`       | text                | taille des titres h1/h2 : compact \| normal \| large ; vide/inconnu → normal |
| `headingUnderline`  | bool                | soulignement des h1/h2 ; défaut vrai |
| `headingCapitalize` | bool                | majuscules sur h1/h2 ; défaut faux |
| `sectionAboutTitle` | text                | titre de la section « À propos » (max 40, vide → défaut) ; la section n'est rendue que si `summary` ou `body` est non vide |
| `sectionAnnoncesTitle` | text             | titre de la section « Annonces » (max 40, vide → défaut) |
| `sectionCantinesTitle` | text             | titre de la section « Nos prochaines cantines » (max 40, vide → défaut) |
| `sectionContactTitle` | text             | titre de la section « Nous contacter » (max 40, vide → défaut) |
| `contactFormIntro`  | text                | introduction du formulaire de contact (max 300, vide → défaut) |
| `logo`              | file (unique)       | logo de l'équipe, jpeg/png/webp, 2 Mo max, non protégé, sans miniatures ; servi par `/api/files/team_pages/{id}/{fichier}` ; affiché à côté du nom et dans la carte d'annuaire |
| `banner`            | file (unique)       | bannière en bande 3:1, jpeg/png/webp, 2 Mo max, non protégé, sans miniatures ; sert d'`og:image` quand elle existe |
| `created`/`updated` | autodate            | —                                                                                                                              |

Régions (`region`) : `auvergne-rhone-alpes`, `bourgogne-franche-comte`,
`bretagne`, `centre-val-de-loire`, `corse`, `grand-est`, `hauts-de-france`,
`ile-de-france`, `normandie`, `nouvelle-aquitaine`, `occitanie`,
`pays-de-la-loire`, `provence-alpes-cote-d-azur`, `guadeloupe`, `guyane`,
`martinique`, `mayotte`, `la-reunion`.

Règles API (lecture par les **membres** de l'équipe, écriture **owners**
seuls — aucune règle anonyme, la lecture publique passe par les routes HTML
serveur qui contournent les règles via `$app`). Un membre non owner doit
pouvoir savoir si la page de son équipe est publiée et affiche les
événements (`published && publicEventsEnabled`) pour que l'édition
d'événement lui propose l'opt-in public de son équipe ; `members` contient
les owners (création : les deux ; promotion : pas de retrait ; départ :
retrait des deux). Migration `1797801200_team_pages_members_can_read.js` :
seule la lecture change.

| Règle    | Valeur                                                                                     |
| -------- | ------------------------------------------------------------------------------------------ |
| `list`   | `@request.auth.id != "" && team.members ~ @request.auth.id`                                |
| `view`   | idem `list`                                                                                |
| `create` | `@request.auth.id != "" && @request.body.team.owners ~ @request.auth.id`                   |
| `update` | `@request.auth.id != "" && team.owners ~ @request.auth.id && @request.body.slug:changed = false && @request.body.team:changed = false` |
| `delete` | `null` — suppression réservée au superuser ; masquer (`published = false`) est le geste courant |

Hooks (`pocketbase/pb_hooks/team-pages.pb.js`, tag `team_pages`) :

- **`onRecordCreateRequest`** : force `slug = slugify(teams.name)` (patron
  `lib/team-page-slug.js` — NFD/diacritiques → ASCII minuscules, `-`, troncature
  ≤ 60, repli `equipe`, slugs réservés `contact`/`merci` suffixés, collision →
  `-2`, `-3`… calculée sur la base unique), pose `published` à vrai seulement
  si le corps l'envoie explicitement vrai (`true` JSON ou `"true"` en
  multipart), faux sinon, et pose `contactFormEnabled = true` et
  `publicEventsEnabled = true` sauf envoi explicite de `false`. Une création
  publiée sans nom public est refusée par `onRecordValidate`. Mesuré sur 0.41.1 : s'exécute avant la validation du
  champ requis, tout `slug` client est ignoré ; le superuser passe aussi par le
  hook.
- **`onRecordValidate`** (toute sauvegarde) : bornes `name` ≤ 50, `city` ≤ 50,
  `department` ≤ 60, `annonces` ≤ 1200, `summary` ≤ 250, `body` ≤ 2000 ;
  `published = true` exige un `name` non vide (message « Renseignez un nom
  public pour publier la page. ») et, si `contactFormEnabled = true` **et**
  `replyViaContactEmail = true`, un `contactEmail` non vide et valide (format
  simple, sans CR/LF, ≤ 254 —
  `lib/public-base-url.js::isValidEmailAddress`) ; la `region` reste
  facultative à la publication ; `slug` et `team` immuables sur update
  (comparaison à `record.original()`) ; rejet `throw new
  BadRequestError(message)` → HTTP 400 + message (`ValidationError` non
  utilisé). L'email ne sert qu'au `Reply-To` du mode « réponses par email » :
  formulaire désactivé ou `replyViaContactEmail = false`, `contactEmail` n'est
  pas requis pour publier.
  `name`, `city`, `department` et `annonces` restent facultatifs au brouillon.

## Collection `team_contact_requests` — hors sync, demandes de contact

Une ligne par demande de contact envoyée depuis une page publique — **la ligne
est la conversation** : message initial du visiteur (`message`) puis fil
`messages` à deux voix (`author: "team" | "visitor"`). Index
`idx_team_contact_requests_team_updated (team, updated)` et index unique
`idx_team_contact_requests_reply_token (replyToken)`. Migrations
`1797800100_team_contact_requests.js`,
`1797800500_team_contact_request_type.js` et
`1797800900_team_contact_conversation.js` (`replies` → `messages` par copie de
données explicite, `subject`, `replyToken` caché backfillé sur l'existant, index
unique ; arbitrage [ADR 0031](adr/0031-conversation-contact-lien-jeton.md)).
**Hors moteur de sync** (ADR 0027) : service direct
`svelte-app/src/lib/services/pb-contact-requests.ts` + store mémoire TTL 60 s
(`ContactRequestsStore.svelte.ts`, primitive `utils/keyed-cache.svelte.ts` —
ADR 0032, vidé au changement d'identité) ; aucun email de visiteur dans Dexie ;
aucune tombstone (suppression réelle). Le store porte une **déclaration SSE de
session** sur `team_contact_requests/*` (signal de refetch — `load(force)` si
l'équipe est en cache —, pas de réplication ; ADR 0027 amendé). La suppression
d'une équipe purge ses demandes (`cascade-delete-teams.pb.js`).

| Champ           | Type          | Rôle / contrainte                                                                                     |
| --------------- | ------------- | ------------------------------------------------------------------------------------------------------- |
| `team`          | relation mono `teams` | requis (équipe destinataire)                                                                   |
| `senderName`    | text          | requis, max 100                                                                                        |
| `senderEmail`   | email         | requis ; borne 254 portée par la validation de route (`lib/team-contact.js::isValidEmail`)             |
| `subject`       | text          | facultatif, max 150 ; objet du message du visiteur, une ligne (formulaire public, required côté route) |
| `message`       | text          | requis, max 4000 (message initial du visiteur)                                                          |
| `requestType`   | select mono   | `event`, `other` ; facultatif — défaut effectif `other` si vide/absent (enregistrements antérieurs)    |
| `eventDate`     | date          | date de l'événement proposé ; requise pour `requestType = "event"`, jetée sinon                        |
| `eventCovers`   | number        | entier 0..10000 ; `0` ou absent = non renseigné ; optionnel                                            |
| `eventLocation` | text          | lieu de l'événement proposé ; optionnel, max 200                                                       |
| `status`        | select mono   | `new`, `read`, `answered`, `archived` ; requis, `new` à la réception                                   |
| `messages`      | json          | fil append-only `{ at, author, byName, body, emailOk }` ; `author` absent/inconnu = `team`, `emailOk` ne vaut que pour `team` ; pas de défaut en schéma : posé `[]` explicitement à l'écriture |
| `replyToken`    | text          | facultatif, `hidden` ; jeton du lien de conversation (32 alphanumériques, `$security.randomStringWithAlphabet` côté serveur, unique) ; jamais exposé par l'API |
| `created`/`updated` | autodate  | `updated` est rafraîchi à toute sauvegarde (réponse, réponse visiteur, changement de statut) — base de la rétention |

Règles API :

- `list` / `view` : `@request.auth.id != "" && team.members ~ @request.auth.id`.
- `create` : `null` — seule la route POST publique écrit via `$app.save`.
- `update` : membres + champs figés (`@request.body.team:changed = false`,
  `senderName`, `senderEmail`, `message`, `messages` :changed = false) +
  transitions de `status` : inchangé, `new → read` (`@request.body.status =
  "read" && status = "new"`), `→ archived` depuis tout état non archivé.
  `answered` n'est posé que par la route de réponse (qui contourne les règles),
  aucun retour depuis `archived`. L'update partiel `{ status: "read" }` fonctionne ;
  un record complet dont `messages` est périmé est refusé. Les champs
  `requestType`/`eventDate`/`eventCovers`/`eventLocation`/`subject`/`replyToken`
  ne figurent pas dans la clause `:changed` de l'`updateRule` (règle inchangée
  hors renommage `messages`) : ils sont écrits par les routes publiques, et un
  update API par un membre peut modifier `requestType`/`subject` (les champs
  événement restent sans erreur).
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

Migrations `1797800300_events_public_fields.js` (cinq champs) et
`1797801100_events_public_teams.js` (`publicTeams` + backfill), **aucune règle
API modifiée** — les champs publics suivent `events.updateRule` (créateur,
`guestUsers`, membres d'une équipe rattachée ; le registre RSVP `contributors`
n'entre pas), garde serveur grossière ; l'opt-in est gouverné côté client par
le gate produit `canUserEditEvent` (créateur + participants confirmés), comme
la modale d'édition (ADR 0028 § Conséquences).

| Champ              | Type   | Contrainte / rôle                                                                |
| ------------------ | ------ | ---------------------------------------------------------------------------------- |
| `listedPublicly`   | bool   | **miroir serveur** de `publicTeams` non vide (valeur client ignorée) ; défaut effectif faux |
| `publicTeams`      | json   | snapshot `[{ id, name }]` des équipes dont la page publique affiche l'événement ; nom forcé serveur, 50 entrées max |
| `publicDescription`| text   | max 2000 (borné par le schéma)                                                    |
| `publicDateStart`  | date   | requis quand `publicTeams` est non vide                                           |
| `publicDateEnd`    | date   | optionnel ; doit être ≥ `publicDateStart` si renseigné                            |
| `publicLocation`   | text   | max 200 (borné par le schéma)                                                     |

Hook `pocketbase/pb_hooks/events-public-fields.pb.js` (`onRecordValidate`, tag
`events`) : normalise `publicTeams` — entrées `{ id }` texte dédoublonnées,
`name` **forcé depuis le record `teams`** (équipe inconnue retirée), borne 50
(`BadRequestError` → 400) — puis force `listedPublicly = publicTeams.length >
0` ; `listedPublicly = true` exige `publicDateStart` non vide et `publicDateEnd
≥ publicDateStart`. `publicTeams` n'est pas borné à `events.teams` : un membre
publie un événement sur la page de son équipe sans qu'elle soit invitée à
l'événement. Les bornes des textes publics vivent dans le schéma (`max`), le
hook ne les duplique pas. Retirer une équipe du public conserve les champs
publics. La page publique ne lit que le nom + ces quatre champs (jamais
`description`, `location`, `dateStart`, `dateEnd`, `meals`, `contributors`,
`guestUsers`, etc.) ; prédicat public et rendu :
[`pocketbase-flux-metier.md`](pocketbase-flux-metier.md) § Pages publiques
d'équipes — annuaire, formulaire, réponse et rétention ; arbitrage
[ADR 0028](adr/0028-evenements-publies-champs-publics.md).

## Collections `team_borrowers` et `team_borrower_settings` — hors sync, emprunteurs d'équipe

Migration `1797800800_team_borrowers.js` (postérieure au snapshot). **Hors
moteur de sync** (ADR 0027, ADR 0029) : ni registre, ni tombstone, ni table
Dexie, ni SSE ; services directs
`svelte-app/src/lib/services/pb-borrowers-owner.ts` (côté responsable) et
`pb-borrowers-space.ts` (Espace emprunteur), store mémoire TTL 60 s par équipe
(`TeamBorrowersStore.svelte.ts`, identité notifiée par les composants). La
suppression d'une équipe purge les deux collections
(`cascade-delete-teams.pb.js`) ; celle d'un compte supprime ses lignes
`team_borrowers` (`account-deletion.pb.js`) et PocketBase nullifie
`invitedBy`/`revokedBy` des autres lignes (relations `users` sans cascade —
ADR 0014).

### Collection `team_borrowers` — état seul, une ligne par couple

| Champ         | Type                | Rôle / contrainte                                                                                       |
| ------------- | ------------------- | ------------------------------------------------------------------------------------------------------- |
| `team`        | relation mono `teams` | requis ; équipe qui accorde le droit d'emprunt                                                        |
| `user`        | relation mono `users` | requis, `cascadeDelete: false` ; compte emprunteur (jamais membre actuel de l'équipe)                 |
| `status`      | select mono         | `active` ou `revoked` ; requis                                                                          |
| `source`      | select mono         | `link` ou `invitation` ; requis                                                                         |
| `invitedBy`   | relation mono `users` | optionnel ; responsable auteur de l'invitation (nullifié à la suppression du compte)                  |
| `revokedAt`   | date                | date de la révocation (absente tant que la ligne est active)                                            |
| `revokedBy`   | relation mono `users` | optionnel ; responsable auteur de la révocation                                                       |
| `created`/`updated` | autodate      | —                                                                                                       |

Index unique composite `idx_team_borrowers_team_user (team, user)` — une seule
ligne par couple (équipe, compte) pour toujours : la réactivation met à jour
la ligne existante (jamais de nouvelle ligne).

Règles API : `list`/`view` = `@request.auth.id != "" && team.owners ~
@request.auth.id` ; `create`/`update`/`delete` = `null` (écritures par routes
et hooks serveur seuls). Mesuré sur PocketBase 0.41.1 : une règle
`createRule`/`updateRule` fausse répond **400** ; une règle `null` (écriture
directe sur `team_borrowers`/`team_borrower_settings`) répond **403**.

**Invariant membre ≠ emprunteur à ligne.** Aucune ligne `team_borrowers`
n'existe pour un membre actuel de l'équipe. Tenu par : `borrower-join` et
`borrower-invite` renvoient `already_member` sans écrire ; le hook modèle
`team-borrowers-invariant.pb.js` (`onRecordCreate`/`onRecordUpdate` sur
`team_borrowers`, décision `lib/team-borrowers-invariant.js`) refuse une ligne
dont l'utilisateur est membre (400 « Un membre de l'équipe ne peut pas être
emprunteur. ») ; un hook modèle `onRecordUpdate` sur `teams` supprime les
lignes des utilisateurs **nouvellement** ajoutés à `members` (comparaison
`original().members`) — couvre l'invitation membre, la promotion et toute
écriture API de `members`. Un membre retiré de l'équipe redevient visiteur
(plus de ligne) et peut ré-adhérer par lien ou invitation ; les prêts existants
d'un emprunteur promu membre ne sont pas modifiés (une demande `asked` reste
une réservation traitée par le flux membre).

### Collection `team_borrower_settings` — réglages par équipe

| Champ                 | Type              | Rôle / contrainte                                                                                       |
| --------------------- | ----------------- | ------------------------------------------------------------------------------------------------------- |
| `team`                | relation mono `teams` | requis ; unique (`idx_team_borrower_settings_team`) — une ligne au plus par équipe                    |
| `token`               | text              | requis, min 32 ; unique (`idx_team_borrower_settings_token`) ; jeton URL-safe généré côté serveur : 48 caractères alphanumériques |
| `linkEnabled`         | bool              | lien emprunteur actif ; absence de ligne = défaut effectif faux ; posé vrai à la création par `ensure` |
| `allowBorrowerReturn` | bool              | autorise l'emprunteur à déclarer un retour ; **défaut faux**                                            |
| `rotatedAt`           | date              | date de la dernière rotation du jeton                                                                   |
| `created`/`updated`   | autodate          | —                                                                                                       |

Règles API : `list`/`view` = `@request.auth.id != "" && team.owners ~
@request.auth.id` ; `create`/`update`/`delete` = `null` (route
`borrower-settings` seule).

**Absence de ligne = réglages par défaut effectifs** : `linkEnabled: false`,
`allowBorrowerReturn: false` — aucun jeton n'existe tant que le responsable
n'a pas ouvert la gestion. L'ouverture de l'onglet « Emprunteurs » ou de la
modale du Lien emprunteur envoie `borrower-settings` `action: "ensure"`
(création `linkEnabled: true`, `allowBorrowerReturn: false`, jeton). Un
emprunteur invité peut exister sans ligne de réglages : son Espace emprunteur
applique les défauts. Désactiver le lien ou régénérer le jeton n'affecte ni
les emprunteurs existants (l'accès à l'Espace emprunteur ne dépend pas du
lien) ni leurs Demandes d'emprunt ou Emprunts : seules les adhésions futures
avec l'ancien lien sont refusées (`link_disabled` / `invalid_token`).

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
11. **Champs fichier (`team_pages.logo`/`banner`) et relecture après
    écriture.** PocketBase réassigne un suffixe aléatoire au nom stocké d'un
    fichier téléversé (remplacer une image change donc son URL), et un record
    relu dans le même handler après un `save` peut rendre l'état mis en cache
    au premier accès — relire le record frais (`$app.findRecordById`) quand le
    handler a besoin de la valeur écrite. Un fichier `protected: false` est
    publiquement accessible par son URL
    (`/api/files/{collection}/{id}/{fichier}`) sans passer par `viewRule`
    (ADR 0034 — personnalisation de la page publique).

## Hooks et routes serveur

Runtime : **JSVM (goja)** — tous les hooks vivent dans
`pocketbase/pb_hooks/` en `.pb.js`. Version courante, dépôt officiel et
historique des mesures :
[pocketbase-prod-runbook.md](pocketbase-prod-runbook.md) § *Version courante
et sources officielles* (les `0.41.1` ci-dessous sont des mesures datées,
pas une assertion de version courante). Le moteur est `ECMAScript 5.1(+)` :
ES6+ courant (`const`/`let`, arrows, template literals, déstructuration,
optional chaining, `Array.at`…) et au-delà partiel, sans borne d'édition
officielle (goja n'annonce pas « ES2020 ») ; le style `var`/function des
fichiers existants est une cohérence locale, pas une contrainte moteur.
Doctrine pour les nouveaux fichiers : CJS moderne (`const`/`let`, arrows,
`module.exports`), handlers synchrones. Les vraies contraintes, mesurées
sur 0.41.1 : pas d'ESM (`require()` CommonJS uniquement) ; handlers
non-async, sérialisés puis rejoués isolément — toute aide se charge
**dans** le handler par `require(__hooks + "/lib/…")` (chemin absolu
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

Piège mesuré (25-12-2026) : dans un handler `*.pb.js`, réutiliser un `var`
pour deux rôles (ex. `var validation` entre la lib requise et le résultat de
`validateUpdatePayload`) écrase la lib sans erreur, et passe Vitest, `check`
et le formatter — seule une sonde PB réelle le voit
(`scripts_dev/probe-borrower-loans.ts`). Nommer distinctement les libs
requises et les résultats de validation.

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
| `cascade-delete-event.pb.js`               | events, before delete                           | Purge les enfants (`products`, `purchases`, `event_materiel`, `event_todos`, `teamdocs`, `share_links`), puis traite les prêts liés : `asked` (toute date) et `accepted` à venir → `canceled` avec tampon de clôture sans entrée `modifications` ; `accepted` commencé et terminaux → conservés, `eventId` vidé explicitement, snapshot `eventName` gardé — voir § Projection serveur `event_materiel` |
| `cascade-delete-teams.pb.js`               | teams, before delete                            | Purge materiel, teamdocs, share_links, loans, `team_pages`, `team_contact_requests`, `team_borrowers` et `team_borrower_settings` de l'équipe et la retire des `events.teams`, puis nettoie les projections `event_materiel` des prêts supprimés pour les événements non passés (`dateEnd` vide ou ≥ jour serveur UTC, index `loanId`, règles de header partagé) |
| `materiel-delete-guard.pb.js`              | materiel, before delete                         | Refuse la suppression d'un matériel prêté (référence faible json)                                                                                                                                     |
| `recipe-delete-guard.pb.js`                | recipes, before delete (requête)                | Refuse (400 + noms) la suppression d'une recette référencée dans `meals` d'un event `proposition`/`confirmed` ; fail-closed sur tout autre statut, tolérance `archive`/`canceled`                     |
| `recipe-revisions.pb.js`                   | recipes, after update (requête)                 | Écrit une `recipe_revisions` attribuée (snapshot contenu seul) après un update réussi ; ignore superuser et les écritures de droits seuls                                                             |
| `account-deletion.pb.js`                   | users, before delete                            | Refuse un prêt actif ou un dernier owner sans successeur ; sinon supprime ou re-sauve les équipes (`team_left`), nettoie les snapshots `events` et supprime ses lignes `team_borrowers` ; route d'audit `account-deletion-audit` (ADR 0014) |
| `reviews.pb.js`                            | recipe_reviews, model / request / after success | Pose `authorName` (nom → email → chaîne vide) ; réinitialise `createdBy`/`recipe`/`authorName` sur update ; recale `recipe_stats` après create/update/delete (recette absente tolérée)                |
| `review-digest.pb.js`                      | cron `review_digest`, 07:00                     | Résumé quotidien opt-in des avis, un email groupé par auteur et par jour ; inactif sans `ENKA_REVIEW_DIGEST_ENABLED=1`                                                                                |
| `mailings.pb.js`                           | `mailings`, after update (modèle)               | Campagnes superuser : envoi par lots sur `sending` + `dispatched = false`, garde d'idempotence, trace et rejeu ; inactif sans `ENKA_MAILINGS_ENABLED=1`, transport fictif avec `ENKA_MAILINGS_DRY_RUN=1` |
| `tombstones.pb.js`                         | collections syncées, after delete               | Écrit la tombstone `deletions`                                                                                                                                                                        |
| `password-reset-marker.pb.js`              | users, onRecordConfirmPasswordResetRequest      | Repasse `passwordResetRequired` à faux avant la sauvegarde du nouveau mot de passe                                                                                                                     |
| `materiel-loan-trace.pb.js`                | materiel_loan, onRecordUpdateRequest            | Journal `modifications` append-only **atomique** (transaction du hook, fusion par `entryId` sur le stocké frais, acteur + action dérivés côté serveur) + tampon de clôture `completedAt`/`completedBy*` — voir § Collection `materiel_loan` — traçabilité des acteurs |
| `materiel-loan-projection.pb.js`           | materiel_loan, onRecordCreate/Update/DeleteRequest | Projection `event_materiel` des lignes de prêt (membres seulement, `ownerId.members ~ auth` ; superuser, auth hors `users` et non-membres ignorés) : garde `eventId` créé/changé sous prédicat participant avant `e.next()`, puis plan `upsert` (relecture fraîche) ou `remove` par `loanId` dans la transaction — voir § Projection serveur `event_materiel` |
| `event-loan-reduce.pb.js`                  | POST `/api/enka/event-loan-reduce`              | Baisse seule (jamais de hausse) des items d'un prêt d'une autre équipe par un participant de l'événement lié, jour client borné, planificateur `event-materiel-projection.js` en mode `reduce` dans la transaction (allocation mise à jour ou retirée, header auto vide supprimé, header manuel intact) — voir § Route `event-loan-reduce` |
| `team-pages.pb.js`                         | hooks `team_pages` + GET `/cantines`, `/cantines/{slug}`, `/sitemap.xml`, attrape-tout `/cantines/{path...}` | Création (slug serveur, brouillon, formulaire et prochaines cantines par défaut), validation de publication (nom public, email si formulaire actif ; région facultative), rendu HTML `$template` de l'annuaire, des pages publiées et du sitemap — voir § Routes des pages publiques d'équipes |
| `team-contact.pb.js`                       | POST/GET `/cantines/{slug}/contact`, GET `/cantines/{slug}/merci`, GET/POST `/cantines/{slug}/conversation/{token}`, POST `/api/enka/contact-reply`, cron `purge_team_contact_requests` | Formulaire public (honeypot, validation dont objet et type/date d'événement, stockage `new` avec `messages: []`, `subject` et `replyToken` serveur, notification owners ∪ opt-in, 303), re-rendu d'erreurs 200, page merci, conversation par lien à jeton (page minimale date/canal, réponse visiteur appendue, notification équipe, 303 `?envoye=1`), réponse par email transactionnelle (sujet construit, bouton/lien ou opt-out `Reply-To` contactEmail), purge de rétention 12 mois — voir § Routes des pages publiques d'équipes |
| `events-public-fields.pb.js`               | events, `onRecordValidate`                      | Normalise `publicTeams` (dédoublonné, `name` forcé depuis `teams`, équipe inconnue retirée, 50 max), force `listedPublicly = publicTeams` non vide ; `listedPublicly = true` exige `publicDateStart` et `publicDateEnd ≥ publicDateStart` (400 + message) ; bornes des textes publics portées par le schéma (`max`) |
| `borrower-loan-create.pb.js`               | materiel_loan, `onRecordCreateRequest`          | Autorité de la création d'une Demande d'emprunt par un non-membre : emprunteur actif exigé (403), champs forcés, `eventId` accepté sous prédicat participant (`eventName` forcé serveur), validation (dates, items, stock exploitable, notes ≤ 500, plafond 5 `asked`), projection planifiée dans la transaction — § Collection `materiel_loan` |
| `team-borrowers-invariant.pb.js`           | `team_borrowers` create/update, `teams` update   | Invariant membre ≠ emprunteur à ligne : refuse une ligne de membre ; supprime les lignes des membres nouvellement ajoutés à `teams.members` (comparaison `original()`) — § Collections `team_borrowers` et `team_borrower_settings` |
| `borrower-settings.pb.js`                  | POST `/api/enka/borrower-settings`              | Owner-only : `ensure` / `update` / `rotate` des réglages (`team_borrower_settings`, jeton 48 alphanumérique unique, unicité rattrapée en transaction) — § Routes emprunteur et gestion des emprunteurs |
| `borrower-join.pb.js`                      | POST `/api/enka/borrower-join`                  | Adhésion par Lien emprunteur (jeton fait foi) : `invalid_token` / `link_disabled` / `already_member` / `revoked` / `already_borrower` / `joined` ; email « nouvel emprunteur » aux owners après commit — § Routes emprunteur et gestion des emprunteurs |
| `borrower-space.pb.js`                     | POST `/api/enka/borrower-space`                 | État et projection de l'Espace emprunteur : statut (`member`/`active`/`revoked`/`none`), réglage, prêts filtrés serveur (`eventId`/`eventName` projetés), `events` pour `active` seulement (événements où l'appelant est participant, non `canceled`/`archive`, non passés), catalogue disponible sur période (`active`, `excludeLoanId` honoré pour un prêt de l'équipe de l'appelant), `contactUrl` (`revoked`) — § Routes emprunteur et gestion des emprunteurs |
| `borrower-loan-update.pb.js`               | POST `/api/enka/borrower-loan-update`           | Édition d'un prêt par un emprunteur actif (fenêtres de la politique miroir, `eventId` accepté sous prédicat participant et `eventName` forcé serveur, validation, idempotence par état + `entryId`, journal `amended`, ligne résolue par `(loan.ownerId, auth)`) ; projection retirée/réécrite par le planificateur dans la transaction — § Routes emprunteur et gestion des emprunteurs |
| `borrower-loan-cancel.pb.js`               | POST `/api/enka/borrower-loan-cancel`           | Annulation par l'emprunteur (actif : `asked`/`accepted` jusqu'au jour de début inclus ; révoqué : `accepted` seul), clôture tamponnée, journal `amended`, idempotence par état ; projection retirée par le planificateur dans la transaction — § Routes emprunteur et gestion des emprunteurs |
| `borrower-loan-return.pb.js`               | POST `/api/enka/borrower-loan-return`           | Déclaration de retour par l'emprunteur (actif ou révoqué) si `allowBorrowerReturn` actif : validation des déclarations, stock relatif transactionnel (`quantity −= lost`, `repairQuantity += broken`), refus perte > stock frais, clôture `completed`, journal `amended` ; projection conservée `confirmed` par le planificateur (quantités d'allocation à jour, déclarations `lost`/`broken` portées par le prêt) — § Routes emprunteur et gestion des emprunteurs |
| `borrower-invite.pb.js`                    | POST `/api/enka/borrower-invite`                | Owner-only : invitation de comptes existants (résolution email serveur) → `results` par destinataire (`not_found`/`already_member`/`already_borrower`/`reactivated`/`invited`), email au compte pour `invited`/`reactivated` — § Routes emprunteur et gestion des emprunteurs |
| `borrower-revoke.pb.js`                    | POST `/api/enka/borrower-revoke`                | Owner-only : révocation tracée (`status: revoked`, `revokedAt`, `revokedBy`), annulation transactionnelle des prêts `asked` du couple avec `entryId` généré serveur, projection des prêts annulés retirée par le planificateur, `accepted` intacts, email à l'emprunteur — § Routes emprunteur et gestion des emprunteurs |

### Projection serveur `event_materiel`

Arbitrage : [ADR 0033](adr/0033-projection-serveur-event-materiel.md). La
projection `event_materiel` d'un prêt lié à un événement (`eventId`/`eventName`
sur `materiel_loan`) est écrite **exclusivement côté serveur** : un header de
besoin et une allocation par matériel (`loanId`, `sourceMaterielId`,
`fromTeamName`, `who`, `where`…), planifiés dans la transaction de l'écriture
du prêt.

- **Planificateur pur** `lib/event-materiel-projection.js` (CJS autonome, sans
  `$app`) : `derivePbId` (parité avec `$lib/utils/pb-id.ts`), appariement de
  header par score de nom avec départage déterministe par `id` croissant,
  `planProjection(input) → { creates, updates, deleteIds }` en modes `upsert` /
  `reduce` / `remove`. Ids dérivés : `loan-header:{loanId}:{nom normalisé}` et
  `loan-allocation:{loanId}:{materielId}`. Le plan est déterministe et
  indépendant de l'ordre des lignes.
- **Statut d'allocation dérivé du prêt à chaque planification** : `asked` ou
  statut vide → `to_check`, `accepted` → `confirmed`,
  `completed`/`returned`/`archived` → `confirmed` conservé,
  `canceled`/`refused` → lignes retirées ; jamais `to_find`. Une allocation
  `to_check` porte `who` = `responsibleName` ; à l'acceptation elle passe
  `confirmed`.
- **Header partagé** : un header auto-créé (porteur d'un `loanId`) est supprimé
  dès qu'il n'a plus d'allocation ; encore référencé, il est conservé tel quel
  et son `loanId` reste le marqueur d'auto-création (jamais effacé). Un header
  manuel (`loanId` vide) n'est jamais supprimé par le planificateur ; chaque
  plan balaie en plus les headers auto-créés vides de l'événement planifié.
  La `quantity` d'un header (auto-créé compris) est éditable par les
  participants ; la suppression cliente du header auto-créé devenu vide par
  regroupement (`reattachAndCleanup`) est admise, bornée au marqueur `loanId`,
  convergente avec le balayage ; un header manuel vide n'est jamais supprimé
  implicitement.
- **Champs possédés** : la planification crée l'allocation avec `eventId`,
  `name`, `quantity`, `type` (`materiel.type || "other"`), `status`, `groupId`,
  `who`, `where`, `fromTeamName`, `sourceMaterielId`, `loanId`, `createdBy` ;
  sur une allocation existante elle met à jour `quantity` et `status` (dérivés
  du prêt) et préserve `groupId` et `who`/`where`/`notes` (gestes participants).
  La `quantity` d'un header (besoin) est un geste participant, jamais réécrite
  après création (valeur initiale d'un header auto-créé = quantité de l'item du
  prêt) ; `name`, `type`, `loanId`, `sourceMaterielId`, `fromTeamName` restent
  tenus par le serveur. Aucune écriture client de `quantity` ni de `status`
  d'allocation (le statut est dérivé du prêt à chaque planification).
- **Couche d'application** : portée par les handlers (`txApp` frais dans la
  transaction). `materiel-loan-projection.pb.js` capte les écritures API des
  **membres** (`ownerId.members ~ auth`, posts `/api/batch` compris) sur
  `materiel_loan` : ignore superuser, auth hors `users` et non-membres (le
  chemin emprunteur est planifié explicitement par ses routes) ; avant
  `e.next()`, valide un `eventId` créé ou changé (événement existant, non
  `canceled`/`archive`, non passé au jour serveur UTC, appelant participant) —
  un `eventId` inchangé n'est jamais revalidé ; après `e.next()`, relit le prêt
  frais et planifie (`upsert` depuis l'événement lié, `remove` par `loanId` en
  suppression ou détachement). `materiel-loan-trace.pb.js`, chargé après en
  ordre alphabétique, journalise dans la même transaction. `borrower-loan-create`,
  `borrower-loan-update`, `borrower-loan-cancel`, `borrower-loan-return`,
  `borrower-revoke`, `event-loan-reduce` et les cascades d'événement/équipe
  appellent explicitement le planificateur.
- **Collision d'id dérivé** : si un prêt créateur change d'événement A→B alors
  que l'id `loan-header:{loanId}:{nom}` est déjà pris dans l'événement cible
  par un header partagé resté dans A (avec son `loanId`), l'application du plan
  re-dérive l'id du header créé et le `groupId` des allocations du plan avec
  l'événement cible ; ailleurs les ids restent dérivés du prêt.
- **Changement d'événement, détachement, statuts terminaux** : les lignes du
  prêt dans l'ancien événement sont retirées par `loanId` (tous événements) puis
  le nouveau est projeté ; un détachement (`eventId` vide) retire par `loanId` ;
  un refus ou une annulation retire ; un retour conserve `confirmed`.
- **Côté client** : lecture de la projection (Dexie/SSE/delta) et écriture des
  besoins manuels (`loanId` vide) ; pour les lignes de prêt, le client ne
  crée/supprime plus de ligne et ne fixe ni `quantity` ni `status`
  d'allocation (statut dérivé du prêt). Gestes participants admis sur ces
  lignes : `who`/`where`/`notes`, `groupId` d'une allocation (regroupement),
  `quantity` d'un header (besoin), suppression du header auto-créé devenu vide
  par le regroupement (bornée `loanId`). « Lier à un besoin existant » porte
  sur les allocations du header auto-créé : elles sont rattachées à la cible,
  puis le header vidé est supprimé. La suppression d'une allocation liée à un
  prêt met à jour le prêt local (`stageLoanUpdate`), ou pour un prêt
  étranger/non chargé appelle la route `event-loan-reduce` à 0 (aucun succès
  silencieux sans écriture) ; un échec de route remonte son message serveur
  (`responseMessageOf`) et le lot manuel n'est pas envoyé.
- **Tolérance API** : un PATCH/DELETE API direct d'une allocation de prêt par
  un participant n'est pas gardé côté serveur (les verrous sont d'interface) ;
  la planification suivante du prêt rétablit `quantity`/`status` d'une
  allocation appariée et recrée une allocation supprimée avec son id dérivé.
  Elle ne répare ni `name`, `type`, `loanId`, `sourceMaterielId` d'une
  allocation existante ni la suppression directe d'un header auto-créé
  (l'allocation restante garde un `groupId` pendard, invisible du
  regroupement). `groupId`, `quantity` de header, `who`/`where`/`notes` sont
  des gestes participants : ni gardés ni rétablis par conception.
- **Cascades** : suppression d'un événement → `asked` (toute date) et
  `accepted` à venir (`startDate` absente ou > jour serveur UTC) passent
  `canceled` avec tampon de clôture sans entrée `modifications` ; `accepted`
  commencé et `completed`/`returned`/`archived` sont conservés avec `eventId`
  vidé explicitement et snapshot `eventName` gardé ; `canceled`/`refused`
  inchangés ; les `event_materiel` enfants restent supprimés. Suppression
  d'équipe → nettoyage des projections des prêts supprimés pour les événements
  non passés seulement (`dateEnd` vide ou ≥ jour serveur UTC, lignes relues par
  l'index `idx_event_materiel_loanId`). Aucun signal ni notification n'est émis
  côté événement (arbitrage 26-12-2026) : la projection reflète l'état courant
  des prêts, la disparition d'une ligne suit celle du prêt comme pour toute
  annulation, suppression ou baisse à 0 ; les événements passés gardent leurs
  lignes comme trace (`loanId` mort toléré).

### Route `event-loan-reduce` — baisse seule inter-teams

`POST /api/enka/event-loan-reduce` (auth requise), body borné
`{eventId, loanId, items: [{materielId, quantity}], clientToday}` où
`quantity` est la quantité **cible** (≥ 0) et `clientToday`
(`YYYY-MM-DD`, jour **local** du client) borne la phase éditable : le serveur
ne l'accepte qu'à ±1 jour de son jour UTC — borne de confiance documentée
dans `resolveClientToday` (un mensonge ne gagne qu'un jour de bord) ;
absent, invalide ou hors fenêtre → jour UTC serveur (repli, pas un rejet).
Décision pure dans `lib/event-loan-reduce.js` (testée côté app comme les
autres libs de hooks) ; le prédicat participant est le module unique
`lib/event-participant.js`, injecté comme fait obligatoire ; le handler résout
événement, participant et prêt frais **dans** l'unique transaction
(`runInTransaction` — tout est commit ou rien, aucune résolution hors
transaction ne peut berner l'écriture).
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
ce chemin) par le planificateur `lib/event-materiel-projection.js` (mode
`reduce`) : allocation supprimée à 0, ou `quantity` et `status` dérivés du
prêt ; header auto-créé **conservé tel quel avec son `loanId` inchangé** s'il
reste un autre apport le référençant, supprimé seulement s'il ne reste plus
aucune allocation ; header manuel conservé. Réponse `200 {ok, loanId, items}`.

### Routes des pages publiques d'équipes

Sondes runtime sur PocketBase 0.41.1 (copie jetable de `pb_data` +
`pb_migrations` + `pb_hooks`, `--migrationsDir` sur la copie) ; preuves
rejouables : `scripts_dev/probe-team-pages.ts` (150 VERDICT) et
`scripts_dev/smoke-public-pages.sh`.

**Gabarits `$template` et rendu.** Les gabarits Go
(`pocketbase/pb_hooks/views/team-pages/{layout,team,directory,not-found,thanks,conversation}.html`)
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
`team-pages.pb.js` ; ses routes `/contact`, `/merci` et
`/conversation/{token}` priment sur l'attrape-tout `GET /cantines/{path...}`,
enregistré en dernier dans `team-pages.pb.js`. Paramètres lus par `e.request.pathValue("slug")` /
`pathValue("path")` (`{path...}` attrape-tout). `e.html(code, html)` et
`e.string(code, body)` conservent les en-têtes posés par
`e.response.header().set` (Content-Type, Cache-Control, CSP, sécurité) ; aucun
`Set-Cookie`. `/cantines/{slug}/` (slash final) tombe sur l'attrape-tout → 404
HTML, aucune redirection en v1.

| Route | Contrat |
| --- | --- |
| `GET /cantines` | 200 HTML annuaire des pages publiées (nom, ville, département, région, résumé ; tri nom) ; `?region=<slug>` connu filtre (`noindex, follow` + canonical auto-référent, titre dédié) ; région absente/inconnue = liste complète indexable ; états vides explicites ; `Cache-Control: public, max-age=60, s-maxage=300` |
| `GET /cantines/{slug}` | 200 HTML page publiée (title, meta — ville · département · région, canonical absolu, OG/Twitter, JSON-LD `Organization` avec `addressLocality` et `addressRegion`, sections À propos (seulement si `summary` ou `body` non vide) / Annonces (si `annonces` non vide) / Nos prochaines cantines (conditionnelle à `publicEventsEnabled` ; événements dont `events.publicTeams` contient l'`id` de l'équipe et publiés au sens d'`isPublishedEvent`) / Nous contacter, aucun `contactEmail`) ; 404 HTML `no-store` + `X-Robots-Tag: noindex` si inconnu/non publié |
| `GET /sitemap.xml` | 200 `application/xml; charset=utf-8` ; URLs absolues échappées ; `<lastmod>` = max réel (`team_pages.updated`, `teams.updated`, `events.updated` des événements publiés pour cette page — `id` de l'équipe dans `events.publicTeams` — seulement si `publicEventsEnabled` est vrai ; `/cantines` = max des pages publiées, omis sans donnée) |
| `POST /cantines/{slug}/contact` | middlewares `$apis.bodyLimit(16 * 1024)` (413 JSON au-delà, avant handler) ; page publiée avec formulaire sinon 404 HTML ; corps urlencodé lu par `e.request.postFormValue(nom)` ; honeypot `website` non vide → 303 `/merci` sans écriture ; validation (`lib/team-contact.js`) : `subject` requis ≤ 150 une ligne, `requestType` `event` exige `eventDate` calendaire (`YYYY-MM-DD`), `eventCovers` entier 1..10000 optionnel (0/vide = non renseigné), `eventLocation` ≤ 200 optionnel ; `other` (ou type inconnu/vide) jette les champs événement (valeurs vidées, aucune écriture) ; erreurs : 200 HTML `no-store` + `noindex` (résumé `role="alert"`, messages `aria-describedby`, valeurs conservées, champ date marqué `aria-required="true"` sans `required` HTML, n'exige pas `ENKA_BASE_URL` mais exige `ENKA_PUBLIC_CONTACT_EMAIL`) ; valide : `$app.save` du record `status: "new"`, `subject`, `messages: []`, `replyToken` (`$security.randomStringWithAlphabet` 32 alphanumériques), `requestType` puis, pour `event` seulement, `eventDate`, `eventCovers` si > 0 et `eventLocation` si non vide, notification best-effort (dry-run `ENKA_CONTACT_MAIL_DRY_RUN=1` loggé `[contact][dry-run]`), `e.redirect(303, "/cantines/{slug}/merci")` (`Location` relatif, `no-store`, `noindex`) — base URL absente : demande enregistrée, notification sautée avec log |
| `GET /cantines/{slug}/conversation/{token}` | 200 HTML `conversation.html` (`Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, CSP) si `replyToken` connu et `team_pages.slug`/`team` concordants — page **non publiée acceptée** (capacité établie) ; 404 HTML identique pour jeton inconnu/vide, page absente ou slug discordant ; exige `ENKA_PUBLIC_CONTACT_EMAIL` (500 fermé) ; chronologie minimale `{ dateText, authorText }` : première entrée `created` (« Votre message »), puis `messages[].at` par auteur (« Réponse de l'équipe (envoyée par email) », « Votre message (envoyé depuis cette page) »), dates en journée Europe/Paris, **aucun corps/nom/email** ; formulaire `body` 1..2000 ; `?envoye=1` → bannière `role="status"` |
| `POST /cantines/{slug}/conversation/{token}` | `$apis.bodyLimit(16 * 1024)` ; même résolution/404 que GET ; `body` 1..2000 (LF + trim, `lib/team-conversation.js::validateVisitorReply`) ; invalide → 200 HTML `no-store`/`noindex`/`no-referrer` re-rendu avec résumé `role="alert"`, valeur conservée, `aria-invalid`/`aria-describedby` ; valide → entrée `{ at, author: "visitor", byName: "", body, emailOk: false }` appendue à `messages`, `status = "new"` (rouvre `archived`), notification best-effort `notifyContactVisitorReply`, 303 relatif vers `/cantines/{slug}/conversation/{token}?envoye=1` ; pas de honeypot ni de rate-limit dédié (préfixe `/cantines/` hérité) |
| `GET /cantines/{slug}/contact` | 405 `text/plain` `no-store` + `noindex` + `Allow: POST` si page publiée avec formulaire ; 404 HTML sinon |
| `GET /cantines/{slug}/merci` | 200 HTML `thanks.html` (titre sur le nom public `team_pages.name`, `no-store`, `X-Robots-Tag: noindex`) si page publiée avec formulaire ; 404 sinon |
| `GET /cantines/{path...}` | attrape-tout → 404 HTML autonome « Page introuvable » (`no-store`, `noindex`) |
| `POST /api/enka/contact-reply` | `$apis.requireAuth()` + `bodyLimit(16 * 1024)` ; corps `{ requestId, body }` (`body` requis 1..2000 LF + trim via `lib/team-contact.js`) ; 404 demande inconnue, 403 non-membre ; en opt-out (`replyViaContactEmail = true`) `contactEmail` de la page de l'équipe requis et valide (400 sinon), non lu en mode lien ; dans `e.app.runInTransaction(txApp)` : relecture fraîche, génère `replyToken` s'il manque (enregistrements antérieurs), email au visiteur (`From` = `getSenderAddress()`, sujet `Re : ` + `buildContactSubject` avec repli « Re : votre demande à {team.name} », corps échappé) ; défaut : `Reply-To` = `mailer.getSenderAddress()` (no-reply) + bouton « Répondre à l'équipe » vers `/cantines/{slug}/conversation/{token}` (`ENKA_BASE_URL` requis, échec fermé 500) ; opt-out `team_pages.replyViaContactEmail = true` : `Reply-To` = `contactEmail`, pas de bouton, phrase de réponse directe (`replyByEmail`) ; ajout `{ at, author: "team", byName, body, emailOk: true }` à `messages`, `status = "answered"`, `txApp.save` ; échec d'envoi → transaction avortée (500, aucune écriture) ; dry-run → succès simulé loggé `[contact][dry-run] réponse …`, `answered` posé |

**En-têtes.** Pages publiques 200 : `Content-Type: text/html; charset=utf-8`,
`Content-Security-Policy: default-src 'none'; style-src 'self'; font-src
'self'; img-src 'self' data:; form-action 'self'; base-uri 'none';
frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, `Cache-Control: public,
max-age=60, s-maxage=300`. Route de conversation à jeton :
`Referrer-Policy: no-referrer` (le jeton ne fuit pas par le `Referer`),
`no-store` et `noindex` sur toutes ses réponses. 404, erreurs, 303, 405 et
conversation : `Cache-Control: no-store` ; `X-Robots-Tag: noindex` sur 404, merci,
405 et conversation.

**Échec fermé (`ENKA_BASE_URL`, `ENKA_PUBLIC_CONTACT_EMAIL`).**
`ENKA_BASE_URL` absente/invalide → 500 JSON/HTML + log sur `/cantines`,
`/cantines/{slug}`, `/sitemap.xml` ; `ENKA_PUBLIC_CONTACT_EMAIL`
absente/invalide → 500 + log sur les pages HTML publiques (annuaire, page,
404 attrape-tout) ; `/sitemap.xml` ne rend pas le pied de page et
n'en dépend pas. Le `POST /contact` valide stocke et redirige en relatif même
sans les deux (notification sautée avec log) ; son re-rendu d'erreurs 200
exige `ENKA_PUBLIC_CONTACT_EMAIL` (mention CNIL et canal de droits). La
conversation par lien exige `ENKA_PUBLIC_CONTACT_EMAIL` ; `ENKA_BASE_URL` est
exigée pour le lien de réponse par email (défaut), pas en opt-out
`replyViaContactEmail` ni pour consulter la page de conversation.

**Rate-limit (`_params.settings.rateLimits.rules`).** Deux règles `audience:
"@guest"` : `{ label: "/cantines", duration: 10, maxRequests: 20 }` et
`{ label: "/cantines/", duration: 10, maxRequests: 20 }` — compteurs
indépendants par label, `/sitemap.xml` épargné ; mesuré 20 × 200 puis 429. Le
429 porte un `Cache-Control` vide (aucun `no-store` ni `public`) : à vérifier
non caché au smoke Cloudflare. Valeurs proposées pour la prod, à relever au
déploiement.

**Réponse : `Reply-To`, lien et transaction.** `lib/mailer.js::sendEmail`
accepte `replyTo` (validation stricte, sans CR/LF ni caractère de contrôle) et
pose `MailerMessage.headers = { "Reply-To": adresse }`, transmis jusqu'au SMTP
(mesuré via `scripts_dev/smtp-sink.mjs` étendu) ; `sendBatch` véhicule
`replyTo` dans la clé de regroupement. Par défaut `Reply-To` =
`mailer.getSenderAddress()` (adresse d'expédition no-reply) et le corps porte
le bouton vers `/cantines/{slug}/conversation/{token}` (`ENKA_BASE_URL`
requise, échec fermé) ; l'opt-out par page (`replyViaContactEmail = true`) pose
`Reply-To = contactEmail`, retire le bouton et invite à répondre directement
(`replyByEmail`). Le repli `includeContactEmail` (adresse citée dans le corps)
reste disponible dans le template mais n'est pas activé par la route. La
transaction enveloppe bien envoi + écriture (échec SMTP → 500, record intact).

**Notification.** `lib/contact-notifications.js::collectRecipientUserIds` =
owners (toujours, sans préférence) ∪ membres `users.notifyContactRequests ===
true`, dédoublonnés par identifiant ; emails résolus côté serveur
(`users.emailVisibility = false`), dédoublonnés par email (insensible à la
casse), contenu identique → `mailer.sendBatch` (BCC) ; une personne = un seul
email. Le contenu (`email-templates.js::buildContactRequestEmail`) annonce le sujet
construit (`buildContactSubject`, équipe bornée à 30 caractères) ou la ligne
`Objet :`, le type (`Proposition d'événement` / `Autre demande`) et, pour un
événement, la date (`JJ/MM/AAAA`), les couverts et le lieu — toutes les
données du visiteur échappées. Pour une réponse du visiteur,
`notifyContactVisitorReply` (mêmes destinataires, dry-run et best-effort)
envoie `buildContactVisitorReplyNotificationEmail` (« Le visiteur a répondu »,
lien tableau de bord). Ce module est appelé après l'enregistrement,
best-effort (jamais bloquant pour le visiteur).

### Routes emprunteur et gestion des emprunteurs

Hooks `borrower-*.pb.js` (ADR 0029). Toutes les routes sont
`$apis.requireAuth()` (401 sans session) + `$apis.bodyLimit(32 * 1024)` ;
chaque geste s'exécute dans `$app.runInTransaction` (sérialisé par la base) et
écrit par `$app.save`/`txApp` (bump `updated` + SSE `materiel_loan/*`,
`materiel/*` et `event_materiel/*`, jamais de SQL brut) ; les projections
`event_materiel` des lignes de prêt sont écrites par le planificateur serveur
dans la même transaction (ADR 0033).
Une collision d'unicité est rattrapée dans la transaction (relecture fraîche
et issue idempotente, jamais une 400 d'unicité exposée).

Contrat de statut : 404 équipe/prêt/emprunteur inconnu ; 403 droit manquant
(non-emprunteur, emprunteur non actif sur les gestes réservés aux actifs,
réglage `allowBorrowerReturn` désactivé sur le retour, non-responsable sur les
routes owner) ; 400 payload invalide **ou** état interdit (fenêtre dépassée,
prêt déjà clos, validation métier) ; 200 succès **ou** issue métier connue
(`borrower-join` renvoie toujours 200 avec `result`). Les clients ne branchent
que sur statuts et clés `result`/`status`. Messages stables testés mot pour
mot : « Réservé aux responsables de l'équipe. », « Accès emprunteur
requis. », « Réglage de retour emprunteur désactivé pour cette équipe. »,
« Prêt déjà clos. », « Déclaration supérieure au stock pour <matériel>. »,
« Date de début ou de fin invalide. ». Décisions pures :
`lib/borrower-settings.js`, `lib/borrower-join.js`, `lib/borrower-space.js`,
`lib/borrower-loan-edit.js`, `lib/borrower-admin.js`,
`lib/borrower-availability.js`, `lib/borrower-calendar.js` (jour calendaire ;
`parseValidDay` y est l'analyse unique des dates soumises, injectée comme fait
obligatoire dans les décisions de création et d'édition emprunteur ; copie
autonome avec test de parité `isValidDay`/`resolveClientToday` contre
`lib/event-loan-reduce.js`).

Jour calendaire de référence : les dates de prêt sont des jours locaux client
(`YYYY-MM-DD`, stockés à minuit UTC) ; le `clientToday` envoyé par le client
n'est accepté que dans ±1 jour du jour UTC serveur, sinon repli sur le jour
UTC serveur (`resolveClientToday`). Même règle pour les bornes d'édition,
d'annulation et la fenêtre de disponibilité.

| Route | Body → réponse 200 | Décision |
| --- | --- | --- |
| `POST /api/enka/borrower-settings` | `{teamId, action: "ensure"\|"update"\|"rotate", linkEnabled?, allowBorrowerReturn?}` → `{teamId, token, linkEnabled, allowBorrowerReturn, rotatedAt}` | owner ; ordre 401 → 400 payload (`teamId` requis, `action` valide, `update` exige ≥ 1 booléen) → 404 équipe → 403 ; toute action assure la ligne (création : jeton 48 alphanumérique unique, `linkEnabled: true`, `allowBorrowerReturn: false`) ; `ensure` s'arrête là (aucune écriture si la ligne existe) ; `update` bascule les booléens ; `rotate` remplace le jeton et pose `rotatedAt` (ancien jeton écarté ; ligne absente : création avec jeton frais et `rotatedAt`) ; unicité `team`/`token` rattrapée par relecture/régénération |
| `POST /api/enka/borrower-join` | `{token}` → `{result, teamId?, teamName?}` | jeton fait foi : `invalid_token` (**sans** `teamId`/`teamName`), `link_disabled`, `already_member`, `revoked`, `already_borrower`, `joined` (création `active`/`source: "link"`) ; `teamId`/`teamName` présents dès que le jeton résout une équipe ; aucune écriture hors `joined` ; un révoqué n'est jamais réactivé par le lien ; email « nouvel emprunteur » aux owners après commit |
| `POST /api/enka/borrower-space` | `{teamId, clientToday, startDate?, endDate?, excludeLoanId?}` → `{status, team?, settings?, loans?, events?, catalogue?, contactUrl}` | `status` = `member`/`active`/`revoked`/`none` ; `team: {id, name}` pour `member`/`active`/`revoked`, absent pour `none` ; `settings: {allowBorrowerReturn}` (défaut faux sans ligne) et `loans` pour `active`/`revoked` seulement ; `events` pour `active` seulement (toujours présent, tableau éventuellement `[]`, absent sinon) : `[{id, name, dateStart, dateEnd}]` des événements où l'appelant est participant (créateur, `guestUsers`, membre d'une équipe liée), non `canceled`/`archive`, `dateEnd` absent ou ≥ jour client résolu ; `active` → tous les prêts de l'équipe à `borrowerUser = auth` (tous statuts, y compris historiques d'un ancien membre) ; `revoked` → uniquement les `accepted` ; projection minimale `{id, status, startDate, endDate, expectedReturnDate, eventId, eventName, materiels: [{materielId, materielName, quantity, lostQuantity, brokenQuantity}], notes, returnNotes, returnedAt, completedAt, completedByName, modifications: [{at, actorName, action}]}` (`eventId`/`eventName` en chaînes vides si absent, sans `actorId`/`entryId`) ; `catalogue` pour `active` et dates valides seulement : `{id, name, available}` des matériels de l'équipe à `available > 0` (jamais `quantity`, `repairQuantity`, `type`) ; `excludeLoanId` optionnel : honoré seulement s'il désigne un prêt `materiel_loan` relu frais avec `ownerId = teamId` et `borrowerUser = auth`, sinon ignoré (aucun oracle inter-emprunteurs) — le prêt exclu ne compte pas dans la disponibilité ; `contactUrl` = `/cantines/{slug}` si `revoked` et `team_pages` `published && contactFormEnabled`, sinon vide |
| `POST /api/enka/borrower-loan-update` | `{loanId, clientToday, entryId, startDate?, endDate?, materiels?, notes?, eventId?}` → prêt projeté | ligne emprunteur résolue par `(loan.ownerId, auth)` (multi-équipes), emprunteur **actif** et `borrowerUser = auth` ; `entryId` requis ; champs `ownerId`/`status`/`borrowerUser`/`responsibleId` refusés en 400 ; `eventId` accepté (chaîne vide/`null` = détachement) : un `eventId` changé exige `policy.canEditEvent` et un événement existant, non `canceled`/`archive`, non passé au jour client résolu, où l'appelant est participant (`lib/event-participant.js`) — un `eventId` inchangé n'est jamais revalidé ni refusé ; `eventName` est toujours forcé serveur depuis l'événement (`""` au détachement) ; fenêtres alignées sur la politique membre et restreintes à `asked` + `accepted` avant/au jour de début (`asked` : dates/items/note ; `accepted` avant début : idem ; `accepted` le jour de début : `endDate` et `materiels` ; après début ou terminal : aucun champ) ; validation items/dates/quantités/notes comme la création (catalogue et stock exploitable relus frais, nom d'item écrasé, plafond 5 `asked` en excluant le prêt courant) ; pas de contrôle de disponibilité sur période (garde d'interface indicative — voir § Disponibilité du catalogue emprunteur) ; journal `amended` fusionné (acteur de session) ; planificateur d'événement dans la même transaction (retrait des lignes de l'ancien événement par `loanId`, projection du nouveau) ; idempotence `entryId` + fenêtre ouverte → no-op projeté ; hors fenêtre → 400 |
| `POST /api/enka/borrower-loan-cancel` | `{loanId, clientToday, entryId}` → prêt projeté | actif : `asked` ou `accepted` jusqu'au jour de début inclus ; révoqué : `accepted` seul, même fenêtre ; `status: canceled`, tampon de clôture, journal `amended` ; projection retirée par le planificateur dans la transaction ; idempotence `entryId` + `canceled` → no-op ; `entryId` journalisé dans un autre état → 400 ; terminal sans `entryId` → 400 « Prêt déjà clos. » |
| `POST /api/enka/borrower-loan-return` | `{loanId, clientToday, entryId, return: [{materielId, lostQuantity?, brokenQuantity?}], returnNotes?}` → prêt projeté | actif ou révoqué, `borrowerUser = auth`, prêt `accepted`, réglage `allowBorrowerReturn = true` requis (403 sinon) ; `returnNotes` ≤ 500 ; chaque item du prêt présent une fois exactement, `lost`/`broken` omis = 0, entiers ≥ 0, somme ≤ quantité prêtée ; transaction : stock frais relu, `lost > stock frais` → 400 « Déclaration supérieure au stock pour <nom>. » ; sinon `quantity −= lost`, `repairQuantity += broken` ; prêt `completed` (`returnedAt`, tampon, `returnNotes`, `materiels` avec déclarations, journal `amended`) ; projection conservée `confirmed` par le planificateur (quantités d'allocation à jour, déclarations `lost`/`broken` portées par le prêt) ; idempotence `entryId` + `completed` → no-op sans écriture de stock |
| `POST /api/enka/borrower-invite` | `{teamId, emails: [...]}` → `{results: [{email, result}]}` | owner ; `emails` non vide, ≤ 20 après normalisation/dédoublonnage ; comptes résolus côté serveur par email (la `listRule` `users` est self-only) ; `result` : `not_found` (aucune écriture), `already_member`, `already_borrower`, `reactivated` (ligne révoquée → active, `revokedAt`/`revokedBy` vidés, `source: "invitation"`, `invitedBy: owner`), `invited` (création active/invitation) ; email au compte pour `invited`/`reactivated` après commit |
| `POST /api/enka/borrower-revoke` | `{borrowerId}` → ligne projetée `{id, team, user, status, source, invitedBy, revokedAt, revokedBy, created, updated}` | owner de l'équipe de la ligne ; transaction : `status: revoked`, `revokedAt`, `revokedBy` ; tous les prêts `asked` du couple (`ownerId`, `borrowerUser`) passent `canceled` avec tampon de clôture et entrée `amended` à `entryId` généré serveur (hasard `$security`, collision vérifiée), acteur = owner ; projections de ces prêts retirées par le planificateur (un plan `remove` sur leurs `loanId`) ; les `accepted` restent intacts ; déjà révoquée → 200 idempotent sans écriture ni email ; email « accès retiré » à l'emprunteur après commit |

Disponibilité du catalogue emprunteur (`lib/borrower-availability.js`, miroir
exact de `loan-lifecycle.ts`/`materiel.utils.ts`) :
`available = max(0, quantity − quantités des prêts qui chevauchent la période
− repairQuantity)` ; un prêt chevauche selon sa fenêtre bloquante :
`asked`/`accepted` jusqu'à la fin effective (`max(endDate,
expectedReturnDate)`) ; `accepted` échu (fin effective < jour résolu) ou sans
fin = `unbounded` (bloque toute période après son début) ; `asked` sans fin
calculable = aucun blocage ; `returnedAt` libère le jour du retour (dernier
jour bloqué la veille) ; `canceled`/`refused` = aucun blocage ; seuls les
matériels `available > 0` sont renvoyés. `excludeLoanId` retire un prêt du
comptage (édition d'un prêt : le prêt édité ne se compte pas lui-même) ; le
handler `borrower-space` ne l'honore que pour un prêt
`(ownerId = teamId, borrowerUser = auth)` relu frais (sans borne de statut ni
de période — garde indicative). Règle de garde :
l'édition d'un prêt emprunteur (et la création) n'a **aucun** contrôle serveur
de disponibilité sur période (`borrower-loan-update` valide le stock
exploitable seul) — la disponibilité sur période est une garde d'interface
indicative : le formulaire d'édition charge la disponibilité sur la période
effective du prêt (prêt exclu), borne tous les items, refuse localement un
dépassement quand `materiels` ou les dates sont soumis, et ne bloque jamais un
changement de `notes`/`eventId` seul.

Notifications (lib `lib/borrower-notifications.js`) : quatre emails
(`buildNewBorrowerEmail`, `buildBorrowerLoanRequestEmail`,
`buildBorrowerInvitationEmail`, `buildBorrowerRevocationEmail` dans
`lib/email-templates.js`), destinataires **owners seuls en v1** (opt-in des
autres membres reporté), dédoublonnés par email insensible à la casse, figés
dans la transaction et envoyés **après le commit** (un rollback n'envoie rien,
un échec d'envoi est avalé et logué, sans rollback ni rejeu) ; `baseUrl` =
`emailTemplates.getBaseUrl()` (repli bruyant, jamais `getPublicBaseUrl`) ;
liens exacts : `{baseUrl}/dashboard` (nouvel emprunteur → owners),
`{baseUrl}/dashboard/loans/{teamId}/loan/{loanId}` (nouvelle Demande d'emprunt
→ owners), `{baseUrl}/emprunter/{teamId}` (invitation → compte, révocation →
emprunteur) ; contenu sans email d'autrui (nom du compte seulement). Dry-run
dev `ENKA_BORROWER_MAIL_DRY_RUN=1` (distinct de `ENKA_CONTACT_MAIL_DRY_RUN`).
Aucun throttling d'email en v1 : le plafond de 5 Demandes `asked` et la
désactivation/révocation bornent l'abus.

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
| `team_borrowers`, `team_borrower_settings`               | exclus (hors sync)        |
| `locks`, `teams`                                         | exclus                    |

### Rappels

- Les tombstones exigent l'authentification (règle API unique, cf. ADR 0006).
- Limites couvertes par le filet `reconcile()` : membre parti avant le delete,
  échec post-commit, absence > 90 jours.
- Le cron serveur purge le miroir `deletions` à 90 jours.

## Règle de maintenance

**Référence `idx_event_materiel_loanId`** : migration
`1797801000_event_materiel_loanid_index.js` (postérieure au snapshot) —
colonne `event_materiel.loanId`, pour la cascade d'équipe (lignes des prêts
supprimés) et les relectures par prêt. Un index ne change pas la forme TS :
`bun run generate-types` sans diff.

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
