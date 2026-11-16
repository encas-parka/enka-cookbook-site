Type: task
Status: ready-for-agent
Depends on: T1 (API stabilisée par T2 de préférence)

# T3 — EventEditPage sur le bail + wrapper d'id

## Périmètre

Migrer l'édition d'événement (acquisition explicite à la première mutation) et
sortir le cycle de vie du verrou de l'effet `eventId` par un wrapper `{#key}`.
Corriger les constats de la spec §3.4 / du dossier : A→B périmé, acquisition
pendant navigation, autosave après takeover, release non atomique, handlers
morts.

## Fichiers

- `svelte-app/src/lib/routes/EventEditPage.svelte`
- `svelte-app/src/lib/routes/EventEditRoute.svelte` (neuf, wrapper `{#key}` sur
  `route.params.id`)
- `svelte-app/src/lib/router/routes.ts` (la route `/event/:id/` pointe vers le
  wrapper)
- `svelte-app/src/lib/routes/__tests__/EventEditPage.lock-lifecycle.test.ts`
  (neuf) ; compléter `EventEditPage.journey.test.ts` si un parcours existant est
  affecté.

## Invariants

- `createEditLock({ resourceId: \`event_${id}\`, userId, userName, enabled: () => true })`.
  Le wrapper garantit un bail par event ; supprimer `initializeLock`, son effet
  `initialisedFor` et le nettoyage manuel de `lockUnsub`.
- `startEditing()` → `begin()` ; l'édition inline n'est active que si
  `lease.held`. Un refus (autre détenteur, erreur) laisse la page consultable,
  gestes éditoriaux désactivés, avec une reprise explicite.
- Autosave : capture du jeton, écriture seulement si `holds(token)` ; elle ne
  rafraîchit pas le verrou (le bail le fait) et **ne termine pas la session**
  (décision spec §9). Un autosave réussi ne doit ni `end()` ni quitter
  `isEditing`.
- Save manuel, annulation, sortie et changement d'id → `end()` ; `end()` ferme
  localement avant le réseau, donc un autosave concurrent ne voit plus « tenu ».
- Takeover (SSE `other` ou refresh qui rend le verrou d'autrui) → `lease=other`,
  autosave/save refusés, pas de vol.
- `onDestroy` → `destroy()`.
- `handleLeaveWithoutSave` / `handleSaveAndLeave`
  (`EventEditPage.svelte:488-507`) ne sont référencés nulle part : les supprimer
  ou les brancher au guard. Ne pas laisser de code mort.

## Tests à faire passer

- P14 : autre utilisateur détient le verrou → l'autosave n'écrit pas ; release
  en cours → l'autosave ne voit pas un état « encore tenu ».
- P15 : A→B → le bail de A est libéré avant l'acquisition de B, aucune
  souscription ni heartbeat de A ne survit (wrapper + destroy).
- Acquisition en vol + navigation A→B : le verrou de A est rendu, jamais posé
  comme celui de B.
- Autosave réussi : la session reste tenue (pas de `end`, `isEditing` vrai).
- `EventEditPage.journey.test.ts` reste vert.

## Critères d'acceptation

- `cd svelte-app && bun run test -- src/lib/routes/__tests__/EventEditPage.lock-lifecycle.test.ts src/lib/routes/__tests__/EventEditPage.journey.test.ts`
  vert.
- `bun run check:app` depuis la racine vert.
- `bun run check:cycles` si le wrapper déplace un module.

## Ne pas faire

- Changer l'autorisation de participation ni `allowWrite`.
- Réintroduire un heartbeat manuel dans l'autosave.
- Faire terminer l'autosave.
- Garder l'effet `eventId` pour le verrou (le wrapper le remplace).
- Toucher aux pages document (T2) ou recette (T4).
