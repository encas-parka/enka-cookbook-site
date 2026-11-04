# 13: Lecture — canaux d'erreur et bannière de fraîcheur

Type: task

**What to build:** une panne de transport ne remplace jamais le contenu. Chaque information a un seul canal : la barre de statut pour la connectivité, une bannière discrète pour la fraîcheur, un toast pour une action, une alerte de page pour un contenu non rendable, un écran fatal pour le boot. Le message technique n'atteint jamais l'utilisateur.

**Blocked by:** 11 — Lecture : cache-first et verdict d'initialisation.

**Status:** done

**Surfaces :** stores (état d'erreur), pages, application racine, barre de statut et bannière, helper de messages.

- [x] Une erreur de transport ne remplace jamais le contenu ; le cache reste affiché. (les `#runRevalidation` des neuf stores ne réécrivent plus `#error` en échec ; les huit pages et les cartes du dashboard ne branchent plus sur l'erreur ; les pages distinguent « vide vérifié » de « non chargé » via `syncFailed`/`retry` ; `stores-error-channels.test.ts`, `stores-session-fullsync.test.ts`, `DocumentListPage.init-failure.test.ts`, `EventDocumentsPage.init-failure.test.ts` et `App-error-channels.test.ts`)
- [x] L'état d'erreur d'un store est effacé au début de chaque passe et au succès ; une erreur collante disparaît sans rechargement. (`#error = null` en tête et en succès dans `EventsStore`, `RecipesStore`, `ProductsStore`, `RecipeDataStore`, `MaterielStore`, `NativeTeamsStore`, `TeamdocsStore`, `EventMaterielStore`, `EventTodosStore` ; `stores-error-channels.test.ts`, `recipe-data-store-realtime.test.ts`)
- [x] Une erreur d'un store de page ne s'affiche pas sur les autres pages ; l'erreur globale authentifiée disparaît (seul le boot fatal garde un écran d'erreur). (`displayError` supprimé ; `App.svelte` ne garde que `initError` → écran `ERROR` ; `App-error-channels.test.ts` double un `productsStore.error` et prouve qu'il n'atteint pas le DOM ; alertes de page limitées aux erreurs locales non rendables)
- [x] Une information = un canal ; l'état connecté reste silencieux ; aucun toast pour une erreur de synchronisation. (`connected` silencieux depuis le ticket 05 ; aucun store ne toaste un échec de revalidation ; `stores-error-channels.test.ts` § aucun toast ; le toast de boot/login reste le retour de l'action, documenté dans `docs/flux-session.md` §1)
- [x] La bannière de fraîcheur n'apparaît que si les données sont réellement périmées, affiche « Dernière synchro : HH:MM », et disparaît dès qu'une passe réussit. (`SessionOrchestrator.#recordPass` → `onSyncPass` ; `SyncFreshnessStore` n'ouvre la bannière qu'après une passe `incomplete` et un horodatage existant ; `refused`/`forbidden` n'écrivent pas la fraîcheur ; `SyncFreshnessBanner.test.ts`, `session-orchestrator.test.ts` § fraîcheur)
- [x] « Something went wrong. » n'atteint jamais l'utilisateur ; les messages sont adaptés à la nature de l'échec (réseau, permission, introuvable, serveur, session). (`describeSyncError` mappe 0/réseau, 401, 403, 404, 400, 5xx et inconnu ; le boot fatal utilise `describeBootError`, message de démarrage sans mention du cache et avec une action de rechargement ; tests dédiés `sync-error-messages.test.ts` et `App-error-channels.test.ts` ; les erreurs d'action relèvent des messages métier D4)
- [x] Hors ligne : lecture, navigation, recherche et filtres restent possibles ; les écritures sont désactivées avec un message explicite. (`utils/write-guard.svelte.ts` : `isOnline`/`allowWrite`, un seul message « Connexion requise pour enregistrer » ; appliqué aux formulaires et boutons d'action, jamais importé par `pb-collection` ; `write-guard.test.ts`, `CreateCategoryModal.test.ts`, `EventTodoModal.test.ts` § hors ligne)
- [x] Les composants porteurs d'un contrat d'affichage sont couverts par des tests de composants. (`SyncFreshnessBanner`, `App` (canaux), `stores-error-channels`, `EventTodoModal`, `CreateCategoryModal`, `RetryNotice` du ticket 11) — suite complète 141 fichiers / 972 tests verts (`/tmp/orchestrate/tests-13-full-final.log`)
