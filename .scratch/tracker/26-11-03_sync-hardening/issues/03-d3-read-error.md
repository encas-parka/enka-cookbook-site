# 03: D3 — Lecture, initialisation, erreur, offline

Type: grilling
Status: resolved
Findings: F4, F5, F14, F15
Domain: D3
Spec: spec.md (produit, à produire après les grillings)
Blocked by: 01, 02

## Question

> Après D1/D2 (consomme la taxonomie de statut et la classification d'erreur).

## Findings couverts

- **F4** — le cache n'est pas exposé hors ligne pour `MaterielStore` et les produits
  d'event.
- **F5** — l'écriture optimiste n'est pas visible (bridge sur `updated`).
- **F14** — l'échec d'initialisation d'une page event n'est pas retenté.
- **F15** — l'état d'erreur est collant, global et bloque le rendu.
- **CT 09.5b** — `Something went wrong.`, recettes et dashboard absents, alerte persistante.
- **CT 07** — en interface avec D1 pour le badge.

## Contexte à charger

| Source | Pourquoi |
|---|---|
| Audit § F4, F5, F14, F15 + addenda | Constat et ancres |
| Click-through § 09.5b | Le geste observé et l'attente utilisateur |
| `App.svelte` :: `displayError` | Erreur globale |
| `RecipesListPage`, `DocumentListPage`, `EventDocumentsPage` | Branches d'erreur qui remplacent le contenu |
| `RecipesStore`, `EventsStore`, `ProductsStore`, `RecipeDataStore` | Effacement (ou non) de `#error` |
| `MaterielStore` / `ProductsStore` | Observation Dexie après fetch |
| `aw-bridge.ts` | Comparaison `updated` |
| `pb-collection.ts` :: `update`, `createBatch.send` | Écritures optimistes |
| `ErrorAlert`, `StatusBar`, `docs/ui-conventions.md` | Affichage |
| SDK `ClientResponseError` | `Something went wrong.` = status 0 |
| ADR 0004 | Tests composants si un contrat UI change |

## Décisions à trancher

| # | Question | Options à exposer |
|---|---|---|
| 1 | Cache-first | observation au loadCache / au constructeur / au début d'initialize ; indépendance vis-à-vis du réseau |
| 2 | Init event | rejet / verdict / no-op silencieux (actuel) ; marquage de l'id ; retry |
| 3 | Optimisme | contenu/hash / toujours `map.set` / champ local de révision / ne pas promettre l'optimisme |
| 4 | Erreurs | globales (actuel) / scopées page / StatusBar seule / hybride ; effacement au succès |
| 5 | Politique offline | contenu + bannière stale / écran vide / erreur bloquante ; ce qui reste possible |
| 6 | Statut vs bannière vs toast | un seul canal par information ; éviter les doublons |
| 7 | `displayError` | supprimer / limiter à l'erreur fatale de boot / déplacer dans les pages |
| 8 | Message « Something went wrong. » | traduction générique / message par type d'échec / jamais affiché |

## Ancres et greps

- `App.svelte` :: `displayError`
- `RecipesListPage` / `DocumentListPage` / `EventDocumentsPage` :: branche `error`
- `RecipesStore` :: `#fetchAndMerge`, `loadCache`
- `EventsStore` :: `#runRevalidation`
- `ProductsStore` :: `#runRevalidation`, `initialize`, `#startDataSubscription`
- `RecipeDataStore` :: `#runRevalidation`
- `MaterielStore` :: `loadCache`, `#startObservation`, `#runRevalidation`
- `EventMaterielStore` / `EventTodosStore` :: `initializeForEvent`
- `aw-bridge.ts` :: `bridgeToMap`
- Greps : `displayError|#error|startObservation|startDataSubscription|existing.updated`
- Tests : `stores-session-fullsync`, `event-materiel-store-resync`, `pb-sync-fullchain`,
  `products-store-reactivity`, tests composants ADR 0004

## Preuves à prescrire

1. **Boot hors ligne avec cache** : Dexie seedé, `syncInitial` qui rejette ; les stores
   exposent les données et la page les rend.
2. **Erreur collante** : un fetch échoue, puis réussit ; l'erreur disparaît et le contenu
   revient sans reload.
3. **Erreur globale** : une erreur de `ProductsStore` ne s'affiche pas sur le dashboard.
4. **Optimisme** : `table.update` local sans bump `updated` → la map réactive change.
5. **Init event** : un premier `initialize` en échec laisse l'effet retenter ; un succès
   ultérieur marque l'id.
6. **P3 + recettes** : HTTP debout, SSE mort ; le catalogue reste affiché depuis Dexie,
   avec une bannière stale, pas une alerte bloquante.

## Dépendances

- D1 pour le statut et le badge.
- D2 pour la classification des erreurs de fetch et la sémantique de lecture.
- Peut être grillé en parallèle de D4 si les décisions D1/D2 sont disponibles.

## Questions ouvertes pour l'utilisateur

- En mode hors ligne, quelles actions reste-t-il ? Lecture et navigation seulement, ou
  écritures optimistes avec file (hors périmètre actuel) ?
- Une bannière permanente « données du cache, dernière synchro à HH:MM » est-elle
  acceptable, ou préfère-t-on un badge discret dans la StatusBar ?
- Le message « Something went wrong. » doit-il être traduit génériquement ou spécialisé
  par type d'échec (réseau, permission, serveur) ?

## Answer

> Décisions actées le 03-11-2026. Les questions ouvertes sont tranchées ci-dessous.

### Q1 — Cache-first : quand brancher l'observation Dexie (F4)

- **Stores de session** (`MaterielStore`, autres stores à observation tardive) :
  l'observation démarre dans `loadCache()`, **après la purge d'identité** et **avant
  tout réseau**.
- **Stores event-scoped** (`ProductsStore`, `EventMaterielStore`, `EventTodosStore`) :
  l'observation démarre au **début** de `initialize()` / `initializeForEvent()`, dès que
  le scope est posé, avant les `initialFetch`.
- `#startObservation` devient idempotent et est **retiré** de `#runRevalidation`.
- Pas de bridge au constructeur : il serait vivant avant la purge au boot (fenêtre
  d'identité) et inutile pour un visiteur.

**Preuve** : boot hors ligne, cache seedé, `syncInitial` qui rejette → le store expose
les données et la page les rend.

### Q2 — Contrat d'initialisation d'une page event (F14)

`initializeForEvent(eventId)` (et `ProductsStore.initialize`) :

1. pose le scope et démarre l'observation (Q1) ;
2. exécute le réseau derrière et retourne un verdict :
   - `ready` — cache + réseau OK ;
   - `stale` — cache affiché, réseau en échec ;
   - `failed` — pas de cache **et** réseau en échec.
3. expose `retry(eventId)` (`syncRevalidate(forceFull)`).

La page marque `initialisedFor` dès que le scope est posé (`ready` ou `stale`) pour ne
pas rejouer l'effet en boucle ; `failed` affiche une action « Réessayer » sans re-marquer.
Le resync de l'orchestrateur (`online`, visibilité) reste le retry automatique.

**Preuves** : premier accès hors ligne sans cache → `failed` + bouton ; avec cache →
`stale` + contenu ; réseau rétabli → `ready` sans navigation.

### Q3 — Visibilité de l'écriture optimiste (F5)

Révision **locale** `_rev`, entier, stocké dans Dexie, **jamais envoyé à PocketBase** :

- `updated` (champ système serveur, format PB) n'est **pas** modifié ;
- l'écriture optimiste écrit `{ ...data, _rev: (current._rev ?? 0) + 1 }` ;
- le rollback restaure le snapshot (ancien `_rev`) ;
- la confirmation serveur change `updated` (visible) ;
- `bridgeToMap` compare le couple `(updated, _rev)` ;
- le fingerprint de `ProductsStore.#onDataChange` inclut `_rev` des trois sources ;
- `_rev` est ajouté aux champs strippés avant envoi (`SYSTEM_FIELDS` ou
  `LOCAL_FIELDS` fusionné dans `stripSystemFields`).

`MaterielStore` n'a pas besoin de `_rev` (il remplace `#raw` sans comparer).

**Preuves** : `table.update` locale sans bump `updated` → la map réactive change ;
rollback → elle revient à l'état précédent.

### Q4 — Modèle d'erreur (F15)

Un canal par information :

| Nature | Canal | Écrivain |
|---|---|---|
| Transport / synchronisation | StatusBar (taxonomie D1) + bannière de fraîcheur | orchestrateur, `pb-realtime` |
| Action utilisateur | toast ou message inline | appelant |
| Page non rendable (event introuvable, données incohérentes) | `#error` du store, **scopé à la page** | store |
| Boot fatal | écran `ERROR` (`initError`) | `App.svelte` |

- Le contenu est **toujours** rendu depuis Dexie ; une erreur de transport ne remplace
  jamais le contenu.
- `#error` est effacé **au début de chaque passe** (aligner `EventsStore`,
  `RecipesStore`, `ProductsStore`, `RecipeDataStore` sur `MaterielStore`).
- `displayError` global supprimé ; `initError` reste le seul usage.
- `Something went wrong.` n'est jamais affiché.

### Q5 — Politique hors ligne

- **Actions** : lecture, navigation, recherche et filtres locaux restent possibles ; les
  écritures sont **désactivées** avec un toast « Connexion requise pour enregistrer ».
  La file d'écriture hors ligne est une feature différée au backlog.
- **Signal** : la StatusBar porte l'état de connexion ; une **bannière de fraîcheur**
  apparaît seulement quand les données sont réellement stale (dernière passe en échec, ou
  SSE bas au-delà d'un seuil sans passe réussie), avec « Dernière synchro : HH:MM ».
  Pas de bannière permanente.
- Source unique : l'orchestrateur expose `lastSyncAt` (fin de passe complète) ;
  `unreachable`/`realtime-unavailable` dit que la passe courante est dégradée.

### Q6 — Statut, bannière, toast

| Information | Canal | Durée |
|---|---|---|
| Connectivité (`expired`, `unreachable`, `realtime-unavailable`) | StatusBar | tant que l'état dure |
| Fraîcheur des données | bannière globale | tant que la dernière passe est en échec / seuil dépassé |
| Session expirée | modal bloquant + StatusBar | jusqu'à réauth |
| Action (succès/échec) | toast/inline | éphémère |
| Page non rendable | alerte inline | jusqu'à résolution |
| Boot fatal | écran `ERROR` | jusqu'au reload |
| Micro-coupure SSE (< 3 s) | rien (debounce) | — |

`connected` reste silencieux. Aucun toast pour une erreur de synchronisation.

### Q7 — `displayError`

Limité à `initError` (boot fatal). L'alerte globale authentifiée disparaît ; `ErrorAlert`
reste disponible pour l'écran `ERROR` et les erreurs de rendu de page.

### Q8 — Messages d'erreur

Fonction app-side `describeSyncError(err)`, alimentée par la classification D1 :

| Cas | Message |
|---|---|
| status 0 / réseau | « Serveur injoignable — données du cache » |
| `401` | modale « Session expirée » (pas de message) |
| `403` / `404` | « Accès refusé » / « Élément introuvable » |
| `400` sur un fetch | « Requête invalide » (bug interne, loggué) |
| `5xx` | « Erreur serveur — réessayez plus tard » |
| inconnu | « Une erreur est survenue » |

Le message technique reste dans la console. Les erreurs domaine (F16) fournissent leur
propre message métier côté D4.

### Invariants

1. Le cache est rendu avant le réseau ; une panne réseau ne remplace jamais le contenu.
2. Une écriture locale et son rollback sont visibles immédiatement (`_rev`).
3. Une erreur de transport n'est ni un état de page ni un message technique.
4. Une information, un canal.
5. Une init event échouée n'enferme jamais la page : cache, bannière ou retry.
6. `updated` reste la vérité serveur ; l'intention locale vit dans `_rev`.

### Impacts

- **D4** : la file d'écriture hors ligne est au backlog ; les erreurs domaine fournissent
  leurs messages ; les écritures en lot doivent maintenir `_rev`.
- **ADR** : proposition d'ADR 0009 (lecture cache-first, visibilité optimiste, modèle
  d'erreur à canaux) — ou renvoi à l'ADR 0008 selon décision.

### Preuves de test (état final)

1. **Boot hors ligne avec cache** : les stores exposent Dexie et la page rend, sans
   attendre le réseau.
2. **Erreur collante** : un fetch échoue puis réussit ; l'erreur disparaît sans reload.
3. **Erreur globale** : une erreur de `ProductsStore` ne s'affiche pas sur le dashboard.
4. **Optimisme** : `table.update` locale sans bump `updated` → la map change ; rollback →
   retour à l'état précédent.
5. **Init event** : `failed` hors ligne sans cache → bouton ; `stale` avec cache →
   contenu ; `ready` au retour réseau.
6. **P3 + recettes** : catalogue affiché depuis Dexie, bannière de fraîcheur, aucune
   alerte bloquante.
7. **Un canal** : une panne de transport ne produit ni alerte de page ni toast ; une
   erreur d'action produit un toast, pas une bannière.
8. **Message** : un status 0 n'affiche jamais `Something went wrong.`
