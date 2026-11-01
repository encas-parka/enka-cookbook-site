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

- [ ] Delete racine event pendant SSE coupé → client reconnecté : event +
      enfants (products, purchases, event_materiel, teamdocs…) purgés sans
      fetch complet
- [ ] Delete unitaire materiel par un autre user → purgé localement à la
      reconnexion (tombstone users/teams visible)
- [ ] La règle API laisse lire une tombstone aux mêmes gens qui voyaient le
      record vivant, pas aux autres (probe ou test règle)
- [ ] Purge d'identité vide aussi la table `deletions` locale
- [ ] Horizon 90 j : les tombstones plus vieilles sont purgées côté serveur
- [ ] Click-through deletes multi-users (deux navigateurs) ; `bun run check`
      + tests verts, une fois (log `/tmp/opencode`)
