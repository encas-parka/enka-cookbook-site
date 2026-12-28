# svelte-app

Scope: référence stack de la SPA Svelte 5 (`svelte-app/`) — lire avant de toucher
au code de l'app. Les canons de check et de test vivent dans
[svelte-app-testing.md](svelte-app-testing.md), pas ici.
Maintenance: mettre à jour quand l'architecture, le routing ou une convention
d'app changent.

## Stack actuelle

Svelte 5 (runes `$state`/`$props`/`$derived`/`$derived.by`/`$effect`) · Vite · Tailwind v4 + DaisyUI · icônes `@lucide/svelte` (**jamais** `lucide-svelte`) · TipTap (éditeur markdown) · SuperJSON · PocketBase SDK · Dexie (IndexedDB).

## Architecture — 3 couches offline-first

```
PocketBase (remote)  ↔  db-sync (`src/lib/db-sync/`)  ↔  Dexie / IndexedDB  ↔  stores `*.svelte.ts`  ↔  composants
```

- Entrée unique : `import { createSyncCollection, bridgeToMap, db, pb } from "$lib/db-sync/pb-sync"`.
- `pb-collection.ts` : CRUD + delta sync (curseur `updated`) + SSE → Dexie, barrière d'identité à mandat opaque et issue de passe obligatoire (ADR 0021 — barrière à jeton). `aw-bridge.ts` : `bridgeToMap()` / `bridgeToMapFiltered()` (liveQuery Dexie → SvelteMap, granulaire) — comparaison par défaut du couple `(updated, _rev)`, où `_rev` est la révision locale d'une écriture optimiste (jamais envoyée à PocketBase, ADR 0009 — révision locale `_rev`), ou d'une clé `version` fournie par le store pour un champ dérivé hors record (`teams` y ajoute les noms expandus, qui changent sans bump d'`updated`). `use-live-query.svelte.ts` : hook one-shot.
- Temps réel et orchestration de session (superviseur pur, adaptateur de
  transport SDK, `session-realtime`, `session-orchestrator` — récupération `403`
  `auth-mismatch`, préambule de refresh du token à 7 j, contrat de souscription
  `established` / `isRegistered()` / `isLive()`) : documentés par le README de
  la lib (`Architecture`, `Superviseur realtime`, `Orchestrateur de session`) ;
  décisions : [ADR 0007](adr/0007-realtime-lifecycle-and-identity.md) puis
  [ADR 0011](adr/0011-realtime-supervisor.md).
- Invariant des curseurs de session (porté par la couche via l'option `sessionCursor` de `createSyncCollection` : full de session à chaque début de session, filet TTL 24 h, plafond anti-horloge, `resetCursor` sur élargissement de grant en session, borne `epochFilter` du fetch complet) : [ADR 0001](adr/0001-delta-sync-cursor-invalidation.md).
- Détail des flux : `src/lib/db-sync/README.md`. Séquence de démarrage d'une session (boot authentifié, boot visiteur, login), déclencheurs et seuils de resync, contrat de statut : [flux-session.md](flux-session.md).
- Canaux d'erreur (ADR 0009) : transport → StatusBar + bannière de fraîcheur (`SyncFreshnessBanner`, alimentée par le verdict de passe de l'orchestrateur et par les issues de lecture de `runFetch`) ; action → toast/inline ; page non rendable → `#error` scopé ; boot fatal → écran `ERROR` avec `describeBootError` (message de démarrage, sans mention du cache). `describeSyncError` (`utils/sync-error-messages.ts`) traduit les échecs de sync ; la garde d'écriture hors ligne est unique (`utils/write-guard.svelte.ts`). Un échec réseau de session n'est jamais une erreur d'authentification : l'issue se lit sur le verdict d'hydratation (`globalState.hydration`).
- État vide vs non chargé : les stores de session exposent `syncFailed` (`null` avant la première passe, `false` après une passe réussie, `true` après un échec) et `retry()`. Une page ou une carte n'affirme « Aucun … » qu'après `false` ; sinon elle montre le chargement ou `RetryNotice`. Le cache Dexie n'est pas masqué par `isInitialized`.
- **Hors moteur de sync (exceptions assumées)** : l'auth (`pb-auth`), les invitations (`pb-invitations`), les verrous (`pb-locks`), la résolution de comptes (`pb-users`), les avis (`pb-reviews`), l'historique des recettes (`pb-recipe-revisions`) et les emprunteurs d'équipe (`pb-borrowers-owner`, `pb-borrowers-space`, `TeamBorrowersStore` — voir § Espace emprunteur d'équipe) parlent directement à PocketBase. Pour les avis et notes, `services/pb-reviews.ts` alimente `RecipeReviewsStore` et `RecipeStatsStore` : caches mémoire par onglet (TTL 60 s, page de 10 avis), sans table Dexie, sans participant au registre, sans tombstone ni SSE. L'absence de ligne locale est l'état normal ; un rechargement vide le cache, un échec de lecture s'affiche inline. `recipe_revisions` suit le même modèle (ADR 0006) : `RecipeRevisionsStore` cache 60 s par recette, invalidation après une écriture de contenu, pas de Dexie/SSE/tombstone. Toute autre donnée de recette reste dans `RecipesStore`/Dexie. Décision : [ADR 0013](adr/0013-recipe-reviews.md). **Pages publiques d'équipes et demandes de contact** (ADR 0027) : `services/pb-team-pages.ts` → `TeamPageStore`, `services/pb-contact-requests.ts` → `ContactRequestsStore`, caches mémoire portés par la primitive `utils/keyed-cache.svelte.ts::createKeyedCache` (ADR 0032 : TTL 60 s, `readError` par clé, garde d'identité), vidés au changement d'identité (`setIdentity`/`clearIdentity`, notifiés par les composants qui portent ces stores), aucune table Dexie, aucun participant au registre ni tombstone — les emails des visiteurs ne sont jamais répliqués localement ; **demandes de contact** : déclaration SSE de session sur `team_contact_requests/*` (signal de refetch — `load(force)` si l'équipe est en cache — ADR 0027 amendé). **Emprunteurs d'équipe** (ADR 0029) : `services/pb-borrowers-owner.ts` et `services/pb-borrowers-space.ts`, store mémoire `TeamBorrowersStore` (deux instances de `createKeyedCache` : réglages et liste `team_borrowers` par équipe, TTL 60 s), même modèle hors sync, aucune table Dexie ni tombstone ; l'identité est injectée dans le store (`setIdentity`/`clearIdentity`). **Lectures concurrentes hors sync** : le SDK 0.29 auto-annule deux requêtes concurrentes de même méthode et même chemin (la query n'entre pas dans la clé : `requestKey` par défaut = `METHODE + chemin`) — toute lecture susceptible de courir (une par équipe) passe `requestKey: null` (patron `services/pb-locks.ts`), et ces stores portent erreur et chargement **par entité** (l'échec d'une équipe ne s'affiche pas sur les autres, et la relance d'une carte n'efface que sa propre erreur).

### GlobalState : façade et modules

`GlobalState.svelte.ts` est une façade à surface publique stable : elle délègue à
trois modules sous `src/lib/stores/globalstate/`. `auth-ui` possède la modale
d'authentification, le cutover, le viewport et le smart header ; `auth-identity`
est le pont réactif depuis `pb.authStore` — l'autorité d'identité reste le SDK
([ADR 0021](adr/0021-barriere-identite-jeton.md)) ; `session-coordinator` possède
l'hydratation et le boot, la purge du cache d'identité, le topic utilisateur, le
logout et le câblage de l'orchestrateur avec dépendances injectées
([ADR 0005](adr/0005-sync-registry-session-orchestrator.md),
[ADR 0011](adr/0011-realtime-supervisor.md)). `completeLoginAfterAuth` reste une
composition dans la façade.

L'identité est injectée dans les stores au lieu d'être lue depuis `globalState` :
`TeamsStore` reçoit l'`userId`, `EventsStore` un snapshot
`{ userId, getUserTeams, userEmail, userName }` où `getUserTeams` lit les
équipes à la source. Le trio `GlobalState` /
`TeamsStore` / `EventsStore` ne forme plus de cycle et n'a plus d'entrée dans
`scripts/cycles-baseline.json` ; pour un nouveau store à identité, suivre le
patron `RecipeReviewsStore.setIdentity` plutôt qu'un import de la façade.
L'injection ne couvre que `TeamsStore` et `EventsStore` : `RecipesStore`,
`TeamdocsStore`, `ProductsStore`, `MaterielStore`, `EventMaterielStore`,
`EventTodosStore`, `ProductModalState` et l'aide `recipe-share-names.svelte.ts`
lisent encore la façade.

## Pattern store (3-phase)

```typescript
await store.loadCache(); // Dexie → SvelteMap (bridge liveQuery) + déclaration realtime, AVANT tout réseau
await store.syncInitial(); // PB → Dexie (toggle #loading) ; variante silencieuse : syncRevalidate()
// resync : syncRevalidate() — les déclarations restent au superviseur
```

**Cache-first** : l'observation Dexie démarre dans `loadCache()` (stores de session), après la purge d'identité de l'orchestrateur et **avant** tout réseau — un boot hors ligne rend le cache. Elle est idempotente et n'est jamais relancée par une passe réseau ; `destroy()` la rend de nouveau armable. Pas de pont au constructeur pour un store à identité : il vivrait avant la purge au boot (ADR 0009 — observation Dexie avant le réseau).

**Forme canonique d'un store à identité** (`TeamsStore`, `EventsStore`, `TeamdocsStore`, `MaterielStore`) — même vocabulaire, même cycle de vie :

- champ `#bridge: BridgeResult<T> | null = $state.raw(null)` (ou `#subscription` pour une observation multi-tables, `MaterielStore`) ;
- vue dérivée `$derived(this.#bridge?.map ?? EMPTY)` — constante vide module-level, jamais mutée ; pour une observation multi-tables (`MaterielStore`), `#raw = $state({ materiels, loans })` joue le même rôle, avec le même cycle `loadCache`/`destroy` ;
- `#observeCache()` idempotent, appelé **en tête** de `loadCache()` ;
- `#recordPassOutcome(outcome)` est le seul écrivain du verdict : `complete` pose le succès, `failed` l'échec, `abandoned`/`skipped` n'écrivent rien — aucune comparaison d'identité après l'await, aucun `throw` « Utilisateur non connecté » sur le chargement de cache (les gardes de geste restent, ADR 0016) ;
- `purgeLocal()` laisse l'observation armée (re-scope d'identité) et s'appuie sur le reset de session pour retirer sa déclaration — `teams` ne désabonne pas lui-même ; `destroy()` désarme (`unsubscribe`, puis `null`). La barrière est armée par la lib, pas par le store.

Un store **public** (`RecipesStore`, `RecipeDataStore`) peut garder son pont au constructeur : ses tables ne sont jamais purgées aux transitions d'identité. Il consomme quand même son issue de passe (`onPassOutcome` obligatoire), sans verdict d'identité à poser.

**Verdict d'init d'une page event** (ADR 0009) : `initializeForEvent(eventId)` (`EventMaterielStore`, `EventTodosStore`) et `ProductsStore.initialize(eventId)` posent le scope et l'observation, exécutent le réseau, puis rendent `ready` (cache + réseau), `stale` (cache rendu, réseau en échec) ou `failed` (ni cache ni réseau). La page ne marque le périmètre que pour `ready`/`stale`, via `createScopedInit` (`$lib/utils/scoped-init.svelte.ts`) : un essai par id, `failed` laisse le périmètre non marqué et affiche `RetryNotice` relié à `store.retry(eventId)`. Le helper re-marque au succès du retry ; le resync de l'orchestrateur reste le retry automatique. Le type `InitVerdict` vit dans `stores/init-verdict.ts`.

**Canaux d'erreur d'une page** (ADR 0009 — canal par information) : une page
non rendable (event introuvable, données incohérentes) expose `#error` sur le
store, **scopé à la page**, effacé au début de chaque passe. Un boot fatal a un
écran `ERROR` dédié (`initError`). Dans les deux cas le contenu reste rendu
depuis Dexie : une erreur ne remplace jamais les données présentes, et ne passe
ni par un toast ni par une alerte globale. Un échec réseau de session ne crée
pas d'état d'erreur d'auth : il s'affiche comme un mode hors ligne assumé, et
l'issue se lit sur `globalState.hydration`.

Chaque store déclare **une fois** ses capacités de **données** de sync au registre (`syncRegistry.register(...)` dans son constructeur, wrapping des méthodes ci-dessus — ADR 0005, voir `db-sync/README.md` § Registre de sync). Le temps réel n'y figure pas : un store arme sa portée depuis son chemin de données (`loadCache` / `setupRealtime` / `subscribe`) et l'état se lit au superviseur (`peekSessionRealtime()`). L'orchestrateur de session (`db-sync/session-orchestrator.ts`, singleton câblé par `SessionCoordinator` puis ré-exporté par `GlobalState`) pilote boot/login/resync/purge par des requêtes du registre — **plus aucune liste nommée de stores** dans `App.svelte`/`GlobalState`/`main.ts` (la classe de bug « liste oubliée » est structurellement morte).

Checklist « ajouter un store » :

1. Créer la collection (`createSyncCollection`) dans le store, avec `onPassOutcome` — obligation depuis la fin de la migration d'expansion : une passe sans observateur n'existe plus, et aucune valeur d'issue n'est inventée pour un abandon.
2. Déclarer ses capacités de **données** **une fois** au registre dans le constructeur du singleton (wrapping des méthodes existantes ; `scope: "event-scoped"` si le fetch est scoppé par event — les phases de session l'ignorent, la revalidation y no-op hors scope actif). Sa portée realtime s'arme depuis le chemin de données (`loadCache` ou le flux de page), pas depuis le registre.
3. **Inscrire l'import du module dans le module d'amorçage** `src/lib/stores/register-sync-stores.ts` (side-effect nu). Sans lui le store n'est pas évalué avant `startSession` — son participant est invisible pour l'orchestrateur ; le cycle MaterielStore ⇄ EventMaterielStore ne résout que depuis ce point d'entrée déterministe (ne pas réordonner le module).
4. Le test d'architecture (`db-sync/__tests__/architecture.test.ts`) couvre l'oubli : il n'importe QUE le module d'amorçage et affirme l'**égalité** du registre avec l'inventaire attendu (13 collections + 2 participants hors collection, `joinLinks-cache` et `user-topics`) — un store absent de l'amorçage rougit, une collection sans participant aussi.
5. Champ tableau éditable concurremment (JSON d'event) : déclarer sa stratégie de merge (`mergeStrategies`, write-side — `db-sync/README.md` § mergeByKey) **ou** passer la donnée en collection à lignes ; toute écriture destructrice du champ passe `update(…, { merge: false })` (l'union ne sait pas exprimer un retrait).

`destroy()` (logout) : `bridge.subscription.unsubscribe()` + `collection.unsubscribeAll()` + `clearLocal()`. La purge d'identité passe par l'orchestrateur (`withCapability("purgeLocal")`), câblée par le coordinateur de session : elle est agrégée — un participant en échec n'arrête pas les suivants, le marqueur n'est posé que si tous ont réussi, et le token est effacé quoi qu'il arrive. `clearLocal()` arme le mandat de la barrière de façon synchrone, avant toute opération Dexie (ADR 0021).

## Routing — sv-router

- Routes : `src/lib/router/routes.ts` (lazy `import()`), guards : `authGuard`, `eventGuard` (`src/lib/router/guards.ts`).
- Publiques : `/`, `/recipe`, `/recipe/:uuid`, `/join/:linkId` (magic link), `/emprunter/:teamId` (Espace emprunteur, connexion en place), `/verify-email`, `/reset-password`.
- Privées (authGuard) : `/dashboard/*`, `/recipe/my/*`, `/recipe/new`, `/recipe/:uuid/edit`, `/recipe/:uuid/duplicate`, `/eventList`, `/createdocument/*`, `/editdocument/*`, `/documents/*`. Sous `/dashboard` (guard `authGuard` hérité) : `/dashboard/teams/:teamId/contact` et `/dashboard/teams/:teamId/contact/:requestId` — boîte de réception des demandes de contact (membres de l'équipe) ; il n'existe pas de route `/dashboard/teams/:teamId` (la fiche équipe est une modale), la Liste revient à `/dashboard`, le détail à la liste.
- Events (eventGuard : auth + cache + **matérialisation de la cible** via `eventsStore.ensureEvent`, attente bornée ~2,5 s) : `/event/:id/*`. L'issue est discriminée : `denied` (403/404 — accès refusé ou record absent, indistinguables par la leak-protection PB) → toast « Événement introuvable ou accès refusé » + `throw navigate("/dashboard", { replace: true })` ; `unavailable` (transport, 5xx, timeout, mandat d'identité changé) → la navigation continue, la sync de session peut encore rattraper. L'attente est bornée pour la navigation, pas l'issue : une lecture qui aboutit après le timeout publie son issue réelle (`ready` ou `denied`). La porte d'accès du layout (`EventAccessGate`, `components/eventEdit/`) ne rend les pages qu'une fois `currentEvent` matérialisé : pendant l'attente un spinner unique, sur `unavailable` un `RetryNotice` qui relance `ensureEvent` ; tout 403/404 connu ensuite (issue tardive ou retry) redirige comme le guard — pas de chargement sans fin par page. Le guard garantit l'entité au montage, pas la réactivité du composant : une page event lit `currentEvent` en dépendance (`$derived` + effet qui attend son arrivée), jamais en lecture unique non trackée. Catch-all 404 en dernier.
- Invariant des pages event : **init par id, jamais par montage d'un composant réutilisé** — sv-router réutilise le composant entre `/event/A` et `/event/B`. `EventEditPage` n'a plus d'effet de cleanup manuel du verrou : l'invariant est porté par le remontage keyé sur `eventId` dans `EventEditRoute` et par le `destroy()` synchrone du bail (désinscription, arrêt du heartbeat, release enfilé). Sans ce remontage, B serait édité puis sauvé sous le verrou de A. Le verrou d'édition est péri-entité éditable : `event_*` dans EventEditPage, `recipe_*` dans RecipeEditPage, `doc_*` dans les pages document — **jamais** sur todos ni materiel (éditions rapides sans verrou). Un futur layout `/event/:id` porterait event + readiness, pas le lock.
- Une seule forme de keying, désormais : le **remontage explicite par `{#key}` dans un wrapper de route**, keyé sur l'id de l'entité, pour les quatre routes à verrou — `RecipeEditRoute` (`uuid`), `EditDocumentRoute` (`teamId`/`docId`), `EventDocumentEditRoute` (`id`/`docId`), `EventEditRoute` (`id`). Un bail par montage : `createEditLock` est créé avec la page et `destroy()` le referme au démontage, donc au changement d'id puisque le wrapper remonte — sans effet de cycle de vie pour le verrou dans la page. Draft, snapshot, chargement et heartbeat suivent le même remontage. Le motif de route est ce qui compte : toute route à paramètre d'entité éditable est concernée.
- Piège : `hooks` n'est lu par sv-router que sur les **objets** de route (`{ hooks, "/": comp }`) — attaché à la fonction composant (`(component as any).hooks`), il est **silencieusement ignoré** (route sans guard). Épinglé par `src/lib/router/__tests__/guards.test.ts` ; les guards centralisent redirect + feedback (`requireAuth`), avant tout accès au cache.
- Guard refusé : `requireAuth` ouvre la modale de connexion en mémorisant le `pathname` visé (`authModal.pendingPath`) puis redirige sur `/` — pas de toast d'erreur, la modale porte le feedback. `openAuthModal()` (header, home, reset) efface l'intention ; elle est à usage unique (`consumePendingPath()`).
- Post-login (`globalState.completeLoginAfterAuth()`, appelé par `App.handleLoginSuccess` et par l'auto-login de `ResetPassword`) : la méthode résout au **cache local prêt** (purge d'identité + `loadCache`) et possède le rafraîchissement, le statut de session, la sûreté de ré-authentification et le toast de fin de sync ; la cible est l'intention mémorisée, sinon `/dashboard`. Le composant appelant ne garde que `preload` et la navigation — la phase réseau (fetch + realtime) continue derrière ; son issue est exposée par `globalState.hydration` (`false` = sync incomplète, session conservée en mode hors ligne). Les chemins construits à l'exécution passent par `navigateTo()` (`router/index.ts`).
- Boot sur la home : `homeGuard` (`hooks.beforeLoad` de la route `/`) redirige vers `/dashboard` en `replace: true` pour une session valide. Le hook tourne dans la navigation initiale du routeur, avant le montage de `HomePage` — un `navigate()` appelé depuis `App.svelte` au même instant serait annulé par l'`onNavigate(undefined)` du montage de `<Router>`. Conséquence assumée : `/` n'est pas accessible à un utilisateur connecté (le logo du header mène déjà au dashboard) ; les autres routes publiques sont inchangées.

## Conventions

- Ordre du `<script>` : imports → types → `$props()` → `$state` → `$derived` → `$effect` → fonctions.
- Icônes : `@lucide/svelte` — taille par prop numérique `size={n}` (px) ; classes `size-*` réservées aux icônes responsive (ex. `size-4 md:size-5`).
- Header de page : `PageHeader` (N0, L1 titre + badge + dates / L2 contexte / L3 actions), dates via `formatDateRange` — convention `docs/ui-conventions.md` § Header de page.
- Types de matériel : source unique `getMaterielTypeConfig` (label, badge, couleurs, **icône**) + `MATERIEL_TYPE_ORDER` — jamais de mapping local. Regroupement par type : `MaterielTypeGroup` (en-tête compact desktop statique, ou repliable propre à chaque groupe avec `desktopCollapsible` — ouvert par défaut, listes catalogue / accordéon mobile à état `openType` possédé par le parent) ; rangées de lecture d'emprunt : `LoanItemReadRow`. Vocabulaire des libellés encore double côté emprunt (`loanTypeLabel`) — à unifier (décision produit).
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
- **Clés des listes d'estimation** : le `ref` d'un ingrédient n'identifie pas une ligne de recette — une recette peut répéter volontairement le même ingrédient. Les `{#each}` des volets nutrition/prix utilisent donc la position (`index`) comme clé ; y remettre `item.ref` ou `line.ref` fait revenir `each_key_duplicate`. Ces lignes sont purement affichées : ni état par ligne, ni réordonnancement.
- Partage recette ↔ event : `lib/recipes/recipe-event-sharing.ts` est le point
  unique — `canEditRecipe` (miroir de l'`updateRule` : auteur, `permissionWrite`,
  participant d'un event lié), fork d'event (détection serveur par racine +
  event, label `v{n}-ev-…`, menu réécrit sous verrou), `ensureRecipeInEventMenu`
  (menu d'abord, idempotent, sous verrou), `linkRecipeToEvent` réservé à la
  création contextualisée (`RecipeCreatePage`), scan des events
  `proposition`/`confirmed` référençants. La révocation passe par le Save de
  l'éditeur, jamais par la fiche. Le fork et le lien laissent remonter
  `ResourceLockedError` et `RecordWriteDeniedError` ; les surfaces d'action
  décident du message.
- **Quand une recette passe par `locks`** : `hasMultiplePotentialEditors` — toute
  recette liée à un event passe par `locks` (participants non énumérables côté
  client) ; le smart lock mono-éditeur ne vaut que sans event et avec
  `permissionWrite.length ≤ 1`.
- **Bail d'édition** (`lib/locks/edit-lock.svelte.ts`) : la règle d'usage (jeton
  `token()`/`holds()`, fail-closed, autosave) est dans
  [ui-conventions.md](ui-conventions.md) § Formulaires d'édition, qui porte
  aussi le contrat complet de la primitive. La recette garde sa **politique de
  page** — gate bloquant, auto-begin une fois par montage, latch local
  `lockReleased` après libération — qui n'est pas un invariant du bail.
- Contexte event sur la fiche et l'éditeur : convention unique `?event=<id>` portée par `lib/recipes/recipe-links.ts` (cartes event, fiche, éditeur, duplication). Les deux pages ramènent à l'onglet Recettes de l'event via `PageBack` ; la duplication propage le contexte et la fiche/éditeur le conservent après sauvegarde. Un event invisible (règle participant) ne casse pas l'affichage : la section partage rend une entrée neutre. Navigation programmatique : `navigateTo` sépare `pathname` et query avant `navigate` (contrat sv-router) — un `href` complet est accepté et la query ne pollue jamais `route.params`.
- **Droits d'édition d'une recette — un seul écrivain : l'éditeur.** Sur la
  fiche, `RecipeSharingSummary` est en lecture seule : auteur, collaborateurs
  `permissionWrite`, événements liés `eventIds` avec le chip « N via
  événements », historique sous filet et message « Vous pouvez / ne pouvez pas
  modifier cette recette ». Sa seule action immédiate est « Ajouter au menu
  d'un événement » (`AddRecipeToEventModal` mode `menu` →
  `eventsStore.addRecipeToEvent`), sans aucun droit accordé ; l'auteur a le CTA
  « Modifier les droits d'édition » vers `recipeEditSharingHref`
  (`?focus=sharing`), le non-auteur la note vers `recipeDuplicateHref`
  (version alternative).
- Dans l'éditeur, `RecipeSharingForm` porte `permissionWrite` et `eventIds` en
  **brouillon** : ni toast ni écriture avant le Save de la navbar. Le Save pose
  d'abord `ensureRecipeInEventMenu` pour chaque lien nouveau
  (`ResourceLockedError` → abandon **avant** l'update, formulaire intact), puis
  `recipesStore.updateRecipe` avec contenu + droits. Retirer un lien est la
  révocation explicite ; retirer la recette du menu ne révoque pas le lien —
  l'état « lié sans menu » est un avertissement, jamais réparé implicitement.
- Le bail est figé sur `persistedRights` capturé au chargement : ni un
  collaborateur ni un lien ajouté au brouillon ne rekey la page (ADR 0018). Le
  CTA `?focus=sharing` fait descendre l'éditeur vers `#recipe-sharing` une
  seule fois, après `pageState === "ready"`.
- Historique recette : `services/pb-recipe-revisions.ts` lit `recipe_revisions` à la demande (expand `userId` best-effort, attribution résolue par `resolveUserNames`), `RecipeRevisionsStore` cache 60 s par recette. Le hook stocke l'**état avant remplacement** : la fiche liste les versions antérieures et ouvre un panneau de comparaison (`RecipeVersionPanel`) ; le revert y vit, après consultation, et passe par `lib/recipes/recipe-revision.ts` : payload **contenu seul** (identité, `permissionWrite`, `eventIds`, champs système et `lockedBy` filtrés), update ordinaire qui stocke d'abord l'état remplacé. Rétention : tout conserver.
- Ajout au menu : ouvert aux événements que l'utilisateur peut modifier au sens de la règle serveur (`createdBy`, `guestUsers`, membre d'équipe), pas seulement `getUpcomingEventsForUser()` — cette dernière reste la définition de « mes événements » pour la navigation et exclut les invités individuels. L'édition complète d'un événement reste gatée par `canUserEditEvent` (ADR 0002) : l'ajout au menu est un geste léger et réversible, pas une édition d'événement.
- `RecipeSharingSummary` et `RecipeHistorySection` sont deux sections distinctes de la fiche : le snippet `history` n'existe plus dans le contrat de la gouvernance.
- Suppression d'une recette : `RecipeDeleteModal` avertit avec `findEventsReferencingRecipe` avant l'appel ; le hook serveur reste autoritaire (refus 400 si un event `proposition`/`confirmed` la référence). Le message de refus est possédé par l'app (`resolveRecipeDeleteError`), jamais le texte serveur.
- Dates de prêt (`materiel_loan.startDate`/`endDate`) : jours sans heure. Les comparer via `toInputDate` et le jour local (`todayInputDate`), jamais via `new Date("YYYY-MM-DD")` en UTC — un prêt qui se termine aujourd'hui reste en cours, il ne bascule en retard qu'au jour suivant. L'arithmétique de journée passe par `addCalendarDays`. Le statut « En retard » se lit sur `endDate` ; `expectedReturnDate` ne le supprime pas — elle pilote la disponibilité.
- **Événement clôturé** : `utils/events.utils.ts::isEventEditClosed` — à partir du surlendemain de `dateEnd` (jour local, comparaison sur `toInputDate`/`todayInputDate`), le lendemain restant ouvert pour les notes. Effets : `EventMaterielPage::canEdit` passe à faux et la page affiche le bandeau `#info-closed-event` ; sur `EventEditPage`, les boutons de statut sont désactivés (`canManageLifecycle`) et `PermissionsManager` reçoit `canInvite={!editClosed}` (invitations, minimum de participants, lien de partage) ; `EventLayout::canEditEvent` retire le slot « Inviter ». Le contenu — titre, description, repas et donc les dates, `dateStart`/`dateEnd` dérivant des repas — reste éditable : une date postérieure rouvre l'événement. `canUserEditEvent` reste le droit d'édition (créateur + participants confirmés) ; la clôture s'y ajoute plutôt que d'y entrer, pour ne pas figer toutes les pages event. Aucun changement serveur : `events.updateRule` reste grossière et une requête directe hors UI passe ; la route `event-loan-reduce` répond `Prêt introuvable.` (404) pour un prêt disparu.
- Jamais un sync (ni une écriture Dexie) déclenché depuis un `$effect` qui lit aussi ces données : cycle lecture→écriture = boucle de sync (CreateLoanModal, 22-10). Déclencheurs valides : handler, `onMount`, orchestrateur `main.ts` — ou `untrack()` + garde d'ouverture si l'effet est le point d'entrée voulu. La fraîcheur en session vient du SSE et de l'orchestrateur de resync, pas des composants.
- Timer programmé par un `$effect` (focus différé, debounce visuel) : **retourner son `clearTimeout`** depuis l'effet — sinon il survit au démontage et, en test, tire après la destruction de `document` par jsdom (`ReferenceError` non gérée → run rouge alors que tous les tests passent). Timer armé depuis un handler : id stocké, `clearTimeout` avant ré-armement et `onDestroy`.

## Typage

- `src/lib/types/pb-generated.ts` = vérité du schéma PB (pocketbase-typegen, **ne pas modifier à la main**, régénérer via `bun run generate-types`). Les valeurs d'enum (select) n'existent qu'ici, en `as const`.
- Les shapes JSON métier (`events.meals`, `recipes.ingredients/astuces`, `recipes.materiel` typé `RecipeMaterielRef[]`, `products.store`, `recipe_revisions.snapshot` typé `RecipeRevisionSnapshot`) sont typées dans `pb.d.ts` — le typegen les produit en `unknown`. Toute nouvelle collection JSON doit y être typée, sinon résurrection du cluster `{}`/`unknown` au `check`. Les parse fns acceptent le natif PB + le legacy `string[]` — exception : `recipes.materiel` a un format unique `{ ref, name }[]` sans lecture legacy `string[]` (ADR 0025). Les todos ne sont plus un JSON d'event : la collection `event_todos` est typée dans `pb-generated.ts` et `pb.d.ts`.
- Les record types applicatifs (`Materiel`, `MaterielLoan`, …) dans `pb.d.ts` sont alignés **à la main** sur `pb-generated.ts` : `generate-types` ne les touche pas. Tout champ ajouté au schéma doit y être répercuté à la main, sinon il reste invisible côté app malgré une regen verte.

## Build & dev

- `bun run build` → `svelte-app/dist/`, base `/` en dev comme en prod, chunks manuels `@lucide/svelte` + `pocketbase`, minify esbuild.
- Assets (`/icons/`, `/images/`, `/fonts/`, PWA) servis depuis `svelte-app/public/` en dev comme au build (toolchain Hugo supprimée 16-10). Proxys Vite : `/cantines` et `/sitemap.xml` → `http://localhost:8090` pour les pages publiques d'équipes (voir § Pages publiques d'équipes (hors SPA)), et `/api` → `http://localhost:8090` — même routage qu'en prod (Traefik envoie `/api/*` à PocketBase), nécessaire aux URL relatives de fichiers (`/api/files/...`) rendues par la SPA comme par le HTML public.
- `bun run format` / `bun run format:check` (depuis la racine) : `bun fmt` (natif bun 1.4.4, remplace prettier) sur tout le repo, config `bunfig.toml` `[fmt]` + `.prettierignore` (toujours lu). Tri Tailwind activé : ordre canonique Tailwind **sans contexte daisyUI** (pas d'équivalent de `tailwindStylesheet`) — normalisation one-shot des `.svelte` le 24-10 (ordre d'attributs `class` uniquement, cascade CSS inchangée). Le tri ne s'engage que là où `tailwindcss` se résout depuis le fichier (sous `svelte-app/`).

## Vérifier

Canons complets : [svelte-app-testing.md](svelte-app-testing.md) — branche par
besoin : quel check voit quoi ; harnais (stub PocketBase, stubs jsdom, fabriques
de store) ; tests d'architecture, de registre et de conformité SDK ; attente par
condition ; gate de valeur d'un test composant ; sélecteurs ; pièges de montage
et `$bindable`.

- `bun run check` = `svelte-check-native` 2.0.0 (mode TypeScript 7.1,
  content mappers) `--incremental` + `tsc` node : a11y, runes, compile, CSS
  et erreurs de type des `.svelte`
  (`--incremental` obligatoire tant que `tsconfig.app.json` est
  `composite: true` — voir [svelte-app-testing.md](svelte-app-testing.md)
  § Quel check voit quoi).
- `bun run test` = vitest ; ciblés d'abord (`test -- <fichiers>`,
  `test:related`), complète à l'atterrissage — table :
  [svelte-app-testing.md](svelte-app-testing.md) § Quand lancer quelle suite.
  `bun run check:cycles` (racine) pour les cycles d'import.

## Pages publiques d'équipes (hors SPA)

Les pages publiques `/cantines`, `/cantines/{slug}`, `/cantines/{slug}/contact`,
`/cantines/{slug}/merci` et `/sitemap.xml` sont **rendues par PocketBase** (HTML
serveur, hors SPA) — contrat des routes, en-têtes, SEO et fail-closed :
[`pocketbase_collections.md`](pocketbase_collections.md) § Routes des pages
publiques d'équipes et [`pocketbase-flux-metier.md`](pocketbase-flux-metier.md)
§ Pages publiques d'équipes ; arbitrages :
[ADR 0026](adr/0026-pages-publiques-rendu-pocketbase.md),
[ADR 0027](adr/0027-pages-publiques-hors-sync.md),
[ADR 0028](adr/0028-evenements-publies-champs-publics.md).

- **Assets servis par la SPA/Nginx** (`svelte-app/public/`) :
  `team-pages-themes.css` (palettes et variables des thèmes — `:root` Enka et
  les huit blocs `.theme-*` —, **aucune règle d'élément**, partagée par le
  gabarit public et l'onglet Apparence), `team-pages.css` (mobile-first, une
  colonne par défaut, deux colonnes à `@media (min-width: 48rem)`, cibles
  ≥ 44 px), `images/og-default.png` (1200×630), `robots.txt` (ligne
  `Sitemap:` — domaine de repli à confirmer au déploiement),
  `confidentialite.html` (page statique RGPD autonome, servie par Nginx hors
  préfixe `/cantines`, styles `/team-pages-themes.css` + `/team-pages.css`,
  sans placeholder).
- **Dev local** : `vite.config.ts` `server.proxy` route `/cantines`,
  `/sitemap.xml` et `/api` vers `http://localhost:8090` (PocketBase ne sert pas
  les assets de `public/`, et les images des pages publiques sont des URL
  relatives `/api/files/...` qui se résolvent sur l'origine de la page) ; dans
  `scripts_dev/.env.local` (sourcé par
  `scripts_dev/pb-dev.sh`, qui relaie ses arguments au binaire et signale
  les variables absentes au démarrage) : `ENKA_BASE_URL` — origine du serveur
  Svelte de l'arbre (`http://localhost:5173` par défaut, le port dédié d'un
  arbre secondaire sinon), `ENKA_PUBLIC_CONTACT_EMAIL=contact@enka-cookbook.app`,
  `ENKA_CONTACT_MAIL_DRY_RUN=1`. Sans les deux premières, pages
  répondent 500 en échec fermé.
- **Service worker** : `vite.config.ts::pwaConfig.workbox.navigateFallbackDenylist`
  = `[/^\/cantines(\/|$)/, /^\/(sitemap\.xml|confidentialite(\.html)?)$/]` — la
  coque SPA n'est jamais servie sur ces chemins. `pwaConfig.workbox.globPatterns`
  inclut l'entrée explicite `"index.html"` (pas `*.html` : `public/confidentialite.html`
  reste hors precache) pour que `createHandlerBoundToURL("index.html")` dispose
  de son entrée dans le `sw.js` construit (135 entrées de precache, denylist
  conservée).
  **SvelteKit 3 service-worker** (sorti 01-10-2026) : `$service-worker` est
  supprimé au profit de `$app/service-worker` (contexte typé dans un projet TS
  séparé `src/service-worker/`), `$app/env`, `$app/manifest`, `$app/paths` ; la
  SPA reste hors SvelteKit (`vite-plugin-pwa` + workbox) — constat documentaire,
  aucun changement d'architecture.
- **Découverte** : lien « Cantines » dans `HeaderNav.svelte` vers la page
  rendue par PocketBase (présent visiteur et membre), porteur de
  `target="_blank" rel="noopener noreferrer"` : sv-router intercepte toute
  ancre même origine sans `target` (`onGlobalClick`) et ferait une navigation
  SPA sans route (404) ; `target` impose la navigation document et ouvre le
  site public à côté de l'app ; liens croisés annuaire ↔ pages ↔ pied de page.
- **Page publique d'équipe** : la configuration est une **page drill-in**
  `/dashboard/teams/:teamId/page-publique` (`TeamPublicPageEditRoute.svelte`
  keyé sur `teamId`, `TeamPublicPageEdit.svelte`), pas un onglet de modale —
  elle ne porte que des informations publiques. Accès : un **owner** édite
  (`team_pages` réservée aux owners par les règles serveur), un **membre non
  owner** lit l'écran en lecture seule — tous les contrôles désactivés,
  bascule comprise, hint « Seuls les responsables de l'équipe peuvent modifier
  la page publique. » — et déclenche la lecture (seuls les membres chargent la
  page, TTL du store), un **non-membre** garde le bandeau « La page publique
  est réservée aux responsables de l'équipe. » sans aucune lecture ; une équipe
  inconnue rend « Équipe introuvable. ». L'appartenance se déduit de l'équipe
  en store (`members[].id`/`userId` comparé à `globalState.userId`), le rôle
  owner de `globalState.isTeamOwner`. Structure :
  `PageContent width="reading"`, `PageBack` → `/dashboard`, `PageHeader`
  « Page publique » avec le nom de l'équipe en `meta`, le badge d'état
  (`Publiée` / `Brouillon`) et deux actions L3 (boutons `btn` pleine taille) :
  « Voir la page publique » (`btn btn-outline`, nouvel onglet, seulement si
  `page.published`) et « Voir les autres cantines » (`btn btn-ghost`,
  `/cantines`, nouvel onglet, toujours visible) ; sous le header, un paragraphe
  explicatif permanent en langage non technique rappelle que la page est la
  vitrine publique de la cantine, distincte de la description interne réservée
  à l'équipe. **Carte de publication en tête**
  (`card bg-base-100 shadow-xl`, `data-role="public-page-publish-toggle"`) :
  titre `card-title` « Page publique » avec l'icône `Globe` et un vrai
  interrupteur (`input.toggle.toggle-lg` lié à `published`, libellé
  `.toggle-row` « Page visible publiquement ») — **champ du formulaire** :
  la bascule ne fait que modifier un champ, l'écriture de la publication est
  l'enregistrement lui-même (contenu + `published` dans le même payload, à la
  création comme à la mise à jour). Seuls le rôle, le chargement et l'écriture
  en vol la désactivent (`data-role="publish-disabled-reason"` : non-owner,
  « Chargement de la page… », « Enregistrement en cours… ») — jamais le
  brouillon sale ni une validation. `ConfirmModal` warning « Publier la page
  publique » seulement quand l'enregistrement fait passer la page de brouillon
  à publiée (annuler ne touche à rien, le formulaire reste sale) ; masquer
  n'est ni confirmé ni bloqué, même au formulaire invalide. Le badge et « Voir
  la page publique » suivent l'état serveur (publié effectif), la bascule
  porte l'intention non enregistrée. Le hint de la carte
  (`data-role="publish-hint"`) suit l'état visé — publié : « La page deviendra
  publique à l'enregistrement ; les changements sont visibles d'ici 5
  minutes. » ; brouillon : « La page reste un brouillon, invisible
  publiquement, jusqu'à sa publication. » — et le toast de succès suit l'état
  enregistré (cache edge `max-age=60, s-maxage=300`).
  **Deux onglets sur la route** — `tablist`/`tab`/`tabpanel` `Contenu` et
  `Apparence` (`tabs tabs-border sm:tabs-lg font-bold`, icône `FileText` /
  `Palette` avant le libellé), flèches et Home/End, `tabindex` itinérant — un
  seul état de formulaire, un seul `Enregistrer`, `dirty` global dérivé
  (signature vs baseline) et garde de sortie couvrant les deux.
  **Contenu** — `TeamPublicPageFields.svelte`, une **carte par section**
  (`card bg-base-100 shadow-xl` + `card-body`, titre `card-title` et icône
  lucide : `IdCard`, `MapPin`, `FileText`, `CalendarDays`, `Mail`, `Type`),
  lignes d'interrupteur en `.toggle-row` (libellé `text-sm` rétabli —
  `.fieldset` imposait `text-xs` — et atténué quand l'interrupteur est
  éteint), icône dans les champs `city` (`Building`) et `contactEmail`
  (`Mail`) : **Identité publique** (`name` ≤ 50, préfillé
  depuis `teams.name` tronqué à 50 sur une page encore absente, sous-label nom
  affiché sur la page et dans l'annuaire, requis pour publier ; `slug` généré
  serveur en lecture seule et, dessous, le **lien public** inline — `code`
  tronquant `window.location.origin + "/cantines/" + slug` et bouton de copie
  icône seule `btn btn-ghost btn-square btn-sm`, `aria-label`/`title` « Copier
  le lien public », `copyLink` ; les deux champs n'apparaissent que lorsque la
  page existe),
  **Localisation** (ordre région → département → ville : `region` 18 régions
  en pleine largeur, **facultative** et sans `required`/`aria-required`,
  sous-label « Facultatif : renseignez-la pour que votre page apparaisse dans
  le filtre par région de l'annuaire. » ; grille 2 colonnes `department` ≤ 60
  texte libre aidé par une auto-complétion sur les 101 départements français —
  `data/departements.ts` (code + libellé) consommé par `AutocompleteInput`
  (`clearOnSelect` faux), valeur enregistrée = libellé — puis `city` ≤ 50),
  **Présentation** (sous-titre de carte rappelant que les sections sans
  contenu ne s'affichent pas — « À propos » exige un résumé ou une
  présentation, « Annonces » exige des annonces ; légende résumé
  « Votre cantine, en quelques mots »,
  `summary` ≤ 250 — `TEAM_PAGE_SUMMARY_MAX` — avec sous-label « Apparaît en
  tête de votre page, sur votre carte dans l'annuaire des cantines et dans la
  description de la page. » et compteur ; `body` ≤ 2000, sous-label « Apparaît
  dans la section « À propos » de votre page, sous le résumé. » ; `annonces`
  multi-ligne ≤ 1200, sous-label « Apparaît dans une section « Annonces » de
  votre page, juste après la présentation. », compteurs), **Événements**
  (toggle `toggle-primary` « Afficher les prochaines cantines » lié à
  `publicEventsEnabled`, défaut vrai ; sous-label renvoyant à la section
  « Pages publiques » de l'édition d'événement et précisant que seuls les
  événements confirmés et publiés apparaissent), **Contact** (interrupteur
  « Afficher le formulaire de contact » coché par défaut ; puis interrupteur
  `replyViaContactEmail` (défaut faux) « Autoriser la réponse directe par
  email » — par défaut le visiteur répond depuis une page dédiée (bouton
  « Répondre à l'équipe » dans l'email) : sa réponse est enregistrée dans
  l'application et l'équipe est notifiée par email ; activé, il répond
  directement à l'email depuis sa messagerie, la réponse arrive dans la boîte
  de `contactEmail` et n'apparaît pas dans l'application ; dans les deux cas
  les admins et les membres ayant activé les notifications reçoivent un email
  à chaque nouvelle demande ; désactivé avec un hint quand le formulaire de
  contact est coupé, aucune réponse n'étant possible ; le champ `contactEmail`
  est toujours rendu **sous** ce toggle, désactivé avec un hint d'activation
  tant que le mode n'est pas actif ou que le formulaire est coupé — il n'est
  requis pour publier que dans ce cas, `contactEmailValid` et la validation
  locale d'enregistrement suivant la même règle), **Textes des sections** (quatre titres une ligne —
  `sectionAboutTitle`, `sectionAnnoncesTitle`, `sectionCantinesTitle`,
  `sectionContactTitle` ≤ 40 avec compteur — et l'intro du formulaire
  `contactFormIntro` en textarea ≤ 300, pré-remplis avec le texte par défaut
  quand la valeur en base est vide, aide « Laissez un champ vide pour revenir
  au texte par défaut. » ; le titre des cantines est désactivé avec son hint
  quand `publicEventsEnabled` est faux, le titre de contact et l'intro quand
  `contactFormEnabled` est faux, valeurs conservées dans le payload).
  **Apparence** — une carte thème, une carte réglages
  (`TeamPublicPageAppearance.svelte`, icônes `Palette` et `Heading1`) et une
  carte média : neuf **vignettes radio**
  de thème (`TEAM_PAGE_THEMES` : Enka, Océan, Forêt, Ambre, Aubergine, Corail,
  Ardoise, Nuit, Cave), sélectionnables au clavier, chacune montrant fond,
  primaire, accent, soulignement et pied de page — construites par la classe
  `.theme-<slug>` appliquée à la vignette et les variables de
  `svelte-app/public/team-pages-themes.css` (feuille de variables seules, liée
  par `layout.html` et par l'onglet via `<svelte:head>`, aucune palette
  dupliquée en TS) ; les trois réglages de titre sur une **ligne `flex-wrap`**
  (taille `compact`/`normal`/`large` en `<select>` en largeur naturelle —
  libellés Compact / Normal / Ample —,
  interrupteurs `.toggle-row` soulignement défaut vrai et majuscules défaut
  faux) ; `TeamPublicPageMedia.svelte` : logo et bannière derrière des boutons
  **Choisir** (sans image) / **Modifier** (image présente) — l'input fichier
  `sr-only` vit dans un `<label class="btn btn-outline btn-sm">`, focus visible
  au clavier — plus **Retirer** (accept jpeg/png/webp, refus local au champ
  hors type ou > 2 Mo), image préparée dans le navigateur avant envoi
  (`utils/prepare-image.ts` : plus grande dimension bornée — 512 logo,
  1600 bannière —, sans agrandir, ratio conservé, ré-encodage jpeg/webp
  qualité ~0,85, pipeline canvas derrière un seam injectable), aperçu immédiat
  par URL d'objet (`URL.createObjectURL`, révoquée au remplacement, au
  rechargement du formulaire et au démontage), « Retirer » rendu seulement
  quand une image existe et effectif à l'enregistrement (champ à chaîne vide
  en multipart) ; aucun lien « Ouvrir la page publique » en bas de l'onglet —
  l'action du header suffit (elle n'existe que publiée, un brouillon répond
  404). Bornes, slugs et textes par défaut dans
  `pb-team-pages.ts` (`TEAM_PAGE_NAME_MAX`, `TEAM_PAGE_CITY_MAX`,
  `TEAM_PAGE_DEPARTMENT_MAX`, `TEAM_PAGE_ANNONCES_MAX`,
  `TEAM_PAGE_SUMMARY_MAX`, `TEAM_PAGE_SECTION_TITLE_MAX`,
  `TEAM_PAGE_CONTACT_FORM_INTRO_MAX`, …) ; un test d'égalité importe
  `pocketbase/pb_hooks/lib/team-pages-view.js` pour que les défauts et slugs
  client et serveur restent identiques.
  `Enregistrer` vit dans les actions navbar (« Page publique ») et s'active
  **dès que le formulaire est sale** (`!dirty || saving || !loaded`, la
  bascule de publication rend le formulaire sale) ; un seul envoi couvre les
  deux onglets et porte le payload `TeamPageInput` (jamais `slug` ni `team` ;
  `published` en fait partie), bascule en multipart
  quand un fichier est choisi ou retiré (un « Retirer » envoie le champ à
  chaîne vide) ; l'enregistrement relit le record rendu et recapture la
  baseline (URLs d'image résolues du serveur).
  **Validation réactive** : l'erreur d'un champ n'apparaît qu'après la
  première interaction avec ce champ (sortie ou modification) ou le premier
  essai d'enregistrement d'une page publiée, jamais au chargement ; au clic,
  une validation locale ordonnée (nom public vide, puis email invalide si
  formulaire actif et réponses par email ; région non validée) ne joue que
  pour une page envoyée publiée (`published`, miroir d'`onRecordValidate`) —
  un brouillon incomplet s'enregistre, masquer n'est jamais bloqué — et
  bloque l'écriture en cas d'échec : `fieldError` passe
  `aria-invalid` et un message `role="alert"` sur le champ fautif, toast
  `toastService.error`, aucune écriture ; un champ bloquant situé dans l'autre
  onglet fait basculer sur cet onglet puis donner le focus au champ ; un échec
  serveur (mime ou taille d'image refusés) remonte au champ concerné et active
  l'onglet Apparence. Les autres échecs serveur/réseau passent par
  `reportActionError`. `UnsavedChangesGuard` protège le dirty, bascule
  comprise. Publication : le record `team_pages` est créé au premier
  enregistrement (brouillon par défaut, publié si la bascule est cochée), slug
  serveur ; états chargement / erreur + relance / absence « Pas encore de page
  publique — enregistrez pour la créer. » ; la région n'est pas un motif de
  blocage ; le serveur reste autoritaire (mêmes règles à l'enregistrement).
  Le modal `TeamDetailModal.svelte` garde **Membres**,
  **Invitations** et **Paramètres** (nom et description internes : légendes
  « Nom (interne) » / « Description (interne) », sous-label « Visible
  uniquement par les membres de l'équipe — jamais publiée. » ; non-owner en
  lecture seule) ; depuis Paramètres, un bouton owner-only « Configurer la
  page publique » ferme le modal puis navigue vers la page (désactivé tant
  que les paramètres sont sales, avec message, pour ne pas perdre la saisie).
  Dans `TeamDashboardCard.svelte`, l'en-tête porte un lien libellé « Page
  publique » (icône Globe) vers cette page et le bouton « Gérer » (à la suite
  des membres) ouvre le modal sur l'onglet Membres ; l'ancien engrenage et
  « Inviter » ont disparu.
- **Boîte de réception** : section « Demandes de contact » dans
  `TeamDashboardCard.svelte` (compteur `new` exact sur le titre de section, 3
  dernières, lien « Voir toutes les demandes », états chargement /
  `RetryNotice` / vide ; jamais de badge sur le déclencheur du dock ni dans
  `StatusBar`) ; pages `ContactRequestsPage.svelte` (filtre statut, recherche
  — nom, email, objet et message —, pagination 20, `PageBack` → `/dashboard`,
  objet `subject` affiché sous l'expéditeur (`data-role="contact-subject"`),
  badge « Proposition d'événement » sur la ligne quand
  `requestType === "event"`) et `ContactRequestDetailPage.svelte`
  (`PageHeader` avec l'objet `Objet : …` en `meta`, message initial daté
  `created`, fil à deux voix `messages` — auteur `byName` (repli « Équipe »)
  pour `team`, « Visiteur » pour `visitor`, mention « email non envoyé »
  seulement sur les entrées `team` à `emailOk` faux —, formulaire de réponse
  dont l'aide rappelle que le visiteur poursuit l'échange par le lien de
  l'email, archivage membres, suppression owners avec `ConfirmModal`, passage
  `new → read` par update partiel `{ status: "read" }` à l'ouverture du détail,
  section « Proposition d'événement » — date, couverts et lieu — rendue
  seulement pour `requestType === "event"`). Une réponse du visiteur par le
  lien de conversation ajoute une entrée `visitor` et repasse le statut à
  `new` (rouvre `archived`). Utils de libellés/badges :
  `utils/contact-request-status.ts` — `new` vaut « À traiter ».
- **Préférence utilisateur** : troisième interrupteur dans
  `NotificationPreferencesCard.svelte` (« Nouvelles demandes de contact de mes
  équipes », `data-role="notify-contact-requests"`, mention « Les responsables
  de l'équipe sont notifiés dans tous les cas. »), sauvegarde immédiate au
  geste, rollback en échec, `allowWrite()` avant mutation ;
  `UserPage.svelte` passe `globalState.user?.notifyContactRequests ?? false` ;
  service `pb-auth.ts::updateContactNotifications` (`users.notifyContactRequests`).
- **Événement publié par équipe** : le bloc « Pages publiques » vit dans le
  `LeftPanel` de `EventEditPage.svelte`, sous « Lien de partage »
  (`PermissionsManager.svelte` expose un snippet `publicPages` rendu entre le
  lien de partage et les participants), en `bg-base-100`, et n'apparaît qu'avec
  au moins une équipe éligible : une case par équipe de l'utilisateur actif
  dont la page publique est activée (`published && publicEventsEnabled`, lue
  par `teamPageStore` depuis `team_pages`, lisible par les membres), libellée
  avec le nom de l'équipe, précédée d'une `alert-info alert-soft` expliquant ce
  qui sera public. Cocher pose une entrée `{ id, name }` dans `publicTeams`
  (nom forcé serveur) ; la première coche (aucune équipe cochée avant) ouvre
  `EventPublicFieldsModal.svelte` pré-remplie **en copie** (si les champs
  publics sont vides) description, dates internes et lieu interne, avec mention
  que les valeurs copiées ne suivront plus l'événement interne ; champs
  `publicDescription` (≤ 2000), `publicDateStart` (requis), `publicDateEnd`
  (optionnel, ≥ début), `publicLocation` (≤ 200, aide « le lieu du service, qui
  n'est pas forcément le lieu de cuisine »). Décocher retire l'entrée sans
  vider les champs publics ; recocher rouvre la modale avec les valeurs
  publiques. Le brouillon dérive `listedPublicly = publicTeams.length > 0`
  (miroir recalculé serveur au save). Les champs font partie du formulaire et
  du save de l'événement (`isDirty`, `draftSignature`,
  `applyPersistedToDraft`, `validateEventData`, `saveEventData`,
  `UpdateEventData`, `EventsStore`), sous le bail d'édition existant
  (`withLeaseForGesture`). Badge « Page publique : <nom> » dans l'en-tête
  (`PageHeader`, `data-role="public-team-badge"`) depuis
  `currentEvent.publicTeams`, visible par **tous** les participants grâce au
  snapshot. Bornes et règles des champs publics partagées côté client par
  `utils/event-public-fields.ts` (`EVENT_PUBLIC_DESCRIPTION_MAX`,
  `EVENT_PUBLIC_LOCATION_MAX`, validation des dates publiques) entre la page
  et la modale ; le hook serveur `events-public-fields.pb.js` reste
  autoritaire sur `publicTeams` et la règle de dates.
- **Stores hors sync** : `TeamPageStore.svelte.ts`, `ContactRequestsStore.svelte.ts`
  et `TeamBorrowersStore.svelte.ts` — cache mémoire par clé porté par la
  primitive `utils/keyed-cache.svelte.ts::createKeyedCache` (ADR 0032 : TTL
  60 s, compteur en vol, `readError` par clé, garde d'identité au retour d'un
  `await`, `setEntry` remplace et efface l'erreur de lecture, `invalidate`
  retire l'entrée) ; chaque store garde son `writeError` unique et sa logique
  métier ; identité notifiée par les composants
  (`setIdentity(userId)`/`clearIdentity`), jamais par lecture de
  `globalState`/`pb.authStore` dans un store ; aucune écriture Dexie, aucune
  table de registre. Les demandes de contact portent en plus une déclaration
  SSE de session (`team_contact_requests/*`, signal de refetch — ADR 0027
  amendé).

## Espace emprunteur d'équipe (hors sync)

Le rôle **Emprunteur d'équipe** et son cycle sont décrits dans
[pocketbase-flux-metier.md](pocketbase-flux-metier.md) § Emprunteurs d'équipe ;
schéma, règles et routes dans
[pocketbase_collections.md](pocketbase_collections.md) § Collections
`team_borrowers` et `team_borrower_settings` et § Routes emprunteur et gestion
des emprunteurs ;
arbitrage : [ADR 0029](adr/0029-emprunteurs-equipe-hors-sync.md). Côté app,
tout passe par des services directs, sans Dexie, sans registre de sync, sans
tombstone ni SSE :

- **Service Espace emprunteur** `services/pb-borrowers-space.ts` :
  `joinBorrowerByLink(token)`,
  `getBorrowerSpace(teamId, {clientToday, startDate, endDate, excludeLoanId?})`
  (`excludeLoanId` retire un prêt du comptage de disponibilité),
  `createBorrowerLoanRequest` (endpoint collection
  `materiel_loan`, **jamais** `MaterielStore.createLoan`),
  `updateBorrowerLoan`, `cancelBorrowerLoan`, `returnBorrowerLoan` ; types et
  normalisation défensive (`BorrowerSpace`, `BorrowerSpaceLoan`,
  `BorrowerSpaceEvent`, `events?`, `eventId`/`eventName` sur les prêts),
  erreurs typées (401/403/404) ; `entryId`
  généré par `newPbId()` stable tant que le payload soumis est identique (rejeu
  idempotent), renouvelé s'il change. `createBorrowerLoanRequest` omet
  `eventId` quand le sélecteur est vide ; `updateBorrowerLoan` ne transmet
  `eventId` que lorsqu'il est fourni (chaîne vide = détachement).
- **Service et store côté responsable** `services/pb-borrowers-owner.ts`
  (`getBorrowerSettings`, `ensureBorrowerSettings`, `updateBorrowerSettings`,
  `rotateBorrowerSettings`, `listBorrowers`, `inviteBorrowers`,
  `revokeBorrower`) et `stores/TeamBorrowersStore.svelte.ts` (deux caches
  `createKeyedCache` par équipe — `settings` et `borrowers` —, TTL 60 s, vidés
  au changement d'identité via `setIdentity`/`clearIdentity` notifiés par les
  composants, mis à jour après écriture — les réglages sont remplacés depuis la
  réponse serveur, la liste relue en force après invitation/révocation).
- **Route `/emprunter/:teamId`** (publique, sans `authGuard` — connexion en
  place) : `routes/BorrowerSpacePage.svelte`. Le paramètre `?token=` déclenche
  l'adhésion au montage ; un visiteur non authentifié voit le jeton mémorisé
  dans la clé `sessionStorage` dédiée `pending_borrower_join_token` (distincte
  de `pending_join_link`), l'`AuthModal` s'ouvre et l'adhésion reprend après
  connexion (`refreshAuthAfterLogin`). Dès qu'une issue est connue, `?token=`
  est retiré de l'URL (`history.replaceState`) ; une réponse portant `teamId`
  fait foi → redirection vers `/emprunter/{teamId}` sans query. Écrans : lien
  invalide (`invalid_token`), lien désactivé (`link_disabled` : l'équipe gère
  les emprunteurs par invitation), « Accès retiré » (`revoked`), accès non
  accordé (`none`), renvoi vers l'espace équipe (`member`,
  `/dashboard/materiel/{teamId}`, `/dashboard` en repli sans `teamId`).
- **États de l'Espace** : `active` — choix de période, catalogue avec
  Disponibilité sur période, formulaire de **Demande d'emprunt** avec
  sélecteur « Événement lié » (défaut « Aucun événement », options bornées à
  `space.events`, libellé « Événement lié », sans `required` natif) —
  `BorrowerLoanRequestForm.svelte` — liste de ses demandes/emprunts
  avec phase libellée et actions modifier / annuler / déclarer un retour
  (`BorrowerLoanActions`, `BorrowerLoanEditForm`, `BorrowerLoanReturnForm` —
  nouveaux composants hors sync ; `LoanForm`/`LoanReturnForm` ne sont pas
  réemployés) ; l'affichage des prêts porte l'événement lié
  (`data-role="borrower-loan-event"`, nom courant résolu dans `space.events`
  par `eventId`, sinon snapshot `loan.eventName`), actif et révoqué ;
  `revoked` — « Accès retiré » + section restreinte « Emprunts en
  cours » (prêts que la route renvoie) avec annulation jusqu'au jour de début et
  retour si le réglage l'autorise, plus le renvoi `contactUrl` vers la page
  publique de contact si présente. Quand `allowBorrowerReturn` est faux,
  l'action de retour est masquée et un texte explique que seul un membre de
  l'équipe peut enregistrer le retour et que le responsable peut activer le
  réglage. L'édition (`BorrowerLoanEditForm`) porte le même sélecteur
  « Événement lié », désactivé hors `policy.canEditEvent` ; un lien courant
  absent de `space.events` (événement passé, annulé, archivé ou hors prédicat
  participant) garde une option au libellé snapshot pour ne jamais le perdre,
  seule l'option « Aucun événement » détache ; seuls les champs modifiés
  (dont `eventId`) partent. La disponibilité sur période n'est qu'une garde
  d'interface indicative (jamais un contrôle serveur, ni à la création ni à
  l'édition) : `BorrowerLoanEditForm` reçoit `teamId` (plus de prop
  `catalogue`, le catalogue de page sert la Demande d'emprunt), charge la
  disponibilité sur la **période effective** du prêt (`getBorrowerSpace` avec
  `excludeLoanId = loan.id`, à l'ouverture et à chaque changement de date,
  séquence anti-course), borne tous les items (existants et ajoutés) à la
  disponibilité (`max = available`, ligne « Disponible : N »), revalide à la
  soumission quand `materiels` ou les dates partent et refuse localement un
  dépassement (message de `BorrowerLoanRequestForm`, item absent du catalogue
  = disponibilité 0 → retrait obligatoire, prêt déjà surréservé corrigible en
  réduisant/retirant) ; un changement de `notes`/`eventId` seul ne dépend
  jamais de la disponibilité ; une lecture du catalogue en échec bloque
  seulement la sauvegarde des items/dates. La projection `event_materiel` des prêts liés est
  écrite par le serveur au titre du prêt (création, quantités/statut
  d'allocation, retrait) dans la transaction du prêt et arrive par sync/SSE ;
  les gestes participants bornés (regroupement `groupId`, quantité de besoin,
  `who`/`where`/`notes`) restent côté client — règle opérante
  `docs/pocketbase_collections.md` § Projection serveur `event_materiel`
  (ADR 0033) ; primitives issues du nettoyage SPA
  réemployées : `isValidInputDay`, `BorrowerLinkButton`,
  `borrower-presentation`. **Politique miroir** `utils/borrower-loan-policy.ts`
  (`getBorrowerLoanEditPolicy`, `canCancelBorrowerLoan`, `canReturnBorrowerLoan`,
  `getBorrowerLoanPolicy`) : testée en parité contre la lib serveur réelle ;
  l'UI calcule les actions avec un `now` injectable. Chaque geste d'écriture
  appelle `allowWrite()` en tête (refus hors ligne avant réseau, ADR 0016).
  Les formulaires d'édition et de retour remontent leur `dirty` (liaison
  `$bindable`) : la fermeture (bouton ou bascule) demande confirmation
  (`ConfirmModal` warning) seulement si sale, `onSaved` replie sans
  confirmation ; l'édition se vide quand `policy.canEditAny` devient faux, la
  déclaration de retour suit `canReturnBorrowerLoan` (réglage
  `allowBorrowerReturn` et statut du prêt). Les échecs d'action passent par
  `reportActionError` avec résolveur métier (`responseMessageOf`, ou
  `resolveBorrowerSettingsError` de `services/pb-borrowers-owner.ts`) et
  alimentent l'erreur inline ; les refus de validation locale restent des
  messages locaux.
- **Onglet « Emprunteurs » du responsable** dans `TeamDetailModal.svelte`
  (onglet `borrowers`, owner seul comme `invitations` ; un non-owner ramené à
  `members`), panneau `components/teams/TeamBorrowersPanel.svelte` : liste des
  emprunteurs actifs et révoqués (nom, source, dates), formulaire d'invitation
  par emails avec retour par destinataire (introuvable, déjà membre, déjà
  emprunteur, réactivé, invité), révocation confirmée (`ConfirmModal`),
  réactivation par nouvelle invitation, bascule du lien, bascule « Autoriser
  les emprunteurs à déclarer un retour » (défaut désactivé, explication de
  l'effet et du chemin). L'ouverture de l'onglet déclenche `ensure` des
  réglages et le chargement de la liste ; liste et réglages se rafraîchissent
  après chaque écriture. L'`ensure` d'ouverture est une initialisation
  idempotente sans `allowWrite()` (exception dans
  `docs/ui-conventions.md` § Écriture hors ligne) ; `TeamBorrowersStore::writeError`
  est normalisé (résolveur métier → `describeActionError`, détail brut en
  console).
- **Lien emprunteur, QR et impression** :
  `components/teams/BorrowerLinkModal.svelte`, ouverte depuis l'onglet
  Emprunteurs et depuis le bouton `components/teams/BorrowerLinkButton.svelte`
  (`data-action="open-borrower-link"`) de la navbar des pages matériel
  (`MaterielPage.svelte`) et réservations (`LoansPage.svelte`), visible du
  seul owner (`globalState.isTeamOwner`). Le bouton est seul dans le chrome ;
  la modale est rendue au niveau de la page ou du panneau, hors header/dock
  (`docs/ui-conventions.md` § Chrome bas). À l'ouverture : `ensure`. Dialogue
  centré (`fullscreenOnMobile={false}`, `maxWidth="sm"`, en-tête
  `presentation="dialog"` — invariant 13 de `docs/ui-conventions.md`). Affiche
  l'URL complète `/emprunter/{teamId}?token={token}` et un QR SVG généré côté
  client par `uqr` (`utils/borrower-link.ts::buildBorrowerLinkUrl`,
  `renderBorrowerQrSvg`), propose l'impression (planche isolée ne contenant
  que la carte QR/lien), la bascule du lien et la régénération du jeton avec
  confirmation. `uqr` (`^0.1.3`, MIT) est une dépendance de
  `svelte-app/package.json` + `svelte-app/bun.lock`.
- **Rappel d'acceptation** : `utils/borrower-accept-reminder.ts` —
  `isBorrowerDepositedLoan(loan, members)` est vrai si `borrowerUser` est
  renseigné et absent des membres de l'équipe (`team.members`, un prêt
  historique sans `borrowerUser` ou d'un membre → faux) ;
  `buildBorrowerAcceptReminder()` nomme le réglage « Autoriser les emprunteurs
  à déclarer un retour », son effet et où le changer (onglet Emprunteurs).
  Lors de la confirmation (« Confirmer ») d'un prêt déposé par un emprunteur
  dans `LoansPage.svelte` (`confirmAcceptLoan`, `ConfirmModal` de
  `pendingAcceptLoan`), le message affiche ce rappel ; un prêt de membre
  n'affiche aucun rappel ; le reste du flux d'acceptation est inchangé.
- **Dashboard inchangé** : une Demande d'emprunt est un `materiel_loan` de
  l'équipe (`ownerId`) : elle apparaît par le sync existant sur les cartes de
  tableau de bord et dans les réservations des membres avec le badge
  « À confirmer » habituel, sans distinction visuelle ni composant nouveau.
- **Présentation** : l'Espace emprunteur et l'onglet Emprunteurs réemploient
  les libellés de phase existants (`getLoanPhaseLabel`), `ModalContainer`,
  `ConfirmModal`, les classes daisyUI et le mécanisme `print:*` (isolation de
  la planche QR). Les libellés et dates partagés vivent dans
  `utils/borrower-presentation.ts` (`lineName`, `formatDay`, `sourceLabel`,
  `outcomeLabel`, `lineDates`, `outcomeBadgeClass`, `loanPhaseLabel`,
  `loanItemsLabel`). Les aides, notes et lignes de prêt restent des textes inline
  (`<p>`, `<li>`) plutôt que `HelpAction`/`InfoCollapse`/`LoanItemReadRow`, et
  l'impression utilise un bouton d'action de modale plutôt que le bouton
  circulaire `PrintButton` du header : choix de présentation sans effet de
  contrat.

## Parcours compte (suppression) — lot 2

Le socle serveur est [ADR 0014](adr/0014-suppression-de-compte.md) ; la
politique des relations `users` est dans
[pocketbase-flux-metier.md](pocketbase-flux-metier.md) § Suppression de compte.
La page ne porte que le geste : le refus reste autoritaire au serveur
(`onRecordDelete`), la modale ne recalcule aucun bloqueur.

- **Service** `services/pb-account-deletion.ts` — la seule couche qui parle à
  l'audit : `fetchDeletionAudit()` (`GET /api/enka/account-deletion-audit` →
  `{ blockers, warnings }`, entrées `{ kind, id, label }` avec `kind` ∈
  `active_loan`, `team_without_successor`, `owned_materiel`, `team_deleted`),
  `verifyPassword()` (`authWithPassword` dédié : même identité, transition
  idempotente pour GlobalState, aucun chemin de login ni store d'identité muté ;
  échec → `false` sans toucher l'authStore), `deleteAccount()`
  (`pb.collection("users").delete` sans try/catch : l'appelant distingue 400
  refus métier / 404 déjà parti / autres via `status`).
- **Modale** `components/account/AccountDeletionModal.svelte` : machine `$state`
  `consequences` → `resolve` → `confirm`, sur ModalContainer. Étape 2 = fetch
  d'audit au passage (spinner) ; les bloqueurs prêts à clôturer sont listés
  (aucun geste) et l'équipe dont le compte est le dernier owner ouvre un select
  des candidats **moins l'utilisateur** (`teamsStore.getSuccessorCandidates`),
  puis « Désigner » → `teamsStore.transferOwnership` (écriture `teams`
  ordinaire, portée par le sync — ADR 0012) → refetch ; une résolution vide
  n'est pas mémorisée, donc « Réactualiser » les redemande. Étape 3 = mot de
  passe + mot « supprimer » (insensible à la casse) ; un `400` relance l'audit,
  revient à l'étape 2 et rend le message serveur inline dans la zone bloqueurs,
  un `404` vaut succès. Les avertissements (`owned_materiel`, `team_deleted`) ne
  bloquent pas : le matériel garde son snapshot de nom.
- **Désignations déjà commitées** : les successeurs désignés avant la fermeture
  ne sont pas défaits (Q20) — c'est voulu, ce sont des écritures `teams`
  ordinaires.
- **Après 204** : `globalState.logout()` (seul chemin autorisé pour la purge
  d'identité, ordre ADR 0007) puis `navigate("/")` et toast de confirmation.
  Aucune tombstone `users` n'existe (collection hors sync) : la purge locale est
  la seule voie de nettoyage côté client.
- **Carte** « Zone de danger » dans `routes/UserPage.svelte` : paragraphe sobre +
  bouton `btn-outline btn-error` qui ouvre la modale ; aucune logique métier.
- **Contrats** : `components/account/__tests__/AccountDeletionModal.test.ts`
  (11 cas) — conséquences et fetch, prêt listé et Continuer désactivé, select
  puis Désigner et refetch, résolution vide redemandée par « Réactualiser »,
  passage en confirmation et désactivations, avertissements connus rendus seuls,
  `204` → logout avant navigate, `404` → même sortie, `400` → retour étape 2 avec
  refetch et message serveur, mot de passe faux → inline sans write. Seam :
  service, `teamsStore`, `globalState`, routeur et toasts espionnés. Le détail
  des étapes se lit dans ce test, pas ici.

## Layout `src/lib/`

`router/` (routes, guards) · `routes/` (pages) · `stores/` · `db-sync/` · `services/` (`pb-auth`, `pb-invitations`, `pb-locks`, `pb-reviews`, `pb-users`, `pb-team-pages`, `pb-contact-requests`, `pb-borrowers-owner`, `pb-borrowers-space`, `toast.service.svelte`) · `components/` (`ui/` + par feature) · `models/` · `recipes/` (orchestration partage recette ↔ event) · `types/` · `constants/` · `utils/` · `data/` · `attachments/` · `test/`.

## Pistes

- `GlobalState` (identité/session) n'importe plus `$lib/router` : le dérivé `currentMainId` n'avait aucun lecteur et a été retiré ; le contexte d'événement se lit sur `productsStore.currentMainId` ou `route`. Le cycle de stores est sorti : l'identité est injectée dans `TeamsStore`/`EventsStore` (voir § « GlobalState : façade et modules »), sans entrée dans `scripts/cycles-baseline.json` pour ce trio. Le chrome (media queries, scroll) et l'état des modales vivent dans `auth-ui`.
- Pièges PocketBase (JSVM, `?=` cassé jusqu'à 0.41.1, ids `_pb_users_auth_`) : skill `pocketbase-best-practices` dans `.agents/skills/`
