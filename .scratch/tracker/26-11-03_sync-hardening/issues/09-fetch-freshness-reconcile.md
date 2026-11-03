# 09: Fetch — fraîcheur, tombstone, curseur et périmètre de réconciliation

Type: task

**What to build:** le cache ne régresse jamais. Une réponse de lecture plus ancienne n'écrase pas une écriture confirmée, une suppression reçue n'est pas annulée par une réponse en vol, le curseur ne recule pas, et une passe de réconciliation ne purge que le périmètre réellement interrogé. Un déclencheur de resynchronisation arrivé pendant une passe est rejoué une fois, jamais perdu ni bouclé.

**Blocked by:** 08 — Fetch : barrière d'identité et file par collection.

**Status:** ready-for-agent

**Surfaces :** moteur de fetch, handler temps réel, options de fetch des événements, orchestrateur de session.

- [ ] Une réponse strictement plus ancienne que le cache est ignorée ; l'égalité est écrite (le rejeu de frontière du curseur est préservé).
- [ ] Une ligne supprimée n'est pas réinsérée par une réponse en vol ; le drain suivant la retrouve absente.
- [ ] Le curseur ne recule jamais : un full qui ne renvoie que des enregistrements anciens ne l'abaisse pas.
- [ ] Un événement local hors de la fenêtre de fraîcheur (J-120) survit à une passe bornée ; la purge ne sort jamais du périmètre interrogé.
- [ ] Un déclencheur arrivé pendant une passe est rejoué une fois ; un déclencheur arrivé pendant le rejeu est abandonné avec log, sans boucle.
