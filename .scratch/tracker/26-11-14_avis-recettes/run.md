# Run — Avis et notes sur les recettes

> **Profil** : `delegated` · **Base du run** : `3f5f37dc` · **HEAD après 08** : `8fa5c676` · **HEAD après 09** : `775a0836` · **Branche** : `mig/pocketbase` · **Date** : 14-11-2026
> **Sources** : `spec.md` (`Status: ready-for-agent`), `implementation-notes.md` (écrit à `1e362b16`), `issues/01…09`.
> **Périmètre** : rapport de run — mémoire des faits, pièges et décisions. Chaque ticket porte son propre périmètre d'écriture.
> **État à la clôture de 08** : arbre propre, index vide, aucun WIP tiers, aucun claim. PocketBase **arrêté** ; l'instance jetable du probe 08 (8091) a été arrêtée et sa copie purgée. Le critère impression du ticket 05 reste `[!]` (passe humaine, ticket 09).
> **État à la clôture de 09** : docs durables livrées, click-through agent exécuté (Chromium), base dev restaurée à son état initial, arbre propre après le commit tracker. PocketBase relancé pour la passe puis **arrêté** (l'app dev 5173, déjà en marche avant la passe, est laissée telle quelle).

## 1. État du monde (vérifié)

- HEAD `8fa5c676` (`chore(tracker): close 08 daily digest`) ; arbre propre, index vide, `.scratch/wip/` vide.
- Les 9 tickets et ce rapport sont **suivis** depuis le seed `d2328247` ; les tickets 01 à 08 sont clos.
- **Canon de vérification** (une exécution par question) :

| Commande | Log | Verdict |
| --- | --- | --- |
| `cd svelte-app && bun run test` | `/tmp/agents/tests-reviews-canon.log` | exit 0 — **196 fichiers / 1519 tests verts**, 122,99 s |
| `cd svelte-app && bun run check` | `/tmp/agents/check-reviews-canon.log` | exit 0 — **223 fichiers, 0 erreur, 0 warning** (`svelte-check-native` + `tsc`) |
| `cd svelte-app && bun run test` (final) | `/tmp/agents/tests-reviews-full-head.log` | exit 0 — **208 fichiers / 1632 tests verts**, 100,72 s (HEAD `8fa5c676`) |
| `cd svelte-app && bun run check` (final) | `/tmp/agents/check-reviews-t08-t1.log` | exit 0 — **228 fichiers, 0 erreur, 0 warning** |
| `bun run check` (racine) | `/tmp/agents/check-reviews-root-after-stub-fix.log` | exit 0 — filet TS vert après l'annotation du stub |

- **Canon final mesuré** : 208 fichiers / 1632 tests, check complet 228/0/0, check racine vert. Le ticket 09 ne touche que des docs : pas de nouveau run complet nécessaire, le portail final fait foi.

- **PocketBase** : binaire `0.41.1` ; `pocketbase/pb_data/data.db` présent ; le serveur **est arrêté** depuis le ticket 01 (instance 8090 stoppée pour appliquer la migration). Relancer `bun run dev:pb` avant toute passe runtime.
- **SDK** : `pocketbase@0.28.1` (`svelte-app/package.json`).
- **Migration la plus récente** : `1794600000_recipe_reviews_stats.js` (appliquée, puis testée en `down`/`up`).
- **Application d'une migration** : PocketBase applique les migrations en attente au démarrage ; à froid, `./pocketbase/pocketbase migrate up` les applique aussi. Un serveur déjà lancé ne recharge ni le schéma ni les hooks à chaud.
- **Génération de types** : `cd svelte-app && bun run generate-types` (`pocketbase-typegen --db ../pocketbase/pb_data/data.db`) lit la base directement ; si elle est verrouillée, arrêter PB d'abord.

## 2. Tickets

| # | Titre | Blocked by | État |
| --- | --- | --- | --- |
| 01 | Schéma, migration et pipeline | none | livré — `6e66942a` |
| 02 | Domaine pur : agrégat et digest | none | livré — `f0cb4012` |
| 03 | Hooks : authorName, garde d'édition, agrégat | 01, 02 | livré — `8be14ca4` |
| 04 | Service `pb-reviews` et stores mémoire | 01 | livré — `c89e1460…7a4962a0` |
| 05 | Fiche recette : section « Avis et notes » | 04 | livré — `855760f7…0d2e8fd1` |
| 06 | Badge de note sur les cartes recette | 04 | livré — `b8a24722…c54cfe38` |
| 07 | Mon compte : préférence de résumé quotidien | 01 | livré — `8e87882e…b112b02b` |
| 08 | Résumé quotidien par email | 01, 02 | livré — `dbc2158b…5431a366` |
| 09 | Documentation durable et passe click-through | 01–08 | livré — `cd68fc36…afae2a74` + tracker |

## 3. Faits localisés au HEAD

Tous les symboles et fichiers cités par les notes existent et jouent le rôle annoncé. Les faits qui suivent sont ancrés par symbole ou chemin, jamais par numéro de ligne.

### UI recette

| Fait | Ancre | Étiquette |
| --- | --- | --- |
| `/recipe/:uuid` est une route publique sans guard | `svelte-app/src/lib/router/routes.ts` | mesuré |
| Point d'insertion de la section : après la carte principale, avant `RecipeAlternatives` | `RecipeDetailPage.svelte` (`<!-- Préparations alternatives -->`, `<RecipeAlternatives>`) | mesuré |
| `getRecipeByUuid` lit le bridge d'abord ; le fallback remote n'existe que si `globalState.userId` | `RecipesStore.svelte.ts::getRecipeByUuid` | mesuré |
| Le store recettes est public (`scope: "public"`), jamais purgé ; full de session au boot via l'orchestrateur (`startSession` → `syncInitial`) | `RecipesStore.svelte.ts` (constructeur), `session-orchestrator.ts::startSession`, `docs/flux-session.md` § Boot visiteur | mesuré |
| `RecipeCard` consomme `RecipeIndexEntry` et possède une zone badges (`<!-- Badges -->`) | `components/recipes/RecipeCard.svelte` | mesuré |
| `RecipeCard` n'est utilisé que par `RecipesListPage` (le poster a son propre composant) | `routes/RecipesListPage.svelte`, `components/eventPoster/RecipeCard.svelte` | mesuré |
| `RecipesListPage` expose `allRecipes`, `visibleRecipes` (`filterRecipesForViewer`), `sortedRecipes` et un `onMount` | `routes/RecipesListPage.svelte` | mesuré |
| `recipes.updated` pilote le tri « dernières recettes » ; ne pas le bumper pour une note | `components/dashboard/LatestRecipesCard.svelte::myLatestRecipes` | mesuré |

### Auth, compte et écriture

| Fait | Ancre | Étiquette |
| --- | --- | --- |
| Modale de connexion publique | `GlobalState.svelte.ts::openAuthModal({ showLogin?, prefillEmail?, expired? })` | mesuré |
| `userId` / `isAuthenticated` sont dérivés de `#user` | `GlobalState.svelte.ts` (getters) | mesuré |
| Garde d'écriture unique, message « Connexion requise pour enregistrer » | `utils/write-guard.svelte.ts::allowWrite` / `OFFLINE_WRITE_MESSAGE` | mesuré |
| `PBAuthUser` n'expose que `id`, `name`, `email`, `emailVerification` ; `normalizeUser` jette les autres champs | `services/pb-auth.ts::PBAuthUser` / `normalizeUser` | mesuré |
| Après `pb.collection("users").update`, le SDK 0.28.1 réécrit `authStore.record` et déclenche `save` si le record mis à jour est celui de la session | source SDK `pocketbase/dist/pocketbase.es.mjs` (`RecordService.update`) | doc (source SDK) ; preuve runtime à 07 si souhaitée |
| `users.updateRule = id = @request.auth.id` ; `viewRule = @request.auth.id != ""` | `1791277647_collections_snapshot.js` | mesuré |

### Sync, schéma et pipeline

| Fait | Ancre | Étiquette |
| --- | --- | --- |
| Client PB unique exporté par le barrel sync | `db-sync/pb-sync.ts` (`export { pb }`) | mesuré |
| Le test d'architecture attend 13 collections + 2 participants hors collection ; il ne faut pas y ajouter les avis | `db-sync/__tests__/architecture.test.ts::EXPECTED_COLLECTIONS` / `EXPECTED_PARTICIPANTS` | mesuré |
| Dexie est en version 12 ; aucune table à ajouter | `db-sync/aw-db.ts` (`this.version(12)`) | mesuré |
| `DYNAMIC_COLLECTIONS` est une liste en dur, ordre référençant → référencé ; `users` y précède `recipes` | `scripts_dev/cleanup-pb.ts` | mesuré |
| `validate-migration` itère seulement sa liste `COLLECTIONS` ; une collection hors liste est ignorée (pas de contrôle d'exhaustivité) | `scripts_dev/validate-migration.ts::COLLECTIONS` | mesuré |
| Patrons de migration : collection complète (`new Collection`), champs (`fields.add`), index (`collection.indexes = next`) | `1793600000_deletions_collection.js`, `1791278601_teams_fields.js`, `1791333000_query_indexes.js` | mesuré |
| `recipes.draft` est un booléen ; id de collection `pbc_842702175` | snapshot `1791277647_collections_snapshot.js`, `pb-generated.ts` | mesuré |
| À la base `3f5f37dc`, `recipe_reviews` et `recipe_stats` étaient absentes de `pb-generated.ts` ; présentes depuis le ticket 01 (`9a10b487`) | `svelte-app/src/lib/types/pb-generated.ts` | mesuré |

### Hooks, email, probes et harnais

| Fait | Ancre | Étiquette |
| --- | --- | --- |
| Cron enregistré au top-level ; helpers chargés par `require(__hooks + "/lib/…")` **dans** le handler | `tombstones.pb.js::cronAdd("purge_deletions", …)` | mesuré |
| `teams-owners-guard` lit `e.record.original()` et appelle `e.next()` ; `materiel-delete-guard` fait `$app.save` puis `e.next()` ; `teams-resync-events` (AfterUpdateSuccess) appelle `e.next()` | hooks cités | mesuré |
| Les 12 handlers `onRecordAfterDeleteSuccess` de `tombstones.pb.js` appellent désormais `e.next()` (corrigé au close, voir § 10) | `tombstones.pb.js` | mesuré |
| `mailer.getSenderAddress` lève une `InternalServerError` hors du `try` de `sendEmail` ; une erreur SMTP d'envoi retourne `{ ok: false }` | `pb_hooks/lib/mailer.js` | mesuré |
| `email-templates.js` exporte `buildInvitationEmail`, `buildTeamInvitationEmail`, `escapeHtml` — **pas** `getBaseUrl` | `pb_hooks/lib/email-templates.js` (`module.exports`) | mesuré |
| Le probe T19 refuse explicitement le port 8090 et exige une URL jetable | `scripts_dev/probe-t19-materiel-delete.ts` | mesuré |
| Le test du helper importe le module JS réel par `require()` | `db-sync/__tests__/materiel-delete-guard.test.ts` | mesuré |
| Médias de test : `stub-pb.ts` (getFullList/getList/getOne/create/update/delete/subscribe), `wait-for-condition.ts`, `fixtures.ts` (`makeRecipeRecord`, `makeRecipeIndexEntry`) | `stores/__tests__/harness/` | mesuré |
| Le stub **n'implémente pas** `getFirstListItem`, ignore `expand`, ne simule pas les règles API et n'applique les uniques que par `defineUniqueIndexes` | `stores/__tests__/harness/stub-pb.ts` (en-tête et API de collection) | mesuré |
| L'`authStore` du stub est un objet minimal (`token`, `record`, `isValid`), sans `onChange` | `stores/__tests__/harness/stub-pb.ts` | mesuré |

## 4. Corrections des notes (faits périmés ou faux)

| Dans les notes | Réalité au HEAD |
| --- | --- |
| ADR « 0012 » pour la feature | **0012 est pris** (`docs/adr/0012-teams-sync-participant.md`) ; le prochain libre est **0013** (aucun fichier `0013*`). Le ticket 09 est déjà corrigé. |
| `docs/adr/0004-component-tests.md` | Le fichier réel est `docs/adr/0004-component-tests-ui-contracts.md` (trois occurrences dans les notes). |
| « Le projet n'appelle pas `e.next()` ; suivre ce pattern local » | **Faux** : `teams-owners-guard`, `materiel-delete-guard` et `teams-resync-events` appellent `e.next()`. Les handlers `AfterDeleteSuccess` de `tombstones.pb.js` l'omettaient ; corrigé au close. Le skill impose `e.next()` dans les hooks chaînables, y compris `AfterCreateSuccess`/`AfterUpdateSuccess` ; l'appeler même sur une sortie anticipée. |
| `getBaseUrl` utilisable depuis `email-templates.js` | `getBaseUrl` est **interne** et n'est pas exporté. |
| `UserPage` : nom L108-151, mot de passe L153-198, conteneur L200 | Sections déplacées : nom = bloc `<!-- Section 1 : Nom d'utilisateur -->`, mot de passe = `<!-- Section 2 : Mot de passe -->`, fermeture du conteneur après la section 2. Ancrer par ces symboles. |
| `GlobalState.openAuthModal` L820-855 | La méthode commence à L844 (fin de bloc inchangée). |
| `RecipeCard` badges L110-143 | Zone `<!-- Badges -->` (environ L112-144). |
| `RecipesListPage` tri L176-195 | Bloc `sortedRecipes` (environ L177-197). |
| `LatestRecipesCard` L12-20 | Bloc `myLatestRecipes` (environ L12-26). |
| Ticket 03 : `bun run dev:pb` puis probe | Le probe modèle refuse le port 8090 ; utiliser une copie jetable de `pb_data` sur un autre port (procédure en tête de `probe-t19-materiel-delete.ts`). |

Les autres ancres numériques vérifiées sont restées stables (`RecipeDetailPage` fin de carte/`RecipeAlternatives`, `RecipesStore::getRecipeByUuid` et `#recipesIndex`, `architecture.test.ts`, `tombstones.pb.js`, `mailer.js`, `email-templates.js`), mais elles doivent aussi être converties en ancres symboliques à l'implémentation.

## 5. Vérifications empiriques

| Commande | Constat | Verdict |
| --- | --- | --- |
| `git --no-pager log -1 --format=%H%n%s` | `3f5f37dc…` + `chore(tracker): draft recipe reviews spec` | conforme à la base du run |
| `git --no-optional-locks status --short` ; `git diff --cached --name-status` ; `ls -la .scratch/wip` | seul `?? …/issues/` ; index vide ; WIP vide | aucun WIP tiers |
| `./pocketbase/pocketbase --version` | `pocketbase version 0.41.1` | conforme |
| `ss -ltnp \| grep 8090` ; `curl … /api/health` | `LISTEN 127.0.0.1:8090` (pid 71888) ; HTTP 200 | PB déjà en marche |
| `ls pocketbase/pb_migrations \| grep 17946` | aucun résultat | `1794600000` libre |
| `cd svelte-app && bun run test` | 196 fichiers / 1519 tests verts, 122,99 s | canon vert |
| `cd svelte-app && bun run check` | 223 fichiers, 0 erreur, 0 warning | canon vert |

Les `FAIL`/`failed` présents dans le log de tests sont des sorties `stdout` de scénarios d'échec intentionnels (batchs, offline, erreurs de sync), pas des tests rouges.

## 6. Les 12 points « à vérifier par probe »

| # | Point | Classement au HEAD |
| --- | --- | --- |
| 1 | `onRecordUpdateRequest` : signature, `e.record.original()`, réinitialisation avant save | **mesuré** : types `onRecordUpdateRequest` et `original(): Record` présents dans `pb_data/types.d.ts` ; usage d'`original()` mesuré en hook modèle (`teams-owners-guard`). Comportement exact en hook de requête **à prouver au ticket 03** ; fallback `onRecordUpdate` (model hook) documenté par le skill. |
| 2 | Transaction de l'agrégat : `$app.save(stats)` dans un `AfterCreateSuccess` | **doc** : le skill impose `e.app` (app transactionnelle) dans un hook et signale le deadlock d'un `$app` parent ; `RecordEvent.app` existe dans les types. **À prouver au ticket 03** : commencer par `e.app`, mesurer la participation à la transaction et l'absence de deadlock. |
| 3 | Cascade recette → avis + stats ; hooks de delete appelés ; recette absente tolérée | **doc** : `cascadeDelete: true` est le mécanisme déclaré ; PB refuse un delete référencé sans cascade (ADR 0010). **À prouver au ticket 03** : les hooks de delete d'avis sont-ils appelés pendant la cascade, et le handler tolère-t-il une recette absente. |
| 4 | Règle `recipe.draft` en `listRule`/`viewRule` | **mesuré** : la traversée de relation mono est déjà utilisée (`eventId.createdBy`, `eventId.teams.members`) et `draft` est un booléen de `recipes`. **À prouver au ticket 01/03** par l'API pour la forme exacte `recipe.draft != true`. |
| 5 | `expand=createdBy` anonyme : omission ou erreur | **mesuré** : `users.viewRule` exige une session, donc un visiteur ne peut pas expandre `createdBy`. **doc/inféré** : PB omet l'expand inaccessible plutôt que d'échouer ; le fallback `authorName` couvre les deux. **À prouver au ticket 03/05** si l'on veut une preuve runtime. |
| 6 | Fraîcheur de `pb.authStore.record` après `users.update` | **doc** : le SDK 0.28.1 fusionne la réponse dans `authStore.record` et appelle `authStore.save` quand le record est celui de la session (source SDK). **À prouver au ticket 07** si l'on veut une preuve runtime ; `authRefresh` n'est pas nécessaire a priori. |
| 7 | Filtres relation : `findRecordsByFilter("recipe_reviews", "recipe = {:id}")`, `findFirstRecordByFilter("recipe_stats", …)` | **mesuré** : usage existant de filtres relation mono (`storeIn = {:materielId}`) et de `findFirstRecordByFilter` dans les hooks. Plafond et pagination **à prouver au ticket 03**. |
| 8 | Index unique : réponse d'un create en doublon | **doc** : PB répond `400 validation_not_unique` sur un champ ; le stub épingle la forme « dernière colonne du groupe » pour les index déclarés. **À prouver au ticket 03/04** pour la forme exacte de l'index composite `(recipe, createdBy)`. |
| 9 | Store de stats et liste : mise à jour après chargement tardif | **mesuré** au ticket 06 : `RecipeCard.test.ts` monte la carte avant `ensureLoaded()`, le badge apparaît sans remontage puis suit `refresh` (`SvelteMap` + `$derived`, patron de `RecipesStore`). |
| 10 | Cron : flag d'environnement, erreur de sender | **mesuré au ticket 08** : `review_digest` visible par `GET /api/crons` (`0 7 * * *`) ; sans `ENKA_REVIEW_DIGEST_ENABLED=1`, le déclenchement réel du cron ne fait rien (curseur intact, aucun log) ; avec le flag et un sender vidé, le runner s'exécute et l'exception de `getSenderAddress` laisse le curseur intact. |
| 11 | Texte 2000 : rejet serveur et feedback UI | **mesuré** : `types.d.ts` documente `max: 0` → limite par défaut de 5000, d'où le `max: 2000` explicite. **doc** : PB rejette au-delà de `max`. **À prouver au ticket 03/05** pour le 400 réel et l'affichage de l'erreur. |
| 12 | Cleanup : avis et stats supprimés avant users/recipes | **mesuré** : `DYNAMIC_COLLECTIONS` itère dans l'ordre de la liste, référençants d'abord. **À prouver au ticket 01** par `--dry-run` puis un reset réel. |

## 7. Pièges

- **JSVM** : ES5 (`var`, `function`, pas d'arrow), handler sérialisé isolément → `require(__hooks + "/lib/…")` **dans** le handler. Un champ JSON lu par `record.get()` peut arriver en `[]uint8` (mesuré sur `materiel-delete-guard`) ; non concerné en V1, à reprendre pour les likes.
- **Chaîne de hooks** : `e.next()` est requis dans les hooks chaînables (`onRecordCreate`, `onRecordUpdateRequest`, `onRecordAfterCreateSuccess`, `onRecordAfterUpdateSuccess`, `onRecordAfterDeleteSuccess`), y compris sur une sortie anticipée. La consigne des notes « ne pas appeler `e.next()` » est fausse et casserait la création/l'édition.
- **Transaction** : dans un hook exécuté dans la transaction du save, écrire avec `e.app` (transactionnel), pas avec `$app` (risque de deadlock). `$app.save`/`$app.delete` existent dans les hooks *before* du projet, mais l'agrégat en `AfterSuccess` est précisément le cas signalé par le skill.
- **Opérateurs** : `?=` est cassé dans ce projet ; utiliser `=` pour les relations mono et `~` pour les multi, comme les règles existantes.
- **Textes** : `max: 0` applique 5000 par défaut ; poser `comment.max = 2000` explicitement.
- **ADR** : le numéro 0012 est pris ; écrire `docs/adr/0013-recipe-reviews.md`.
- **Dérive des lignes** : plusieurs références des notes ont bougé (`UserPage`, `GlobalState.openAuthModal`, zones de badges/tri). Ancrer par symbole à l'implémentation.
- **`getBaseUrl`** : non exporté au HEAD initial ; exporté par `email-templates.js` au ticket 08 (une ligne, aucun changement de comportement), avec un repli prod toujours bruyant. Le runner reçoit `baseUrl` explicitement.
- **Probe** : le probe T19 refuse le port 8090 ; toute sonde d'intégration doit tourner sur une copie jetable de `pb_data` (autre port). `.env.local` existe et fournit les comptes superuser/user.
- **Harnais de test** : le stub n'a pas `getFirstListItem` (utiliser `getList(1, 1, { filter })` ou l'étendre), ignore `expand` (ne pas asserter les records expandus), ne simule pas les règles API (l'écriture refusée dans `recipe_stats` se prouve au probe), et n'applique les uniques que par `defineUniqueIndexes`. Son `authStore` n'a pas `onChange` : piloter l'identité explicitement dans les tests.
- **Serveur déjà en marche** : une migration ajoutée n'est pas appliquée par l'instance courante ; redémarrer. Ne pas lancer un second `dev:pb` sur 8090.
- **Suppression de compte** : `recipe_reviews.createdBy` en `cascadeDelete: false` fera refuser la suppression d'un utilisateur qui porte des avis (contrôle applicatif PB, ADR 0010). C'est hors périmètre de la spec ; ne pas le traiter comme un bug.

## 8. Décisions déjà tranchées

- **ADR 0013** pour la feature (0012 occupé par `teams-sync-participant`).
- **Timestamp de migration** `1794600000` (`1794600000_recipe_reviews_stats.js`) : libre et postérieur au dernier connu.
- **Application de migration** : redémarrer l'instance PB existante, puis `cd svelte-app && bun run generate-types`.
- **Hooks** : suivre le skill et les guards existants (`e.next()` obligatoire ; `e.app` pour la sauvegarde d'agrégat en `AfterSuccess`).
- **Probe** : cible jetable ≠ 8090, conformément au contrat de `probe-t19-materiel-delete.ts`.
- **Ordre de purge** : `recipe_reviews` et `recipe_stats` en tête de `DYNAMIC_COLLECTIONS`, avant `users` et `recipes`.

Restent ouverts (arbitrage orchestrateur) : le sort d'un avis vidé par update ; l'affordance « retirer ma note » ; le seam de rechargement de « mon avis » après login. Tranché au ticket 08 : `getBaseUrl` est exporté et le seam d'orchestration s'appelle `runReviewDigest` (`review-digest-runner.js`).

## 9. Revue du découpage

- **01** : dépendances correctes. Deux points opérationnels à ajouter au ticket : PB tourne déjà (redémarrer, pas `bun run dev:pb` en parallèle) et `comment.max = 2000` est indispensable (`max: 0` → 5000). `validate-migration` doit rester volontairement aveugle aux deux collections ; ne pas les ajouter à `COLLECTIONS`/`RELATION_FIELDS`.
- **02** : rien à signaler. Le `require()` de `email-templates.js` depuis un module pur est sûr (aucune exécution de `$app`/`$os` au chargement) ; `escapeHtml` est bien exporté.
- **03** : trois corrections avant implémentation — (a) `e.next()` obligatoire (contredit la note), (b) `e.app` plutôt que `$app` pour l'agrégat, (c) probe sur copie jetable, pas sur le port 8090. Le hook `authorName` doit tolérer un `createdBy` sans record utilisateur (fallback).
- **04** : le harnais impose `getList(1,1,…)` pour « mon avis » (pas de `getFirstListItem`), pas d'assertion sur `expand`, et `defineUniqueIndexes` pour le conflit. `hasUniqueFieldError` est privé dans `pb-collection.ts` : choisir exporter ou dupliquer le test à six lignes. La validation contient un placeholder `<nouvelles suites>`.
- **05** : ticket gros mais déjà tiersé lecture/écriture. Deux contrats à préciser : le rechargement de « mon avis » après login (handler/effet keyé avec garde d'identité, pas un `$effect` qui boucle) et le retrait d'une note existante (étoiles 1–5 sans affordance de remise à zéro). Le `print:hidden` n'est pas un contrat de test composant : le laisser à la passe humaine du ticket 09. `updateRule` n'interdit pas un avis vidé par édition (seul `createRule` le fait) : décision à prendre.
- **06** : dépendance 04 correcte ; `RecipeCard` n'est utilisé que par la liste, donc le badge ne fuit pas sur le poster. La validation contient un placeholder `<test liste>` ; nommer le test de page.
- **07** : la fraîcheur du record auth est couverte par le SDK (doc). `PBAuthUser` ne porte pas les nouveaux champs : soit l'étendre, soit lire `pb.authStore.record`. La validation contient un placeholder `<toggle test>`.
- **08** : trois manques — `getBaseUrl` non exporté ; aucun module/test nommé pour l'orchestration `app` + `mailer` que le ticket demande de factoriser ; critère « cron enregistré » sans commande de vérification. Ajouter aussi la gestion des deux formes d'échec du mailer (`{ ok: false }` et levée de `getSenderAddress`) pour ne pas avancer le curseur à tort.
- **09** : ajouter `docs/agents/domain.md` à la liste des fichiers (index des ADR, à compléter avec 0013). `AGENTS.md` s'arrête à 0011 (0012 manquant) — dérive préexistante à corriger en housekeeping. Le chemin réel de l'ADR 0004 est `0004-component-tests-ui-contracts.md`. Les points impression/mobile restent humains.

Aucun doublon de ticket ; les recouvrements 01/09 (doc de schéma puis relecture finale) et 03/08 (doc des hooks) sont des dépendances normales, pas des doublons.

## 10. Constats différés

- **`tombstones.pb.js` — corrigé au close.** Les 12 handlers `onRecordAfterDeleteSuccess` appellent désormais `e.next()` ; la règle durable « tous les hooks chaînables appellent `e.next()` » est vraie. Commit de housekeeping du close.
- **Dette légère (non taggée)** : l'index ADR de `AGENTS.md` s'arrête à 0011 alors que `docs/adr/0012-teams-sync-participant.md` existe ; celui de `docs/agents/domain.md` est à jour. Correction de housekeeping au close.
- **Dette légère (non taggée)** : la liste « Hooks JSVM actifs » de `docs/pocketbase_collections.md` est plus courte que le tableau des hooks du même document (elle omet `leave-team`, `lookup-user(s)`, `teams-resync`, `teams-owners`, `materiel-delete-guard`, `tombstones`). À corriger opportunément lors de la passe doc des tickets 03/08.
- `S2` **Digest en production** : le cron exige `ENKA_REVIEW_DIGEST_ENABLED=1`, `ENKA_BASE_URL`, un sender SMTP configuré et un `TZ` de conteneur documenté. À porter dans la checklist de déploiement (1.8 / Dokploy), pas dans ce run.
- `?` **Suppression de compte** : `recipe_reviews.createdBy` en `cascadeDelete: false` bloque la suppression d'un utilisateur porteur d'avis. La spec l'exclut explicitement ; à rouvrir avec la politique de suppression/anonymisation des comptes.
- **Check rapide racine — corrigé le 14-11.** Le stub `test/global-state-stub.svelte.ts`, créé au ticket 05, portait un `vi.fn()` sans annotation : TS2883 sur le type `Procedure` de Vitest. Annotation `Mock<() => void>` ajoutée ; `bun run check` racine vert (`/tmp/agents/check-reviews-root-after-stub-fix.log`). Le gate `cd svelte-app && bun run check` reste vert.

## 11. Limite de propriété

Le découpage en tickets et les arbitrages restent la propriété de l'orchestrateur. Ce rapport ne modifie ni `spec.md`, ni `implementation-notes.md`, ni les tickets ; il consigne les vérifications, les corrections de faits et les points à trancher.

## 12. Ticket 01 — Schéma, migration et pipeline (clos)

**Livré.** Migration `1794600000_recipe_reviews_stats.js` : collections `recipe_reviews` et `recipe_stats`, champs `users.notifyRecipeReviews` / `users.recipeReviewsNotifiedAt` ; `down` symétrique (champs puis collections). Types régénérés depuis la base locale ; purge ordonnée par lecture, sans reset.

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `./pocketbase/pocketbase migrate up` | `Applied 1794600000_recipe_reviews_stats.js` |
| `printf 'y\n' \| ./pocketbase/pocketbase migrate down 1` | `Reverted 1794600000_recipe_reviews_stats.js` ; 0 collection et 0 champ users restants (sqlite) |
| Ré-`migrate up` | `Applied …` ; collections présentes |
| Règles `recipe_reviews` (sqlite `_collections`) | list/view `recipe.draft != true`, create/update/delete conformes à la spec |
| Règles `recipe_stats` | list/view `''` (public), create/update/delete `NULL` |
| Champs / index (sqlite `_collections`, `sqlite_master`) | `comment.max = 2000`, `rating` 0–5 entier, `authorName` 255, autodates ; 3 index reviews + 1 unique stats |
| `bun run generate-types` | `RecipeReviewsRecord`/`RecipeStatsRecord` + 2 champs users dans `pb-generated.ts` (31 lignes ajoutées) |
| `grep -n` sur `DYNAMIC_COLLECTIONS` | `recipe_reviews` et `recipe_stats` en tête, avant `users` puis `recipes` |
| `cd svelte-app && bun run check` | exit 0 — 223 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-t01.log`) |

**Commits.** `9a10b487` (migration + types), `a856f7cf` (ordre de purge), `ca240f3c` (docs), puis le commit tracker de clôture. Un seul commit pour migration + types : le diff de `pb-generated.ts` est purement généré.

**Écarts / pièges.**

- L'instance PB 8090 (pid 71888) a été arrêtée par SIGTERM pour libérer `data.db` ; elle est **laissée arrêtée** — relancer `bun run dev:pb` avant toute passe runtime.
- `pb migrate down` est interactif et n'a pas de `--yes` : pipe `printf 'y\n'` (commande visible, sans substitution).
- La section Phase A de `doc_migrationPb.md` était périmée (`27 migrations`, `13 collections` alors que la liste en nommait 15) : recalée sur le mesuré (39 migrations, 18 collections applicatives) dans le fichier déjà touché.
- Les règles sont acceptées par le parseur PB au `app.save` ; leur **comportement** (`recipe.draft` en list/view, unicité composite `(recipe, createdBy)`, refus client sur `recipe_stats`) reste à prouver en runtime aux tickets 03/04, comme prévu par le run.

**Pointeurs durables.** Schéma, règles et purge : `docs/pocketbase_collections.md` § Collections `recipe_reviews` et `recipe_stats`. Collections hors import : `scripts_dev/doc_migrationPb.md` § Collections hors pipeline. L'ADR 0013 est écrit au ticket 09.

## 13. Ticket 02 — Domaine pur : agrégat et digest (clos)

**Livré.** `pocketbase/pb_hooks/lib/review-stats.js` (`computeRecipeStats`) et `review-digest.js` (`selectReviewsForDigest`, `groupReviewsForDigest`, `buildReviewDigestEmail`), modules CommonJS ES5 sans accès `$app`/`$os`/mailer/DOM. Tests Vitest par import du module réel, modèle `materiel-delete-guard.test.ts`.

**Contrats retenus (zones que la spec laissait ouvertes).**

| Point | Contrat |
| --- | --- |
| Retour du builder | `{ subject, html }` ; pas de variante texte (le mailer n'envoie que `html`). |
| Sujet | 0 avis → « Aucun nouvel avis sur vos recettes » ; 1 → « 1 nouvel avis sur vos recettes » ; n → « n nouveaux avis sur vos recettes ». |
| Extrait | espaces compactés, tronqué à 200 caractères bruts puis `…` (U+2026), échappé après troncature. |
| Sélection | `created` strictement > curseur ; curseur vide **ou illisible** traité comme absent (rattrapage, « au moins une fois » assumé par la spec) ; `created` illisible exclu. |
| Groupement | ordre d'apparition conservé (recettes et avis) ; avis sans recette ignoré ; titre vide/blanc → « Recette sans titre » ; auteur sans nom → « Un membre ». |
| Liens | recette : `baseUrl + "/recipe/" + id` (l'`id` PB sert d'`uuid` de route) ; pied de page : `baseUrl + "/dashboard/user"` (« Mon compte »). |
| `baseUrl` | requis, slash final toléré ; absent → `Error` (pas de lien mort silencieux). |

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `bunx vitest run …/review-stats.test.ts …/review-digest.test.ts` | 2 fichiers / 28 tests verts (`/tmp/agents/tests-reviews-domain.log`) |
| `cd svelte-app && bun run check` | exit 0 — 223 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-t02.log`) |
| `bun fmt` sur les 5 fichiers | 0 reformaté (5 unchanged) |
| grep ES5 des deux modules | aucun `=>`, `let`, `const`, template literal |

**Commits.** `f0cb4012` (modules + tests + doc), puis le commit tracker de clôture.

**Écarts / pièges.**

- `require("./email-templates.js")` depuis `review-digest.js` a été essayé puis abandonné : sous Vitest, Node traite le `.js` requis comme ESM (`type: module` à la racine) et lève `module is not defined in ES module scope`. `escapeHtml` est donc dupliqué (option prévue par le ticket), commenté sur place et couvert par le test d'échappement.
- Les dates PocketBase arrivent avec un espace (`2026-11-10 08:00:00.000Z`) : `parseTimestamp` normalise l'espace en `T` avant `Date.parse`, les parseurs JS n'acceptant pas tous la forme PB.
- Aucune instance PB requise ; PB reste arrêté depuis le ticket 01.
- Tests : 21 cas digest + 7 cas stats, y compris les contrats de bord (curseur illisible, `created` illisible, note non numérique, entrée absente).

**Pointeurs durables.** Contrats dans les en-têtes des modules ; pitfall de test des modules `pb_hooks/lib` : `docs/svelte-app.md` § Canons de vérification.

## 14. Ticket 03 — Hooks : authorName, garde d'édition, agrégat (clos)

**Livré.** `pocketbase/pb_hooks/reviews.pb.js` : `onRecordCreate` (snapshot `authorName`), `onRecordUpdateRequest` (réinitialise `createdBy`/`recipe`/`authorName`), et les trois `After*Success` qui recalent `recipe_stats` via `e.app`. `lib/review-stats.js` gagne `refreshRecipeStats` : lecture paginée des avis (1000 par page, log au-delà), `computeRecipeStats` inchangé, upsert par `recipe`, sortie silencieuse si la recette a disparu, création d'une ligne seulement s'il reste des avis. `scripts_dev/probe-reviews.ts` : 29 vérifications runtime sur copie jetable. Doc : hooks, garanties et preuve runtime dans `docs/pocketbase_collections.md`.

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| Instance jetable `127.0.0.1:8091` sur copie de `pb_data` | `health=200` ; hooks chargés sans erreur (log serveur vide hors bannière) |
| `PB_PROBE_URL=http://127.0.0.1:8091 bun run scripts_dev/probe-reviews.ts` | 29 verdicts `ok`, 0 `FAIL`, verdict global ok (`/tmp/agents/probe-reviews-t03.log`) |
| Agrégat, recette publiée | `(4,1,1)` après note 4 → `(4,1,2)` après commentaire sans note (rating absent) → `(5,1,2)` après update 4→5 |
| Agrégat, draft et suppressions | draft note 0 : `(0,0,1)` ; modération par le créateur : `(0,0,1)` ; create note 2 puis self-delete : `(2,1,2)` → `(0,0,1)` |
| `authorName` | client `"Intrus"` écrasé par `"ghald"` ; utilisateur sans avis préalable `"Probe B"` ; update avec `"Hacked"` → `"ghald"` |
| Garde d'identité | update avec `createdBy`/`recipe`/`authorName` falsifiés → 200 mais valeurs d'origine ; la recette cible du détournement reste sans stats |
| Index unique `(recipe, createdBy)` | doublon → 400 `validation_not_unique` sur `createdBy` **et** `recipe` |
| Règle create | avis vide → 400 ; `rating: 0` + `comment: ""` → 400 ; commentaire seul ou note 0 + commentaire → 200 (aucune migration de règle nécessaire) |
| `recipe_stats` cliente | POST / PATCH / DELETE authentifiés → 403 / 403 / 403 ; valeurs intactes après tentative |
| Lecture publique | stats 200 (1 ligne) ; avis publiés 200 (2) ; `expand=createdBy` anonyme → 200, `expand` absent |
| Brouillon | visiteur : liste 200 / 0 avis, vue 404 ; connecté : liste 200 / 1 avis, vue 200 |
| Modération | DELETE par le créateur de la recette → 204, stats recalées |
| Cascade recette | DELETE → 204 ; avis 404, stats 0 ligne, recette 404 ; aucun 500 (hook tolérant) |
| `cd svelte-app && bun run check` | exit 0 — 223 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-t03.log`) |
| `bunx vitest run …/review-stats.test.ts` | 7/7 verts (`/tmp/agents/tests-reviews-t03-stats.log`) |
| `bun fmt` | 3 fichiers de code inchangés ; doc realignée (tableau des hooks, churn neutre) |

**Commits.** `82c9b872` (hooks + helper), `b5a1aa6e` (probe), `e68d772e` (docs), puis le commit tracker de clôture.

**Écarts / pièges.**

- Aucune migration de règle n'a été nécessaire : `@request.body.rating > 0 || @request.body.comment != ""` évalue un champ absent à faux sans erreur de parseur, et le doublon de contenu vide est bien refusé.
- L'agrégat a été ajouté à `lib/review-stats.js` (`refreshRecipeStats`) plutôt qu'à un nouveau module : un seul helper, la fonction pure de 02 reste inchangée et couverte.
- Une projection absente n'est pas créée quand le recalcul vaut zéro (dernier avis supprimé sans ligne) : cela évite de fabriquer une ligne orpheline pendant la cascade de la recette. Une ligne existante reste conservée à zéro, conformément à la spec.
- `e.app` fonctionne dans les cinq handlers (aucun deadlock, écritures effectives). Le probe ne prouve pas la sémantique de rollback (aucun échec induit) ; le choix `e.app` suit le skill et le run report.
- `e.next()` est appelé dans les cinq handlers, y compris `AfterDeleteSuccess` ; l'exécution des handlers est prouvée par les effets (agrégat décrémenté, cascade tolérante), pas par instrumentation.
- `bun fmt docs/pocketbase_collections.md` a réaligné tout le tableau des hooks (churn neutre accepté).
- La liste « Hooks JSVM actifs » du § products, signalée incomplète, a été remplacée par un pointeur vers le tableau des hooks : une seule source.
- Instance jetable arrêtée après le probe (pid 280401 tué, port 8091 libre) ; copie laissée à `/tmp/orchestrate/pb-reviews`, jamais la base dev 8090.
- Branches `authorName` non exercées en runtime : utilisateur sans `name` (fallback email) et `createdBy` sans record utilisateur (fallback `""`) — inatteignables par l'API sur un modèle de données sain (relation requise, FK contrôlée) ; couvertes par le code uniquement.

**Pointeurs durables.** Garanties des hooks, `e.next()` obligatoire, `e.app` transactionnel, comportement 403 de `recipe_stats` et preuve runtime : `docs/pocketbase_collections.md` § Collections `recipe_reviews`/`recipe_stats` et § Hooks et routes serveur.

## 15. Ticket 04 — Service `pb-reviews` et stores mémoire (clos)

**Livré.** `services/pb-reviews.ts` (`listReviews`, `getMyReview`, `saveReview`, `deleteReview`, `listStats`, `getStats`), `stores/RecipeStatsStore.svelte.ts` (singleton, `SvelteMap<string, RecipeStats>`, TTL court), `stores/RecipeReviewsStore.svelte.ts` (cache par recette, pagination, avis personnel). Fixtures `makeRecipeReviewRecord` / `makeRecipeStatsRecord` ajoutées au harnais. Aucune table Dexie, aucun `createSyncCollection`, aucun participant au registre, aucune tombstone.

**Contrats retenus.**

| Point | Contrat |
| --- | --- |
| TTL | 60 s pour les deux stores (`STATS_CACHE_TTL_MS`, `REVIEWS_CACHE_TTL_MS`) ; `ensureLoaded` respecte le TTL, `refresh(recipeId)` le contourne pour une seule recette. |
| Pagination | `REVIEWS_PAGE_SIZE = 10` ; `load(recipeId, page)` : page 1 remplace le cache, page > 1 fusionne par id ; `hasMore` / `nextPage` exposés ; `totalItems` / `totalPages` viennent de PB. |
| Identité | `setIdentity(userId)` / `clearIdentity()` vident « mon avis » (map séparée) sans toucher la liste publique ; un `load(recipeId, 1)` sur cache frais ne refetche que l'avis personnel. Le service lit `pb.authStore.record.id` : le ticket 05 doit mettre à jour authStore **et** le store ensemble. |
| Erreurs | Écriture : `ReviewAuthRequiredError` sans session, `EmptyReviewError` sur avis vide (create **et** update), erreurs serveur relancées après enregistrement dans `error`. Lecture : état `error` affichable, jamais d'exception (`load`, `ensureLoaded`, `refresh`). |
| Upsert | Lecture préalable de « mon avis », puis create (`recipe` + `createdBy` explicites) ou update (`rating` / `comment` seuls) ; sur `validation_not_unique`, relecture et update. L'update n'envoie jamais les champs d'identité. |
| Unicité | Détecteur `validation_not_unique` **dupliqué** dans le service (six lignes, prédicat d'enveloppe) plutôt qu'exporter `hasUniqueFieldError` : même choix que `ProductsStore.isUniqueNameRejection`, surface publique de `pb-collection` inchangée. |
| Stats | `RecipeStats` normalisé (`recipe`, `ratingCount`, `ratingSum`, `reviewCount` non optionnels) ; chargement complet une fois par TTL (promesse en vol partagée), `refresh(recipeId)` best-effort après écriture. Public, pas de reset à l'identité. |
| Harnais | Aucune extension du stub : `getFirstListItem` évité par `getList(1, 1)` ; `expand` ignoré (aucune assertion sur des records expandus) ; `defineUniqueIndexes([["recipe", "createdBy"]])` pour le conflit. |

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `bunx vitest run` (3 suites + architecture) | 4 fichiers / 48 tests verts — service 12, stats 9, avis 11, architecture 16 (`/tmp/agents/tests-reviews-client.log`) |
| `cd svelte-app && bun run check` | exit 0 — 223 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-client-t0{1,2,3}.log`) |
| `db.tables` | inchangées dans les trois suites ; `recipeReviews` / `recipeStats` absents de `db` |
| `git show --stat` | `c89e1460` 3 fichiers, `abe52242` 2 fichiers, `7a4962a0` 2 fichiers ; aucun fichier étranger |
| `bun fmt` | 7 fichiers, 0 reformaté |
| `bun run check:cycles` | exit 0 — 555 fichiers (222 `.svelte`), 4 SCC tolérés, aucun nouveau cycle (`/tmp/agents/cycles-reviews-client-t04.log`) |

Canon attendu au prochain run complet : **201 fichiers / 1579 tests** (198/1547 + 3 fichiers / 32 tests). Suite complète laissée au portail.

**Commits.** `c89e1460` (service + tests + fixtures), `abe52242` (store de stats + test), `7a4962a0` (store d'avis + test), puis le commit tracker de clôture.

**Écarts / pièges.**

- Avis vide : un commentaire blanc (`"   "`) est refusé côté service alors que la règle create PB l'accepte (`comment != ""`). Choix assumé pour qu'un avis visuellement vide ne soit jamais créé ; le serveur reste l'arbitre du texte.
- `saveReview` fait une lecture préalable (existence de « mon avis ») ; le retry sur conflit coûte une relecture supplémentaire, uniquement dans la course create/create.
- `getMyReview` n'a pas de tri : l'unicité `(recipe, createdBy)` garantit un seul résultat. Un test a d'abord semé deux avis de la même identité — corrigé côté test, pas côté code.
- `softReset()` ajouté aux deux stores pour l'isolation des tests ; les stats n'ont pas de reset d'identité par conception.
- La réactivité `SvelteMap` (point 9 de § 6) n'est pas prouvée par un test composant ici : elle reste au ticket 06 (badge `RecipeCard`), conformément au « 04/06 » du rapport.
- Le stub n'applique pas les règles API : l'acceptation d'un avis avec note seule (sans commentaire) est couverte par le service et le schéma PB, pas par une règle simulée.

**Pointeurs durables.** Exception « lecture à la demande, pas de sync Dexie » : `docs/pocketbase_collections.md` § Collections `recipe_reviews`/`recipe_stats`, point 3. Le rationnel du détecteur dupliqué vit dans l'en-tête de `services/pb-reviews.ts`. Le double contrat d'identité (authStore + store) est à câbler au ticket 05.

## 16. Ticket 05 — Fiche recette : section « Avis et notes » (clos)

**Livré.** `components/reviews/` : `RecipeReviewsSection.svelte` (en-tête, liste, formulaire/CTA, orchestration), `ReviewForm.svelte`, `ReviewList.svelte`, `RatingStars.svelte` (lecture seule et saisie). Insertion dans `RecipeDetailPage.svelte` après la carte principale, avant `<RecipeAlternatives>` ; racine de section en `print:hidden`. Stub réactif `$lib/test/global-state-stub.svelte.ts` pour les tests d'identité.

**Contrats retenus.**

| Point | Contrat |
| --- | --- |
| En-tête | Moyenne = `ratingSum / ratingCount` à une décimale, virgule française (`4,3/5`) ; `ratingCount` en « note(s) » ; `reviewCount` prioritaire sur le total PB pour « N avis ». `ratingCount = 0` → « Pas encore de note », aucune étoile de moyenne. |
| Zéro étoile | Re-cliquer l'étoile sélectionnée remet la note à 0 ; affordance « Sans note » quand une note est posée. Un commentaire seul est soumissible. |
| Formulaire | Prérempli depuis « mon avis » ; textarea `maxlength=2000` ; submit désactivé si note = 0 et commentaire blanc, ou écriture en cours. Un avis existant ne peut pas être vidé par édition (submit désactivé) : retrait par suppression. |
| Resynchronisation | Un `$effect` sur la seule prop `review` resynchronise les champs quand l'identité de l'avis change, via `untrack` : une saisie dirty n'est jamais écrasée par un avis chargé en retard. |
| Identité | Effet keyé sur `(globalState.userId, recipeId)` avec garde de contexte ; `setIdentity(userId)` + `load(recipeId, 1)` dans `untrack` (le cache réactif n'entre pas dans les dépendances — pas de boucle). Le service lit `pb.authStore.record.id`, le test de connexion met les deux à jour ensemble. |
| Écriture | `allowWrite()` en tête des handlers du formulaire (submit et delete) ; `saving` local verrouille champs et actions ; `toastService.track` (loading/success/erreur) ; `recipeReviewsStore.save`/`remove` puis `recipeStatsStore.refresh(recipeId)` ; pas d'écriture optimiste. Suppression : `window.confirm` avant l'appel parent. |
| Visiteur | Liste et moyenne visibles ; formulaire remplacé par « Se connecter pour laisser un avis » → `globalState.openAuthModal()`. Après connexion, l'effet d'identité recharge « mon avis ». |
| Liste | Avis personnel épinglé même hors de la page chargée, sans doublon ; autres triés `created` décroissant ; nom = `expand.createdBy.name` sinon `authorName` ; date relative ; commentaire en texte brut `whitespace-pre-line`, jamais `{@html}` ; note affichée seulement si > 0 ; état vide explicite ; « Voir plus » via `hasMore`/`nextPage`. |
| Erreurs | Échec de lecture : indisponibilité affichée par la liste (et non l'état vide), section et formulaire restent utilisables. Échec d'écriture : alerte dans le formulaire, saisie conservée, toast d'erreur via `track`. `recipeStatsStore.error` → bandeau « notes indisponibles ». |

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `bunx vitest run src/lib/components/reviews` | exit 0 — 3 fichiers / 32 tests verts (9,67 s) (`/tmp/agents/tests-reviews-ui-detail-fix.log`) |
| `cd svelte-app && bun run check` | exit 0 — 227 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-ui-t05-fix.log`) |
| `bun fmt` (9 fichiers du diff) | 0 reformaté |
| `bun run check:cycles` | exit 0 — 563 fichiers (226 `.svelte`), 4 SCC tolérés, aucun nouveau cycle (`/tmp/agents/cycles-reviews-ui-t05-fix.log`) |
| `git show --stat` | `855760f7` 3 fichiers (étoiles, liste, test liste) ; `0d2e8fd1` 7 fichiers (formulaire, section, page, stub, tests, doc client) ; aucun fichier étranger |

Canon attendu au prochain run complet : **204 fichiers / 1611 tests** (201/1579 + 3 fichiers / 32 tests). Suite complète laissée au portail.

**Commits.** `855760f7` (lecture : étoiles + liste), `0d2e8fd1` (écriture : formulaire + section + insertion page + doc), `8d594b12` (correctif : remontage du formulaire au changement de recette), puis le commit tracker de clôture.

**Écarts / pièges.**

- `[!]` Masquage à l'impression : `print:hidden` posé sur la racine de section, vérification visuelle laissée à la passe humaine du ticket 09 (jsdom ne fait pas de layout).
- Le test de connexion utilise un stub `globalState` réactif (`$state` dans un `.svelte.ts` de `$lib/test`) : le vrai `GlobalState` traîne orchestrateur et session, hors contrat de la section. Les stores et le service restent réels sur le transport factice.
- La garde hors ligne est dans le formulaire (le geste), pas dupliquée dans la section : un refus ne déclenche ni `save` ni `remove`, et le message est celui de `write-guard`.
- `readError` n'est affiché que si la liste est vide et « mon avis » absent : un échec d'écriture (qui alimente `recipeReviewsStore.writeError`) ne fait pas passer la liste pour morte ; il vit dans l'alerte du formulaire.
- Les assertions de toast portent sur les options passées à `toastStub.track` (le stub est transparent : il ne simule pas la mise à jour succès/erreur du vrai service).
- `rating` d'un avis sans note est `0` : la fixture `makeRecipeReviewRecord` a un défaut à 4, les tests qui veulent un commentaire seul doivent l'écraser explicitement (piège rencontré et corrigé dans `ReviewList.test.ts`).
- La moyenne affichée peut précéder le chargement des stats d'une recette créée après le chargement complet du store (TTL 60 s) ; toute écriture d'avis passe par `refresh(recipeId)`, qui la corrige.
- Le formulaire est remonté par `{#key recipeId}` dans la section : sans cela, un brouillon dirty restait affiché après une navigation vers une autre recette (le garde-fou `dirty` de la resynchronisation aurait refusé de l'écraser). Le test de changement de recette épingle ce contrat.

**Pointeurs durables.** Contrat client (double identité authStore/store, rechargement de « mon avis » sur cache frais, orchestration écriture → `RecipeStatsStore.refresh`) : `docs/pocketbase_collections.md` § Collections `recipe_reviews` et `recipe_stats` — « Contrat client ».

## 17. Ticket 06 — Badge de note sur les cartes recette (clos)

**Livré.** Badge compact dans la zone badges de `RecipeCard` : icône étoile, moyenne à une décimale en virgule française, nombre de notes (masqué sous `sm` faute de place). Aucun rendu sans agrégat ni quand `ratingCount = 0`. `RecipesListPage` réchauffe le store une fois au montage. Aucun champ ajouté à `RecipeIndexEntry`/`Recipes`, `recipes.updated` intact, aucun fetch depuis la carte.

**Contrats retenus.**

| Point | Contrat |
| --- | --- |
| Source | `recipeStatsStore.get(recipe.id)` dans un `$derived.by` : la carte ne fetch jamais, la page porte `ensureLoaded()`. |
| Absence | `undefined` ou `ratingCount <= 0` → aucun nœud `[data-role="recipe-rating"]`. Une ligne d'agrégat à zéro (avis sans note) ne fabrique pas de badge. |
| Format | `ratingSum / ratingCount` à une décimale, point remplacé par la virgule (même convention que la fiche) ; badge = étoile + moyenne + `(n)`, le compteur masqué sous `sm`, la formule complète dans `title`/`aria-label`. |
| Réactivité | `SvelteMap` + `$derived` : montage avant chargement, badge présent après `ensureLoaded()` sans remontage, puis suit `refresh(recipeId)`. Épingle le point 9 de § 6. |
| Liste | `ensureLoaded()` en tête de l'`onMount` de `RecipesListPage`, une seule fois ; les badges suivent ensuite la map partagée. |
| Périmètre | `RecipeCard` n'est utilisé que par la liste (le poster a son composant) : pas de fuite sur le poster d'événement ni sur le dashboard. |

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `bunx vitest run …/RecipeCard.test.ts` | 4/4 verts (`/tmp/agents/tests-reviews-ui-cards-t1.log`) |
| `bunx vitest run …/RecipesListPage.stats.test.ts` | 1/1 vert (`/tmp/agents/tests-reviews-ui-cards-t2.log`) |
| `bunx vitest run …/RecipeCard.test.ts …/RecipesListPage.stats.test.ts` | 2 fichiers / 5 tests verts (`/tmp/agents/tests-reviews-ui-cards.log`) |
| `cd svelte-app && bun run check` | exit 0 — 227 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-ui-cards.log`, deux passes) |
| `bun run check:cycles` | exit 0 — 565 fichiers (226 `.svelte`), 4 SCC tolérés, aucun nouveau cycle (`/tmp/agents/cycles-reviews-ui-cards.log`) |
| `bun fmt` (4 fichiers du diff) | 0 reformaté |
| `git show --stat` | `b8a24722` 2 fichiers ; `c54cfe38` 2 fichiers ; aucun fichier étranger |

Canon attendu au prochain run complet : **206 fichiers / 1616 tests** (204/1611 + 2 fichiers / 5 tests). Suite complète laissée au portail.

**Commits.** `b8a24722` (badge + test), `c54cfe38` (préchargement liste + test), puis le commit tracker de clôture.

**Écarts / pièges.**

- Le squelette de premier chargement des notes (optionnel au ticket) n'a pas été posé : les cartes se rendent déjà depuis Dexie, et un squelette par badge aurait ajouté du bruit visuel sans contrat testable. L'absence de badge est l'état normal pendant le fetch.
- Le test de page monte la vraie page et ses enfants ; seuls les stores (recettes, recipeData, stats, navbar, globalState) et le routeur sont doublés. `isDesktop: true` évite le drawer mobile de `LeftPanel` (jsdom sans layout).
- Le compteur de notes est masqué sous `sm` pour la place — exigence visuelle, pas un contrat composant : l'assertion porte sur le texte présent au DOM.
- `RecipeCard.test.ts` vérifie aussi qu'aucun fetch `recipe_stats` ne part du montage de la carte (la responsabilité est dans la page).

**Pointeurs durables.** Contrat du badge et préchargement de la liste : `docs/pocketbase_collections.md` § Contrat client.

## 18. Ticket 07 — Mon compte : préférence de résumé quotidien (clos)

**Livré.** `components/account/NotificationPreferencesCard.svelte` : carte « Notifications » (toggle DaisyUI, sauvegarde immédiate, rollback, verrou pendant l'écriture), insérée dans `UserPage` après la carte mot de passe. `PBAuthUser`/`normalizeUser` portent `notifyRecipeReviews` (booléen, défaut `false`) ; `updateReviewNotifications(enabled)` dans `pb-auth.ts` écrit la préférence et remet `recipeReviewsNotifiedAt` à maintenant.

**Contrats retenus.**

| Point | Contrat |
| --- | --- |
| Valeur initiale | Portée par le record de session (`PBAuthUser.notifyRecipeReviews`, défaut `false`) et passée par `UserPage` à la carte : aucun fetch supplémentaire. Un record antérieur à la migration n'a pas le champ → `false`, qui est le défaut du schéma. |
| Écriture | `pb.collection("users").update(id, { notifyRecipeReviews, recipeReviewsNotifiedAt: new Date().toISOString() })` ; le curseur est remis à maintenant pour éviter tout rattrapage massif à la réactivation comme à la désactivation. |
| Fraîcheur | Le SDK 0.28.1 réécrit `authStore.record` après l'update du record de session (source `pocketbase.es.mjs`, `RecordService.update` : merge du record puis `authStore.save`). La carte appelle ensuite `globalState.refreshAuthAfterLogin()`, comme `UserPage` pour le nom. |
| UI | Optimiste : la case suit le clic, rollback sur la valeur précédente en échec ; toast loading/succès via `track`, toast d'erreur via sa traduction d'action ; contrôle `disabled` (et `aria-busy`) pendant l'écriture. |
| Hors ligne | `allowWrite()` en tête du handler : refus → toast « Connexion requise pour enregistrer », case remise sur la valeur persistée, aucune écriture, état local intact. |
| Accessibilité | Case dans un `<label>` qui porte le texte ; titre de carte `h2` « Notifications ». |

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `bunx vitest run src/lib/components/account/__tests__/NotificationPreferencesCard.test.ts` | 1 fichier / 5 tests verts (`/tmp/agents/tests-reviews-ui-account.log`) |
| `bunx vitest run src/lib/services/__tests__/pb-auth-account-flows.test.ts` | 7/7 verts (`/tmp/agents/tests-reviews-ui-account-service.log`) |
| `cd svelte-app && bun run check` | exit 0 — 228 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-ui-account-t3.log`) |
| `bun fmt` (4 fichiers du diff) | 0 reformaté |
| `git show --stat` | `8e87882e` 1 fichier ; `ed774c3a` 2 fichiers ; `b112b02b` 1 fichier ; aucun fichier étranger |

Canon attendu au prochain run complet : **207 fichiers / 1621 tests** (206/1616 + 1 fichier / 5 tests). Suite complète laissée au portail.

**Commits.** `8e87882e` (type + service), `ed774c3a` (carte + insertion), `b112b02b` (test composant), puis le commit tracker de clôture.

**Écarts / pièges.**

- La fraîcheur du record de session est vérifiée **en source SDK**, pas en runtime : PocketBase est arrêté et ce ticket n'en a pas besoin. Le transport factice ne réécrit pas `authStore.record` ; le contrat testé est le payload (`notifyRecipeReviews` + curseur) et le rollback.
- `refreshAuthAfterLogin()` reste le mécanisme d'état global (dispatch). Il est idempotent mais relance une hydratation quand la précédente est terminée (`#localReady` remis à null) : conséquence acceptée pour un geste rare, identique au chemin de mise à jour du nom. L'appel est non attendu ; son échec éventuel ne remet pas la préférence en cause.
- Un record de session antérieur à la migration n'expose pas `notifyRecipeReviews` : normalisé à `false`, le défaut du schéma. Une bascule faite sur un autre appareil n'arrive qu'au prochain login/refresh (pas de fetch à l'ouverture de la carte, conformément au delta du ticket).
- Le toast d'erreur est la traduction d'action de `track` (réseau, session, refus…), sans message spécifique au geste ; le test épingle le rollback et l'appel `track`, pas le texte d'erreur (le stub est transparent).
- Pas de test de page `UserPage` : la carte extraite borne le contrat d'écriture ; le test monte le vrai service sur le transport factice, seuls `globalState` et les toasts sont doublés.
- Le check rapide racine est vert après l'annotation du stub (voir § 10) ; le gate complet du projet est vert.

## 19. Ticket 08 — Résumé quotidien par email (clos)

**Livré.** `pocketbase/pb_hooks/review-digest.pb.js` (cron `review_digest`, `0 7 * * *`, handler mince) ; `lib/review-digest-runner.js` (orchestration testable recevant `app`, `mailer`, `digest`, `now`, `baseUrl`, `enabled`, `logger`) ; export `getBaseUrl` depuis `email-templates.js` ; `scripts_dev/probe-review-digest.ts` (instance jetable). Aucun schéma, aucune UI, aucun store touchés.

**Contrats retenus.**

| Point | Contrat |
| --- | --- |
| Flag | `ENKA_REVIEW_DIGEST_ENABLED === "1"` ; sans lui le handler sort avant tout `require` — aucun email depuis un serveur de dev. |
| Curseur | `runStart` = `now` capturé une fois, écrit au début du run. Avancé sur succès, sur absence d'avis et sur préférence désactivée (couvre une activation hors UI) ; **pas avancé** sur échec mailer. |
| Curseur absent/illisible | Traité comme `runStart` : aucun rattrapage historique massif. Le contrat « curseur absent = rattrapage » de `selectReviewsForDigest` reste celui de la fonction pure ; l'orchestrateur lui fournit toujours une borne lisible. |
| Échecs mailer | Deux formes couvertes : retour `{ ok: false }` et exception de `getSenderAddress` (levée hors du `try` de `sendEmail`). Dans les deux cas : log d'erreur, curseur intact, nouvel essai au run suivant. |
| Groupement | Un seul email par auteur et par run ; `selectReviewsForDigest` exclut les avis de l'auteur ; `groupReviewsForDigest` regroupe par recette (`RecipesRecord.title` → `title`) ; avis sans recette connue ignorés. |
| Comptes | Email réel requis : les comptes sans email ne sont ni notifiés ni écrits. |
| Frontière de date | La borne SQL est normalisée au format de stockage PB (`YYYY-MM-DD HH:MM:SS.mmmZ`) : une borne ISO « T » ferait exclure à tort les avis du même jour (comparaison texte espace < T). |
| At-least-once | Un échec d'envoi repart le lendemain ; un doublon reste possible si l'écriture du curseur échoue après un envoi réussi. |
| Dépendances | Le runner reçoit le module pur `review-digest.js` en dépendance : sous Vitest, un `require()` relatif chargerait le `.js` comme ESM (piège du ticket 02). |

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `bunx vitest run …/review-digest.test.ts …/review-digest-runner.test.ts` | 2 fichiers / 32 tests verts (21 purs + 11 runner) (`/tmp/agents/tests-reviews-digest.log`) |
| `cd svelte-app && bun run check` | exit 0 — 228 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-t08-t1.log`, `…-t2.log`) |
| `bun run scripts_dev/probe-review-digest.ts` | 12 verdicts `ok`, 0 `FAIL` (`/tmp/agents/probe-review-digest.log`) |
| Cron | `GET /api/crons` → `{"id":"review_digest","expression":"0 7 * * *"}` |
| Flag absent | `POST /api/crons/review_digest` → 204 ; curseur intact ; logs du runner 0 → 0 |
| Flag présent (sender vidé) | cron → 204 ; logs d'échec 2 → 3 ; curseur intact — le runner s'exécute et l'exception sender ne l'avance pas |
| Groupement | 1 email, sujet « 2 nouveaux avis sur vos recettes », deux titres présents, avis de l'auteur absent |
| Frontière même jour | curseur à minuit UTC, avis créé le jour même → inclus (outbox 1) |
| Échecs mailer | `{ ok: false }` et exception → outbox 0, `failures=1`, curseur `2026-01-01` inchangé |
| Curseur absent | `runStart` futur, avis antérieur → aucun email, curseur = `runStart` |
| Préférence off / aucun avis | aucun email, curseur avancé à `runStart` |
| Avis de l'auteur | avis unique de l'auteur → aucun email, curseur avancé |
| Isolation | copie jetable : préférences des comptes existants désactivées, `senderAddress` vidée, aucun SMTP réel |

Canon attendu au prochain run complet : **208 fichiers / 1632 tests** (207/1621 du ticket 07 + 1 fichier / 11 tests). Suite complète laissée au portail.

**Commits.** `dbc2158b` (runner + tests), `5431a366` (cron + export `getBaseUrl` + probe), puis le commit tracker de clôture.

**Écarts / pièges.**

- Le runner reçoit le module pur en dépendance plutôt que de le `require` : seule forme qui fonctionne à la fois sous JSVM et sous Vitest (piège ESM du ticket 02).
- `getBaseUrl` est exporté sans changement de comportement ; le repli prod reste bruyant.
- Le probe vide `meta.senderAddress` **dans la copie SQLite** avant démarrage : le `PATCH /api/settings` de PB 0.41.1 refuse un corps repris de `GET /api/settings` (`meta.appName` manquant à la validation). Aucun SMTP réel, aucun email réel.
- Le probe désactive la préférence de tous les comptes copiés et rend inerte chaque compte de scénario après sa vérification : l'outbox ne mesure que le scénario courant.
- La frontière de date a été mesurée : sans normalisation « T » → « espace », la comparaison texte exclut les avis du jour du curseur. Le runner normalise la borne SQL et la fonction pure garde la comparaison stricte en JS.
- « Préférence désactivée → curseur avancé » (spec § Testing Decisions) est implémenté littéralement : les comptes à email réel sont parcourus même préférence off ; le toggle du ticket 07 remet déjà le curseur à maintenant, ceci couvre une activation hors UI. Coût : une écriture `users` par compte et par jour (collection hors sync Dexie).
- Ajout d'export d'une ligne dans `email-templates.js` ; aucun autre hook n'est modifié.

**Pointeurs durables.** Cron, flag, variables d'environnement (`ENKA_REVIEW_DIGEST_ENABLED`, `ENKA_BASE_URL`, `TZ`), contrats de curseur et « au moins une fois » : `docs/pocketbase_collections.md` § Collections `recipe_reviews`/`recipe_stats` — « Résumé quotidien » et tableau des hooks. Checklist de déploiement 1.8 / Dokploy : hors ticket, pointée dans la doc.

## 20. Ticket 09 — Documentation durable et passe click-through (clos)

**Livré.** ADR 0013 (`docs/adr/0013-recipe-reviews.md`) : avis unique `(recipe, createdBy)`, projection `recipe_stats`, lecture à la demande sans Dexie/sync, digest opt-in, pouce up différé, options rejetées et conditions de réouverture. `CONTEXT.md` gagne « Avis », « Note », « Moyenne », « Agrégat de notes » et « Résumé quotidien ». Index ADR complété dans `docs/agents/domain.md` (0013) et dans `AGENTS.md` (0012 + 0013). `docs/svelte-app.md` documente l'exception assumée des accès directs (`pb-reviews` + stores mémoire) à côté de `pb-auth`, `pb-invitations`, `pb-locks`, `pb-users`. `docs/pocketbase_collections.md` : lien vers l'ADR et précision « une projection absente n'est pas créée à zéro ». `scripts_dev/doc_migrationPb.md` relu : collections hors pipeline, ordre de purge et absence de `validate-migration` déjà complets depuis les tickets 01/03/08 — aucun manque.

**Passe click-through agent.** Gate : `.scratch/tracker/26-11-14_avis-recettes/clickthrough-09.md`. Navigateur : Chromium 1243 via Playwright-core 1.64.0 (headless), app `localhost:5173`, PB `127.0.0.1:8090`. Scénario : visiteur (moyenne + liste + état vide + CTA), Marion (connexion par le CTA, création 4 étoiles, édition 5 étoiles, suppression), ghald (voisinage et second avis), badge sur la liste, toggle de notification des deux comptes. Résultat : **9 cochés, 1 partiel, 2 points humains `[!]`, 1 exclusion** (cron/email).

**Finding P1 — modération par l'auteur sans affordance UI.** La règle `delete` de `recipe_reviews` autorise le créateur de la recette (`createdBy = auth || recipe.createdBy = auth`) et la suppression API par ghald d'un avis de Marion répond `204` (stats recalculées `2/1/1`). Mais `ReviewList` n'expose aucune action sur l'avis d'autrui et `ReviewForm` n'est monté que pour `myReview` : l'histoire utilisateur 30 de la spec n'est pas couverte à l'écran. Consigné au backlog puis **résolu en revue** : `b10c867d` ajoute l'action sur l'avis d'autrui (auteur de la recette uniquement), avec `ConfirmModal`, `allowWrite`, `remove` + `refresh` et 6 tests composants. L'entrée backlog est supprimée ; les points humains restants (mobile, impression, navigateur croisé) sont inchangés.

**Points humains restants `[!]`.** (1) Mobile réel : lisibilité de la moyenne, commentaire long, compteur du badge, absence de débordement — l'agent a mesuré 390×844 sans débordement (`scrollWidth=390`) et laissé des captures, mais le rendu visuel reste humain. (2) Impression réelle : `print:hidden` confirmé en émulation (`display:none`), aperçu papier à rejouer (`Ctrl+P`). (3) Navigateur croisé : passe agent Chromium uniquement ; rejouer dans Firefox si requis. (4) Après l'incrément P1, rejouer la modération depuis l'UI.

**Preuves mesurées.**

| Vérification | Mesure |
| --- | --- |
| `bun fmt` sur les docs modifiés | 5 fichiers, 0 reformaté |
| Canon de vérification | docs uniquement — pas de nouveau run complet ; canon HEAD code `8be722d9` : `cd svelte-app && bun run test` → 208 fichiers / 1632 tests verts ; `bun run check` → 228 fichiers, 0 erreur, 0 warning ; `bun run check` racine vert |
| `git show --stat` | `cd68fc36` (ADR + CONTEXT + index), `ac722ca8` (svelte-app + pocketbase_collections), `afae2a74` (gate + backlog) ; aucun fichier étranger |
| État base dev après nettoyage | `recipe_reviews = 0`, `recipe_stats = 0`, notifications off + curseur vide, `recipes.updated = 2026-05-21 10:04:59.902Z` (inchangé) |

**Écarts.**

- `AGENTS.md` est **gitignoré** (`.gitignore:27` : `git check-ignore -v AGENTS.md` le confirme). L'index 0012 + 0013 y est écrit localement mais ne peut pas être commité ; l'index durable est `docs/agents/domain.md`. Le critère du ticket est satisfait dans le worktree, avec cette limite de traçabilité.
- La modération par l'auteur reste un finding produit (P1), pas une régression du ticket : la règle serveur et l'agrégat sont corrects.
- `doc_migrationPb.md` n'a reçu aucune modification : la relecture n'a trouvé aucun manque (les trois collections hors import, l'ordre de purge et l'ignorance volontaire du validateur y sont déjà écrits).
- Le cron est resté désactivé en dev pendant la passe ; aucun email réel n'a été envoyé. Le contenu et le curseur restent couverts par les tests purs et le probe 08.

**Commits.** `cd68fc36` (ADR + CONTEXT + index), `ac722ca8` (docs techniques), `afae2a74` (gate + backlog), `49cb92fe` (commit tracker de clôture), puis deux correctifs de doc : `3dc198b9` (accent dans l'ADR 0013), `775a0836` (logs de la passe dans le gate).

**Pointeurs durables.** Décision : `docs/adr/0013-recipe-reviews.md`. Glossaire : `CONTEXT.md` § Avis et notes. Exception no-sync et contrats client : `docs/svelte-app.md` § Architecture, `docs/pocketbase_collections.md` § Collections `recipe_reviews` et `recipe_stats`. Gate et finding : `.scratch/tracker/26-11-14_avis-recettes/clickthrough-09.md`, `.scratch/tracker/backlog/26-11-14_bug_moderation-avis-sans-ui.md`.

## 21. Review findings et triage (14-11)

Deux reviewers read-only sur `3f5f37dc..07d38d96` (standards et spec). Verdict global : code solide, invariants tenus, canon 208/1632 vert ; **un manque spec réel** (US 30, modération UI) et des findings mineurs, tous localisés. Les corrections retournent aux sessions de leur zone ; un commit par finding.

### Appliqués (revue)

| # | Finding | Ancre | Décision |
| --- | --- | --- | --- |
| S-F1 | Un échec d'écriture est présenté comme une indisponibilité de lecture | `RecipeReviewsStore` (`error` écrit par `save`/`remove`), `RecipeReviewsSection` (`readError`) | Séparer `readError` (posé par `load`) et `writeError` (posé par `save`/`remove`) ; la section ne lit que `readError`. Test « échec de création sur liste vide → alerte formulaire, pas de bandeau lecture ». |
| S-F2 | `save`/`remove` ne gardent pas l'identité après l'await | `RecipeReviewsStore` | Capturer l'identité au début ; ne committer `#myReviews` que si elle n'a pas changé. Test avec écriture différée + changement d'identité. |
| S-F3 | `aria-label` des étoiles de moyenne expose la valeur brute | `RatingStars` (lecture seule), `RecipeReviewsSection` | Formater le libellé à une décimale (ou passer `averageLabel`). Test d'accessibilité. |
| S-F4 | Compteurs faussés quand « mon avis » est hors de la page chargée | `RecipeReviewsStore` (`#upsertReview`, `remove`) | Ne pas incrémenter `totalItems` si l'avis existait déjà ; décrémenter sur suppression acceptée même si l'avis n'est pas dans `items`. Test > 10 avis avec avis personnel ancien. |
| S-F5 | Submit d'édition non gaté par `dirty` | `ReviewForm` | Ajouter `dirty` (rating/comment vs baseline) au `canSubmit` en édition ; aligne `docs/ui-conventions.md` sans contredire la spec. Test « save désactivé sans modification ». |
| S-F6 | Commentaires référençant des docs transitoires | `reviews.pb.js`, `review-digest.pb.js`, `review-digest-runner.js` | Remplacer par un renvoi durable (`docs/pocketbase_collections.md`, ADR 0013) ou supprimer. |
| P-F1 | US 30 — modération par l'auteur sans affordance UI | `RecipeReviewsSection`, `ReviewList`, `ReviewForm` | Ajouter l'action de suppression sur l'avis d'autrui quand l'utilisateur est `recipe.createdBy` ; confirmation via `ConfirmModal`, `allowWrite`, `reviewsStore.remove`, `statsStore.refresh`, toast. Test composant et `[!]` humain levé. L'entrée backlog est supprimée une fois livrée. |
| P-F2 | Un avis existant peut être vidé par un PATCH direct | `reviews.pb.js` (`onRecordUpdateRequest`) | Ajouter une garde serveur : après réinitialisation d'identité, refuser `rating = 0 && comment` blanc (400). Cas de probe « PATCH vide → 400, agrégat intact ». Mettre à jour l'ADR 0013. |
| P-F3 | En-tête « Pas encore de note / 0 avis » avant chargement | `RecipeReviewsSection` | Placeholder neutre ou squelette tant que `stats`/`reviews` sont en chargement ; état vide seulement après chargement. Test avec réponse retardée. |
| P-F4 | Règle `e.next()` absolue contredite par `tombstones.pb.js` | `docs/pocketbase_collections.md`, `tombstones.pb.js` | Ajouter `e.next()` aux handlers `AfterDeleteSuccess` de `tombstones.pb.js` (housekeeping) et compléter la liste du § 7 du rapport (`onRecordAfterDeleteSuccess`). La doc durable reste vraie. |
| P-F5 | Faits périmés du rapport et log de validation mort | `run.md` § 3, `issues/09` § Validation | Libeller le § 3 « état à la base `3f5f37dc` » ou corriger la ligne `pb-generated` ; pointer la validation du ticket 09 vers les logs du canon réellement utilisés. |
| P-F6 | Point de probe 11 (texte 2000) non prouvé | `scripts_dev/probe-reviews.ts` | Ajouter le cas 2000 accepté / 2001 refusé (400) sur create et update, ou clore le point comme couvert par le schéma + `maxlength`. |
| CONV-1 | `window.confirm` pour la suppression, hors convention du dépôt | `ReviewForm` | Remplacer par `ConfirmModal` (déjà utilisé partout) et l'utiliser aussi pour la modération. |

**Passe de correction du ticket 04 (stores avis)** — `S-F1`, `S-F2` et `S-F4` sont appliqués :

| # | Commit | Contrat livré | Test |
| --- | --- | --- | --- |
| S-F1 | `f8409e8d` | `readError` (écrit par `load`) séparé de `writeError` (écrit par `save`/`remove`) ; `RecipeReviewsSection` ne lit que `readError`. | « échec d'écriture sur liste vide → `writeError` seul, pas de `readError` ». |
| S-F2 | `1dc6d270` | Identité capturée avant l'await ; `save` ne commit `#myReviews` que si elle n'a pas changé ; `remove` garde la même condition avant d'effacer l'avis personnel. | Update différé + `setIdentity` : l'avis de l'ancien compte ne devient pas celui du nouveau ; le cache public reste à jour. |
| S-F4 | `cb5c7562` | `save` n'incrémente `totalItems` que si aucun avis personnel ne préexistait ; une édition hors page n'entre pas dans la liste ; `remove` décrémente dès l'acceptation serveur, même hors page. | 13 avis dont un avis personnel ancien hors page : total 13 après save, 12 après remove, liste à 10. |

**Passe de correction du ticket 05 (UI fiche recette)** — `S-F3`, `S-F5`, `P-F1`, `P-F3` et `CONV-1` sont appliqués (le manque US 30 est comblé par `P-F1`) :

| # | Commit | Contrat livré | Test |
| --- | --- | --- | --- |
| S-F3 | `21e083c8` | `RatingStars` formate son libellé lecture seule (une décimale, virgule française ; entier conservé) et accepte `label` ; la section passe « Note moyenne : 4,3 sur 5 ». | `RecipeReviewsSection` : `aria-label` de la moyenne sans valeur brute ; libellé d'un avis entier dans la liste. |
| S-F5 | `99c5cac2` | `ReviewForm` dérive `dirty` (rating/comment trimé vs baseline) et l'inclut dans `canSubmit` en édition : « Mettre à jour mon avis » désactivé sans modification. | « en édition, le save reste désactivé tant que rien n'a changé » (blanc ignoré, retour à la baseline). |
| P-F1 | `b10c867d` | `RecipeDetailPage` passe `recipeAuthorId` ; l'auteur voit la suppression sur l'avis d'autrui (jamais le sien, ni visiteur/non-auteur), confirmation `ConfirmModal`, `allowWrite`, `remove` + `refresh`, toast. | 6 tests section : auteur/non-auteur/visiteur, avis propre exclu, confirmation, annulation, hors ligne. |
| P-F3 | `185b7aae` | En-tête en squelette tant que `ensureLoaded()`/`load()` n'ont pas résolu ; état vide seulement ensuite ; stats indisponibles sans « Pas encore de note » ; liste `loaded` distingue attente et vide. | Réponses retardées (`deferFetch` + `getList` suspendu) : ni « Pas encore de note »/« 0 avis » ni état vide avant release. |
| CONV-1 | `2713b434` | Suppression de « mon avis » via `ConfirmModal` (plus de `window.confirm`) ; confirmation réutilisée pour la modération. | `ReviewForm` : annulation sans appel, confirmation → `ondelete` ; parcours section adapté au modal. |
| — | `5f88e9cc` | Doc durable : modération et états de chargement dans `docs/pocketbase_collections.md`. | — |

**Mesures.** `bunx vitest run src/lib/components/reviews` : 41 tests verts (logs `/tmp/agents/tests-reviews-ui-fix-{sf3,sf5,pf1,pf3,conv1}.log`) ; `bun run check` : 228 fichiers, 0 erreur, 0 warning (mêmes suffixes) ; `bun run check:cycles` : 568 fichiers (227 `.svelte`), 4 SCC tolérés, aucun nouveau cycle (`/tmp/agents/cycles-reviews-ui-fix-round.log`). Canon attendu au prochain run complet : **208 fichiers / 1641 tests** (+9).

**Passe de correction du ticket 03 (hooks avis)** — `P-F2`, `P-F6` et `S-F6` (volet `reviews.pb.js`) sont appliqués :

| # | Commit | Contrat livré | Test / verdict |
| --- | --- | --- | --- |
| P-F2 | `c64b6205` | `onRecordUpdateRequest` refuse en 400 (`BadRequestError`) un update qui laisse `rating ≤ 0` et un commentaire blanc après trim ; note seule et commentaire seul restent acceptés. ADR 0013 et doc durable à jour. | Probe : PATCH vide → 400 « Un avis ne peut pas être vide… », record `4`/commentaire intact, stats `(4,1,1)` ; PATCH note seule → 200 (`(0,0,1)`) ; PATCH commentaire seul → 200 (`(4,1,1)`). Log `/tmp/agents/probe-reviews-t03-pf2.log` — 37 vérifications, 0 FAIL. |
| P-F6 | `4a131f86` | Bornes du commentaire prouvées : 2000 accepté, 2001 refusé au create **et** à l'update ; aucune ligne créée, agrégat intact. | Probe : create 2001 → 400 `validation_max_text_constraint` ; create 2000 → 200, stats `(0,0,2)` ; PATCH 2001 → 400, commentaire conservé à 2000. Log `/tmp/agents/probe-reviews-t03-pf6.log` — 43 vérifications, 0 FAIL. |
| S-F6 | `65b3721c` | L'en-tête de `reviews.pb.js` renvoie à `docs/pocketbase_collections.md` et à l'ADR 0013 au lieu de la spec transitoire. | `node --check` vert ; aucune référence `spec §` restante dans le fichier. |

**Mesures de la passe.** `bun run check` : 228 fichiers, 0 erreur, 0 warning (`/tmp/agents/check-reviews-t03-fixround.log`). Aucun changement de schéma, de service ou d'UI ; le canon Vitest ne bouge pas (le probe n'est pas exécuté par Vitest). Probe rejoué deux fois sur copie jetable (`127.0.0.1:8091`, instance arrêtée après chaque passe) ; base dev 8090 jamais touchée.

**Passe de correction du ticket 08 (digest)** — `S-F6` (volet digest) est appliqué :

| # | Commit | Contrat livré | Vérification |
| --- | --- | --- | --- |
| S-F6 | `be2463b3` | En-têtes de `review-digest.pb.js` et `review-digest-runner.js` : renvoi vers `docs/pocketbase_collections.md` § Résumé quotidien et l'ADR 0013 au lieu de la spec et du ticket transitoires. Aucun changement de comportement. | `node --check` vert sur les deux fichiers ; aucune référence `ticket`/`spec §`/`.scratch` restante dans ces fichiers ; `bun fmt` 0 reformaté. |

### Confirmés sans changement

- **Préférence désactivée → curseur avancé** : autorisé par `Testing Decisions` seam 5 ; coût assumé (une écriture `users` par compte et par jour), à revoir dans la checklist S2 (batch / écriture si valeur changée).
- **`recipe_stats` à zéro non créée** : la spec demande de conserver une ligne existante à zéro, pas d'en créer une absente ; ADR 0013 le documente.
- **`getBaseUrl` exporté**, **`global-state-stub`**, **`reviewCount` prioritaire sur le total PB**, **duplication `escapeHtml`/`hasUniqueFieldError`**, **`softReset`** : confirmés conformes.
- **`authorName` avec repli email/chaîne vide** : conforme à la spec et à l'ADR ; point produit à garder en tête.

### Différés / humains

- **Mobile réel, impression réelle, navigateur croisé** : points `[!]` du ticket 09, gate `clickthrough-09.md` ; l'agent a mesuré 390×844 et `print:hidden` en émulation, sans valider le rendu visuel.
- **Email du digest sur mobile (US 32)** : template responsive (`max-width:600px`, styles inline) mais aucune validation visuelle ; à vérifier au déploiement S2, pas de finding code.
- **Suppression d'un compte porteur d'avis** : `recipe_reviews.createdBy` en `cascadeDelete: false` bloque la suppression ; politique de suppression/anonymisation hors spec → backlog `decision-archi`.
- **Écriture `users` quotidienne pour les comptes à préférence off** : coût accepté à l'échelle actuelle, à revoir au S2 → backlog `decision-archi` / note de déploiement.
- **S2 digest** : `ENKA_REVIEW_DIGEST_ENABLED`, `ENKA_BASE_URL`, `TZ` à porter dans la checklist de déploiement 1.8 / Dokploy (fait durable déjà dans `docs/pocketbase_collections.md`).

## 22. Clôture (14-11)

**Gates finaux au HEAD `7990fc72`.**

| Commande | Log | Verdict |
| --- | --- | --- |
| `cd svelte-app && bun run test` | `/tmp/agents/tests-reviews-final-head.log` | exit 0 — **208 fichiers / 1643 tests verts**, 134,63 s |
| `cd svelte-app && bun run check` | `/tmp/agents/check-reviews-final-head.log` | exit 0 — **228 fichiers, 0 erreur, 0 warning** |
| `bun run check` (racine) | `/tmp/agents/check-reviews-final-root.log` | exit 0 — filet TS vert |

**Revue.** Deux reviewers read-only (`3f5f37dc..07d38d96`) : code solide, un manque spec (US 30) et des findings mineurs. Tous les findings applicables ont été corrigés dans les sessions de zone — S-F1 à S-F6, P-F1 à P-F6, CONV-1. La modération par l'auteur est livrée (`b10c867d`) et son entrée backlog supprimée ; `tombstones.pb.js` chaîne désormais `e.next()` (`9a9d41b1`).

**Backlog ouvert.** `26-11-14_debt_suppression-compte-avis.md` (`decision-archi`, `someday`) et `26-11-14_debt_digest-curseur-comptes-off.md` (`decision-archi`, `light`). Aucun autre finding ouvert.

**Humain restant.** Mobile réel, impression réelle, navigateur croisé ; rejouer la modération à l'écran après `b10c867d` ; lisibilité de l'email du digest sur mobile au déploiement S2.

**Clôture.** Dossier de feature supprimé ; l'historique git (`3f5f37dc..`) est l'archive. Les décisions durables vivent dans `docs/adr/0013-recipe-reviews.md`, `CONTEXT.md`, `docs/svelte-app.md`, `docs/pocketbase_collections.md` et `docs/agents/domain.md`.
