# 10: Fetch — équipes fantômes et suppressions publiques

Type: task

**What to build:** quitter ou perdre une équipe retire réellement ses données du cache local — elle ne réapparaît pas au démarrage depuis le stockage. Un visiteur finit par voir disparaître une recette supprimée, au plus tard au prochain démarrage.

**Blocked by:** 08 — Fetch : barrière d'identité et file par collection.

**Status:** done

**Surfaces :** store équipes, store recettes, handlers d'authentification, orchestrateur de session.

- [x] Une équipe retirée côté serveur ne réapparaît pas au boot depuis le cache local. (`#loadTeams` purge `db.nativeTeams` des ids absents de la réponse ; `native-teams-store-ghost.test.ts`)
- [x] Les événements d'adhésion et de départ d'équipe déclenchent une revalidation du store d'équipes. (capacité `resetCursorAndSync` déclarée au registre — `teams` n'a pas de curseur, sa revalidation est le full qui purge ; pin `["events","materiel","materiel_loan","teamdocs","teams"]`)
- [x] Un visiteur : une recette supprimée disparaît au plus tard au prochain démarrage ou à l'expiration du curseur de session (24 h). (`sessionCursor: true` sur `recipes` ; `syncInitial` force le full, `syncRevalidate` reste delta et repasse full au TTL ; `recipes-store-session-cursor.test.ts`)
- [x] La limite assumée est documentée : pas de suppression en temps réel pour un visiteur. (`db-sync/README.md` § Session cursor ; ADR 0008 §8)
- [x] Le test « équipe fantôme » et le test « delete public visiteur » passent sur le faux transport.
