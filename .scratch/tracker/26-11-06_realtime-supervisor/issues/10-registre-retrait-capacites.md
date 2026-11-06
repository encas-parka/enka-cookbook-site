# 10: Registre : retrait des capacités realtime

**What to build:** Le registre de synchronisation ne décrit plus le temps réel.
Les quatre capacités realtime quittent son contrat ; les participants ne
déclarent plus que leurs propriétés de données (cache, fetch, revalidation,
purge, réparation de curseur). C'est la contraction : les appelants ont déjà
basculé en 09, l'API morte peut disparaître.

**Blocked by:** 09.

**Status:** ready-for-agent

- [ ] Le contrat du registre ne porte plus les capacités de ré-armement, de
      reset, d'activité et de vivacité realtime.
- [ ] Les participants de collection et les participants non-collection ne
      déclarent plus que leurs propriétés de données.
- [ ] Les assertions d'architecture sur les capacités realtime sont réécrites
      et vertes.
- [ ] Le commentaire d'en-tête du registre ne décrit plus quatre registres et
      pointe vers le propriétaire unique.
- [ ] Aucun code applicatif ne lit plus un état realtime par participant.
