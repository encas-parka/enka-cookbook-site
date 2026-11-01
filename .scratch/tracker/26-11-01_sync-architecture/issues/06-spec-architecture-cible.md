# Rédiger le spec d'architecture cible

Type: task
Status: resolved
Blocked by: 03, 04, 05

## Question

Rédiger le spec de l'architecture cible qui intégrera les décisions des trois grillings —
l'acte final de la carte, dont la résolution produit la destination (spec + décisions
verrouillées + backlog d'exécution séquencé, prêt pour `/to-tickets`).

Contenu attendu (faits de l'audit du 01-11, chaque point autoporteur) :
1. **Bordure lib db-sync** : 0 import vers `$lib/stores|services|routes` ; inversion du
   couplage `pb-realtime → StatusBarStore` (l.29) en callbacks `onStatus`/`onReconnect` ;
   `aw-db` (schéma EnkaDB, tables métier) injecté côté app ; constants internes à la lib ;
   canalisation des 5 imports directs routes→barrel via les services.
2. **Registre SyncManager** : chaque store déclare ses capabilités (`loadCache`,
   `syncInitial`, `syncRevalidate`, `setupRealtime`, `purgeLocal`, `resetCursorAndSync`,
   scope) une fois ; les 5 listes codées en dur disparaissent (boot `App.svelte` ~L41,
   hydratation `GlobalState` ~L220, resync `main.ts` ~L105, purge identité ~L421, topics
   custom) — la classe de bug C2 (« liste oubliée ») devient structurellement impossible ;
   test d'architecture de complétude (tout `createSyncCollection` instancié doit être
   enregistré).
3. **Orchestrateur de session unifié** : boot et login par le même chemin (asymétrie
   actuelle : setupRealtime exécuté après échec de sync au boot, sauté au login — terrain
   de C3) ; mécanisme `ensureRealtime` idempotent au resync (décision technique de
   l'agent — SDK 0.28 : pas de retry tant qu'aucune connexion n'a abouti) ; sémantique
   StatusBar corrigée.
4. **Doc d'authoring** : checklist « ajouter un store » (5 inscriptions → 1), sémantique
   des deletes issue du grilling — **checklist tombstone « ajouter une collection »** (hook
   `deletions` : transporteurs `users`/`teams`/`event`/`publicData` à remplir, clause de
   règle à vérifier ; section `deletions` dans `docs/pocketbase_collections.md` ; ADR
   sémantique des suppressions) — demande explicite de l'auteur, règles de scope de
   curseur, merge strategies ;
   **règle « édition concurrente → lignes, pas JSON array »** (grilling concurrence) ;
   ADR 0005 (registre + orchestrateur unifié).
5. **Bascule todos** : activation de `event_todos` (store dans le registre, bascule UI,
   one-shot `events.todos` JSON → lignes sans dual-write, gel puis drop du champ JSON,
   script import Appwrite → PB étendu ; event_todos ajouté aux grants dynamiques
   `sessionCursor`/`resetCursorAndSync` et aux hooks tombstones ; aligner ses règles sur
   les autres enfants d'event — clause créateur manquante, asymétrie des migrations) —
   décision du grilling concurrence, gate click-through requalifiée « repasse finale ».
6. **Séquence d'exécution** : C2 immédiat (syncRevalidate scoppé event_materiel + entrée
   dans le resync) → registre/orchestrateur (véhicule de C3) → C4 → C1 (primitive
   `reconcile` lib-internal : filet diff exhaustif + purge fenêtre `epochFilter`,
   exclusions produits virtuels — décision grilling suppressions) → bascule todos →
   C6 (restant : merge strategies contributors/meals) → imports routes→services ;
   généralisation du join-in-flight (C5, pattern RecipesStore) au passage.

## Answer

Résolu le 01-11. Livrables :

**1. Spec écrit** : [`.scratch/tracker/26-11-01_sync-architecture/spec.md`](../spec.md) —
14 sections autoportantes, ancres vérifiées sur l'arbre au 01-11. Couvre les 6 points
attendus : frontière lib (§3, inversion `pb-realtime` en callbacks, `EnkaDB` déménage
app-side, 5 imports UI → services), registre SyncManager (§4, interface `SyncParticipant`
+ test d'architecture de complétude), orchestrateur de session unifié (§5, boot=login,
`ensureRealtime` idempotent, §6 contrat StatusBar), doc d'authoring (§11, les deux
checklists + règle « édition concurrente → lignes, pas JSON »), bascule `event_todos`
(§9), séquence d'exécution E1-E7 avec critères d'acceptance (§13).

**2. Micro-décisions techniques tranchées par l'agent** (mandat du ticket) :
- Registre dans la lib (`db-sync/registry.ts`), self-registration idempotente des
  singletons ; orchestrateur dans la lib (`db-sync/session-orchestrator.ts`), phase
  locale login (point de coupe navigation) reste dans `GlobalState` — c'est de l'UX.
- Tests d'architecture **vitest dédiés, pas de règle lint** (pas d'eslint au repo) :
  un test scanne les imports de la lib, un test garantit complétude registre.
- SyncMeta injectée via options de `createSyncCollection` (transactions via `table.db`) ;
  `pb` reste dans la lib (constants internes).
- `event_todos` : **pas de `sessionCursor`** — tranche le point laissé ouvert par le
  grilling (§9.1) : grant `eventId.*` comme les autres enfants d'event, curseur aligné
  par scope ; pas de `resetCursorAndSync` non plus (le join d'équipe n'élargit pas
  event_todos au-delà de la visibilité de l'event).
- Contrat statut résolu (fog) : écrivains uniques par état, `expired` ajouté, PB_CONNECT
  ne pose pas `connected` (le resync tranche) — corrigé « connected affiché SSE mort ».
- `ensureRealtime` : re-invocation de `setupRealtime` pour tout participant
  `realtimeActive === false` au resync (le SDK 0.28 ne réessaie pas une souscription
  initiale restée sans connexion).
- One-shots E4 explicites : hard-delete des rows `materiel.deleted = true` et
  `recipes.status = "deleted"` avant la mort des chemins soft.

**3. Constats d'audit enrichis en route** (intégrés au spec §1.1) : `RecipeDataStore`
a un `syncRevalidate` appelé par personne (6e liste fantôme) ; `materiel_loan` absent
du reset `team_joined` (`GlobalState.svelte.ts:357-361`) alors que sa collection porte
`sessionCursor` — trou ADR 0001 avéré, corrigé structurellement par le registre.

**4. ADRs écrits** (demande des tickets 03 §6 et 06 item 4 — « au moment du spec ») :
- [`docs/adr/0005-sync-registry-session-orchestrator.md`](../../../../docs/adr/0005-sync-registry-session-orchestrator.md)
- [`docs/adr/0006-delete-semantics-tombstones.md`](../../../../docs/adr/0006-delete-semantics-tombstones.md)

**5. Fog entièrement gradué dans le spec** (la section « Not yet specified » de la
carte est vide) : plan de migration des stores + devenir des tests épinglés (§12),
contrat callbacks + statut « session expirée » (§6), forme du test de frontière (§12,
vitest), devenir des guards `#revalidating` (§5.4, join-in-flight généralisé).
Aucune nouvelle découverte hors destination — rien vers le backlog différé.

**Destination atteinte** : spec + décisions verrouillées + backlog séquencé E1-E7.
Prochaine étape : exécution hors carte, `/to-tickets` sur les phases (E1 d'abord).
