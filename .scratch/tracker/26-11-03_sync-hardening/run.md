# Run — Sync hardening

> **Statut** : cadrage (V0a). Aucun code tant que les decision records et la spec produit
> ne sont pas acceptés.
> **Entrée d'analyse** : `.scratch/tracker/26-11-01_sync_audit/audit-global.md`
> (snapshot commit `e3db666a7a8e726caa552d3861e87303f35fb5f8`, addenda F15/F16).
> **Entrée click-through** : `.scratch/tracker/26-11-01_sync-architecture/clickthrough.md`.
> **Sortie** : quatre decision records (`issues/01` à `04`), une spec produit (`spec.md`),
> des tickets numérotés (`issues/05+`), l'implémentation, une passe click-through dédiée.

## 1. Objectif

Corriger les défauts de synchronisation UI ↔ stores ↔ Dexie ↔ PocketBase révélés par
l'audit, sans réécrire l'architecture : le modèle SPA CSR + cache Dexie + SSE + orchestrateur
de session reste. Les décisions transverses sont prises avant les tickets, et chaque
correctif est précédé d'une preuve (test rouge ou repro scriptée).

**Non-objectifs**

- Pas de migration SvelteKit/SSR (abandonnée).
- Pas de remplacement de Dexie, du registre ou de l'orchestrateur.
- Pas de refonte produit des écrans ; les gaps produit (suppression d'event/todo sans UI)
  vont au backlog.
- Pas de correction des sous-optimisations tant qu'elles ne bloquent pas un ticket
  (N+1, drain O(n), code mort, renommage `aw-*`) : backlog.

## 2. Artefacts

Les skills (`grilling`, `to-spec`, `to-ticket`) portent leur méthode ; ce run ne la recopie
pas. Il ne fixe que le rôle et l'emplacement des artefacts :

| Artefact | Rôle | Emplacement |
|---|---|---|
| **Decision record** | Décisions techniques, invariants, options, contrats, ancres, tests | `issues/01` à `04`, `Type: grilling` |
| **Spec produit** | Problème, solution, user stories, décisions en prose, tests, hors-périmètre | `spec.md` (produit par `to-spec`) |
| **Tickets** | Unités implémentables avec preuve rouge | `issues/05+` (produit par `to-ticket`) |

Les invariants et contrats détaillés restent dans les records ; `spec.md` les cite en prose,
sans chemins ni code.

## 3. Découpage en domaines

| Domaine | Findings | Question centrale | Record | Dépend de |
|---|---|---|---|---|
| **D1 — Realtime & identité** | F1, F2, F6, F10, badge CT 07 | Qui possède la connexion, quand la ferme-t-on, comment prouve-t-on qu'elle est active, quel statut afficher ? | `issues/01-d1-realtime.md` | — |
| **D2 — Fetch, curseurs, reconcile** | F3, F7, F9, F12 | Quel est le contrat du moteur de fetch et des sources réconciliées ? | `issues/02-d2-fetch.md` | D1 |
| **D3 — Lecture, init, erreur, offline** | F4, F5, F14, F15 | Que lit l'UI sans réseau, et où vivent les erreurs ? | `issues/03-d3-read-error.md` | D1, D2 |
| **D4 — Écriture & idempotence** | F8, F13, F16 | Comment écrire plusieurs collections sans état partiel ni doublon ? | `issues/04-d4-write.md` | D2 |
| **Backlog** | F11 + sous-optimisations + gaps produit | Dettes isolées ou différées | — | — |

**Ordre** : D1 → D2 → D3/D4. Implémentation : D1 puis D2 sur le cœur `db-sync` en
propriétaire unique, puis D3 et D4 sur des zones disjointes.

## 4. Matrice de traçabilité

Statuts : `open` · `grilling` · `resolved` · `spec` · `ticket` · `red` · `green` · `click` ·
`done` · `wontfix` · `backlog`.
Les identifiants `T-D…` sont pressentis ; `to-ticket` les confirmera ou les découpera
(ils deviendront `05+`).

| Finding | Sév. | Domaine | Record | Tickets | Tests / preuves | Statut |
|---|---|---|---|---|---|---|
| F1 — SSE survit au logout / auth figée | Critique | D1 | 01 | 05 | fake realtime `clientAuth`/403 ; `pb-realtime-signals` | ticket |
| F2 — `realtimeActive` avant établissement | Critique | D1 | 01 | 05 | rejet de `subscribe` ; `session-orchestrator` | ticket |
| F6 — souscriptions event non filtrées | Moyen | D1 | 01 | 06 | `event-materiel-store-resync` | ticket |
| F10 — 400/403 mal classés | Moyen | D1 | 01 | 07 | `session-orchestrator` | ticket |
| CT 07 — pas de badge SSE | Moyen | D1 | 01 | 05 | click-through D1 | ticket |
| F3 — reconcile purge hors fenêtre | Élevé | D2 | 02 | 09 | `pb-collection-reconcile` + event J-120 | ticket |
| F7 — équipes fantômes | Moyen | D2 | 02 | 10 | `globalstate-team-join-resync` | ticket |
| F9 — concurrence fetch/écriture | Moyen | D2 | 02 | 08, 09 | `pb-sync-scoped-cursor`, file de fetch | ticket |
| F12 — deletes publics visiteur | Moyen | D2 | 02 | 10 | `deletions-channel` | ticket |
| F17 — fetch en vol après purge | Moyen | D2 | 02 | 08 | test logout pendant fetch | ticket |
| F18 — tombstone vs réponse périmée | Moyen | D2 | 02 | 09 | test résurrection | ticket |
| F4 — cache invisible hors ligne | Élevé | D3 | 03 | 11 | `stores-session-fullsync` | ticket |
| F5 — optimisme invisible | Moyen | D3 | 03 | 12 | `pb-sync-fullchain`, `products-store-reactivity` | ticket |
| F14 — init event non retentée | Moyen | D3 | 03 | 11 | `event-materiel-store-resync` | ticket |
| F15 — erreur collante/globale/bloquante | Moyen | D3 | 03 | 13 | nouveau ; click-through 5b | ticket |
| CT 09.5b — `Something went wrong.`, contenu absent | Moyen | D3 | 03 | 13 | click-through D3 | ticket |
| F8 — écritures multi-collections | Moyen | D4 | 04 | 16, 18, 20 | `pb-collection-bulk-chunking` | ticket |
| F13 — idempotence limitée | Moyen | D4 | 04 | 17 | `events-store-create` | ticket |
| F16 — delete matériel référencé | Moyen | D4 | 04 | 14, 19 | `pb-collection-errors-remove` + cas 400 | ticket |
| F11 — participants dupliqués | Faible | backlog | — | — | `registry` | backlog |
| Sous-optimisations / code mort | Faible | backlog | — | — | — | backlog |
| Gaps produit (delete event/todo UI) | — | backlog | — | — | — | backlog |

## 5. Vagues et gates

### V0a — Grillings

1. Lancer **D1** (`issues/01`), puis **D2** (`02`). Lancer **D3** (`03`) et **D4** (`04`)
   ensuite, avec D1/D2 en entrée ; `04` peut être parallèle à `03` mais pas à `02`.
2. Chaque grilling consigne sa réponse dans l'issue et la passe `resolved`.
3. Gate : l'utilisateur accepte les décisions. Aucun ticket d'implémentation avant.

### V0b — Spec produit et tickets

1. ✅ `to-spec` sur les quatre records → `spec.md` (publiée le 03-11, `Status: ready-for-agent`).
2. ✅ Gate : `spec.md` acceptée le 03-11.
3. ✅ `to-ticket` sur `spec.md` et les records → 16 tickets, `issues/05` à `20` (03-11), `Status: ready-for-agent`.

### V1 — D1 (realtime et identité)

- Propriétaire unique de `pb-collection.ts` et `pb-realtime.ts` : **un seul agent**.
- Ordre : fermeture au logout → `subscribe` asynchrone → ré-armement → filtres event →
  statut/badge.
- Gate : tests rouges puis verts, `check`, `check:cycles` si nouveau module.

### V2 — D2 (fetch, curseurs, reconcile)

- Même propriétaire sur `pb-collection.ts` (point chaud).
- Ordre : mutex → upsert conditionnel → périmètre de reconcile → trigger rejoué → teams →
  suppressions publiques.
- Gate : tests de concurrence et de réconciliation, `check`, tests complets une fois.

### V3 — D3 et D4 (lecture/erreur, écriture)

- D3 : stores et routes. D4 : lib batch + stores d'écriture. Le batch multi-collections
  touche `pb-collection.ts` : après D2, ou fenêtre réservée au propriétaire du cœur.
- Gate : tests de composants si un contrat UI change (ADR 0004), `check`, tests.

### V4 — Click-through

- Exécuter `clickthrough.md`.
- Gate finale : `bun fmt` périmètre, `bun run check` depuis `svelte-app/`,
  `bun run test` une fois (log `/tmp/opencode`), `bun run check:cycles`, click-through vert
  ou écarts documentés.

## 6. Gates techniques

| Gate | Commande | Quand |
|---|---|---|
| Format | `bun fmt <fichiers modifiés>` | avant chaque commit |
| Types + Svelte | `cd svelte-app && bun run check` | avant chaque commit |
| Tests | `cd svelte-app && bun run test` | une fois par question, log `/tmp/opencode` |
| Cycles | `bun run check:cycles` | tout refactor d'imports/topologie `db-sync` |
| Click-through | `clickthrough.md` | fin de vague |

## 7. Contraintes de séquencement

- **Un seul propriétaire à la fois** pour `pb-collection.ts`, `pb-realtime.ts` et
  `session-orchestrator.ts` : D1 et D2 se disputent ces fichiers. Claim de zone dans
  `.scratch/wip/` avant la première édition.
- **D1 avant D2**, **D3 après D1/D2**, **D4 après D2**.
- D3 et D4 en parallèle seulement si leurs ensembles d'écriture sont disjoints.
- L'audit est immuable ; les mises à jour vont dans ce fichier (matrice + journal), pas dans
  l'audit.
- Click-through : les scénarios P3/token/delete ont déjà produit des passes invalides ;
  privilégier les tests déterministes pour la preuve.

## 8. Journal des décisions

| Date | Domaine | Décision | Record | Ticket |
|---|---|---|---|---|
| 03-11 | cadrage | Découpage D1-D4, audit gelé, ancres symboliques | — | — |
| 03-11 | cadrage | Decision records en issues `Type: grilling`, `spec.md` réservé à `to-spec` | — | — |
| 03-11 | D1 | Cycle de vie possédé par l'orchestrateur (`endSession`), fermeture avant `pbLogout`, `realtimeActive` = enregistrée / `isLive` = santé, filtres event-scoped serveur, statut `realtime-unavailable`, taxonomie 400/403, conflit inter-onglets par modal impératif | 01 | — |
| 03-11 | D2 | File de fetch par collection+scope, génération d'identité dans la transaction, upsert conditionnel + précédence tombstone, curseur monotone, `reconcileFilter`, rejeu unique du déclencheur, `sessionCursor` sur recipes, teams full + purge Dexie | 02 | — |
| 03-11 | D2 | F17 promu depuis `26-10-12_debt_initial-fetch-sans-epoch-abort` (reste ouvert jusqu'à implémentation) ; refonte `teams` et garde de contenu de l'upsert différées au backlog | 02 | — |
| 03-11 | D3 | Observation Dexie au `loadCache`/début d'init, verdict d'init event, révision locale `_rev`, modèle d'erreur à canaux (StatusBar/bannière/toast/page), offline en lecture seule, `displayError` limité au boot, traduction app-side des erreurs | 03 | — |
| 03-11 | D4 | `createSyncBatch` multi-collections atomique ; ids client générés au point d'intention (`submissionKey` partagé, pas de rejeu auto) ; échec partiel explicite (`PartialBatchError`, compteurs exacts, pas de compensation) ; erreurs domaine typées dans la lib, message app-side, 400 mappé best-effort ; hard delete + hook `beforeDelete` (prêt actif refusé, `storeIn` détaché, prêt complété non bloquant) ; `event_materiel.sourceMaterielId`/`loanId` convertis en **texte** (références faibles, migration avant D4) | 04 | — |
| 03-11 | D4 | Chunking : constante fixe **50** documentée (README « Deployment prerequisites » + JSDoc, item S2 supprimé) ; rejeu d'un lot partiel par **pré-filtrage** des ids ; clé d'intention persistée en `sessionStorage` pour les flux coûteux | 04 | — |
| 03-11 | backlog | File d'écriture hors ligne différée (`26-11-03_debt_offline-write-queue`) | 03 | — |
| 04-11 | D2 | Fenêtre de fraîcheur des events : **90 jours** (`EVENTS_EPOCH_FLOOR_DAYS`), pas J-120 — le critère du ticket 09 (rédigé en J-120) est corrigé à sa clôture. Raison : la constante réelle et l'ADR 0001 §6 valent 90 j ; `epochFilter` (borne serveur) et `reconcileFilter` (périmètre de purge) partagent cette valeur. Conséquence assumée : un event terminé depuis plus de 90 j n'est pas re-populé pour un cache neuf, mais un event **local** hors fenêtre n'est jamais purgé par une passe bornée. | 02 | 09 |
| | | | | |

## 9. Liens

- Audit : `../26-11-01_sync_audit/audit-global.md`
- Click-through précédent : `../26-11-01_sync-architecture/clickthrough.md`
- ADR : `docs/adr/0001`, `0003`, `0005`, `0006`, `0007`, `0008`
- Contrats : `svelte-app/src/lib/db-sync/README.md`, `docs/flux-session.md`,
  `docs/svelte-app.md`, `docs/pocketbase_collections.md`
- Decision records : `issues/01-d1-realtime.md` … `issues/04-d4-write.md`
- Spec produit : `spec.md` (après `to-spec`)
- Tickets : `issues/05+` (après `to-ticket`)
- Click-through du run : `clickthrough.md`
