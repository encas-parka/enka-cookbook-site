# 07: Temps réel — taxonomie d'erreur et transitions inter-onglets

Type: task

**What to build:** un refus de permission n'est ni une session expirée ni une panne serveur, et un changement d'identité dans un autre onglet ne mélange jamais deux comptes. L'utilisateur est averti par un message explicite et garde la main (recharger ou se déconnecter).

**Blocked by:** 05 — Temps réel : cycle de vie, ré-armement et statut.

**Status:** done

**Surfaces :** orchestrateur de session, état d'authentification, modal d'authentification, barre de statut.

- [x] 401 → session expirée ; 400 de validation → passe incomplète, jamais session expirée ; 403/404 → permission/introuvable, ni expiration ni panne ; réseau/5xx/408/429 → serveur injoignable.
  _Vérifié : `session-orchestrator.test.ts` § « 400/403/404 — ni session expirée ni serveur injoignable » (6 cas, dont `response.code === 401` et le mélange 403 + réseau)._
- [x] Changement externe même identité : sans effet ; déconnexion externe : déconnexion locale sans modal ; autre identité : suspension de l'orchestrateur et modal impératif à deux actions (recharger / se déconnecter).
  _Vérifié : `globalstate-tab-identity.test.ts` (6 cas) + `IdentityConflictModal.test.ts` (6 cas, composant ADR 0004)._
- [x] Pendant la suspension, aucun fetch ne part avec l'identité externe et aucune donnée externe n'entre dans le cache.
  _Vérifié sur les chemins possédés par l'orchestrateur (`startSession`/`performResync`) ; la barrière de génération du moteur de fetch (stores event-scoped, pages) reste le ticket 08._
- [x] Un 403 de transport résiduel déclenche une seule récupération, puis un statut dégradé loggué — pas de boucle, pas de rechargement forcé.
  _Vérifié : `session-orchestrator.test.ts` § « récupération bornée d'un 403 realtime » + `pb-collection-subscribe.test.ts` (classification `RealtimeAuthMismatchError`)._
- [x] Les tests qui épinglaient l'ancienne classification (400 = session expirée, 403 = injoignable) sont re-ciblés.
  _Aucun test existant n'épinglait ces deux cas (le seul `400` testé était celui d'`authRefresh`, toujours valide) : les comportements neufs sont couverts par des cas ajoutés._
