# Notes d'implémentation — avis et notes sur les recettes

> Fichier de travail, **non contractuel**. La spec `spec.md` fait foi.
> Objectif : éviter à l'agent d'implémentation de refaire les investigations
> déjà faites (schéma, règles, hooks, sync, tests, pipeline), et lui indiquer
> ce qui reste à prouver par probe. Scratch : à supprimer quand le run est clos
> et les faits durables reversés dans `docs/`, `CONTEXT.md` et l'ADR.

## 0. À lire avant d'éditer

- La **spec** `spec.md` est le contrat : avis unique, projection
  `recipe_stats`, lecture à la demande, digest opt-in, pouce up différé.
- `docs/svelte-app.md` : stack, routing/guards, conventions de store, canons de
  vérification.
- `docs/pocketbase_collections.md` : schéma, règles API, relations vs
  références faibles, checklist d'ajout d'une collection.
- `CONTEXT.md` : vocabulaire du domaine. Ajouter « Avis », « Note » et
  « Agrégat de notes » à l'implémentation.
- `docs/adr/0010-weak-references-and-relations.md` : une relation seulement si
  une règle, un hook, un filtre ou un `expand` serveur la traverse ; sinon une
  référence faible ou un snapshot.
- `docs/adr/0004-component-tests.md` : tout composant porteur d'un contrat de
  données (écriture, dirty/save, état dérivé à conséquence) exige un test
  composant.
- Skill `pocketbase-best-practices` pour le backend, `svelte5-best-practices`
  pour les composants, `form-patterns` pour DaisyUI, `browser-clickthrough`
  pour la recette finale.

## 1. État du working tree

Au moment de l'écriture de ces notes (HEAD `1e362b16`, branche
`mig/pocketbase`) :

- `git status --short` ne montre que le dossier de feature
  `.scratch/tracker/26-11-14_avis-recettes/` (non suivi).
- `.scratch/wip/` est vide.
- Aucun WIP tiers n'est identifié.

Avant la première édition, refaire le checkpoint :

```bash
git --no-optional-locks status --short
git diff --cached --name-status
ls -la .scratch/wip
```

Si un claim tiers apparaît, poser le sien (`scope:` + `status: active`) et ne
jamais toucher le WIP tiers. Ne pas committer ni pusher sans demande explicite ;
si un commit est demandé, rester path-scoped (`git commit --only -- <chemins>`)
et vérifier `git show --stat HEAD`.

## 2. Carte du code

### 2.1 Recette — lecture et affichage

| Élément | Fichier | Ce qu'il faut savoir |
| --- | --- | --- |
| Page fiche | `svelte-app/src/lib/routes/RecipeDetailPage.svelte` | Route publique `/recipe/:uuid` (pas de guard). Le contenu principal se termine vers L344-345 ; les alternatives sont juste après (L347+). Insérer la section « Avis et notes » **après la carte recette, avant les alternatives**, avec `print:hidden`. |
| Chargement détail | `RecipesStore.getRecipeByUuid` (`RecipesStore.svelte.ts` L463-503) | Lit d'abord le bridge Dexie ; pour un visiteur (`globalState.userId` nul), **pas de fallback remote** si la recette n'est pas dans le cache. Le store public est full-fetché au boot (`syncInitial`), donc la recette y est normalement. |
| Store recettes | `svelte-app/src/lib/stores/RecipesStore.svelte.ts` | `#recipesIndex` dérivé d'un `SvelteMap` (L57-65) ; `setupRealtime` no-op visiteur (L259-277) ; `syncInitial` full inconditionnel (L183-196). |
| Index recette | `svelte-app/src/lib/utils/recipeUtils.ts` L316+ (`parseRecipeToIndexEntry`), type `RecipeIndexEntry` dans `recipes.types.ts` L86-112 | La spec n'ajoute **aucun champ** à `RecipeIndexEntry` : les stats vivent dans un store séparé. Ne pas modifier ces types pour les stats. |
| Carte recette | `svelte-app/src/lib/components/recipes/RecipeCard.svelte` | Lien L21-26, titre L29-35, badges L110-143. Ajouter le badge de note dans la zone de badges, sans casser la grille desktop/mobile. Le composant lit `RecipeIndexEntry`. |
| Liste recettes | `svelte-app/src/lib/routes/RecipesListPage.svelte` | `allRecipes` L59-65, `visibleRecipes` L69-71 (`filterRecipesForViewer`), tri L176-195. Appeler `statsStore.ensureLoaded()` au montage. |
| Dernières recettes | `svelte-app/src/lib/components/dashboard/LatestRecipesCard.svelte` L12-20 | Trie par `updated ?? created`. C'est précisément pourquoi la spec refuse de bumper `recipes.updated` à chaque note. |
| Type recette | `svelte-app/src/lib/types/pb.d.ts` L144-175 (`Recettes`) | Pas de champ d'agrégat à ajouter ici : `recipe_stats` est séparé. |
| Page liste / dashboard | `svelte-app/src/lib/routes/DashboardPage.svelte` | Le dashboard n'a pas besoin de la note en V1 ; ne pas l'ajouter sans demande. |

### 2.2 Auth, comptes et notifications

| Élément | Fichier | Ce qu'il faut savoir |
| --- | --- | --- |
| Auth service | `svelte-app/src/lib/services/pb-auth.ts` | `getCurrentUser` L60-65, `normalizeUser` L34-43, `updateUserName` L245-248. Ajouter les préférences de notification ici ou dans un petit service voisin, sur le modèle de `updateUserName`. |
| Type utilisateur | `PBAuthUser` L19-25 | Contient `id`, `name`, `email`, `emailVerification`. Pour la préférence, soit l'étendre, soit fetcher le record `users` au montage de la page compte. Vérifier la fraîcheur de `pb.authStore.record` après un `update` (voir §9). |
| Page compte | `svelte-app/src/lib/routes/UserPage.svelte` | `onMount` L11-13 (`navBarStore.reset`). Sections actuelles : nom (L108-151), mot de passe (L153-198). Ajouter une troisième carte « Notifications » après le mot de passe, avant la fermeture du conteneur L200. |
| Modale de connexion | `svelte-app/src/lib/stores/GlobalState.svelte.ts` L820-855 (`openAuthModal`), L197-215 (`user`, `userId`, `isAuthenticated`) | Pattern visiteur : `globalState.openAuthModal()` depuis un CTA. La page peut réagir à `globalState.isAuthenticated` pour charger « mon avis ». |
| Garde d'écriture | `svelte-app/src/lib/utils/write-guard.svelte.ts` L59-65 (`allowWrite`) | À appeler en tête de chaque handler d'écriture. Hors ligne : toast « Connexion requise pour enregistrer » et rien n'est écrit. |
| Toasts | `svelte-app/src/lib/services/toast.service.svelte.ts` L199+ (`track`) | Utiliser `toastService.track(promise, { loading, success })` pour les saves, comme `UserPage` le fait déjà. |

### 2.3 Sync, schéma et pipeline

| Élément | Fichier | Ce qu'il faut savoir |
| --- | --- | --- |
| Client PB | `svelte-app/src/lib/db-sync/pb-sync.ts` exporte `pb` (L11-16) | Les services importent `pb` depuis `$lib/db-sync/pb-sync`. Ne pas instancier un second client. |
| Registre / architecture | `svelte-app/src/lib/db-sync/__tests__/architecture.test.ts` L39-59 | `EXPECTED_COLLECTIONS` liste les 13 collections `createSyncCollection`. **Ne pas y ajouter** `recipe_reviews` ni `recipe_stats` : elles ne sont pas synchronisées. Un `createSyncCollection` ajouté par erreur fait rougir ce test — c'est voulu. |
| Dexie | `svelte-app/src/lib/db-sync/aw-db.ts` L323-326 (version 12) | Aucun bump de version, aucune table. L'implémentation ne doit pas toucher `aw-db.ts`. |
| README sync | `svelte-app/src/lib/db-sync/README.md` L189-203 | Rappel de l'invariant d'identité du cache et du registre. La feature est une **exception assumée** : lecture à la demande, pas de participant. |
| Schéma recettes | `pocketbase/pb_migrations/1791277647_collections_snapshot.js` L1881-1888 | `recipes` : lecture publique, écriture créateur ou `permissionWrite`. Champs utiles : `draft`, `status`, `createdBy`, `permissionWrite`, `auteur`. |
| Collection recipes | `collectionId` `pbc_842702175` | À récupérer dynamiquement par `app.findCollectionByNameOrId("recipes").id` dans la migration, pas en dur. |
| Users | `_pb_users_auth_` | `listRule` self-only, `viewRule` authentifié. Un visiteur ne peut pas `expand=createdBy` → d'où `authorName` dans l'avis. |
| Cleanup | `scripts_dev/cleanup-pb.ts` L40-57 | `DYNAMIC_COLLECTIONS` est en dur. Ajouter `recipe_reviews` et `recipe_stats` **en tête**, avant `users` et `recipes`. Sinon, un reset `--target=all` peut bloquer sur les relations, ou laisser des lignes. |
| Validation migration | `scripts_dev/validate-migration.ts` L121-150 | `COLLECTIONS` et `RELATION_FIELDS` sont en dur. La nouvelle collection n'y est pas : elle est ignorée, ce qui est voulu (pas de source Appwrite/Hugo). Ne pas l'ajouter aux comptes de sources. |
| Doc pipeline | `scripts_dev/doc_migrationPb.md` | Mettre à jour la note « collections non importées » et l'ordre de purge. |
| Types générés | `svelte-app/src/lib/types/pb-generated.ts` | **Ne jamais éditer à la main.** Après la migration : `cd svelte-app && bun run generate-types`. |

### 2.4 Hooks, cron et email

| Élément | Fichier | Ce qu'il faut savoir |
| --- | --- | --- |
| Création de collection | `pocketbase/pb_migrations/1793600000_deletions_collection.js` | Patron complet : `new Collection({ name, type, listRule, ..., fields, indexes })`, `app.save(collection)`, `down` qui `app.delete(collection)`. Reprendre ce patron pour `recipe_reviews` et `recipe_stats`. |
| Ajout de champs | `pocketbase/pb_migrations/1791278601_teams_fields.js` | Patron `collection.fields.add(new RelationField/TextField/BoolField({...}))` + `fields.removeByName` en down. |
| Index | `pocketbase/pb_migrations/1791333000_query_indexes.js` | Patron `collection.indexes` réassigné avec un tableau neuf (jamais de mutation du wrapper goja), helpers idempotents. |
| Hook de garde | `pocketbase/pb_hooks/teams-owners-guard.pb.js` | `onRecordUpdate` + `e.record.original()` pour lire l'état précédent. Utile pour la garde d'édition d'avis. |
| Hook de décision pure | `pocketbase/pb_hooks/materiel-delete-guard.pb.js` + `lib/materiel-delete-guard.js` | Le handler charge la décision par `require(__hooks + "/lib/...")` **dans le handler**. Le test Vitest importe le module JS réel (`svelte-app/src/lib/db-sync/__tests__/materiel-delete-guard.test.ts`). Reproduire ce seam pour l'agrégat. |
| Tombstones | `pocketbase/pb_hooks/tombstones.pb.js` L32-48 | Pattern `onRecordAfterDeleteSuccess(function (e) { ... }, "collection")`. **Ne pas ajouter de hook pour les avis** : ils ne sont pas synchronisés. |
| Cron | `pocketbase/pb_hooks/tombstones.pb.js` L137-140 | `cronAdd("purge_deletions", "0 3 * * *", function () { ... })`. Le handler charge ses helpers par `require`. |
| Route custom | `pocketbase/pb_hooks/send-emails.pb.js` L49-52 | `routerAdd("POST", "/api/enka/...", function (e) { ... }, $apis.requireAuth())`, `e.requestInfo().body`, `e.json(200, ...)`. Utile seulement si un jour on ajoute les likes. |
| Mailer | `pocketbase/pb_hooks/lib/mailer.js` | `getSenderAddress` (L33), `sendEmail` (L55), `sendBatch` (L121), exports L188-192. `getSenderAddress` lève une `InternalServerError` si le SMTP/sender n'est pas configuré. |
| Templates | `pocketbase/pb_hooks/lib/email-templates.js` | `getBaseUrl` (L21-33) lit `ENKA_BASE_URL` et logge une erreur si absente ; `escapeHtml` (L196-204) ; exports L207-211. Ajouter le builder du digest ici ou dans un module voisin. |
| Version PB | `scripts_dev/pb-dev.sh` L13 | PocketBase **0.41.1**. SDK JS `pocketbase@^0.28.1` (`svelte-app/package.json`). |

### 2.5 Tests

| Élément | Fichier | Ce qu'il faut savoir |
| --- | --- | --- |
| Harness composant | `svelte-app/src/lib/test/mount-svelte.ts` | `mountSvelte`, `cleanupSvelte`, helpers texte/input. jsdom ne fait pas de layout : assertions structure/texte, jamais CSS. |
| Harness stores | `svelte-app/src/lib/stores/__tests__/harness/` | `stub-pb.ts` (`FakePocketBase`, `currentFakePb`), `wait-for-tick`, `wait-for-condition`, `reset`, `fixtures`, `seed-dexie`. |
| Fixtures recettes | `harness/fixtures.ts` | `makeRecipeIndexEntry`, `makeRecipeRecord` ; si un type change (ce n'est pas prévu), les mettre à jour. Pour les avis, ajouter des fixtures locales au test, pas au harness partagé si elles ne servent qu'à cette feature. |
| Test helper JSVM | `svelte-app/src/lib/db-sync/__tests__/materiel-delete-guard.test.ts` | Importe le module réel `pocketbase/pb_hooks/lib/materiel-delete-guard.js`. C'est le prior art du seam « domaine pur partagé hook/test ». |
| Probe hook | `scripts_dev/probe-t19-materiel-delete.ts` | Probe d'intégration réel : crée les données, exerce le hook, vérifie les effets, nettoie. Prior art pour l'agrégat et la garde d'édition. |
| Parcours UI | `EventEditPage.journey.test.ts` | Pattern de test journey (mocks hoistés, `mountSvelte`, `flushSync`, `waitForCondition`). |
| ADR 0004 | `docs/adr/0004-component-tests.md` | Tout composant d'écriture ou d'état dérivé à conséquence doit avoir un test composant. |
| Commandes | — | Depuis `svelte-app/` : `bun run test`, `bun run check`. Depuis la racine : `bun run check`, `bun run check:app`, `bun run check:cycles` (seulement si la topologie change). Logs dans `/tmp/agents/`. |

## 3. Décisions déjà prises

Elles sont dans la spec ; ce rappel sert à éviter les ré-investigations.

- **Avis unique** `(recipe, createdBy)` : pas de fil de commentaires, pas de
  doublons, pas de seconde collection de notes.
- **`recipe_stats` séparé** : pas de champ d'agrégat sur `recipes`, pas de bump
  de `recipes.updated`, pas de realtime recette à chaque note.
- **Lecture à la demande** : pas de collection dans le registre de sync, pas de
  table Dexie, pas de tombstone, pas de realtime. Les stats sont un store
  mémoire singleton partagé pour la durée de l'onglet ; les avis sont un cache
  par recette avec TTL.
- **Pouce up différé** : pas de `likedBy` en V1. Le modèle l'accueillera par
  migration additive.
- **Digest quotidien opt-in** par auteur, curseur
  `users.recipeReviewsNotifiedAt`.
- **Brouillons** : avis réservés aux connectés ; stats publiques (nombres).
- **Texte brut**, pas de markdown.
- **Avis par recette**, pas d'agrégation à la racine `rootRecipeId`.
- **Co-auteurs non notifiés** en V1.
- **Aucun import** : les collections sont générées par les utilisateurs.

## 4. Schéma et migration — détails concrets

### 4.1 `recipe_reviews`

Champs :

- `recipe` : `RelationField`, `collectionId: recipes.id`, `maxSelect: 1`,
  `minSelect: 1`, `required: true`, `cascadeDelete: true`.
- `createdBy` : `RelationField`, `collectionId: "_pb_users_auth_"`,
  `maxSelect: 1`, `minSelect: 1`, `required: true`, `cascadeDelete: false`.
- `authorName` : `TextField`, `max: 255`, pas requis (posé serveur).
- `rating` : `NumberField`, `min: 0`, `max: 5`, `onlyInt: true`.
- `comment` : `TextField`, `max: 2000` (le défaut PB est 5000 quand `max: 0` ;
  le poser explicitement).
- `created` / `updated` : autodates.

Index :

```sql
CREATE UNIQUE INDEX idx_recipe_reviews_recipe_createdBy
  ON recipe_reviews (recipe, createdBy);
CREATE INDEX idx_recipe_reviews_recipe_created
  ON recipe_reviews (recipe, created);
CREATE INDEX idx_recipe_reviews_created
  ON recipe_reviews (created);
```

Règles :

- `listRule` / `viewRule` :
  `@request.auth.id != "" || recipe.draft != true`.
  La traversée de relation est déjà utilisée par les règles existantes
  (`eventId.createdBy`, `eventId.teams.members`). À prouver par probe si un
  doute subsiste sur `draft`.
- `createRule` :
  `@request.auth.id != "" && @request.body.createdBy = @request.auth.id && (@request.body.rating > 0 || @request.body.comment != "")`.
- `updateRule` : `@request.auth.id != "" && createdBy = @request.auth.id`.
- `deleteRule` :
  `@request.auth.id != "" && (createdBy = @request.auth.id || recipe.createdBy = @request.auth.id)`.

### 4.2 `recipe_stats`

Champs :

- `recipe` : relation mono → `recipes`, requis, unique, `cascadeDelete: true`.
- `ratingSum` : `NumberField`, `min: 0`, `onlyInt: true`.
- `ratingCount` : `NumberField`, `min: 0`, `onlyInt: true`.
- `reviewCount` : `NumberField`, `min: 0`, `onlyInt: true`.
- `created` / `updated` : autodates.

Index unique sur `recipe`. Règles : `listRule`/`viewRule` vides (public) ;
`createRule`/`updateRule`/`deleteRule` `null`.

La ligne est conservée à zéro quand le dernier avis disparaît. L'UI traite
`reviewCount = 0` comme « pas d'avis ». La cascade de la recette supprime la
ligne.

### 4.3 `users`

Ajouter :

- `notifyRecipeReviews` : `BoolField`, défaut `false`.
- `recipeReviewsNotifiedAt` : `DateField`, optionnel.

La collection `_pb_users_auth_` a déjà une `updateRule` self-only ; les deux
champs sont donc modifiables par l'utilisateur. Le cron les écrit avec
`$app.save`, qui contourne les règles.

### 4.4 Migration

- Une seule migration, timestamp > `1794400000` (dernier connu). Nom libre mais
  daté, par exemple `1794600000_recipe_reviews_stats.js`.
- `up` : créer les deux collections puis ajouter les champs users ; `down` :
  retirer les champs users puis supprimer les collections (ordre inverse).
- Récupérer les ids de collection par `app.findCollectionByNameOrId`, jamais en
  dur. Les nouveaux champs ont des ids explicites uniques.
- Pas de backfill : aucune donnée existante. La première ligne de stats est
  créée par le hook au premier avis.
- `bun run generate-types` après la migration.

## 5. Hooks — patterns et pièges

### 5.1 Agrégat

Sur `onRecordAfterCreateSuccess`, `onRecordAfterUpdateSuccess` et
`onRecordAfterDeleteSuccess` de `recipe_reviews` :

1. lire `recipe` depuis `e.record.getString("recipe")` ; si vide (cascade ou
   recette supprimée), sortir ;
2. charger les avis de la recette :
   `$app.findRecordsByFilter("recipe_reviews", "recipe = {:recipe}", "", 1000, 0, { recipe: recipeId })` ;
   paginer si le plafond est atteint (logguer le tronquage) ;
3. calculer `ratingSum`, `ratingCount`, `reviewCount` en JS ;
4. `findFirstRecordByFilter("recipe_stats", "recipe = {:recipe}", { recipe: recipeId })` ;
   si absent, créer un `Record` de la collection ;
5. ne sauver que si les valeurs changent ;
6. `$app.save(stats)`.

Points mesurés / à mesurer :

- Le projet utilise `$app` dans ses hooks JSVM (`tombstones.pb.js`,
  `teams-owners-guard.pb.js`) et n'appelle pas `e.next()`. Suivre ce pattern
  local. Si un probe montre que le save de stats ne participe pas à la
  transaction ou qu'un deadlock apparaît, tester `e.app` (recommandation du
  skill PB) et documenter le résultat.
- `e.record.original()` existe et est utilisé par `teams-owners-guard.pb.js`
  pour lire l'état précédent. Utile si un jour on passe à un delta.
- Le hook de delete doit tolérer une recette déjà supprimée (cascade) : ne pas
  supposer que `findRecordById("recipes", ...)` réussit.
- `findRecordsByFilter` sur une relation mono fonctionne avec
  `recipe = {:id}`. Vérifier le plafond de résultats.
- Le recalcul complet est volontaire : pas de delta, pas de double comptage.

### 5.2 Garde d'édition

`onRecordUpdateRequest` sur `recipe_reviews` :

- lire `e.record.original()` ;
- réinitialiser `createdBy`, `recipe` et `authorName` depuis l'original ;
- laisser passer `rating` et `comment`.

Cette garde défend contre un client qui déplacerait son avis ou falsifierait son
nom. Elle ne s'applique qu'aux requêtes API ; un `$app.save` serveur n'est pas
concerné (utile si les likes arrivent plus tard).

### 5.3 `authorName`

`onRecordCreate` sur `recipe_reviews` :

- lire `createdBy` ;
- `$app.findRecordById("users", createdBy)` ;
- `authorName = user.getString("name") || user.getString("email") || ""` ;
- `e.record.set("authorName", authorName)`.

Le client ne doit pas pouvoir le fournir. Les visiteurs lisent ce snapshot ; les
connectés peuvent préférer `expand.createdBy.name` et retomber sur le snapshot.

### 5.4 JSVM — contraintes du projet

- ES5 dans les `.pb.js` : `var`, `function`, pas d'arrow.
- Chaque handler est sérialisé et exécuté isolément : charger les helpers par
  `require(__hooks + "/lib/...")` **dans le handler**. Une fonction déclarée au
  top-level du fichier est indéfinie dans le handler.
- Piège JSON mesuré : un champ JSON lu par `record.get(...)` peut arriver comme
  `[]uint8` (octets), pas comme un objet JS. Pas concerné en V1 (pas de
  `likedBy`), mais à reprendre pour les likes.
- Piège texte PB : `max: 0` applique quand même une limite de 5000 caractères.
  Poser `max: 2000` pour les commentaires.
- `?=` est cassé dans ce projet : utiliser `~` pour les relations multi et `=`
  pour les relations mono, comme les règles existantes.

## 6. Client — services, stores, UI

### 6.1 Service

Créer un service dédié (par exemple `pb-reviews`) qui importe `pb` depuis
`$lib/db-sync/pb-sync` et expose :

- `listReviews(recipeId, page, perPage)` : `getList` public, filtre
  `pb.filter("recipe = {:recipe}", { recipe: recipeId })`, tri `-created`,
  `expand: "createdBy"` ;
- `getMyReview(recipeId)` : filtre `recipe = ... && createdBy = auth` ;
- `saveReview(recipeId, { rating, comment })` : update si un avis existe,
  create sinon ; sur `validation_not_unique`, retenter en update ;
- `deleteReview(reviewId)` ;
- `listStats()` / `getStats(recipeId)`.

Règles du projet :

- `pb.filter('champ = {:val}', { val })`, jamais `Query.equal` ni concaténation.
- `id`, `created`, `updated` (pas `$id`, `$createdAt`).
- Pas d'écriture Dexie, pas de `createSyncCollection`.

### 6.2 Store de stats

- Fichier `.svelte.ts` (runes), singleton exporté en bas de module.
- `SvelteMap<string, RecipeStats>` pour la réactivité, comme `RecipesStore`
  (`#recipesIndex`).
- API : `ensureLoaded()`, `get(recipeId)`, `refresh(recipeId)`, éventuellement
  `prefetch()`.
- Chargé une fois par onglet, TTL court. Public : pas de reset au logout.
- `refresh(recipeId)` après une écriture d'avis ; sinon la carte et la fiche
  restent sur l'ancienne moyenne.
- Aucun `$effect` qui écrit dans Dexie ou déclenche un fetch en boucle.
- Ne pas précharger au boot si le coût du premier rendu est acceptable ; un
  `ensureLoaded()` au montage de la liste et de la fiche suffit.

### 6.3 Store d'avis

- Cache par `recipeId` avec TTL court ; la fiche ouvre la recette courante.
- `load(recipeId)`, `save`, `remove`, `clearIdentity`.
- La liste publique peut survivre à un logout ; l'état « mon avis » est
  recalculé au changement d'identité (`globalState.userId`).
- Pagination : première page + « Voir plus ». Garder le `totalItems` de PB pour
  le libellé « N avis ».

### 6.4 UI

- **Fiche recette** : section après le contenu principal, avant les
  alternatives ; `print:hidden`.
- **En-tête de section** : moyenne à une décimale + `ratingCount` ; nombre
  d'avis via `reviewCount` ou le total PB. Si `ratingCount = 0`, pas de moyenne.
- **Formulaire** : étoiles 1–5, textarea `maxlength=2000`, submit désactivé si
  note et commentaire vides, prérempli si « mon avis » existe, suppression avec
  confirmation. `allowWrite()` en tête du handler.
- **Visiteur** : liste + CTA « Se connecter pour laisser un avis » →
  `globalState.openAuthModal()`. Après login, recharger « mon avis ».
- **Liste** : avis personnel épinglé, puis les autres par `created` décroissant.
  Texte brut, retours à la ligne préservés (`white-space: pre-line`), pas de
  `{@html}`.
- **Cartes recette** : badge compact alimenté par le store de stats ; rien si
  `ratingCount = 0`. La page liste appelle `ensureLoaded()`.
- **Mon compte** : carte « Notifications », toggle avec sauvegarde immédiate,
  toast, rollback en cas d'échec. Au changement, remettre
  `recipeReviewsNotifiedAt` à maintenant.

### 6.5 Pièges Svelte

- `$props()`, `$derived()`, `$state()` ; pas de `export let`.
- Une valeur `$state` relue tard doit passer par `$derived`.
- `@lucide/svelte`, jamais `lucide-svelte`.
- Pas de sync/écriture Dexie depuis un `$effect` qui lit ces données ;
  `onMount`, handler ou orchestrateur.
- `bun check` depuis `svelte-app/` exécute le script local (svelte-check + tsc) ;
  depuis la racine, `bun run check` est TS seul ; le gate complet est
  `bun run check:app`.
- Formatter : `bun fmt <fichiers du diff>` (bun natif ; prettier désinstallé).

## 7. Tests — harnais, seams, prior art

La spec détaille les seams ; voici les points d'ancrage concrets.

- **Domaine pur** : créer un ou deux modules dans `pb_hooks/lib/` (par exemple
  `review-stats.js`, `review-digest.js`) exportés en CommonJS, sans état
  mutable. Le test Vitest les importe directement, comme
  `materiel-delete-guard.test.ts`.
- **Probe de hooks** : créer un probe dédié (nom libre) sur le modèle de
  `probe-t19-materiel-delete.ts` : superuser, données de test, création /
  update / delete d'avis, vérification des stats, cascade recette, garde
  d'édition, nettoyage. Il prouve le comportement réel, pas seulement la
  décision pure.
- **Stores** : tester le store de stats et le store d'avis avec un faux client
  PB ; vérifier qu'aucune table Dexie n'est utilisée (`db.tables` inchangées,
  pas de `db.recipeReviews`).
- **Composants** : formulaire d'avis, liste, badge de note, toggle de
  notifications. Utiliser `mountSvelte` et les fixtures locales. Les assertions
  portent sur le texte, les `disabled`, les appels au service mocké — pas sur
  le CSS.
- **Digest** : tester la sélection (curseur, self, préférence), le groupement
  par recette, le sujet singulier/pluriel, l'extrait tronqué, l'échappement HTML
  et les liens. Le handler cron reste mince.
- **Click-through** : visiteur, deux utilisateurs, auteur de recette. Vérifier
  la lecture publique, le CTA de connexion, la création/édition/suppression,
  la modération par l'auteur, le toggle de notification, le mobile et
  l'impression. Le cron reste désactivé en dev.
- **Logs** : `mkdir -p /tmp/agents` puis
  `cd svelte-app && bun run test > /tmp/agents/tests-reviews.log 2>&1` ; si la
  redirection est refusée, `bun run test 2>&1 | tee /tmp/agents/tests-reviews.log | tail -n 30`.
  Lire ensuite par `grep`/`tail`.

## 8. Ordre d'implémentation suggéré

1. **Schéma** : migration `recipe_reviews` + `recipe_stats` + champs users ;
   `bun run generate-types` ; mise à jour de `docs/pocketbase_collections.md`
   et de la liste `cleanup-pb`.
2. **Domaine pur** : calcul des stats, sélection/groupement du digest, builder
   d'email. Tests unitaires avant les hooks.
3. **Hooks** : agrégat, garde d'édition, `authorName`. Probe d'intégration.
4. **Service + stores** : `pb-reviews`, store de stats, store d'avis. Tests
   avec faux client PB.
5. **UI** : fiche recette, cartes, page compte. Tests composants.
6. **Digest** : cron, template, flag d'environnement, tests purs + probe mince.
7. **Click-through** et reversement documentaire : ADR 0012, `CONTEXT.md`,
   `docs/svelte-app.md`, `scripts_dev/doc_migrationPb.md`.

Le seul nouveau seam de domaine est le calcul des stats et du digest ; les
seams service/store et UI suivent les patterns existants. Écrire les tests du
module pur d'abord.

## 9. Points à vérifier par probe

Ces points n'ont pas été exécutés ; ils sont les seuls à prouver avant de
considérer l'implémentation terminée.

1. **`onRecordUpdateRequest` en JSVM** : signature, accès à
   `e.record.original()`, possibilité de réinitialiser un champ avant le save.
   Fallback : `onRecordUpdate` model hook si le request hook ne se comporte pas
   comme attendu.
2. **Transaction du hook d'agrégat** : `$app.save(stats)` dans un
   `AfterCreateSuccess` participe-t-il bien à la transaction ? Pas de deadlock ?
   Si problème, tester `e.app` (skill PB) et documenter.
3. **Cascade** : supprimer une recette supprime bien les avis et les stats ;
   les hooks de delete d'avis sont-ils appelés ? Le hook doit tolérer une
   recette absente.
4. **Règle `recipe.draft`** : la traversée de relation fonctionne-t-elle dans
   `listRule`/`viewRule` ? Sinon, retirer la clause brouillon ou passer par un
   hook/une route.
5. **`expand=createdBy` anonyme** : PB omet-il silencieusement l'expand ou
   renvoie-t-il une erreur ? Le fallback `authorName` doit couvrir les deux.
6. **Fraîcheur du record auth** : après `pb.collection("users").update`, le
   `pb.authStore.record` contient-il les nouveaux champs ? Sinon, `authRefresh`
   ou état local.
7. **Filtre relation** : `findRecordsByFilter("recipe_reviews", "recipe = {:id}")`
   et `findFirstRecordByFilter("recipe_stats", ...)` fonctionnent-ils avec les
   ids PB ? Vérifier le plafond de résultats.
8. **Index unique** : que renvoie un create en doublon ? Le service doit
   retenter en update sur `validation_not_unique`.
9. **Store de stats et liste** : la carte se met-elle à jour quand le store
   charge après le premier rendu ? Vérifier la réactivité `SvelteMap`.
10. **Cron** : le flag d'environnement empêche-t-il bien l'envoi en dev ?
    `mailer.getSenderAddress` lève-t-il l'erreur attendue si SMTP absent ?
11. **Texte 2000** : PB rejette-t-il proprement un commentaire trop long, et
    l'UI affiche-t-elle l'erreur ?
12. **Cleanup** : `cleanup-pb --target=all` supprime avis et stats avant
    users/recipes, sans blocage de relation.

## 10. Ce qu'il ne faut pas faire

- **Ne pas** ajouter `recipe_reviews` ou `recipe_stats` à
  `EXPECTED_COLLECTIONS`, ni créer une table Dexie, ni un participant au
  registre, ni une tombstone, ni un mapping `deletions-channel`.
- **Ne pas** ajouter `ratingSum`/`ratingCount` à `recipes` : la spec a acté
  `recipe_stats`. Ne pas bumper `recipes.updated` pour une note.
- **Ne pas** éditer `pb-generated.ts` à la main ; régénérer.
- **Ne pas** utiliser `?=` dans les règles ; utiliser `~`/`=` comme les
  migrations existantes.
- **Ne pas** réactiver la collection `notifications` : elle est morte à
  l'exécution.
- **Ne pas** utiliser `lucide-svelte`, `export let`, `$id`, `$createdAt`,
  `Query.equal`.
- **Ne pas** écrire de sync/Dexie depuis un `$effect` qui lit ces données.
- **Ne pas** ajouter de commentaire Markdown/HTML : texte brut.
- **Ne pas** notifier les co-auteurs, agréger les variantes à la racine, ou
  ajouter les likes dans ce lot : hors périmètre.
- **Ne pas** toucher aux fichiers WIP tiers ni committer/pusher sans demande.
- **Ne pas** mettre de chemins de fichiers ni de snippets dans `spec.md` : les
  détails de code vivent ici.

## 11. Docs et skills utiles

- `CONTEXT.md` — glossaire (ajouter Avis, Note, Agrégat de notes).
- `docs/svelte-app.md` — stack, stores, canons de vérification.
- `docs/pocketbase_collections.md` — schéma, règles, hooks, checklist.
- `docs/adr/0004-component-tests.md` — tests composants.
- `docs/adr/0010-weak-references-and-relations.md` — relation vs snapshot.
- `svelte-app/src/lib/db-sync/README.md` — invariant d'identité du cache
  (pour expliquer pourquoi la feature n'y entre pas).
- `scripts_dev/doc_migrationPb.md` — pipeline et contrat de migrabilité.
- Skills : `pocketbase-best-practices` (backend, cron, transactions, JSVM),
  `svelte5-best-practices` (UI), `form-patterns` (DaisyUI),
  `browser-clickthrough` (recette), `implement`/`tdd` selon le mode de travail.

## 12. Commandes d'investigation rapides

```bash
# Où sont les points d'accroche recette
rg -n "getRecipeByUuid|parseRecipeToIndexEntry|RecipeIndexEntry" svelte-app/src

# Auth, CTA, garde d'écriture, toasts
rg -n "openAuthModal|isAuthenticated|allowWrite|toastService.track" svelte-app/src

# Hooks, cron, email
rg -n "onRecordAfterCreateSuccess|onRecordUpdateRequest|original\(\)|cronAdd|sendEmail|escapeHtml|ENKA_BASE_URL" pocketbase

# Pipeline et collections
rg -n "DYNAMIC_COLLECTIONS|COLLECTIONS =|RELATION_FIELDS" scripts_dev
rg -n "EXPECTED_COLLECTIONS|EXPECTED_PARTICIPANTS" svelte-app/src/lib/db-sync/__tests__

# Types et génération
rg -n "generate-types|pocketbase-typegen" svelte-app/package.json
```

Si une de ces commandes renvoie un résultat inattendu, vérifier d'abord que le
HEAD n'a pas bougé et que le worktree ne contient pas de WIP tiers.
