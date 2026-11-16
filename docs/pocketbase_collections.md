# Schéma PocketBase ↔ API rules ↔ svelte-app

> État des lieux au 24-10-2026 (worktree `enka-cookbook-mig`, phase 1) ;
> sync `teams` mise à jour le 07-11-2026 ; avis et notes de recettes le
> 14-11-2026.
> Méthode : extraction directe de `_collections` dans `pocketbase/pb_data/data.db`,
> croisée avec l'usage runtime (stores, services, hooks JSVM, routes).
> Ce document signale les **champs et collections inutilisés** et les points
> **surprenants** du couplage schéma / règles / app. Les règles font foi dans
> `pocketbase/pb_migrations/` ; `.agents/plans/1_pocketbase-schema.md` en décrit
> le modèle d'ensemble.

## Vue d'ensemble

18 collections applicatives (+ `users` built-in). Modèle d'accès dominant : règles OR
`teams.members ~` / `guestUsers ~` / `createdBy =` (le `~` sur relation
multi se traduit en LIKE sur JSON — non indexable, mesuré : voir
`1791333000_query_indexes.js`). Index requêtes posés par cette même
migration (delta sync `updated`, composites `(eventId, updated)`,
`share_links (target_id, link_type)`).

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
| `categories`       | RecipeDataStore                | **lecture publique** ; create authentifié ; **update/delete : None**                                                                                                             |
| `teamdocs`         | TeamdocsStore                  | team OU event (membres/guests/créateur)                                                                                                                                          |
| `locks`            | pb-locks.ts (PK directe)       | auth ; update = owner ou lock vide/expiré (takeover)                                                                                                                             |
| `share_links`      | pb-invitations.ts              | strictement `createdBy =`                                                                                                                                                        |
| `deletions`        | canal `deletions`              | lecture par grant ; écriture `null`                                                                                                                                              |

## Modèle de règles API

Les règles sont écrites **exclusivement** par les migrations de
`pocketbase/pb_migrations/`, rejouées dans l'ordre chronologique : c'est la
source de vérité. La table ci-dessus résume ; cette section donne le modèle et
les prédicats par famille.

### Principes

- **Authentification requise partout**, sauf la lecture publique de `recipes`,
  `ingredients` et `categories` (`listRule`/`viewRule` vides = accès anonyme),
  la lecture des `recipe_stats`, et celle des avis de recettes publiées
  (`@request.auth.id != "" || recipe.draft != true`).
- **Prédicat participant** (event et ses enfants) : membre d'une équipe
  (`teams.members ~`), invité (`guestUsers ~`) ou créateur (`createdBy =`).
  Les enfants le rejouent via `eventId.*` ; `teamdocs` ajoute `teamId.members`.
- **Garde d'identité au create** : le client revendique sa propre identité
  (`@request.body.createdBy = @request.auth.id`, ou `userId` /
  `responsibleId` selon la collection).
- **Aucun champ d'emails dénormalisé** : la visibilité invité est une relation
  (`events.guestUsers`), l'état RSVP un json (`events.contributors`, non
  traversable par le moteur de règles). `guestEmails` est supprimé par
  `1792600000_events_drop_guest_emails.js` ; il n'y a pas de `joinToken` :
  le partage est un record `share_links` dont l'`id` sert de token.

### Règles par famille

- **`events`** — `list`/`view`/`update` = prédicat participant
  (`teams.members ?~ auth` — `?~` car la racine `teams` est multi ; `~` serait
  match-all sur un event multi-équipes) ; `create` =
  `@request.body.createdBy = auth` ; `delete` = `createdBy = auth`.
- **`products`, `purchases`, `event_materiel`, `event_todos`** — les 5 règles :
  `@request.auth.id != "" && (eventId.teams.members ~ auth || eventId.guestUsers
~ auth || eventId.createdBy = auth)`.
- **`teamdocs`** — 5 règles = `teamId.members ~ auth` OU prédicat participant
  via `eventId` ; le `create` évalue la clause team sur `@request.body.teamId`
  (le record n'existe pas encore).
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
  uniquement).

### Migrations qui font foi

| Migration                                             | Effet sur les règles                                                                                                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1791277647_collections_snapshot.js`                  | État initial : collections, champs et règles de base                                                                                                                          |
| `1791278800_rules_api_hardening.js`                   | `events` list/view participant ; `recipes` `permissionWrite` ; `share_links` strictement `createdBy` ; create `userId`/`responsibleId`/`ownerUser`                            |
| `1791280500_teamdocs_team_scoped_rules.js`            | `teamdocs` : accès par `teamId.members`                                                                                                                                       |
| `1791304200_create_identity_guards.js`                | Create `createdBy = auth` (events, recipes, teams, materiel)                                                                                                                  |
| `1791400000_locks_takeover_rule.js`                   | `locks` update : reprise d'un lock libéré ou expiré                                                                                                                           |
| `1791500000_teams_roles_and_materiel_delete_rules.js` | Delete `materiel`/`materiel_loan` : créateur ou équipe                                                                                                                        |
| `1791700000_products_purchases_creator_rules.js`      | Enfants : clause `eventId.createdBy` sur les 5 règles                                                                                                                         |
| `1791800000_event_materiel_creator_rules.js`          | Idem pour `event_materiel`                                                                                                                                                    |
| `1791900000_teamdocs_creator_rules.js`                | `teamdocs` : clause `eventId.createdBy`                                                                                                                                       |
| `1792600000_events_drop_guest_emails.js`              | Suppression du champ `guestEmails`                                                                                                                                            |
| `1793700000_event_todos_canon_and_taskon.js`          | `event_todos` : canon des enfants (clause créateur incluse)                                                                                                                   |
| `1793930000_teams_owners.js`                          | `teams` : autorité `owners`, champs `createdBy`/`roles` supprimés                                                                                                             |
| `1794600000_recipe_reviews_stats.js`                  | Collections `recipe_reviews`/`recipe_stats` ; champs users `notifyRecipeReviews`/`recipeReviewsNotifiedAt`                                                                    |
| `1794778075_deleted_notifications.js`                 | Suppression de la collection `notifications`                                                                                                                                  |
| `1795000000_recipe_reviews_createdby_optional.js`     | `recipe_reviews.createdBy` optionnel ; index unique `(recipe, createdBy)` partiel (`WHERE createdBy != ''`), ADR 0014                                                         |
| `1795100000_recipes_event_sharing_revisions.js`       | `recipes` : `eventIds`/`forkReason`/`forkNote`, updateRule ouverte aux participants d'events liés ; `events` : `teams.members ?~` ; collection `recipe_revisions` (hors sync) |

### Notes de lecture

- `~` sur une relation multi se traduit en LIKE sur le JSON : non indexable.
  Mesures et index de requête dans `1791333000_query_indexes.js`.
- L'opérateur `?=` est cassé dans ce projet : les règles utilisent `~`.
- Un update/delete refusé par une règle répond **404** (leak-protection).
  Côté client : un `update` re-fetch (`getOne`) pour trancher — record resté
  lisible → perte d'accès en écriture (`RecordWriteDeniedError`, copie locale
  conservée, canal silencieux) ; record disparu → suppression réelle
  (`RecordDeletedError`, purge locale). Un `remove` traite le 404 comme
  idempotent (déjà supprimé).
- Les superusers (Admin UI) **contournent** les API rules : une règle `null`
  signifie « superuser/migrations uniquement ».

## Collection `teams` — autorité `owners`

Depuis la migration `1793930000_teams_owners.js`, l'autorité d'équipe est
portée par la relation `owners` (users, multi, `maxSelect: 999`) :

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

`isPublic` reste **dormant** : le champ est éditable en UI (`CreateTeamModal`)
mais aucune règle ne l'utilise — une équipe « publique » n'est visible que de
ses membres.

## Champs inutilisés (morts à l'exécution)

| Champ                    | Collection  | État                                                                                                                                                                                                                                   |
| ------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `access_level`           | share_links | Jamais lu ni écrit hors pipeline d'import (`scripts_dev/2-transform-data.ts`) — héritage Appwrite. Candidat naturel pour des liens « read only » (cf. discussion 21-10), mais sans la chaîne règles + hook + front il reste décoratif. |
| `token`                  | share_links | Écrit à `""` à la création (`pb-invitations.ts`), jamais lu ; l'ID du record sert de token.                                                                                                                                            |
| `collection`, `recordId` | locks       | Vestiges de l'ancien schéma : jamais remplis ni requêtés. Le client locks travaille exclusivement par PK (`id = resourceId`).                                                                                                          |
| `lockedBy`               | recipes     | Texte coexistant avec la collection `locks` ; lu pour affichage mais le verrouillage effectif passe par `locks`. Statut ambigu, à clarifier (champ d'affichage dénormalisé ou vestige ?).                                              |

## Points surprenants / asymétries notables

1. **`events.todos` gelé** : le champ JSON reste dans le schéma serveur
   (drop prévu dans une release ultérieure, hors ticket 13) mais l'app ne le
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
3. **Lecture publique** `recipes` / `ingredients` / `categories` :
   `listRule`/`viewRule` vides = accessibles sans authentification.
   Héritage de l'ère Hugo (recettes = contenu public). `recipes` est en
   plus la seule collection jamais purgée du cache local.
4. **`teams.isPublic`** : le champ existe et est éditable en UI
   (`CreateTeamModal`), mais **aucune règle ne l'utilise** — une team
   « publique » n'est visible que de ses membres. Le champ promet ce que
   les règles ne tiennent pas. Voir § Collection `teams` — autorité
   `owners`.
5. **Soft-delete unifié** (ticket 12) : `deleted: bool` sur `materiel` et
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
   qui permet l'expand des `members` dans les stores.

## Le modèle de stock `materiel` : quantités, plus de statut

Le stock est purement quantitatif (décision
[ADR 0003](adr/0003-materiel-stock-model.md), migrations `1792805000` +
`1792900000`) :

- `quantity` = ce qui existe physiquement ; les **manquants** déclarés au
  retour d'emprunt le décrémentent définitivement (l'emprunt complété, dans
  son json `materiels`, reste le registre de la perte). Nullable traité
  comme 0 (conservateur).
- `repairQuantity` = compteur temporaire des exemplaires en réparation ;
  la disponibilité calculée côté client est
  `quantity − enEmprunt − repairQuantity`, et sur période
  `quantity − empruntsChevauchants − repairQuantity`.
- **Le champ `status` (ok/lost/torepair) est supprimé** : c'était une
  dérivation d'affichage écrasée à chaque retour, jamais une donnée. Les
  gestes « remise en service » et « réforme » passent par `repairQuantity` ;
  l'état affiché (`displayState` : complete/partial/repair/depleted +
  loan/reserved) est dérivé à la lecture, jamais persisté.

## Cycle de vie des emprunts : `expectedReturnDate`

`materiel_loan` porte trois dates aux rôles distincts :

- `endDate` : la **promesse** de retour ;
- `endDate` est aujourd'hui **nullable en base** : le formulaire l'exige à la
  création, mais une donnée importée ou éditée hors UI peut en être dépourvue.
  Un prêt `accepted` sans fin est traité comme une occupation ouverte
  (`unbounded`) ; la contrainte non-null côté PocketBase reste à poser.
- `expectedReturnDate` (date nullable, migration `1794400000`) : la
  **prévision** annoncée par l'emprunteur, strictement postérieure à `endDate`
  et au moins égale à la journée courante. Elle ne réécrit jamais la promesse ;
- `returnedAt` : le **fait**, posé au retour.

La phase affichée (`En attente`, `À venir`, `En cours`, `En retard`,
`Retourné`, `Annulée`) est dérivée côté client, jamais persistée. Le statut
**En retard** se lit sur `endDate` (la promesse) : une date annoncée future ne
le supprime pas, elle pilote la fin effective.
La **fin effective** qui pilote la disponibilité est la plus tardive entre
`endDate` et `expectedReturnDate` ; `returnedAt` libère le jour même, et un
prêt `accepted` échu sans retour ni annonce future bloque toutes les périodes
futures (`unbounded`). La règle vit dans
`svelte-app/src/lib/utils/loan-lifecycle.ts` et sert à la fois aux sélecteurs
de disponibilité et à la liste des réservations impactées.

Le champ est optionnel et rétrocompatible : les prêts existants restent
`null`, l'import le copie tel quel, aucune résolution d'id.

## Le flux `ingredients.ref` ↔ `recipes.ingredients` ↔ `products.ingredientRef`

Le chaînage catalogue → recettes → produits ne passe par **aucune relation
PB** : c'est une clé métier (`ref`, court uuid hérité de Hugo, unique
index, ≠ `id` PB) recopiée de collection en collection.

```
ingredients (catalogue, ref = clé métier stable)
    │  copie dénormalisée à l'édition de la recette
    ▼
recipes.ingredients (json) = snapshots {ref, name, type, allergens, pF, pS, quantités}
    │  dérivation côté client (productEnrichment.ts)
    ▼
products.ingredientRef = ref agrégée + productName (snapshot au calcul)
    (produits ajoutés à la main : ingredientRef vide)
```

### Ce qui est design assumé (à préserver)

- **Snapshot embarqué dans la recette** : une version (`rootRecipeId`)
  doit garder ses ingrédients _tels qu'à la création_ — une relation
  vivante vers le catalogue casserait l'immuabilité des versions.
- **Tout-JSON = offline-first** : Dexie/`bridgeToMap` n'a pas de join ;
  le calcul des besoins (`productEnrichment.ts`) marche hors-ligne sans
  résolution multi-collections.
- **`ref` ≠ `id`** : clé métier stable qui survit aux re-imports ; les
  mappings utilisent `ref || id` en fallback (cf. `recipes.types.ts`).

### Ce que ce choix coûte (invariants non appliqués)

- **Pas d'intégrité référentielle** : une recette peut porter un `ref`
  orphelin (le delete d'ingrédient est ouvert à tout authentifié) ;
  le code compense par des fallbacks silencieux.
- **Refactoriser le catalogue = migration de données** : fusionner deux
  ingrédients (« jus de citron » / « citron (jus) ») oblige à réécrire
  le snapshot dans **chaque recette porteuse** + `products.ingredientRef`
  — il n'y a pas de pointeur à rediriger. C'est le prix de l'immuabilité
  des versions ; toute opération admin de dédup catalogue devra être un
  script de réécriture (avec gestion des collisions de noms).
- **`pF`/`pS` en triple exemplaire** (catalogue, snapshot, produit) :
  trois sources à maintenir synchronisées à la main.
- **Produits manuels non distingués** : `ingredientRef` vide sert de
  marqueur implicite « hors recette ». Une évolution propre serait un
  champ `origin: "recipe" | "manual"` — à considérer avant toute
  normalisation du lien produits↔ingrédients.
- **Collision d'ids** (distincte du merge, voir ci-dessous) : deux refs
  différentes portant le même nom convergent vers le même id dérivé
  (slug + eventId) ; `productEnrichment` fusionne avec un warn.

### products (merge) — feature métier, pas palliatif

`isMerged`, `mergedFrom`, `mergedInto`, `mergeDate`, `mergeReason`,
`previousNames`, `isSynced`, `totalNeededOverride` : la fusion de
produits est un **choix éclairé du cuisinier de l'event** — considérer
deux ingrédients distincts (« huile végétale » / « huile de tournesol »)
comme une seule ligne de course, **sans modifier les recettes**. Elle
vit uniquement sur products/purchases (index unique
`(eventId, productName)` en garde-fou). Ne pas la confondre avec la
déduplication du catalogue, qui est une autre opération (cf. ci-dessus).

- **recipes (versions/permissions)** : `rootRecipeId` (arbre de versions,
  détection de cycle côté client), `permissionWrite` (relation partage
  d'écriture, reflétée dans la règle update), `versionLabel`, `draft`,
  `eventIds` (consentement de partage par event, relation traversée par la
  règle — ADR 0010 ; non requise, la suppression d'un event nettoie le champ),
  `forkReason`/`forkNote` (métadonnées de fork).
- **share_links** : `maxUses`/`useCount` uniquement consommés par le hook
  JSVM [join-event.pb.js](../pocketbase/pb_hooks/join-event.pb.js)
  (race read-modify-save assumée, débordement d'une unité possible) ;
  expiresAt vérifié côté hook, pas dans les règles.
- **Hooks JSVM actifs** : la liste de référence est le tableau de
  § [Hooks et routes serveur](#hooks-et-routes-serveur) — elle dérive au fil
  des tickets et n'est pas dupliquée ici. Les cascades delete de `share_links`
  (`cascade-delete-event`, `cascade-delete-teams`) sont la raison du composite
  `(target_id, link_type)`.

## Le flux d'invitation RSVP : registre, visibilité, grant équipe

Trois canaux cohabitent sur `events` pour la participation (décision :
[ADR 0002](adr/0002-client-side-rsvp.md) — le RSVP porte l'accès côté
client, les règles serveur restent volontairement grossières) :

```
contributors (json) = registre des participants
    état RSVP individuel : {id, email, name, status: invited|accepted|declined,
    invitedAt, respondedAt} (+ dérivés d'équipe pour l'UI)
    écrit par le client (inviteParticipants, updateContributorStatus) et par
    le hook join-event (entrée en statut `invited`, rattachement nanoid →
    userId au premier join par lien)
    → jamais lu par le serveur (json non traversable : aucune règle)

guestUsers (relation) = visibilité individuelle
    comptes PB résolus à l'invitation (hook join-event inclus) — filtrée
    par les règles events list/view/update

teams (relation) = grant équipe vivant
    équipes entières cochées : la règle `teams.members ~` rend leurs membres
    visibles sans individualisation ; leur statut « invité » est dérivé côté
    UI à la lecture, jamais persisté
```

À la création d'un événement, l'écriture des équipes cochées sur `events.teams`
(le grant) est suivie, si la case de notification est cochée, de l'expédition
du même email d'invitation à leurs membres — par `userId`, hors organisateur,
sans aucune écriture individuelle. L'envoi suit la création en
fire-and-forget et reste keyé par la clé de soumission du formulaire : une
re-soumission réconciliée déclenche le lot qu'aucune tentative précédente
n'avait expédié, une seconde soumission du même formulaire ne le renvoie pas.
Un échec du POST lui-même n'est pas rejoué — le toast le signale, l'accès
reste posé par `teams`.

### Ce qui est design assumé (à préserver)

- **Le registre ne porte jamais la visibilité** (invariant du glossaire) :
  l'accès ne passe que par `guestUsers` / `teams`, relations traversables
  par le moteur de règles ; `contributors` décrit l'état, le serveur
  l'ignore.
- **Les comptes connus s'invitent par `userId`, jamais par email** :
  `users.emailVisibility = false` rend l'email des autres membres illisible
  côté client (`expand.members` l'omet) ; le client désigne les personnes par
  `userId`, le serveur résout l'email pour l'expédition (`invite-to-team`,
  `send-emails`). Les emails saisis à la main restent le chemin des personnes
  sans compte.
- **Email hors compte = aucune existence serveur** : pas de
  pré-enregistrement d'adresse (le champ de tracking des emails, héritage
  Labels Appwrite, a été supprimé du schéma) — l'invitation d'un inconnu
  s'arrête au registre, et le lien de partage est son seul chemin d'entrée
  (le registre porte la confirmation).
- **L'éditeur écrit les canaux en bloc** : les règles ne séparent pas « qui
  pose les grants » de « qui confirme son RSVP » — même updateRule pour
  tous les éditeurs ; modèle de confiance documenté dans l'ADR.

### Ce que ce choix coûte

- **Statut dérivé = statut volatil** : l'« invité » d'un membre d'équipe
  entière n'existe nulle part en base — l'UI le dérive à la lecture ; un
  lecteur hors UI (script, export) doit rejouer la même dérivation.
- **Le registre n'est requêtable par rien** : pas de query ni d'index sur
  les invitations (json non traversable) — même limite que les JSON
  `events.meals`/`events.contributors`.

## Relations vs références faibles

Règle d'authoring ([ADR 0010](adr/0010-weak-references-and-relations.md)) : un id
stocké est une **relation** seulement si (a) une règle API, un hook, un filtre ou
un `expand` serveur doit le traverser, ou (b) le serveur doit imposer une
intégrité d'écriture. Sinon c'est une **référence faible**, en texte (ou dans un
json quand le groupe est un tout).

| Forme        | Quand                                                                  | Exemples                                                                                                                           |
| ------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| relation     | traversée serveur (`eventId.*`), `expand`, validation d'existence      | `event_materiel.eventId`, `materiel_loan.eventId`, `purchases.products`, `materiel.storeIn`                                        |
| texte / json | provenance historique, snapshot d'affichage, contenance non requêtable | `event_materiel.sourceMaterielId` / `loanId`, `materiel_loan.materiels` (json), `recipes.ingredients` (json), `deletions.targetId` |

Conséquences d'une référence faible : la cible n'est **pas** bloquée à la
suppression (PocketBase refuse le delete d'un record référencé par une relation,
`cascadeDelete: false`), l'écriture ne valide plus l'existence, et un id orphelin
est une **information** — la ligne garde son snapshot. Un script de nettoyage ne
doit pas traiter ces ids comme une corruption.

### `event_materiel.sourceMaterielId` et `loanId`

Passés de relation à texte par la migration
[`1793729545_event_materiel_weak_refs.js`](../pocketbase/pb_migrations/1793729545_event_materiel_weak_refs.js)
(valeurs conservées : les ids PB de `materiel` et `materiel_loan`). Ces ids ne
servent qu'au client : clé d'appariement de `EventMaterielStore.syncFromLoan` et
filtre de `#removeItemsAndUpdateLoans`. Supprimer un matériel ou un prêt ne dépend
plus des projections passées (le hook de suppression du matériel n'a plus de
projection à détacher).

**Écriture (ticket 20)** : le prêt et sa projection partent dans un seul lot
transactionnel. Les lignes créées portent un id dérivé stable de
`(prêt, matériel, rôle)` — un rejeu réécrit la même ligne. Un header auto-créé
par un prêt porte `loanId` (provenance de projection) ; un header partagé ou
saisi à la main reste sans `loanId`. Retirer un prêt supprime ses projections ;
un header encore référencé par un apport non lié survit, détaché
(`loanId: null`).

À cache froid, les projections du prêt sont relues côté serveur (`loanId`,
meilleur effort) avant planification : une ligne créée par une version
antérieure (id aléatoire) est mise à jour, jamais dupliquée. Le plafond d'un
lot dépend de l'opération (12 lignes pour un changement d'événement, 24 pour
une création) : au-delà, `SyncBatchLimitError` refuse l'opération entière —
jamais de découpage. Table par opération : `db-sync/README.md` § Opérations batch.

### Suppression d'un matériel

Le hook
[`materiel-delete-guard.pb.js`](../pocketbase/pb_hooks/materiel-delete-guard.pb.js)
s'exécute sur `onRecordDeleteRequest`, **avant** le delete :

1. un prêt `asked`/`accepted` dont le JSON `materiels` contient l'id → `400`
   métier, delete annulé, aucune tombstone produite ;
2. des enfants `materiel.storeIn` → détachés (`storeIn` vidé) + log, tant que
   la feature rangement n'existe pas ;
3. un prêt `completed`/`refused`/`canceled` (ou tout autre statut non actif)
   ne bloque pas : la trace reste dans le JSON du prêt et la projection
   `event_materiel` garde son snapshot (`sourceMaterielId` texte).

La décision pure vit dans
[`lib/materiel-delete-guard.js`](../pocketbase/pb_hooks/lib/materiel-delete-guard.js)
(testée par `materiel-delete-guard.test.ts`) ; le handler la charge par
`require()` pour survivre à la sérialisation JSVM. Côté app, le `400` est
classé au mieux en `RecordReferencedError` et le message métier vit dans
`MaterielStore`/`MaterielModal` — le hook reste la garantie autoritaire.

**Piège JSVM mesuré** : un champ JSON lu par `record.get("materiels")` arrive
comme un `[]uint8` (les octets de la chaîne JSON), pas comme un objet JS. La
fonction de décision décode les deux formes ; le probe
[`probe-t19-materiel-delete.ts`](../scripts_dev/probe-t19-materiel-delete.ts)
vérifie le branchement réel (refus, tombstone, détachement, projection
conservée).

## Suppression de compte — politique des relations `users`

[ADR 0014](adr/0014-suppression-de-compte.md). Le hook
[`account-deletion.pb.js`](../pocketbase/pb_hooks/account-deletion.pb.js)
(`onRecordDelete("users")`, model hook transactionnel) tranche **avant** le
delete :

1. un prêt `asked`/`accepted` dont `responsibleId` **ou** `borrowerUser` porte
   le compte → `400` métier, transaction annulée ;
2. le dernier owner d'une équipe qui garde d'autres membres → `400` (désigner un
   successeur par une écriture normale sur `teams` ; le hook revérifie) ;
3. une équipe dont le compte est le seul membre → supprimée (cascade `teams`) ;
   les autres sont re-sauvées sans le compte (`updated` bumpé → `team_left`) ;
4. `events.guestUsers` (relation) et `events.contributors` (json) sont nettoyés
   par le hook — le json n'est pas requêtable côté serveur.

Les autres relations `users` sont laissées au **nettoyage implicite de
PocketBase** : nullification des mono, retrait des ids des multi. Conséquences :
`recipe_reviews.createdBy` doit rester optionnel (sinon le nettoyage échoue et
l'avis part avec le compte), et la nullification d'une relation **mono**
bumpe `updated` du record référent (mesuré sur PB 0.41.1 ; le retrait d'un id
dans une relation multi n'a pas de mesure équivalente, cf. ADR 0014) sans
qu'aucun hook de collection ne tourne. Les
snapshots de noms (`authorName`, `responsibleName`, `ownerName`, `who`,
`userName`) restent : ils portent l'historique, jamais d'email en production. Pas
de tombstone `users` : la collection n'est pas synchronisée.

Route d'audit `GET /api/enka/account-deletion-audit` (auth requise) : mêmes
faits sans écriture, `{ blockers, warnings }`. L'avertissement de matériel
possédé (`materiel.ownerUser`, `kind: "owned_materiel"`) ne bloque pas ;
`kind: "team_deleted"` liste les équipes qui partiront une fois les bloqueurs
résolus (présent aussi dans la réponse `refuse` — la décision calcule les
suppressions avant de refuser).

## Collection `deletions` (tombstones)

Collection technique alimentée exclusivement par les hooks serveur
`onRecordAfterDeleteSuccess` (`pocketbase/pb_hooks/tombstones.pb.js`, ticket 11,
ADR 0006). Chaque hard delete d'une collection suivie émet une tombstone ; le
canal client (`svelte-app/src/lib/db-sync/deletions-channel.ts`) la draine pour
purger la row locale correspondante. La table locale `db.deletions` (Dexie)
n'est qu'un miroir du journal : elle déclare `reconcile: false` — le miroir
gère ses propres purges, la purge par diff ne doit pas s'y appliquer.

Le helper d'écriture vit dans `pocketbase/pb_hooks/lib/tombstones.js` : chaque
handler le charge par `require(__hooks + "/lib/tombstones.js")` — les handlers
JSVM sont sérialisés isolément, un helper déclaré au top-level de
`tombstones.pb.js` y serait indéfini.

**Champs (schéma PocketBase) :**

| Champ              | Type             | Rôle                                                      |
| ------------------ | ---------------- | --------------------------------------------------------- |
| `targetCollection` | text             | Collection d'origine du delete (`materiel`, `recipes`, …) |
| `targetId`         | text             | ID du record supprimé                                     |
| `users`            | relation (multi) | Utilisateurs à qui la tombstone doit être notifiée        |
| `teams`            | relation (multi) | Équipes concernées (grant de visibilité)                  |
| `publicData`       | bool             | Tombstone visible sans authentification                   |
| `event`            | relation         | Event d'origine (nullable ; la cascade a pu le supprimer) |

**Règles clés :**

1. **Écriture :** hooks serveur uniquement. Aucune écriture cliente ne doit
   créer de tombstone (le client consomme, il ne produit pas).
2. **Lecture :** règle API de visibilité par users/teams/event/publicData —
   les transporteurs sont figés au delete (les relations sont déjà nullifiées
   en `AfterDeleteSuccess`), d'où l'écriture sur `e.record` en mémoire.
3. **Purge :** le cron serveur `purge_deletions` (90 jours) nettoie le journal ;
   le miroir local est purgé aux transitions d'identité (`purgeLocal`) et sur
   le `delete` SSE de la tombstone — jamais par `reconcile` (`reconcile: false`).
4. **Fail-open :** un échec d'écriture de tombstone n'annule pas le delete déjà
   commité ; le filet `reconcile()` couvre les tombstones manquantes.
5. **Reset / ré-import :** `cleanup-pb.ts` vide `deletions` après la purge des
   collections. Un record vivant et une tombstone de même
   `(targetCollection, targetId)` sont contradictoires : le client purgerait la
   ligne à chaque session. `validate-migration.ts` échoue sur cet invariant
   (`deletions.coherence`, exécutable seul avec `--only=deletions`).

## Collections `recipe_reviews` et `recipe_stats` — avis et notes

Feature « avis et notes » ([ADR 0013](adr/0013-recipe-reviews.md)) : un avis unique par `(recette,
utilisateur)` et une projection d'agrégat séparée, pour ne jamais réécrire
`recipes.updated` (le tri « dernières recettes » en dépend).

`recipe_reviews` :

| Champ        | Type                     | Rôle                                                                         |
| ------------ | ------------------------ | ---------------------------------------------------------------------------- |
| `recipe`     | relation mono, requis    | Recette visée ; `cascadeDelete: true`                                        |
| `createdBy`  | relation mono, optionnel | Auteur ; `cascadeDelete: false` ; vidé à la suppression du compte (ADR 0014) |
| `authorName` | texte, max 255           | Snapshot du nom, posé côté serveur                                           |
| `rating`     | nombre entier 0–5        | `0` = pas de note                                                            |
| `comment`    | texte, max 2000          | Texte brut (le `max` est explicite : `0` → 5000)                             |

Index : unique partiel `(recipe, createdBy) WHERE createdBy != ''` (plusieurs
avis anonymisés par recette, unicité conservée pour les avis rattachés) ;
`(recipe, created)` ; `(created)`.

`recipe_stats` :

| Champ         | Type                  | Rôle                                         |
| ------------- | --------------------- | -------------------------------------------- |
| `recipe`      | relation mono, requis | Unique ; `cascadeDelete: true`               |
| `ratingSum`   | nombre entier ≥ 0     | Somme des notes > 0                          |
| `ratingCount` | nombre entier ≥ 0     | Nombre de notes > 0                          |
| `reviewCount` | nombre entier ≥ 0     | Nombre d'avis, notes et commentaires compris |

Index unique sur `recipe`. Une ligne existante est **conservée à zéro** quand le
dernier avis disparaît (`reviewCount = 0` = « pas encore d'avis ») ; une
projection absente n'est pas créée à zéro. Elle est supprimée par cascade avec
la recette.

**Règles spécifiques :**

1. **Lecture des avis** conditionnée au statut de la recette : publique si
   `recipe.draft != true`, réservée aux connectés sinon. `recipe_stats` est
   publique.
2. **Écriture des avis** réservée à l'auteur (`createdBy = auth`), à
   l'exception du delete ouvert au créateur de la recette. `recipe_stats`
   n'accepte aucune écriture cliente (mesuré : `403` sur POST/PATCH/DELETE
   authentifiés) : les hooks serveur la composent.
3. **Pas de sync Dexie** : les deux collections sont hors `syncRegistry`, hors
   des tables `EnkaDB`, et n'émettent pas de tombstone `deletions` — l'absence
   de ligne locale est l'état normal. Elles sont lues à la demande par le
   service `pb-reviews`, avec cache mémoire. La checklist « ajouter une
   collection au sync » ne s'y applique pas.
4. **Purge** : `cleanup-pb.ts` place les deux collections en tête de
   `DYNAMIC_COLLECTIONS`, avant `users` et `recipes` (ce sont elles qui les
   référencent).
5. **Suppression de compte** (ADR 0014) : `createdBy` est optionnel, le hook
   `account-deletion.pb.js` laisse PocketBase vider la relation — l'avis
   survit avec son `authorName` et sa note, `recipe_stats` ne bouge pas (aucun
   hook d'avis ne tourne sur le nettoyage) et l'auteur de la recette peut
   toujours le supprimer. L'Admin UI peut anonymiser un avis à la main
   (`onRecordUpdateRequest` laisse passer `e.hasSuperuserAuth()`).

**Contrat client** : le service lit l'identité dans `pb.authStore.record.id`,
le store d'avis la reçoit par `setIdentity(userId)`. La fiche recette met les
deux à jour dans un effet keyé sur `globalState.userId` (garde de contexte,
`untrack` sur le cache — jamais de boucle), puis recharge « mon avis » : sur un
cache frais, seule la requête personnelle repart. L'orchestration
écriture → agrégat appartient à l'UI : après `save`/`remove`, elle appelle
`RecipeStatsStore.refresh(recipeId)` ; les deux stores s'ignorent. La liste des
recettes réchauffe les agrégats une fois au montage (`ensureLoaded()`) ; chaque
carte lit `recipeStatsStore.get(recipe.id)` dans un dérivé (`SvelteMap`), donc
un chargement tardif remplit les badges sans remontage. Un agrégat absent ou
`ratingCount = 0` n'affiche aucun badge ; `RecipeIndexEntry` et
`recipes.updated` restent intacts.

**Modération et états de chargement.** L'auteur de la recette (`recipe.createdBy`)
voit l'action de suppression sur l'avis d'autrui — jamais sur le sien, que le
formulaire gère —, confirmée par `ConfirmModal`, puis suivie du même
rafraîchissement d'agrégat. Sur la fiche, l'en-tête n'affiche un état vide
(« Pas encore de note », « N avis ») qu'après résolution de `ensureLoaded()` et
de `load()` ; un squelette neutre couvre l'attente, et l'indisponibilité des
stats ne se double pas d'un « Pas encore de note ».

**Hooks serveur** (`pocketbase/pb_hooks/reviews.pb.js`) :

1. **`authorName` est un snapshot serveur** posé à la création depuis le
   compte `createdBy` (nom, puis email, puis chaîne vide) ; une valeur
   soumise par le client est écrasée. Un visiteur lit ce snapshot sans
   pouvoir `expand` l'auteur (la `viewRule` de `users` exige une session).
2. **Seuls `rating` et `comment` sont modifiables** : `onRecordUpdateRequest`
   réinitialise `createdBy`, `recipe` et `authorName` depuis l'original. Un
   update qui viderait l'avis (note ≤ 0 et commentaire blanc après trim) est
   refusé en `400` ; la règle `create` couvre la création et le formulaire
   client désactive déjà l'envoi dans cet état. La garde couvre les updates
   API (superuser compris) ; un `$app.save` interne n'est pas concerné.
3. **`recipe_stats` est recalculée en entier** après chaque create/update/
   delete d'avis, dans la transaction du save (`e.app`, jamais `$app` :
   l'app parente risque le deadlock sur le verrou SQLite). Le recalcul est
   auto-réparateur, paginé au-delà de 1000 avis, et sort sans erreur si la
   recette a déjà disparu (cascade). Une ligne à zéro est mise à jour mais
   jamais créée : la projection n'existe que s'il reste un avis.

Preuve runtime des trois garanties (authorName, garde d'identité, agrégat,
modération, brouillon, cascade) : `scripts_dev/probe-reviews.ts`, à lancer sur
une copie jetable de `pb_data` (port ≠ 8090, procédure en tête du script).

**Résumé quotidien (cron `review_digest`)** :

- Cron `0 7 * * *`, heure du serveur. Il ne s'exécute que si
  `ENKA_REVIEW_DIGEST_ENABLED=1` ; sans le flag, le handler sort avant de
  charger ses helpers — aucun email possible depuis un serveur de dev.
  `ENKA_BASE_URL` fournit les liens des emails (repli prod bruyant, cf.
  `getBaseUrl`), et le `TZ` du conteneur décide de l'heure réelle du run.
- Un run couvre les comptes à email réel **et à préférence active**
  (`notifyRecipeReviews = true`) : un seul email par auteur et par jour,
  groupé par recette, avis de l'auteur exclus. Les comptes sans email
  (migration) ne sont jamais notifiés ; les comptes à préférence désactivée
  sont ignorés (aucun email, aucune requête d'avis, aucune écriture).
- Curseur `users.recipeReviewsNotifiedAt`, écrit au **début du run**
  (`runStart`) pour les comptes à préférence active : avancé quand un email
  part ou quand il n'y a aucun avis ; **non avancé** sur échec du mailer, sous
  ses deux formes — retour `{ ok: false }` et exception levée par
  `getSenderAddress` (hors du `try` de `sendEmail`). Un curseur absent ou
  illisible est traité comme `runStart` : aucun rattrapage historique massif.
  Le toggle de « Mon compte » remet le curseur à maintenant à l'activation ;
  une activation hors UI avec un curseur absent ne rattrape donc pas
  l'historique.
- Sémantique « au moins une fois » : un échec d'envoi repart au run suivant ;
  un doublon reste possible si l'écriture du curseur échoue après un envoi
  réussi.
- La sélection, le groupement et la construction sont purs
  (`lib/review-digest.js`) ; l'orchestration testable vit dans
  `lib/review-digest-runner.js` (reçoit `app`, `mailer`, `digest`, `baseUrl`,
  `now`, `enabled`) et le handler reste mince. Preuve runtime :
  `scripts_dev/probe-review-digest.ts` (instance jetable, faux mailer, aucun
  SMTP réel).
- Déploiement : le flag, `ENKA_BASE_URL`, l'expéditeur SMTP et le `TZ` du
  conteneur relèvent de la checklist S2 (point S2-8) du plan de migration,
  pas de ce document.

## Collection `recipe_revisions` — historique attribué

Une ligne par update de contenu d'une recette, écrite par le hook serveur
`recipe-revisions.pb.js`. Hors sync Dexie, pas de tombstone (ADR 0006) ;
lecture à la demande, cache TTL côté client (précédent ADR 0013).

| Champ      | Type                     | Rôle                                                                                                                                                |
| ---------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipeId` | relation mono, requis    | Recette révisée ; `cascadeDelete: true` (l'historique meurt avec elle)                                                                              |
| `userId`   | relation mono, optionnel | Auteur de la modification ; `cascadeDelete: false` — la suppression de compte nullifie l'attribution sans détruire l'historique (ADR 0014)          |
| `snapshot` | json, requis             | **Contenu seul** : exclut `createdBy`, `permissionWrite`, `eventIds` et les champs système/autodate — un revert ne peut jamais restaurer des droits |
| `created`  | autodate                 | Horodatage de la révision                                                                                                                           |

Index `(recipeId, created)`. Règles : `list`/`view` = `@request.auth.id != ""` ;
`create`/`update`/`delete` = `null` (hook serveur seulement ; un POST client
répond 403).

Le snapshot est l'**état après changement**. Un update limité aux champs de
droits ne crée pas de révision ; le revert (update de contenu ordinaire) crée
la sienne. Les écritures superuser (Admin UI, imports) ne créent rien.
L'écriture est best-effort : un échec de révision est journalisé, il ne
refuse jamais l'update de contenu.

## Hooks et routes serveur

Runtime : **JSVM (ES5)** — tous les hooks vivent dans `pocketbase/pb_hooks/` en
`.pb.js` (pas d'async/await, handlers isolés, `require()` CommonJS possible).
Le choix Go a été écarté : image custom requise, hors du périmètre de
déploiement.

Tous les hooks chaînables appellent `e.next()`, y compris sur une sortie
anticipée (un handler qui l'omet coupe silencieusement le reste de la chaîne).
Les helpers partagés sont chargés par `require(__hooks + "/lib/…")` **dans**
le handler : les handlers sont sérialisés puis rejoués isolément.

| Hook                                       | Déclencheur / route                             | Rôle                                                                                                                                                                                                  |
| ------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `join-event.pb.js`                         | POST `/api/enka/join-event`                     | Vérifie le `share_links` (type, actif, expiration, `maxUses`), ajoute l'utilisateur à `guestUsers`, pose l'entrée `contributors` en `invited` (ou rattache l'entrée existante), incrémente `useCount` |
| `send-emails.pb.js`                        | POST `/api/enka/send-emails`                    | Envoi d'emails par template (invitations)                                                                                                                                                             |
| `invite-to-team.pb.js`                     | POST `/api/enka/invite-to-team`                 | Invitation d'un compte (`userId`) ou d'un email dans une équipe — owner-only                                                                                                                          |
| `leave-team.pb.js`                         | POST `/api/enka/leave-team`                     | Sortie volontaire d'un membre (contourne `updateRule` owner-only)                                                                                                                                     |
| `lookup-user.pb.js` / `lookup-users.pb.js` | GET `/api/enka/lookup-user(s)`                  | Résolution email → compte / ids → comptes (la `listRule` users est self-only)                                                                                                                         |
| `teams-resync-events.pb.js`                | teams, after update                             | Signale `team_joined` / `team_left` / `team_updated` en SSE ciblé — signal de refetch, plus aucune dénormalisation                                                                                    |
| `teams-owners-guard.pb.js`                 | teams, model hooks                              | Invariants `owners ⊆ members` / au moins un owner                                                                                                                                                     |
| `cascade-delete-event.pb.js`               | events, before delete                           | Purge les enfants et `share_links` de l'event                                                                                                                                                         |
| `cascade-delete-teams.pb.js`               | teams, before delete                            | Purge materiel/teamdocs/share_links/loans de l'équipe et la retire des `events.teams`                                                                                                                 |
| `materiel-delete-guard.pb.js`              | materiel, before delete                         | Refuse la suppression d'un matériel prêté (référence faible json)                                                                                                                                     |
| `recipe-delete-guard.pb.js`                | recipes, before delete (requête)                | Refuse (400 + noms) la suppression d'une recette référencée dans `meals` d'un event `proposition`/`confirmed` ; fail-closed sur tout autre statut, tolérance `archive`/`canceled`                     |
| `recipe-revisions.pb.js`                   | recipes, after update (requête)                 | Écrit une `recipe_revisions` attribuée (snapshot contenu seul) après un update réussi ; ignore superuser et les écritures de droits seuls                                                             |
| `account-deletion.pb.js`                   | users, before delete                            | Refuse un prêt actif ou un dernier owner sans successeur ; sinon supprime ou re-sauve les équipes (`team_left`) et nettoie les snapshots `events` ; route d'audit `account-deletion-audit` (ADR 0014) |
| `reviews.pb.js`                            | recipe_reviews, model / request / after success | Pose `authorName` (nom → email → chaîne vide) ; réinitialise `createdBy`/`recipe`/`authorName` sur update ; recale `recipe_stats` après create/update/delete (recette absente tolérée)                |
| `review-digest.pb.js`                      | cron `review_digest`, 07:00                     | Résumé quotidien opt-in des avis, un email groupé par auteur et par jour ; inactif sans `ENKA_REVIEW_DIGEST_ENABLED=1`                                                                                |
| `tombstones.pb.js`                         | collections syncées, after delete               | Écrit la tombstone `deletions`                                                                                                                                                                        |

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
4. **Table `EnkaDB` (version Dexie) :** ajouter la table dans `aw-db.ts` et
   vérifier la version de schéma (bump de version si nécessaire).
5. **Mapping `deletions-channel.ts` :** déclarer comment les tombstones de
   cette collection purgent la table locale (cible, champ de scope).
6. **Règle d'authoring :** toute édition concurrente passe par des lignes
   (update/delete ciblés), pas par un JSON global — sinon `reconcile()` ne peut
   pas distinguer une row absente d'une row légitimement hors fenêtre (leçon
   ticket 04).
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

**Changer le type d'un champ** : un champ s'identifie par son `id`, pas par son
nom. Retirer puis ré-ajouter un champ sous le même `id` avec un autre type est
refusé au save (`Field type cannot be changed`) et fait échouer le démarrage du
serveur — utiliser un `id` neuf (le `down` peut récupérer l'ancien, libre à ce
moment), et restaurer les valeurs en SQL brut pour ne pas réécrire les autodates
(patron : `1793729545_event_materiel_weak_refs.js`). **Passer une relation de
mono à multi** (`maxSelect > 1`) ne demande
pas de nouvel id : même type, PocketBase recrée la colonne en `JSON` et convertit
les valeurs existantes au save.
