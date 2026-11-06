# 03: Conformité du transport réel (gate)

**What to build:** Les faits de l'ADR 0011 ont été mesurés sur PocketBase
0.37.5 ; le runtime est passé à 0.41.1. Ce ticket les re-mesure contre le vrai
`RealtimeService`, avec fetch et EventSource injectés, et épingle les
hypothèses dont dépend l'adaptateur. C'est la porte de 04 : un fait qui a
bougé rouvre le design avant d'écrire l'adaptateur, pas après.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] La suite tourne contre le vrai `RealtimeService` (fetch et EventSource
      injectés), sur le runtime courant, sans serveur distant.
- [ ] Elle épingle : un seul EventSource par client pour toutes les
      souscriptions.
- [ ] Elle épingle la forme du corps envoyé à `POST /api/realtime`
      (`clientId`, `subscriptions`) et la correspondance entre un topic
      souscrit et son entrée dans le corps, suffixe d'options compris.
- [ ] Elle épingle qu'une réponse `204` couvre la liste entière, sans accusé
      par topic.
- [ ] Elle épingle qu'un `4xx` de soumission rejette le lot sans déconnecter
      (`isConnected` inchangé, pas d'appel de déconnexion).
- [ ] Elle épingle qu'une reconnexion re-soumet la map entière, et qu'un
      `subscribe` rejeté laisse son listener dans la map.
- [ ] L'issue de lot que peut exposer l'adaptateur permet de savoir quels
      topics étaient dans le corps et si la réponse les a couverts.
- [ ] Un écart avec l'ADR est consigné par écrit et une décision est prise
      avant d'ouvrir 04.
