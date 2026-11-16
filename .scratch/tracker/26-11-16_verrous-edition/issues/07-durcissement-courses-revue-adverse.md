Type: bug
Status: resolved
Depends on: T1–T4 (primitive et pages migrées)

# Durcissement des courses du bail — revue adversariale

## Constat

Revue adversariale après T1–T5, calibrée sur les parcours humains (pas de
scénario d'abus : les règles PB refusent déjà l'écriture d'un verrou tiers
actif). Findings retenus :

- **B1** `end()` n'incrémentait pas la génération : une acquisition en vol
  résolue après la fermeture rouvrait le bail et armait un heartbeat fantôme
  (`edit-lock.svelte.ts:354-373` + `:249-265`). Les tests P2/P2b masquaient la
  course (résolution avant `end()`, ou `begin()` intermédiaire).
- **B2** `releaseLock` ignorait le propriétaire : un release tardif d'une
  ancienne instance (même compte) pouvait effacer le verrou rafraîchi par la
  nouvelle (`pb-locks.ts:173-199`, `edit-lock.svelte.ts:394-398`). La règle PB
  ne protège pas ce cas, les deux instances partageant le même `auth.id`.
- **M1** la lecture initiale `getLock` partait hors file : revenue après un
  acquire, elle pouvait tuer un bail naissant (`:143-180`, `:339`).
- **M3** après une veille plus longue que le TTL, l'autosave pouvait écrire
  avant le refresh de visibilité, et la recette n'avait aucun refresh
  (`EventEditPage.svelte:423-469`, `RecipeEditPage.svelte`).
- **M4** une sauvegarde de recette réussie suivie d'une perte de bail
  laissait un dirty fictif, un toast orphelin et aucune navigation
  (`RecipeEditPage.svelte:493-497`).
- **M5** un refus de droits (`RecordWriteDeniedError`) laissait le bail et son
  heartbeat vivants, bloquant la ressource (`RecipeEditPage.svelte:517-525`).
- **m3** `canEdit` désactivait les champs pendant l'acquisition et l'autosave ;
  un champ focalisé perdait le focus (`EventEditPage.svelte:223-231`).
- **m1** un refresh en vol dont le bail mourait entre-temps réacquérait le
  verrou sans le rendre (`edit-lock.svelte.ts:273-291`).
- **M6** le harnais de test violait le contrat : `releaseLock` résolvait
  `undefined`, l'unsubscribe ne retirait pas le callback
  (`harness/locks-control.ts:98-107`, `:57-67`).

## Correctifs

- **Primitive** : `end()` incrémente la génération ; la lecture initiale passe
  par `runQueued` ; `sessionIsRemote` mémorise la nature de la session (un flip
  réseau → smart libère quand même) ; `remoteUpdated` porte l'`updated` du
  dernier acquire possédé ; `refresh()` est idempotent sur
  `LOCK_HEARTBEAT_MS` ; un refresh orphelin ne libère que si la mort vient
  d'une observation, pas d'une fin de session ; `end()`/`destroy()` libèrent
  dès que `remoteUpdated` existe.
- **Service** : `releaseLock(resourceId, userId, expectedUpdated?)` lit le
  record et n'écrit que si le propriétaire correspond et que `updated` n'a pas
  bougé.
- **Pages** : refresh avant toute écriture (les 4 pages) ; `visibilitychange`
  câblé sur la recette ; sauvegarde recette acquise même si le bail meurt
  pendant l'aller-retour ; refus de droits → `end()` ; champs d'event non
  désactivés pendant `acquiring`/`isBusy`.
- **Harnais** : `releaseLock` conforme (`{ok:true,freed:true}`), unsubscribe
  effectif.

## Tests ajoutés

- `edit-lock.test.ts` : P2c (`end()` seule pendant acquisition), P9d (refresh
  orphelin par takeover), P9e (refresh idempotent), P11/P11b (flip
  réseau ↔ smart), P13 (lecture initiale sérialisée).
- `pb-locks.test.ts` : release d'autrui, `updated` divergent, `updated`
  attendu.
- `EventEditPage.lock-lifecycle.test.ts` : M3 (autosave après réveil, refresh
  avant écriture).
- `RecipeEditPage.lock-lifecycle.test.ts` : lecture initiale sérialisée,
  écriture acquise malgré le takeover, refus de droits → release.

## Critères d'acceptation

- Suite complète verte (1877 tests), `bun run check:app` sans erreur.
- Aucun scénario d'abus ajouté au périmètre : les règles PB restent la garde
  serveur.
- Points différés (jeton sur `handleUnlinkEvent`, faux négatif d'autosave,
  retry destructeur, observation expirée, destroy différé, garde de sortie,
  parsing de date PB) : backlog `26-11-16_bug_verrous-finitions-revue-adverse`.
