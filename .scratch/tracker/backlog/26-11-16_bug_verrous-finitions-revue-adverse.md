# Verrous d'édition — finitions identifiées par la revue adverse

> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: bug · Lane: chantier · Urgence: light · Source: revue adverse du bail d'édition, run 26-11-16 · Ancre: svelte-app/src/lib/locks/edit-lock.svelte.ts

## Constat

La revue adverse du bail (ticket `26-11-16_verrous-edition/issues/07`) a corrigé
les courses bloquantes et les risques de perte de données. Restent des finitions
réelles mais hors du chemin critique :

- **Écriture hors jeton** : `RecipeEditPage.svelte:597-604`
  (`handleUnlinkEvent`) vérifie `allowWrite()` mais pas `token()/holds()`,
  contrairement à `save` et `handleDelete`. Fenêtre étroite (le bouton n'est
  rendu que sous bail), mais incohérente avec le contrat.
- **Faux négatif d'autosave** : `EventEditPage.svelte:407-417`
  (`saveEventData`) retourne `false` si le bail meurt pendant l'`updateEvent`
  réussi → toast « modifications invalides » alors que l'écriture est acquise.
- **Retry destructeur** : `RecipeEditPage.svelte:442-455`
  (`retryAcquisition`) remet `recipe = null` et jette la saisie locale sans
  confirmation.
- **Observation expirée sans timer** : `pb-locks.ts:80-82`, `:207-222` — aucun
  événement n'est émis à l'expiration ; le wall lock peut rester affiché alors
  que le verrou est libre. L'acquisition explicite fonctionne (takeover).
- **Destroy différé** : `EditDocumentPage.svelte:251-258`,
  `EventDocumentEditPage.svelte:297-306` — `onDestroy` attend `pendingBegin` ;
  si l'acquire ne résout jamais, la souscription et la closure survivent.
- **Garde de sortie conditionnée au bail** : `EditDocumentPage.svelte:285-295`,
  `RecipeEditPage.svelte:770-777` — après takeover ou `error`, plus
  d'avertissement `beforeunload` malgré des saisies non sauvegardées.
- **Parsing de date PB** : `pb-locks.ts:81` (`isLockExpired`) et `:153`
  utilisent `new Date("YYYY-MM-DD HH:mm:ss.SSSZ")`, format non ISO strict.
  V8/Firefox l'acceptent, Safari peut rendre `Invalid Date` → un verrou expiré
  serait traité comme actif.

## Impact

Aucun n'est une faille de sécurité ni une corruption de données. Les deux
premiers sont des incohérences de contrat, le troisième une perte de saisie
produit, les suivants de l'ergonomie ou une compatibilité navigateur à vérifier.

## Reco

Traiter par ordre de coût : jeton sur `handleUnlinkEvent` et `return true` après
écriture acquise (deux hunks) ; confirmation avant `retryAcquisition` ;
timer d'expiration local ou `getLock` au clic ; `destroy()` immédiat en
`onDestroy` ; garde de sortie sur `isDirty` seul ; helper de parsing de date PB
partagé (vérifier Safari en click-through).
