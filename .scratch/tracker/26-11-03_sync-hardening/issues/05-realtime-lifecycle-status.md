# 05: Temps réel — cycle de vie, ré-armement et statut

Type: task

**What to build:** la connexion temps réel appartient à la session. Elle se ferme avant la purge au logout, ne survit jamais à un changement d'identité, se ré-arme d'elle-même après une coupure, et son état est affiché sans ambiguïté (« Temps réel indisponible », jamais « connecté » quand le transport est bas). Le contrat de sousscription distingue « enregistrée » (elle existe) de « vivante » (transport connecté et dernier envoi accepté).

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

**Surfaces :** cœur temps réel, registre de souscriptions, orchestrateur de session, état d'authentification, barre de statut.

- [ ] Logout puis login B dans le même onglet : aucune donnée de A ne reste visible, aucune souscription de A ne subsiste, B reçoit une modification SSE sans rechargement.
- [ ] L'ordre du teardown est vérifiable : désabonnement → purge du cache → fermeture du transport → effacement de l'authentification ; un événement émis pendant la séquence n'atterrit pas dans le cache.
- [ ] Une souscription rejetée laisse l'état « non enregistrée », ne produit aucune promesse non gérée, et le prochain resync la ré-arme.
- [ ] Le ré-armement est idempotent : une souscription déjà enregistrée n'est jamais re-souscrite ; un retour réseau ou d'onglet rétablit le direct.
- [ ] Le statut « Temps réel indisponible » apparaît quand le transport est bas alors que HTTP fonctionne, et disparaît au rétablissement ; l'état connecté reste silencieux.
- [ ] Aucun cinquième déclencheur de resync n'est ajouté ; la limite « redémarrage serveur sans événement » est documentée.
