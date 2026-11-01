# 15: Frontière UI — imports routes/components → services

Type: refactor
Status: ready-for-agent

**Ce que ce ticket livre** : plus aucun import direct du barrel db-sync
depuis la couche UI. Les 5 imports actuels passent par les services :
les pages d'authentification appellent des fonctions nommées de `pb-auth`,
la page de join passe par `pb-invitations`. La frontière lib → app devient
symétrique : la lib n'importe plus l'app (test du ticket 08), l'app UI
n'importe plus la lib qu'à travers services et stores.

**Détail** (spec §3.5) :

- `services/pb-auth.ts` : ajouter les fonctions dédiées utilisées aujourd'hui
  via le client brut — vérification d'email (demande + confirmation),
  changement de mot de passe, changement d'email (les flux de
  `ResetPassword.svelte:5`, `UserPage.svelte:5`, `VerifyEmailPage.svelte:9`
  et `EmailVerificationAlert.svelte:6`).
- `services/pb-invitations.ts` : exposer l'accès au cache joinLinks
  (marquer utilisé / déjà utilisé) consommé par `JoinPage.svelte:9` via
  `db` — la page ne touche plus Dexie.
- Rerouter les 5 imports ; aucun changement de comportement (wrapping pur).

**Critères d'acceptance :**

- [ ] `grep -r "db-sync" src/lib/routes src/lib/components` **hors
      `__tests__`** → 0 hit direct (0 import de barrel/client/table depuis
      la couche UI ; correction run 07-15 : 8 fixtures de `__tests__`
      importent pb/db du barrel — la frontière visée est production)
- [ ] Les 5 flux restent verts au click-through (reset password, vérif email,
      page compte, join, bannière de vérification)
- [ ] `bun run check` + tests verts, une fois (log `/tmp/opencode`)

**Note d'ordonnancement** : indépendant de tous les autres tickets sauf
`services/pb-auth.ts`, partagé avec le ticket 10 (re-auth) — ne pas les
tourner en parallèle.
