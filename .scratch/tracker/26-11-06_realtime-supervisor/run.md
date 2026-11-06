# Run — superviseur temps réel (06-11)

Journal de run, vivant. Un fait connu ici n'est pas recopié : pointeur vers le
doc qui le porte. Ancre par **symbole ou chemin**, jamais par numéro de ligne.

## Header — état du monde

- **Profil** : delegated, chaîne séquentielle (une seule arbre de travail).
- **Base** : `8b207d6c` — `docs(tracker): open realtime supervisor implementation tickets`.
- **Branche** : `mig/pocketbase`.
- **Arbre au démarrage** : propre (`git status --porcelain` vide).
- **Ticket source** : `spec.md` du dossier ; ADR liants :
  `docs/adr/0011-realtime-supervisor.md` (lot, badge, vocabulaire, faits SDK),
  `docs/adr/0007-realtime-lifecycle-and-identity.md` (cycle de vie à amender
  par 11), `docs/adr/0005-sync-registry-session-orchestrator.md` (registre),
  `docs/adr/0009-cache-first-read-local-revision-and-error-channels.md`.
- **Fences** : pas de push, pas d'op destructive sur du WIP étranger, périmètre
  des tickets ; commits conventionnels, staging fichier par fichier.
- **Canon de test** : `cd svelte-app && bun run test` (vitest, run complet) ;
  check complet `bun run check` depuis `svelte-app/` ; cycles
  `bun run check:cycles` si la topologie des modules bouge.
  - **Baseline mesurée (06-11, investigation)** : 161 fichiers / 1189 tests,
    **0 rouge**, 110,8 s, exit 0. Log unique :
    `/tmp/orchestrate/tests-baseline.log` — toute question de test suivante se
    traite par `grep`/`tail` sur ce log, jamais en re-run.
- **Inventaire harnais** (`svelte-app/src/lib/db-sync/__tests__/`) : 25 suites
  dont `architecture.test.ts`, `pb-collection-subscribe.test.ts`,
  `realtime-establishment.test.ts`, `realtime-recovery.test.ts`,
  `session-orchestrator.test.ts`, `registry.test.ts`, `presence*.test.ts`,
  `deletions-channel.test.ts`. Double de transport : voir `realtime-*.test.ts`.
- **WIP étranger au démarrage** (06-11) : deux claims `AWAITING-OK`, travail
  déjà commité, hors zone db-sync sauf recouvrement partiel `stores/**` :
  `action-error-seam.md` (utils/services/stores/components d'erreur) et
  `ticket15-ui-frontiere.md` (services auth, routes, components). Arbre
  propre : rien d'uncommitted à cheval. Re-checkpoint obligatoire avant le
  premier edit.
- **Suites intermédiaires** : code-review autorisé en cours de run (demande
  utilisateur) ; portails complets en fin de marche.

## Faits

_(certitude par fait : `mesuré` = vérifié par grep/lecture de code/lecture du
SDK source ; `inféré` ; `doc` = déjà porté par un doc du dépôt)_

### 01 — Périmètre exécutable

**Les six sites de souscription temps réel — compte confirmé (mesuré).**
Commande d'inventaire (normalise l'espacement : les appels multilignes sinon
échappent) :

```bash
cd svelte-app && python3 -c "
import re, glob
files = [f for f in glob.glob('src/lib/**/*.ts', recursive=True) + glob.glob('src/lib/**/*.svelte', recursive=True) + ['src/main.ts'] if '__tests__' not in f and '.test.' not in f]
tot = 0
for f in sorted(files):
    c = re.sub(r'\s+', '', open(f).read())
    n = len(re.findall(r'(?:pb|pbClient)\.(?:realtime|collection\([^)]*\))\.subscribe\(', c))
    if n: print(f, n); tot += n
print('TOTAL', tot)
"
# → TOTAL 6 (exit 0)
```

1. [pb-collection.ts](svelte-app/src/lib/db-sync/pb-collection.ts) :: `subscribeToCollection` → `pb.collection(collectionName).subscribe(topic, handler, {filter, query})` — moteur partagé des 12 collections synchronisées (map `subscriptions`), consommé par `subscribe`/`ensureSubscribed` des stores. (`mesuré`)
2. [deletions-channel.ts](svelte-app/src/lib/db-sync/deletions-channel.ts) :: `setupRealtime` → `pbClient.collection("deletions").subscribe("*", …)` — handle `unsubscribeRealtime`, garde `realtimeGeneration`. (`mesuré`)
3. [NativeTeamsStore.svelte.ts](svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts) :: `#setupRealtimeInternal` → `pb.collection("teams").subscribe("*", …)` — handle `#realtimeUnsubscribe`, `#realtimeGeneration`. (`mesuré`)
4. [GlobalState.svelte.ts](svelte-app/src/lib/stores/GlobalState.svelte.ts) :: `#setupUserRealtime` → `pb.realtime.subscribe("user_${userId}", …)` — handle `#userRealtimeUnsub`, `#userRealtimeGeneration`, participant registre `user-topics`. (`mesuré`)
5. [pb-realtime.ts](svelte-app/src/lib/db-sync/pb-realtime.ts) :: `armRealtimeSignals` → `pb.realtime.subscribe("PB_CONNECT", …)` — handle `pbConnectUnsub`, `signalsGeneration`, guard de ré-entrée `initPromise`. (`mesuré`)
6. [pb-locks.ts](svelte-app/src/lib/services/pb-locks.ts) :: `subscribeToLock` → `pb.collection("locks").subscribe(resourceId, …)` — consommateurs : les quatre pages d'édition (`EventEditPage`, `RecipeEditPage`, `EventDocumentEditPage`, `EditDocumentPage`), durée de vie = page d'édition. (`mesuré`)

**Mécanisme du test d'architecture existant** ([architecture.test.ts](svelte-app/src/lib/db-sync/__tests__/architecture.test.ts), `mesuré`) :
deux motifs, aucun AST — (a) **scan de source** `readFileSync` + regex
(précédent direct : le test « seam d'observation » scanne `src/lib` pour
`emitReadObservation(` et asserte la liste exacte de fichiers émetteurs) ;
(b) **introspection runtime du registre** (import du module d'amorçage
[register-sync-stores.ts](svelte-app/src/lib/stores/register-sync-stores.ts)
puis `syncRegistry.withCapability("realtimeActive")`, égalité exacte avec
l'inventaire attendu). `bun run check:cycles` /
[check-cycles.ts](svelte-app/scripts/check-cycles.ts) résout un autre problème
(cycles d'import via compilateur Svelte + Tarjan) — pas un motif à réutiliser
pour l'inventaire des sites. (`mesuré`)

**Distinguer souscription SDK / liveQuery / présence** (`mesuré`) : un match
sur la forme du récepteur `(pb|pbClient).(realtime|collection(...)).subscribe(`
exclut naturellement les abonnements Dexie (`liveQuery(...).subscribe(` dans
[aw-bridge.ts](svelte-app/src/lib/db-sync/aw-bridge.ts),
[use-live-query.svelte.ts](svelte-app/src/lib/db-sync/use-live-query.svelte.ts)
et stores) et les notifications internes (`presence.subscribe(` dans
[presence-runtime.ts](svelte-app/src/lib/db-sync/presence-runtime.ts) et
[StatusBarStore.svelte.ts](svelte-app/src/lib/stores/StatusBarStore.svelte.ts)).
Piège mesuré : **l'appel de `deletions-channel.ts` est multiligne** — un grep
ligne-à-ligne le rate (première tentative : 5 sites, fausse ; normalisée : 6).

Classification à acter dans la spec (ticket 01) : possédés = sites 1–4
(`mesuré`, ce sont les quatre registres du handoff backlog) ; porté par
l'adaptateur = site 5 (`PB_CONNECT`, signal pas donnée) ; exempté = site 6
(`locks`, vie = page d'édition, un topic par record édité — motif dans le
ticket).

### 02 — Noyau du superviseur et son port

Forme exacte extraite de [supervisor.html](.scratch/tracker/26-11-06_realtime-supervisor/supervisor.html)
(`mesuré`, `<script id="core">`, classe `Supervisor`, ~150 lignes) :

- **État privé** : `#declarations: Map<key, {declaration, state, lastError, lastSubmitAt}>`, `#inFlight`, `#dirty`, `#generation`, `#lastOutcome`, `#submitCount`. États d'une déclaration : `declared` → `submitted` (en vol) → `acked` | `unacked`.
- **`declare({key, topic, filter?, onEvent?})`** : throw sans clé ni topic (« Une déclaration exige une clé et un topic ») ; nouvelle clé → `state:"declared"` + `#dirty=true` si lot en vol ; même cible (`topic` égal ET `(filter ?? null)` égal) → remplace l'objet déclaration, état inchangé ; cible changée → retour `declared`, `lastError:null`, `#dirty` si vol.
- **`reconcile()`** : si `#inFlight`, renvoie LA MÊME promesse (coalescence — un seul lot) ; à la fin du lot, si `#dirty` → `#dirty=false` + récursion (second lot).
- **`#runReconcile()`** : capture `#generation`, marque tout `submitted`, `port.submit(entries)` ; throw du port → outcome `rejected` portant l'erreur ; génération inchangée à la résolution → `acked`+`lastError:null` ou `unacked`+`lastError`, `lastSubmitAt=Date.now()` ; génération changée → outcome jeté.
- **`reset(reason)`** : `#generation++` ; `"logout"|"identity"` → clear du set + `port.withdraw(keys)` (seulement si non vide) ; `"auth-mismatch"` → conserve le set, tout repasse `declared`/`lastError:null`, `withdraw(keys)` puis `reconcile()` ; autre raison → throw explicite.
- **`diagnostics()`** : dérivé de l'état seul — `{key, topic, filter, state, lastError, lastSubmitAt}`. **`live`** (getter) : `!port.connected` → false ; zéro déclaration → true ; sinon every `acked || submitted`.
- **Constructeur** : `port.onConnect(() => void this.reconcile())` — la reconnexion déclenche la réconciliation.
- **Port à quatre membres** (`mesuré`) : `submit(declarations) → Promise<{status:"accepted"|"rejected", topics, error?}>`, `withdraw(keys) → Promise<void>`, `connected: boolean` (lecture), `onConnect(listener) → disposer`. `onDisconnect` absent du port (spec, « Interface retenue »).
- **Faux transport du prototype** (`FakeTransport`, `mesuré`) : `submit` avec latence 350 ms, `nextOutcome` ∈ accepted/403/400, renvoie `rejected{status:0, message:"transport"}` déconnecté, `withdraw` par clés, `deliver(key)` rejoue `onEvent`.

**Divergence prototype ↔ ticket 02, case 6** (`mesuré`) : le prototype marque
`unacked` tout outcome `rejected`, y compris un échec de transport ; la case
« un échec de transport laisse les déclarations en vol, jamais non accusées »
demande de distinguer transport (reste `submitted`) et refus protocole
(`unacked`). Le scénario 3 du prototype n'exerce jamais le cas (déconnexion
hors vol ; la réconciliation n'est déclenchée qu'au connect). Arbitrage en
« Décisions par ticket ».

**Livré (02)** — [realtime-supervisor.ts](svelte-app/src/lib/db-sync/realtime-supervisor.ts) :
classe `RealtimeSupervisor`, types du port (`RealtimeTransportPort`,
`RealtimeDeclaration`, `RealtimeSubmissionOutcome`, `RealtimeDeclarationDiagnostic`)
exportés, zéro import, aucun état module. La coalescence est portée par une
seule opération (`#drain`) : deux `reconcile()` la partagent, un `declare()`
pendant le vol boucle un second lot, et `#inFlight` est libéré avant la
résolution (un appelant qui reprend peut relancer). Le lot capture la cible
de chaque déclaration : une cible changée pendant le vol n'est pas accusée par
l'ancien lot (`sameTarget`). Suite :
[realtime-supervisor.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-supervisor.test.ts)
— 8 scénarios aux titres du prototype + coalescence (déclaration pendant le
vol, même cible, cible changée), transport contre protocole, reset (génération).
Convention durable : [db-sync/README.md](svelte-app/src/lib/db-sync/README.md)
§ « Realtime supervisor (nucleus) » (port, sémantique des issues, `live` =
verdict de soumission). Assertion de pureté dans
[architecture.test.ts](svelte-app/src/lib/db-sync/__tests__/architecture.test.ts)
(describe « noyau du superviseur temps réel »).

**Les 8 scénarios guidés → cas de test** (`mesuré`, titres exacts) :
1. Premier envoi accepté ; 2. Refus 403 puis reset ; 3. Coupure et
reconnexion ; 4. Nouvelle déclaration après un lot accusé ; 5. Refus 400 sans
rejeu ; 6. Reset logout ; 7. Réconciliations concurrentes ; 8. Diagnostic
listable. (+ la coalescence du spike = scénario 7, actée dans la spec.)

**Emplacement du module** (`mesuré` topologie) : `db-sync/` héberge déjà des
modules purs sans import — précédents [presence.ts](svelte-app/src/lib/db-sync/presence.ts)
(« réducteur pur », zéro import) et [read-observations.ts](svelte-app/src/lib/db-sync/read-observations.ts)
(dont l'architecture test asserte l'absence d'import par regex
`/^\s*import\b/`). Convention db-sync = fichiers plats (seul sous-dossier :
`__tests__`). Reco : **`svelte-app/src/lib/db-sync/realtime-supervisor.ts`**
(noyau + types du port, zéro import — assertable par la même regex),
adaptateur séparé `realtime-transport.ts` (lui peut importer `pb`). La
frontière de test existante interdit déjà `$lib/stores|services|routes|components`
dans db-sync ; « aucun import `$lib` » est un cran au-dessus, satisfait par un
fichier sans aucun import.

### 03 — Conformité du transport réel (gate)

**Version SDK** (`mesuré`) : `svelte-app/node_modules/pocketbase/package.json`
→ **0.28.1**. Source : `dist/pocketbase.es.mjs` (bundle minifié, classe
`RealtimeService extends BaseService`), types : `dist/pocketbase.es.d.mts`
(exporté : `RealtimeService`, cf. liste d'exports du `.d.mts`). Runtime
PocketBase 0.41.1 (`doc`, ADR 0011 § note 06-11).

**Surface du `RealtimeService`** (`mesuré` dans la source du bundle) :
champs `clientId`, `eventSource`, `subscriptions` (map topic → listeners[]),
`lastSentSubscriptions: string[]`, `maxConnectTimeout=15000`,
`predefinedReconnectIntervals=[200,300,500,1000,1200,1500,2000]`,
`pendingConnects`, `pendingSubmits`, `isProcessingPendingSubmits` ;
getter `isConnected` = `!!eventSource && !!clientId && !pendingConnects.length` ;
méthodes `subscribe(topic, cb, options?)`, `unsubscribe(topic?)`,
`unsubscribeByPrefix`, `unsubscribeByTopicAndListener`,
`submitSubscriptions`/`finalizePendingSubscriptions`,
`sendSubscriptions`, `connect`/`initConnect`, `connectErrorHandler`,
`disconnect(internal?)` ; propriété **`onDisconnect?`** (callback unique,
tire à CHAQUE fermeture, cycles de backoff compris). **Pas d'`onConnect`** :
le signal de connexion = souscrire le topic littéral `"PB_CONNECT"` (le SDK
tire ces listeners après avoir re-soumis la map — c'est le site 5, et
`"PB_CONNECT"` vit dans la map envoyée au serveur comme tout topic).

Faits épinglables côté client (`mesuré` dans la source — à re-confirmer en run
par la suite 03) :
- un seul EventSource par client, créé dans `initConnect`, remplacé à chaque reconnexion ; construit par `new EventSource(client.buildURL("/api/realtime"))` — **global, non injectable par options** ;
- corps du POST : `{clientId, subscriptions: lastSentSubscriptions}` sur `/api/realtime`, `requestKey: "realtime_"+clientId` ; chaque topic = `collection/record` + suffixe `?options=<encodeURIComponent(JSON.stringify({query, headers}))>` quand options présentes ;
- la réponse 2xx est ignorée → un succès couvre la liste entière, aucun accusé par topic ; `hasUnsentSubscriptions()` = diff clés de la map vs `lastSentSubscriptions` ;
- `lastSentSubscriptions` écrit AVANT l'envoi ; aucun retry d'un envoi refusé sur la même connexion ;
- un 4xx → `ClientResponseError` rejetée à TOUS les `pendingSubmits` ; aucune déconnexion (`connectErrorHandler` n'est branché que sur onerror/timeout EventSource) → `isConnected` inchangé, `onDisconnect` non appelé ;
- un `subscribe` pousse son listener dans la map AVANT connect/submit → un rejet le laisse (le contournement actuel de `armRealtimeSignals` : `pb.realtime.unsubscribe("PB_CONNECT")` par topic) ;
- coalescence SDK : `pendingSubmits` drainés en un seul `sendSubscriptions` par `queueMicrotask` → N `subscribe()` concurrents = un POST ;
- premier listener d'un topic déjà en map, socket haute → `addEventListener` seulement, PAS de re-POST ;
- map vide au moment du send → `disconnect()` (autoclose, cf. commentaire « l'autoclose final du SDK » de `pb-realtime.ts`).

**Injection fetch / EventSource sans serveur** (`mesuré` dans `Client.send`) :
le transport HTTP du SDK = `(options.fetch || fetch)(url, options)` ;
`Client.beforeSend` peut REMPLACER les options (`return {url, options}`) →
injection d'un faux fetch ciblé sur ce client. Le POST realtime ne passe pas
d'option `fetch` → **`beforeSend` est le seam propre**. EventSource : global
→ `vi.stubGlobal("EventSource", Fake)` ; jsdom ne l'implémente pas
(`inféré`, doc jsdom) → le stub est requis de toute façon. Précaution
(`mesuré`) : le singleton `pb` a déjà `afterSend` branché sur `presence`
([pb.ts](svelte-app/src/lib/db-sync/pb.ts)) — la suite 03 construit un **Client
neuf** (constructor `new PocketBase(url, new BaseAuthStore())`), jamais le
singleton.

**Faux transports existants et leur fidélité** (`mesuré`) :
- [stub-pb.ts](svelte-app/src/lib/stores/__tests__/harness/stub-pb.ts) : realtime livraison avec évaluation de filtre à l'emit, mais cycle de vie SSE NON simulé (documenté en tête : `isConnected`, `onDisconnect`, reconnexion) ;
- [realtime-establishment.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-establishment.test.ts) : transport à deux méthodes (`isConnected`, `unsubscribe`) via `vi.mock("$lib/db-sync/pb")` — pas une simulation ;
- [realtime-recovery.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-recovery.test.ts) : `FakeRealtime` fidèle sur la map (topic→listeners, wipe global qui vide, PB_CONNECT tiré) mais sans POST, sans EventSource, sans backoff.
Aucun ne simule le POST `/api/realtime` → la suite 03 construit son propre
harnais contre le SDK RÉEL ; ce n'est pas une extension des faux existants.

**Limite à consigner** : les faits SERVEUR (204 pour la liste, `isSameAuth`
403, silence sur filtre invalide, plafond 1000 topics / 2500 caractères)
restent `doc` (ADR 0011, mesurés sur PB 0.37.5 ; runtime actuel 0.41.1) —
une suite sans serveur n'épingle que la gestion client ; la confirmation
runtime passe par la passe click-through (PB local 8090). (`inféré`)

**Livré (03)** — [realtime-sdk-conformance.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-sdk-conformance.test.ts),
7 cas contre le **SDK réel** (SDK 0.28.1 : `Client` neuf `new PocketBase(url,
new BaseAuthStore())`, `EventSource` de test par `vi.stubGlobal`, faux `fetch`
injecté par `beforeSend` ; fake timers, attentes `vi.waitFor` ; harnais dans le
fichier de test, pas dans `stores/__tests__/harness/`). Commande :
`cd svelte-app && bun run test src/lib/db-sync/__tests__/realtime-sdk-conformance.test.ts`,
log `/tmp/orchestrate/tests-03-conformance.log` — 7/7, exit 0, ~0,5 s.

Ce qui a été **exécuté** (et non plus seulement lu) :

- un seul `EventSource` par client, N `subscribe()` du même lot = un POST ;
- corps `{clientId, subscriptions}` exact, topic + suffixe
  `?options=<encodeURIComponent(JSON.stringify({query, headers}))>` ;
- `204` : le client ne distingue aucun topic dans l'accusé (un seul envoi, une
  seule réponse, toutes les promesses du lot résolvent) ;
- `4xx` sur connexion **établie** : promesse rejetée `status 403`,
  `isConnected` reste vrai, `onDisconnect` muet, socket ouverte, aucun retry
  du lot refusé sur la même connexion ;
- reconnexion (backoff 200 ms piloté par `advanceTimersByTime(200)`) : la map
  entière est re-soumise sous un nouveau `clientId` ;
- `subscribe` rejeté : listener conservé (1 sur la socket) ; ré-armement naïf
  = 2ᵉ listener, aucun re-POST ;
- `lastSentSubscriptions` (champ runtime) == corps du dernier envoi, écrit
  avant : exploitable pour nommer le lot, **pas** comme accusé (le verdict est
  la promesse de `subscribe`).

**Nuance mesurée, absente de l'ADR 0011** : un `4xx` sur le **premier** submit
(dans le handler `PB_CONNECT`) n'est pas le cas « connexion établie » — le SDK
vide `clientId`, rejette les `pendingConnects` et ferme la socket
(`isConnected` false). L'ADR qualifie déjà sa phrase « sur une connexion
établie » : **pas un écart de fait**, mais une conséquence pour 04 — classer le
refus sur `err.status` du rejet, jamais sur l'état de la socket (déjà basse).
Consigné dans [db-sync/README.md](svelte-app/src/lib/db-sync/README.md) §
« Realtime SDK conformance (client-only) ».

**Verdict de gate : 04 peut ouvrir.** Aucun fait du Contexte de l'ADR 0011
n'est contrarié par le run ; les faits serveur restent `doc` (mesurés PB
0.37.5, runtime 0.41.1) et leur re-confirmation appartient à la click-through
finale. L'ADR 0011 sera amendée des faits re-mesurés en 11 (pas ici).


### 04 — Adaptateur du port

À réutiliser plutôt qu'à réécrire (`mesuré`) :
- **Construction des topics SDK** : `RecordService.subscribe` préfixe `collectionIdOrName + "/"` (source SDK) ; l'app fournit `topic = record ?? "*"` + `{filter, query}` — cf. `subscribeToCollection`. La reconstruction `collection/record?options=…` est côté adaptateur.
- **Filtre et identité de query** : `resolveFilter(pb, subOptions)` et `queryIdentity(query)` dans [pb-collection.ts](svelte-app/src/lib/db-sync/pb-collection.ts) — la représentation du filtre (`pb.filter`) reste interne.
- **Réversibilité clé↔topic** : à créer — aucune map actuelle ne remonte du topic SDK vers une clé globale (`mesuré` : les maps existantes sont par collection/store).
- **Debounce de déconnexion** : `DISCONNECT_DEBOUNCE_MS = 3_000` + `armRealtimeSignals` dans [pb-realtime.ts](svelte-app/src/lib/db-sync/pb-realtime.ts) — reste la propriété de l'adaptateur/câblage (spec : « la déconnexion débouncée … vit dans l'adaptateur »). Note : le port n'a pas de membre déconnexion — l'adaptateur lit `pb.realtime.onDisconnect` (propriété SDK) directement, hors port.
- **Ré-arme après wipe** : aujourd'hui `resetRealtimeSignals()` (pb-realtime) + `forgetSubscriptions()` (pb-collection) + `resetRealtime()` des participants ; remplacés par `reset(reason)`+`reconcile()` à partir du ticket 09, coexistence pendant la migration.

**Piège SDK pour l'adaptateur** (`mesuré` dans la source) :
`unsubscribe(topic)` tue TOUTES les variantes du préfixe topic
(`getSubscriptionsByTopic` matche `topic` et `topic?options=…`) — retirer une
déclaration doit passer par le handle par déclaration
(`unsubscribeByTopicAndListener` via l'`UnsubscribeFunc` rendue par
`subscribe`), jamais par `unsubscribe(topic)` nu, sous peine de tuer les
scopes voisins du même topic. Et `subscribe()` sur un topic déjà en map ne
re-POST pas (voir 03) — l'adaptateur ne peut pas compter sur chaque appel
pour déclencher l'envoi ; la coalescence microtask du SDK et
`hasUnsentSubscriptions()` garantissent l'état voulu.

**Livré (04)** — [realtime-transport.ts](svelte-app/src/lib/db-sync/realtime-transport.ts) :
`PocketBaseRealtimeTransport` + `createRealtimeTransport(client)`, types
`RealtimeSdkClient`/`RealtimeSdkRealtime` (surface SDK structurelle),
`sdkTopicFor()` (clé SDK réversible). Extras hors port :
`onStableDisconnect()` (signal de statut débouncé). Suites :
[realtime-transport.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-transport.test.ts)
(23 cas, faux SDK scriptable : accepter/rejeter/différer, map rejouée, wipe,
recyclage de socket) et
[realtime-transport-conformance.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-transport-conformance.test.ts)
(11 cas contre le SDK réel, branchés sur `submit`/`withdraw`/`onConnect`/`recycleSocket`). Le
harnais de 03 est extrait dans `__tests__/harness/realtime-sdk.ts` et partagé
(03 inchangée sur le fond). Aussi livré : le noyau porte `query` (option
opaque) dans `RealtimeDeclaration` et son identité de cible (`sameTarget`),
sans nouvelle dépendance. Correctif post-livraison : `onDisconnect` n'est
pris qu'à l'armement du signal stable et rendu au dernier auditeur (piège 12)
— sans quoi le ticket 05 aurait tué la détection `"down"` de `pb-realtime`
pendant 05→08.

### Mesures — les trois questions de conception

1. **Traduction déclaration → souscription.** Voie (a) retenue :
   `realtime.subscribe(sdkTopic, handler, {filter, query})` avec
   `sdkTopic = "<collection>/<record|*>"` (ou topic brut pour
   `user_*`/`teams`/`deletions`). Mesure
   (`realtime-transport-conformance.test.ts` › « … envoient le même corps ») :
   `realtime.subscribe("events/abc", …)` et
   `collection("events").subscribe("abc", …)` produisent un corps de POST
   identique, suffixe `?options=` compris — la voie (b) ne fait que préfixer
   `collection/`. L'adaptateur reste donc seul propriétaire des topics, un seul
   chemin de code. Nuance mesurée : `pb-collection` passe toujours un objet
   d'options (même vide) → `?options=%7B%22query%22%3A%7B%7D%7D` ; l'adaptateur
   n'émet de suffixe que s'il y a filtre/query (les deux formes sont acceptées
   côté serveur, `doc`).
2. **`query` dans la déclaration.** Confirmé : sans ce champ, l'adaptateur ne
   peut pas reconstruire le topic d'une déclaration portant des options et ne
   peut pas distinguer deux déclarations de même collection/filtre. Champ
   `readonly query?: Readonly<Record<string, string>>` ajouté au type du noyau,
   purement identitaire pour lui (`queryKey` trie les clés ; aucune sémantique
   PocketBase), porté tel quel à l'adaptateur. Mesuré : deux déclarations
   `events/*` + `{expand}` et `events/*` nu donnent deux clés SDK distinctes
   (test « clé SDK — collisions » du faux et de la conformité).
3. **Lot dont les déclarations sont déjà enregistrées.** Mesuré
   (`realtime-transport-conformance.test.ts` › « resoumettre l'identique ne
   re-POST pas ») : aucun POST, `subscribe()` résout sans nouvel accusé ;
   `hasUnsentSubscriptions()` reste faux ; `PB_CONNECT` est tiré APRÈS que le
   SDK a re-soumis la map entière (source `initConnect`, rejoué par la suite).
   **Réponse honnête** : on ne peut pas affirmer un nouvel accusé par
   déclaration — il n'existe pas d'accusé par topic (03). On peut affirmer :
   l'enregistrement est inchangé, et il n'existe que pour une déclaration déjà
   acceptée (un rejet est nettoyé de la map) ; au retour de connexion la map
   vient d'être re-soumise avec succès. Le lot rend donc `accepted` avec
   `topics: []` (rien n'a été envoyé par cet appel), ce qui **ne contredit pas**
   la forme `accepted`/`rejected` par lot : le noyau ne fait que reconfirmer
   l'accusé déjà acquis. Aucun STOP nécessaire ; l'invariant (« enregistré ⇒
   déjà accepté ») est porté par le nettoyage des lots refusés.

**Piège découvert en implémentant** (`mesuré`) : l'écouteur stocké dans la map
du SDK est une **enveloppe interne**, pas le callback passé à `subscribe()` ;
`unsubscribeByTopicAndListener(topic, monCallback)` ne retire donc RIEN. Pour
une déclaration refusée (le SDK ne rend pas de handle), l'adaptateur retire la
**clé SDK exacte** (`topic?options=…`) via `unsubscribeByPrefix` — le préfixe
étant la clé complète, aucune variante voisine n'est emportée. Consigné dans
[README.md](svelte-app/src/lib/db-sync/README.md) § Realtime transport adapter.

### 05 — Une collection déclare

Symboles de [pb-collection.ts](svelte-app/src/lib/db-sync/pb-collection.ts) (`mesuré`, tout lu) :
- **Souscription** : `subscribeToCollection(subOptions?)` — site 1 ; clé interne `subId = collectionName_N` (`subCounter`) ; map `subscriptions: Map<string, SubscriptionEntry>` (`{ref, topic, queryKey, unsub, active}`) ; `subscriptionError` ; callback `onSubscriptionChange` (options de fabrique).
- **Ref** : `PbSubscriptionRef {id, collection, topic, filter?, established: Promise<boolean>}` ([pb-types.ts](svelte-app/src/lib/db-sync/pb-types.ts)) — contrat hybride ADR 0007 : synchrone sans throw, établissement observable par `established`.
- **Idempotence de scope** : `ensureSubscribed(subOptions?)` → null si le triplet `topic + filter résolu + queryKey` existe déjà ; consommateurs : `EventsStore`/`RecipesStore`/`TeamdocsStore`/`MaterielStore` (subscribe nu), `EventMaterielStore`/`EventTodosStore`/`ProductsStore`/`RecipeDataStore` (`ensureSubscribed({record, filter, query})` — scopes event-scoped). (`mesuré`)
- **Handler d'application** : `action==="delete"` → `table.delete` sous garde `generation === deliveryGeneration` ; sinon `readTombstonedIds` → `applyIfFresh(record, tombstoned, {origin, stillValid: () => entry.active && generation === deliveryGeneration})` → re-check `isTombstoned` post-écriture (tombstone intercalée) ; garde `generation` bumpée par `clearLocal`.
- **Établissement** : late-close dans le `.then` de `subscribePromise` (désabonnée pendant l'établissement → handle refermé, `settle(false)`) ; rejet → retrait de map + `classifySubscriptionError` (403 → `RealtimeAuthMismatchError` → `reportRealtimeAuthMismatch`, cf. [realtime-auth-mismatch.ts](svelte-app/src/lib/db-sync/realtime-auth-mismatch.ts)).
- **Démontage** : `unsubscribe(refOrId)` (no-op silencieux si absente), `unsubscribeAll` (`active=false` AVANT les handles), `forgetSubscriptions` (wipe sans handles), `isRegistered` (size>0), `isLive` (size>0 && `pb.realtime.isConnected`), `lastError`.

**Vivacité lue par la présence** — chaîne actuelle (`mesuré`) :
`presence.recordRealtime(live)` ← [GlobalState.svelte.ts](svelte-app/src/lib/stores/GlobalState.svelte.ts) `onStatus` (`status === "connected"`) ← `#realtimeIsLive()` de l'orchestrateur ← `realtimeLive` des participants ← `collection.isLive()`. En 05 : re-router les getters du participant de collection vers le superviseur ; le verdict global reste l'agrégat registre jusqu'au ticket 09 (sinon quatre sites encore sur l'ancien protocole dégraderaient un verdict qu'ils ne contrôlent plus).

**Livré (05)** — foyer [session-realtime.ts](svelte-app/src/lib/db-sync/session-realtime.ts) : `createSessionRealtime(client)` (fabrique de test), `getSessionRealtime()` (instance de session paresseuse sur le singleton `pb`), `declare`/`onSettled`/`reconcile`/`reset`/`diagnostics`. `pb-collection` déclare (`key = subId`, topic `${collection}/${record\|*}`, filtre résolu, query, handler inchangé) ; `isLive` lit `diagnostics()` filtré + `transport.connected` ; `lastError` lit l'erreur du diagnostic ; `established` est résolu par l'issue du lot (`onSettled`). `unsubscribeAll`/`forgetSubscriptions` ne touchent plus au transport (déclarations de session). Décisions :

1. **Foyer = `db-sync/session-realtime.ts`**, pas `pb.ts` : le noyau n'a pas d'état de module, le foyer nommé expose l'instance ET la fabrique de test sans mêler le client HTTP à la politique realtime.
2. **Réconciliation** : le déclarant appelle `session.declare` (jamais `reconcile` directement) ; le foyer réconcilie aussitôt — une ouverture de scope hors boucle de session (page event) doit partir sans attendre un resync. L'orchestrateur réconcilie aussi une fois après sa boucle `#ensureRealtime` (coalescé). Écart assumé vs la lettre de la consigne (« le déclarant ne réconcilie pas ») : sans cela, `initializeForEvent` n'armerait plus le direct avant le resync suivant (mesuré : ~40 tests de stores rouges, comportement prod régressif).
3. **Vivacité par participant** : `isLive` = socket adaptateur + toutes ses déclarations `acked`/`submitted`. Verdict global inchangé (registre) jusqu'à 09.
4. **Démontage** : `resetSessionRealtime("logout")` dans `endSession`, après le teardown des signaux et AVANT `purgeIdentity` ; les boucles `resetRealtime` existantes restent (nettoyage app-side des sites 06-08). Les livraisons tardives restent barrées par `entry.active` + la génération de collection.
5. **`architecture.test.ts`** : entrée `pb-collection.ts` retirée de `REALTIME_SITES` ; l'adaptateur émet par `#client.realtime.subscribe(...)` (`this.#client`), forme que le motif `(pb|pbClient)\.(realtime|collection(...))` ne capte pas — le ticket 11 devra étendre le motif en même temps qu'il réduira la liste.

Adaptations de filet : `pb-collection-subscribe` réécrit sur faux SDK + vrai adaptateur/superviseur ; `realtime-establishment` sur le contrat « pending/submitted vivant, refus → unacked » ; `realtime-recovery` réconcilie une fois après la déclaration ; les tests de stores qui lisaient `collection().subscribe` passent par la délégation du stub (`realtime.subscribe` → `collection().subscribe`) et vident le foyer entre cas (`resetSessionRealtime("logout")`). Suites : `src/lib/db-sync` + `src/lib/stores/__tests__` → 72 fichiers / 639 tests, 0 rouge (`/tmp/orchestrate/tests-05-broad.log`).

### 06 — `deletions` déclare

Tout lu dans [deletions-channel.ts](svelte-app/src/lib/db-sync/deletions-channel.ts) (`mesuré`) :
- **Handle + garde** : `unsubscribeRealtime` (LE handle = état « enregistrée »), `realtimeGeneration` (bump à `purgeLocal`/`resetRealtime`, late-close du handle d'établissement) — **disparaissent** avec la déclaration de session.
- **Reste inchangé** : `MAX_PURGE_ATTEMPTS = 3`, Set `processed`, Map `attempts`, `purgeTarget` (via `localTableFor(targetCollection)`), `consumeTombstone` (succès seul marque consommée ; au plafond, abandon journalisé), `drain()` (boot/revalidation, relit la table, Set de dédup), `purgeLocal` (partie données : clear processed/attempts + `collection.clearLocal()`), la fabrique injectable `createDeletionsChannel(pbClient, database)`.
- **Handler à conserver tel quel** : `action==="delete"` (cron serveur) → miroir `database.deletions.delete(record.id)` sans toucher la cible ; sinon miroir `put` AVANT purge (ADR 0008 §4) → garde génération → `consumeTombstone`.
- La sous-collection `createSyncCollection(..., {sessionCursor: true, reconcile: false})` reste pour le fetch/delta — le canal n'avait jamais utilisé son `subscribe` générique.

**Livré (06)** — [deletions-channel.ts](svelte-app/src/lib/db-sync/deletions-channel.ts) : la souscription propre devient une déclaration de session (clé `deletions`, topic `deletions/*`, handler = miroir puis purge de la cible). `unsubscribeRealtime` et `realtimeGeneration` supprimés. `realtimeActive` lit `diagnostics()` via `peekSessionRealtime()` et `realtimeLive` lit `liveFor()` ; `resetRealtime()` devient un no-op documenté (la déclaration appartient à la session). Deux gardes remplacent la génération : `declarationRegistered()` après chaque attente (un reset vide l'ensemble) et `deliveryAllowed`, fermée **synchroniquement** par `purgeLocal` (purge d'identité). `processed`/`attempts`/`drain`/branche `delete` du cron intacts. L'entrée `deletions-channel` quitte `REALTIME_SITES` (plus d'appel SDK dans le fichier).

Décision mesurée : `peekSessionRealtime()` exporté par le foyer. `syncRegistry.withCapability(k)` lit `p[k]` — donc le getter `realtimeActive` — sur chaque participant : si ce getter appelait `getSessionRealtime()`, `architecture.test.ts` armait `PB_CONNECT` sur le vrai SDK et jetait un `EventSource is not defined` non géré en jsdom (reproduit sur un worktree HEAD + ce fichier seul). Une lecture d'état du registre ne doit jamais créer la session.

Suites : `src/lib/db-sync` → 31 fichiers / 325 tests, 0 rouge (`/tmp/orchestrate/tests-06-dbsync.log`) ; ciblées deletions+architecture 26/26 (`/tmp/orchestrate/tests-06-targeted2.log`) ; `bun run check` 0/0 (`/tmp/orchestrate/check-06.log`).

### 07 — `user_*` déclare

Dans [GlobalState.svelte.ts](svelte-app/src/lib/stores/GlobalState.svelte.ts) (`mesuré`) :
- **Handle du topic** : `#setupUserRealtime(userId)` (site 4) — topic `user_${userId}`, `#userRealtimeUnsub`, `#userRealtimeGeneration`, `#closeUserRealtimeHandle` / `#teardownUserRealtime` / `#forgetUserRealtime` ; participant registre **`user-topics`** (register au constructeur : `setupRealtime` → `#setupUserRealtime`, `resetRealtime` → `#forgetUserRealtime`, getters sur le handle).
- **Les trois messages, effets exacts** : `team_joined`/`team_left` → `Promise.allSettled(syncRegistry.withCapability("resetCursorAndSync").map(p => p.resetCursorAndSync!()))` — reset des curseurs AVANT resync (le delta est aveugle au changement de grant ; le filet `reconcile()` de la lib purge/rattrape) ; `team_updated` → `eventsStore.forceRefresh()` (pas d'impact visibilité).
- **Changement d'identité** : la règle « retire le topic avant l'effacement de l'auth » est déjà l'ordre d'`endSession` (signaux → purge → transport, doc ADR 0007 §1) ; avec le superviseur : `reset("identity")` (withdraw) AVANT l'effacement `authStore` — ordre à épingler en 07.

**Livré (07)** — [GlobalState.svelte.ts](svelte-app/src/lib/stores/GlobalState.svelte.ts) : `#setupUserRealtime` déclare `{ key: user_<userId>, topic: user_<userId> }` au superviseur de session (`getSessionRealtime().declare`), les trois effets de message passent dans `#handleUserTopicEvent` inchangés. `#userRealtimeUnsub`, `#userRealtimeGeneration` et leurs fermetures supprimés ; le participant `user-topics` garde `setupRealtime`/`resetRealtime` (no-op documenté) et dérive `realtimeActive`/`realtimeLive` de `peekSessionRealtime()` (jamais de création de session). Garde de livraison : `#endingSession` ou un `userId` courant différent → message ignoré (la déclaration retirée reste la première protection). Le reset d'identité est celui livré en 05 : `endSession` appelle `resetSessionRealtime("logout")` avant `purgeIdentity`, lui-même avant `pbLogout()` — aucun second reset ajouté. Preuves : `globalstate-identity-cache` (déclaration unique à identité rétablie, retrait avant effacement de l'auth, A close → B dont une livraison tardive de `user_A` n'est pas traitée), `architecture.test` sans l'entrée GlobalState. Décision : `resetRealtime` reste un no-op (06 avait acté le motif) ; la récupération 403/09 reste propriétaire du re-jet.

### 08 — `teams/*` déclare

Dans [NativeTeamsStore.svelte.ts](svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts) (`mesuré`) :
- **Handle + participant** : participant registre **`teams`** (scope auth-scoped, sans collection déclarée) — `loadCache`/`syncInitial`/`syncRevalidate` → `#loadTeams` (full manuel + `enrichTeamFromPB` + purge fantômes), `setupRealtime` → `#setupRealtimeInternal` (site 5), `resetRealtime` (oublie handle sans l'appeler), `purgeLocal` → `destroy()`, `resetCursorAndSync` → `syncRevalidate` (pas de curseur : le full purge les absentes), getters `realtimeActive`/`realtimeLive` sur `#realtimeUnsubscribe`.
- **Rafraîchissement déclenché** : le handler SSE appelle `#loadTeams()` (refresh complet assumé — relations `members`, commentaire du code).
- **Frontière dette — ne pas toucher** (`mesuré`, backlog fiché) :
  [.scratch/tracker/backlog/26-11-03_debt_teams-singular-sync.md](.scratch/tracker/backlog/26-11-03_debt_teams-singular-sync.md)
  — ancre `NativeTeamsStore.svelte.ts :: #loadTeams, setupRealtime` ; bloque
  sur un hook `transform` du moteur (record brut → forme enrichie) ; test de
  sortie « équipe retirée côté serveur → absente après reload » ; mentionne
  la suppression de `#revalidateChain` (file FIFO locale, garant du gate
  retiré) avec le reste de la mécanique manuelle. Le ticket 08 ne migre que
  la souscription SSE.

**Livré (08)** — [NativeTeamsStore.svelte.ts](svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts) : le participant `teams` ne détient plus `#realtimeUnsubscribe` ni `#realtimeGeneration`. `setupRealtime` déclare `{ key: teams, topic: teams/* }` au superviseur de session ; le handler est le rafraîchissement complet inchangé (`#loadTeams`), derrière deux gardes — la déclaration est-elle encore au superviseur (`peekSessionRealtime()`, jamais de création de session) et l'identité capturée à la déclaration est-elle toujours celle du store. `resetRealtime` devient un no-op documenté (le reset de session retire la déclaration) ; `realtimeActive` lit `diagnostics()`, `realtimeLive` lit `supervisor.liveFor(["teams"])` ; `destroy()` ne ferme plus de handle et ne bump plus de génération SSE — sa génération d'identité et la barrière de chargement sont intactes. **Frontière tenue** : `#loadTeams`, `enrichTeamFromPB`, la purge des fantômes, `#revalidateChain`, `syncInitial`/`syncRevalidate`/`loadCache`, `resetCursorAndSync` sont inchangés. L'entrée `NativeTeamsStore :: #setupRealtimeInternal` quitte `REALTIME_SITES` (5 entrées, dont l'adaptateur compté deux fois).

Écart de filet mesuré en livrant : `globalstate-identity-cache` › « logout puis login B » émettait juste après `hydration` et rougissait sur l'arbre du ticket. Mesuré sur l'arbre : au retour d'`hydration`, la déclaration `events` est encore `declared` (le lot est soumis au tour suivant, la réconciliation n'étant volontairement pas attendue) et l'`emit` ne trouve aucun écouteur `events` branché. Mécanisme de l'écart précédent (inféré) : à HEAD, l'`await` du `subscribe` du store `teams` accordait au lot de déclarations les tours nécessaires avant l'`emit`. Adaptation : un `waitForTick(1)` avant l'`emit`, consigné en canon ([docs/svelte-app.md](docs/svelte-app.md) § Canons de vérification). Le chemin de production est inchangé ; conséquence apparentée à verser au 09 : un verdict de statut qui tombe dans ce tour lit `declared` → `realtime-unavailable`, alors que le lot est en vol.


### 09 — Orchestrateur : un seul point d'entrée

Dans [session-orchestrator.ts](svelte-app/src/lib/db-sync/session-orchestrator.ts) (1 099 l., tout lu, `mesuré`) :
- **Boucle par participant** : `#ensureRealtime(recover=true, force=false)` — `withCapability("setupRealtime").filter(p => !p.realtimeActive)` → `Promise.allSettled(p.setupRealtime())` ; mismatch (`isRealtimeAuthMismatch`) + `recover` → `#recoverRealtimeAuthMismatch(false)`. Appelée depuis `startSession` (phase realtime) et `performResync` (après phase réseau complète). Gardes : `#isSuspended`, `#isRecoveringRealtime`/`force`.
- **Heuristique « enregistrée mais non vivante »** : `#hasRegisteredDeadRealtime()` (socket haute && ∃ participant `realtimeActive && !realtimeLive`) ; filet à deux resyncs consécutifs dégradés (`#degradedRealtimeResyncs >= 2`) → récupération. **Disparaît** : le superviseur voit le 403 en outcome direct.
- **Verdict de statut** : `#realtimeIsLive()` (socket haute && every `realtimeLive`) → `onStatus("connected")` sinon `onStatus("realtime-unavailable")` ; consommé par GlobalState → `presence.recordRealtime`.
- **Protocole 403 observé** — `#recoverRealtimeAuthMismatch(observe)`, cinq étapes (`mesuré`) : 1) `resetRealtime()` de tous les participants (AVANT le wipe) ; 2) `pb.realtime.unsubscribe()` (wipe SDK, PB_CONNECT compris) ; 3) `resetRealtimeSignals()` + `#handlers.ensureRealtimeSignals()` ; 4) `#ensureRealtime(false, true)` ; 5) `observe` → `#scheduleResync({forceReconnect:false, reason:"realtime-recovery"})` — aucun statut écrit ici. **Trois registres réconciliés** : signaux (pb-realtime), collections (pb-collection), topics custom (teams/deletions/user-topics). Gardes : `#realtimeAuthRecovered` (une seule par session), `#isRecoveringRealtime`, `#recoveryGeneration`.
- **Point d'entrée qui devient `reconcile()`** : les deux appels `#ensureRealtime()` + verdict → `supervisor.reconcile()` + `supervisor.live` ; le protocole 403 → `supervisor.reset("auth-mismatch")` + `reconcile()`.
- **Tests couvrants** (`mesuré`, inventaire) : [session-orchestrator.test.ts](svelte-app/src/lib/db-sync/__tests__/session-orchestrator.test.ts) (1 691 l. — boot/login/logout/suspend/transitions), [realtime-recovery.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-recovery.test.ts) (protocole 403, faux SDK fidèle), [realtime-establishment.test.ts](svelte-app/src/lib/db-sync/__tests__/realtime-establishment.test.ts) (« en attente n'est pas morte »). Les trois restent le filet du ticket.

**Livré (09)** — [session-orchestrator.ts](svelte-app/src/lib/db-sync/session-orchestrator.ts) : la boucle de ré-armement par participant est morte (`#ensureRealtime`, `#hasRegisteredDeadRealtime`, `#degradedRealtimeResyncs`, `#isRecoveringRealtime`, `#recoveryGeneration` supprimés). Un resync fait un `syncRevalidate` puis lit le verdict du superviseur et réconcilie une fois (non attendu) ; le verdict est lu AVANT la réconciliation, pour qu'un refus persistant reste `realtime-unavailable` au resync suivant. Le `403` est observé dans l'issue du lot par le foyer (`onSessionRealtimeAuthMismatch`, branché sur `submit`), et la récupération est la séquence unique `reset("auth-mismatch")` → `reconcile()` → resync de constatation ; une seule par session, un second `403` ne programme rien. Le verdict de statut est `sessionRealtimeLive()` (socket + `supervisor.live`). La vivacité du noyau compte désormais une déclaration `declared` **pendant un lot en vol** comme en attente (piège 13), et l'adaptateur ré-arme son signal `PB_CONNECT` quand un wipe l'a emporté, reprend `onDisconnect` si `pb-realtime` le lui a repris (`#reclaimDisconnectHook`). Le câblage app enregistre `onSessionStableDisconnect` au chargement ([GlobalState.svelte.ts](svelte-app/src/lib/stores/GlobalState.svelte.ts)) — sans créer la session — et l'auditeur est attaché à la création de l'instance.

**Corrections de revue croisée (round 2)** — appliquées, tiers verts :

- **Fenêtre de livraison `deletions`** : `deliveryAllowed` seul ne suffisait pas (la session suivante le rouvre). Mesure : test « livraison en vol au changement d'identité » — `put` retenu après écriture, `purgeLocal`, reset, ré-`setupRealtime`, reprise : la cible de B était purgée avant correctif. Correctif : `purgeEpoch` capturé au départ de la livraison et comparé après chaque `await` (handler SSE et `drain`) — la garde vit côté données. Test vert.
- **Topic `user_*` de l'identité précédente** : mesuré — `AuthModal`/réauth autre compte appellent `loginWithPassword` sans `logout()`, donc sans `endSession` ; le test « changer d'identité sans logout » montrait `user_A` **et** `user_B` coexister. Correctif : `SessionRealtime.undeclare(key)` ; `#setupUserRealtime` retire les autres clés `user_*` avant de déclarer. Test vert.
- **Assertions restaurées** : `pb-collection-subscribe` exige de nouveau `submitted` ; séquence reset → resync assertée en ordre dans l'orchestrateur ; cas « resync concurrent pendant la récupération » et « endSession pendant l'armement des signaux » restaurés ; le 403-pendant-resync avance les timers et observe la passe de constatation.
- **Double réconciliation** après `reset("auth-mismatch")` supprimée (le reset du superviseur rejoue déjà).
- **`onStableDisconnect`** : désabonnement composé (module + transport), test dédié.
- **`SessionRealtime.has(key)`** consommé par `GlobalState`, `NativeTeamsStore`, `deletions-channel`.
- **Docs** : `docs/flux-session.md` §6 réécrit sur la séquence livrée ; `docs/svelte-app.md` ne cite plus `ensureRealtime` ni l'ancien protocole.

Décisions :

1. **Un seul passage d'armement subsiste** à l'ouverture de session (`#armRealtimeDeclarations`, participants déclarant `setupRealtime`, sans filtre `realtimeActive`) : c'est une création de déclarations, pas un ré-armement. Le retirer exigerait de relocaliser les déclarations chez les participants — la contraction du registre (ticket 10). Case 1 du ticket en `[!]` pour cette raison ; sans ce passage, boot/login n'abonnent plus aucun store.
2. **Verdict avant réconciliation** au resync : sinon le lot lancé par la passe marque tout `submitted` (« en attente ») et masque un refus de protocole persistant. Le verdict décrit l'état connu ; la réconciliation rejoue derrière.
3. **`onDisconnect` repris au lot suivant** : `pb-realtime` le réassigne à chaque session et le remet à `undefined` au teardown, ce qui écraserait le hook de l'adaptateur ; la reprise est bornée aux lots (pas de vol de propriété hors session).
4. **Signal ré-armé paresseusement** : au premier `submit` qui suit un wipe (l'adaptateur ne peut pas observer `pb.realtime.unsubscribe()`), pas à la fin de session — aucune souscription n'a lieu pendant `endSession`.

Laissé **inatteignable pour 11** (non supprimé ici) : `pb.realtime.unsubscribe()` d'`endSession`/`suspend`, `teardownRealtimeSignals`, le canal `setRealtimeAuthMismatchListener`/`reportRealtimeAuthMismatch` (plus consommé par l'orchestrateur ; `pb-collection` le signale encore, sans auditeur), `resetRealtimeSignals` de `pb-realtime` (plus appelé), `#realtimeIsLive` en pur relais de `sessionRealtimeLive`, `isRealtimeAuthMismatch` sans appelant, et la double propriété `PB_CONNECT`/`onDisconnect` héritée (`pb-realtime` + adaptateur, reprise au lot suivant). **Le ticket 10 a retiré** la capacité `setupRealtime`, le passage d'armement et les boucles `withCapability("resetRealtime")` (le contrat ne les porte plus).

### 10 — Registre : retrait des capacités realtime

Dans [registry.ts](svelte-app/src/lib/db-sync/registry.ts) (125 l., tout lu, `mesuré`) :
- **Les quatre capacités realtime** : `setupRealtime?()`, `resetRealtime?()`, `realtimeActive: boolean` (propriété REQUISE du contrat, portée par tout participant), `realtimeLive?: boolean`. Sémantique documentée en tête du contrat (`realtimeActive` = « rien à armer », jamais coupure réseau ; `realtimeLive` = socket haute + soumissions acceptées).
- **Requêtes** : `withCapability(k)` (filtre `p[k] !== undefined` — les getters comptent), `byScope`, `get(id)` ; singleton `syncRegistry` + `declareSyncedCollection`/`registeredCollectionNames`.
- **Implémentateurs** : 15 participants — les 12 collections, `joinLinks-cache` (`realtimeActive: false`, sans realtime — GlobalState), `teams`, `user-topics`.
- **Lecteurs** : `session-orchestrator.ts` uniquement pour le realtime (`#ensureRealtime`, `#hasRegisteredDeadRealtime`, `#realtimeIsLive`, boucles `resetRealtime` d'`endSession` et de la récupération) — après 09, plus aucun lecteur.
- **Assertions architecture sur ces capacités** ([architecture.test.ts](svelte-app/src/lib/db-sync/__tests__/architecture.test.ts), `mesuré`) : complétude (inventaire EXACT : 12 collections + `joinLinks-cache` + `teams` + `user-topics`), « `setupRealtime` exige `realtimeLive` et `resetRealtime` », « `realtimeLive` sans `setupRealtime` = anomalie ». Les deux règles meurent avec les capacités ; la complétude survive en listant les ids du registre.
- Tests unitaires : [registry.test.ts](svelte-app/src/lib/db-sync/__tests__/registry.test.ts) — stubs minimaux, getter `realtimeActive` lu dynamiquement ; à réécrire sur le contrat contracté.

**Livré (10)** — contrat contracté aux seules capacités de données
(`loadCache`, `syncInitial`, `syncRevalidate`, `purgeLocal`,
`resetCursorAndSync`) + `id`/`scope` ; `all()` ajouté au registre pour
l'introspection (la complétude passait par `withCapability("realtimeActive")`).
Les 15 participants ne déclarent plus aucune propriété realtime ; l'en-tête ne
décrit plus quatre registres et pointe vers `session-realtime.ts` /
`realtime-supervisor.ts` + ADR 0011.

**Mesure de relocalisation (avant edit)** : les participants ne déclaraient
**pas** leur portée depuis leur chemin de données — `loadCache`/`syncInitial`
ne faisaient aucun `setupRealtime`, seul le passage d'armement de
`startSession` les déclarait (les suites de session le prouvaient : elles
comptaient `setupRealtime` appelé par l'orchestrateur, pas par `loadCache`).
Relocalisation retenue : **`loadCache`** pour les portées de session
(`events`, `recipes`, `teamdocs`, `materiel`+`materiel_loan`, `teams`,
`deletions`, et `user-topics` via un `loadCache` qui déclare le topic) — c'est
la phase locale exécutée avant `startSession`, elle réussit hors ligne et
couvre boot ET login (`GlobalState.loadLocalCache`) ; les portées page
(`products`/`purchases`, `event_materiel`, `event_todos`,
`ingredients`/`categories`) continuent de déclarer depuis leur flux de page
(`initializeForEvent` / `initialize`) inchangé. `#armRealtimeDeclarations` est
supprimé ; `startSession` ne fait plus que `reconcileSessionRealtime()`.
Meilleure preuve que des assertions neuves : les suites existantes restent
vertes en comptant les déclarations au superviseur (login/hydratation,
team-join, identity-cache, stores event) — `globalstate-login-hydration`
épingle la déclaration `events/*` malgré l'échec réseau (C3).

**Conséquence mesurée du retrait de la boucle `resetRealtime`** : `endSession`
ne vidait plus les cartes app-side des participants publics (pas de
`purgeLocal`) ; leur `setupRealtime` suivant aurait vu `isRegistered() === true`
sur une déclaration déjà retirée et n'aurait rien redéclaré. Correctif dans
[pb-collection.ts](svelte-app/src/lib/db-sync/pb-collection.ts) :
`pruneStaleEntries()` aligne la carte app-side sur les déclarations de session
(`isRegistered`/`ensureSubscribed`/`subscribe`/`isLive`/`lastError`) — une
entrée dont la déclaration n'existe plus est morte. Frontière tenue : la boucle
`resetRealtime` disparaît (compilation), `pb.realtime.unsubscribe()` global,
`resetRealtimeSignals` et `realtime-auth-mismatch.ts` restent pour 11.

**Assertions** : la complétude et l'inventaire EXACT passent par
`syncRegistry.all()` ; deux règles de cohérence de données remplacent les
règles realtime — « tout participant porte au moins une capacité de données »
(un participant vide n'a plus de propriétaire) et « `syncInitial` exige
`syncRevalidate` » (session sans rattrapage intra-session). `registry.test.ts`
réécrit sur le contrat de données (dont un getter dynamique sur
`resetCursorAndSync` à la place de `realtimeActive`). Les assertions de stores
qui lisaient `realtimeActive`/`realtimeLive` lisent désormais
`peekSessionRealtime()` (`has`/`liveFor`, diagnostics filtrés par topic) ;
aucune n'a été supprimée sans équivalent.

### 11 — Clôture : anciens protocoles, invariant, ADR

Chemins morts probables après 09/10 (tous `mesuré` comme existants aujourd'hui) :
- `forgetSubscriptions` (pb-collection) — réservé au wipe ;
- `resetRealtimeSignals` (pb-realtime) — réservé au protocole 403 ;
- les deux boucles `withCapability("resetRealtime")` (fin d'`endSession`, étape 1 du protocole) ;
- les appels `pb.realtime.unsubscribe()` globaux (`endSession`, `suspend`, étape 2 du protocole) — remplacés par `reset(reason)` + withdraw du port ;
- `#hasRegisteredDeadRealtime` + `#degradedRealtimeResyncs` (heuristique) ;
- le canal listener de [realtime-auth-mismatch.ts](svelte-app/src/lib/db-sync/realtime-auth-mismatch.ts) (`setRealtimeAuthMismatchListener`/`reportRealtimeAuthMismatch`) — l'orchestrateur lira les outcomes du superviseur ; la classe `RealtimeAuthMismatchError` peut survivre au diagnostic de `lastError` (arbitrage en 11) ;
- côté pb-realtime : `hasConnectedOnce`/`reconnectListeners`/`pbConnectUnsub` migrent vers l'adaptateur (le signal PB_CONNECT devient sa propriété).

Docs à mettre à jour (pointeurs, aucun à recopier) : [docs/adr/0007-realtime-lifecycle-and-identity.md](docs/adr/0007-realtime-lifecycle-and-identity.md) (cycle de vie à amender), [docs/adr/0011-realtime-supervisor.md](docs/adr/0011-realtime-supervisor.md) (faits re-mesurés + superviseur diffusé→livré), [docs/flux-session.md](docs/flux-session.md) (§ 5 contrat de statut : source de vivacité ; § 4 déclencheurs), [docs/svelte-app.md](docs/svelte-app.md) (canons : nouvelle suite de conformité), [db-sync/README.md](svelte-app/src/lib/db-sync/README.md) (§ Sync registry, § Session orchestrator, diagramme « Realtime Subscription »), [docs/pocketbase_collections.md](docs/pocketbase_collections.md) (aucun changement de schéma attendu — vérifier seulement qu'aucun pointeur ne devient mort).

Dossier de run : `spec.md` et `supervisor.html` sont jetables par convention
tracker (l'historique git archive) ; l'entrée backlog
[26-11-03_debt_realtime-supervisor-unique.md](.scratch/tracker/backlog/26-11-03_debt_realtime-supervisor-unique.md)
se ferme (suppression) quand 11 est livré ; règle AGENTS.md : un lien `.scratch`
dans un doc durable est un bug de doc — rien de durable ne doit pointer ici.

**Livré (11)** — l'adaptateur est l'unique émetteur SDK avec l'exemption
`locks` ; `pb-realtime.ts` est supprimé.

Supprimé : `pb-realtime.ts` entier (`initRealtimeSignals`,
`teardownRealtimeSignals`, `resetRealtimeSignals`, `onRealtimeReconnect`,
`hasConnectedOnce`, `pbConnectUnsub`, le debounce `onDisconnect`) ;
`teardownRealtimeSignals` et `resetRealtimeSignals` de l'orchestrateur ;
les `pb.realtime.unsubscribe()` globaux d'`endSession`/`suspend` ;
`#realtimeIsLive` (relais de `sessionRealtimeLive`) ;
`setRealtimeAuthMismatchListener`/`reportRealtimeAuthMismatch`/
`isRealtimeAuthMismatch` (le signal est l'issue de lot) ;
`forgetSubscriptions` (pb-collection) ; les exports de `pb-sync.ts` et les
mocks de test de l'ancien module.

Préservé, et par quel test :

- **preuve positive à chaque connexion** (`up` → `presence.recordSseUp`) :
  `session-realtime-signals.test.ts` épingle l'émission `up` ;
  `realtime-presence-wiring.test.ts` épingle le **pont réel**
  (`wireRealtimePresence` → `presence.state.realtime === "up"`, serveur
  joignable) ; le reducer de présence reste couvert par `presence.test.ts`.
- **resync après reconnexion, pas à la première** :
  `session-realtime-signals.test.ts` (compteur `onSessionRealtimeReconnect`
  à 0 sur la première, 1 ensuite, re-consommé après `closeSessionRealtime`).
- **perte stable débouncée → `recordSseDown`** :
  `session-realtime-stable-disconnect.test.ts` (debounce, micro-coupure,
  débranchement propre) et `realtime-presence-wiring.test.ts` (pont →
  `presence.state.realtime === "down"`, une reconnexion le réfute).
- **fin de session sans `unsubscribe` global** :
  `session-orchestrator.test.ts` (`endSession` signaux → reset → purge,
  `pb.realtime.unsubscribe` jamais appelé ; `suspend` idempotent) ;
  `globalstate-identity-cache` (ordre signaux → purge → auth) ;
  `globalstate-tab-identity` (déclarations vidées à la suspension).
- **récupération 403** : `realtime-recovery.test.ts` inchangé sur le fond
  (aucun wipe global, une récupération par session).
- **architecture finale** : `architecture.test.ts` (deux sites
  `realtime-transport`, `locks` exempté, récepteur non nommé, noyau zéro
  import, adaptateur n'important que le noyau).

Pointeurs durables : ADR 0007 (amendement 06-11 — propriétaires, reset,
récupération, états), ADR 0011 (amendement 06-11 — design livré, faits
re-mesurés, vocabulaire vivacité), ADR 0005 (note de contraction),
`docs/flux-session.md` §5, `docs/svelte-app.md`, `docs/pocketbase_collections.md`
(aucun changement de schéma), `db-sync/README.md`.

Journal : `07293c0c` refactor(db-sync) (code + filet) ; `ce061162` docs (ADR
0007/0011, docs de session, README db-sync, backlog) ; ce run.md et la
clôture du ticket dans `docs(tracker)`.

### Revue croisée — corrections (round 2)

Findings Standards + Spec appliqués, tiers verts :

- **Wipe SDK réel** : l'adaptateur lit la map `subscriptions` du `RealtimeService` (cast gardé, comme `lastSentSubscriptions`) et détecte qu'une entrée possédée n'y est plus → ré-inscription au `submit` suivant (fin des déclarations fantômes après `pb.realtime.unsubscribe()`). Le scénario de sortie joue `sdk.wipe()` puis `reconcile()` et prouve accusé + livraison effective.
- **Inventaire** : motif élargi à tout récepteur `.realtime.subscribe(` / `.collection(...).subscribe(` ; **7 sites au HEAD** (deletions, pb-realtime, transport `#register`, transport `#armSignal`, pb-locks, GlobalState, NativeTeams) ; l'adaptateur y est classé deux fois (données + signal).
- **Retrait sans collatéral** : voie (a) retenue — lecture de la map SDK et `unsubscribeByTopicAndListener(rawTopic, wrapper)` par identité, comme le handle. Le préfixe n'est plus qu'un repli sur un faux SDK sans map ; `unsubscribeByPrefix("events")` emportait `events?options=…`.
- **Badge** : ticket 05 case scénario passée en `[!]` — le verdict global app reste au ticket 09 ; la preuve 05 est la vivacité du participant de collection.
- **Tickets** : 04 `Status: done`, critère « redémarrage » reformulé sur le démontage/retrait (aucun redémarrage dans le design).
- **Mineurs** : `established → false` sur échec de transport (auditeur d'issue appelé avec `outcome=null`) et doc `PbSubscriptionRef` corrigée ; assertions de stores restaurées (vivacité/`every` exacte) ; plus de référence de ticket dans les commentaires ; doc de paresse corrigée (le constructeur arme `PB_CONNECT`) ; notification d'auditeurs isolée par `try/catch` ; `5xx` classé refus de protocole ; règle de vivacité exposée une fois (`RealtimeSupervisor.liveFor`) et consommée par `pb-collection`.

**Reporté au 11** : le mot « vivante » banni par l'ADR 0011 revient dans commentaires/docs (arbitrage de vocabulaire à l'amendement) ; les écarts assumés du run (réconciliation au `declare`, ADR 0011 encore « différé ») doivent être reversés dans l'ADR, pas seulement ici.

## Pièges

1. **Appels multilignes** : `deletions-channel.ts` écrit `pbClient\n.collection("deletions")\n.subscribe(` — un grep ligne-à-ligne ou une regex naïve le rate (`mesuré` : 5 sites trouvés au premier essai, 6 après normalisation d'espacement). Le test d'architecture de 01 doit normaliser AVANT de matcher.
2. **Aucun faux transport ne simule le POST `/api/realtime`** : le gradient de fidélité est stub-pb (livraison, pas de cycle de vie) < establishment (2 méthodes) < recovery (map fidèle, pas de POST/EventSource/backoff). La suite 03 part du SDK réel (`Client` neuf + `beforeSend` + stub global `EventSource`), pas d'une extension des faux — étendre un faux prouverait le faux.
3. **jsdom n'a pas d'EventSource** (`inféré`) : le SDK le lit au moment d'`initConnect` (pas à l'import) → `vi.stubGlobal` suffit, mais sans stub la suite 03 explose au premier connect.
4. **Ne pas brancher la conformité sur le singleton `pb`** : son `afterSend` est déjà câblé sur `presence` (pb.ts) — un Client neuf par test, sinon la présence de prod capte les réponses de test.
5. **`unsubscribe(topic)` est un préfixe-killer** : `getSubscriptionsByTopic` matche `topic` ET `topic?options=…` — désabonner par handle par déclaration, jamais par topic nu (sinon les scopes voisins du même topic meurent ensemble).
6. **`subscribe()` ne re-POST pas sur un topic déjà en map** : compter sur la coalescence microtask du SDK + `hasUnsentSubscriptions()`, pas sur « un appel = un envoi ».
7. **Transport vs protocole** : le prototype marque `unacked` tout `rejected` (le faux renvoie `rejected{status:0}` déconnecté) ; la case 6 du ticket 02 demande « en attente n'est pas morte ». Dans le SDK réel le cas n'existe presque pas (soumission seulement après PB_CONNECT) — c'est le contrat du port qu'il faut trancher, pas le prototype copier.
8. **Ordre d'import** : [register-sync-stores.ts](svelte-app/src/lib/stores/register-sync-stores.ts) est l'ordre « configuration mesurée » (GlobalState en dernier) — « Ne pas réordonner ». Toute topologie nouvelle (superviseur importé par pb-collection ou l'orchestrateur) passe le gate `bun run check:cycles`.
9. **Arbre partagé** : deux claims WIP étrangers recouvrent `stores/**` (`action-error-seam.md`, `ticket15-ui-frontiere.md`) — re-checkpoint avant le premier edit (déjà dans le header) et staging fichier par fichier.
10. **`bun check` piège de precedence** : dans `svelte-app/`, `bun check` exécute le script local ; depuis la racine utiliser `bun run check:app` (AGENTS.md).
11. **PB_CONNECT vit dans la map SDK** : c'est une souscription comme les autres pour le transport (envoyée au serveur). Si l'adaptateur possède le signal, il garde quand même un listener `"PB_CONNECT"` dans la map — c'est lui qui empêche l'autoclose quand la map de données est vide (comportement `disconnect()` sur map vide).
12. **`onDisconnect` a un seul propriétaire** : `pb-realtime.ts :: armRealtimeSignals` l'assigne et c'est le seul émetteur du statut `"down"` (debounce 3 s → présence → StatusBar) pendant la migration. L'adaptateur ne prend la propriété **qu'à l'armement du signal stable** (`onStableDisconnect`), mémorise la valeur trouvée et la rend au dernier auditeur ; sans auditeur, il n'y touche pas. Le câblage du ticket 09 doit **s'abonner à `onStableDisconnect` AVANT de débrancher `pb-realtime`**, sinon la détection de perte SSE meurt silencieusement (chaque camp testé isolément ne le voit pas).
13. **Un `emit` juste après `hydration` court le lot de déclarations** : les `setupRealtime` ne font plus que déclarer et la réconciliation n'est pas attendue (une soumission en vol n'est pas morte) → au retour de `hydration`, la déclaration peut être encore `declared`, sans écouteur branché : l'événement se perd. Laisser un tour (`waitForTick(1)`) avant d'émettre, et vider les déclarations entre cas (`resetSessionRealtime`). Mesuré en 08 (`globalstate-identity-cache`), canonifié dans `docs/svelte-app.md`.

## Vérifications empiriques

| Probe | Commande (exacte) | Log | Verdict |
|---|---|---|---|
| Run canon baseline | `mkdir -p /tmp/orchestrate && cd svelte-app && bun run test > /tmp/orchestrate/tests-baseline.log 2>&1` | `/tmp/orchestrate/tests-baseline.log` | 161 fichiers / 1189 tests / **0 rouge** / 110,8 s / exit 0 (`grep -E "Test Files\|Tests\|Duration\|exit="` sur le log) |
| Version SDK | `cat svelte-app/node_modules/pocketbase/package.json \| head -20` | — | **0.28.1**, exports `dist/pocketbase.es.mjs` (`mesuré`) |
| Fichier du RealtimeService | `grep -n "class RealtimeService" svelte-app/node_modules/pocketbase/dist/pocketbase.es.mjs` | — | présent dans le bundle minifié ; types `dist/pocketbase.es.d.mts` (`mesuré`) |
| Inventaire des sites de souscription | commande python (normalisation d'espacement + regex récepteur), cf. § 01 | — | **6 sites**, liste en § 01, exit 0 (`mesuré`) |
| Naïve (contre-preuve) | `grep -rn "\.subscribe(" svelte-app/src --include="*.ts" --include="*.svelte" \| grep -v "__tests__\|\.test\."` | — | 14 hits bruyants (liveQuery, présence, multiligne ratée) — insuffisante (`mesuré`) |
| Mécanisme du test d'architecture | lecture [architecture.test.ts](svelte-app/src/lib/db-sync/__tests__/architecture.test.ts) | — | scan `readFileSync`+regex (précédent `emitReadObservation(`) + introspection registre via `register-sync-stores` ; pas d'AST (`mesuré`) |
| Surface du RealtimeService | lecture de `dist/pocketbase.es.mjs` (classe complète) | — | tous les symboles § 03 confirmés dans la source (`mesuré`) |
| Injection fetch | lecture de `Client.send` dans le bundle : `(options.fetch\|\|fetch)(url, options)` + replacement via `beforeSend` | — | `beforeSend` = seam propre ; EventSource = global (`mesuré`) |

## Décisions par ticket

_(recommandations d'investigation — l'orchestrateur tranche)_

- **01** : mécanisme = scan de source avec normalisation d'espacement, sur le précédent `emitReadObservation(` — pas d'AST, pas de check-cycles (autres problèmes). Livré : liste classée `REALTIME_SITES` dans [architecture.test.ts](svelte-app/src/lib/db-sync/__tests__/architecture.test.ts) (`{file, symbol, owner, reason}`, `owner` ∈ `supervisor`/`adapter`/`exempt`), scan `src/` (`.ts` + `.svelte`), contre-épreuve `liveQuery`/`presence`/multiligne, et section « Périmètre et exemptions » dans `spec.md`. **Report du périmètre au ticket 11** : `spec.md` est jetable, le test est le carrier durable ; 11 doit reverser la décision dans l'[ADR 0011](docs/adr/0011-realtime-supervisor.md) (et les docs de la lib) puis réduire la même liste aux émetteurs finaux (superviseur, adaptateur) + l'exemption `locks` — une édition, pas une réécriture. Convention de test et piège du multiligne consignés dans [docs/svelte-app.md](docs/svelte-app.md) § Canons de vérification et [db-sync/README.md](svelte-app/src/lib/db-sync/README.md) § Realtime Subscription.
- **02** : emplacement `db-sync/realtime-supervisor.ts` (plat, zéro import, assertable par la regex du test d'architecture, extraction-friendly). Sémantique transport : le port distingue refus protocole (outcome `rejected` → `unacked`) et échec transport (throw typé → déclarations RESTENT `submitted`, `lastError` renseigné) — amendement du noyau prototype, la case 6 du ticket prime sur le code du spike. **Livré** : noyau + suite + assertion de pureté ; l'arbitrage est acté dans [db-sync/README.md](svelte-app/src/lib/db-sync/README.md) § « Realtime supervisor (nucleus) » et le module porte la même sémantique en tête. `withdraw` sur ensemble vide n'est pas appelé (comportement du prototype conservé, testé).
- **03** : injection = EventSource par stub global + fetch par `beforeSend` sur un Client neuf (`new PocketBase(url, new BaseAuthStore())`), jamais le singleton `pb`. Les faits serveur restent `doc` (ADR 0011) ; leur re-confirmation runtime passe par la passe click-through finale, pas par la suite. **Livré** : suite `realtime-sdk-conformance.test.ts` (7 cas, SDK réel, harnais dans le fichier) ; faits client re-mesurés conformes à l'ADR ; nuance « 4xx au premier submit ⇒ socket fermée » consignée (pas un écart, qualification « connexion établie »). Verdict : **04 peut ouvrir**.
- **04** : désabonnement par handle par déclaration (jamais `unsubscribe(topic)` nu) ; réutiliser `resolveFilter`/`queryIdentity` ; le debounce déconnexion reste sur `pb.realtime.onDisconnect` lu par l'adaptateur (le port n'a pas ce membre). **Livré** : `realtime-transport.ts` (voie (a), clé SDK exacte pour le nettoyage d'un lot refusé, `query` opaque ajouté au noyau, `onStableDisconnect` hors port) ; harnais SDK extrait et partagé ; suites faux SDK (16) + conformité adaptateur (8). Mesures et piège de l'enveloppe d'écouteur en § 04.
- **05** : clé de déclaration = prolongement du `subId` existant (`${collectionName}_${n}` déjà unique) ; en 05 seuls les getters du participant de collection lisent le superviseur — le verdict global (`#realtimeIsLive` → presence) bascule en 09. **Livré** : foyer `session-realtime.ts` (fabrique + instance paresseuse + `declare` qui réconcilie), `pb-collection` déclarant, `isLive`/`lastError` sur les diagnostics, `reset("logout")` dans `endSession`, scénario de sortie. Écart consigné en § 05 : le foyer réconcilie sur `declare` (sinon les scopes ouverts hors session ne partent pas avant un resync).
- **06** : `processed`/`attempts`/`drain`/handler intacts ; la déclaration porte le topic fixe `deletions` avec le handler actuel ; `purgeLocal` garde sa partie données.
- **07** : clé de déclaration = `user_${userId}` — une même identité rétablie remplace la déclaration (`declare` repasse en `declared`, pas d'empilement). **Correction (revue 09)** : pour une AUTRE identité la clé est nouvelle, donc rien ne retire l'ancienne ; `#setupUserRealtime` retire désormais toute autre clé `user_*` (`SessionRealtime.undeclare`) avant de déclarer — couvre la réauth autre compte sans `logout()`. Ordre : `reset("identity")` avant l'effacement `authStore` quand `endSession` a lieu.
- **08** : déclaration du topic `teams` avec handler `#loadTeams` ; ne pas toucher à `#revalidateChain`, au fetch manuel ni à la table enrichie (dette fichée, bloque sur hook `transform`). **Livré** : clé `teams` / topic `teams/*`, `resetRealtime` no-op, getters dérivés du superviseur (`peekSessionRealtime`, jamais de création de session), double garde de livraison tardive (déclaration encore enregistrée + identité de déclaration) ; entrée `REALTIME_SITES` retirée, suite du store réécrite sur le superviseur ; l'entrée backlog est rectifiée (plus de `subscribe` app-side) sans changer son blocage ni son test de sortie.
- **09** : `reconcile()` unique en remplacement des deux `#ensureRealtime()` ; protocole 403 → `reset("auth-mismatch")` + `reconcile()` ; suppression de l'heuristique des deux resyncs ; les trois suites orchestrator/recovery/establishment restent vertes comme filet.
- **10** : réécrire les assertions architecture (les règles `setupRealtime⇒realtimeLive/resetRealtime` meurent) ; la complétude du registre passe par la liste des ids (`all()` ajouté). **Livré** : contrat contracté, déclarations relocalisées dans `loadCache`/flux de page, `#armRealtimeDeclarations` supprimé, `pruneStaleEntries` (pb-collection) pour les participants publics sans `purgeLocal` ; assertions remplacées par la cohérence de données et l'état du superviseur.
- **11** : garder `RealtimeAuthMismatchError` pour le diagnostic, retirer le canal listener (`setRealtimeAuthMismatchListener`/`reportRealtimeAuthMismatch`) devenu mort ; l'ADR 0007 est amendé (pas réécrit), l'ADR 0011 reçoit les faits re-mesurés.

## Découvertes hors ticket (différées)

- `?` **Faits serveur non re-confirmables hors ligne** : la suite de conformité n'épingle que la gestion client du SDK 0.28.1 ; les faits serveur de l'ADR 0011 (204 liste entière, `isSameAuth`, plafond 1000 topics) restent mesurés sur PB 0.37.5 alors que le runtime est 0.41.1. Conditionnel : si un écart runtime apparaît au click-through, la spec «Politique de rejeu» en dépend directement.
- **`onDisconnect` hors port** : la spec l'écarte du noyau mais le port à quatre membres n'a aucun moyen de le lire — l'adaptateur devra toucher la propriété SDK directement. Cohérent avec le design, mais à écrire noir sur blanc dans le ticket 04 (surface SDK de l'adaptateur).
- dette légère : [read-observations.ts](svelte-app/src/lib/db-sync/read-observations.ts) documente lui-même que les lectures hors `runFetch` (équipes, invitations, verrous) restent hors seam d'observation — recoupe la dette teams, indépendant de ce run.
- trivial : [stub-pb.ts](svelte-app/src/lib/stores/__tests__/harness/stub-pb.ts) s'annonce « PocketBase 0.37 / js-sdk 0.26 » — mention de version périmée (0.28.1 installé), à rafraîchir à l'occasion, pas dans ce lot.
- trivial : [pb.ts](svelte-app/src/lib/db-sync/pb.ts) porte un commentaire « For SSR (Phase 3)… » — Phase 3 abandonnée (AGENTS.md) ; nettoyage opportun en 11, non bloquant.

## Journal des commits du run

- **01** — `e081ca07` test(db-sync): classer les sites de souscription temps réel · `51d75356` docs: acter le périmètre temps réel et sa convention de test · `14bf40af` docs(tracker): close executable-perimeter ticket.
  Vérifié : `architecture.test.ts` 13/13 ; `bun run check` 0 erreur / 0 warning (204 fichiers).
- **03** — `c2821582` test(db-sync): épingler la conformité du transport temps réel SDK · `6ddefe13` docs(db-sync): consigner les faits client du transport temps réel · `52cb092d` docs(tracker): close transport conformance ticket.
  Vérifié : `realtime-sdk-conformance.test.ts` 7/7 (~0,5 s, log `/tmp/orchestrate/tests-03-conformance.log`) ; `bun run check` 0 erreur / 0 warning (204 fichiers). Verdict gate : **04 peut ouvrir**.
- **04** — `64b0acf9` feat(db-sync): porter la query dans la cible d'une déclaration temps réel · `013a2b12` refactor(db-sync): extraire le harnais SDK du transport temps réel · `1790986b` feat(db-sync): adapter le port temps réel au SDK PocketBase · `bbcd45f5` test(db-sync): prouver l'adaptateur temps réel sur un faux SDK et le SDK réel · `6802b18c` docs(db-sync): consigner les conventions de l'adaptateur temps réel · `c6a1a333` docs(tracker): clore le ticket adaptateur du port.
  Vérifié : suites ciblées 5 fichiers / 69 tests, 0 rouge (`/tmp/orchestrate/tests-04-final.log`) ; `bun run check` 0 erreur / 0 warning (204 fichiers, `/tmp/orchestrate/check-04.log`) ; `bun run check:cycles` aucun nouveau cycle (`/tmp/orchestrate/cycles-04.log`) ; `bun fmt` sur les fichiers du diff. Suite complète différée au portail.
  Correctif post-livraison (`onDisconnect` paresseux, piège 12) : `7ee6c392` fix(db-sync): ne prendre onDisconnect qu'à l'armement du signal stable · `e0a2672a` docs(db-sync): consigner la possession paresseuse de onDisconnect. Vérifié : 4 suites / 57 tests (`/tmp/orchestrate/tests-04-fix-final.log`) ; `bun run check` 0/0 (`/tmp/orchestrate/check-04-fix.log`).
- **05** — `8002bd14` feat(db-sync): foyer d'instance du superviseur temps réel de session · `d7916a7b` feat(db-sync): les collections déclarent au superviseur temps réel (tiers 2+3, indissociables : l'orchestrateur réconcilie et `endSession` retire les déclarations) · `32c80ec4` test(db-sync): prouver la sortie de marche 1 du superviseur · `f66dd69a` docs(db-sync): consigner le câblage de session temps réel.
  Vérifié : `src/lib/db-sync` + `src/lib/stores/__tests__` → 72 fichiers / 639 tests, 0 rouge (`/tmp/orchestrate/tests-05-broad.log`) ; scénario de sortie 2 fichiers / 3 tests (`/tmp/orchestrate/tests-05-final-scenario.log`) ; `bun run check` 0 erreur / 0 warning (`/tmp/orchestrate/check-05-final.log`) ; `bun run check:cycles` aucun nouveau cycle (`/tmp/orchestrate/cycles-05.log`) ; `bun fmt` sur le diff. Suite complète différée au portail.
- **05 — corrections de revue croisée** — `29749d73` fix(db-sync): détecter un wipe SDK et retirer une déclaration sans collatéral · `b8d9863b` test(db-sync): rendre l'inventaire temps réel aveugle au porteur · `e2dff75c` fix(db-sync): durcir l'issue des lots et la vivacité par déclaration · `ac04a222` docs(tracker): rectifier les critères des tickets adaptateur et collection.
  Vérifié : `src/lib/db-sync` + `src/lib/stores/__tests__` → 73 fichiers / 645 tests, 0 rouge (`/tmp/orchestrate/tests-round2-broad.log`) ; `bun run check` 0/0 (`/tmp/orchestrate/check-round2b.log`) ; `bun run check:cycles` aucun nouveau cycle (`/tmp/orchestrate/cycles-round2.log`) ; `bun fmt` sur le diff. `established` sur échec de transport couvert (`/tmp/orchestrate/tests-round2-6a.log`). Suite complète différée au portail.
- **06** — `64bbbbb7` refactor(db-sync): faire déclarer le canal deletions par la session · `8320b1d0` test(db-sync): épingler la déclaration de session du canal deletions · `06145cf1` docs(db-sync): consigner la déclaration de session du canal deletions · `755f0045` docs(tracker): close deletions-declare ticket.
  Vérifié : `src/lib/db-sync` → 31 fichiers / 325 tests, 0 rouge (`/tmp/orchestrate/tests-06-dbsync.log`) ; ciblées deletions+architecture 26/26 (`/tmp/orchestrate/tests-06-targeted2.log`) ; `bun run check` 0 erreur / 0 warning, 204 fichiers (`/tmp/orchestrate/check-06.log`) ; `bun run check:cycles` aucun nouveau cycle runtime (`/tmp/orchestrate/cycles-06.log`) ; `bun fmt` sur le diff. Suite complète différée au portail.
  Note : l'inventaire `REALTIME_SITES` est vert avec une entrée de moins ; le commit `refactor` seul ne l'est pas (l'entrée ne part qu'avec le test qui la décrit), la paire code+test a été vérifiée ensemble.
- **07** — `478b0855` refactor(stores): faire déclarer le topic utilisateur par la session · `9f0b19a3` docs(db-sync): consigner la déclaration de session du topic utilisateur · `c77835d1` docs(tracker): close user-topic-declare ticket.
  Vérifié : suites ciblées (identity-cache, team-join-resync, login-hydration, tab-identity, architecture, session-orchestrator) → 6 fichiers / 111 tests, 0 rouge (`/tmp/orchestrate/tests-07-targeted.log`) ; identity-cache en verbose 12/12 (`/tmp/orchestrate/tests-07-identity-verbose.log`) ; `bun run check` 0 erreur / 0 warning, 204 fichiers (`/tmp/orchestrate/tests-07-check.log`) ; `bun run check:cycles` aucun nouveau cycle runtime, 4 tolérés (`/tmp/orchestrate/tests-07-cycles.log`) ; `bun fmt` sur le diff. Suite complète différée au portail.
  Note : code + inventaire architecture + adaptation du test partent ensemble (le test du handle mort n'a plus de sens et l'entrée Architecture tombe avec le `subscribe`) ; chaque commit est vert isolément.
- **08** — `4da56eed` refactor(stores): faire déclarer le topic teams par la session · `8f890e8f` docs(db-sync): consigner la déclaration de session du topic teams · `3ac1df5e` docs(svelte-app): consigner le délai du lot de déclarations en test · `64a15f70` docs(tracker): close teams-declare ticket.
  Vérifié : suites ciblées (native-teams-store-realtime + architecture) 18/18 (`/tmp/orchestrate/tests-08-targeted.log`) ; zone `src/lib/stores/__tests__` + `src/lib/db-sync/__tests__` → 73 fichiers / 650 tests, 0 rouge (`/tmp/orchestrate/tests-08-zone2.log`) ; `bun run check` 0 erreur / 0 warning, 204 fichiers (`/tmp/orchestrate/check-08.log`) ; `bun run check:cycles` aucun nouveau cycle runtime, 4 tolérés (`/tmp/orchestrate/cycles-08.log`) ; `bun fmt` sur le diff. Suite complète différée au portail.
  Note : `globalstate-identity-cache` adapté d'un tour (`waitForTick(1)`) — chronologie du lot de déclarations, pas régression (détail en § 08 et canon docs/svelte-app.md).
- **09** — `9f0e84e4` feat(db-sync): réparer le signal de connexion et la vivacité en vol du superviseur · `6f0f5126` feat(db-sync): un seul point d'entrée de réarmement temps réel dans l'orchestrateur · `dfcaa8ed` docs(db-sync): consigner le point d'entrée realtime unique · `3f18f779` docs(tracker): close realtime orchestrator ticket.
  Vérifié : **portail** 167 fichiers / 1259 tests, 0 rouge (`/tmp/orchestrate/tests-portal-09.log`) ; `bun run check` 0 erreur / 0 warning, 204 fichiers (`/tmp/orchestrate/check-09.log`) ; `bun run check:cycles` aucun nouveau cycle runtime, 4 tolérés (`/tmp/orchestrate/cycles-09.log`) ; `bun fmt` sur le diff. (Le log intermédiaire `tests-09e.log` portait 1 rouge — une attente de test corrigée avant la fin du ticket ; il ne sert pas de verdict.)
  Écart : l'armement de session reste un passage par participant (case 1 du ticket en `[!]`), la relocalisation des déclarations appartient à 10.
- **09 — corrections de revue croisée** — `f135b176` feat(db-sync): exposer has/undeclare et composer le désabonnement de déconnexion stable · `8284c951` fix(db-sync): épingler l'époque d'identité des livraisons deletions · `91f38411` fix(stores): retirer le topic user_ de l'identité précédente au changement de compte · `065f8d69` refactor(db-sync): supprimer la double réconciliation de la récupération 403 · `a68da2cc` test(db-sync): restaurer l'assertion submitted d'une déclaration en vol · `361ebf64` docs(session): aligner le protocole 403 et le topic utilisateur sur le code livré.
  Vérifié : suite ciblée round 2 → 10 fichiers / 156 tests, 0 rouge (`/tmp/orchestrate/tests-09r2-targeted.log`) ; zone `src/lib/db-sync` + `src/lib/stores/__tests__` → 74 fichiers / 661 tests, 0 rouge (`/tmp/orchestrate/tests-09r2-final.log`) ; `bun run check` 0 erreur / 0 warning, 204 fichiers (`/tmp/orchestrate/check-09r2.log`) ; `bun run check:cycles` aucun nouveau cycle runtime, 4 tolérés (`/tmp/orchestrate/cycles-09r2.log`) ; `bun fmt` sur le diff. Suite complète différée au portail.
- **10** — `619d5b31` refactor(db-sync): retirer les capacités temps réel du registre · `bf33b755` docs(db-sync): consigner le registre contracté aux capacités de données · docs(tracker): close registry-contraction ticket.
  Vérifié : zone `src/lib/db-sync` + `src/lib/stores/__tests__` + `src/__tests__` → 76 fichiers / 666 tests, 0 rouge (`/tmp/orchestrate/tests-10-zone3.log`) ; `bun run check` 0 erreur / 0 warning, 204 fichiers (`/tmp/orchestrate/check-10c.log`) ; `bun run check:cycles` aucun nouveau cycle runtime, 4 tolérés (`/tmp/orchestrate/cycles-10.log`) ; `bun fmt` sur le diff. Suite complète différée au portail.
- **11** — `07293c0c` refactor(db-sync): supprimer le protocole realtime historique au profit du superviseur · `ce061162` docs: acter le superviseur temps réel livré · `57e6eef8` docs(tracker): close realtime closure ticket · `21ad0b16` docs(svelte-app): aligner les canons.
  Vérifié : zone `src/lib/db-sync` + `src/lib/stores/__tests__` + `src/lib/router/__tests__/guards.test.ts` → 75 fichiers / 665 tests, 0 rouge (`/tmp/orchestrate/tests-11-final.log`) ; `bun run check` 0 erreur / 0 warning ; `bun run check:cycles` 4 tolérés ; `bun fmt` sur le diff.
- **Revue finale (12)** — correctifs des findings Standards + Spec : socket recyclée à `reset("auth-mismatch")` (`recycleSocket`, test faux SDK rouge→vert + conformité SDK réel), exports `setupRealtime` sans appelant supprimés, scénario de sortie renforcé (statut + un écouteur par topic + un seul `put`), ADR 0007 §1/§2/§3/§8 et Conséquences réécrits sur le design livré, ancrage des symboles du test d'architecture, pont de présence testé (`realtime-presence-wiring`), identité de cible DRY (`declarationTargetIdentity`), docs alignées.
  Vérifié : zone `src/lib/db-sync` + `src/lib/stores/__tests__` + guards → 77 fichiers / 672 tests, 0 rouge (`/tmp/orchestrate/tests-12-zone2.log`) ; `bun run check` 0/0 ; `bun run check:cycles` 4 tolérés ; `bun fmt` sur le diff.

**Supersession de symboles** : les points du journal 09 qui nomment `#reclaimDisconnectHook`, `onSessionStableDisconnect`, `teardownRealtimeSignals`, `resetRealtimeSignals` ou l'armement `pb-realtime` décrivent un état supprimé par 11 (adaptateur propriétaire unique, `onSessionRealtimeStatus`, `open/closeSessionRealtime`).
