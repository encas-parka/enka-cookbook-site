# Pipeline de migration Appwrite → PocketBase

> **Prod** : le cutover et la maintenance de la base de production (promotion
> d'un `data.db` validé, bootstrap, rollback, maintenance vivante) sont décrits
> dans [`docs/pocketbase-prod-runbook.md`](../docs/pocketbase-prod-runbook.md).
> Ce document couvre le pipeline local, pas la mise en production.

## Contrat de migrabilité — ce qu'un changement doit préserver

Le cutover ne gèle rien : l'app continue d'évoluer (correctifs, UX, architecture)
tant que la migration reste rejouable. Une modification est **sous contrainte de
migrabilité** dès qu'un de ces trois points est vrai ; dans ce cas, le lot livre
schéma, transform, sonde et scripts ensemble :

1. **Forme des données** — elle change ce que `2-transform-data.ts` doit
   produire (champ ajouté, renommé, retypé) : migration `pb_migrations/` +
   transform + sonde de parité.
2. **Identifiants** — elle touche la résolution des ids (`pb-import/id-map.json`,
   ids sémantiques, références faibles — ADR 0010) : `3-import-pb.ts` et ses
   consommateurs suivent.
3. **Scripts post-import** — elle invalide une lecture SQL directe faite PB
   arrêté (`4-fix-timestamps.ts`, `validate-migration.ts`) : ces scripts sont mis
   à jour dans le même lot.

Hors de ces trois cas — comportement client, UI, tests, documentation — aucun
effet : le changement est libre.

## Vue d'ensemble

5 étapes : 4 phases automatisées (A–D) + une phase de maintenance post-import
(E, opérateur, hors orchestrateur).

| Étape | Rôle                                                 | Scripts                                                                             |
| ----- | ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A     | Schéma PB (migrations automatiques)                  | —                                                                                   |
| B     | Export Appwrite → Transform → Import PB              | `1-export-appwrite.ts`, `2-transform-data.ts`, `3-import-pb.ts`                     |
| C     | Données Hugo (recettes, ingrédients, catalog) → JSON | `2b-transform-recipes.ts`, `patch-recipes.ts`, `normalize-legacy-recipe-lines.ts`, `normalize-recipe-materiel.ts`, `2c-transform-ingredients.ts`, `2d-transform-catalog.ts` |
| D     | Post-import (timestamps) → Validation                | `4-fix-timestamps.ts`, `validate-migration.ts`                                      |
| E     | Maintenance post-import (seeds + amendements)        | `catalogue/normalize-recipe-keys.ts`, `prices/import.ts`, `nutrition/import.ts`, `catalogue/execute-amendments.ts` |

### Flux de données

```
Appwrite REST API                    Hugo static files
       │                                    │
       ▼                                    ▼
 1-export-appwrite.ts              2b-transform-recipes.ts
        │                          patch-recipes.ts (2e)
        ▼                          normalize-legacy-recipe-lines.ts (2f)
appwrite-export/*.json             normalize-recipe-materiel.ts (2g)
        │                          2c-transform-ingredients.ts
        │                          2d-transform-catalog.ts
        │                                  │
        ▼                                  │
2-transform-data.ts ───────────────────────►│
       │                                    │
       ▼                                    ▼
pb-import/*.json + migration-map.json ◄─────┘
       │
       ▼
3-import-pb.ts ──► PocketBase (HTTP API)
       │
       ▼
pb-import/id-map.json
       │
       ▼ (PB stopped)
4-fix-timestamps.ts ──► data.db (direct SQL)
```

---

## Prérequis

### PocketBase

```bash
bun run dev:pb    # port 8090, Admin UI: http://127.0.0.1:8090/_/
```

### `.env.local` (dans `scripts_dev/`)

```bash
# PocketBase Admin (requis par 3-import-pb, 4-fix-timestamps, validate-migration, cleanup-pb)
PB_URL=http://127.0.0.1:8090
PB_ADMIN_EMAIL=admin@example.org
PB_ADMIN_PASSWORD=<password>
# Comptes dev du reset (cf. docs/local/comptes-dev.md, non versionné)
DEV_USERS=<email1>,<email2>,<email3>,<email4>

# Appwrite (requis par 1-export-appwrite uniquement — lecture seule)
APPWRITE_PROJECT_ID=696b7acb0037bde79e3f
APPWRITE_API_KEY=standard_<key>
APPWRITE_ENDPOINT=https://aw.oupla.net/v1
```

### Fichiers source (Phase C)

- `content/recipe/*/index.md` — recettes Hugo markdown (pour `2b-transform-recipes.ts`)
- `static/data/ingredients.json` — ingrédients statiques (pour `2c-transform-ingredients.ts`)
- `static/data/recipe-info.json` — catégories seules (pour `2d-transform-catalog.ts`)
- `svelte-app/src/lib/constants/materiel-catalog.ts` + `materiel-generic-needs.ts` — catalogue matériel et besoins génériques (pour `normalize-recipe-materiel.ts`, importés directement)

---

## Phase A — Schéma PocketBase

Les migrations dans `pocketbase/pb_migrations/` sont appliquées automatiquement au démarrage de PB.

- **Un snapshot unique** (`*_collections_snapshot.js`) ; l'état courant fait foi dans `_collections`
- **20 collections applicatives** + `users` built-in : teams, events, products, purchases, materiel, materiel_loan, event_materiel, teamdocs, locks, event_todos, share_links, ingredients, ingredient_prices, ingredient_nutrition, recipe_revisions, categories, recipes, deletions, recipe_reviews, recipe_stats
- Voir `pocketbase/pb_migrations/` pour le détail

### Collections hors pipeline

Quatre collections ne sont jamais peuplées par l'import : `deletions` (journal
de tombstones alimenté par les hooks serveur, ADR 0006), `recipe_reviews` et
`recipe_stats` (avis et notes, ADR 0013), et `recipe_revisions` (historique
attribué, écrit par le hook serveur des recettes, ADR 0013). Elles sont
absentes de `migration-map.json`, délibérément ignorées par
`validate-migration.ts` (elles ne figurent ni dans `COLLECTIONS` ni dans
`RELATION_FIELDS`, faute de source Appwrite/Hugo) et purgées par
`cleanup-pb.ts`. Ne pas les ajouter aux listes du validateur : il n'existe
aucune source à laquelle comparer leurs comptes.

### Démarrage

```bash
bun run dev:pb    # applique les migrations automatiquement
```

---

## Phase B — Données Appwrite

### `1-export-appwrite.ts`

Exporte 11 collections Appwrite en JSON brut via REST API (pas de SDK).

- **Source** : Appwrite REST API (`/v1/databases/{id}/collections/{id}/documents`)
- **Output** : `appwrite-export/*.json` (un fichier par collection)
- **Config** : `.env.local` (`APPWRITE_*`)
- **Collections exportées** : events, products, purchases, materiel, event_materiel, materiel_loan, teamdocs, event_todos, share_links, locks
- **Pagination** : 500 par page
- **Note** : les users sont exportés séparément via `/v1/users` (endpoint global)

```bash
bun run scripts_dev/1-export-appwrite.ts
```

### `2-transform-data.ts`

Transforme les données Appwrite en format PB-ready avec remappage d'IDs.

- **Input** : `appwrite-export/*.json`
- **Output** : `pb-import/*.json` + `migration-map.json`
- **Transformations** :
  - Remappage IDs : `refId = "aw_" + appwriteId` (format déterministe, globalement unique)
  - Labels Appwrite → `guestUsers[]` sur les events (emails extraits des labels, résolus en ids users connus)
  - Users : extraction depuis les documents events (labels = accès) + export users séparé
  - Teams : déduplication des noms, `members` en refIds ; `owners` (sous-ensemble
    de `members`) dérivé des `_memberships[].roles` Appwrite contenant `"owner"` ;
    `prefs` aplati en `description` / `isPublic` (dormant, aucune règle) —
    `location` et `city` abandonnés (pas de champ PB ; l'identité publique vit
    sur `team_pages`, la ville Appwrite d'une équipe n'est pas reportée au
    cutover), plus de clé `roles`
  - Events : `contributors`, `todos`, `date`, `meals` préservés en JSON
  - Relations : remplacées par des refIds (résolus lors de l'import)
  - Champs texte : `null` → `""` ou omission
- **Validation** : rapport avec warnings/erreurs en fin d'exécution

```bash
bun run scripts_dev/2-transform-data.ts
```

#### Achats sans produit (règle de skip)

Un achat dont `products` ne résout aucun id après `resolveRelation`, et dont le
statut n'est ni `expense` ni `deleted`, est **écarté de l'import** : on ne migre
pas une relation morte que PocketBase ne peut pas stocker. Les lignes sont
écrites dans `pb-import/skipped-purchases.json` (`action: "skipped"`, ids
source, event, statut, facture, prix, notes, dates, ids morts). Le verdict
`count-delta purchases` fusionne les skips « event absent » et « produit non
résolu » (une seule entrée par collection, `reason` avec le split).

Exception : si `price > 0`, la ligne est convertie en `expense` autonome
(`invoiceId: null`, `invoiceTotal: null`) avec la note
`— erreur: produit introuvable` et `action: "converted-to-expense"`. On ne
convertit jamais sur `invoiceTotal` : ce champ répète le total de la facture
et le doublerait.

### `3-import-pb.ts`

Importe TOUTES les données dans PocketBase via HTTP API (pas de SDK).

- **Input** : `pb-import/*.json` + `migration-map.json`
- **Output** : `pb-import/id-map.json` (refId → PB ID mapping)
- **Auth** : superuser via `PB_ADMIN_EMAIL` / `PB_ADMIN_PASSWORD`
- **Cible** : `PB_URL_OVERRIDE` > `.env.local` `PB_URL` > 8090 (convention commune au pipeline)
- **Import par ordre de dépendance** :

  1. `users` (auth collection, password random)
  2. `teams` (members + owners → users)
  3. `materiel` (teamId, ownerUser → users/teams)
  4. `events` (createdBy, teams → users/teams)
  5. `products` (eventId, updatedBy → events/users)
  6. `purchases` (eventId, createdBy, products → events/users/products)
  7. `materiel_loan` (eventId, ownerId → events/teams)
  8. `event_materiel` (eventId → events ; `sourceMaterielId` / `loanId` sont des références faibles en texte — ids PB remappés depuis les refIds, ADR 0010)
  9. `teamdocs` (teamId, eventId → teams/events)
  10. `event_todos` (eventId → events ; `assignedTo` relation **multi** → users)
  11. `ingredients` (standalone)
  12. `categories` (standalone)
  13. `recipes` (createdBy → users, IDs forcés, rootRecipeId self-ref)

- **Résolution des refIds** : chaque refId `aw_xxx` est mappé au vrai PB ID après création
- **Gère** : relations single/multi, champs JSON (remappage deep), champs texte avec refIds, IDs forcés (recipes)
- **Préflight** : la cible doit être vide (exit 1 sinon) — `--force` ignore (mode dev explicite)

```bash
bun run scripts_dev/3-import-pb.ts
```

#### Mode dev `--upsert`

Ré-importe les sources sur une cible **déjà peuplée par ce pipeline** : POST
par record ; en cas de rejet d'existence (champ unique → `validation_not_unique`,
id déterministe déjà pris → `validation_pk_invalid`), PATCH du record existant
par son id déterministe (`hash15(refId)`, ou le slug pour les recettes).

```bash
PB_URL_OVERRIDE=http://127.0.0.1:8094 bun run scripts_dev/3-import-pb.ts --upsert
```

- **⚠️ Ne garantit pas PB = sources** : aucun record absent des sources n'est
  purgé (pas de delete). Les records supprimés côté source restent en PB.
- **Cible** : doit avoir été peuplée par ce pipeline (ids déterministes). Une
  cible peuplée autrement produit des PATCH 404 — visibles, jamais silencieux.
- **Compteurs** : `created` (nouveaux records) / `patched` (rafraîchis) /
  `failed` (POST et PATCH échoués). Il n'y a pas d'état « skipped » : tout
  `not_unique` débouche sur un PATCH.
- **Timestamps** (comportement attendu, mesuré PB 0.37.5 — pas un bug) : le
  PATCH ignore silencieusement `created`/`updated` fournis — `created` est
  conservée, `updated` devient la date de l'upsert. Relancer
  `4-fix-timestamps` ensuite (PB arrêté) pour restaurer les dates sources.
- **users** : le PATCH ne touche jamais `password`/`passwordConfirm` (les
  mots de passe sources sont aléatoires à chaque transform — les tourner à
  chaque upsert serait une rotation silencieuse).
- **Verdicts** : un run `--upsert` n'émet aucun count-delta pour les records
  patchés (comptes inchangés) ; les rejets éventuels restent émis
  (`import-rejected`, mêmes clés que le mode normal). `validate-migration`
  en sortie d'upsert n'est pas un critère : son contrat suppose le reset du
  pipeline (cible vide → fix timestamps → validate).
- **Flags** : `--upsert` implique la tolérance cible peuplée (pas besoin de
  `--force`, qui reste l'échappatoire du mode normal). Cible vide + upsert =
  équivalent à un import normal.

---

## Phase C — Données Hugo (recettes)

> **Tous les scripts Phase C sont des purs transforms — aucune dépendance PocketBase.**
> Ils produisent du JSON dans `pb-import/`, importé ensuite par `3-import-pb.ts`.

### `2b-transform-recipes.ts`

Transforme les recettes Hugo markdown en JSON PB-ready.

- **Input** : `content/recipe/*/index.md` (frontmatter markdown)
- **Output** : `pb-import/recipes.json`
- **Résolution `createdBy`** : stocke les Appwrite user IDs (résolus par `3-import-pb.ts` via `refToPb`)
- **Tri topologique** : recettes originales avant les v2 (résout `rootRecipeId` FK constraint)
- **IDs forcés** : nom du répertoire Hugo (ex: `babka-vegane-harissa-e_qph5vukgdjb6`)
- **Dépendance** : `pb-import/users.json` doit exister (pour résolution createdBy)
- **Options** : `--dry-run`

```bash
bun run scripts_dev/2b-transform-recipes.ts
bun run scripts_dev/2b-transform-recipes.ts --dry-run
```

### `patch-recipes.ts` (étape `2e`)

Corrige **declarativement** les lignes de recette sans identité que `2b` recopie
telles quelles depuis le contenu Hugo (frontmatter `uuid: ''` / `name: ''`).
Tourne **après `2b`, avant l'import `3`** ; l'orchestrateur l'insère sous le nom
`2e-patch-recipes`.

- **Input** : `pb-import/recipes.json` (écrit par `2b`) + `static/data/ingredients.json`
- **Sortie** : même fichier, deux lignes corrigées :
  - `crepes-de-sarrasin-ric_xtrjccmif4pp` : la ligne de 8 kg reçoit `whpsd8`
    (champignons — « décongeler les épinards et les champignons ») ;
  - `granola-sale-pour-soup_rxy4n63s6y4d` : la seconde graine de 250 gr
    (indevinable) est supprimée.
- **Idempotent** : une ligne déjà identifiée/supprimée ne correspond plus au
  motif ; `2b` régénère le fichier à chaque run, donc le patch repart à froid.
- **Gardes** : > 1 ligne candidate ou ref absente du catalogue → erreur, exit 1,
  aucune écriture.
- **Options** : `--dry-run`

```bash
bun run scripts_dev/patch-recipes.ts
bun run scripts_dev/patch-recipes.ts --dry-run
```

### `normalize-legacy-recipe-lines.ts` (étape `2f`)

Normalise les lignes de recette restées au **format hérité** (contrairement à
`2e`, qui traite deux cas nominatifs, celle-ci traite une **forme**). Tourne
après `2e`, avant l'import `3` ; l'orchestrateur l'insère sous le nom
`2f-normalize-legacy-lines`.

Forme héritée → schéma standard :

| Hérité | Standard |
|---|---|
| `ingredient: <slug>_<ref>` | `ref` = suffixe après le dernier `_`, `name`/`type`/`pF`/`pS`/`allergens` recopiés du catalogue |
| `quantite` | `originalQuantity` |
| `unit` | `originalUnit` |
| `commentaire` | `comment` |
| — | `normalizedQuantity`/`normalizedUnit` calculés par `UnitConverter` (l'app) |

- **Input** : `pb-import/recipes.json` + `static/data/ingredients.json`
- **Source unique de la conversion** : `svelte-app/src/lib/utils/UnitConverter.ts`
  (classe pure, importée telle quelle — les valeurs coïncident avec l'UI).
- **Idempotent** : une ligne normalisée porte `ref` et n'a plus `ingredient`.
- **Gardes** : ref absente du catalogue, quantité non numérique ou unité vide →
  erreur, exit 1, aucune écriture.
- **Options** : `--dry-run`

```bash
bun run scripts_dev/normalize-legacy-recipe-lines.ts
bun run scripts_dev/normalize-legacy-recipe-lines.ts --dry-run
```

### `normalize-recipe-materiel.ts` (étape `2g`)

Porte `recipes.materiel` de `string[]` au format **`{ ref, name }[]`**.
Tourne après `2f`, avant l'import `3` ; l'orchestrateur l'insère sous le nom
`2g-normalize-recipe-materiel`.

- **Input** : `pb-import/recipes.json` + `MATERIEL_CATALOG` et
  `MATERIEL_GENERIC_NEEDS` (importés depuis `svelte-app/src/lib/constants/`)
- **Résolution** : nom normalisé exact, alias exact, table de mapping
  déclarative de la curation, sinon `{ ref: "", name: <chaîne d'origine> }` +
  warning ; `name` = nom canonique de l'entrée résolue
- **Idempotent** : un item déjà objet (`typeof item !== "string"`) est laissé
  tel quel, un second passage ne change rien
- **Options** : `--dry-run`

```bash
bun run scripts_dev/normalize-recipe-materiel.ts
bun run scripts_dev/normalize-recipe-materiel.ts --dry-run
```

### `2c-transform-ingredients.ts`

Transforme les ingrédients statiques en JSON PB-ready.

- **Input** : `static/data/ingredients.json`
- **Output** : `pb-import/ingredients.json`
- **Déduplication** : vérifie l'unicité des UUIDs
- **Mapping** : `u` → `uuid`, `n` → `name`, `t` → `type`, `a` → `allergens`
- **Aucune dépendance PB**
- **Options** : `--dry-run`

```bash
bun run scripts_dev/2c-transform-ingredients.ts
bun run scripts_dev/2c-transform-ingredients.ts --dry-run
```

### `2d-transform-catalog.ts`

Transforme le catalogue en JSON PB-ready.

- **Input** : `static/data/recipe-info.json`
- **Output** : `pb-import/categories.json`
- **Contenu** : categories seules (les equipment tags ne sont plus émis ; le
  matériel des recettes est rattaché au catalogue par `2g`)
- **Aucune dépendance PB**
- **Options** : `--dry-run`

```bash
bun run scripts_dev/2d-transform-catalog.ts
bun run scripts_dev/2d-transform-catalog.ts --dry-run
```

---

## Phase D — Post-import

### `4-fix-timestamps.ts`

Corrige les timestamps `created`/`updated` (ignorés par PB AutodateField lors de l'import API).

- **Input** : `pb-import/*.json` (timestamps originaux) + `pb-import/id-map.json` (mapping IDs)
- **Action** : SQL direct sur le `data.db` de la cible via `bun:sqlite`
- **Cible** : `PB_DB_PATH_OVERRIDE` (chemin du `data.db`, défaut `pocketbase/pb_data/data.db`) ; garde "instance servie" sondée via `PB_URL_OVERRIDE` > `.env.local` `PB_URL` > 8090 (convention commune au pipeline)
- **Collections** : users, teams, materiel, events, products, purchases, materiel_loan, event_materiel, teamdocs, event_todos, share_links, recipes
- **Safety** : backup automatique de `data.db` avant modification
- **Options** : `--dry-run`

> **PocketBase DOIT être arrêté** avant exécution (WAL mode, cohérence du cache).

```bash
# Arrêter PB d'abord !
bun run scripts_dev/4-fix-timestamps.ts
bun run scripts_dev/4-fix-timestamps.ts --dry-run
```

### `validate-migration.ts`

Vérifie l'intégrité des données importées. Cible retargetable par env
`PB_URL_OVERRIDE` (instance jetable), sinon `.env.local` `PB_URL`.

- **Vérifications** :
  1. Record counts : PB vs **sources brutes** (appwrite-export + Hugo `content/recipe` + `static/data`) — tout écart doit être couvert par un verdict
  2. Relation integrity : tous les champs relation pointent vers des records PB existants
  3. Recipe field population : created/createdBy/permissionWrite/rootRecipeId peuplés comme dans `pb-import/recipes.json`
  4. guestUsers : tous les events ont leurs guests attendus (refIds d'import résolus via `id-map.json`)
  5. RefId coverage : tous les refIds dans `migration-map.json` ont un PB ID correspondant (tolère les absences couvertes par un verdict)
  6. Convergence des recettes Appwrite (id = slug Hugo) vs leur copie PB : divergence de contenu = bloquant sauf verdict ; drift de `updatedAt` au jour = informatif (Hugo est la source la plus fraîche) ; absentes = inventaire verdicté
  7. Structurel : `teams.owners ⊆ teams.members` et toute équipe non vide a au moins un owner (échec bloquant, équipes fautives listées nominativement) ; une équipe vide peut être ownerless (informatif : `admins`, coquilles orphelines) ; `materiel.createdBy`/`ownerUser` vides par design (deleteRules team-scopées, pas de backfill)
  8. teamdocs over-limit : absence expliquée par la limite du champ texte et verdictée
  9. Timestamps sample : 2 records/collection fixée par 4-fix relus via l'API, `created`/`updated` comparés aux dates sources — toute divergence = bloquant (un 4-fix no-op ou partiel ne peut pas donner un rapport vert)
- **Collections validées** : users, teams, materiel, events, products, purchases, materiel_loan, event_materiel, teamdocs, event_todos, share_links, recipes, ingredients, categories
- **Compteur `categories`** : `recipe-info.json` `categories` seulement (les
  équipements ne sont plus des entrées `categories` ; `recipes.materiel` est
  normalisé en `{ ref, name }[]` par `2g`, hors comptage)

#### Verdicts attendus (`pb-import/expected-verdicts.json`)

Inventaire machino-lisible des écarts acceptés pour le run courant. Émis par
le pipeline, pas écrit à la main : `2-transform-data` (deltas d'orphelins),
`2b-transform-recipes` (absents + convergence), `2c-transform-ingredients`
(dédup UUID) et `3-import-pb` (rejets d'import) — writer partagé
`verdicts-file.ts`, règles d'ownership en tête de fichier : chaque émetteur
remplace ses propres verdicts et ceux de même clé (type, collection/slug),
l'output est canoniquement trié (déterministe : 2 runs = bytes identiques).
Effacé par `cleanup-pb` avec le reste de `pb-import/*.json`. Schéma et règles
de matching documentés en tête de `validate-migration.ts` : chaque écart
observé doit consommer exactement un verdict — un écart sans verdict
(compteur « non-verdicté » > 0) ou un verdict sans écart (« stale ») fait
échouer validate.

> **Limite texte PocketBase** : un champ texte dont le schéma déclare `max: 0`
> applique quand même une limite par défaut de **5000 caractères** à la
> validation (`validation_max_text_constraint`) — cf. `core/field_text.go`
> ("If zero, a default limit of 5000 is applied"). C'est ce qui rejette le
> teamdocs de 6317 chars malgré `content.max: 0` ; décision produit en attente
> (relever le `max` du schéma ou tronquer).

```bash
# PB doit tourner
bun run scripts_dev/validate-migration.ts

# Instance jetable (harness)
PB_URL_OVERRIDE=http://127.0.0.1:8091 bun run scripts_dev/validate-migration.ts
```

---

## Phase E — Maintenance post-import

La phase D rend PB **égal aux sources**. La phase E applique les décisions de
maintenance qui font volontairement diverger la base : clé unique des lignes de
recettes, seeds dérivés du catalogue, amendements du catalogue.

Elle est **hors `migrate.ts`** : scripts API-first, journalisés, idempotents,
chacun en dry-run puis apply. Elle s'exécute sur la cible servie, après le
verdict vert de `validate-migration`.

### Ordre imposé

1. `catalogue/normalize-recipe-keys.ts` — règle 0, `uuid` → `ref` dans les
   lignes. Les étapes suivantes lisent `ref`.
2. `prices/import.ts` — seed prix.
3. `nutrition/import.ts` — seed nutrition.
4. `catalogue/execute-amendments.ts` — ops `accepted` (fix, rename, merge,
   repoint, add, rule).

**Les seeds passent avant les amendements.** Un `merge` transfère ou supprime
les lignes `ingredient_nutrition` / `ingredient_prices` des refs absorbées ;
ces lignes doivent exister pour être transférées. L'inverse perdrait le
transfert : les lignes des refs absorbées seraient filtrées avant d'avoir pu
être transférées à la canonique.

Les deux importeurs **filtrent le seed sur le catalogue** : une ligne de seed
dont la `ref` n'existe pas dans `ingredients` est ignorée. Le prune ne supprime
que ces lignes mortes ; une ligne valide au catalogue mais absente du seed est
conservée (elle peut venir d'un transfert de fusion). Sans ce filtre, un
ré-import après amendements ressusciterait les refs absorbées.

### Orchestrateur `phase-e.ts`

Les quatre étapes s'enchaînent à la main (commandes ci-dessous), ou d'un bloc
via `scripts_dev/phase-e.ts` — même ordre, mêmes scripts, une trace par étape.

```bash
# Cible locale déjà importée (phases A–D), tout en dry-run
bun run scripts_dev/phase-e.ts --pb-dir=/tmp/enka-cutover/pb_data

# Mise en service : superuser, seeds, amendements, contrôle d'idempotence
bun run scripts_dev/phase-e.ts --pb-dir=/tmp/enka-cutover/pb_data \
  --provision-superuser --apply-seeds --apply-amendments
```

- **Sans drapeau d'écriture, tout est en dry-run.** `--apply-seeds` écrit prix
  puis nutrition ; `--apply-amendments` écrit en `--all-events` puis rejoue le
  dry-run de contrôle, qui doit annoncer zéro écriture.
- **La règle 0 est toujours appliquée** (`normalize-recipe-keys.ts --apply`) :
  elle est idempotente, et les étapes suivantes lisent `ref`.
- **Il démarre et arrête PocketBase lui-même**, sur `127.0.0.1` uniquement, et
  **refuse** de démarrer si un PocketBase écoute déjà sur le port visé
  (`--port`, défaut 8091). Il ne peut donc écrire ni sur une cible distante, ni
  sur une instance qu'il n'a pas lancée.
- **Logs** : un fichier par étape dans `scripts_dev/runs/phase-e/<horodatage>/`
  (gitignoré), `--logs-dir` pour ailleurs. Un échec arrête la séquence, code 1.
  Les rapports de revue des amendements restent dans `scripts_dev/runs/`.
- **Il ne migre pas et n'importe pas** : schéma (phase A) et données
  (phases B–D) restent `migrate.ts`. La phase E ne s'exécute que sur une cible
  déjà importée et validée.
- `--provision-superuser` fait un `superuser upsert` depuis les identifiants de
  `scripts_dev/.env.local` (cas d'une base neuve). Ils passent en argv du
  binaire PocketBase — pas de shell, donc pas d'historique — mais restent
  visibles d'un `ps` local : sur un hôte partagé, provisionner à la main.

### Vérifications

- **Avant tout `--apply`, lire le rapport de revue.** Chaque run écrit
  `scripts_dev/runs/amendments-<mode>.md` (`dry-run`, `dry-run-all-events`,
  `apply` ; `--report=<chemin>` pour un autre emplacement) : un bloc par
  opération avec sa cible nommée, l'avant → après par champ, le rayon
  (recettes, tombstones, nutrition, prix) et la raison complète. Le chemin est
  fixe par mode, donc deux runs se comparent ligne à ligne. La console ne garde
  que les comptes par nature, les totaux d'écritures et les points de décision
  (divergences, garde anti-collision, erreurs fatales). Le journal
  `catalogue/journal/` reste l'artefact d'annulation — ce n'est pas le support
  de revue.
- `validate-migration` reste le gate du pipeline pur, **avant** la phase E :
  les amendements font diverger les comptes (fusions, renommages), il n'est
  plus le critère après maintenance.
- Après maintenance : journal d'exécution, audit catalogue rejoué,
  `validate-migration --only=deletions` si des suppressions ont eu lieu.

```bash
# 1. Règle 0 — uuid → ref
bun run scripts_dev/catalogue/normalize-recipe-keys.ts          # dry-run
bun run scripts_dev/catalogue/normalize-recipe-keys.ts --apply

# 2. Seeds dérivés (dry-run puis écriture ; --no-prune pour conserver les mortes)
bun run scripts_dev/prices/import.ts --dry-run
bun run scripts_dev/prices/import.ts
bun run scripts_dev/nutrition/import.ts --dry-run
bun run scripts_dev/nutrition/import.ts

# 3. Amendements catalogue
bun run scripts_dev/catalogue/execute-amendments.ts              # dry-run
bun run scripts_dev/catalogue/execute-amendments.ts --apply
```

La classe `add` crée une entrée avec l'id déterministe `hash15(ref)` :
idempotente, une ref déjà présente n'est jamais écrasée (utiliser `fix`).

---

## Ordre d'exécution complet

```bash
# Phase A — Démarrer PB (migrations auto)
bun run dev:pb

# Phase B — Données Appwrite
bun run scripts_dev/1-export-appwrite.ts
bun run scripts_dev/2-transform-data.ts

# Phase C — Données Hugo (peut tourner en parallèle de Phase B si users.json existe)
bun run scripts_dev/2b-transform-recipes.ts       # nécessite pb-import/users.json
bun run scripts_dev/patch-recipes.ts              # corrige les lignes sans identité (2e)
bun run scripts_dev/normalize-legacy-recipe-lines.ts  # format hérité → standard (2f)
bun run scripts_dev/2c-transform-ingredients.ts   # standalone
bun run scripts_dev/2d-transform-catalog.ts       # standalone

# Phase B+C — Import Appwrite + Hugo (PB doit tourner)
bun run scripts_dev/3-import-pb.ts

# Phase D — Fix timestamps (PB doit être arrêté)
# Stop PB first!
bun run scripts_dev/4-fix-timestamps.ts

# Phase D — Validation (redémarrer PB)
bun run dev:pb
bun run scripts_dev/validate-migration.ts

# Phase E — Maintenance post-import (cible servie, dry-run puis apply)
bun run scripts_dev/catalogue/normalize-recipe-keys.ts --apply
bun run scripts_dev/prices/import.ts --dry-run
bun run scripts_dev/prices/import.ts
bun run scripts_dev/nutrition/import.ts --dry-run
bun run scripts_dev/nutrition/import.ts
bun run scripts_dev/catalogue/execute-amendments.ts
bun run scripts_dev/catalogue/execute-amendments.ts --apply
```

Ou en une commande : `migrate.ts` (section suivante).

---

## Orchestration — `migrate.ts`

Point d'entrée opérateur : enchaîne tout le pipeline (phases A–D) contre une
cible PocketBase et écrit un rapport daté. Les scripts individuels restent
utiles pour le débogage — le chemin canonique d'un run complet, c'est celui-ci.

```bash
bun run scripts_dev/migrate.ts --help

# Run complet en mode managé (cible spawnée par l'orchestrateur) :
PB_URL_OVERRIDE=http://127.0.0.1:8091 \
bun run scripts_dev/migrate.ts \
  --pb-bin=pocketbase/pocketbase \
  --pb-dir=/chemin/vers/pb_data_vierge \
  --content-synced --yes
```

Enchaînement : preflight (env + superuser + cible adressable) → cleanup
`--target=all` → transforms (2, 2b, **2e**, **2f**, **2g**, 2c, 2d) → import (3) → **stop cible** →
`4-fix-timestamps` → **restart cible** → validate → rapport. Fail-fast : toute
étape en échec stoppe le run, **le rapport est écrit quand même** (état atteint

- erreur) et l'exit est non-zéro. Verdict global VERT seulement si toutes les
  étapes passent et validate est 100 % vert.

* **Garde 4-fix** : après l'étape, l'orchestrateur vérifie que le compteur
  `Records updated` est > 0 — un fix no-op (id-map manquante, mauvais
  `PB_DB_PATH_OVERRIDE`…) laisserait toutes les dates à l'autodate d'import
  en sortant exit 0. Parse manquant = 0 = échec (jamais de faux vert) ; le
  check `timestamps.sample` de validate couvre en plus les fixes partiels.

* **Mode managé** (`--pb-bin` + `--pb-dir`, les deux requis) : l'orchestrateur
  spawn lui-même la cible (`serve`), la stoppe **par PID** autour de
  `4-fix-timestamps` (le fix sqlite exige la cible arrêtée), la relance pour
  validate, et ne tue jamais un process qu'il n'a pas spawné. La cible doit
  être **libre** avant le spawn : si un PocketBase répond déjà sur l'URL cible
  (typiquement l'instance de dev sur 8090), l'orchestrateur s'arrête avant
  `cleanup` — le sélecteur de cible est `PB_URL_OVERRIDE` (`PB_URL` du
  `.env.local` n'est qu'un défaut). Le `pb_data`
  doit être pré-provisionné : migrations appliquées
  (`pocketbase migrate up`), vide (contrat du run = reset complet), avec un
  superuser correspondant à `.env.local` (`pocketbase superuser upsert`).
  Lancez l'instance avec `--migrationsDir`/`--hooksDir` pointés **hors du
  repo** : PB y écrit ses migrations dynamiques.
* **Mode opérateur** (sans ces flags) : cible déjà démarrée requise ; le run
  s'arrête à `4-fix-timestamps` si la cible répond (message d'arrêt explicite —
  c'est à celui qui a démarré l'instance de l'arrêter), puis attend le
  redémarrage (120 s) avant validate.
* **Gates humaines** : rappel du pré-requis de sync du contenu Hugo
  (`content/recipe` vient du repo site — non automatisable ici), ack par
  prompt interactif ou `--content-synced` ; un run `--yes` ne fabrique jamais
  cet ack. `cleanup-pb` reçoit toujours `--yes` de l'orchestrateur (le run
  entier EST la confirmation du reset).
* **Cible** : `PB_URL_OVERRIDE` > `.env.local` `PB_URL` > 8090 (convention
  commune) ; port explicite requis en mode managé.
* **Sortie** : rapport `scripts_dev/runs/<date>.md` — sources (mtimes),
  étapes (durées, exit, comptes clés), verdicts émis par le pipeline, récap
  validate, verdict global — plus logs par étape dans
  `scripts_dev/runs/<date>-logs/`. Gitignored (artefact de run, comme
  `pb-import/`).
* **Prérequis Phase B/C** : `appwrite-export/*.json` frais
  (`1-export-appwrite.ts`), `content/recipe` synchronisé du repo site,
  `static/data/ingredients.json` + `recipe-info.json` (trackés).

---

## Ré-initialisation

### `cleanup-pb.ts`

Purge les données migrées de PocketBase pour re-tester.

```bash
bun run scripts_dev/cleanup-pb.ts [--target=migrated|all] [--yes]
bun run scripts_dev/cleanup-pb.ts                     # idem --target=migrated
bun run scripts_dev/cleanup-pb.ts --target=all        # supprime TOUT sauf ingredients + categories
```

- **Mode `migrated`** (défaut) : supprime uniquement les records listés dans `migration-map.json`
- **Mode `all`** : supprime tous les records des collections dynamiques (recipe_reviews, recipe_stats, locks, share_links, event_todos, teamdocs, materiel_loan, event_materiel, purchases, products, events, materiel, teams, users, recipes)
- **Collections statiques préservées** : `ingredients`, `categories` (jamais supprimées)
- **Suppression** : ordre inverse des dépendances (records référençants d'abord) ;
  `recipe_reviews` et `recipe_stats` passent avant `users` et `recipes`
- **Confirmation** : demande un « yes » interactif avant toute purge ; `--yes` le
  court-circuite (requis en non-interactif — l'orchestrateur `migrate.ts` le passe toujours)
- **Cible** : `PB_URL_OVERRIDE` > `.env.local` `PB_URL` > 8090 (convention commune au pipeline)
- **Journal `deletions`** : après la purge, le script vide aussi `deletions`.
  Les hooks `onRecordAfterDeleteSuccess` viennent d'y écrire une tombstone par
  record supprimé (cascades comprises) ; un ré-import recrée les mêmes ids
  déterministes. Sans cette purge, chaque record vivant porte une tombstone et
  le client purge sa copie locale à la session suivante (ADR 0006). Un échec de
  cette étape fait échouer le script.

#### Réparer un journal de tombstones incohérent

Sans relancer un wipe, le mode réparation supprime uniquement les tombstones
qui visent un record encore vivant, et conserve celles dont la cible a réellement
disparu :

```bash
bun run scripts_dev/cleanup-pb.ts --stale-tombstones-only --yes
```

L'invariant se vérifie ensuite sans les artefacts de migration :

```bash
bun run scripts_dev/validate-migration.ts --only=deletions
```

### `reset-dev-passwords.ts`

Restaure le mot de passe commun des comptes dev après un rejeu (les users
importés ont un mot de passe aléatoire — cf. § Users import). Dev uniquement :
jamais appelé par `migrate.ts`.

```bash
bun run scripts_dev/reset-dev-passwords.ts --dry-run   # affiche sans PATCHer
bun run scripts_dev/reset-dev-passwords.ts
PB_URL_OVERRIDE=http://127.0.0.1:8091 bun run scripts_dev/reset-dev-passwords.ts
```

- **Comptes** : lus depuis `DEV_USERS` dans `scripts_dev/.env.local` (la liste
  reflète `docs/local/comptes-dev.md`, non versionné) — retrouvés par email
  (ids PB recréés à chaque import)
- **Mot de passe** : `DEV_DEFAULT_PASSWORD` dans `scripts_dev/.env.local`
  (`password` + `passwordConfirm`)
- **Cible** : `PB_URL_OVERRIDE` > `.env.local` `PB_URL` > 8090 (convention commune)
- **`--dry-run`** : vérifie la présence des comptes sans envoyer de PATCH

---

## Notes techniques

### `null` → champs vides

PocketBase ne gère pas toujours `null` correctement. Les transforms utilisent :

- Champs texte : `""` ou omission
- Relations : omission (PB default : `null` ou `[]`)
- Select : `""` ou `[]`
- JSON : `null` est valide

### IDs forcés (recipes)

Les recettes utilisent le nom du répertoire Hugo comme ID PB (ex: `babka-vegane-harissa-e_qph5vukgdjb6`). Ceci permet aux `rootRecipeId` d'être résolus directement.

### Résolution `createdBy`

1. Le transform (`2-transform-data.ts`) stocke l'Appwrite user ID dans `createdBy` (comme refId)
2. Le transform Hugo (`2b-transform-recipes.ts`) résout name/email → Appwrite user ID via `pb-import/users.json`
3. L'import (`3-import-pb.ts`) résout les Appwrite IDs via `refToPb` (peuplé lors de l'import des users)

### `ingredientRef`

Ce champ (anciennement `productHugoUuid`) distingue les produits manuels (`null`) des produits liés aux recettes (ref ingrédient). Renommé pour clarifier le lien avec `ingredients.ref`.

### refId format

Format : `aw_{appwriteId}` (ex: `aw_695d58fa000fa95a0fb9`). Déterministe et globalement unique. Permet de résoudre les relations avant que les vrais PB IDs ne soient connus.

### Users import

Les users sont créés avec un mot de passe aléatoire (`randomBytes(32).toString("hex")`). Les mots de passe Appwrite (argon2) ne sont pas portables vers PB (bcrypt). En production, un mécanisme de récupération (OTP ou lien de reset) reste nécessaire ; en dev, `reset-dev-passwords.ts` remet le mot de passe `DEV_DEFAULT_PASSWORD` sur les comptes de `DEV_USERS`.

### Dettes connues (qualité données)

1. **Double-sérialisation JSON** : `events.meals` et `events.contributors` peuvent contenir des strings JSON au lieu d'objets. Fix : corriger `2-transform-data.ts` + re-importer.
2. ~~**IDs Appwrite dans owner JSON**~~ : `materiel.owner` entièrement retiré du schéma PB (`66015c58`). Le transform résout désormais `owner.teamId` → `teamId` et `owner.userId` → `ownerUser` directement.
3. **`users` listRule restrictif** : `id = @request.auth.id` empêche `expand: 'members'`. Fix : assouplir le listRule ou fetch séparément.
