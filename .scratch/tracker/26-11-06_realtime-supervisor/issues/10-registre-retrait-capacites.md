# 10: Registre : retrait des capacités realtime

**What to build:** Le registre de synchronisation ne décrit plus le temps réel.
Les quatre capacités realtime quittent son contrat ; les participants ne
déclarent plus que leurs propriétés de données (cache, fetch, revalidation,
purge, réparation de curseur). C'est la contraction : les appelants ont déjà
basculé en 09, l'API morte peut disparaître.

La bascule de 09 laisse un passage d'armement à l'ouverture de session
(`#armRealtimeDeclarations`, qui boucle encore sur `setupRealtime`) : il tombe
avec la capacité. **Sa relocalisation fait partie de ce ticket** — soit les
déclarations naissent du chemin de données des participants (leurs
`loadCache`/`syncInitial`/`subscribe`), soit le passage reste mais sans
capacité de registre. L'arbitrage se fait par la mesure : boot, login et
transitions de scope doivent continuer de déclarer toutes les portées de
session.

**Blocked by:** 09.

**Status:** done

- [x] Le contrat du registre ne porte plus les capacités de ré-armement, de
      reset, d'activité et de vivacité realtime.
- [x] Les participants de collection et les participants non-collection ne
      déclarent plus que leurs propriétés de données.
- [x] L'armement des déclarations à l'ouverture de session ne dépend plus
      d'une capacité realtime du registre, et boot/login/scopes déclarent
      toujours autant qu'avant.
- [x] Les assertions d'architecture sur les capacités realtime sont réécrites
      et vertes.
- [x] Le commentaire d'en-tête du registre ne décrit plus quatre registres et
      pointe vers le propriétaire unique.
- [x] Aucun code applicatif ne lit plus un état realtime par participant.
