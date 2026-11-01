# Carte — Architecture de synchronisation (staleness, registre, db-sync lib)

Label: wayfinder:map

Effort issu de l'audit staleness PocketBase ←→ app du 01-11 (constats C1-C6, session wayfinder) :
corriger les failles, blinder contre les déviations futures, découpler db-sync en lib.

## Destination

Le spec d'architecture cible est écrit et toutes les décisions bloquantes sont verrouillées —
sémantique des suppressions, concurrence d'écriture des tableaux JSON d'event, stratégie de
re-authentification — et le backlog d'exécution (C2 → registre → C3/C4 → C1/C6 → imports)
est séquencé, prêt à être travaillé hors carte (`/to-spec` → `/to-tickets`).

## Notes

- Chaque ticket est autoporteur : les constats d'audit y sont résumés inline avec leurs ancres
  (`fichier:ligne`), pas de dépendance à un doc externe pour leur sens.
- **Tickets grilling** : ouvrir par un exposé pédagogique de l'état actuel et des enjeux
  (style `be-pedagogic`) avant de questionner. HITL strict — l'agent ne répond jamais à la
  place du user.
- Skills à consulter : `aw-sync`, `pocketbase-best-practices`, `svelte5-best-practices`,
  `codebase-design` ; `grilling` + `domain-modeling` sur les tickets HITL ; `be-pedagogic`
  pour les exposés d'ouverture.
- Glossaire vivant : `docs/agents/domain.md` (convention du repo — pas de `CONTEXT.md` séparé).
- Sources de vérité : `svelte-app/src/lib/db-sync/README.md`, `docs/svelte-app.md`,
  `docs/pocketbase_collections.md`, `docs/adr/0001`-`0004`.
- Décisions de cadrage (charting 01-11) : destination = spec + décisions verrouillées +
  backlog séquencé, exécution hors carte ; lib db-sync **in-repo** à frontière testée
  (extraction package différée à un second consommateur) ; ordre hybride (C2 immédiat →
  le registre véhicule C3/C4 → C1/C6 après grillings) ; le mécanisme de rétablissement SSE
  (audit C3) est tranché par l'agent dans le spec, non grillé ; pour le grilling re-auth,
  l'auteur penche a priori pour un allongement du token serveur — ne pas présupposer la
  reco « token court ».

## Decisions so far

- [Patterns PocketBase pour les suppressions](issues/01-patterns-pocketbase-suppressions.md) :
  PB n'a rien de natif pour tracer un delete (v0.37.5 ↔ v0.41.1 vérifié) ; primitives
  suffisantes (`cronAdd` + `onRecordAfterDeleteSuccess` post-commit) et prior art convergent
  (RxDB / WatermelonDB / PowerSync). Reco : collection tombstone `deletions` + hooks
  post-commit + cron de purge, delta `updated >= curseur` dessus, filet de purge par diff au
  fetch complet ; soft-delete généralisé rejeté. Constat aggravant local : les hooks cascade
  purgent jusqu'à 7 collections par delete racine, invisiblement pour un client déconnecté.
- [Sémantique auth PocketBase](issues/02-semantique-auth-pocketbase.md) : `authRefresh` exige
  un token valide (refresh forcément proactif ; glissant, roté) ; password/email changé
  invalide tous les appareils ; aucune révocation sélective ni sessions serveur ;
  auto-refresh SDK superusers seulement. **Correction de prémisse d'audit** : token users =
  **7 j** (604 800 s), pas 24 h — le mode zombie (aucun `authRefresh`, 401 jamais traités)
  reste réel, au-delà de 7 j d'onglet ouvert.
- [Concurrence d'écriture des tableaux JSON d'event](issues/04-concurrence-tableaux-json-event.md) :
  promesse no-loss sur les trois tableaux ; `mergeByKey` sur `contributors`/`meals` (local
  fait foi en conflit, hooks serveur en réserve) ; **todos → activation de `event_todos`
  dans cet effort** (dette backlog 26-10-08 réglée côté event_todos), bascule one-shot sans
  dual-write, champ JSON gelé puis supprimé ; règle d'authoring « édition concurrente =
  lignes, pas JSON ». Gate click-through Phase 1 requalifiée « repasse finale » par
  l'auteur pour permettre la bascule.
- [Sémantique des suppressions](issues/03-semantique-des-suppressions.md) : tombstone
  `deletions` unique — transporteurs `users`/`teams`/`event`/`publicData` + règle API
  déclarative à 4 clauses (pôle A : la logique de grant vit dans la règle, pas en JS) ;
  hooks post-commit (skip locks, ingredients/categories ; pas de hook sur teams, non
  syncée) ; cron de purge 90 j ; client = canal central dans la lib, zéro couplage stores.
  Unification : hard + tombstone partout sauf `purchases` (son `status: "deleted"` est un
  état du cycle d'achat) ; materiels et recipes unifiés (option lib `softDelete: true` et
  `softDeleteRecipe` meurent). Filet `reconcile()` lib-internal aux fetchs exhaustifs
  (exclusions : products virtuels) + purge fenêtre `epochFilter` pour le narrowing
  (team_left, guestUsers, partis d'une team supprimée). Doc d'authoring tombstone requise
  à la création de nouvelles collections (reportée ticket 06).
- [Stratégie de re-authentification après expiration](issues/05-strategie-re-authentification.md) :
  posture (c) — token users **30 j** + refresh proactif (orchestrateur resync + timer de
  sûreté 24 h, déclenché si marge 7 j via `isTokenExpired`, détection locale sans réseau)
  + modale de réauth bloquante en repli (AuthModal réutilisé `dismissible: false`,
  échappatoire « Continuer sans compte » → purge + home). Modale seulement sur refus
  serveur (401/400), jamais sur échec réseau ; boot avec token expiré = même modale
  (cache conservé) au lieu du downgrade silencieux ; statut « session expirée » distinct,
  contrat → spec.
- [Rédiger le spec d'architecture cible](issues/06-spec-architecture-cible.md) :
  **destination atteinte** — [spec.md](spec.md) écrit (14 sections autoportantes,
  ancres vérifiées) : frontière lib en callbacks (0 import app), registre SyncManager
  (capacités déclarées une fois, 11 listes → requêtes, test d'architecture vitest),
  orchestrateur unifié boot=login + `ensureRealtime`, contrat StatusBar (états +
  écrivains uniques, `expired` ajouté), tombstones + `reconcile`, bascule `event_todos`
  (sans `sessionCursor` — grant `eventId.*` = curseur par scope), merge strategies,
  séquence E1-E7 avec critères d'acceptance. ADR 0005 (registre + orchestrateur) et
  ADR 0006 (sémantique des suppressions) écrits dans `docs/adr/`. Enrichissements
  d'audit : `RecipeDataStore.syncRevalidate` orphelin (6e liste), `materiel_loan`
  absent du reset `team_joined`. Exécution hors carte : `/to-tickets` sur les phases,
  E1 d'abord.


## Not yet specified

<!-- Vide : les quatre points qui y dormaient sont gradués dans le spec
     (contrat statut §6, tests d'architecture + devenir des tests épinglés §12,
     plan de migration des stores §13, guards #revalidating → join-in-flight §5.4).
     Le reste du chemin est de l'exécution, hors carte. -->

## Out of scope

- Extraction de db-sync en package workspace : pas de second consommateur, coût YAGNI ;
  redevient un effort autonome si un second consommateur apparaît.
- PWA / Service Worker (Étape 9, déjà différée dans `main.ts`).
- SSR / phases 2-3 : abandonnées — la lib n'en tient pas compte, ne pas re-proposer.
- Stores locaux purs sans sync (`DateRangeStore`, `ProductModalState`, `RecipeDrawer`,
  `NavBarStore`) : pas d'enjeu de synchronisation.
- Rework emails / notifications : hors périmètre sync.
