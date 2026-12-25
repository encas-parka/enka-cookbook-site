# ADR 0032 — Cache mémoire hors sync : une primitive `createKeyedCache` par clé et identité

> Statut : accepté (25-12-2026). Complète
> [ADR 0013](0013-recipe-reviews.md) (lecture à la demande, hors sync),
> [ADR 0009](0009-cache-first-read-local-revision-and-error-channels.md)
> (modèle d'erreur à canaux), [ADR 0021](0021-barriere-identite-jeton.md)
> (barrière d'identité) et [ADR 0027](0027-pages-publiques-hors-sync.md)
> (pages publiques et demandes de contact hors sync). La règle opérante vit
> dans `svelte-app/src/lib/utils/keyed-cache.svelte.ts` et dans
> [`svelte-app.md`](../svelte-app.md) § Architecture — hors moteur de sync.

## Contexte

Le patron « lecture à la demande, hors moteur de sync » né avec ADR 0013 a été
repris par ADR 0027 (pages publiques, demandes de contact) et ADR 0029
(emprunteurs d'équipe). Six stores en portaient le même squelette à la main :
une `SvelteMap` par clé avec `fetchedAt`, un TTL de 60 s, un compteur de
lectures en vol par clé, une erreur de lecture par clé, une erreur d'écriture
unique, la garde d'identité au retour d'un `await` (valeur comme erreur
ignorées si l'identité a changé pendant le vol) et
`setIdentity`/`clearIdentity`/`softReset`.

Le recensement du 25-12-2026 :

- **trois clones complets** — `TeamPageStore`, `ContactRequestsStore`,
  `TeamBorrowersStore` (ce dernier le porte **deux fois** dans le même
  fichier : réglages et liste d'emprunteurs) ;
- **deux partiels** — `RecipeRevisionsStore`, `RecipeStatsStore` (TTL et map,
  pas d'identité) ;
- **le patron** — `RecipeReviewsStore` (canal de lecture unique, pagination,
  `#myReviews`).

La duplication avait commencé à dériver : forme de `#write` différente entre
`TeamPageStore` et `ContactRequestsStore`, message d'erreur d'écriture classifié
dans `TeamBorrowersStore` et brut ailleurs, canal de lecture `$state` unique
chez le patron et `SvelteMap` par clé dans les clones.

## Décision

1. **Factory `createKeyedCache<V>({ ttlMs, fetch })`** dans
   `svelte-app/src/lib/utils/keyed-cache.svelte.ts` — fichier `.svelte.ts` (les
   runes exigent ce suffixe), un objet de méthodes retourné, pas de classe ni
   d'héritage (précédent : `utils/scoped-init.svelte.ts::createScopedInit`).
   L'API : `value(key)`, `has(key)`, `load(key, { force })`, `setEntry(key,
   value)`, `invalidate(key)`, `readError(key)`, `isLoading(key)`,
   `captureIdentity()` / `isSameIdentity(captured)`, `setIdentity(userId)`,
   `clearIdentity()`, `softReset()`.
2. **Un cache par clé** : une instance porte une clé (`string`) et une valeur.
   `TeamBorrowersStore` en instancie deux (réglages, liste d'emprunteurs) ;
   `createKeyedCache` ne connaît pas le nombre de caches d'un store.
3. **La primitive possède la `SvelteMap` d'entrées, le TTL, le compteur en
   vol, `readError(key)` et la garde d'identité.** L'identité est capturée
   avant l'`await` ; la valeur comme l'erreur d'une identité quittée sont
   ignorées. La map n'est pas exposée : `setEntry(key, value)` remplace la
   valeur et réarme le TTL, `invalidate(key)` retire l'entrée (la clé redevient
   « non chargée »).
4. **Le canal d'erreur d'écriture reste au store** (`writeError`, unique par
   store) ; la primitive fournit `captureIdentity`/`isSameIdentity` pour que
   les écritures des stores gardent l'identité. Deux instances dans
   `TeamBorrowersStore` ne doivent pas produire deux canaux alors que l'UI en
   lit un. Le toast (`reportActionError` / `reportReadError`) reste le canal de
   l'**événement**, les canaux du store ceux de l'**état** (ADR 0009).
5. **`setEntry` efface `readError(key)`** — une valeur fraîche n'est pas en
   erreur de lecture — sans toucher l'erreur des autres clés ; `invalidate`
   laisse `readError` au canal `load`. L'ancien `#write` de
   `TeamBorrowersStore` effaçait l'erreur de lecture après une écriture
   réussie : ce comportement est donc préservé pour les trois stores.
6. **Trois clones complets seulement** — `TeamPageStore`,
   `ContactRequestsStore`, `TeamBorrowersStore` — migrés sur la primitive ;
   `RecipeReviewsStore`, `RecipeRevisionsStore` et `RecipeStatsStore` restent
   en l'état.

## Alternatives rejetées

- **Classe générique héritée** (`class TeamPageStore extends KeyedCache`) :
  impose une hiérarchie, alors que les méthodes métier restent propres à chaque
  store et que le dépôt a déjà un précédent de factory à runes.
- **Module de fonctions pures sans runes** : le store garderait la `SvelteMap`,
  les `$state` et la garde d'identité — la duplication resterait entière.
- **Primitive multi-canaux nommés** : complexité pour un seul store concerné
  (`TeamBorrowersStore`), alors qu'une instance par cache suffit.
- **Porter `writeError` dans la primitive** : `TeamBorrowersStore` aurait deux
  canaux d'écriture (un par instance) là où l'UI en lit un seul.
- **Migrer aussi les stores partiels et le patron** : formes différentes (canal
  de lecture unique, pagination, absence d'identité) qui imposeraient des
  options inutiles dans la primitive.
- **Mutualiser aussi l'écriture gardée** (try/catch + `writeError` des stores) :
  `writeError` est un canal d'état par store et la classification du message
  diffère encore (`writeErrorMessage` dans `TeamBorrowersStore`, `err.message`
  ailleurs) ; la duplication résiduelle est jugée acceptable pour l'instant.

## Conséquences

- Les trois stores ne portent plus que leurs méthodes métier et leur
  `writeError` ; le comportement de cache (fraîcheur, TTL, garde d'identité,
  `readError` par clé) se modifie à un seul endroit, et la garde d'identité
  est testée une fois (`keyed-cache.test.ts`).
- Les constantes TTL restent exportées par chaque store (`TEAM_PAGE_CACHE_TTL_MS`,
  `CONTACT_REQUESTS_CACHE_TTL_MS`, `BORROWER_SETTINGS_CACHE_TTL_MS`) et servent
  de paramètre `ttlMs`.
- Le log d'échec de lecture est générique (`[KeyedCache]` + clé) au lieu du
  préfixe par store.
- Les tests des stores gardent leurs cas métier (TTL, identité changée en vol,
  erreurs lecture/écriture, relecture forcée), sans réécriture.
- Aucun ajout au registre de sync, aucune table Dexie, aucun tombstone : la
  primitive reste un cache mémoire hors sync (ADR 0027).

## Conditions de réouverture

- **Un store hors sync a besoin de plusieurs caches par clé, d'un canal
  d'erreur par clé en écriture, ou d'un TTL par clé** : l'API de la primitive
  s'élargit à ce moment-là, pas avant.
- **Un quatrième clone complet** (ou la décision de migrer les partiels ou le
  patron) : la primitive est le point d'entrée.
- **La classification des messages d'écriture devient uniforme** ou une
  écriture gardée partagée est voulue : un helper d'écriture peut rejoindre
  `utils/`.
- **Un signal temps réel demande que la primitive porte autre chose que des
  lectures** : aujourd'hui un signal est un déclencheur externe qui appelle
  `load(key, { force: true })` (ADR 0027 amendé le 25-12-2026).

## Références

- Règle opérante : `svelte-app/src/lib/utils/keyed-cache.svelte.ts`.
- Stores branchés : `svelte-app/src/lib/stores/TeamPageStore.svelte.ts`,
  `ContactRequestsStore.svelte.ts`, `TeamBorrowersStore.svelte.ts`.
- Architecture SPA : [`svelte-app.md`](../svelte-app.md) § Architecture — hors
  moteur de sync.
