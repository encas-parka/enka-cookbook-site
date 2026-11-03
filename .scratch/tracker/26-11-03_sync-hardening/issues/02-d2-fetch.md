# 02: D2 — Fetch, curseurs et réconciliation

Type: grilling
Status: resolved
Findings: F3, F7, F9, F12
Domain: D2
Spec: spec.md (produit, à produire après les grillings)
Blocked by: 01

## Question

> Après D1. `pb-collection.ts` est partagé avec D1 : un seul propriétaire d'implémentation
> à la fois.

## Findings couverts

- **F3** — `reconcile` purge les events hors de la fenêtre `epochFilter` de 90 j.
- **F7** — équipes fantômes en Dexie ; `team_left`/`team_joined` ne rafraîchissent pas
  les teams.
- **F9** — concurrence fetch/écriture : upsert inconditionnel, `reconcile` vs delta,
  déclencheur de resync droppé.
- **F12** — suppressions publiques jamais purgées chez un visiteur.

## Contexte à charger

| Source | Pourquoi |
|---|---|
| Audit § F3, F7, F9, F12 + § 4 | Constat, sous-optimisations |
| ADR 0001 | Curseurs de session, `epochFilter`, replay `>=` |
| ADR 0006 | Tombstones, `reconcile`, fenêtre exhaustive |
| `.scratch/research/26-11-01_patterns-deletes-pocketbase.md` § Option B | Limite de la purge par diff |
| `ticket 12` (run précédent) | Intention de la purge fenêtrée |
| `pb-collection.ts` :: `runFetch`, `reconcileLocalRows`, `resetCursor`, `clearLocal` | Le moteur |
| `EventsStore` :: `#sessionFetchOptions` | La borne 90 j |
| `NativeTeamsStore` :: `loadCache`, `#loadTeams` | La source manuelle |
| `deletions-channel.ts` | Le canal tombstone |
| Tests `pb-collection-reconcile`, `pb-sync-scoped-cursor`, `pb-sync-session-cursor`, `globalstate-team-join-resync` | Contrats existants |

## Décisions à trancher

| # | Question | Options à exposer |
|---|---|---|
| 1 | Sérialisation des fetchs | aucune / gate par store / mutex par collection+scope dans la lib / file |
| 2 | Upsert | inconditionnel / skip si `existing.updated > record.updated` / skip si contenu identique / bulk diff |
| 3 | Curseur | écrit tel quel / `max` avec l'existant / jamais régressif / file d'écriture |
| 4 | Périmètre de reconcile | table entière (actuel) / périmètre de fetch / prédicat `reconcileFilter` / désactivation par collection |
| 5 | Déclencheur pendant une passe | drop (actuel) / coalescer / rejouer une fois en fin de passe |
| 6 | Suppressions publiques | canal public / `sessionCursor` sur recipes / delta seul documenté |
| 7 | teams | `createSyncCollection` + cursor + reconcile / full manuel + purge Dexie / autre |
| 8 | Optimisation du fetch | get+update par record / bulkPut + diff / skip contenu identique |

## Ancres et greps

- `pb-collection.ts` :: `runFetch`, `reconcileLocalRows`, `resetCursor`
- `EventsStore.svelte.ts` :: `#sessionFetchOptions`
- `NativeTeamsStore.svelte.ts` :: `loadCache`, `#loadTeams`, `#setupRealtimeInternal`
- `deletions-channel.ts` :: `createDeletionsChannel`, `purgeTarget`, `drain`
- `session-orchestrator.ts` :: `#scheduleResync`
- Greps : `epochFilter|reconcileLocalRows|shouldReconcile|isResyncing|nativeTeams`
- Tests : `pb-collection-reconcile.test.ts`, `pb-sync-scoped-cursor.test.ts`,
  `pb-sync-session-cursor.test.ts`, `globalstate-team-join-resync.test.ts`

## Preuves à prescrire

1. **Event J-120 conservé** : event local vieux de 120 j + event serveur récent ;
   `initialFetch` de session le garde (test unitaire déterministe).
2. **Full + delta concurrents** : un fetch complet lent et un delta rapide ; aucune
   ligne plus récente ne doit être supprimée par reconcile ni écrasée par un upsert périmé.
3. **Fetch périmé vs écriture** : une réponse capturée avant une écriture ne doit pas
   faire régresser l'UI.
4. **Trigger pendant une passe** : un `online` arrivé pendant un resync doit être rejoué
   une fois, pas perdu.
5. **Teams fantômes** : une équipe retirée côté serveur ne doit pas réapparaître au boot
   depuis Dexie.
6. **Delete public chez un visiteur** : la recette supprimée ne doit pas rester
   indéfiniment dans le cache (ou la limite est documentée et testée).

## Dépendances

- D1 pour la purge/souscription.
- D3 consomme la classification d'erreur et la lecture cache-first.
- D4 consomme la règle d'upsert et la sémantique d'id.

## Questions ouvertes pour l'utilisateur

- La régression de curseur est-elle acceptable (re-fetch redondant) ou doit-elle être
  interdite ? La sûreté prime, mais le coût peut être mesuré.
- `reconcile` sur events : prédicat de fenêtre, full non borné, ou désactivation avec
  purge ciblée sur `team_left` ?
- `teams` : investir dans un vrai participant synchronisé, ou garder le full manuel avec
  une purge Dexie et un reload sur les topics ?

## Answer

> Décisions actées le 03-11-2026. Les questions ouvertes sont tranchées ci-dessous.
> F17 (barrière d'identité) **prolonge** la dette
> `26-10-12_debt_initial-fetch-sans-epoch-abort` ; F18 (résurrection par réponse
> périmée) est consigné ici et dans `run.md`. L'audit reste gelé.

### Q0 — Barrière d'identité dans le moteur de fetch (F17)

**Problème** : `runFetch` écrit dans Dexie sans garde d'identité. Un fetch parti
avec le token de A peut écrire après la purge, et **écrire son curseur** — ce
n'est pas un affichage périmé, c'est un curseur empoisonné (ADR 0001). Les gardes
`uid` des stores sont post-fetch et ne protègent pas la table.

**Décision** : génération par instance de collection.

- `clearLocal()` incrémente `generation` **synchroniquement**, avant toute
  opération Dexie.
- `runFetch` capture `generation` au départ (avant l'appel réseau) et la
  **revérifie dans la transaction d'écriture**, avant tout upsert, purge ou
  curseur. Différente → transaction abandonnée, log, aucune écriture.
- Même vérification dans le handler SSE (un handler peut être déjà planifié au
  moment du désabonnement).
- `AbortController` reste possible en complément (bande passante), jamais comme
  garantie.

**Preuve** : un fetch lent en vol au moment du logout ne laisse ni ligne ni
curseur. Les deux cas (purge avant la transaction / purge pendant) convergent :
soit le fetch renonce, soit Dexie sérialise et la purge efface après coup.

### Q1 — File de fetch par collection et par scope

**Problème** : `createRevalidateGate` **joint** la promesse en vol ; un
`syncInitial` (full) qui arrive pendant un delta joint le delta et ne fait jamais
son travail (rattrapage d'un élargissement de grant). `initialFetch` échappe au
gate, et `resetCursor` n'est pas sérialisé avec les fetchs.

**Décision** :

- Une **file** dans la lib, par instance de collection et par `scopeKey`
  (`initialFetch`, `revalidate`, `resetCursor`).
- `resetCursor` passe par la file : un reset ne doit pas être annulé par un
  curseur écrit juste après par un fetch en vol.
- `createRevalidateGate` est retiré des stores : deux sémantiques de
  sérialisation (join et file) se contredisent. Les tests qui épinglent le
  « joindre au lieu de skipper » se re-ciblent sur la file.

### Q2 — Upsert conditionnel et précédence de la tombstone (F18)

**Course 1 — réponse périmée vs état confirmé** : ignorer un record
**strictement** plus vieux (`existing.updated > incoming.updated`). L'égalité
passe : le replay frontière `>=` d'ADR 0001 est préservé, et une mutation à la
même milliseconde n'est jamais sautée. Appliqué dans `runFetch` **et** dans le
handler SSE.

**Course 2 — réponse périmée vs suppression (F18)** : au moment de la
transaction, lire les tombstones de `targetCollection = collectionName` (Dexie,
`db.deletions` dans le scope de la transaction) et ignorer les upserts dont
l'id y figure. Une tombstone écrite après le début de la transaction est
traitée par le drain, qui purge la cible après le commit (Dexie sérialise).

**Hors périmètre** : l'écriture **optimiste** n'est pas protégée (elle ne bumpe
pas `updated`). Elle relève de D3/F5 et D4 (marqueur d'écriture en vol).

### Q3 — Curseur monotone

`newCursor = max(existant, capToClientClock(maxUpdated(records)))`, écrit dans
la même transaction. Un recul est toujours sûr mais jamais utile ; avec la file
de Q1, il n'a plus de cause légitime. `resetCursor()` et `clearLocal()` restent
des **suppressions** (non concernées). Le plafond `client - 5 min` continue de
s'appliquer avant le `max`.

**Preuve** : un full qui ne renvoie que des records anciens n'abaisse pas le
curseur.

### Q4 — Périmètre de `reconcile`

`PbFetchOptions<T>` gagne `reconcileFilter?: (row: T) => boolean`, porté par
**l'appel de fetch**. Seules les rows qui satisfont le prédicat sont éligibles à
la purge. `EventsStore.#sessionFetchOptions()` fournit
`row.dateEnd === "" || row.dateEnd >= floor` avec **le même `floor`** que
l'`epochFilter` — le prédicat et la borne serveur partagent une valeur unique.

La règle de vérité d'ADR 0006 devient explicite : on ne purge que dans le
périmètre **réellement interrogé** ; `exhaustive` ne suffit pas quand un
`epochFilter` borne le fetch.

**Preuve** : event local J-120 + event serveur récent → `initialFetch` garde le
premier.

### Q5 — Déclencheur pendant une passe

Rejouer **une fois** : `pendingTrigger` mémorise le déclencheur arrivé pendant
une passe (raison la plus récente, `forceReconnect` en OU) et planifie une passe
supplémentaire en fin de passe. Borne : un seul rejeu — un déclencheur arrivé
pendant le rejeu est droppé avec warn. Empêche la boucle
`ensureRealtime` → `PB_CONNECT` → resync → …

### Q6 — Suppressions publiques (F12)

`sessionCursor` sur `recipes` : full au début de session (boot visiteur inclus)
+ TTL 24 h, `reconcile` déjà actif → la recette supprimée disparaît au plus tard
au prochain boot. Aucune migration serveur, aucun amendement d'ADR 0006.

Limite assumée : pas de temps réel pour le visiteur ; une suppression pendant
une longue session visiteur attend le TTL ou le boot suivant. Un canal
tombstone public (`publicData = true` accessible sans auth) reste l'option si le
volume recipes rend le full gênant — il exigera alors un amendement explicite
d'ADR 0006 (la règle actuelle exige `@request.auth.id != ""`).

### Q7 — Teams

- Dans `#loadTeams`, supprimer de `db.nativeTeams` les ids absents de la
  réponse (le full a déjà lieu à chaque resync et à chaque événement `teams`).
- Déclarer `resetCursorAndSync: () => store.syncRevalidate()` pour que
  `team_left`/`team_joined` rafraîchissent le store.
- La refonte de `teams` en vrai participant synchronisé (hook `transform`) est
  **différée au backlog** (`26-11-03_debt_teams-singular-sync.md`).

### Q8 — Optimisation du fetch

Aucune optimisation dans D2. La garde de contenu sur l'upsert reste ouverte au
backlog (`26-10-22_debt_pb-sync-upsert-garde-contenu.md`) et se distingue de la
garde de fraîcheur de Q2 : celle-ci ne saute que le **strictement plus vieux**,
l'égalité est écrite.

### Invariants

1. Un fetch dont le mandat (génération) a été révoqué n'écrit rien : ni ligne,
   ni curseur.
2. Un fetch ne recule jamais le curseur.
3. Le cache ne régresse jamais par `updated`, et une tombstone gagne toujours
   sur une réponse périmée.
4. La purge par diff ne sort jamais du périmètre interrogé.
5. Un déclencheur arrivé pendant une passe est rejoué une fois, jamais perdu,
   jamais bouclé.
6. Un visiteur rattrape les suppressions publiques au début de chaque session.

### Impacts

- **D3** : l'écriture optimiste visible (F5) doit fournir le marqueur d'écriture
  en vol que Q2 laisse hors périmètre ; la lecture cache-first ne dépend pas de
  ces décisions.
- **D4** : les ids client et l'échec partiel héritent de la règle d'upsert et de
  la précédence tombstone.
- **ADR** : proposition d'ADR 0008 (contrat du moteur de fetch). ADR 0001 :
  référence à la monotonie du curseur ; ADR 0006 : référence au périmètre de
  reconcile.

### Preuves de test (état final)

1. **Event J-120 conservé** : `initialFetch` d'une collection bornée ne purge
   pas une row locale hors fenêtre.
2. **Full + delta concurrents** : la file garantit l'ordre ; une réponse
   complète n'est jamais annulée par un delta.
3. **Fetch périmé vs écriture confirmée** : le record plus vieux est ignoré,
   l'égalité est écrite.
4. **Fetch périmé vs tombstone** : la ligne supprimée n'est pas réinsérée ; le
   drain suivant la retrouve absente.
5. **Logout pendant un fetch** : aucune ligne, aucun curseur après la purge.
6. **Curseur monotone** : un full de records anciens ne l'abaisse pas.
7. **Déclencheur pendant une passe** : rejoué une fois, pas deux.
8. **Teams fantômes** : une équipe retirée ne réapparaît pas au boot depuis
   Dexie.
9. **Delete public visiteur** : la recette disparaît au plus tard au prochain
   boot ou au TTL.
