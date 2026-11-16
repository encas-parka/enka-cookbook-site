Type: task
Status: ready-for-agent
Depends on: T1 ; recommandé après T2 (API éprouvée sur deux pages)

# T4 — RecipeEditPage sur le bail + correction du contre-exemple d'acquisition

## Périmètre

Migrer la recette sur `createEditLock` en conservant la politique de page
(gate bloquant, auto-begin une fois par montage, smart lock), et corriger le
contre-exemple Q9 : l'échec d'acquisition ne doit plus boucler ni masquer le
gate. Le latch `lockReleased` reste un détail de page, pas un invariant du bail.

## Fichiers

- `svelte-app/src/lib/routes/RecipeEditPage.svelte`
- `svelte-app/src/lib/routes/RecipeEditRoute.svelte` (le wrapper `{#key}` existe ;
  ne le changer que si nécessaire)
- `svelte-app/src/lib/routes/__tests__/RecipeEditPage.lock-lifecycle.test.ts`
  (7 verts à conserver, 1 rouge à faire passer, ne pas éditer les assertions)
- `svelte-app/src/lib/routes/__tests__/RecipeEditPage.save-payload.test.ts`
  (doit rester vert)

## Invariants

- `createEditLock({ resourceId: \`recipe_${recipeId}\`, userId, userName, enabled: () => hasMultiplePotentialEditors(recipe) })`.
- **Auto-begin une fois par montage** : un drapeau de page (`autoBeginConsumed`)
  est posé avant le premier `begin()` ; un SSE libre après `end()` ne le remet
  pas à faux. `hasBeenGated` reste la politique « après avoir vu autrui, seule
  l'action explicite relance ». Le bouton du gate (reprise) recharge la recette
  et réarme l'auto-begin pour ce nouveau cycle.
- **Échec d'acquisition** : une seule tentative auto. `lease.state="error"` →
  gate « Édition indisponible » + bouton « Réessayer » stable. Aucun effet ne
  relance `begin()` sur `isAcquiring`/`error`. C'est le rouge
  `RecipeEditPage.lock-lifecycle.test.ts:409`.
- Gate : `acquiring`/observation non résolue → chargement ; `other` → gate
  « en cours » ; `error` ou résolution impossible → gate « indisponible » avec
  reprise ; `held` → formulaire.
- `canEdit` inclut `lock.lease.held` ; `save()`, `handleDelete` et la sortie
  sans sauvegarde capturent `lock.token()` et revérifient `holds(token)` avant
  l'écriture. `save()` ne peut plus écrire hors bail même si un futur chemin
  l'appelle.
- `save()` réussi → `await lock.end()` puis navigation ; delete → `end()` si
  tenu (smart lock : no-op) ; `onDestroy` → `destroy()` ; le re-cycle du gate
  n'appelle plus `releaseLock`/`stopHeartbeat` à la main.
- Smart lock : après un lien/délien d'event qui change
  `hasMultiplePotentialEditors`, `end()` puis `begin()` si la page est en
  session ; sinon le prochain `begin()` lit `enabled()`.
- Le heartbeat, la souscription et le release manuels disparaissent ; le bail
  possède les trois.

## Tests à faire passer

- `RecipeEditPage.lock-lifecycle.test.ts:409` — échec d'acquisition : une
  tentative, gate stable, reprise explicite (aujourd'hui rouge : 10 tentatives).
- Conserver verts : G1 (`:251`), G3 (`:278`), G4 (`:307`), double release
  (`:331`), G5 (`:347`), lecture tardive (`:452`), release en échec (`:485`).
- Ajouter : `save()` hors bail (jeton nul) n'écrit pas — test unitaire ou
  composant avec acquisition en échec, selon le seam le plus simple.
- Ajouter : suppression avec smart lock → aucun appel réseau de release ;
  suppression avec bail → `end()` avant le delete.
- Ajouter : lien d'event pendant un smart lock → un vrai verrou est acquis
  (ou la page repasse en lecture seule si l'acquisition échoue).
- `RecipeEditPage.save-payload.test.ts` reste vert.

## Critères d'acceptation

- `cd svelte-app && bun run test -- src/lib/routes/__tests__/RecipeEditPage.lock-lifecycle.test.ts src/lib/routes/__tests__/RecipeEditPage.save-payload.test.ts`
  vert.
- `bun run check:app` depuis la racine vert.
- Le test de régression G1 reste vert sur HEAD (il est la preuve du symptôme).

## Ne pas faire

- Réintroduire `lockReleased`/`hasBeenGated` comme invariants du bail : ce sont
  des politiques de cette page.
- Laisser l'effet d'auto-acquisition dépendre de `isAcquiring`/`error` (boucle).
- Ajouter une reprise automatique après échec.
- Changer le rendu du gate ou le smart lock (produit).
- Toucher aux pages document (T2) ou événement (T3).
