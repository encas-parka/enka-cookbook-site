# 09: Orchestrateur de session unifié + contrat statut (contract)

Type: refactor
Status: ready-for-agent
Blocked by: 08

**Ce que ce ticket livre** : boot et login suivent **le même chemin**
d'orchestration piloté par le registre ; les 11 listes codées en dur sont
supprimées ; le realtime manquant se ré-arme au resync ; le statut serveur a
des écrivains uniques. Fini la classe de bug « liste oubliée » (une
collection non enregistrée fait rougir le test d'architecture du ticket 08).

**Détail** (spec §5 + §6 + §12) :

- `db-sync/session-orchestrator.ts` : `startSession(identity)` = le même
  code pour boot et login — `initRealtimeSignals` → `syncInitial` de tous
  les participants hors event-scopés → `setupRealtime` de **tous, succès ou
  échec** de la phase réseau (symétrie C3 : le chemin retenu est celui du
  boot, cf. asymétrie actuelle `App.svelte:61-71` vs
  `GlobalState.svelte.ts:261-289`) → extensions. Retourne l'issue réseau
  (consommée par le toast existant). `isStale: () => boolean` en paramètre
  (discard d'une session remplacée, sans connaître l'identité). La phase
  locale du login (purge + `loadCache`, point de coupe navigation) **reste
  dans `GlobalState`** — c'est de l'UX.
- `resync(reason)` : mécanique `main.ts` conservée (debounce 500 ms, seuils
  30 s / 5 min / bfcache), itère `withCapability("syncRevalidate")` —
  RecipeDataStore rejoint le resync (aujourd'hui orphelin,
  `RecipeDataStore.svelte.ts:298`), les event-scopés no-op hors scope actif.
- `ensureRealtime` : après la phase delta, `setupRealtime()` rappelé pour
  tout participant `realtimeActive === false` (le SDK 0.28 ne réessaie pas
  une souscription initiale restée sans connexion).
- `purgeIdentity` : `withCapability("purgeLocal")`.
- **Join-in-flight généralisé** (C5) : le pattern `#revalidatePromise` de
  RecipesStore (`RecipesStore.svelte.ts:165-175`) remplace les booléens
  `#revalidating` des 6 autres stores (correction run 07-15 : un 6ᵉ,
  `NativeTeamsStore`, découvert par l'investigation).
- **Inversion pb-realtime** : plus d'import `$lib/stores` — callbacks
  `onStatus` / `onReconnect` (`pb-realtime.ts:29` couplage supprimé) ;
  contrat des écrivains (spec §6) : `disconnected` (signaux SSE), `connected`
  (orchestrateur, resync complet ET SSE haut — corrige « connecté affiché
  SSE mort », `main.ts:131`), `unreachable` (orchestrateur), `null`
  (teardown). Le type `expired` arrive au ticket 10.
- **Suppression des listes** : `App.svelte`, `GlobalState`, `main.ts` ne
  citent plus aucun store nommément ; le reset `team_joined` passe par
  `withCapability("resetCursorAndSync")` — correction run 07-15 : il ne
  **gagne** pas materiel_loan, il le **pinne au registre** (déjà couvert
  depuis `01b5f6fa` : `MaterielStore.resetCursorAndSync` reset les deux
  curseurs ; le « trou ADR 0001 » du spec §1.1 était une erreur de descente
  d'appel — la liste cite des méthodes de stores, pas des collections).
- **Tests épinglés migrés** : `globalstate-login-hydration.test.ts` re-cible
  le contrat `startSession` (coupe navigation avant phase réseau, issue
  exposée, join-in-flight) ; `globalstate-team-join-resync.test.ts` épinglé
  sur le reset incluant materiel_loan.
- **Doc** : checklist « ajouter un store » dans `docs/svelte-app.md`
  § Pattern store (une déclaration au registre au lieu de cinq
  inscriptions). ADR 0005 déjà écrit — rien à faire, lien de référence.

**Critères d'acceptance :**

- [x] 0 liste nommée de stores de sync dans `App.svelte` + `GlobalState` +
      `main.ts` ; toute nouvelle collection sans participant rougit le test
      d'architecture (égalité stricte avec l'inventaire attendu, importé du
      seul module d'amorçage `stores/register-sync-stores.ts`). Les imports
      nommés restants sont des usages domaine, pas des listes d'orchestration :
      `productsStore.error` (affichage App), `nativeTeamsStore.userTeams`,
      `eventsStore.forceRefresh` du `team_left` (mécanisme conservé, spec §14).
- [ ] Boot authentifié / boot visiteur / login / logout / resync /
      purge : click-through à périmètre constant — passe humaine,
      `clickthrough.md` § Ticket 09 (items 1-5)
- [ ] Login hors-ligne puis retour réseau → SSE réabli (ensureRealtime),
      données rattrapées — mécanisme épinglé par
      `session-orchestrator.test.ts` (« ensureRealtime ne ré-arme que
      realtimeActive === false »), preuve live à la passe humaine
      (`clickthrough.md` § Ticket 09, item 6)
- [x] `team_joined` → cursors events + teamdocs + materiels **+ materiel_loans**
      réinitialisés (test épinglé : `globalstate-team-join-resync.test.ts`,
      4 tests verts dont le pin registre `["events", "materiel",
      "materiel_loan", "teamdocs"]`)
- [x] Un resync réussi avec SSE mort n'affiche plus « connecté »
      (`session-orchestrator.test.ts` : « resync complet + SSE bas → jamais
      "connected" »)
- [x] `bun run check` + suite complète verts, une fois — canon 09 :
      **109 fichiers / 734 tests, exit 0**
      (`/tmp/opencode/tests-09-orchestrateur.log`)
- [ ] Click-through deux navigateurs des flux touchés (boot, login, logout,
      team join) — `clickthrough.md` § Ticket 09 (item 7)
