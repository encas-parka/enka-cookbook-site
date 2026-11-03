# 07: Temps réel — taxonomie d'erreur et transitions inter-onglets

Type: task

**What to build:** un refus de permission n'est ni une session expirée ni une panne serveur, et un changement d'identité dans un autre onglet ne mélange jamais deux comptes. L'utilisateur est averti par un message explicite et garde la main (recharger ou se déconnecter).

**Blocked by:** 05 — Temps réel : cycle de vie, ré-armement et statut.

**Status:** ready-for-agent

**Surfaces :** orchestrateur de session, état d'authentification, modal d'authentification, barre de statut.

- [ ] 401 → session expirée ; 400 de validation → passe incomplète, jamais session expirée ; 403/404 → permission/introuvable, ni expiration ni panne ; réseau/5xx/408/429 → serveur injoignable.
- [ ] Changement externe même identité : sans effet ; déconnexion externe : déconnexion locale sans modal ; autre identité : suspension de l'orchestrateur et modal impératif à deux actions (recharger / se déconnecter).
- [ ] Pendant la suspension, aucun fetch ne part avec l'identité externe et aucune donnée externe n'entre dans le cache.
- [ ] Un 403 de transport résiduel déclenche une seule récupération, puis un statut dégradé loggué — pas de boucle, pas de rechargement forcé.
- [ ] Les tests qui épinglaient l'ancienne classification (400 = session expirée, 403 = injoignable) sont re-ciblés.
