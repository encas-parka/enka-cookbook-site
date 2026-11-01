# 14: Merge strategies contributors/meals (C6 restant)

Type: feat
Status: ready-for-agent
Blocked by: 08

**Ce que ce ticket livre** : deux participants RSVP (ou ajoutent un repas)
à une seconde d'écart ne perdent plus l'écriture du premier. Les tableaux
JSON `contributors` et `meals` d'`events` déclarent leurs stratégies de
merge — `mergeByKey` existe dans la lib, testé, câblé nulle part
aujourd'hui (ex. `respondToInvitation`, `EventsStore.svelte.ts` ~L782).
Les todos quittent ce périmètre : ils deviennent des lignes au ticket 13.

**Détail** (spec §10, décision ticket 04) :

- `mergeStrategies` sur la collection d'EventsStore :
  `contributors: mergeByKey("id")` (union, conflit même-clé = **local fait
  foi** — sémantique « mon entrée RSVP fait foi »), `meals: mergeByKey(<clé
  d'entrée d'un repas>)` — la clé exacte se lit dans la structure parsée
  (`parseEventMeals`), c'est la seule liberté d'implémentation du ticket.
- Caveat enregistré : fenêtre résiduelle de millisecondes après les fixes
  C1/C3 ; hooks serveur transactionnels **en réserve** si incidents réels.
- Règle d'authoring associée (déjà dans la checklist du ticket 12) :
  « données sujettes à édition concurrente → collections à lignes, pas
  JSON array ».

**Critères d'acceptance :**

- [ ] Composant test (ADR 0004) : deux écritures concurrentes sur
      `contributors` → union sans perte ; conflit même-clé → local gagne
- [ ] Idem sur `meals` (ajout concurrent de deux repas → les deux présents)
- [ ] Le flux RSVP existant reste vert (click-through deux navigateurs)
- [ ] `bun run check` + tests verts, une fois (log `/tmp/opencode`)
