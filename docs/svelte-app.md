# svelte-app

Scope: référence stack de la SPA Svelte 5 (`svelte-app/`) — lire avant de toucher au code de l'app.
Maintenance: mettre à jour quand l'architecture, le routing ou les canons de check/test changent.

## Stack actuelle

Svelte 5 (runes `$state`/`$props`/`$derived`/`$derived.by`/`$effect`) · Vite · Tailwind v4 + DaisyUI · icônes `@lucide/svelte` (**jamais** `lucide-svelte`) · TipTap (éditeur markdown) · SuperJSON · PocketBase SDK · Dexie (IndexedDB).

## Architecture — 3 couches offline-first

```
PocketBase (remote)  ↔  pb-sync (`src/lib/db-sync/`)  ↔  Dexie / IndexedDB  ↔  stores `*.svelte.ts`  ↔  composants
```

- Entrée unique : `import { createSyncCollection, bridgeToMap, db, pb } from "$lib/db-sync/pb-sync"`.
- `pb-collection.ts` : CRUD + delta sync (curseur `updated`) + SSE → Dexie. `aw-bridge.ts` : `bridgeToMap()` / `bridgeToMapFiltered()` (liveQuery Dexie → SvelteMap, granulaire) — comparaison du couple `(updated, _rev)`, où `_rev` est la révision locale d'une écriture optimiste (jamais envoyée à PocketBase, ADR 0009 §3). `use-live-query.svelte.ts` : hook one-shot.
- `pb-realtime.ts` : signaux SSE globaux (callbacks `onStatus`/`onReconnect` — la lib signale, l'app affiche ; plus d'import UI). `session-orchestrator.ts` : orchestration de session pilotée par le registre (`startSession` boot = login, `endSession` signaux → purge → transport, resync debouncé qui ré-arme aussi les signaux, `ensureRealtime` event-scoped et page-scoped compris, `purgeIdentity`) — lifecycle realtime possédé par la session (ADR 0007) et auth câblé dans GlobalState. Récupération 403 : protocole de reset (`resetRealtime` des déclarations → wipe SDK → reset des signaux → ré-armement) ; elle n'écrit aucun statut, un resync de constatation tranche. Préambule de refresh proactif du token (marge 7 j) : `401` partout et `400` **uniquement** sur `authRefresh` (ou `response.code === 401`) → statut `expired` + modale bloquante via `onAuthError` ; un `400` de validation sur un fetch est une passe incomplète, jamais une expiration, et un échec réseau ne produit jamais `expired`. Contrat de souscription : `established` (indice de setup), `isRegistered()` (enregistrée) vs `isLive()` (socket haute + submit accepté), `forgetSubscriptions()` pour l'invalidation après un wipe — ADR 0007 §3-4.
- Invariant des curseurs de session (porté par la couche via l'option `sessionCursor` de `createSyncCollection` : full de session à chaque début de session, filet TTL 24 h, plafond anti-horloge, `resetCursor` sur élargissement de grant en session, borne `epochFilter` du fetch complet) : [ADR 0001](adr/0001-delta-sync-cursor-invalidation.md).
- Détail des flux : `src/lib/db-sync/README.md`. Séquence de démarrage d'une session (boot authentifié, boot visiteur, login), déclencheurs et seuils de resync, contrat de statut : [flux-session.md](flux-session.md).
- Canaux d'erreur (ADR 0009 §4/§7) : transport → StatusBar + bannière de fraîcheur (`SyncFreshnessBanner`, alimentée par le verdict de passe de l'orchestrateur et par les issues de lecture de `runFetch`) ; action → toast/inline ; page non rendable → `#error` scopé ; boot fatal → écran `ERROR` avec `describeBootError` (message de démarrage, sans mention du cache). `describeSyncError` (`utils/sync-error-messages.ts`) traduit les échecs de sync ; la garde d'écriture hors ligne est unique (`utils/write-guard.svelte.ts`).
- État vide vs non chargé : les stores de session exposent `syncFailed` (`null` avant la première passe, `false` après une passe réussie, `true` après un échec) et `retry()`. Une page ou une carte n'affirme « Aucun … » qu'après `false` ; sinon elle montre le chargement ou `RetryNotice`. Le cache Dexie n'est pas masqué par `isInitialized`.

## Pattern store (3-phase)

```typescript
await store.loadCache(); // Dexie → SvelteMap (bridge liveQuery), AVANT tout réseau
await store.syncInitial(); // PB → Dexie (toggle #loading) ; variante silencieuse : syncRevalidate()
await store.setupRealtime(); // SSE → Dexie
```

**Cache-first** : l'observation Dexie démarre dans `loadCache()` (stores de session), après la purge d'identité de l'orchestrateur et **avant** tout réseau — un boot hors ligne rend le cache. Elle est idempotente et n'est jamais relancée par une passe réseau ; `destroy()` la rend de nouveau armable. Pas de pont au constructeur pour un store à identité : il vivrait avant la purge au boot (ADR 0009 §1).

**Verdict d'init d'une page event** (ADR 0009 §2) : `initializeForEvent(eventId)` (`EventMaterielStore`, `EventTodosStore`) et `ProductsStore.initialize(eventId)` posent le scope et l'observation, exécutent le réseau, puis rendent `ready` (cache + réseau), `stale` (cache rendu, réseau en échec) ou `failed` (ni cache ni réseau). La page ne marque le périmètre que pour `ready`/`stale`, via `createScopedInit` (`$lib/utils/scoped-init.svelte.ts`) : un essai par id, `failed` laisse le périmètre non marqué et affiche `RetryNotice` relié à `store.retry(eventId)`. Le helper re-marque au succès du retry ; le resync de l'orchestrateur reste le retry automatique. Le type `InitVerdict` vit dans `stores/init-verdict.ts`.

Chaque store déclare **une fois** ses capacités de sync au registre (`syncRegistry.register(...)` dans son constructeur, wrapping des méthodes ci-dessus — ADR 0005, voir `db-sync/README.md` § Sync registry). L'orchestrateur de session (`db-sync/session-orchestrator.ts`, singleton câblé dans `GlobalState`) pilote boot/login/resync/purge par des requêtes du registre — **plus aucune liste nommée de stores** dans `App.svelte`/`GlobalState`/`main.ts` (la classe de bug « liste oubliée » est structurellement morte).

Checklist « ajouter un store » :

1. Créer la collection (`createSyncCollection`) dans le store.
2. Déclarer ses capacités **une fois** au registre dans le constructeur du singleton (wrapping des méthodes existantes ; `scope: "event-scoped"` si le fetch est scoppé par event — les phases de session l'ignorent, la revalidation y no-op hors scope actif).
3. **Inscrire l'import du module dans le module d'amorçage** `src/lib/stores/register-sync-stores.ts` (side-effect nu). Sans lui le store n'est pas évalué avant `startSession` — son participant est invisible pour l'orchestrateur ; le cycle MaterielStore ⇄ EventMaterielStore ne résout que depuis ce point d'entrée déterministe (ne pas réordonner le module).
4. Le test d'architecture (`db-sync/__tests__/architecture.test.ts`) couvre l'oubli : il n'importe QUE le module d'amorçage et affirme l'**égalité** du registre avec l'inventaire attendu (12 collections + `teams` + 2 participants hors collection, `joinLinks-cache` et `user-topics`) — un store absent de l'amorçage rougit, une collection sans participant aussi.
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
- Icônes : `@lucide/svelte`, tailles `size-3` (12px) à `size-6` (24px).
- Types de matériel : source unique `getMaterielTypeConfig` (label, badge, couleurs, **icône**) + `MATERIEL_TYPE_ORDER` — jamais de mapping local. Regroupement par type : `MaterielTypeGroup` (en-tête compact desktop statique / accordéon mobile à état `openType` possédé par le parent) ; rangées de lecture d'emprunt : `LoanItemReadRow`. Vocabulaire des libellés encore double côté emprunt (`loanTypeLabel`) — backlog libellés.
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
- Création idempotente : tout `create` d'écran porte une clé d'intention (`IntentKey`, `$lib/db-sync/intent-key`) passée au store ; la primitive `createWithIntent` en fait l'id client et relit sous la clé après un échec ambigu. La clé appartient à l'écran (`clear()` au succès), en mémoire pour les flux anodins, en `sessionStorage` pour les flux coûteux — le scope porte la cible (événement, équipe, facture), le slot l'identité de ligne (`intentSlot`), jamais sa position. Détail : `db-sync/README.md` § Create idempotency seam.
- Jamais copier de données store dans un état local — toujours `$derived`. Fichiers en kebab-case, stores en singletons importés directement.
- Jamais un sync (ni une écriture Dexie) déclenché depuis un `$effect` qui lit aussi ces données : cycle lecture→écriture = boucle de sync (CreateLoanModal, 22-10). Déclencheurs valides : handler, `onMount`, orchestrateur `main.ts` — ou `untrack()` + garde d'ouverture si l'effet est le point d'entrée voulu. La fraîcheur en session vient du SSE et de l'orchestrateur de resync, pas des composants.
- Timer programmé par un `$effect` (focus différé, debounce visuel) : **retourner son `clearTimeout`** depuis l'effet — sinon il survit au démontage et, en test, tire après la destruction de `document` par jsdom (`ReferenceError` non gérée → run rouge alors que tous les tests passent). Timer armé depuis un handler : id stocké, `clearTimeout` avant ré-armement et `onDestroy`.

## Typage

- `src/lib/types/pb-generated.ts` = vérité du schéma PB (pocketbase-typegen, **ne pas modifier à la main**, régénérer via `bun run generate-types`). Les valeurs d'enum (select) n'existent qu'ici, en `as const`.
- Les shapes JSON métier (`events.meals`, `recipes.ingredients/astuces`, `products.store`) sont typées dans `pb.d.ts` — le typegen les produit en `unknown`. Toute nouvelle collection JSON doit y être typée, sinon résurrection du cluster `{}`/`unknown` au `check-legacy`. Les parse fns acceptent le natif PB + le legacy `string[]`. Les todos ne sont plus un JSON d'event : la collection `event_todos` est typée dans `pb-generated.ts` et `pb.d.ts`.
- Les record types applicatifs (`Materiel`, `MaterielLoan`, …) dans `pb.d.ts` sont alignés **à la main** sur `pb-generated.ts` : `generate-types` ne les touche pas. Tout champ ajouté au schéma doit y être répercuté à la main, sinon il reste invisible côté app malgré une regen verte.

## Build & dev

- `bun run build` → `svelte-app/dist/`, base `/` en dev comme en prod, chunks manuels `@lucide/svelte` + `pocketbase`, minify esbuild.
- Pas de proxy : les assets (`/icons/`, `/images/`, `/fonts/`, PWA) sont servis depuis `svelte-app/public/` en dev comme au build (toolchain Hugo supprimée 16-10).
- `bun run format` / `bun run format:check` (depuis la racine) : `bun fmt` (natif bun 1.4.4, remplace prettier) sur tout le repo, config `bunfig.toml` `[fmt]` + `.prettierignore` (toujours lu). Tri Tailwind activé : ordre canonique Tailwind **sans contexte daisyUI** (pas d'équivalent de `tailwindStylesheet`) — normalisation one-shot des `.svelte` le 24-10 (ordre d'attributs `class` uniquement, cascade CSS inchangée). Le tri ne s'engage que là où `tailwindcss` se résout depuis le fichier (sous `svelte-app/`).

## Canons de vérification

- `bun run check` = svelte-check-native : a11y/runes/compile — **ne voit PAS les erreurs de type** (mesuré 06-10).
- `bun run check-legacy` = vrai audit type (svelte-check) — raisonner par diff par fichier (dette préexistante ~193 erreurs au 06-10, à ne pas attendre à 0).
- `bun run test` = vitest. `resolve.conditions: ["browser"]` dans `vitest.config.ts` **obligatoire** (réactivité Svelte 5 en test) ; `@vitest-environment jsdom` par docblock ; faux SDK PocketBase : `src/lib/stores/__tests__/harness/stub-pb.ts` (dates `YYYY-MM-DD HH:mm:ss.SSSZ`, évaluation lexicale du delta). Son contrat est épinglé par `harness/stub-pb.test.ts` : lot transactionnel dont l'échec d'une sous-requête n'en committe aucune (`failNextBatch({ at })` / `failBatchAt(collection, index)`, enveloppe `Batch transaction failed.`), conflit d'id client non absorbé, relations/index uniques opt-in (`defineRelations`/`defineUniqueIndexes`, les références faibles en texte restent libres), filtres d'abonnement évalués à l'`emit` par l'évaluateur lexical des listes, `getFullList` pilotable (`deferFetch(collection)` le retient jusqu'à `release()`, `fetchCalls(collection)` journalise chaque départ avec son filtre). Limites (réseau, cycle de vie SSE/`pb.realtime`, règles API, `fields`/`expand`) listées en tête du stub ; l'instance est atteignable depuis tout test via `currentFakePb()`.
- **Test d'architecture — périmètre temps réel** : `db-sync/__tests__/architecture.test.ts` (describe « périmètre des souscriptions temps réel ») énumère les sites `(pb|pbClient).(realtime|collection(...)).subscribe(` de `src/` et rougit sur tout site absent de la liste classée. Le scan normalise les blancs avant de matcher — les appels multilignes (`pbClient\n.collection(...)\n.subscribe(`) échappent à un grep ligne-à-ligne (piège mesuré). Chaque entrée porte propriétaire (`supervisor` / `adapter` / `exempt`) et motif : c'est le carrier durable du périmètre, pas le dossier de run. `liveQuery` et `presence` sont exclus par la forme du récepteur, avec contre-épreuve dans la suite.
- **Conformité temps réel (SDK client, sans serveur)** : `db-sync/__tests__/realtime-sdk-conformance.test.ts` part du `RealtimeService` **réel** (SDK 0.28.1) — `Client` neuf (jamais le singleton `pb`, dont l'`afterSend` est câblé sur la présence), `EventSource` de test par `vi.stubGlobal`, faux `fetch` injecté par `beforeSend` (le POST `/api/realtime` n'accepte pas d'option `fetch`) ; une requête hors `POST /api/realtime` fait échouer le harnais bruyamment. Fake timers (`vi.useFakeTimers`) : le backoff de reconnexion se pilote par `advanceTimersByTime(200)`, aucun test n'attend un vrai timer ; les attentes async passent par `vi.waitFor`. Coût : ~0,5 s, 7 cas. Épingle la gestion client (un seul `EventSource` ; corps `{clientId, subscriptions}` et suffixe `?options=` ; `204` couvre la liste entière ; `4xx` sur connexion établie sans déconnexion ; reconnexion = map entière ; listener d'un `subscribe` rejeté conservé ; issue de lot = `lastSentSubscriptions` + promesses). Les faits **serveur** (204 pour la liste, `isSameAuth`, filtres, plafonds) restent ceux de l'ADR 0011 mesurés sur PB 0.37.5 — re-confirmation par click-through sur le runtime courant.
- **Cycles d'import** : `bun run check:cycles` (racine) ou `bun scripts/check-cycles.ts` dans `svelte-app/`. Lit les imports des `.svelte` via `svelte/compiler` — ce que `madge` et `dpdm` ne savent pas faire —, exclut les `import()` dynamiques (les compter fabrique une SCC fantôme de 135 fichiers : `routes.ts` charge ses pages en lazy) et classe `type-only` ce qui est effacé à la compilation. Seuls les cycles **runtime** absents de `scripts/cycles-baseline.json` font échouer la commande. La baseline se relit, chaque entrée porte sa justification ; une entrée devenue inutile est signalée (jamais supprimée d'office). Fixtures de non-régression : `bun run test:cycles`.
- **Tests composants** (ADR 0004) : requis pour tout composant porteur d'un contrat de données — écriture déclenchée depuis l'UI, affichage d'état dérivé, validation dirty/save ; pas pour la présentation pure. Outils : `mountSvelte` (`src/lib/test/mount-svelte.ts`, zéro dépendance) + `@testing-library/user-event` ; `window.matchMedia` est stubé au harness setup (requis par `svelte/reactivity/window`). Pièges jsdom : un seul événement délégué fiable par montage sur un composant qui réassigne une prop `$bindable` → un scénario d'interaction par montage, état initial via props ; **un clic qui change l'état planifie le re-rendu** — `flushSync()` après le clic (ou attente par condition) avant toute lecture du DOM, `setInputValue` ne flush que sa propre saisie ; attente par **condition (polling)** pour toute chaîne async (update optimiste + liveQuery), jamais un nombre de ticks figé — helper `harness/wait-for-condition.ts` (tests composants : passer `flushSync` en 4ᵉ argument ; tests store : l'appel direct suffit, la propagation bridge n'a pas de budget de ticks fiable) ; la cohérence visuelle reste à la passe click-through (jsdom ne fait pas de layout).
- **Stub toast partagé** : `vi.mock("$lib/services/toast.service.svelte", …)` avec factory `mockToastService()` de `$lib/test/toast-stub` (import dynamique — hoisting) ; mêmes instances via `toastStub` pour les assertions, `toastStub.reset()` en beforeEach, `track` transparent.
- **Remontée `$bindable` en test composant** : `mount()` n'écrit pas en retour les réassignations `$bindable` sur l'objet props brut. Passer un proxy `$state` — helper `bindableProps` (`$lib/test/bindable-props.svelte.ts`) — et y mettre TOUTES les props : étaler le proxy dans un littéral (`{...holder}`) recopie les valeurs dans un objet brut et rompt la remontée. (Le patron MaterielFilters n'y est pas soumis : il mute une propriété d'un objet imbriqué partagé.) Fait mesuré (sonde lot 5) : une réassignation **imbriquée** (`recipe.astuces = [...]`) se lit sur le proxy, pas sur l'objet brut passé en fixture → asserter `holder.recipe.…`, jamais la variable fixture. Et un bind sur un objet brut ne re-rend pas (les compteurs de caractères restent figés) : le holder est aussi requis pour tout état dérivé affiché.
- **Stubs jsdom** (`src/lib/stores/__tests__/harness/setup.ts`) : `matchMedia`, `scrollIntoView`, `IntersectionObserver` (sv-router), `getAnimations` — Svelte l'appelle pour `animate:flip` dès qu'une liste à clés est réordonnée ou raccourcie — et `Element.prototype.animate`, appelé par `transition:` (ex. `fade` au montage d'une page) ; réponses neutres, aucune animation mesurable en jsdom.
- **Helper modale** : `$lib/test/__tests__/modal-harness.ts` — `openModal` (monte `isOpen: true`, vérifie le `[role="dialog"]` rendu en place, pas de portal), `expectModalClosed`, `pressEscape` (window keydown, canal réel de ModalContainer), `confirmModalClose`/`cancelModalClose` (sous-dialogue de garde). Contrat : la garde `hasUnsavedChanges` ne s'arme que sur Échap — les boutons du contenu appellent le handler du composant ; viser les boutons, jamais document.body.
- **Confirm natif** (suppressions, `UnsavedChangesGuard`/`PermissionsManager`/`ProductModalState`) : `vi.spyOn(window, "confirm").mockReturnValue(true)` posé dans le test, restauré par `vi.restoreAllMocks()` ; `ConfirmModal`, elle, est une modale Svelte pilotable par boutons — pas de spy.
- Preuve « zéro écriture » au transport factice : `vi.spyOn(fakePb, "collection")` posé mid-test pour capter les updates émis (pattern `rejectEventMaterielWrites` / `trackMaterielUpdates` des tests store materiel) — le stub n'a pas de journal d'appels.

## Layout `src/lib/`

`router/` (routes, guards) · `routes/` (pages) · `stores/` · `db-sync/` · `services/` (`pb-auth`, `pb-invitations`, `pb-locks`, `pb-users`, `toast.service.svelte`) · `components/` (`ui/` + par feature) · `models/` · `types/` · `constants/` · `utils/` · `data/` · `attachments/` · `test/`.

## Pistes

- Pièges PocketBase (JSVM, `?=` cassé jusqu'à 0.41.1, ids `_pb_users_auth_`) : skill `pocketbase-best-practices` dans `.agents/skills/`
