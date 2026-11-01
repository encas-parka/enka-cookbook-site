# 13: Bascule event_todos — lignes, fin du JSON

Type: feat
Status: ready-for-agent
Blocked by: 09, 11

**Ce que ce ticket livre** : la page Tâches lit et écrit la collection
`event_todos` (un record par todo) au lieu du JSON `events.todos`. Fin du
read-modify-write sur le tableau JSON : plus aucune perte d'écriture
concurrente sur les todos (décision ticket 04). Basculée sans dual-write :
champ JSON gelé, migration one-shot ids conservés.

**Détail** (spec §9, décision ticket 04) :

- **`EventTodosStore`** : participant du registre, `scope: "event-scoped"`
  (fetch scoppé `eventId`, curseur par scope comme `event_materiel`). **Pas
  de `sessionCursor`** — tranche le point laissé ouvert par le grilling :
  grant `eventId.*` comme les autres enfants d'event
  (`docs/pocketbase_collections.md:26`), le scope du curseur aligne déjà le
  grant ; pas de `resetCursorAndSync` non plus (le join d'équipe n'élargit
  pas event_todos au-delà de la visibilité de l'event, réparée par `events`).
  La table Dexie `eventTodos` existe depuis v1 (indexée), type dans
  `pb-types`.
- **Règles PB** : alignement sur le canon des enfants d'event — ajout de la
  clause créateur manquante (anomalie connue, canon `1791800000`).
  Correction run 07-15 : l'« asymétrie create/update » est **réfutée**
  (5 règles live strictement identiques, probe sqlite sur `pb_data/data.db`)
  — la migration ne porte que la clause créateur.
- **Hook tombstone** : transporteur `event` (le canal du ticket 11).
- **UI** : page Tâches sur le store, écritures via CRUD de la collection ;
  le champ JSON `events.todos` est **gelé** (ni lu ni écrit dans le code).
- **Import one-shot** (`scripts_dev/`) : extension du pipeline —
  `events.todos` JSON → rows `event_todos`, **ids conservés**, idempotent
  par id (les 17 records d'archive deviennent des lignes ordinaires) ;
  **mapping des champs requis** (écarts relevés au run 07-15) : `taskName`
  (JSON) → `task` (colonne collection, requise) ; `assignedTo` selon la
  forme exacte du JSON (relationnel côté collection). Exécuté dans la même
  fenêtre de bascule que l'UI.
- **Drop du champ JSON** : migration PB **ultérieure** (deux releases
  distinctes — gel d'abord, drop ensuite), hors ce ticket.
- **Gate** : la repasse click-through Phase 1 est requalifiée « repasse
  finale » (décision auteur, ticket 04) — la bascule rouvre sciemment le
  script d'import.

**Critères d'acceptance :**

- [ ] Page Tâches 100 % sur le store : 0 lecture/écriture `events.todos`
      dans le code (grep propre)
- [ ] Composant test du contrat dirty/save du store (ADR 0004)
- [ ] Import one-shot rejoué → 0 doublon (ids conservés), todos d'archive
      visibles dans l'UI
- [ ] Deux clients cochent des todos différents en même temps → aucune perte
      (records distincts, pas de RMW)
- [ ] `event_todos` inscrit au registre (purge d'identité, resync scoppé
      actif) et au hook tombstone `event`
- [ ] Repasse finale click-through Tâches multi-users (deux navigateurs) ;
      `bun run check` + tests verts, une fois (log `/tmp/opencode`)
