# 11: Lecture — cache-first et verdict d'initialisation

Type: task

**What to build:** au démarrage, le contenu déjà synchronisé s'affiche avant et sans le réseau. Une page événement dont le chargement échoue ne reste pas vide : elle dit si elle a du cache, et propose de réessayer sans navigation.

**Blocked by:** 10 — Fetch : équipes fantômes et suppressions publiques.

**Status:** done

**Surfaces :** stores (session et événement), pages d'événement.

- [x] Boot hors ligne avec cache : les données s'affichent, sans attendre le réseau, pour les stores de session et les stores d'événement. (`MaterielStore.loadCache` ouvre le pont ; `ProductsStore.initialize` ouvre le liveQuery avant le fetch ; `stores-session-fullsync.test.ts` § cache-first prouve zéro `getFullList` avant le rendu et le cache conservé après une passe en échec)
- [x] L'observation du cache démarre après la purge d'identité et avant tout réseau ; elle n'est plus relancée à chaque resync. (`#startObservation` idempotent, appelé depuis `loadCache`, retiré de `#runRevalidation`)
- [x] Une initialisation d'événement renvoie un verdict `ready` / `stale` / `failed` ; le périmètre n'est marqué comme initialisé que pour `ready` et `stale`. (`InitVerdict` dans `stores/init-verdict.ts` ; verdict rendu par `EventMaterielStore`, `EventTodosStore` et `ProductsStore` ; marquage par `createScopedInit` ; tests des trois états dans `EventTodosStore.test.ts`, `event-materiel-store-resync.test.ts`, `products-store-init-verdict.test.ts`)
- [x] `failed` affiche une action « Réessayer » sans re-marquer le périmètre ; le retour du réseau rétablit sans navigation. (`RetryNotice` + `createScopedInit.retry` ; `store.retry(eventId)` par store ; `EventTodosPage.init-failure.test.ts` monte la vraie page : un seul essai, clic → contenu rendu)
- [x] Une erreur d'initialisation ne produit ni boucle d'effet ni page définitivement vide. (barrage `doneFor`/`failedFor`/`inFlightFor` du helper ; test `scoped-init.test.ts` — un seul appel d'init après 20 ticks, retry explicite)
