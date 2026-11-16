Type: task
Status: ready-for-agent
Depends on: T1

# T2 — Pages document (équipe + event) sur le bail

## Périmètre

Migrer `EditDocumentPage` et `EventDocumentEditPage` sur `createEditLock` ;
supprimer les acquisitions/souscriptions/heartbeats/releases manuels ; faire
passer les cinq rouges laissés par la vérification. Les wrappers `{#key}`
existent déjà et restent la politique de changement d'id.

## Fichiers

- `svelte-app/src/lib/routes/EditDocumentPage.svelte`
- `svelte-app/src/lib/routes/EventDocumentEditPage.svelte`
- `svelte-app/src/lib/routes/__tests__/EditDocumentPage.lock-lifecycle.test.ts`
  (rouges à faire passer, ne pas les réécrire pour les faire taire)
- `svelte-app/src/lib/routes/__tests__/EventDocumentEditPage.lock-lifecycle.test.ts`
- `svelte-app/src/lib/routes/__tests__/EventDocumentEditPage.edit-gate.test.ts`
  (mettre à jour le mock de `releaseLock` au `ReleaseOutcome` ; la gate RSVP
  reste le contrat)
- `svelte-app/src/lib/routes/EditDocumentRoute.svelte`,
  `EventDocumentEditRoute.svelte` (uniquement si le remontage ne suffit pas)

## Invariants

- `createEditLock({ resourceId: \`doc_${docId}\`, userId, userName, enabled: () => true })`.
- `canEdit` inclut `lock.lease.held` **et** l'autorisation de page ; un échec
  d'acquisition force la lecture seule (preview) avec une reprise explicite.
- Toute écriture (save, Ctrl+S, autosave) capture `lock.token()` avant l'appel
  et revérifie `lock.holds(token)` après tout `await` qui précède
  `updateDocument`. Aucune écriture hors bail.
- Le heartbeat appartient au bail. L'autosave de `EventDocumentEditPage` ne
  rafraîchit plus le verrou et ne termine pas la session ; elle persiste le
  contenu et continue.
- `releaseLock` de page disparaît ; `lock.end()` sur save réussi, sortie sans
  sauvegarde (`UnsavedChangesGuard`), preview sans dirty, démontage.
- `onDestroy` → `lock.destroy()` ; plus de `lockUnsub`/`heartbeatInterval`
  locaux.
- `refresh()` remplace le refresh de visibilité.
- Après `mode=edit` → `begin()` ; `mode=preview` → `end()` si non dirty. Une
  acquisition refusée/erronée force `mode=preview` (pas de formulaire éditable).

## Tests à faire passer

Les cinq rouges :

- `EditDocumentPage.lock-lifecycle.test.ts:149` — acquisition différée puis
  démontage : release rendue, aucun heartbeat.
- `:174` — souscription différée puis démontage : unsubscribe une fois.
- `:200` — échec d'acquisition : Ctrl+S n'écrit pas.
- `EventDocumentEditPage.lock-lifecycle.test.ts:172` — acquisition différée puis
  démontage : pas de heartbeat orphelin, release rendue.
- `:213` — autosave en vol puis « quitter sans sauvegarder » : aucune écriture
  après la décision.

Plus :

- `EventDocumentEditPage.edit-gate.test.ts` reste vert (invité sans verrou,
  URL `?mode=edit` forcée en preview, éditeur légitime acquiert).
- Test ajouté : autosave ne termine pas la session (le bail reste `held` et
  aucun `end()` n'est appelé après un autosave réussi).
- Test ajouté : takeover SSE pendant la session → formulaire non éditable,
  autosave n'écrit pas.

## Critères d'acceptation

- `cd svelte-app && bun run test -- src/lib/routes/__tests__/EditDocumentPage.lock-lifecycle.test.ts src/lib/routes/__tests__/EventDocumentEditPage.lock-lifecycle.test.ts src/lib/routes/__tests__/EventDocumentEditPage.edit-gate.test.ts`
  vert.
- `bun run check:app` depuis la racine vert.
- Aucun `$effect` qui lit l'état du bail ne déclenche un `begin()` en boucle
  après un échec (le motif de la recette, spec §3.2 Q9, ne doit pas être copié).

## Ne pas faire

- Changer l'autorisation RSVP ou l'appartenance d'équipe.
- Réintroduire un heartbeat dans l'autosave.
- Terminer la session sur un autosave réussi.
- Ajouter un retry automatique après échec d'acquisition.
- Toucher `EventEditPage` (T3) ou `RecipeEditPage` (T4).
