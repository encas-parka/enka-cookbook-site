# 09: Fetch — fraîcheur, tombstone, curseur et périmètre de réconciliation

Type: task

**What to build:** le cache ne régresse jamais. Une réponse de lecture plus ancienne n'écrase pas une écriture confirmée, une suppression reçue n'est pas annulée par une réponse en vol, le curseur ne recule pas, et une passe de réconciliation ne purge que le périmètre réellement interrogé. Un déclencheur de resynchronisation arrivé pendant une passe est rejoué une fois, jamais perdu ni bouclé.

**Blocked by:** 08 — Fetch : barrière d'identité et file par collection.

**Status:** done

**Surfaces :** moteur de fetch, handler temps réel, options de fetch des événements, orchestrateur de session.

- [x] Une réponse strictement plus ancienne que le cache est ignorée ; l'égalité est écrite (le rejeu de frontière du curseur est préservé). (`pb-sync-delta-realtime.test.ts` : delta plus ancien ignoré, égalité écrite ; handler SSE re-ciblé sur la même règle)
- [x] Une ligne supprimée n'est pas réinsérée par une réponse en vol ; le drain suivant la retrouve absente. (`pb-collection-reconcile.test.ts` § tombstone locale ; `pb-sync-delta-realtime.test.ts` § tombstone ; la tombstone SSE est miroirée avant purge)
- [x] Le curseur ne recule jamais : un full qui ne renvoie que des enregistrements anciens ne l'abaisse pas. (`pb-sync-session-cursor.test.ts` : curseur monotone, relu dans la transaction d'écriture ; l'ancien test « guérison d'un curseur futur hérité » est inversé)
- [x] Un événement local hors de la fenêtre de fraîcheur (J-90 en réalité, `EVENTS_EPOCH_FLOOR_DAYS`) survit à une passe bornée ; la purge ne sort jamais du périmètre interrogé. (`reconcileFilter` ; `pb-collection-reconcile.test.ts` § event hors fenêtre, `EventsStore.#sessionFetchOptions`)
- [x] Un déclencheur arrivé pendant une passe est rejoué une fois ; un déclencheur arrivé pendant le rejeu est abandonné avec log, sans boucle. (`session-orchestrator.test.ts` : rejeu unique, pas de troisième passe)
