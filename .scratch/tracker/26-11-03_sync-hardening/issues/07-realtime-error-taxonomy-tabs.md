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
- [x] Un 403 de transport résiduel déclenche **une seule** récupération bornée par session ; elle n'écrit aucun statut — le resync de constatation tranche (`connected` si rétabli, `realtime-unavailable` sinon). Un second 403 logue sans nouvelle fermeture : pas de boucle, pas de rechargement forcé.
  _Vérifié : `session-orchestrator.test.ts` § « récupération bornée d'un 403 realtime » (réussie → `connected` au resync suivant ; règle refusée → `realtime-unavailable` ; second 403 → une seule fermeture) + `pb-collection-subscribe.test.ts` (classification `RealtimeAuthMismatchError`). Filet des 403 de re-soumission SDK : deux resyncs consécutifs constatent une déclaration enregistrée non vivante → une récupération._
- [x] Les tests qui épinglaient l'ancienne classification (400 = session expirée, 403 = injoignable) sont re-ciblés.
  _Aucun test existant n'épinglait ces deux cas (le seul `400` testé était celui d'`authRefresh`, toujours valide) : les comportements neufs sont couverts par des cas ajoutés._

## Commentaires

**Amendement (post-revue) — le statut n'est plus latté.** La première livraison
bornait la récupération ET figeait le statut : `realtime-unavailable` était
écrit inconditionnellement après le ré-armement, et `performResync`/le verdict
de session court-circuitaient dès que `#realtimeAuthRecovered` était vrai —
« Temps réel indisponible » jusqu'au reload même si le direct était revenu.
L'ADR 0007 §8 dit « une récupération bornée, **puis** `realtime-unavailable` » :
c'est le fallback si le rétablissement échoue, pas un latch.

Correctif :

- `SyncParticipant` gagne un getter `realtimeLive` (vivacité réelle : socket
  haute **et** soumission acceptée). Les participants à collection l'implémentent
  par `isLive()` ; les topics custom (`user-topics`, `deletions`) par leur handle
  établi + socket. Les participants event-scoped l'exposent sans `setupRealtime`
  (le finding de ré-armement reste au backlog) et rendent `true` hors event
  ouvert / hors session : rien à maintenir, donc rien à dégrader.
- `connected` ⇔ resync complet **et** toutes les déclarations `realtimeLive`
  vivantes. Socket haute + souscription refusée par une règle →
  `realtime-unavailable`, jamais `connected`.
- `#realtimeAuthRecovered` ne borne plus que la **récupération** : une seule
  fermeture du transport par session. Après récupération, le statut écrit
  l'état **observé** — rétabli : rien (le prochain resync complet repasse à
  `connected`) ; dégradé : `realtime-unavailable`. Un second 403 logue et
  réécrit l'état observé, sans seconde récupération.

**Révision review P0 (03-11).** Le finding critique « la récupération 403 ne
ré-arme rien » est fermé par le protocole de reset complet (déclarations →
wipe SDK → signaux → ré-armement) ; la récupération n'écrit plus aucun statut
(décision validée) — le resync de constatation `realtime-recovery` tranche.
`performResync` ré-arme les signaux en préambule. L'assertion d'architecture
impose `setupRealtime ⇒ realtimeLive + resetRealtime`. Restent ouverts/différés :
discrimination des 403 de règle (P1, probe serveur), couverture des fetchs de
page par la suspension (ticket 08, doc corrigée), modèle `accepted` profond et
superviseur unique (backlog).

**Révision review P0.5 (03-11).** Critère du 403 reformulé pour refléter la
décision P0 : la récupération n'écrit rien, le resync de constatation écrit
`connected` ou `realtime-unavailable`. Ajouts : récupération bornée à la
session (`isAuthenticated` + `#sessionClosed` + génération de session, rejets
tardifs d'entrées oubliées non signalés) et filet des 403 de re-soumission SDK
(deux resyncs consécutifs constatent une déclaration enregistrée mais non
vivante, socket haute → même récupération bornée, une par session).
