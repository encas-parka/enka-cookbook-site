# 04: Docs, ADR et validation finale

Type: task

**Spec:** [`../spec.md`](../spec.md) §2.5, §5, §6.

**What to build:** documenter le nouveau contrat et prouver le lot :
ADR `teams` participant, docs db-sync/schéma, clôture des backlogs, check
complet, suite, cycles, `rg` de sortie, click-through.

**Blocked by:** 01, 02, 03 pour la validation. La partie docs/ADR peut être
rédigée en parallèle de 01 à partir de la spec.

**Status:** resolved (click-through vert le 07-11)

**Surfaces :** `docs/adr/0012-teams-sync-participant.md` (nouveau),
`docs/adr/0008-fetch-engine-concurrency-and-perimeter.md` (post-scriptum),
`svelte-app/src/lib/db-sync/README.md`,
`docs/svelte-app.md`, `docs/pocketbase_collections.md`,
`.scratch/tracker/backlog/26-11-03_debt_teams-singular-sync.md` (clos),
`.scratch/tracker/backlog/26-11-05_debt_reads-outside-observation-seam.md`,
`.scratch/tracker/backlog/26-11-06_debt_read-observations-hors-seam.md`.

- [x] ADR 0012 : décision table brute + vue dérivée + SSE refetch ; alternatives
      rejetées (`transform`, table enrichie, `usersLite`, `subscribe()` brut) ;
      conséquences et limites (`delete` manqué, `expand` périmé).
- [x] ADR 0008 §8 : post-scriptum « exception `teams` levée » pointant 0012.
- [x] `db-sync/README.md` : retirer les mentions de sync manuelle/table enrichie
      (L199, L228, L314), décrire `db.teams` + SSE revalidate.
- [x] `docs/svelte-app.md` : inventaire 13 collections, store pattern.
- [x] `docs/pocketbase_collections.md` : colonne sync `teams` = `TeamsStore`
      (createSyncCollection), table brute.
- [x] Backlog `26-11-03` supprimé (implémenté) ; `26-11-05`/`26-11-06` mis à
      jour : partie `teams` close, `pb-invitations`/`pb-locks` restent ouverts.
- [x] `bun run check`, `bun run test`, `bun run check:cycles` verts.
- [x] `rg` : plus de `nativeTeams`/`NativeTeamsStore` hors historique ; aucun
      `pb.collection("teams").getFullList/getOne` dans le store.
- [x] Click-through humain : équipe retirée côté serveur → absente après
      reload ; départ volontaire ; invitation owner/member ; badge serveur sur
      échec de lecture `teams`.

**Risque :** documenter l'état final avant que 02/03 soient livrés ; relire
l'ADR et les docs après le renommage.
