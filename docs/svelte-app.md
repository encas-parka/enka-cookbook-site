# svelte-app

Scope: référence stack de la SPA Svelte 5 (`svelte-app/`) — lire avant de toucher au code de l'app.
Maintenance: mettre à jour quand l'architecture, le routing ou les canons de check/test changent.

## Stack actuelle

Svelte 5 (runes `$state`/`$props`/`$derived`/`$derived.by`/`$effect`) · Vite · Tailwind v4 + DaisyUI · icônes `@lucide/svelte` (**jamais** `lucide-svelte`) · TipTap (éditeur markdown) · SuperJSON · PocketBase SDK · Dexie (IndexedDB).

## Architecture — 3 couches offline-first

```
PocketBase (remote)  ↔  db-sync (`src/lib/db-sync/`)  ↔  Dexie / IndexedDB  ↔  stores `*.svelte.ts`  ↔  composants
```

- Entrée unique : `import { createSyncCollection, bridgeToMap, db, pb } from "$lib/db-sync/pb-sync"`.
- `pb-collection.ts` : CRUD + delta sync (curseur `updated`) + SSE → Dexie. `aw-bridge.ts` : `bridgeToMap()` / `bridgeToMapFiltered()` (liveQuery Dexie → SvelteMap, granulaire) — comparaison par défaut du couple `(updated, _rev)`, où `_rev` est la révision locale d'une écriture optimiste (jamais envoyée à PocketBase, ADR 0009 §3), ou d'une clé `version` fournie par le store pour un champ dérivé hors record (`teams` y ajoute les noms expandus, qui changent sans bump d'`updated`). `use-live-query.svelte.ts` : hook one-shot.
- `realtime-supervisor.ts` (noyau pur, zéro import) + `realtime-transport.ts` (adaptateur SDK, seul émetteur de souscriptions avec l'exemption `locks`) + `session-realtime.ts` (instance de session, ouverture/fermeture, projection des signaux : `onSessionRealtimeStatus` up/down/null, `onSessionRealtimeReconnect`). `session-orchestrator.ts` : orchestration de session pilotée par le registre (`startSession` boot = login, `endSession` fermeture du signal → reset des déclarations → purge, resync débouncé qui rouvre le signal, `purgeIdentity`) — lifecycle realtime possédé par la session (ADR 0007, amendement 06-11) et auth câblé dans GlobalState. Les déclarations realtime naissent du **chemin de données** des participants (`loadCache` pour une portée de session, `setupRealtime`/`subscribe` pour une portée page) ; le registre ne porte plus que des capacités de données et l'orchestrateur ne fait que réconcilier le lot. Récupération 403 : `reset("auth-mismatch")` puis resync de constatation — le superviseur rejoue l'ensemble, le signal de connexion de l'adaptateur survit ; elle n'écrit aucun statut. Préambule de refresh proactif du token (marge 7 j) : `401` partout et `400` **uniquement** sur `authRefresh` (ou `response.code === 401`) → statut `expired` + modale bloquante via `onAuthError` ; un `400` de validation sur un fetch est une passe incomplète, jamais une expiration, et un échec réseau ne produit jamais `expired`. Contrat de souscription : `established` (indice de setup), `isRegistered()` (une déclaration de session existe encore) vs `isLive()` (socket haute + déclarations accusées ou en vol) — ADR 0007 §3-4 et ADR 0011 (amendement 06-11).
- Invariant des curseurs de session (porté par la couche via l'option `sessionCursor` de `createSyncCollection` : full de session à chaque début de session, filet TTL 24 h, plafond anti-horloge, `resetCursor` sur élargissement de grant en session, borne `epochFilter` du fetch complet) : [ADR 0001](adr/0001-delta-sync-cursor-invalidation.md).
- Détail des flux : `src/lib/db-sync/README.md`. Séquence de démarrage d'une session (boot authentifié, boot visiteur, login), déclencheurs et seuils de resync, contrat de statut : [flux-session.md](flux-session.md).
- Canaux d'erreur (ADR 0009 §4/§7) : transport → StatusBar + bannière de fraîcheur (`SyncFreshnessBanner`, alimentée par le verdict de passe de l'orchestrateur et par les issues de lecture de `runFetch`) ; action → toast/inline ; page non rendable → `#error` scopé ; boot fatal → écran `ERROR` avec `describeBootError` (message de démarrage, sans mention du cache). `describeSyncError` (`utils/sync-error-messages.ts`) traduit les échecs de sync ; la garde d'écriture hors ligne est unique (`utils/write-guard.svelte.ts`).
- État vide vs non chargé : les stores de session exposent `syncFailed` (`null` avant la première passe, `false` après une passe réussie, `true` après un échec) et `retry()`. Une page ou une carte n'affirme « Aucun … » qu'après `false` ; sinon elle montre le chargement ou `RetryNotice`. Le cache Dexie n'est pas masqué par `isInitialized`.
- **Hors moteur de sync (exceptions assumées)** : l'auth (`pb-auth`), les invitations (`pb-invitations`), les verrous (`pb-locks`), la résolution de comptes (`pb-users`), les avis (`pb-reviews`) et l'historique des recettes (`pb-recipe-revisions`) parlent directement à PocketBase. Pour les avis et notes, `services/pb-reviews.ts` alimente `RecipeReviewsStore` et `RecipeStatsStore` : caches mémoire par onglet (TTL 60 s, page de 10 avis), sans table Dexie, sans participant au registre, sans tombstone ni SSE. L'absence de ligne locale est l'état normal ; un rechargement vide le cache, un échec de lecture s'affiche inline. `recipe_revisions` suit le même modèle (ADR 0006) : `RecipeRevisionsStore` cache 60 s par recette, invalidation après une écriture de contenu, pas de Dexie/SSE/tombstone. Toute autre donnée de recette reste dans `RecipesStore`/Dexie. Décision : [ADR 0013](adr/0013-recipe-reviews.md).

## Pattern store (3-phase)

```typescript
await store.loadCache(); // Dexie → SvelteMap (bridge liveQuery) + déclaration realtime, AVANT tout réseau
await store.syncInitial(); // PB → Dexie (toggle #loading) ; variante silencieuse : syncRevalidate()
// resync : syncRevalidate() — les déclarations restent au superviseur
```

**Cache-first** : l'observation Dexie démarre dans `loadCache()` (stores de session), après la purge d'identité de l'orchestrateur et **avant** tout réseau — un boot hors ligne rend le cache. Elle est idempotente et n'est jamais relancée par une passe réseau ; `destroy()` la rend de nouveau armable. Pas de pont au constructeur pour un store à identité : il vivrait avant la purge au boot (ADR 0009 §1).

**Forme canonique d'un store à identité** (`TeamsStore`, `EventsStore`, `TeamdocsStore`, `MaterielStore`) — même vocabulaire, même cycle de vie :

- champ `#bridge: BridgeResult<T> | null = $state.raw(null)` (ou `#subscription` pour une observation multi-tables, `MaterielStore`) ;
- vue dérivée `$derived(this.#bridge?.map ?? EMPTY)` — constante vide module-level, jamais mutée ; pour une observation multi-tables (`MaterielStore`), `#raw = $state({ materiels, loans })` joue le même rôle, avec le même cycle `loadCache`/`destroy` ;
- `#observeCache()` idempotent, appelé **en tête** de `loadCache()` ;
- `purgeLocal()` laisse l'observation armée (re-scope d'identité) ; `destroy()` la désarme (`unsubscribe`, puis `null`).

Un store **public** (`RecipesStore`, `RecipeDataStore`) peut garder son pont au constructeur : ses tables ne sont jamais purgées aux transitions d'identité.

**Verdict d'init d'une page event** (ADR 0009 §2) : `initializeForEvent(eventId)` (`EventMaterielStore`, `EventTodosStore`) et `ProductsStore.initialize(eventId)` posent le scope et l'observation, exécutent le réseau, puis rendent `ready` (cache + réseau), `stale` (cache rendu, réseau en échec) ou `failed` (ni cache ni réseau). La page ne marque le périmètre que pour `ready`/`stale`, via `createScopedInit` (`$lib/utils/scoped-init.svelte.ts`) : un essai par id, `failed` laisse le périmètre non marqué et affiche `RetryNotice` relié à `store.retry(eventId)`. Le helper re-marque au succès du retry ; le resync de l'orchestrateur reste le retry automatique. Le type `InitVerdict` vit dans `stores/init-verdict.ts`.

Chaque store déclare **une fois** ses capacités de **données** de sync au registre (`syncRegistry.register(...)` dans son constructeur, wrapping des méthodes ci-dessus — ADR 0005, voir `db-sync/README.md` § Registre de sync). Le temps réel n'y figure pas : un store arme sa portée depuis son chemin de données (`loadCache` / `setupRealtime` / `subscribe`) et l'état se lit au superviseur (`peekSessionRealtime()`). L'orchestrateur de session (`db-sync/session-orchestrator.ts`, singleton câblé dans `GlobalState`) pilote boot/login/resync/purge par des requêtes du registre — **plus aucune liste nommée de stores** dans `App.svelte`/`GlobalState`/`main.ts` (la classe de bug « liste oubliée » est structurellement morte).

Checklist « ajouter un store » :

1. Créer la collection (`createSyncCollection`) dans le store.
2. Déclarer ses capacités de **données** **une fois** au registre dans le constructeur du singleton (wrapping des méthodes existantes ; `scope: "event-scoped"` si le fetch est scoppé par event — les phases de session l'ignorent, la revalidation y no-op hors scope actif). Sa portée realtime s'arme depuis le chemin de données (`loadCache` ou le flux de page), pas depuis le registre.
3. **Inscrire l'import du module dans le module d'amorçage** `src/lib/stores/register-sync-stores.ts` (side-effect nu). Sans lui le store n'est pas évalué avant `startSession` — son participant est invisible pour l'orchestrateur ; le cycle MaterielStore ⇄ EventMaterielStore ne résout que depuis ce point d'entrée déterministe (ne pas réordonner le module).
4. Le test d'architecture (`db-sync/__tests__/architecture.test.ts`) couvre l'oubli : il n'importe QUE le module d'amorçage et affirme l'**égalité** du registre avec l'inventaire attendu (13 collections + 2 participants hors collection, `joinLinks-cache` et `user-topics`) — un store absent de l'amorçage rougit, une collection sans participant aussi.
5. Champ tableau éditable concurremment (JSON d'event) : déclarer sa stratégie de merge (`mergeStrategies`, write-side — `db-sync/README.md` § mergeByKey) **ou** passer la donnée en collection à lignes ; toute écriture destructrice du champ passe `update(…, { merge: false })` (l'union ne sait pas exprimer un retrait).

`destroy()` (logout) : `bridge.subscription.unsubscribe()` + `collection.unsubscribeAll()` + `clearLocal()`. La purge d'identité passe par l'orchestrateur (`withCapability("purgeLocal")`), câblée dans `GlobalState`.

## Routing — sv-router

- Routes : `src/lib/router/routes.ts` (lazy `import()`), guards : `authGuard`, `eventGuard` (`src/lib/router/guards.ts`).
- Publiques : `/`, `/recipe`, `/recipe/:uuid`, `/join/:linkId` (magic link), `/verify-email`, `/reset-password`.
- Privées (authGuard) : `/dashboard/*`, `/recipe/my/*`, `/recipe/new`, `/recipe/:uuid/edit`, `/recipe/:uuid/duplicate`, `/eventList`, `/createdocument/*`, `/editdocument/*`, `/documents/*`.
- Events (eventGuard : auth + cache + **matérialisation de la cible** via `eventsStore.ensureEvent`, attente bornée ~2,5 s) : `/event/:id/*`. Le guard garantit l'entité au montage, pas la réactivité du composant : une page event lit `currentEvent` en dépendance (`$derived` + effet qui attend son arrivée), jamais en lecture unique non trackée. Catch-all 404 en dernier.
- Invariant des pages event : **init par id, jamais par montage** — sv-router réutilise le composant entre `/event/A` et `/event/B`, donc un one-shot (init, lock, chargement) se keye sur `eventId`, avec un effet de cleanup qui libère lock et SSE au changement d'id (`EventEditPage` : sans lui, B serait édité puis sauvé sous le verrou de A ; un `$effect` de cleanup doit **lire** `eventId` dans son corps, sinon il ne rejoue jamais). Le verrou d'édition est péri-entité éditable : `event_*` dans EventEditPage, `recipe_*` dans RecipeEditPage, `doc_*` dans les pages document — **jamais** sur todos ni materiel (éditions rapides sans verrou). Un futur layout `/event/:id` porterait event + readiness, pas le lock.
- Deux formes de ce keying, selon l'entité : effet de cycle de vie (EventEditPage, dont l'état se resynchronise avec l'arrivée de la donnée) ou **remontage explicite par `{#key}` dans un wrapper de route** (`EditDocumentRoute`, `RecipeEditRoute`, `EventDocumentEditRoute` : pages entièrement one-shot — draft, snapshot, lock, heartbeat — le montage redevient réel et `onMount`/`onDestroy` existants suffisent). Le motif de route est ce qui compte : toute route à paramètre d'entité éditable est concernée.
- Piège : `hooks` n'est lu par sv-router que sur les **objets** de route (`{ hooks, "/": comp }`) — attaché à la fonction composant (`(component as any).hooks`), il est **silencieusement ignoré** (route sans guard). Épinglé par `src/lib/router/__tests__/guards.test.ts` ; les guards centralisent redirect + feedback (`requireAuth`), avant tout accès au cache.
- Guard refusé : `requireAuth` ouvre la modale de connexion en mémorisant le `pathname` visé (`authModal.pendingPath`) puis redirige sur `/` — pas de toast d'erreur, la modale porte le feedback. `openAuthModal()` (header, home, reset) efface l'intention ; elle est à usage unique (`consumePendingPath()`).
- Post-login (`App.handleLoginSuccess`) : `globalState.refreshAuthAfterLogin()` résout au **cache local prêt** (purge d'identité + `loadCache`) et c'est là que la navigation part — cible = intention mémorisée, sinon `/dashboard` (push). La phase réseau (fetch + realtime) continue derrière la navigation ; son issue est exposée par `globalState.hydration` (`false` = sync incomplète, session conservée en mode hors ligne) et porte le toast de fin de sync. Les chemins construits à l'exécution passent par `navigateTo()` (`router/index.ts`).

## Conventions

- Ordre du `<script>` : imports → types → `$props()` → `$state` → `$derived` → `$effect` → fonctions.
- Icônes : `@lucide/svelte` — taille par prop numérique `size={n}` (px) ; classes `size-*` réservées aux icônes responsive (ex. `size-4 md:size-5`).
- Header de page : `PageHeader` (N0, L1 titre + badge + dates / L2 contexte / L3 actions), dates via `formatDateRange` — convention `docs/ui-conventions.md` § Header de page.
- Types de matériel : source unique `getMaterielTypeConfig` (label, badge, couleurs, **icône**) + `MATERIEL_TYPE_ORDER` — jamais de mapping local. Regroupement par type : `MaterielTypeGroup` (en-tête compact desktop statique / accordéon mobile à état `openType` possédé par le parent) ; rangées de lecture d'emprunt : `LoanItemReadRow`. Vocabulaire des libellés encore double côté emprunt (`loanTypeLabel`) — backlog libellés.
- Phases d'emprunt : libellés et badges via `getLoanPhaseConfig` / `getLoanPhaseLabel` (`utils/materiel.utils`) — jamais de mapping local.
- Opérations async post-modal : `toastService.track()` (`$lib/services/toast.service.svelte`).
- Échec d'action (écriture) : `reportActionError(err, { resolveDomainMessage, context })`
  (`$lib/utils/report-action-error`) — résolveur métier → `describeActionError`
  → repli unique, un toast, détail en console, message rendu pour l'inline.
  Dans un résolveur de `toastService.track` (toast déjà en vol) : la même
  résolution sans second toast, `resolveXWriteError(err) ?? describeActionError(err)`.
- Échec de lecture : `reportReadError(err, { context })`
  (`$lib/utils/report-read-error`) — vocabulaire de synchronisation
  (`describeSyncError`), jamais celui de l'écriture.
  Jamais `err.message` dans un toast ni d'`alert()` (test structurel
  `src/__tests__/error-feedback-boundary.test.ts`). Les refus de validation
  locale restent des `toastService.error("…")` littéraux : leur message est
  l'information, pas un repli.
- Création idempotente : tout `create` d'écran porte une clé d'intention (`IntentKey`, `$lib/db-sync/intent-key`) passée au store ; la primitive `createWithIntent` en fait l'id client et relit sous la clé après un échec ambigu. La clé appartient à l'écran (`clear()` au succès), en mémoire pour les flux anodins, en `sessionStorage` pour les flux coûteux — le scope porte la cible (événement, équipe, facture), le slot l'identité de ligne (`intentSlot`), jamais sa position. Détail : `db-sync/README.md` § Seam d'idempotence de création.
- Jamais copier de données store dans un état local — toujours `$derived`. Fichiers en kebab-case, stores en singletons importés directement.
- Partage recette ↔ event : `lib/recipes/recipe-event-sharing.ts` est le point unique — `canEditRecipe` (miroir de l'`updateRule` : auteur, `permissionWrite`, participant d'un event lié), fork d'event (détection serveur par racine + event, label `v{n}-ev-…`, menu réécrit sous verrou), lien explicite (`eventIds` + entrée non datée), retrait (révocation immédiate), scan des events `proposition`/`confirmed` référençants. Le fork et le lien laissent remonter `ResourceLockedError` et `RecordWriteDeniedError` ; les surfaces d'action décident du message. Verrou d'édition : `hasMultiplePotentialEditors` — toute recette liée à un event passe par `locks` (participants non énumérables côté client), le smart lock mono-éditeur ne vaut que sans event et avec `permissionWrite.length ≤ 1`. Dans l'éditeur de recette, une libération est définitive pour le montage (latch `lockReleased`) : il ne reprend jamais le verrou sur le SSE de libération, et une acquisition en vol après démontage rend le verrou immédiatement. Ce contrat est **local à cette page** : les éditeurs de documents et d'événement portent leur propre cycle de vie, non aligné.
- Contexte event sur la fiche et l'éditeur : convention unique `?event=<id>` portée par `lib/recipes/recipe-links.ts` (cartes event, fiche, éditeur, duplication). Les deux pages ramènent à l'onglet Recettes de l'event via `PageBack` ; la duplication propage le contexte et la fiche/éditeur le conservent après sauvegarde. Un event invisible (règle participant) ne casse pas l'affichage : la section partage rend une entrée neutre. Navigation programmatique : `navigateTo` sépare `pathname` et query avant `navigate` (contrat sv-router) — un `href` complet est accepté et la query ne pollue jamais `route.params`.
- Section « Qui peut modifier » (`RecipePermissionsManager`) : auteur, collaborateurs `permissionWrite`, chips des `eventIds` **lus dans le record** (jamais recopiés) ; en lecture sur la fiche (`readOnly`), éditable dans l'éditeur. La gestion (collaborateurs, ajout/retrait d'event) est réservée à l'auteur — les autres éditeurs la voient en lecture seule. Le rattrapage « Lier à un événement » (events `proposition`/`confirmed` de l'auteur) passe par `linkRecipeToEvent`.
- Historique recette : `services/pb-recipe-revisions.ts` lit `recipe_revisions` à la demande (expand `userId` best-effort, attribution résolue par `resolveUserNames`), `RecipeRevisionsStore` cache 60 s par recette. Le revert passe par `lib/recipes/recipe-revision.ts` : payload **contenu seul** (identité, `permissionWrite`, `eventIds`, champs système et `lockedBy` filtrés), update ordinaire qui crée sa propre révision. Rétention : tout conserver.
- Suppression d'une recette : `RecipeDeleteModal` avertit avec `findEventsReferencingRecipe` avant l'appel ; le hook serveur reste autoritaire (refus 400 si un event `proposition`/`confirmed` la référence). Le message de refus est possédé par l'app (`resolveRecipeDeleteError`), jamais le texte serveur.
- Dates de prêt (`materiel_loan.startDate`/`endDate`) : jours sans heure. Les comparer via `toInputDate` et le jour local (`todayInputDate`), jamais via `new Date("YYYY-MM-DD")` en UTC — un prêt qui se termine aujourd'hui reste en cours, il ne bascule en retard qu'au jour suivant. L'arithmétique de journée passe par `addCalendarDays`. Le statut « En retard » se lit sur `endDate` ; `expectedReturnDate` ne le supprime pas — elle pilote la disponibilité.
- Jamais un sync (ni une écriture Dexie) déclenché depuis un `$effect` qui lit aussi ces données : cycle lecture→écriture = boucle de sync (CreateLoanModal, 22-10). Déclencheurs valides : handler, `onMount`, orchestrateur `main.ts` — ou `untrack()` + garde d'ouverture si l'effet est le point d'entrée voulu. La fraîcheur en session vient du SSE et de l'orchestrateur de resync, pas des composants.
- Timer programmé par un `$effect` (focus différé, debounce visuel) : **retourner son `clearTimeout`** depuis l'effet — sinon il survit au démontage et, en test, tire après la destruction de `document` par jsdom (`ReferenceError` non gérée → run rouge alors que tous les tests passent). Timer armé depuis un handler : id stocké, `clearTimeout` avant ré-armement et `onDestroy`.

## Typage

- `src/lib/types/pb-generated.ts` = vérité du schéma PB (pocketbase-typegen, **ne pas modifier à la main**, régénérer via `bun run generate-types`). Les valeurs d'enum (select) n'existent qu'ici, en `as const`.
- Les shapes JSON métier (`events.meals`, `recipes.ingredients/astuces`, `products.store`, `recipe_revisions.snapshot` typé `RecipeRevisionSnapshot`) sont typées dans `pb.d.ts` — le typegen les produit en `unknown`. Toute nouvelle collection JSON doit y être typée, sinon résurrection du cluster `{}`/`unknown` au `check-legacy`. Les parse fns acceptent le natif PB + le legacy `string[]`. Les todos ne sont plus un JSON d'event : la collection `event_todos` est typée dans `pb-generated.ts` et `pb.d.ts`.
- Les record types applicatifs (`Materiel`, `MaterielLoan`, …) dans `pb.d.ts` sont alignés **à la main** sur `pb-generated.ts` : `generate-types` ne les touche pas. Tout champ ajouté au schéma doit y être répercuté à la main, sinon il reste invisible côté app malgré une regen verte.

## Build & dev

- `bun run build` → `svelte-app/dist/`, base `/` en dev comme en prod, chunks manuels `@lucide/svelte` + `pocketbase`, minify esbuild.
- Pas de proxy : les assets (`/icons/`, `/images/`, `/fonts/`, PWA) sont servis depuis `svelte-app/public/` en dev comme au build (toolchain Hugo supprimée 16-10).
- `bun run format` / `bun run format:check` (depuis la racine) : `bun fmt` (natif bun 1.4.4, remplace prettier) sur tout le repo, config `bunfig.toml` `[fmt]` + `.prettierignore` (toujours lu). Tri Tailwind activé : ordre canonique Tailwind **sans contexte daisyUI** (pas d'équivalent de `tailwindStylesheet`) — normalisation one-shot des `.svelte` le 24-10 (ordre d'attributs `class` uniquement, cascade CSS inchangée). Le tri ne s'engage que là où `tailwindcss` se résout depuis le fichier (sous `svelte-app/`).

## Canons de vérification

- `bun run check` = svelte-check-native : a11y/runes/compile — **ne voit PAS les erreurs de type** (mesuré 06-10).
- `bun run check-legacy` = vrai audit type (svelte-check) — raisonner par diff par fichier (dette préexistante ~193 erreurs au 06-10, à ne pas attendre à 0).
- `bun run test` = vitest. `resolve.conditions: ["browser"]` dans `vitest.config.ts` **obligatoire** (réactivité Svelte 5 en test) ; `@vitest-environment jsdom` par docblock ; faux SDK PocketBase : `src/lib/stores/__tests__/harness/stub-pb.ts` (dates `YYYY-MM-DD HH:mm:ss.SSSZ`, évaluation lexicale du delta). Son contrat est épinglé par `harness/stub-pb.test.ts` : lot transactionnel dont l'échec d'une sous-requête n'en committe aucune (`failNextBatch({ at })` / `failBatchAt(collection, index)`, enveloppe `Batch transaction failed.`), conflit d'id client non absorbé, relations/index uniques opt-in (`defineRelations`/`defineUniqueIndexes`, les références faibles en texte restent libres), filtres d'abonnement évalués à l'`emit` par l'évaluateur lexical des listes, `getFullList` pilotable (`deferFetch(collection)` le retient jusqu'à `release()`, `fetchCalls(collection)` journalise chaque départ avec son filtre). Limites (réseau, cycle de vie SSE/`pb.realtime`, règles API, `fields`/`expand`) listées en tête du stub ; l'instance est atteignable depuis tout test via `currentFakePb()`.
- **Test d'architecture — périmètre temps réel** : `db-sync/__tests__/architecture.test.ts` (describe « périmètre des souscriptions temps réel ») énumère les sites `realtime.subscribe(` et `collection(...).subscribe(` de `src/` — **quel que soit le récepteur** (`pb`, `this.#client`, une variable) — et rougit sur tout site absent de la liste classée. Le scan normalise les blancs avant de matcher — les appels multilignes (`pbClient\n.collection(...)\n.subscribe(`) échappent à un grep ligne-à-ligne (piège mesuré). Inventaire final : deux sites de `realtime-transport.ts` (`#register`, `#armSignal`) plus l'exemption `locks`. Chaque site est **ancré sur son symbole** (définition trouvée dans la source, appel de souscription dans une fenêtre de contexte) : un site déplacé hors de son symbole rougit. `liveQuery` et `presence` sont exclus par la forme du récepteur, avec contre-épreuve dans la suite ; une assertion séparée épingle l'extractibilité (noyau sans import, adaptateur n'important que le noyau).
- **Coût d'exécution** : `test.pool: "threads"` (défaut Vitest 5 = `forks`) — 121,9 s contre 155,8 s sur 1508 tests, le gain venant du démarrage des workers, pas d'un partage de modules. `isolate: false` est rejeté malgré ses 38 s : il laisse fuiter les mocks de module (`vi.restoreAllMocks()` ne les restaure pas) et les singletons — 26 fichiers / 84 tests rouges. Un module natif en test imposerait le retour à `forks`.
- **Signaux de session temps réel** : `stores/__tests__/session-realtime-signals.test.ts` épingle la projection `onSessionRealtimeStatus` (`up` à chaque `PB_CONNECT`, `down` débouncé, `null` à la fermeture) et `onSessionRealtimeReconnect` (reconnexions après la première, re-consommées par `closeSessionRealtime`), sur le faux `RealtimeService` partagé.
- **Conformité temps réel (SDK client, sans serveur)** : `db-sync/__tests__/realtime-sdk-conformance.test.ts` part du `RealtimeService` **réel** (SDK 0.28.1) — `Client` neuf (jamais le singleton `pb`, dont l'`afterSend` est câblé sur la présence), `EventSource` de test par `vi.stubGlobal`, faux `fetch` injecté par `beforeSend` (le POST `/api/realtime` n'accepte pas d'option `fetch`) ; une requête hors `POST /api/realtime` fait échouer le harnais bruyamment. Fake timers (`vi.useFakeTimers`) : le backoff de reconnexion se pilote par `advanceTimersByTime(200)`, aucun test n'attend un vrai timer ; les attentes async passent par `vi.waitFor`. Coût : ~0,5 s, 7 cas. Épingle la gestion client (un seul `EventSource` ; corps `{clientId, subscriptions}` et suffixe `?options=` ; `204` couvre la liste entière ; `4xx` sur connexion établie sans déconnexion ; reconnexion = map entière ; listener d'un `subscribe` rejeté conservé ; issue de lot = `lastSentSubscriptions` + promesses). Les faits **serveur** (204 pour la liste, `isSameAuth`, filtres, plafonds) restent ceux de l'ADR 0011 mesurés sur PB 0.37.5 ; la passe click-through à deux navigateurs du 06-11, jouée sur le runtime 0.41.1, n'a montré aucun écart — la re-mesure formelle reste due à la prochaine montée de version.
- **Modules `pb_hooks/lib` testés depuis Vitest** : le test importe le module réel (modèle `materiel-delete-guard.test.ts`), mais un `require()` relatif entre deux modules de `lib/` échoue sous Vitest — le projet est `type: module`, Node traite le `.js` requis comme ESM (`module is not defined in ES module scope`). Garder chaque module autonome (dupliquer un helper pur, ex. `escapeHtml` dans `review-digest.js`) ou n'en charger qu'un ; le `require()` reste valable dans le JSVM.
- **Déclarations realtime en test** : les déclarations naissent du chemin de données des participants (`loadCache` au boot/login, `setupRealtime`/`subscribe` à l'ouverture d'une portée page) ; l'orchestrateur réconcilie sans attendre le POST (une soumission en vol n'est pas morte, ADR 0011). Un test qui simule une livraison SSE juste après `hydration` doit donc laisser un tour au lot (`await waitForTick(1)`) avant d'`emit` — sinon l'écouteur n'est pas encore branché et l'événement se perd. Entre deux cas, vider les déclarations (`resetSessionRealtime("logout")`) : le foyer de session vit au module.
- **Cycles d'import** : `bun run check:cycles` (racine) ou `bun scripts/check-cycles.ts` dans `svelte-app/`. Lit les imports des `.svelte` via `svelte/compiler` — ce que `madge` et `dpdm` ne savent pas faire —, exclut les `import()` dynamiques (les compter fabrique une SCC fantôme de 135 fichiers : `routes.ts` charge ses pages en lazy) et classe `type-only` ce qui est effacé à la compilation. Seuls les cycles **runtime** absents de `scripts/cycles-baseline.json` font échouer la commande. La baseline se relit, chaque entrée porte sa justification ; une entrée devenue inutile est signalée (jamais supprimée d'office). Fixtures de non-régression : `bun run test:cycles`.
- **Tests composants** (ADR 0004) : requis pour tout composant porteur d'un contrat de données — écriture déclenchée depuis l'UI, affichage d'état dérivé **à conséquence**, validation dirty/save ; pas pour la présentation pure. Outils : `mountSvelte` (`src/lib/test/mount-svelte.ts`, zéro dépendance) + `@testing-library/user-event` ; `window.matchMedia` est stubé au harness setup (requis par `svelte/reactivity/window`). Pièges jsdom : un seul événement délégué fiable par montage sur un composant qui réassigne une prop `$bindable` → un scénario d'interaction par montage, état initial via props ; quand l'état est possédé par la page (filtres de page), plusieurs clics dans un même montage restent fiables — le piège ne vise que le composant qui réassigne lui-même la prop ; **un clic qui change l'état planifie le re-rendu** — `flushSync()` après le clic (ou attente par condition) avant toute lecture du DOM, `setInputValue` ne flush que sa propre saisie ; la cohérence visuelle reste à la passe click-through (jsdom ne fait pas de layout).
- **Procédure d'attente dans les tests** : une propagation positive (update optimiste + liveQuery + bridge) s'attend par **condition (polling)**, jamais par un nombre de ticks figé — `waitForCondition` (`harness/wait-for-condition.ts`) ; tests composants : passer `flushSync` en 4ᵉ argument, tests store : l'appel direct suffit. La condition peut être **asynchrone** (lecture Dexie). Elle vise l'état que l'opération testée consomme elle-même, pas un état voisin (mesuré : `deleteLoan` lit `getLoanById().eventId` — attendre la seule projection laissait le prêt local non propagé et les projections survivaient). Une assertion d'absence (« rien ne doit arriver ») garde un budget de `waitForTick` borné et commenté ; un tour de souscription realtime avant `emit` est le seul autre usage légitime (cf. « Déclarations realtime en test »). `waitForTick` ne sert jamais à attendre une propagation positive.
- **Gate de valeur d'un test composant** (ADR 0004) : trois questions avant d'écrire — quel bug concret il empêche ; contrat de données/comportement ou présentation ; le test survivrait-il à un refactor sans changement de comportement. Un libellé, un placeholder, un tooltip ou une classe CSS décorative ne sont pas des contrats : un seul test de page si le produit en fait un contrat explicite, jamais une assertion dupliquée par composant. Les tests existants se classent garder / réécrire / fusionner / supprimer ; une assertion de copie ne doit pas rougir la suite pour un changement de wording.
- **Sélecteurs des tests de parcours** : trouver par le rôle, un `aria-label`, un titre sémantique (`role="heading"`), un marqueur stable (`data-section` sur `Fieldset`, `data-value` sur `CheckboxBadge`, `data-action`, `data-sort`, `data-facet`/`data-value` sur les badges de filtre, `data-count`/`data-subtitle` sur un compteur) ou un libellé issu de la configuration (`getMaterielTypeConfig().label`). La clé métier brute (`electronic`, `to_check`) est préférée au libellé quand les deux existent ; le libellé ne sert qu'à asserter le contenu rendu. Jamais par une classe CSS, un placeholder, un `title`/tooltip ou un libellé recopié. Une copie d'action (« Enregistrer ») reste un localisateur d'accessibilité tolérable, jamais une assertion ; un composant porteur d'un contrat de données expose le marqueur stable minimal plutôt qu'une structure de classes. Un `aria-label` ne remplace pas le nom accessible d'un bouton qui porte une valeur visible (compteur) : viser alors un `data-*`. Un marqueur ciblé doit rester unique dans l'état testé ; sinon le scoper ou lui donner un `data-*` distinct.
- **Stub toast partagé** : `vi.mock("$lib/services/toast.service.svelte", …)` avec factory `mockToastService()` de `$lib/test/toast-stub` (import dynamique — hoisting) ; mêmes instances via `toastStub` pour les assertions, `toastStub.reset()` en beforeEach, `track` transparent. Le stub est mocké module-wise : tout composant qui l'importe en dépendance transitique (ex. `write-guard` → `allowWrite`) est couvert par le même mock.
- **Fabrique `eventsStore`** : `stores/__tests__/harness/mock-events-store.ts` (`mockEventsStoreModule`) retourne un **objet neuf** — les overrides sont copiés à l'évaluation du factory, pas partagés. Un test qui mute des scalaires hoisted entre deux cas (`count`, `syncFailed`…) doit fusionner les méthodes de contrat dans l'objet vivant (`Object.assign(hoisted, mockEventsStoreModule().eventsStore)`) : la copie figerait ces scalaires à leur valeur d'import (mesuré sur `ExternalEventsCard`, 2 rouges). Les overrides non-contrat restent les mêmes instances ; `getEventById` et `canUserEditEvent` sont enveloppés dans un nouveau `vi.fn` (les appels restent enregistrés sur la fonction passée, mais l'identité de l'instance exportée change). Si l'objet hoisted porte déjà une méthode de contrat, la passer à la fabrique ou la réassigner sélectivement : `Object.assign` l'écraserait.
- **Pages à précondition de mount** : une page qui exige l'entité au mount et navigue sinon (« introuvable ») ne se monte pas sur un store froid — en test, chauffer le store avant `mountSvelte` (seed → `initialize()` → attente de l'entité dans le cache par `waitForCondition`), en mimant l'état réel où l'orchestrateur a déjà initialisé le store. Mesuré sur `EventDocumentEditPage` (lot gate document, 08-11) : `initialize()` résout avant l'émission liveQuery du bridge (« Sync terminé : 0 documents »), la lecture unique au mount rate l'entité alors déjà en Dexie.
- **Layout de route en test** : un montage d'`EventLayout` doit fournir `route.pathname` au mock de `$lib/router` (en plus de `params.id`) — `EventTabs` y lit l'onglet actif ; la sous-page peut rester un snippet inerte quand le contrat testé vit dans le layout (décision RSVP du bandeau, par exemple).
- **Assertions textuelles vs inputs** : une valeur dans un `<input>` lié n'existe pas dans `textContent` — attendre un marqueur agnostique du mode rendu (`.tabs`, une notice) plutôt que le titre/contenu quand la page peut s'ouvrir en édition. TipTap (`MarkdownEditorAdvanced`) monte correctement en jsdom : ne pas le mocker préventivement.
- **Pièges de page mesurés** : `LeftPanel` portale son drawer quand `globalState.isDesktop` est faux — monter la session en desktop pour que les filtres soient dans la cible montée (sinon les requêtes DOM sur la sidebar échouent) ; `EventEditPage` arme son édition via `startEditing()` — attendre le mode édition (bouton Enregistrer rendu) puis l'état dirty (bouton actif) avant de saisir, une saisie précoce est perdue.
- **Remontée `$bindable` en test composant** : `mount()` n'écrit pas en retour les réassignations `$bindable` sur l'objet props brut. Passer un proxy `$state` — helper `bindableProps` (`$lib/test/bindable-props.svelte.ts`) — et y mettre TOUTES les props : étaler le proxy dans un littéral (`{...holder}`) recopie les valeurs dans un objet brut et rompt la remontée. (Le patron MaterielFilters n'y est pas soumis : il mute une propriété d'un objet imbriqué partagé.) Fait mesuré (sonde lot 5) : une réassignation **imbriquée** (`recipe.astuces = [...]`) se lit sur le proxy, pas sur l'objet brut passé en fixture → asserter `holder.recipe.…`, jamais la variable fixture. Et un bind sur un objet brut ne re-rend pas (les compteurs de caractères restent figés) : le holder est aussi requis pour tout état dérivé affiché.
- **Stubs jsdom** (`src/lib/stores/__tests__/harness/setup.ts`) : `matchMedia`, `scrollIntoView`, `IntersectionObserver` (sv-router), `getAnimations` — Svelte l'appelle pour `animate:flip` dès qu'une liste à clés est réordonnée ou raccourcie — et `Element.prototype.animate`, appelé par `transition:` (ex. `fade` au montage d'une page) ; réponses neutres, aucune animation mesurable en jsdom.
- **Helper modale** : `$lib/test/__tests__/modal-harness.ts` — `openModal` (monte `isOpen: true`, vérifie le `[role="dialog"]` rendu en place, pas de portal), `expectModalClosed`, `pressEscape` (window keydown, canal réel de ModalContainer), `confirmModalClose`/`cancelModalClose` (sous-dialogue de garde). Contrat : la garde `hasUnsavedChanges` ne s'arme que sur Échap — les boutons du contenu appellent le handler du composant ; viser les boutons, jamais document.body.
- **Confirm natif** (suppressions, `UnsavedChangesGuard`/`PermissionsManager`/`ProductModalState`) : `vi.spyOn(window, "confirm").mockReturnValue(true)` posé dans le test, restauré par `vi.restoreAllMocks()` ; `ConfirmModal`, elle, est une modale Svelte pilotable par boutons — pas de spy.
- Preuve « zéro écriture » au transport factice : `vi.spyOn(fakePb, "collection")` posé mid-test pour capter les updates émis (pattern `rejectEventMaterielWrites` / `trackMaterielUpdates` des tests store materiel). Le stub ne journalise pas les mutations `collection()` ; les routes custom `pb.send` sont journalisées dans `sendCalls` (contrat : `harness/stub-pb.test.ts`).

## Parcours compte (suppression) — lot 2

Le socle serveur ([ADR 0014](adr/0014-suppression-de-compte.md)) et le parcours
UI sont livrés ; la page compte ne porte que le geste et le rendu, aucune
règle — le refus reste autoritaire au serveur (`onRecordDelete`), la modale ne
recalcule aucun bloqueur.

- **Service** `services/pb-account-deletion.ts` (seule couche qui parle à
  l'audit) : `fetchDeletionAudit()` (`GET
/api/enka/account-deletion-audit` → `{ blockers, warnings }`, entrées
  `{ kind, id, label }` avec `kind` ∈ `active_loan`,
  `team_without_successor`, `owned_materiel`, `team_deleted` ; libellés prêts
  à afficher, présents dans les deux branches refus comme proceed),
  `verifyPassword()` (`authWithPassword` dédié : même identité, transition
  idempotente pour GlobalState, aucun chemin de login ni store d'identité
  muté ; échec → `false` sans toucher l'authStore), `deleteAccount()`
  (`pb.collection("users").delete` sans try/catch : l'appelant distingue 400
  (refus métier) / 404 (déjà parti) / autres via `status`). La désignation du
  successeur n'y vit pas : c'est une écriture `teams` ordinaire, portée par
  le moteur de sync du store (`TeamsStore.transferOwnership`, ADR 0012).
- **Modale** `components/account/AccountDeletionModal.svelte` : machine à
  états `$state` `consequences` → `resolve` → `confirm`, composition
  ModalContainer/Header/Content/Footer. Étape 2 : fetch d'audit au passage
  (spinner `loading-sm`) ; bloqueurs — prêts à clôturer (liste des `label`,
  aucun geste) et équipe dernier owner → select des candidats **moins
  l'utilisateur** (`teamsStore.getSuccessorCandidates`, cache enrichi avec
  les noms puis `fetchTeam` en interne) + « Désigner » →
  `teamsStore.transferOwnership` (écrit `owners = [successeur]` seulement si
  le compte est le dernier owner, puis revalidation full) → refetch de
  l'audit — et avertissements (`owned_materiel`, `team_deleted`, seuls kinds
  rendus) ; une résolution de candidats vide n'est pas mémorisée, donc
  « Réactualiser » les redemande ; erreur réseau → inline + Réessayer.
  Étape 3 : mot de passe + mot « supprimer » (comparaison insensible à la
  casse) ; un `400` au delete relance l'audit et revient à l'étape 2 avec le
  message serveur (nomme prêts et équipes) rendu inline dans la zone
  bloqueurs ; un `404` est traité comme un succès (même sortie). Fermeture
  (X, Échap) possible à tout instant — le clic hors n'est pas câblé dans
  `ModalContainer` (fait documenté dans le harnais de test) ; les
  désignations de successeur sont déjà commitées, c'est voulu (Q20).
- **Carte** « Zone de danger » dans `routes/UserPage.svelte` : paragraphe
  sobre + bouton `btn-outline btn-error` qui ouvre la modale ; aucune
  logique métier dans la page.
- **Geste** : `pb.collection("users").delete(id)` (règle
  `id = @request.auth.id`). `400` = refus métier — la `message` nomme les
  prêts et équipes à régler ; `204` = compte supprimé.
- **Après un 204** : `globalState.logout()` (seul chemin autorisé pour la
  purge d'identité, ordre ADR 0007) puis `navigate("/")` et toast de
  confirmation. Aucune tombstone `users` n'existe (collection hors sync) : la
  purge locale est la seule voie de nettoyage côté client.
- Les avertissements de matériel possédé (`materiel.ownerUser`) ne bloquent
  pas le geste : le matériel garde son snapshot de nom.
- **Tests** :
  `components/account/__tests__/AccountDeletionModal.test.ts` — contrats du
  parcours (conséquences + fetch, prêt listé et Continuer désactivé,
  select puis Désigner et refetch, résolution vide redemandée par
  « Réactualiser », passage en confirmation et désactivations du mot de passe
  seul et du mot de confirmation seul, avertissements connus rendus seuls,
  204 → logout avant navigate, 404 → même sortie, 400 → retour étape 2 avec
  refetch et message serveur dans la zone bloqueurs, mot de passe faux →
  inline sans write). Seam : service `pb-account-deletion`, `teamsStore`,
  `globalState`, routeur et toasts espionnés ; les journaux `vi.fn` des
  writes (`transferOwnership`, `deleteAccount`) font office de preuve zéro
  écriture. Assertions structurelles (`data-step`, `data-section`,
  `data-role`, `disabled`), jamais un libellé d'interface.

## Layout `src/lib/`

`router/` (routes, guards) · `routes/` (pages) · `stores/` · `db-sync/` · `services/` (`pb-auth`, `pb-invitations`, `pb-locks`, `pb-reviews`, `pb-users`, `toast.service.svelte`) · `components/` (`ui/` + par feature) · `models/` · `recipes/` (orchestration partage recette ↔ event) · `types/` · `constants/` · `utils/` · `data/` · `attachments/` · `test/`.

## Pistes

- Pièges PocketBase (JSVM, `?=` cassé jusqu'à 0.41.1, ids `_pb_users_auth_`) : skill `pocketbase-best-practices` dans `.agents/skills/`
