# Tester la SPA — canons de vérification

Scope: comment vérifier `svelte-app/` — quel check voit quoi, harnais de test,
tests d'architecture, attente, sélecteurs, pièges de montage. Lire avant
d'écrire ou de modifier un test, et avant de lancer un gate.
Maintenance: mettre à jour quand un harnais, un gate ou un piège mesuré change.

## Quel check voit quoi

- `bun run check` (depuis `svelte-app/`) = `svelte-check-native` 2.0.0
  `--incremental` puis `tsc -p tsconfig.node.json` : a11y, runes, compile,
  CSS et **erreurs de type des `.svelte`** — vérifié par sonde (erreur de
  type dans le `<script>` et dans le template vues aux mêmes positions que
  l'ancien `svelte-check`). Avec `typescript` 7.1.2, le natif tourne en
  **mode TypeScript 7.1 (content mappers)** : il substitue son propre mapper
  à l'entrée `contentMappers` de `tsconfig.app.json`
  (`@sveltejs/ts-content-mapper`, `include: ["src/**/*"]`). Mode Svelte 5
  seulement ; `--experimental-ts7` est retiré, le mode se choisit sur la
  version de `typescript` ; `@typescript/native-preview` (7.0 dev) n'est
  plus utilisé. `--incremental` est obligatoire tant que `tsconfig.app.json`
  déclare `composite: true` : sans lui, l'overlay échoue sur « Composite
  projects may not disable incremental compilation » et masque tous les
  diagnostics.
- **`bun run check` racine** = `bun check -b --runExternalCode
  svelte-app/tsconfig.json` (checker natif de Bun sur `typescript` 7.1.2) :
  il lit désormais aussi les `.svelte` par le content mapper, en plus des
  `.ts` (vérifié par sonde : une erreur de type dans un `.svelte` rougit).
  Deux exigences liées à `contentMappers` : `--runExternalCode` (sans lui,
  TS18068) et `@sveltejs/ts-content-mapper` installé (sinon TS18075) —
  c'est le seul outil qui charge ce paquet, `svelte-check-native` utilise le
  sien. L'entrée porte `include: ["src/**/*"]` : sans ce filtre, Bun/`tsc`
  mappe aussi les `.svelte` de `node_modules` et remonte un TS2345 dans
  `@lucide/svelte/dist/Icon.svelte`.
- Plus de `check-legacy` : `svelte-check` a été retiré des devDependencies,
  le natif est le seul audit de type des `.svelte`.
- **Warnings du compilateur Svelte** : `check` ne les voit pas tous — le
  compilateur embarqué de `svelte-check-native` 2.0.0 (aligné svelte-check
  4.8.1) reste en retrait du `svelte` 5.62 installé. Les dépréciations
  émises par `svelte` (`class:`/`{@const}`/`use:` en 5.62) n'apparaissent
  qu'au build et au serveur dev (`vite-plugin-svelte`). Oracle d'une
  migration de dépréciation : compter les warnings de `bun run build`
  (`https://svelte.dev/e/<code>` dans la sortie), cible 0.
- `bun run test` = vitest. `bun run check:cycles` (racine) pour les cycles
  d'import.
- **Coût d'exécution** : `test.pool: "threads"` (défaut Vitest 5 = `forks`) —
  le gain vient du démarrage des workers, pas d'un partage de modules.
  `isolate: false` est rejeté malgré le gain de temps : il laisse fuiter les
  mocks de module (`vi.restoreAllMocks()` ne les restaure pas) et les
  singletons — de nombreux fichiers rouges. Un module
  natif en test imposerait le retour à `forks`.

## Quand lancer quelle suite

La complète est longue, et son coût croît avec le nombre de fichiers de
test : l'exécution des tests n'en représente qu'une petite part, le coût
fixe par fichier domine (import/transform, environnement happy-dom,
registre neuf par fichier sous isolation). Mesure comparative du 10-12
(2758 tests) : la phase environnement passe de ~19 % (jsdom) à ~10 %
(happy-dom), mais import+transform restent ~75 % dans les deux cas — le
gain wall-clock constaté est de l'ordre de 15 % sur la complète, pas un
facteur 2. Le choix se fait donc au **rayon d'impact**.
Commandes depuis `svelte-app/`.

| Changement | Commande |
| --- | --- |
| Itération sur un fichier | `bun run test -- <fichier>` |
| Tests seuls modifiés | les fichiers modifiés |
| Code de production — zone isolée **ou primitive partagée** (stores, `db-sync`, services) | `test:related -- <fichiers prod modifiés>` + `bun run check:app` (le graphe inclut les mocks : mesuré, 18 fichiers dérivés sur `TeamdocsStore`) |
| Migrations / hooks PocketBase (hors graphe d'imports : `related` rend zéro, exit 0) | les suites de cohérence schéma (motif `schema`) + la suite du hook concerné |
| Harnais `stub-pb`/`setup.ts`, config vitest, dépendances (dépendances implicites de toute la suite) | **complète avant le commit** |
| Pré-push, click-through signé, déploiement | complète **proposée** à l'utilisateur et jouée sur son accord — l'agent ne détermine pas seul qu'une session est « finie » |

`test:related` reste large quand le module est très importé : c'est une
borne haute, pas un échec. `related` **vide** sur un changement de code de
production dans une zone testée est une alerte (fichier hors graphe ?
consommation dynamique ?), pas un feu vert : appliquer le fallback de la
zone. `vitest --changed` (sans argument) cible le diff non indexé quand git
est disponible.

**Ordre d'exécution** : quand la complète est le déclencheur retenu
(harnais/config/dépendances, ou atterrissage accepté par l'utilisateur),
elle se joue directement — son périmètre inclut les suites ciblées et le
résultat de `related`, les relancer avant est du temps perdu. `related`
sert en itération, quand la complète n'est pas retenue. `check:app` reste
toujours requis : la suite ne type pas les `.svelte`.

## Harnais

- `resolve.conditions: ["browser"]` dans `vitest.config.ts` **obligatoire**
  (réactivité Svelte 5 en test) ; `@vitest-environment happy-dom` par docblock
  (les fichiers sans docblock restent en environnement `node`).
- **Faux SDK PocketBase** : `src/lib/stores/__tests__/harness/stub-pb.ts` —
  dates `YYYY-MM-DD HH:mm:ss.SSSZ`, évaluation lexicale du delta. Son contrat
  est épinglé par `harness/stub-pb.test.ts` :
  - lot transactionnel dont l'échec d'une sous-requête n'en committe aucune
    (`failNextBatch({ at })` / `failBatchAt(collection, index)`, enveloppe
    `Batch transaction failed.`) ;
  - conflit d'id client non absorbé ;
  - relations et index uniques opt-in (`defineRelations` / `defineUniqueIndexes`
    — les références faibles en texte restent libres) ;
  - filtres d'abonnement évalués à l'`emit` par l'évaluateur lexical des listes ;
  - `getFullList` pilotable (`deferFetch(collection)` le retient jusqu'à
    `release()`, `fetchCalls(collection)` journalise chaque départ avec son
    filtre).
  - Limites (réseau, cycle de vie SSE/`pb.realtime`, règles API,
    `fields`/`expand`) listées en tête du stub ; l'instance est atteignable
    depuis tout test via `currentFakePb()`.
- **Harnais de rejeu des migrations** :
  `svelte-app/src/lib/db-sync/__tests__/harness/migrations-harness.ts`
  (`applyMigrations` en `node:vm` : `FakeCollection`, `FakeFields`,
  `RawField`/`Field` factices, `migrate(up, down)`) — à importer par tout test
  de cohérence schéma (`team_pages`, `team_contact_requests`, champs publics
  `events`, `mailings`) pour que les quatre suites rejouent les mêmes
  migrations sur la même surface d'API PB.
- **Sondes PocketBase réelles** (hors Vitest, instance jetable) : le harnais
  `scripts_dev/probe-borrower-harness.ts` (`createBorrowerProbe`) copie
  `pb_data`/`pb_migrations`/`pb_hooks`, démarre sur un port dédié (18099 par
  défaut), expose comptes de rôles, équipe et matériels de référence, fixtures
  (`createUser`, `createTeam`, `createMateriel`, `createBorrowerLine`,
  `createBorrowerSettings`, `createLoan`), `extraHooks` (p. ex. pour prouver
  un rollback) et `stop()` ; un script par zone (`probe-borrower-access`,
  `-settings`, `-join-space`, `-space-catalogue`, `-loans`, `-loan-event-link`,
  `-admin`, `-mails`) plus les sondes de projection
  `probe-event-materiel-projection` et `probe-event-cascades-projection`.
  Patron pour ce que les tests jsdom ne prouvent pas : règles API et hooks
  d'une instance réelle, transactions, SSE et courses.
- **Stubs d'environnement**
  (`src/lib/stores/__tests__/harness/setup.ts`) : `matchMedia`,
  `scrollIntoView`, `IntersectionObserver` (sv-router), `getAnimations` —
  Svelte l'appelle pour `animate:flip` dès qu'une liste à clés est réordonnée
  ou raccourcie — et `Element.prototype.animate`, appelé par `transition:`
  (ex. `fade` au montage d'une page). Ils sont installés **inconditionnellement** :
  happy-dom implémente ces APIs partiellement, et une installation « si absent »
  laisserait ces implémentations décider à la place des stubs (matchMedia réel
  → `isDesktop` de GlobalState inversé partout ; WAAPI réel → outros calées
  sur ses timers au lieu de la microtâche). Piège : Svelte 5 assigne
  `animation.onfinish` (jamais `.finished`) et ne retire le nœud qu'au
  déclenchement par l'UA ; le stub déclenche donc `onfinish` en microtâche
  suivante — les outros s'achèvent après `flushSync` + `waitForTick(2)`, et
  aucune animation n'est mesurable dans l'environnement simulé. Même fichier :
  `confirm`/`alert`/`prompt` absents de happy-dom (sans eux,
  `vi.spyOn(window, "confirm")` échoue), et raccord `:checked` — le moteur de
  sélecteurs de happy-dom ne fait pas correspondre `:checked` à une
  `<option selected>` alors que Svelte 5 relit un `<select>` lié via
  `querySelector(':checked')` à chaque `change` : le setup intercepte ce seul
  cas sur `HTMLSelectElement`.
- **Stub toast partagé** : `vi.mock("$lib/services/toast.service.svelte", …)`
  avec la factory `mockToastService()` de `$lib/test/toast-stub` (import
  dynamique — hoisting) ; mêmes instances via `toastStub` pour les assertions,
  `toastStub.reset()` en `beforeEach`, `track` transparent. Le stub est mocké
  module-wise : tout composant qui l'importe en dépendance transitique
  (ex. `write-guard` → `allowWrite`) est couvert par le même mock.
- **Fabrique `eventsStore`** : `stores/__tests__/harness/mock-events-store.ts`
  (`mockEventsStoreModule`) retourne un **objet neuf** — les overrides sont
  copiés à l'évaluation du factory, pas partagés. Un test qui mute des scalaires
  hoisted entre deux cas (`count`, `syncFailed`…) doit fusionner les méthodes de
  contrat dans l'objet vivant
  (`Object.assign(hoisted, mockEventsStoreModule().eventsStore)`) : la copie
  figerait ces scalaires à leur valeur d'import (mesuré sur
  `ExternalEventsCard`, 2 rouges). Les overrides non-contrat restent les mêmes
  instances ; `getEventById` et `canUserEditEvent` sont enveloppés dans un
  nouveau `vi.fn` (les appels restent enregistrés sur la fonction passée, mais
  l'identité de l'instance exportée change). Si l'objet hoisted porte déjà une
  méthode de contrat, la passer à la fabrique ou la réassigner sélectivement :
  `Object.assign` l'écraserait.

## Horloge murale et fixtures datées

Un test dont le contrat confronte une date de fixture à « maintenant » (plage
par défaut `DateRangeStore`, manquants d'une plage passée, prêt actif vs à
venir, disponibilité sur période, retour du jour) n'est déterministe que si
l'horloge est fixée. **Cause mesurée** : des fixtures calées sur une date fixe
qui devient la date d'exécution (ou sa voisine sous un décalage de fuseau) —
`DateRangeStore` pose alors une borne horodatée, les manquants disparaissent
et un prêt « futur » devient actif ; le rouge apparaît un jour donné puis
disparaît ou se déplace.

- **Règle** : figer le temps ou choisir des dates de fixture hors de la fenêtre
  du jour. Helper partagé :
  `src/lib/stores/__tests__/harness/fixture-clock.ts` (`useFixtureClock` dans
  `beforeEach`, `vi.useRealTimers()` dans `afterEach`). Il n'appelle que
  `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime(FIXTURE_NOW)` :
  timers réels, `requestAnimationFrame` et IndexedDB continuent de fonctionner
  (les attentes par condition ne gèlent pas). Son instant par défaut est
  postérieur aux mutations des fixtures (`T0`/`T1`) et aux prêts déjà commencés,
  avec plusieurs jours de marge avant les dates de service/emprunt : un prêt
  daté `2026-12-19` reste « à venir » dans tous les fuseaux.
- **Vérification** : rejouer les fichiers concernés sous trois fuseaux qui
  décalent la date locale — `TZ=UTC`, `TZ=Pacific/Kiritimati` (locale +1) et
  `TZ=Pacific/Pago_Pago` (locale −1). Un test encore accroché à l'horloge
  murale rougit sous l'un d'eux.

## Tests d'architecture et de conformité

- **Périmètre temps réel** — `db-sync/__tests__/architecture.test.ts`
  (describe « périmètre des souscriptions temps réel ») énumère les sites
  `realtime.subscribe(` et `collection(...).subscribe(` de `src/` — **quel que
  soit le récepteur** (`pb`, `this.#client`, une variable) — et rougit sur tout
  site absent de la liste classée.
  - Le scan normalise les blancs avant de matcher : les appels multilignes
    (`pbClient\n.collection(...)\n.subscribe(`) échappent à un grep
    ligne-à-ligne (piège mesuré).
  - Inventaire final : deux sites de `realtime-transport.ts` (`#register`,
    `#armSignal`) plus l'exemption `locks`.
  - Chaque site est **ancré sur son symbole** (définition trouvée dans la
    source, appel de souscription dans une fenêtre de contexte) : un site
    déplacé hors de son symbole rougit.
  - `liveQuery` et `presence` sont exclus par la forme du récepteur, avec
    contre-épreuve dans la suite ; une assertion séparée épingle
    l'extractibilité (noyau sans import, adaptateur n'important que le noyau).
- **Registre de sync** — le même fichier n'importe QUE le module d'amorçage et
  affirme l'**égalité** du registre avec l'inventaire attendu : 13 collections
  plus 2 participants hors collection (`joinLinks-cache`, `user-topics`). Une
  `createSyncCollection` sans participant rougit, un store absent de
  `register-sync-stores.ts` aussi.
- **Signaux de session temps réel** —
  `stores/__tests__/session-realtime-signals.test.ts` épingle la projection
  `onSessionRealtimeStatus` (`up` à chaque `PB_CONNECT`, `down` débouncé, `null`
  à la fermeture) et `onSessionRealtimeReconnect` (reconnexions après la
  première, re-consommées par `closeSessionRealtime`), sur le faux
  `RealtimeService` partagé.
- **Conformité temps réel (SDK client, sans serveur)** —
  `db-sync/__tests__/realtime-sdk-conformance.test.ts` part du `RealtimeService`
  **réel** (SDK 0.28.1) : `Client` neuf (jamais le singleton `pb`, dont
  l'`afterSend` est câblé sur la présence), `EventSource` de test par
  `vi.stubGlobal`, faux `fetch` injecté par `beforeSend` (le POST
  `/api/realtime` n'accepte pas d'option `fetch`). Une requête hors
  `POST /api/realtime` fait échouer le harnais bruyamment. Fake timers
  (`vi.useFakeTimers`) : le backoff de reconnexion se pilote par
  `advanceTimersByTime(200)`, aucun test n'attend un vrai timer ; les attentes
  async passent par `vi.waitFor`. Coût : faible, quelques cas.
  - Épingle la gestion client : un seul `EventSource` ; corps
    `{clientId, subscriptions}` et suffixe `?options=` ; `204` couvre la liste
    entière ; `4xx` sur connexion établie sans déconnexion ; reconnexion = map
    entière ; listener d'un `subscribe` rejeté conservé ; issue de lot =
    `lastSentSubscriptions` + promesses.
  - Les faits **serveur** (204 pour la liste, `isSameAuth`, filtres, plafonds)
    restent ceux de l'ADR 0011 mesurés sur PB 0.37.5 ; la passe click-through à
    deux navigateurs du 06-11, jouée sur le runtime 0.41.1, n'a montré aucun
    écart — la re-mesure formelle reste due à la prochaine montée de version.
- **Modules `pb_hooks/lib` testés depuis Vitest** : le test importe le module
  réel (modèle `materiel-delete-guard.test.ts`), mais un `require()` relatif
  entre deux modules de `lib/` échoue sous Vitest — le projet est
  `type: module`, Node traite le `.js` requis comme ESM (`module is not defined
  in ES module scope`). Garder chaque module autonome (dupliquer un helper pur,
  ex. `escapeHtml` dans `review-digest.js`) ou n'en charger qu'un ; le
  `require()` reste valable dans le JSVM.
- **Cycles d'import** : `bun run check:cycles` (racine) ou
  `bun scripts/check-cycles.ts` dans `svelte-app/`. Lit les imports des
  `.svelte` via `svelte/compiler` — ce que `madge` et `dpdm` ne savent pas
  faire —, exclut les `import()` dynamiques (les compter fabrique une SCC
  fantôme de 135 fichiers : `routes.ts` charge ses pages en lazy) et classe
  `type-only` ce qui est effacé à la compilation. Seuls les cycles **runtime**
  absents de `scripts/cycles-baseline.json` font échouer la commande. La
  baseline se relit, chaque entrée porte sa justification ; une entrée devenue
  inutile est signalée (jamais supprimée d'office). Fixtures de
  non-régression : `bun run test:cycles`.

## Attendre dans un test

- Une propagation positive (update optimiste + liveQuery + bridge) s'attend par
  **condition (polling)**, jamais par un nombre de ticks figé :
  `waitForCondition` (`harness/wait-for-condition.ts`). Tests composants :
  passer `flushSync` en 4ᵉ argument ; tests store : l'appel direct suffit.
- La condition peut être **asynchrone** (lecture Dexie). Elle vise l'état que
  l'opération testée consomme elle-même, pas un état voisin — mesuré :
  `deleteLoan` lit `getLoanById().eventId`, attendre la seule projection
  laissait le prêt local non propagé et les projections survivaient.
- Une assertion d'absence (« rien ne doit arriver ») garde un budget de
  `waitForTick` borné et commenté. Un tour de souscription realtime avant
  `emit` est le seul autre usage légitime. `waitForTick` ne sert **jamais** à
  attendre une propagation positive.
- **Déclarations realtime en test** : elles naissent du chemin de données des
  participants (`loadCache` au boot/login, `setupRealtime`/`subscribe` à
  l'ouverture d'une portée page) ; l'orchestrateur réconcilie sans attendre le
  POST (une soumission en vol n'est pas morte, ADR 0011). Un test qui simule une
  livraison SSE juste après `hydration` doit donc laisser un tour au lot
  (`await waitForTick(1)`) avant d'`emit` — sinon l'écouteur n'est pas encore
  branché et l'événement se perd. Entre deux cas, vider les déclarations
  (`resetSessionRealtime("logout")`) : le foyer de session vit au module.

## Tests composants

Requis pour tout composant porteur d'un contrat de données — écriture déclenchée
depuis l'UI, affichage d'état dérivé **à conséquence**, validation dirty/save ;
pas pour la présentation pure.

- **Outils** : `mountSvelte` (`src/lib/test/mount-svelte.ts`, zéro dépendance) +
  `@testing-library/user-event` ; `window.matchMedia` est stubé au harness setup
  (requis par `svelte/reactivity/window`).
- **Gate de valeur** — trois questions avant d'écrire : quel bug concret le test
  empêche ; contrat de données/comportement ou présentation ; survivrait-il à un
  refactor sans changement de comportement. Le critère qui départage est la
  **falsifiabilité par notre code** : une modification plausible chez nous doit
  pouvoir faire rougir le test ; un changement de wording, de classe ou de
  version de framework ne compte pas comme un bug. Politique complète (quoi
  asserter, attributs natifs, couches) : skill globale `test-policy`, chargée en
  ouverture de toute session qui écrit ou modifie un test. Un libellé, un placeholder, un
  tooltip ou une classe CSS décorative ne sont pas des contrats : un seul test
  de page si le produit en fait un contrat explicite, jamais une assertion
  dupliquée par composant. Les tests existants se classent garder / réécrire /
  fusionner / supprimer ; une assertion de copie ne doit pas rougir la suite
  pour un changement de wording.
- **Périmètre et alternatives** — la couche reste limitée aux contrats de
  données : couvrir tous les composants coûte cher à maintenir et donne une
  fausse confiance (l'environnement simulé ne rend ni CSS ni layout). Le click-through manuel
  garde la cohérence visuelle, les décisions produit et un parcours condensé par
  lot. Un E2E navigateur (Playwright) couvrirait les parcours, au prix de
  binaires, de flakiness et de CI : à réévaluer seulement si la passe manuelle
  redevient le goulot. La garde d'intégration sur les règles API PocketBase est
  **différée, pas rejetée** — à construire en calquant `scripts_dev/migrate.ts`
  quand les règles évoluent (multi-rôles, partages) ou après un incident
  règle/coercition.
- **Modèles à copier** (les exemples propagent la politique plus sûrement que
  les interdits) : [edit-lock.test.ts](../svelte-app/src/lib/locks/__tests__/edit-lock.test.ts)
  (machine à états sur journal d'effets observable),
  [loan-lifecycle.test.ts](../svelte-app/src/lib/utils/__tests__/loan-lifecycle.test.ts)
  et [recipe-estimates.test.ts](../svelte-app/src/lib/recipes/__tests__/recipe-estimates.test.ts)
  (calculs purs, fixtures tabulaires),
  [architecture.test.ts](../svelte-app/src/lib/db-sync/__tests__/architecture.test.ts)
  (invariant scanné dans la production). Garde mécanique :
  `python3 ~/.agents/skills/test-policy/scripts/audit_test_assertions.py --root svelte-app/src --allowlist svelte-app/scripts/test-audit-allowlist.txt`
  (zéro motif hors exceptions justifiées dans l'allowlist).
- **Sélecteurs** : trouver par le rôle, un `aria-label`, un titre sémantique
  (`role="heading"`), un marqueur stable (`data-section` sur `Fieldset`,
  `data-value` sur `CheckboxBadge`, `data-action`, `data-sort`,
  `data-facet`/`data-value` sur les badges de filtre, `data-count`/`data-subtitle`
  sur un compteur) ou un libellé issu de la configuration
  (`getMaterielTypeConfig().label`). La clé métier brute (`electronic`,
  `to_check`) est préférée au libellé quand les deux existent ; le libellé ne
  sert qu'à asserter le contenu rendu. Jamais par une classe CSS, un
  placeholder, un `title`/tooltip ou un libellé recopié.
  - Une copie d'action (« Enregistrer ») reste un localisateur d'accessibilité
    tolérable, jamais une assertion ; un composant porteur d'un contrat de
    données expose le marqueur stable minimal plutôt qu'une structure de classes.
  - Un `aria-label` ne remplace pas le nom accessible d'un bouton qui porte une
    valeur visible (compteur) : viser alors un `data-*`. Un marqueur ciblé doit
    rester unique dans l'état testé ; sinon le scoper ou lui donner un `data-*`
    distinct.

## Pièges mesurés

- **Spy sur `Storage.prototype` inefficace sous happy-dom** : les méthodes sont
  liées par instance dès le premier accès, un spy sur le prototype n'intercepte
  rien (échec silencieux — la valeur est réellement écrite). Spyler
  `window.localStorage` / `window.sessionStorage` (mesuré 10-12, fichiers
  `safe-storage.test.ts` et `intent-key.test.ts`).
- **Un seul événement délégué par montage** sur un composant qui réassigne une
  prop `$bindable` → un scénario d'interaction par montage, état initial via
  props. Quand l'état est possédé par la page (filtres de page), plusieurs clics
  dans un même montage restent fiables — le piège ne vise que le composant qui
  réassigne lui-même la prop.
- **Un clic qui change l'état planifie le re-rendu** : `flushSync()` après le
  clic (ou attente par condition) avant toute lecture du DOM ; `setInputValue`
  ne flush que sa propre saisie. La cohérence visuelle reste à la passe
  click-through (l'environnement simulé ne fait pas de layout).
- **Pages à précondition de mount** : une page qui exige l'entité au mount et
  navigue sinon (« introuvable ») ne se monte pas sur un store froid — en test,
  chauffer le store avant `mountSvelte` (seed → `initialize()` → attente de
  l'entité dans le cache par `waitForCondition`), en mimant l'état réel où
  l'orchestrateur a déjà initialisé le store. Mesuré sur `EventDocumentEditPage`
  (lot gate document, 08-11) : `initialize()` résout avant l'émission liveQuery
  du bridge (« Sync terminé : 0 documents »), la lecture unique au mount rate
  l'entité alors déjà en Dexie.
- **Layout de route** : un montage d'`EventLayout` doit fournir `route.pathname`
  au mock de `$lib/router` (en plus de `params.id`) — `EventTabs` y lit l'onglet
  actif ; la sous-page peut rester un snippet inerte quand le contrat testé vit
  dans le layout (décision RSVP du bandeau, par exemple).
- **Assertions textuelles vs inputs** : une valeur dans un `<input>` lié n'existe
  pas dans `textContent` — attendre un marqueur agnostique du mode rendu
  (`.tabs`, une notice) plutôt que le titre/contenu quand la page peut s'ouvrir
  en édition. TipTap (`MarkdownEditorAdvanced`) monte correctement en happy-dom : ne
  pas le mocker préventivement.
- **Pièges de page** : en mobile, `LeftPanel` ne rend les filtres que dans son
  `Drawer` et seulement quand celui-ci est ouvert (le contenu reste dans la
  cible montée, sans portail) — monter la session en desktop pour que la
  sidebar soit dans le DOM sans ouvrir le drawer (sinon les requêtes DOM sur
  les filtres échouent) ; `EventEditPage` arme son édition à la première frappe
  sale — le focus n'arme rien, le bail suit le brouillon ; après la saisie,
  attendre le bail (`locks` / acquisition) ou `data-editing="true"` avant
  d'asserter le mode édition.
- **Remontée `$bindable`** : `mount()` n'écrit pas en retour les réassignations
  `$bindable` sur l'objet props brut. Passer un proxy `$state` — helper
  `bindableProps` (`$lib/test/bindable-props.svelte.ts`) — et y mettre TOUTES les
  props : étaler le proxy dans un littéral (`{...holder}`) recopie les valeurs
  dans un objet brut et rompt la remontée. (Le patron MaterielFilters n'y est pas
  soumis : il mute une propriété d'un objet imbriqué partagé.)
  - Fait mesuré (sonde lot 5) : une réassignation **imbriquée**
    (`recipe.astuces = [...]`) se lit sur le proxy, pas sur l'objet brut passé en
    fixture → asserter `holder.recipe.…`, jamais la variable fixture. Et un bind
    sur un objet brut ne re-rend pas (les compteurs de caractères restent
    figés) : le holder est aussi requis pour tout état dérivé affiché.
- **Plancher Vitest >= 5.1.0** : en 5.0.5, un `console.log` en vol au teardown
  d'un worker (`rpc.onUserConsoleLog` non résolue) devenait une unhandled
  rejection `EnvironmentTeardownError` et faisait sortir la suite en exit 1
  malgré 2003 tests verts (baseline 19-11). Correctif upstream #11619 « Don't
  fail on console log pending at teardown » : le dispatch de log ignore
  désormais précisément cette erreur de fermeture. Le `[pb]` de `db-sync/pb.ts`
  et tout log de composant peuvent déclencher la course ; ne pas la traiter
  par `dangerouslyIgnoreUnhandledErrors` (masquerait les vraies erreurs).
- **Corps de test synchrone qui dépasse le budget sous charge** : `withTimeout`
  rejette un corps purement synchrone dès que `now() - startTime >= timeout` au
  retour — un montage de composant + recherche catalogue coûte 1,2–2,5 s en
  isolé et dépasse les 5 s en suite complète (pool `threads`), sans aucune
  attente implicite à corriger. Correctif de référence : budget par fichier
  `vi.setConfig({ testTimeout: 12_000 })`, borné et commenté avec les mesures
  (`AddMaterielNeedsModal.test.ts`, `EventMaterielPage.journey.test.ts`,
  `QuickAddCatalogModal.test.ts`, 12-2026) — pas un changement de config
  global.

- **Sondes PocketBase — rate-limit local de `/api/batch`** : les réglages
  `_params.settings.rateLimits` de l'instance de sonde plafonnent `/api/batch`
  à 3 requêtes / 1 s (429 au-delà) ; espacer les appels batch d'environ 1,1 s
  dans les sondes (`scripts_dev/probe-*.ts`).
- **Sonde cascades — date PocketBase** : `events.dateEnd` relu en sonde a la
  forme `YYYY-MM-DD 00:00:00.000Z` ; `parseValidDay` l'analyse pour classer un
  événement passé. Un `event-loan-reduce` rejoué avec une cible retirée à 0
  n'est plus dans `materiels` et retombe sur le refus `materiel_inconnu`
  (comportement inchangé).
- **Simulation du hook projection dans les tests client** :
  `AddMaterielNeedsModal.test.ts` rejoue le hook serveur avec la lib réelle
  `pocketbase/pb_hooks/lib/event-materiel-projection.js` sur le transport
  factice (création/update/delete de prêt appliqués + emit realtime), sans
  modifier `harness/stub-pb.ts`.

## Modales

- **Helper** : `$lib/test/__tests__/modal-harness.ts` — `openModal` (monte
  `isOpen: true`, vérifie le `[role="dialog"]` rendu en place, pas de portal),
  `expectModalClosed`, `pressEscape` (window keydown, canal réel de
  ModalContainer), `confirmModalClose`/`cancelModalClose` (sous-dialogue de
  garde). Contrat : la garde `hasUnsavedChanges` ne s'arme que sur Échap — les
  boutons du contenu appellent le handler du composant ; viser les boutons,
  jamais `document.body`.
- **Confirm natif** (suppressions, `UnsavedChangesGuard`/`PermissionsManager`/
  `ProductModalState`) : `vi.spyOn(window, "confirm").mockReturnValue(true)`
  posé dans le test, restauré par `vi.restoreAllMocks()` ; `ConfirmModal`, elle,
  est une modale Svelte pilotable par boutons — pas de spy.

## Prouver « zéro écriture »

`vi.spyOn(fakePb, "collection")` posé mid-test pour capter les updates émis
(pattern `rejectEventMaterielWrites` / `trackMaterielUpdates` des tests store
materiel). Le stub ne journalise pas les mutations `collection()` ; les routes
custom `pb.send` sont journalisées dans `sendCalls` (contrat :
`harness/stub-pb.test.ts`).
