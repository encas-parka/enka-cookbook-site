# 10: Fetch — équipes fantômes et suppressions publiques

Type: task

**What to build:** quitter ou perdre une équipe retire réellement ses données du cache local — elle ne réapparaît pas au démarrage depuis le stockage. Un visiteur finit par voir disparaître une recette supprimée, au plus tard au prochain démarrage.

**Blocked by:** 08 — Fetch : barrière d'identité et file par collection.

**Status:** ready-for-agent

**Surfaces :** store équipes, store recettes, handlers d'authentification, orchestrateur de session.

- [ ] Une équipe retirée côté serveur ne réapparaît pas au boot depuis le cache local.
- [ ] Les événements d'adhésion et de départ d'équipe déclenchent une revalidation du store d'équipes.
- [ ] Un visiteur : une recette supprimée disparaît au plus tard au prochain démarrage ou à l'expiration du curseur de session (24 h).
- [ ] La limite assumée est documentée : pas de suppression en temps réel pour un visiteur.
- [ ] Le test « équipe fantôme » et le test « delete public visiteur » passent sur le faux transport.
