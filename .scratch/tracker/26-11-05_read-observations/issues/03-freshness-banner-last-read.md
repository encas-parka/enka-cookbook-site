# 03: La bannière de fraîcheur suit la dernière observation de lecture

Type: task

**What to build:** la bannière « Données du cache — dernière synchro : HH:MM »
suit la **dernière issue de lecture** au lieu du seul verdict de passe : un échec
de transport la lève, une lecture réussie l'éteint. L'horodatage reste celui de
la dernière passe **complète** ; une lecture de page ne l'avance pas.

**Blocked by:** 02 (le seam d'observation).

**Status:** ready-for-agent

**Surfaces :** `svelte-app/src/lib/stores/SyncFreshnessStore.svelte.ts`,
`svelte-app/src/lib/components/ui/SyncFreshnessBanner.svelte` (contrat et test),
`svelte-app/src/main.ts` (second abonné au seam),
`docs/adr/0009-cache-first-read-local-revision-and-error-channels.md` §6,
`SyncFreshnessBanner.test.ts`.

## Contexte mesuré

- `SyncFreshnessStore` ne connaît que les passes : `complete` avance
  l'horodatage et éteint `stale`, `incomplete` lève `stale`.
- Une navigation, un fetch de page réussi ou échoué ne passent pas par
  l'orchestrateur : la bannière ne bouge pas.
- Conséquence observée : pas de bannière sur une coupure pendant la navigation,
  bannière qui persiste après le retour de PB, y compris après navigation.
- La sonde de santé efface le badge mais ne lit aucune donnée : elle ne doit pas
  éteindre la bannière.

## Décisions

1. `SyncFreshnessStore.recordRead(outcome: "ok" | "transport-failure")` :
   - `transport-failure` → `#stale = true` ; si `#lastSyncAt` est nul, repli sur
     le curseur de `syncMeta` (`readCachedLastSyncAt`, déjà présent), protégé par
     la génération ;
   - `ok` → `#stale = false` ; `#lastSyncAt` **inchangé**.
2. `recordPass` est inchangé : une passe complète avance l'horodatage et éteint
   `stale` ; une passe incomplète lève `stale`.
3. Ordre : le verdict de passe est écrit après que tous les participants ont
   réglé ; il gagne donc sur les succès de lecture intermédiaires d'un resync.
4. La sonde de santé n'émet aucune observation de lecture (elle n'est pas un
   fetch) ; le badge peut donc être muet alors que la bannière reste levée — les
   deux disent des vérités différentes.
5. Le succès qui éteint la bannière est le **succès de lecture** (fetch terminé et
   transaction Dexie committée), pas un 2xx d'écriture.
6. Le texte et l'horodatage ne changent pas : « dernière synchro » reste la
   dernière passe complète. On ne prétend pas que tous les périmètres sont frais.

## Critères

- [ ] `recordRead("transport-failure")` lève `isStale` (avec horodatage connu),
      `recordRead("ok")` l'éteint sans changer `lastSyncAt` (test unitaire).
- [ ] Cold boot hors ligne avec curseur en cache : un échec de lecture lève la
      bannière via le repli `syncMeta` (test).
- [ ] Sans cache datable, l'échec de lecture reste silencieux (contrat existant
      conservé).
- [ ] Un resync où un participant échoue : la bannière reste levée après la passe
      malgré les succès intermédiaires (test d'ordre).
- [ ] La sonde de santé ne touche pas `SyncFreshnessStore` (test/architecture).
- [ ] `SyncFreshnessBanner.test.ts` : contrat amendé (apparition sur échec de
      lecture, disparition sur succès, priorité de la passe complète).
- [ ] ADR 0009 §6 amendé : la bannière est un indicateur de dernière observation,
      pas un miroir de passe.
- [ ] `bun run check`, `bun run test` verts.
