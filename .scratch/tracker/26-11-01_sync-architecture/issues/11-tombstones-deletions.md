# 11: Tombstones `deletions` — serveur + canal lib

Type: feat
Status: ready-for-agent
Blocked by: 09

**Ce que ce ticket livre** : un delete (racine ou cascade — jusqu'à 7
collections) qui se produit pendant une coupure SSE se rattrape à la
reconnexion. Côté PocketBase, une collection tombstone `deletions` alimentée
post-commit par hooks ; côté app, un canal central dans la lib qui purifie
les tables locales à chaque tombstone reçue. Zéro couplage store.

**Détail** (spec §8.1-§8.2, ADR 0006, décisions tickets 01+03) :

- **Migration PB — collection `deletions`** : `targetCollection`,
  `targetId`, transporteurs de grant normalisés `users` (multi-relation,
  valeurs figées au delete, y compris invités), `teams` (multi-relation,
  valeurs figées), `event` (relation `events`, traversal temps réel),
  `publicData` (bool). Auth requise (pas de lecture anonyme).
- **Règle API unique (pôle déclaratif)** — celle de l'ADR 0006 / spec §8.1 :
  la logique de grant vit dans LA règle, pas en JS dupliqué par hook.
- **Hooks `onRecordAfterDeleteSuccess` post-commit** par collection syncée,
  mapping vérifié verbatim dans les migrations : `events` → users+teams ;
  `products`, `purchases`, `event_materiel` → event ; `teamdocs` → teams
  et/ou event ; `materiel` → users et/ou teams ; `materiel_loan` → users
  et/ou teams (**PAS event**) ; `share_links` → users ; `recipes` →
  publicData. Exclusions : `locks`, `ingredients`/`categories` (delete
  impossible hors superuser), pas de hook sur `teams` (non syncée). Les
  cascades existantes produisent automatiquement les tombstones enfants.
- **Cron de purge 90 j** (aligné `epochFilter`).
- **Canal client dans la lib** : collection sync sur `deletions`
  (participant du registre `auth-scoped`, purgé aux transitions d'identité —
  les tombstones visibles dépendent du grant) ; à chaque tombstone reçue
  (delta ou SSE), purge de `targetId` dans la table résolue par
  `targetCollection`. La table `deletions` s'ajoute à `EnkaDB` (prochaine
  version Dexie, app-side).

**Critères d'acceptance :**

- [x] Delete racine event pendant SSE coupé → client reconnecté : event +
      enfants (products, purchases, event_materiel, teamdocs…) purgés sans
      fetch complet — preuve : `deletions-channel.test.ts` (delta initial,
      revalidation, SSE direct) + hook `events` (users+teams figés) ; cascade
      réelle à constater en click-through (findings différés).
- [x] Delete unitaire materiel par un autre user → purgé localement à la
      reconnexion (tombstone users/teams visible) — preuve :
      `deletions-channel.test.ts` (mapping `materiel` → `materiels`) + hook
      `materiel` (ownerUser/teamId).
- [x] La règle API laisse lire une tombstone aux mêmes gens qui voyaient le
      record vivant, pas aux autres (probe ou test règle) — preuve : probe PB
      0.37.5 (migration + sqlite) : règle unique list/view verbatim ADR 0006,
      mutations fermées ; relation pendante rejetée (400).
- [x] Purge d'identité vide aussi la table `deletions` locale — preuve :
      `deletions-channel.test.ts` « purge d'identité » (table vidée, SSE
      désabonné) + `purgeLocal` du canal.
- [x] Horizon 90 j : les tombstones plus vieilles sont purgées côté serveur —
      preuve : `cronAdd("purge_deletions", "0 3 * * *", …)` dans
      `tombstones.pb.js` (batch 500, `created < cutoff`), chargé sans erreur au
      boot du probe.
- [ ] Click-through deletes multi-users (deux navigateurs) ; `bun run check`
      + tests verts, une fois (log `/tmp/opencode`) — **gate verte** :
      198 fichiers 0 erreur 0 warning (`/tmp/opencode/check-11-tombstones.log`),
      suite 111 fichiers / 755 tests exit 0
      (`/tmp/opencode/tests-11-tombstones.log`) ; **passe humaine** pointeur
      `clickthrough.md` § Ticket 11 (delete racine event SSE coupé, delete
      materiel par autre user, deux navigateurs).
