# Run — tickets 07-15 (exécution spec architecture sync)

Base: `76718089` (tree clean au démarrage) · HEAD: `48d47a4f` (13 landé) · Profil: délégué ·
Tickets: `.scratch/tracker/26-11-01_sync-architecture/issues/07…15` · Ordre linéaire 07→15.
Canon de tests : **113 fichiers / 773 tests verts, exit 0**
(`/tmp/opencode/tests-13-event-todos.log`, après ticket 13 ;
canons précédents : 112/759 au 12, 111/755 au 11, 110/747 au 10, 109/734 au 09,
108/714 au 08, 106/705 ≤ 07).
Fences: `~/.agents/docs/RUN-CONTRACT.md` en force pour chaque dispatch (lu en premier).
Sandbox: bubblewrap — pas de substitutions shell, logs tests `/tmp/orchestrate/tests-*.log`,
commits `GIT_EDITOR=true`, git lecture `--no-pager`.
WIP étranger: aucun au démarrage (inventaire daté 01-11, `.scratch/wip/` vide).
**Click-through: passe humaine** (décision auteur 01-11 après les dispatchs annulés) —
plus d'automatisation navigateur dans les dispatches ; critères click-through laissés
`[ ]` avec pointeur `clickthrough.md`. Aucun serveur dev ne survit aux sessions
sous-agents — chaque passe démarre les siens.

## Faits (ancrages, certitude)

Tous les numéros de ligne sont des probes fraîches (HEAD `76718089`, tree clean) —
ils pourrissent au premier ticket ; les symboles restent les ancres durables.
Labels : `mesuré` (probe lancée par ce run), `inféré` (dérivé de faits mesurés),
`doc` (déjà porté par la doc du repo — pointeur, pas copie).

### 07 — resync event_materiel scoppé

- `EventMaterielStore` : **aucune** méthode de revalidation (grep `syncRevalidate|revalidate` = 0 hit). Seul fetch : `initializeForEvent` (`EventMaterielStore.svelte.ts`, l.137-186) → `#collection.initialFetch({ filter: ["eventId = {:eventId}", { eventId }], scopeKey })`. `mesuré`
- Collection créée **sans options** (`#collection = createSyncCollection<EventMateriel>(pb, db.eventMateriels, "event_materiel")`, l.68-72) → pas de `sessionCursor`, pas de `softDelete`, pas de `mergeStrategies`. `revalidate()` = delta pur honnérant le curseur scoppé. `mesuré`
- `#currentEventId : string | null` champ privé non-réactif (l.84) ; remis à `null` dans `reset()` (l.967) et cleanup purge (l.984). Singleton `export const eventMaterielStore` (l.990, module-level). `mesuré`
- Modèle scoppé cité — `ProductsStore.syncRevalidate` (l.1743-1786) : garde `#revalidating` (l.190, skip silencieux si concurrent) ; no-op + `console.warn` si pas de `#currentEventId` ; `Promise.allSettled` sur 2 `initialFetch` scoppés (products + purchases) ; garde logout en vol (`globalState.userId !== uid` → return sans toucher `#lastSync`) ; `#lastSync` n'avance que si tout réussit ; `syncInitial` = `syncRevalidate` + toggle loading (l.1794-1796). `mesuré`
- Nuance ticket : le ticket cite `#collection.revalidate({ filter, scopeKey })` — la méthode `revalidate(fetchOptions, forceFull?)` existe (`pb-collection.ts` l.507-515) et, sans `sessionMode`, est équivalente à `initialFetch`. Les deux signatures conviennent. `mesuré`
- Liste de resync `main.ts:105-114` : auth = products, recipes, events, materiel, teamdocs, nativeTeams ; visiteur = recipes seul. **Ni eventMaterielStore ni recipeDataStore** (découverte 1 du spec confirmée : `RecipeDataStore.syncRevalidate` déf. l.298, appelé par aucun orchestrateur — grep sur tout `src`). `mesuré`
- Mécanique `main.ts` : debounce 500 ms (l.162), garde ré-entrée `isResyncing` (l.83, l.147-152 — trigger droppé + warn), seuils `RESYNC_THRESHOLD_MS = 30s` (l.50), `RECONNECT_THRESHOLD_MS = 5 min` (l.60), `BFCACHE_DEFAULT_HIDDEN_MS = 10 min` (l.69) ; déclencheurs visibilitychange/pageshow/sse-reconnect/online (l.217-230). `mesuré`
- Statuts écrits par `performResync` : `unreachable` l.128, `connected` l.131 — `connected` écrit **sans** vérifier `pb.realtime.isConnected` (le isConnected n'est consulté qu'en warn l.94) : le « connecté même SSE mort » du spec est confirmé. `mesuré`
- Format log attendu pour l'acceptance : `runFetch` logge `[pb-sync] ${collectionName}:${scopeKey}: fetching with filter=...` (`pb-collection.ts` l.412-414) → `[pb-sync] event_materiel:<eventId>` ✓. `mesuré`

### 08 — registre SyncManager

- Inventaire réel des collections syncées : **10 instances `createSyncCollection`** — events (`EventsStore` l.62, `sessionCursor: true`), materiel (`MaterielStore` l.54, `softDelete + sessionCursor`), materiel_loan (`MaterielStore` l.61, `sessionCursor`), products (`ProductsStore` l.157), purchases (`ProductsStore` l.162), recipes (`RecipesStore` l.32), teamdocs (`TeamdocsStore` l.11, `sessionCursor`), ingredients (`RecipeDataStore` l.62), categories (`RecipeDataStore` l.69), event_materiel (`EventMaterielStore` l.68). **+ teams syncée à la main** dans `NativeTeamsStore` (getFullList l.250, `.subscribe("*")` l.280-282, CRUD direct — PAS de createSyncCollection). Le « 9 collections » du ticket 08 est un sous-compte ; l'énumération du ticket (11 participants) est elle correcte. `mesuré`
- `createSyncCollection(pb, table, collectionName, options?)` — signature `pb-collection.ts` l.323-327 ; c'est là que se greffe la déclaration au registre (`registeredCollectionNames()`). Options existantes : `mergeStrategies` (l.329, consommée l.714-725), `softDelete` (l.330, consommée l.571-578), `sessionCursor` (l.336-340, avec `ttlMs`). `mesuré`
- Singletons tous module-level `export const xStore = new XStore()` : EventsStore:1541, RecipesStore:757, MaterielStore:909, ProductsStore:2599, RecipeDataStore:606, TeamdocsStore:350, EventMaterielStore:990, NativeTeamsStore:507 → la self-registration à l'instanciation est viable (import du module = construction). `mesuré`
- Barrel `pb-sync.ts` : exporte `pb` (l.15), `db` + types `EnkaDB`/rows (l.16-27), `createSyncCollection`+`mergeByKey`+`PB_BATCH_MAX_REQUESTS`+erreurs (l.30-36), signaux realtime (l.39-43), bridges/liveQuery, types Pb*. `registeredCollectionNames` et le registre devront être exportés ici ; `registry.ts` est un nouveau fichier db-sync. `mesuré`
- Type `PbCollectionName` (`pb-types.ts` l.151-166) : 15 collections nommées. L'ajout de `deletions` (ticket 11) devra étendre ce type. `mesuré`
- Tests db-sync existants (5, `db-sync/__tests__/`) : `merge-keys.test.ts` (mergeByKey : union distante + locale, collision → local gagne, suppression serveur), `pb-collection-upsert.test.ts`, `pb-collection-bulk-chunking.test.ts`, `pb-collection-errors-remove.test.ts`, `aw-db-defensive-open.test.ts`. Harness : `stores/__tests__/harness/stub-pb.ts` (fake transport, filtres PB évalués, relations 400, unique indexes ; contrat « PocketBase 0.37 / js-sdk 0.26 » — serveur réel 0.37.5 mesuré, SDK `pocketbase@^0.28.1`). `mesuré`
- Tests épinglés `globalstate-*.test.ts` : `login-hydration` épingle (hydratation unique pour logins concurrents ; résolution au point cache local ; purge d'identité terminée à ce point ; échec phase réseau → `hydration=false` session conservée ; verdict survit ; autre compte → hydratation neuve ; logout pendant hydratation → 0 souscription) **+ un bloc RecipesStore `syncReady` join-in-flight** (l.319-350). `team-join-resync` épingle (records de l'équipe rejointe atterrissent malgré `updated` ancien — seed inclut `materiel_loan` l.178-181 ; échec d'une collection n'empêche pas les autres ; team_left/team_updated ne resetent PAS les curseurs). `mesuré`
- Les 2 participants non-collection (`joinLinks-cache`, `user-topics`) : `db.joinLinks.clear()` vit dans `GlobalState.#purgePrivateCaches` (l.428) ; le topic `user_${userId}` + handlers team_joined/left/updated dans `GlobalState.#setupUserRealtime` (l.322-383). `mesuré`

### 08 — registre SyncManager (landé `da2b93a8`, faits d'implémentation)

- 13 participants enregistrés, 10 collections déclarées : `events`, `recipes`, `materiel`+`materiel_loan` (2 participants, mêmes méthodes — le store pilote les 2 collections), `products`+`purchases` (idem), `teamdocs`, `ingredients`+`categories` (idem), `event_materiel`, `teams` (participant SANS collection déclarée — syncée à la main), + `joinLinks-cache` et `user-topics` (déclarés depuis GlobalState, sans re-routage). Self-registration dans les constructeurs des singletons (idempotent par id), wrapping des méthodes existantes. `mesuré`
- Contrat `realtimeActive` exposé par le participant, flags internes intacts : getter mappé sur le flag existant (`isRealtimeActive` public de Materiel/Teamdocs/EventMateriel ; closure sur `#realtimeInitialized` privé de Events/Recipes/NativeTeams) ; RecipeDataStore sans flag → flag-in-wrapping partagé par ses 2 participants (`setupRealtime` abonne les 2 collections d'un coup). Sémantique décision 3 respectée (« souscription établie par setupRealtime », pas l'état du socket). `mesuré`
- **`products`/`purchases` et `event_materiel` ne déclarent PAS `setupRealtime`** : leur SSE est armé par le flux page event (`initializeForEvent`), aucune méthode wrappable n'existe → `realtimeActive: false` constant, commenté. Écart conscient à la décision 3 (« ProductsStore gagne un flag dans le wrapping ») : un flag sans capability `setupRealtime` ne peut jamais passer à vrai — le wrapping minimal honnête est capability absente + faux constant. **Ticket 09** : (a) arbitrer le branchement `ensureRealtime` pour ces 3 participants ; (b) garde-fou — `RecipeDataStore.setupRealtime` est SANS garde interne (double-subscribe si rappelé nu, piège « subscribe non idempotent ») ; (c) retirer l'exception du test de frontière avec l'inversion. `mesuré`
- NativeTeamsStore : purge = `destroy()` (seul teardown exposé : désabonnement + `db.nativeTeams.clear()`). `mesuré`
- **Contradiction dispatch ↔ artefacts (test de frontière)** : le dispatch affirmait « la lib n'importe aucun de ces chemins — fait mesuré » ; FAUX : `pb-realtime.ts:29` importe `statusBarStore` depuis `$lib/stores/` (couplage documenté §09, inversion = ticket 09, spec §3.2/§6). Le scan porte donc une exception unique documentée (`PENDING_INVERSION = ["pb-realtime.ts"]`, consigne de retrait au ticket 09) ; tout AUTRE offender rougit. Le STOP conditionnel du dispatch (« si le test échoue sur un import réel ») ne s'appliquait pas : la résolution est déjà dans les artefacts, non-décision nouvelle. `mesuré`
- Éprouvages « rouge une fois » (enregistrement/exception remis après verdict) : (1) complétude — retrait de l'enregistrement `event_materiel` → les 2 tests de complétude rougent, diff exact `["event_materiel"]` ; commande `bun run test src/lib/db-sync/__tests__/architecture.test.ts` (depuis `svelte-app/`), log `/tmp/opencode/tests-08-probe-completude-rouge.log`, exit 1 ; (2) frontière — retrait de l'exception → rouge sur `pb-realtime.ts`, log `/tmp/opencode/tests-08-probe-frontiere-rouge.log`, exit 1. `mesuré`
- Flake hors périmètre au run complet 1 : `CreateIngredientModal.svelte:289` — timer de focus `setTimeout(50ms)` qui tire après le teardown jsdom de son fichier de test (charge-dépendant : vert seul ; run complet 2 vert exit 0). Finding différée : garde `typeof document` côté composant ou flush timers côté test, à arbitrer hors ticket 08. Logs : run 1 `/tmp/opencode/tests-08-registre-run1-flake.log`, run 2 canon `/tmp/opencode/tests-08-registre.log`. `mesuré`
- Comportement inchangé prouvé par la suite : 705 tests existants verts, 0 modification de test existant, 9 tests nouveaux (registre 6 + architecture 3). `mesuré`

### 09 — orchestrateur unifié (landé `199b1864` + reprise, faits de la reprise)

- **Reproduction à froid du bloqueur** (log `/tmp/opencode/tests-09-reprise-rouge.log`,
  exit 1) : 4/4 tests `globalstate-team-join-resync` rouges, registre du
  fichier sans `materiel`/`materiel_loan`/`event_materiel` — cette fois SANS
  hang ni erreur : les modules du cycle ne s'évaluent simplement pas
  (silence du module runner, cohérent avec l'« avalage » du STOP). `mesuré`
- **Matrice des points d'entrée** (le paramètre qui décide si le cycle
  MaterielStore ⇄ EventMaterielStore résout) : `architecture.test.ts`
  (stores d'abord, GlobalState en dernier) → 13 participants complets ;
  `team-join-resync` (GlobalState d'abord, materielStore ensuite) → cycle
  mort. `login-hydration` (même forme) vert MAIS aveugle : il n'affirme pas
  l'inventaire, materiel pouvait manquer sans rougir — exactement le trou
  que le durcissement 13.2 ferme. `mesuré`
- Les constructeurs ne se référencent pas mutuellement à l'évaluation
  (usages croisés uniquement dans les méthodes) : le cycle est bénin en ESM
  pur, la mort silencieuse est un artefact du module runner — d'où le
  point d'entrée unique et déterministe comme remède. `mesuré`
- **Seam d'amorçage (13.1)** : `svelte-app/src/lib/stores/register-sync-stores.ts`
  — imports side-effect nus des 9 modules de stores dans l'ordre mesuré-vert
  (GlobalState en dernier), importé en tête par `main.ts` (avant
  App/GlobalState/mount). Verdis au PREMIER essai : 7/7 (4 team-join + 3
  architecture), puis 70/70 ciblé (12 fichiers : lib db-sync entière +
  login-hydration/identity-cache/fullsync/signals), puis suite complète. `mesuré`
- **Durcissement (13.2)** : `architecture.test.ts` n'importe plus QUE le
  module d'amorçage + le registre, affirme l'ÉGALITÉ avec la fixture
  (10 collections + `teams` + `joinLinks-cache` + `user-topics`, les deux
  tableaux) — un store absent de l'amorçage rougit désormais, pas seulement
  une collection sans participant. Test de frontière inchangé (et sans
  exception depuis l'inversion `pb-realtime`). `mesuré`
- `team-join-resync.test.ts` : import du module d'amorçage AVANT GlobalState
  (commentaire du pourquoi), imports vestigiaux `eventsStore`/`materielStore`
  retirés (0 usage — seul `teamdocsStore` sert, à l'espion). `mesuré`
- `bun fmt` périmètre : 2 fichiers retouchés (`session-orchestrator.ts` +
  son test — le prédécesseur ne les avait pas fmtés), 14 inchangés. `mesuré`

- Les 11 listes, toutes vérifiées : boot `App.svelte` l.41-46 (loadCache : recipes, events, materiel, teamdocs — sans nativeTeams), l.53-59 (syncInitial : +teams), l.65-71 (setupRealtime), l.93-107 (visiteur : recipes seul) ; login `GlobalState` l.221-225 (loadCache : +nativeTeams), l.262-266 (syncInitial), l.276-280 (setupRealtime) ; resync `main.ts:105-114` (+products, sans recipeData) ; purge `GlobalState` l.421-436 (nativeTeams.destroy, events/materiel/eventMateriel/teamdocs purgeLocal, products.softReset, joinLinks.clear — recipes préservées) ; reset team_joined l.358-360 ; topics l.322-383. `mesuré`
- Asymétrie boot/login C3 confirmée : boot — échec syncInitial → `.catch` l.61-63 logge puis chaîne continue → setupRealtime **exécuté** (l.64-71) ; login — syncInitial throw → catch global l.283 → `outcome=false`, setupRealtime + `#setupUserRealtime` **sautés**, `#authError` posé. `mesuré`
- Guards `isCurrentUser` (`GlobalState` l.208) re-testés après chaque phase du login ; `initRealtimeSignals` branché au boot (`initializeAuth` l.150) et au login (l.254) AVANT les souscriptions ; `teardownRealtimeSignals` au logout (l.456) AVANT destruction des stores. `mesuré`
- Booléens `#revalidating` : EventsStore:90, MaterielStore:86, ProductsStore:190, RecipeDataStore:99, TeamdocsStore:27 — **+ un 6ᵉ non listé par le spec : NativeTeamsStore:73** (même skip silencieux). Le ticket 09 devra le remplacer aussi. `mesuré`
- Join-in-flight de référence : `RecipesStore.#revalidatePromise` (l.68, mécanique l.165-175 — « rejoindre ou exécuter », nettoyage dans `finally` si promesse courante) ; `syncReady` installé par le premier appelant (l.142-155). `mesuré`
- Booléens realtime : EventMaterielStore `#isRealtimeActive` ($state) l.82 + `#realtimeInitialized` l.83 ; MaterielStore l.81-82 ; TeamdocsStore l.21-22 ; EventsStore `#realtimeInitialized` seul (l.74, pas de getter public) ; RecipesStore `#realtimeInitialized` l.54 ; NativeTeamsStore `#realtimeInitialized` l.68 + `#realtimeUnsubscribe` l.69 ; **ProductsStore : aucun flag** — `subscribe()` appelé dans `initialize()` (l.1110-1111), idempotence implicite par le cycle initialize/reset (reset désabonne l.2529-2530) ; `#realtimeConnected` (l.184) sert aux besoins produits, pas au SSE. ⚠️ Sémantique actuelle de ces flags = « subscribe() posé », pas « connexion SSE vivante » — le contrat `realtimeActive` du registre devra expliciter ce choix. `mesuré` + `inféré`
- Couplage `pb-realtime.ts` : import `statusBarStore` l.29 ; écriture `disconnected` l.77 (debounce `DISCONNECT_DEBOUNCE_MS = 3s` l.36, logique l.67-79) ; écriture `null` au teardown l.124. `hasConnectedOnce` l.38 (1ʳᵉ connexion consommée), reconnexion → listeners (l.86-92) via `onRealtimeReconnect` (Set, l.105-108) — `main.ts` abonné l.226-228. `mesuré`
- Test `pb-realtime-signals.test.ts` épingle `statusBarStore.serverStatus` directement (l.93-141) → à migrer vers les callbacks au ticket 09. `mesuré`
- **Réfutation de la « découverte 2 » du spec** : `MaterielStore.resetCursorAndSync()` (l.323-327) reset **les deux** curseurs — `#materielCollection.resetCursor()` **et** `#loanCollection.resetCursor()` — puis resync. Depuis commit `01b5f6fa` (20-10, `fix(sync): reset delta cursors on team join`). Le reset `team_joined` (GlobalState l.358-360) couvre donc déjà materiel_loan ; le test épinglé seed déjà une row `materiel_loan` (l.178-181). La ligne « materiel_loan absent » du tableau spec §1.1 est une erreur de descente d'appel (la liste cite des méthodes de stores, pas des collections). `mesuré` — voir Décisions.
- `ProductsStore` : le commentaire `main.ts` l.117-122 documente le contrat « ProductsStore ne rethrow pas, échec partiel lisible via lastSync non rafraîchi » — l'orchestrateur cible devra soit conserver ce signal, soit le remplacer consciemment. `mesuré`

### 10 — re-auth C4

- `pb-auth.ts` (176 l.) : **aucun `authRefresh`** (grep sur tout src = 0 hit, hors tests). `getCurrentUser` l.53-58 : `pb.authStore.isValid && pb.authStore.record` → sinon `null` = downgrade visiteur silencieux confirmé. Existant : `loginWithPassword`, `register`, `logout` (`authStore.clear`), `requestPasswordReset`, `emailExists` (via hook lookup-user), `readResetTokenEmail` (parse JWT local), `onAuthChange` (`authStore.onChange`). `mesuré`
- Token users 7 j : snapshot `pb_migrations/1791277647_collections_snapshot.js` — bloc de la collection `users` (`createRule: ""`, `deleteRule: "id = @request.auth.id"`) porte `authToken.duration: 604800`. Les autres tokens users : `emailChangeToken` 1800, `verificationToken`/`resetPasswordToken` courts. `_superusers` a son propre bloc (600 s). `mesuré`
- Convention des migrations locales (ex. `1791940000_products_productname_max60.js`) : `/// <reference path="../pb_data/types.d.ts" />`, `migrate(up, down)` avec `app.findCollectionByNameOrId(...)` + `app.save(collection)`, commentaire d'entête (rationnel + idempotence). Une migration config token = `collection.authToken.duration = 2592000` up / 604800 down. `mesuré`
- `AuthModal` : props `isOpen = $bindable()`, `showLogin: initialShowLogin = true`, `defaultEmail = ""` (`$props()` déstructuré, l.14-19) — pas de prop dismissible. Fermetures : `closeModal()` l.176, câblée sur `ModalContainer onClose` (l.197) et `ModalHeader onClose` (croix, l.198). `ModalContainer` (`ui/modal/ModalContainer.svelte`) : `closeOnBackdropClick = false` **par défaut** ; Escape → `handleClose()` → `onClose` (l.79-86). Faisabilité `dismissible: false` : no-op sur `closeModal` + cacher la croix suffit — backdrop déjà inerte, Escape passe par le même `onClose`. Sans toucher ModalContainer. `mesuré` + `inféré`
- 401 : **aucun traitement nulle part** (grep `401|status === 0|ClientResponseError` hors tests = 0 hit). Chemins de remontée actuels : `runFetch` → throw → catch des stores → `#error` ; `update()` → rollback + rethrow ; souscriptions SSE → promesse rejetée (SDK backoff interne). Un 401 est aujourd'hui indistinguable d'une panne réseau côté UI. `mesuré`
- `StatusBarStore` : `ServerStatus = "connected" | "disconnected" | "unreachable" | null` — `expired` absent, à ajouter (ticket 10). Écrivains actuels documentés dans l'entête du store (pb-realtime + main.ts). `mesuré`
- Test existant à préserver : `services/__tests__/pb-auth-token.test.ts` (contrat `readResetTokenEmail`). `mesuré`

### 11 — tombstones `deletions`

- Cascades existantes (`pocketbase/pb_hooks/`) : `cascade-delete-event.pb.js` purge jusqu'à 8 zones enfants (products, purchases, event_materiel, **event_todos**, teamdocs, materiel_loan, share_links, notifications), hook `onRecordDelete` (AVANT le delete — mesure 06-10 : en `onRecordAfterDeleteSuccess` les relations sont déjà nullifiées/retirées, un filtre `eventId = ...` ne trouve plus rien). Fail-closed : tout échec de cascade propage et **annule** le delete racine. `cascade-delete-teams.pb.js` : materiel, teamdocs, share_links type team, materiel_loan (`ownerId = team`), et retrait de l'id team dans `events.teams` avec save explicite (bump `updated` pour le delta). `mesuré`
- Conséquence design pour les tombstones : les deletes enfants déclenchés par cascade (`$app.delete`) traverseront les hooks `onRecordAfterDeleteSuccess` → tombstones enfants automatiques (hypothèse spec §8.1 cohérente). Les transporteurs se lisent sur `e.record` en mémoire (valeurs figées) ; la traversal relationnelle est impossible post-delete → d'où transporteurs `users`/`teams` figés + `event` relation vers l'event qui survit. `inféré`
- Convention hooks JSVM : ES5 (`var`, pas d'arrow), `$app.findRecordsByFilter`, `$app.logger().info`, `/// <reference types.d.ts>` ; lib partagée dans `pb_hooks/lib/` (email-templates, mailer). `mesuré`
- Mapping `targetCollection` → table Dexie (`aw-db.ts`, class `EnkaDB`, v10) : events→`db.events`, materiel→`db.materiels`, materiel_loan→`db.materielLoans`, products→`db.products`, purchases→`db.purchases`, recipes→`db.recipes`, teamdocs→`db.teamdocs`, event_materiel→`db.eventMateriels`, ingredients→`db.ingredients`, categories→`db.categories`, event_todos→`db.eventTodos` (indexée depuis v1, 0 usage runtime). **Tolérance requise** : `notifications` n'a AUCUNE table client ; `share_links` a une table `db.shareLinks` mais **0 usage runtime** (pb-invitations accède à PB en direct, jamais à Dexie — la doc l.34 « sync app = pb-invitations.ts » désigne le direct PB). Le canal de purge doit no-op-er proprement sur table absente. `mesuré`
- Zone de branchement du canal client : `pb-collection.ts` — handler SSE `subscribeToCollection` (l.551+ ; action `delete` → `softDelete` flag ou `table.delete`, l.571-578) et `runFetch` (delta upsert l.446-466). Le participant `deletions` sera une `createSyncCollection` sur table Dexie dédiée + purge post-réception ; la table s'ajoute à `EnkaDB` en **version Dexie v11** (la v10 est la courante). `mesuré` + `inféré`
- Cron 90 j aligné `epochFilter` : la borne 90 j existe côté events uniquement (`EVENTS_EPOCH_FLOOR_DAYS`, `constants/sync.ts`) ; `SESSION_FULL_SYNC_TTL_MS = 24h` vit dans `constants/sync.ts` **importé par la lib** (`pb-collection.ts:39`) — le spec §3.4 le dit « interne à la lib » : il est en réalité app-side, dans `svelte-app/src/lib/constants/`. `mesuré` — écart à trancher au déménagement EnkaDB (ticket E2/§3.2-3.3).

### 12 — reconcile + unification deletes

- `runFetch` (`pb-collection.ts` l.376-484) : **upsert-only** — step 4 (l.446-466) upsert chaque record + curseur dans UNE transaction Dexie ; aucune suppression des rows absentes de la réponse. Le spec C1 est confirmé. `epochFilter` l.393-396 : appliqué **seulement si pas de curseur persisté** (session full) — jamais aux fetchs incrémentaux. `mesuré`
- `revalidate(fetchOptions, forceFull)` l.507-515 : sessionMode → full si `forceFull` ou TTL dépassé (`SESSION_FULL_SYNC_TTL_MS`), sinon delta pur. `mesuré`
- Les fetchs « exhaustifs par construction » : collections `sessionCursor` = events, teamdocs, materiel, materiel_loan (options mesurées §08). Fenêtre `epochFilter` : **events seulement** — `EventsStore.#sessionFetchOptions` (l.347-354) : `dateEnd >= {:floor} || dateEnd = ''` avec floor = now − 90 j (`EVENTS_EPOCH_FLOOR_DAYS` l.54 ; la clause `dateEnd = ''` inclut les events sans date, l.344-345). « Session full d'event » et « fetch fenêtré » sont **le même fetch** pour events (`syncInitial` → `syncRevalidate(true)` → `revalidate(options, true)`) ; materiel/materiel_loan/teamdocs font un full sans fenêtre. `mesuré`
- Option `softDelete` MaterielStore (l.58) : ce qui meurt — SSE delete pose `deleted: true` en Dexie (`pb-collection` l.571-578) ; UI filtre `!m.deleted` (l.112) et `!l.deleted` (l.121) ; `deleteMateriel` (l.441-452) = `update({ deleted: true })` — c'est lui qui devient `remove`. Sécurité retour : `completeLoanWithReturn` saute l'item sans état courant (`if (!current) continue`, ~l.716-719), déclaration tracée dans le JSON du prêt → undefined-safe confirmé. `mesuré`
- `softDeleteRecipe` (`RecipesStore` l.668-672) : `update({ status: "deleted" })`. État base dev : 1 row `materiel.deleted=true`, **0** row `recipes.status='deleted'` (probe sqlite). `mesuré`
- Products virtuels : `#virtualProductPayload` (ProductsStore l.1834), matérialisation via `#productsCollection.upsert` — l.1883 (matérialisation unitaire à id stable), l.2176, l.2230 (bulk). Ids sémantiques `{productNameSlug}_{eventIdShort}` ; relaxation `products.id` (min 11) documentée l.1862-1864. Ce sont les exclusions explicites de `reconcile`. Note : `productNeeds` (Dexie) est une table dérivée locale séparée — jamais syncée. `mesuré`
- `purchases` inchangé : `status: "deleted"` est un état du cycle (usages l.1917-1946). `mesuré`
- One-shots : pipeline `scripts_dev/` = `1-export-appwrite.ts` → `2-transform-data.ts` (+2b/2c/2d) → `3-import-pb.ts` → `4-fix-timestamps.ts`, avec `validate-migration.ts`, `cleanup-pb.ts`, probes `probe-t*.ts` ; convention idempotence par id (ids PB conservés, scripts rejouables documentés en entête). `doc` (README scripts_dev) + `mesuré` (liste fichiers)

### 13 — bascule event_todos

- Page Tâches (`EventTodosPage.svelte`) : lit `currentEvent.todos` (l.35-37, l.101) et écrit via `eventsStore.updateEvent(eventId, { todos })` (l.63-67) — read-modify-write complet du JSON. CRUD JSON dans `EventsStore` : l.1233 (addTodo), l.1244-1250 (addTodos), l.1270/l.1293 (toggle/update), l.1346 (delete) — tous RMW sur le tableau. `mesuré`
- Parse : `parseEventTodos` (`utils/events.utils.ts` l.86+) — PB natif = objets, fallback Appwrite JSON strings. `mesuré`
- **Écart de schéma non mentionné par le ticket** : le type JSON `EventTodo` (`types/events.d.ts` l.70-80) porte `taskName` ; la collection `EventTodosRecord` (`pb-generated.ts` l.178-189) porte `task` (requis) + `assignedTo` **relation** + `taskOn: IsoDateString`. L'import one-shot doit mapper `taskName → task` (et le store exposer le nom choisi). `mesuré`
- Règles PB live (probe sqlite sur `pb_data/data.db`) : les **5 règles identiques** `@request.auth.id != "" && (eventId.teams.members ~ ... || eventId.guestUsers ~ ...)` — ni clause créateur (`eventId.createdBy`), ni asymétrie create/update. Anomalie réelle = clause créateur manquante sur les 5 règles vs canon (`event_materiel` l'a reçue via `1791800000`, products/purchases via `1791700000`, events via `1791278800`) ; aucune migration ultérieure ne touche `event_todos` (grep migrations = snapshot seul). La « création d'un organisateur non membre reçoit 400 » documentée pour event_materiel s'applique donc à event_todos aussi. `mesuré` — réfutation de l'« asymétrie » (voir Décisions).
- Table Dexie `eventTodos` indexée depuis **v1** (`aw-db.ts` v1 : `$id, eventId, status, taskOn, priority` ; évolution v6/v7 : `id, updated, eventId, ...`) ✓. Type dans `pb-generated.ts` ✓. `db.eventTodos` : 0 usage runtime (grep) — dormante. 17 rows en base dev ✓ (le chiffre du ticket confirmé). `mesuré`
- ADR 0004 : tests composants obligatoires pour tout contrat de données (dirty/save) — `doc` (`docs/adr/0004-component-tests-ui-contracts.md`).

**Livré (13)** : `EventTodosStore.svelte.ts` (participant event-scoped, fetch scoppé `eventId`, curseur par scope, CRUD collection, mapping `task`→`taskName` + relation→array, `locked` non exposé) + inscription registre/amorçage ; migration `1793700000_event_todos_canon_and_taskon.js` (5 règles canon avec clause créateur ; `taskOn` date→select `beforeEvent|onEvent|afterEvent`, données vides donc sans perte) ; page Tâches 100 % store (0 lecture/écriture JSON, méthodes todo d'`EventsStore` supprimées) ; composants `EventTodo{Item,List,Modal}` adaptés ; `architecture.test.ts` inclut `event_todos` ; tests `EventTodosStore.test.ts` + composants. Gate : check 198/0/0, **113 fichiers / 773 tests verts** (`/tmp/opencode/tests-13-event-todos.log`). Restent : import one-shot non rejoué (base dev déjà peuplée, passe humaine) + click-through multi-users (`clickthrough.md`). Le rapport final du sous-agent s'intitulait « Ticket 1 » (coquille) — le contenu livré est bien le ticket 13.

### 14 — merge strategies contributors/meals

- `mergeByKey` (`pb-collection.ts` l.168-175) : remote posé d'abord, local ensuite dans une Map → **collision = local gagne**. Testé (`merge-keys.test.ts`), exporté par le barrel (`pb-sync.ts` l.31), importé **nulle part** côté stores (grep). `mesuré`
- Application : `applyMergeStrategies` (l.181-197) est appelé **dans `update()` uniquement** (l.714-725) : `getOne` serveur → merge `payload(local) ∪ serverRecord` → push. Déclenché seulement si le payload porte le champ stratégique (`hasConflictableField`, l.715-717) — `updateEventStatus({ status })` ne déclenche pas de merge sur `contributors`. ⚠️ **PAS appliqué aux upserts entrants** (delta/SSE écrasent le champ entier à la réception) : la protection est write-side — l'écriture locale ne clobber pas l'état serveur concurrent ; une écriture tierce arrivée par SSE entre-temps reste écrasée jusqu'à la prochaine write-side merge. Fenêtre résiduelle ≫ millisecondes en pratique si un tiers écrit pendant qu'on édite : le caveat du spec est à lire large. `mesuré`
- `respondToInvitation` (EventsStore **l.782**-816) : RMW sur `contributors` (findIndex sur `#enrichedMap` local, push ou patch de l'entrée) → `updateEvent` → `#updateEventData` (l.594-599) → `#collection.update`. Même chemin pour `updateContributorStatus` (l.845), `removeContributor` (~l.820), et meals via `#serializeUpdateData` (l.584-585). Le branchement `mergeStrategies` se fait sur l'option de `createSyncCollection` d'EventsStore (l.62-64, aujourd'hui `{ sessionCursor: true }` seulement). `mesuré`
- Clé d'entrée d'un repas : `EventMeal` (`types/events.d.ts` l.53-58) = `{ id?: string, date: string, guests, recipes[] }` — **`id` est optionnel** (« UUID pour le tracking UI ») → la clé fiable est **`date`** (comme le pressentait le spec). `mesuré`
- Note offline : le `getOne` pré-push de la stratégie (l.719-721) échoue hors-ligne (status 0) → rollback de l'update ; mais le push lui-même échouerait aussi — pas de régression offline introduite par la stratégie. `inféré`

### 15 — frontière UI → services

- Les 5 imports, contenus exacts : `ResetPassword.svelte:5` → `pb.collection("users").confirmPasswordReset(token, newPassword, newPassword)` (l.75-77) ; `UserPage.svelte:5` → `pb.authStore.record!.id` (l.74, l.101) + `users.update` nom (l.76) + `users.update` mot de passe (l.103) ; `VerifyEmailPage.svelte:9` → `confirmVerification(token)` (l.26) ; `JoinPage.svelte:9` (`db`) → `db.joinLinks.get(linkId)` (l.34) + `db.joinLinks.put(...)` (l.85) ; `EmailVerificationAlert.svelte:6` → `requestVerification(pb.authStore.record!.email)` (l.12). `mesuré`
- `services/pb-auth.ts` : ni `requestVerification`, ni `confirmVerification`, ni `confirmPasswordReset`, ni changement d'email/password — à créer (wrapping pur). `mesuré`
- `services/pb-invitations.ts` : 7 fonctions share_links (createShareLink, getOrEnsureShareLinks, getOrCreateShareLink, regenerateShareLink, redeemShareLink, getEventShareLinks, deactivateShareLink) — **aucun accès au cache joinLinks** ; `markJoinLinkUsed`/`isJoinLinkUsed` à créer. Les écritures `joinLinks` actuelles : JoinPage seule (l.85) + purge GlobalState (l.428). `mesuré`
- **Écart de critère d'acceptance** : `grep -r "db-sync" src/lib/routes src/lib/components` touche aussi **8 fichiers `__tests__`** de composants qui importent `pb`/`db` du barrel (AddProductModal, ProductModal, PurchaseManager, GroupPurchaseModal, CreateCategoryModal, CreateMaterielModal, CreateIngredientModal, RecipeIngredientsEditor). Le critère « 0 hit » tel quel est inatteignable sans refacto des fixtures de tests — à exclure (`__tests__`) ou à traiter (arbitrage, voir Décisions). Les imports type-only de `utils/` (`productEnrichment.ts:7`, `product-need-serializer.ts:7`, fixture enriched-products) sont compile-time, hors cible du spec §3.5. `mesuré`

## Pièges

- **pb_hooks = JSVM ES5 limité** (`var`, pas d'arrow) ; `get()` sur champ JSON renvoie l'export goja brut — lire via `getString()` + `JSON.parse` (piège documenté en entête de `1791500000_teams_roles_and_materiel_delete_rules.js`). Skill `pocketbase-best-practices` dès qu'on touche le backend. `doc`
- **`?=` cassé + ids système PB** (`_superusers`, `_authOrigins`…) : pointer AGENTS.md + skill. `doc`
- **Snapshot migrations ≠ ordre intuitif** : dans `1791277647_collections_snapshot.js` le `"name"` d'une collection peut suivre ses règles/fields — un grep isolé attribue les règles à la mauvaise collection (piège réellement tombé pendant ce run). Pour les règles **live**, lire `pocketbase/pb_data/data.db` (sqlite `_collections`) plutôt que le snapshot. `mesuré`
- **Datetimes PB** : format `YYYY-MM-DD HH:mm:ss.SSSZ` (espace, pas de `T`), comparaisons **lexicales** (TEXT SQLite) — documenté par le harness `stub-pb.ts` ; pertinent pour le cron 90 j, `epochFilter` et les filtres tombstones. `doc`
- **`mergeStrategies` est write-side only** (update → getOne → merge → push) ; delta/SSE entrants écrasent le champ entier. Un ticket qui croit « l'arrivée SSE merge » introduirait un bug. `mesuré`
- **`subscribeToCollection` n'est pas idempotent** (subId incrémental à chaque appel) — l'idempotence vit dans les flags des stores ; `ensureRealtime` (ticket 09) doit s'appuyer sur le booléen exposé, jamais rappeler `subscribe()` nu. `mesuré`
- **Écriture Dexie depuis un `$effect` qui lit ces données** → boucle de sync (AGENTS.md) — pertinent pour `EventTodosStore` (13) et les writes `reconcile` (12) : handler/`onMount`/orchestrateur, ou `untrack()` + garde. `doc`
- **Cache Dexie mono-identité** : tout purge passe par `GlobalState.#purgePrivateCaches` ; ne jamais `destroy()` inline (AGENTS.md) — le participant `deletions` (11) s'ajoute à cette purge. `doc`
- **`bun check` piège de precedence** : dans `svelte-app/`, `bun check` exécute le script local ; le builtin ne s'invoque que depuis la racine (AGENTS.md). Gate = check complet depuis `svelte-app/` ou `bun run check:app` racine. `doc`
- **`$id`/`$createdAt`/`$updatedAt` → `id`/`created`/`updated`** (noms PB natifs) et **`@lucide/svelte`** (pas `lucide-svelte`) : AGENTS.md. `doc`
- **Champs JSON events (contributors/meals/todos) écrasés entiers par delta/SSE** : tout test concurrent du ticket 14 doit simuler l'écrasement entrant pour être fidèle, pas seulement le push. `mesuré`
- **Suite de tests = un run, log `/tmp/opencode`** ; questions suivantes par grep/tail sur le log (AGENTS.md). `doc`
- **Environnement click-through** (constaté au 07, session annulée) : (1) le
  sandbox shell ne voit pas localhost (curl 8090/5173 → `000`) — toute
  vérification runtime passe par le panneau navigateur OpenChamber ; (2)
  **deux users dans un même profil navigateur = impossible** —
  localStorage/Dexie partagés entre onglets (mono-identité : le login de
  l'un purge le cache de l'autre), et une écriture d'un onglet repeint le
  liveQuery de l'autre sans passer par le resync (preuve faussée) ; passes
  multi-users = deux navigateurs réels côté auteur, ou scénarios mono-user
  isolés (injection sqlite dans `pb_data/data.db`, PB arrêté) ; (3)
  snapshots navigateur tronqués (~336 éléments) — préférer `browser.inspect`
  avec sélecteurs tirés du source. `mesuré`

## Vérifications empiriques (probe → verdict, commande exacte)

Inventaire harness (liste, **pas d'exécution** — le portal et les implémenteurs
en chargent) :

- 105 suites `*.test.ts` au total ; `db-sync/__tests__/` = 5 (`merge-keys`, `pb-collection-upsert`, `pb-collection-bulk-chunking`, `pb-collection-errors-remove`, `aw-db-defensive-open`) ; `stores/__tests__/` = 26 (dont `pb-sync-*` ×7, `globalstate-*` ×3, `events-store-*` ×4, `products-store-*` ×7, `materiel-store-*` ×2, `pb-realtime-signals`, `pb-invitations-service`, `teamdocs-store-tags`, `stores-session-fullsync`) ; reste = composants (ADR 0004), utils, services, router. Commande canon : `cd svelte-app && bun run test` (vitest run) ; check : `bun run check:app` racine ou `bun run check` dans `svelte-app/`.
- Harness de transport : `svelte-app/src/lib/stores/__tests__/harness/stub-pb.ts` (fake PB fidèle : filtres, relations 400, unique indexes, datetimes lexicaux) — c'est lui que les tests registre/orchestrateur réutiliseront.

Probes (toutes lancées à HEAD `76718089`) :

1. **07** — absence de revalidation : `grep -n "syncRevalidate\|revalidate" svelte-app/src/lib/stores/EventMaterielStore.svelte.ts` → 0 hit (seul `initializeForEvent` fetch).
2. **08** — inventaire collections : `grep -rn -A6 "= createSyncCollection" svelte-app/src/lib/stores/*.svelte.ts` → 10 instances (liste §08) ; NativeTeamsStore absent du grep.
3. **09** — couplage lib→UI : `grep -n "statusBarStore" svelte-app/src/lib/db-sync/pb-realtime.ts` → l.29, l.77, l.124 (3 sites ✓).
4. **09** — réfutation materiel_loan : `git --no-pager log -1 --format="%h %ad %s" -S "loanCollection.resetCursor" -- svelte-app/src/lib/stores/MaterielStore.svelte.ts` → `01b5f6fa 2026-10-20 fix(sync): reset delta cursors on team join...` ; lecture `MaterielStore.resetCursorAndSync` l.323-327 = les 2 curseurs.
5. **10** — absence authRefresh/401 : `grep -rn "authRefresh" svelte-app/src --include="*.ts" --include="*.svelte" | grep -v __tests__` → 0 hit ; `grep -rn "401\|status === 0\|ClientResponseError" svelte-app/src | grep -v __tests__` → 0 hit.
6. **10** — token 7 j : `grep -n "604800" pocketbase/pb_migrations/1791277647_collections_snapshot.js` → l.606, bloc `users` (createRule `""`, deleteRule `id = @request.auth.id`, l.610-611).
7. **11** — version serveur/SDK : `pocketbase/pocketbase --version` → 0.37.5 ; `grep '"pocketbase"' svelte-app/package.json` → `^0.28.1`.
8. **13** — règles live event_todos : `python3` + sqlite3 sur `pocketbase/pb_data/data.db`, `SELECT listRule, createRule, updateRule, deleteRule, viewRule FROM _collections WHERE name='event_todos'` → 5 règles strictement identiques, sans clause créateur.
9. **13** — rows d'archive : sqlite `SELECT COUNT(*) FROM event_todos` → **17** ✓ ; `materiel WHERE deleted=1` → 1 ; `recipes WHERE status='deleted'` → 0.
10. **15** — périmètre imports : `grep -rn "db-sync" svelte-app/src/lib/routes svelte-app/src/lib/components` → les 5 imports production + **8 fichiers `__tests__`** (liste §15).
11. **07/09** — liste resync + statuts : lecture `svelte-app/src/main.ts` (l.105-114, l.128, l.131) et `App.svelte`/`GlobalState.svelte.ts` (listes complètes §09).
12. **11** — collection `deletions` et règle API : probe PB 0.37.5 (copie jetable de `pocketbase/`, migration + hook chargés) — `python3` + sqlite3 sur `pb_data/data.db`, `SELECT fields, listRule, viewRule, createRule, updateRule, deleteRule, indexes FROM _collections WHERE name='deletions'` → 9 champs (`id`, `targetCollection`, `targetId`, `users`, `teams`, `event`, `publicData`, `created`, `updated`), règle unique sur list/view, mutations null, 2 index. Relation pendante → `POST /api/collections/deletions/records` avec `event` d'un record supprimé = 400 `validation_missing_rel_records` (probe `probe.py`) — d'où le fallback sans `event`. `cronAdd` déclaré dans `pb_data/types.d.ts` (signature 3 args) et chargé sans erreur au boot.

## Décisions par ticket

- **07 — prêt.** Ancres complètes (store sans revalidation confirmé, modèle ProductsStore mesuré, liste main.ts mesurée). Risque faible : la collection event_materiel n'a pas `sessionCursor` → `revalidate` scoppé = delta pur, conforme au ticket. Le « no-op silencieux » demandé diffère du modèle ProductsStore (qui `console.warn` sans event actif) — choisir un des deux et rester cohérent ; détail mineur.
- **08 — prêt, avec 2 corrections de fait à porter dans le ticket :** (a) le compte réel est **10 collections via `createSyncCollection` + teams syncée à la main** (NativeTeamsStore) — le « 9 » du titre/critère est faux, l'énumération est juste ; le test de complétude `registeredCollectionNames() ⊆ participants` couvrira 10 noms, teams étant un participant sans createSyncCollection ; (b) les tests épinglés `globalstate-*` et le bloc RecipesStore `syncReady` existent et épinglent exactement ce que le spec décrit — pas de surprise. Risque : le test de frontière (scan regex db-sync/**) doit tolérer `constants/sync` (import actuel `pb-collection.ts:39` depuis `../constants/sync` — app-side) ou ce chemin déménage d'abord.
- **09 — à arbitrer avant dispatch (2 points) :** (a) **le « gain materiel_loan » est déjà en place** (réfutation mesurée, commit `01b5f6fa`) : l'acceptance « cursors … + materiel_loans réinitialisés » est déjà vraie et testée (seed l.178-181) — le ticket doit le **pin au registre** (`withCapability("resetCursorAndSync")` incluant les 4 collections), pas « gagner » quoi que ce soit ; corriger aussi la ligne spec §1.1 sinon les futurs readers cherchent un trou bouché ; (b) **6ᵉ booléen `#revalidating`** (NativeTeamsStore:73) absent du spec C5 — l'inclure au join-in-flight. Risque moyen : le contrat `realtimeActive` (flags actuels = « subscribe posé », pas « SSE vivant » ; ProductsStore n'a aucun flag) demande une micro-décision d'exposition avant d'écrire `ensureRealtime`. Risque faible : migration du test `pb-realtime-signals` vers callbacks (surface étroite, mock déjà en place).
- **10 — prêt.** Ancres complètes (pb-auth mesuré, token 604800 localisé, convention migrations claire, AuthModal faisable sans toucher ModalContainer). Risque faible-moyen : le contrat `expired` (§6) touche StatusBar + orchestrateur (ticket 09 livré avant) — ordre respecté ; le message générique unique est déjà une décision spec. La modale réutilisée doit préserver le flux `handleLoginSuccess` existant (App.svelte l.123-155, point de coupe + toast hydration) pour la réauth même-compte.
- **11 — landé.** Garde d'implémentation tenue : le mapping `targetCollection → table` no-op-e sur cible inconnue (`notifications` sans table, `share_links` table morte) — jamais de throw, delete serveur déjà commité. Décisions d'implémentation : (a) souscription SSE propre au canal (le subscribe générique miroite sans purger) — extension documentée, aucun changement du cœur ; (b) tombstones conservées en table locale (miroir) après purge de la cible, purgées par le cron serveur 90 j et `purgeLocal` — vider la table localement ferait repartir le fallback « delta vide + local vide → full » à chaque revalidation ; (c) Set de déduplication en mémoire pour éviter de re-purger à chaque drain ; (d) fail-open côté hooks (échec tombstone ne rollback pas le delete commité) — filet `reconcile()` en couverture ; (e) tombstone d'événement racine SANS `event` (relation pendante rejetée par PB), avec `users`+`teams` figés. Risque résiduel : la coexistence hook tombstone + cascades `onRecordDelete` (post-commit enfant pendant le pré-commit racine) n'a pas été rejouée en conditions de cascade réelle — couverte par le filet, à constater en click-through.
- **12 — prêt, avec 1 clarification :** « session full des sessionCursor » et « fetch d'event fenêtré » sont le même fetch pour events (epochFilter = fenêtre de la session full events) ; materiel/materiel_loan/teamdocs full sans fenêtre — l'implémentation `reconcile` doit traiter 2 formes (fenêtrée events / non fenêtrée) et l'exclusion des ids sémantiques products. Risque faible : one-shot materiel sur 1 seule row dev (probe) ; base recipes sans row `status:"deleted"` (probe). Le SSE `team_left` → `forceRefresh` existe (GlobalState l.373) mais forceRefresh = `syncRevalidate()` **delta** (pas full) — la purge au forceRefresh demandée par l'acceptance « team_left → purge au forceRefresh » suppose que reconcile tourne aussi sur delta, ou que forceRefresh passe full : **micro-décision à prendre** (le spec §8.3 dit « fetch complet », l'acceptance dit forceRefresh — aujourd'hui delta). 
- **13 — à arbitrer avant dispatch (2 points) :** (a) **l'« asymétrie create/update » du ticket est réfutée** (5 règles live strictement identiques, probe sqlite) — la migration du ticket ne porte que l'ajout de la clause créateur sur les 5 règles (canon 1791800000) ; corriger la ligne du ticket (probable confusion avec l'anomalie `categories`, doc l.63-66) ; (b) **écart de schéma non mentionné : `taskName` (JSON) vs `task` (collection, requis)** + `assignedTo` relationnel — l'import one-shot doit mapper les champs, pas seulement conserver les ids. Le reste est prêt : 17 rows confirmées, table Dexie + types en place, page et RMW localisés, ADR 0004 pour le composant test.
- **14 — prêt, avec 1 caveat à requalifier :** ancres complètes (mergeByKey mesuré + testé, clé `date` mesurée, `respondToInvitation` l.782 confirmé, option `mergeStrategies` existe déjà sur createSyncCollection — pas une option morte dans la lib, seulement non utilisée par les stores). Le caveat « fenêtre résiduelle de millisecondes » du spec sous-estime : mergeStrategies ne protège que le write — une écriture tierce arrivée par SSE pendant l'édition est écrasée localement jusqu'à la prochaine write-side merge (mesuré). Composant test à écrire en conséquence (écrasement entrant simulé). Risque faible.
- **15 — prêt, avec 1 arbitrage sur le critère :** les 5 imports et usages mesurés ; `pb-auth`/`pb-invitations` à étendre (listes de fonctions existantes mesurées). **Le critère « grep 0 hit » est inatteignable tel quel** : 8 fichiers `__tests__` de composants importent `pb`/`db` du barrel — soit le critère exclut `__tests__` (recommandé : ce sont des tests qui mockent le transport, la frontière visée est production), soit un lot fixtures est ajouté au ticket. Note d'ordonnancement respectée : pb-auth partagé avec 10 — séquencer.

## Découvertes hors ticket (tri trivia / findings)

## Arbitrages orchestrateur (profil délégué — tranchés, la review validera)

1. **09(a) materiel_loan** : réfutation mesurée retenue — le ticket **pinne**
   le reset au registre (4 collections), il ne gagne rien. Spec §1.1 +
   Découverte 2 corrigés à la source.
2. **09(b) 6ᵉ booléen** : `NativeTeamsStore` `#revalidating` inclus au
   join-in-flight (ticket corrigé).
3. **09(c) contrat `realtimeActive`** : sémantique = « souscription établie
   avec succès par `setupRealtime` » (pas l'état courant du socket SSE).
   Rationale : `ensureRealtime` guérit les cas « jamais établie / tentative
   initiale échouée » (SDK 0.28 ne retente pas) ; une chute SSE qui se
   rétablit passe déjà par SSE-reconnect → resync. Produits : ProductsStore
   gagne un flag explicite dans le wrapping (actuellement aucun). Les
   participants exposent `realtimeActive` ; `ensureRealtime` ne re-arme que
   `realtimeActive === false` et ne rappelle jamais `subscribe()` nu
   (piège : subscribe non idempotent). *(Amendement à l'implémentation 08 :
   ProductsStore/purchases et event_materiel n'exposent pas de
   `setupRealtime` wrappable — `realtimeActive: false` constant, capability
   absente ; le branchement se décide à la bascule — run.md § 08.)*
4. **07 no-op** : no-op **silencieux** hors event actif (le texte du ticket ;
   le `console.warn` du modèle ProductsStore n'est pas repris).
5. **12 reconcile / forceRefresh** : `reconcile()` ne tourne que sur les
   fetchs **exhaustifs par construction** (session full sessionCursor +
   fetch fenêtré epochFilter). JAMAIS sur une réponse delta (non exhaustive
   → purgerait des lignes vivantes). L'acceptance « team_left → purge au
   forceRefresh » est portée par le mécanisme (à vérifier à
   l'implémentation) : le chemin `forceRefresh` de team_left produit le
   fetch fenêtré **full** d'events (forceFull / reset session), sur lequel
   reconcile s'applique.
6. **13(a) asymétrie** : réfutée — migration = clause créateur seule
   (ticket corrigé).
7. **13(b) mapping import** : `taskName → task` (+ `assignedTo` selon la
   forme du JSON — à constater à l'implémentation) consigné au ticket.
8. **14 caveat** : requalifié — mergeStrategies = write-side only ; une
   écriture tierce arrivée par SSE pendant l'édition reste écrasée
   localement jusqu'à la prochaine write-side merge. Le composant test doit
   simuler l'écrasement entrant (pas seulement le push concurrent).
9. **15 critère grep** : exclut `__tests__` (fixtures de tests = transport
   mocké ; la frontière visée est production). Ticket corrigé.
10. **Gap de découpe §3.3-3.4** : le déménagement `EnkaDB` → `$lib/db/`
    (`options.syncMeta`, barrel sans `db`/types, constants internes) n'est
    le contenu d'aucun ticket 07-15 (§13 E2/E7 ne le listent pas). Décision :
    **run 07-15 tel que publié** (l'instruction explicite porte sur les
    tickets ; le test de frontière §3.1 tel que spécifié passe sans §3.3) ;
    finding différée → entrée backlog à close, mention au rapport final.
    En attendant, ticket 11 ajoute la table `deletions` à `EnkaDB` à son
    emplacement actuel (`aw-db.ts`, version Dexie suivante).
11. **Click-through = passe humaine** (décision auteur, 01-11) : les deux
    tentatives d'automatisation navigateur du ticket 07 ont été annulées —
    trop longues. Dès lors : les implémenteurs prouvent par tests automatisés
    tout ce qui l'est (le click-through ne porte plus que le non-automatisable,
    conformément à ADR 0004), les critères click-through des tickets restent
    `[ ]` avec pointeur `clickthrough.md`, et l'auteur passe les flux en fin
    de lot (ou de portal).
12. **07 — règlement du STOP** : tier 1 vert (`6acc07fc`, périmètre exact
    3 fichiers ; suite 705 verts, log `/tmp/opencode/tests-07-event-materiel.log`
    — vérifié par l'orchestrateur, la session s'étant annulée avant
    attestation). Critères 1-2 prouvés par le test unitaire épinglé
    (`event-materiel-store-resync.test.ts` : fetch delta scoppé + log
    `[pb-sync] event_materiel:<eventId>` + no-op silencieux sans requête).
    Critère 3 (click-through) → passe humaine `clickthrough.md`.
13. **09 — seam d'enregistrement eager (arbitrage du STOP 09)** : mort des
    listes = mort des imports eager des stores ; la self-registration n'est
    plus garantie avant `startSession` (prod comme tests). Retenu :
    **module d'amorçage app-side** (imports side-effect nus des modules de
    stores, importé par `main.ts` en tête de graphe, avant GlobalState/mount)
    — « 0 liste nommée » respecté (aucune capacité listée, des imports), le
    cycle MaterielStore ⇄ EventMaterielStore se résout depuis un point
    d'entrée unique et déterministe. **Durcissement du test de complétude
    solidaire** : le test n'importe PLUS les modules de stores directement
    (il se rendait aveugle au trou) mais uniquement le module d'amorçage +
    le registre, et affirme l'ÉGALITÉ avec un inventaire attendu en fixture
    (10 noms de collections + `teams` + `joinLinks-cache` + `user-topics`) —
    un store absent du bootstrap rougit, une collection sans participant
    aussi. La règle d'authoring « ajouter un store » (docs, tier docs du 09)
    gagne une ligne : inscrire l'import dans le module d'amorçage.
    **Deltas conscients du STOP 09 pré-validés par l'orchestrateur** (la
    review re-confirmera) : products/purchases event-scoped sans loadCache
    (la méthode n'existe pas — le tableau du dispatch était faux sur ce
    point) ; RecipeData dé-déclaré setupRealtime (retract de la
    sur-déclaration 08, canon « syncRevalidate seul ») ; signal productsStale
    déplacé dans le wrapper du participant (frontière respectée) ;
    join-in-flight : un forceFull joignant un delta en vol ne force pas le
    full (nuance documentée, harmless — le full tournera à l'appel suivant) ;
    toast boot honnête (warning si phase réseau échouée) ; fix isStale
    (`() => !isCurrentUser()`) confirmé bon.
    **Interruption de run** : quota provider épuisé (reset 05-11 00:58) —
    tier 2 on-disk non commité, checkpointé tel quel ; reprise par un
    dispatch unique qui onboarde ce STOP (seam → 4 tests team-join verts →
    tier docs → gate complète).

## Findings différés

- **Flake suite : timer de focus `CreateIngredientModal` après teardown**
  (constaté au run complet du ticket 08, run 1) —
  `CreateIngredientModal.svelte:289` arme `setTimeout(…, 50)` (focus auto)
  au montage ; si le fichier de test termine avant le feu du timer, il tire
  hors jsdom → `ReferenceError: document is not defined`, unhandled error,
  exit 1 (tests pourtant 714/714 verts). Charge-dépendant : vert seul,
  vert au run 2 (`/tmp/opencode/tests-08-registre-run1-flake.log` vs
  `/tmp/opencode/tests-08-registre.log`). Fix candidat : garde
  `typeof document !== "undefined"` côté composant ou fake timers côté
  test — `CreateIngredientModal` est hors périmètre 08, à arbitrer en
  housekeeping.
- **Tombstones — cascade réelle non rejouée** (ticket 11) : le hook
  `onRecordAfterDeleteSuccess` + les cascades `onRecordDelete` coexistent
  (tombstone enfant post-commit pendant le pré-commit racine). Le canal et le
  probe couvrent le delete unitaire et le delete racine sans cascade réelle ;
  le chemin « cascade réelle → tombstone enfant dont `event` est déjà supprimé »
  a un fallback (réessai sans `event` si grant direct, sinon fail-open + filet
  `reconcile()`), mais n'a pas été rejoué en conditions de cascade effective.
  À constater en click-through (delete racine event avec enfants).

## Reprise 09 — bilan (STOP levé, 02-11, session de reprise)

**Audit du tier 2 on-disk** : conforme aux arbitrages (décisions 3, 13) et
aux deltas pré-validés — appliqué tel quel, 0 réécriture. Unifications
(a)/(b) consolidées telles que landées : products/purchases event-scoped
SANS loadCache (la méthode n'existe pas — le tableau du dispatch initial
était faux sur ce point) ; RecipeDataStore « syncRevalidate seul »
(setupRealtime dé-déclaré, retract de la sur-déclaration 08) ; signal
productsStale déplacé dans le wrapper du participant (converti en rejet
visible du registre, compté au verdict resync) ; toast boot honnête
(warning si phase réseau incomplète) ; fix isStale `() => !isCurrentUser()`
confirmé bon.

**Chemin de reprise exécuté** :

1. Seam d'amorçage + durcissement du test de complétude (détail et mesures
   § 09 ci-dessus) — les 4 tests team-join verdis au PREMIER essai, pas de
   retry nécessaire.
2. Tier docs : checklist « ajouter un store » (4 étapes, dont l'inscription
   de l'import au module d'amorçage) dans `docs/svelte-app.md` § Pattern
   store + ligne `pb-realtime`/orchestrateur en tête de doc ;
   `db-sync/README.md` § Sync registry (bascule + amorçage) + section
   « Session orchestrator (ADR 0005) » + ligne table Modules ;
   `clickthrough.md` § Ticket 09 (7 items : boot auth/visiteur, login,
   logout, resync/statut honnête, ensureRealtime live, team join deux
   navigateurs).
3. Gate : `bun fmt` périmètre (2 fichiers retouchés), check complet depuis
   `svelte-app/` — 198 fichiers, 0 erreur, 0 warning
   (`/tmp/opencode/check-09-orchestrateur.log`), suite complète UNE fois :
   **109 fichiers / 734 tests, exit 0** — nouveau canon.
4. Ticket amendé : critères 1/4/5/6 `[x]` (preuves citées inline), critères
   click-through `[ ]` passe humaine (pointeurs `clickthrough.md`).

**Commits** : `4641b639` (tier 1 join-in-flight, prédécesseur) ·
`199b1864` (tier 2 : orchestrateur + inversion pb-realtime + bascule
registre + module d'amorçage + tests durcis, 16 fichiers) · commit
docs/tracker (ce bilan, checklist, README, clickthrough, ticket).

**Restant** : passe humaine click-through des flux 09 (`clickthrough.md` §
Ticket 09, deux navigateurs pour le team join) — puis portal de clôture
comme pour 07/08.

## Ticket 10 — refresh proactif, modale bloquante, statut expiré (02-11)

**Livré** :

- **Migration PB** `1793575405_users_auth_token_30d.js` : `users.authToken
  .duration` 7 j → 30 j (2 592 000 s), down = retour 7 j. Positionnée après
  `1792900000_materiel_drop_status.js`.
- **Refresh proactif** dans `session-orchestrator.ts` : préambule de
  `startSession` et de `performResync` (`#proactiveAuthRefresh`) — si
  `isTokenExpired(token, 7 j)` (détection locale, claims JWT, zéro réseau)
  → `authRefresh()` via le handler `refreshAuthToken` câblé sur `pb-auth`.
  Rotation → `onAuthChange` même identité → `#ensureCacheForIdentity` sort
  tôt (no-op mesuré : `GlobalState.svelte.ts:452`). Filet 24 h best-effort :
  `setInterval` dans `main.ts` → `notifyAuthSafety()`.
- **Refus serveur 401/400** : `#isAuthRefusal` — vérification
  **structurelle** (`status`), pas `instanceof ClientResponseError` (les
  erreurs du transport de test et des proxys sont des objets simples ; une
  seconde copie du SDK ferait échouer l'identité de classe). Un refus
  remonté par le refresh ou un fetch de phase → `onAuthError` → statut
  `expired` + modale bloquante. Échec réseau (status 0) → `unreachable`,
  jamais de modale.
- **Modale bloquante** : `AuthModal` prop `expired` + `dismissible` ;
  `ModalHeader` prop `dismissible` (croix desktop et retour mobile
  conditionnels) ; backdrop/Escape passent par `onClose` → `closeModal`
  qui refuse quand `dismissible === false` ; bandeau warning + bouton
  « Continuer sans compte » (logout propre → purge → `/`).
- **Boot token expiré** : `getCurrentUser()` retourne le record même quand
  `authStore.isValid` est false (`pb-auth.ts:53-58` remplacé) — l'identité
  et le cache sont conservés ; `startSession` voit `userId` non null,
  tente le refresh, reçoit 401 → modale. Pas de downgrade visiteur muet.
- **Réauth même compte** : `handleLoginSuccess` détecte `wasExpired` +
  identité inchangée → ferme la modale, efface le statut `expired`, lance
  `notifyAuthSafety()` (resync delta en fond) et **ne redirige pas** (reste
  sur la page). Autre compte : purge + hydratation neuve, invariants
  inchangés.
- **Statut `expired`** : ajouté au contrat `ServerStatus`, priorité
  d'affichage `expired > unreachable > disconnected > connected`.

**Probe SDK 0.28.1 (lecture source, sans réseau)** : `LocalAuthStore`
conserve `token` et `record` au chargement d'un token expiré (aucun
discard) ; seul `isValid` (calcul `exp`) passe à false. Hypothèse validée :
identité et cache restent lisibles au boot.

**Découvertes en route** :

- `FakePocketBase` (harness de test) n'exposait pas `authStore` et les 3
  tests GlobalState mockaient `pocketbase` sans exports nommés — le
  préambule (`pb.authStore.token`) levait un `TypeError` avalé, donnant
  `syncInitial` à 0 appel (10 tests rouges). Corrigé côté production
  (lecture optionnelle + refus structurel) **et** côté harness
  (`authStore` ajouté, remis à zéro dans `reset()`).
- `getExpiredSessionUser` (écrit en première passe) était mort à
  l'exécution : supprimé, ses tests aussi. Le boot passe par le refresh
  proactif → 401 → `onAuthError`, pas par une détection dédiée.

**Gate** : `bun fmt` (périmètre) · check complet depuis `svelte-app/` — 198
fichiers, 0 erreur, 0 warning (`/tmp/opencode/check-10-reauth.log`) · suite
complète UNE fois : **110 fichiers / 747 tests, exit 0**
(`/tmp/opencode/tests-10-reauth.log`).

**Restant** : passe humaine click-through (`clickthrough.md` § Ticket 10 —
6 items, deux navigateurs pour le point 6) — puis portal de clôture.

## Ticket 11 — tombstones `deletions` (02-11)

**Livré** :

- **Migration PB** `1793600000_deletions_collection.js` : collection `deletions`
  (`targetCollection`/`targetId` requis, `users`/`teams` multi-relation,
  `event` relation, `publicData` bool, autodates explicites, 2 index).
  Règle API unique verbatim ADR 0006 (`users ~ auth || event.teams.members ~
  auth || event.guestUsers ~ auth || event.createdBy = auth ||
  teams.members ~ auth || publicData = true`), auth requise, mutations
  fermées. Idempotente (relance = no-op), down = delete collection.
- **Hooks** `pocketbase/pb_hooks/tombstones.pb.js` : `onRecordAfterDeleteSuccess`
  post-commit par collection syncée, mapping vérifié verbatim contre le schéma
  réel (`events` → users+teams ; `products`/`purchases`/`event_materiel`/
  `event_todos` → event ; `teamdocs` → teams et/ou event ; `materiel` →
  users et/ou teams ; `materiel_loan` → users et/ou teams **sans event** ;
  `share_links` → users ; `recipes`/`ingredients`/`categories` → publicData).
  Exclusions respectées (`locks`, `teams`). Fail-open (échec tombstone ne
  rollback pas le delete commité ; filet `reconcile()` en couverture).
  Cron `purge_deletions` 90 j (batch 500, `created < cutoff`).
- **Client — canal lib** `svelte-app/src/lib/db-sync/deletions-channel.ts` :
  participant `auth-scoped` enregistré au registre ; `createSyncCollection`
  sur `db.deletions` (`sessionCursor: true` → full à l'ouverture, delta
  ensuite) ; purge delta via `drain()` (Set de déduplication, rejoue la table
  entière) et purge SSE via souscription propre au canal (le subscribe
  générique miroite sans purger) ; `purgeLocal` vide table + Set et désabonne ;
  `loadCache` rejoue les tombstones locales au boot. Zéro couplage store.
- **Dexie** : `aw-db.ts` v11 ajoute la table `deletions` + `DeletionRecord` ;
  unions de noms de collections (`aw-types.ts`, `pb-types.ts`) complétées ;
  import d'amorçage `register-sync-stores.ts` ajouté (le participant doit être
  visible avant `startSession`).
- **Tests** : `deletions-channel.test.ts` (8 contrats — delta initial,
  revalidation, SSE direct, tolérance cibles inconnues, mapping complet des
  12 cibles, purge d'identité, SSE delete miroir, `loadCache`) ;
  `architecture.test.ts` fixture mise à jour (`deletions` collection +
  participant).

**Découvertes en route** :

- **Relation pendante rejetée à la création** : PB valide les relations au
  save (`validation_missing_rel_records`). Une tombstone d'événement racine
  ne peut donc PAS porter `event` (le record est déjà supprimé) — elle porte
  `users`+`teams` figés, ce qui suffit à la règle. Les tombstones enfants
  (`products`…, `teamdocs`, `event_materiel`…) portent `event` mais sont
  réessayées sans si la cascade a déjà supprimé l'événement (grant direct
  présent → tombstone visible, sinon filet).
- **Relations nullifiées en `onRecordAfterDeleteSuccess`** : les relations
  vers le record supprimé sont déjà vides au hook — les transporteurs se
  lisent sur `e.record` en mémoire (valeurs figées au delete), pas par
  relecture en base. Mesuré sur le probe.
- **Autodates explicites acceptées** : PB accepte `created`/`updated`
  déclarés en `autodate` dans la migration (redondants avec les défauts PB,
  mais sans doublon ni erreur) — laissés tels quels, le probe les a validés.
- **`notifications` sans table client** : cible du mapping absente de Dexie
  (`notifications` n'a jamais eu de table locale) → no-op journalisé, jamais
  de throw. `share_links` a une table (`shareLinks`, sans usage runtime) :
  purge harmless. La garde d'implémentation de la décision 11 est donc tenue.

**Gate** : `bun fmt` (2 fichiers retouchés — ADR 0004 et le test canal) ·
check complet depuis `svelte-app/` — 198 fichiers, 0 erreur, 0 warning
(`/tmp/opencode/check-11-tombstones.log`) · suite complète UNE fois :
**111 fichiers / 755 tests, exit 0** (`/tmp/opencode/tests-11-tombstones.log`).

**Commits** : `b8d92d38` (migration + hooks serveur) · `c5568df1` (canal
client + table Dexie + tests) · `1a39e7c4` (docs/tracker : run, clickthrough,
ticket 11).

**Restant** : passe humaine click-through (`clickthrough.md` § Ticket 11 —
deletes multi-users, deux navigateurs) — puis portal de clôture.

## Ticket 12 — `reconcile` + unification deletes (02-11)

**Livré** :

- **Primitive `reconcile()` lib-internal** dans `pb-collection.ts` : sur chaque
  fetch EXHAUSTIF par construction (session full des collections
  `sessionCursor` — events, teamdocs, materiel, materiel_loan — et fetch complet
  d'event fenêtré `epochFilter`), les rows locales absentes de la réponse sont
  purgées. Exclusions explicites : `reconcileExclude` (produits virtuels
  matérialisés localement, ids sémantiques non encore servis) et `reconcile:
  false` (collections gérant leurs propres purges — miroir `deletions`).
  Périmètre respecté : une collection event-scoped (`scopeField` + `scopeKey`)
  ne purge que les rows de l'event fetché. Un delta ne purge JAMAIS (une row
  absente du delta peut être hors fenêtre).
- **Atomicité** : upserts + purge de réconciliation + curseur dans UNE
  transaction Dexie — un échec de purge annule tout (ni rows écrites / curseur
  avancé, ni upserts committés / purge non exécutée).
- **`team_left` → purge** : le SSE `team_left` de `GlobalState.svelte.ts`
  déclenche désormais `resetCursorAndSync` sur tous les participants qui le
  déclarent (inclut events, materiel, materiel_loan, teamdocs). Reset curseur →
  fetch exhaustif → `reconcile()` purge les rows hors nouveau périmètre. Un
  échec de resync n'empêche pas les autres collections de réparer leur curseur
  (`allSettled`).
- **Unification materiels** : `MaterielStore.deleteMateriel` passe par
  `#materielCollection.remove()` (hard delete) — plus de soft-delete. Le hook
  tombstone serveur propage le delete aux autres clients ; le hard delete est
  safe (snapshots `materielName` dans les prêts, retour undefined-safe).
  Option lib `softDelete: true` morte.
- **Unification recipes** : `RecipesStore.deleteRecipe` passe par
  `#collection.remove()` (hard delete) — plus de soft-delete. `softDeleteRecipe`
  mort. Fallback « Recette inconnue » équivalent à une purge.
- **One-shot** `scripts_dev/purge-soft-deleted.ts` : hard-delete des rows
  `materiel.deleted = true` et `recipes.status = "deleted"` côté serveur
  (idempotent, rejouable sans effet ; les tombstones se propagent aux clients).
- **Tests** : `pb-collection-reconcile.test.ts` (6 contrats — fetch exhaustif
  purge les absents, delta ne purge pas, event-scoped respecte le scope,
  `reconcileExclude` protège les produits virtuels, `reconcile: false` exclut le
  miroir tombstone, échec de purge → rollback transactionnel) ;
  `pb-collection-errors-remove.test.ts` et
  `materiel-store-loan-sync.test.ts` alignés sur le hard-delete (plus de chemin
  soft).

**Décisions / faits mesurés** :

- **Fetch exhaustif = `meta` absent** : le `runFetch` lit le curseur persistant
  (`syncMeta`) ; s'il est absent (session full ou premier fetch d'un scope), le
  fetch est exhaustif par construction → reconcile. Un delta (curseur présent)
  n'est jamais exhaustif → pas de purge. Micro-décision du run §12 tranchée
  conformément au spec §8.3.
- **`team_left` et `forceRefresh`** : l'acceptance parlait de « purge au
  forceRefresh ». La solution retenue est `resetCursorAndSync` (reset curseur +
  fetch exhaustif) : plus direct que `forceRefresh` (qui était un delta) et
  couvre le rétrécissement de grant. Le chemin `forceRefresh` de `team_joined`
  reste un delta (élargissement rattrapé par le reset du même ticket).
- **Produits virtuels** : `isVirtualProductRow` (id hors 15 chars PB) en
  `reconcileExclude` sur `products` — les produits virtuels matérialisés
  localement survivent au reconcile. `productNeeds` (table dérivée locale) est
  hors sync.
- **Miroir `deletions`** : `reconcile: false` sur le canal — il gère ses propres
  purges (drain, purge d'identité). Le reconcile ne doit pas purger le miroir.
- **Unifications** : les chemins soft-delete de materiel et recipes sont morts
  côté client ; les options lib correspondantes aussi. `purchases` garde son
  `status: "deleted"` (état du cycle d'achat) et `products` son flag serveur
  (filtrage client tel quel).
- **`team_left` sans SSE** : la purge au reload (sans SSE) est couverte par le
  fetch exhaustif de session full qui déclenche le reconcile — testé par
  `pb-collection-reconcile.test.ts` (fetch exhaustif purge les absents).
- **Nuance forceFull/delta en vol** : un `forceFull` qui survient pendant qu'un
  delta est en vol joint le fetch entamé (non transformable) — le full ne court
  pas ce tour-là, mais le prochain `syncRevalidate` repart du curseur reset et
  redevient exhaustif. Harmless, documenté dans `EventsStore.syncRevalidate`.
- **Comptage des tests** : la canon T11 (111/755) devient 112/759 — deux tests
  soft-delete retirés (`pb-collection-errors-remove`, `materiel-store-loan-sync`)
  et six contrats reconcile ajoutés. Les tests de `products-store-orphans`
  seedent désormais le serveur factice depuis Dexie (sinon le reconcile purge
  les rows locales absentes du premier fetch exhaustif).

**Gate** : `bun fmt` (périmètre) · check complet depuis `svelte-app/` — 198
fichiers, 0 erreur, 0 warning (`/tmp/opencode/check-12-reconcile.log`) · suite
complète UNE fois : **112 fichiers / 759 tests, exit 0**
(`/tmp/opencode/tests-12-reconcile.log`).

**Restant** : passe humaine click-through (`clickthrough.md` § Ticket 12 —
deletes multi-users deux navigateurs, delete materiel owner → autre client après
reload sans SSE, `team_left` → purge, prêt/retour materiel) — puis portal de
clôture.

## Ticket 14 — merge strategies `contributors` (02-11)

**Livré** (périmètre amendé après revue — `meals` sort du lot) :

- **Merge write-side `contributors`** : `mergeStrategies: { contributors:
  mergeByKey("id") }` sur la collection d'`EventsStore`. Union par id au push
  (getOne serveur), conflit même-id = local fait foi.
- **Option lib `update(id, data, { merge?: boolean })`** (`PbUpdateOptions`,
  défaut `true`) : `removeContributor` passe `merge: false` — une union par clé
  ne sait pas exprimer un retrait. `updateEvent`/`#updateEventData`
  transmettent l'option.
- **Garde lock du putaside** : `addRecipeToEvent` lit
  `locksService.getLock("event_<id>")` ; verrou d'autrui →
  `ResourceLockedError` (classe dans `services/pb-locks.ts`) ; self lock
  autorisé ; lecture réseau en échec → écriture autorisée (online-only, le push
  échouera de lui-même). `AddRecipeToEventModal` spécialise le message via
  `toastService.track({ error: (err) => … })`.
- **Nettoyage** : `addMeal`/`updateMeal`/`deleteMeal` supprimées (0 appelant
  prod et tests — l'édition des repas vit dans le formulaire EventEditPage).

**Décisions de revue** (consignées au ticket) :

- `meals` ne déclare pas de stratégie : tous les flux courants passent par le
  formulaire sous lock (push tableau entier) et les méthodes granulaires sont
  mortes — `mergeByKey("date")` ne protégerait aucun flux réel (faux-ami).
- Découpage des fenêtres : le merge annule l'effet du retard SSE (relecture
  serveur au push) et laisse ouverte la seule course getOne→push ; le CAS
  (`updated` comparé au push + retry re-merge, hook serveur) reste le remède de
  réserve, non implémenté.
- RPC serveur générique (merge ou opérations par entrée) écartée comme
  correctif immédiat : route privilégiée → réplication des grants + allowlist,
  stratégie dupliquée en JSVM non testé. Versée au backlog data-model comme
  option à instruire face à la bascule rows.

**Docs** : `db-sync/README.md` (write-side + `merge: false`),
`docs/ui-conventions.md` (règle « écriture hors formulaire respecte le lock »),
`docs/svelte-app.md` (checklist « ajouter un store », point merge strategies).

**Tests** : `events-store-merge-strategies` (4), `pb-collection-merge-option`
(2), `events-store-lock-guard` (4).

**Gate** : `bun fmt` (périmètre) · check complet depuis `svelte-app/` — 198
fichiers, 0 erreur, 0 warning (`/tmp/opencode/check-14.log`) · suite complète
UNE fois : **118 fichiers / 799 tests, exit 0**
(`/tmp/opencode/tests-14-merge-strategies.log`).

**Restant** : passe humaine click-through (`clickthrough.md` § Ticket 14) —
puis portal de clôture.

## Code-review globale (03-11)

Review des 32 commits du run (`76718089...HEAD`) sur deux axes (standards et
spec). Suites : `issues/18` (join-in-flight event-scoped + retry du drain,
livré — `cc95e3d3`, `db76b77f`, `c0f40c4d`) ; `issues/19` (refactor gate de
revalidation partagé + helper de phase réseau). Corrections doc/ révélées par
la revue : `d7e8f4e1`. Dette antérieure filée : `backlog/26-11-01_debt_enka-db-boundary.md`
(`ac05b39e`). Constats écartés, consignés pour ne pas rouvrir : primitive
obsession `targetCollection`/`SyncParticipant.id` (tolérance délibérée aux
cibles inconnues et aux participants non-collection) ; feature envy du wrapper
`products` (rôle d'adapter, décision ticket 09).
