> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `light` · Source: grilling D2 (26-11-03) · Ancre: svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts :: `#loadTeams`, `setupRealtime`

- `teams` échappe à `createSyncCollection` : `getFullList` manuel, `subscribe("*")`, et une table `nativeTeams` qui stocke une forme **enrichie** (membres développés), pas le record brut. Le store tient deux copies (carte mémoire + Dexie) et purge les fantômes à la main — cette singularité ressemble à une dette de refacto, pas à un choix.
- Impact : la mécanique de sync (curseur, delta, SSE, reconcile) est répliquée à la main ; chaque évolution du moteur de fetch doit l'être aussi. Source historique des fantômes F7.
- Reco : trancher entre (a) un participant `createSyncCollection` doté d'un hook `transform` (record brut → forme enrichie) et (c) une table brute `teamsRaw` + dérivation dans le store. Bloqué tant que la lib n'a pas de `transform`. Test de sortie : équipe retirée côté serveur → absente après reload.
