# 13: Lecture — canaux d'erreur et bannière de fraîcheur

Type: task

**What to build:** une panne de transport ne remplace jamais le contenu. Chaque information a un seul canal : la barre de statut pour la connectivité, une bannière discrète pour la fraîcheur, un toast pour une action, une alerte de page pour un contenu non rendable, un écran fatal pour le boot. Le message technique n'atteint jamais l'utilisateur.

**Blocked by:** 11 — Lecture : cache-first et verdict d'initialisation.

**Status:** ready-for-agent

**Surfaces :** stores (état d'erreur), pages, application racine, barre de statut et bannière, helper de messages.

- [ ] Une erreur de transport ne remplace jamais le contenu ; le cache reste affiché.
- [ ] L'état d'erreur d'un store est effacé au début de chaque passe et au succès ; une erreur collante disparaît sans rechargement.
- [ ] Une erreur d'un store de page ne s'affiche pas sur les autres pages ; l'erreur globale authentifiée disparaît (seul le boot fatal garde un écran d'erreur).
- [ ] Une information = un canal ; l'état connecté reste silencieux ; aucun toast pour une erreur de synchronisation.
- [ ] La bannière de fraîcheur n'apparaît que si les données sont réellement périmées, affiche « Dernière synchro : HH:MM », et disparaît dès qu'une passe réussit.
- [ ] « Something went wrong. » n'atteint jamais l'utilisateur ; les messages sont adaptés à la nature de l'échec (réseau, permission, introuvable, serveur, session).
- [ ] Hors ligne : lecture, navigation, recherche et filtres restent possibles ; les écritures sont désactivées avec un message explicite.
- [ ] Les composants porteurs d'un contrat d'affichage sont couverts par des tests de composants.
