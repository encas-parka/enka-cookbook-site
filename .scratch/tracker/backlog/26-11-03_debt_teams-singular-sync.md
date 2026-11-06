> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `light` · Source: grilling D2 (26-11-03) · Ancre: svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts :: `#loadTeams`, `setupRealtime`

- `teams` échappe à `createSyncCollection` : `getFullList` manuel, une déclaration SSE `teams/*` détenue par la session (`NativeTeamsStore :: setupRealtime`, plus de `subscribe` app-side), et une table `nativeTeams` qui stocke une forme **enrichie** (membres développés), pas le record brut. Le store tient deux copies (carte mémoire + Dexie) et purge les fantômes à la main — cette singularité ressemble à une dette de refacto, pas à un choix.
- Impact : la mécanique de sync (curseur, delta, SSE, reconcile) est répliquée à la main ; chaque évolution du moteur de fetch doit l'être aussi. Source historique des fantômes F7.
- Depuis le ticket 08 : le store garde en plus une **file locale** `#revalidateChain`, parce que le retrait du gate par store n'avait pas de remplaçant moteur pour `teams` (hors `createSyncCollection`, ADR 0008 §8). La régularisation doit la supprimer avec le reste de la mécanique manuelle.
- Reco : trancher entre (a) un participant `createSyncCollection` doté d'un hook `transform` (record brut → forme enrichie) et (c) une table brute `teamsRaw` + dérivation dans le store. Bloqué tant que la lib n'a pas de `transform`. Test de sortie : équipe retirée côté serveur → absente après reload.
