# 08: Fetch — barrière d'identité et file par collection

Type: task

**What to build:** une passe de synchronisation partie avec l'identité précédente n'écrit plus rien après la purge — ni ligne, ni curseur. Les fetchs d'une même collection et d'un même périmètre sont sérialisés, et une remise à zéro de curseur ne peut plus être annulée par une passe en vol.

**Blocked by:** 07 — Temps réel : taxonomie d'erreur et transitions inter-onglets.

**Status:** ready-for-agent

**Surfaces :** moteur de fetch, orchestrateur de session, stores (retrait du gate de revalidation).

- [ ] Un fetch lent en vol au moment d'un logout ne laisse ni ligne ni curseur après la purge.
- [ ] Un fetch initial complet et un delta simultanés sont sérialisés : aucun n'est annulé par l'autre, l'ordre est déterministe.
- [ ] Une remise à zéro de curseur passe par la même file et n'est pas écrasée par un curseur écrit juste après.
- [ ] Le gate de revalidation par store disparaît ; les tests qui épinglaient « joindre au lieu de skipper » sont re-ciblés sur la file.
- [ ] La garde d'identité est appliquée dans la transaction d'écriture et dans le handler temps réel.
