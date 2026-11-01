# 07: C2 immédiat — révalidation scoppée event_materiel au resync

Type: fix
Status: ready-for-agent

**Ce que ce ticket livre** : pendant qu'une page event est ouverte, un retour
réseau (visibilitychange, online, reconnexion SSE) rattrape les rows
`event_materiel` de l'event actif, sans recharger la page. Aujourd'hui le
store n'a **aucune** méthode de revalidation — seul `initializeForEvent`
fetch (`EventMaterielStore.svelte.ts:137-186`) — et le resync orchestrateur
(`main.ts:105-114`) l'ignore : après une coupure, les apports faits par les
autres participants n'apparaissent qu'au changement d'event ou au reload.

**Détail** (spec §13-E1) :

- `EventMaterielStore.syncRevalidate()` : révalide le scope courant via
  `#collection.revalidate({ filter: [eventId = ..., scopeKey: eventId] })`
  quand `#currentEventId` est posé ; **no-op silencieux** sinon (pas d'event
  actif = rien à rattraper). Joindre un fetch en vol n'est pas exigé à ce
  stade (le registre généralisera le pattern en 09).
- Entrée dans la liste de resync de `main.ts` — comportement identique aux
  autres event-scopés (`ProductsStore.syncRevalidate` scoppé sert de modèle,
  `ProductsStore.svelte.ts:1743-1786`).

**Critères d'acceptance :**

- [ ] Resync déclenché sur page event → fetch delta scoppé de l'event actif
      (log `[pb-sync] event_materiel:<eventId>`), rows manquantes apparaissent
      sans reload
- [ ] Resync hors page event (ou avant toute initialisation) → no-op, aucune
      requête émise
- [ ] Click-through : coupure réseau sur page event → retour → rows d'un
      autre participant visibles
- [ ] `bun run check` (depuis `svelte-app/`) + suite tests verts, une fois
      (log `/tmp/opencode`)
