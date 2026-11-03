# 08: Fetch — barrière d'identité et file par collection

Type: task

**What to build:** une passe de synchronisation partie avec l'identité précédente n'écrit plus rien après la purge — ni ligne, ni curseur. Les fetchs d'une même collection et d'un même périmètre sont sérialisés, et une remise à zéro de curseur ne peut plus être annulée par une passe en vol.

**Blocked by:** 07 — Temps réel : taxonomie d'erreur et transitions inter-onglets.

**Status:** done

**Surfaces :** moteur de fetch, orchestrateur de session, stores (retrait du gate de revalidation).

- [x] Un fetch lent en vol au moment d'un logout ne laisse ni ligne ni curseur après la purge. (`pb-collection-queue.test.ts` § purge d'identité; génération de collection revérifiée dans la transaction)
- [x] Un fetch initial complet et un delta simultanés sont sérialisés : aucun n'est annulé par l'autre, l'ordre est déterministe. (`pb-collection-queue.test.ts` : le delta part après le full et lit le curseur que celui-ci vient d'écrire)
- [x] Une remise à zéro de curseur passe par la même file et n'est pas écrasée par un curseur écrit juste après. (`pb-collection-queue.test.ts` : reset en attente de la passe en vol, curseur absent après les deux)
- [x] Le gate de revalidation par store disparaît ; les tests qui épinglaient « joindre au lieu de skipper » sont re-ciblés sur la file. (`revalidate-gate.ts` supprimé ; `event-scoped-store-join.test.ts`, `pb-sync-delta-realtime.test.ts`, `globalstate-login-hydration.test.ts` re-ciblés)
- [x] La garde d'identité est appliquée dans la transaction d'écriture et dans le handler temps réel. (`pb-collection-subscribe.test.ts` § purge pendant le handler SSE)
