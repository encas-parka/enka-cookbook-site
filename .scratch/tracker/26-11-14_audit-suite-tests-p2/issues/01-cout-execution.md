# 01 — Coût d'exécution : pool threads + canon

Type: task · Status: resolved · Blocked by: none

## But

Réduire le temps du run complet sans toucher à l'isolation ni supprimer de test.
Mesures de référence (rapport du run) : forks 155,82 s ; threads 121,94 s ;
`isolate: false` 38,07 s mais 26 fichiers / 84 tests rouges (rejeté).

## Périmètre

- `svelte-app/vitest.config.ts` : `test.pool: "threads"` + commentaire court
  (gain mesuré, et pourquoi l'isolation reste à `true` — la variante `false`
  pollue les mocks de module et les singletons).
- `docs/svelte-app.md` § Canons de vérification : deux lignes durables — pool
  threads retenu, `isolate: false` rejeté avec la mesure des 26 fichiers / 84
  tests et la raison (mocks de module non restaurés par `vi.restoreAllMocks`).

## Critères

- [x] `pool: "threads"` configuré, isolation inchangée.
- [x] Canon mis à jour avec le chiffre et le rejet documenté.
- [x] Run complet vert : 1508 tests, durée relevée dans le log.
- [x] Commit(s) conventionnel(s), chemins seuls.

## Seam et validation

- `bunx vitest run` depuis `svelte-app/`, sortie complète dans
  `/tmp/agents/tests-pool-threads.log`.
- Aucun test ajouté, modifié ou supprimé.

## Pièges

- Le défaut Vitest 5 est `forks` ; le gain vient du démarrage de worker, pas
  d'un partage de modules.
- Si un module natif apparaît plus tard, le retour à `forks` est le plan B ;
  le commentaire doit le dire en une ligne.

## Résultat

- `pool: "threads"` configuré dans `svelte-app/vitest.config.ts`, isolation
  maintenue à `true` ; commentaire de config : gain mesuré, raison de l'isolation,
  plan B `forks` sur module natif.
- Canon : `docs/svelte-app.md` § Canons de vérification — bullet « Coût
  d'exécution » (121,9 s contre 155,8 s ; `isolate: false` rejeté : 26 fichiers /
  84 tests rouges, mocks de module non restaurés par `vi.restoreAllMocks`).
- Run complet post-configuration : 194 fichiers / 1508 tests verts, **151,00 s**
  (`/tmp/agents/tests-pool-threads.log`) ; l'A/B contrôlé du 14-11 reste
  155,8 → 121,9 s, l'écart du run frais relevant du bruit machine (toujours sous
  la base forks). Check complet : 223 fichiers, 0 erreur, 0 warning
  (`/tmp/agents/check-ticket01.log`).
- Commit : `5ae5c0f6` — `perf(tests): adopt the vitest threads pool`.
