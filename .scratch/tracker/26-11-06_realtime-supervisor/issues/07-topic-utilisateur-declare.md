# 07: `user_*` déclare

**What to build:** Le topic utilisateur cesse d'être un handle du store : il
devient une déclaration de session dont la clé porte l'identité. Les messages
d'équipe (`team_joined`, `team_left`, `team_updated`) gardent leurs effets
exacts, et le changement d'identité retire l'ancien topic au lieu d'empiler.

**Blocked by:** 05.

**Status:** done

- [x] Une identité établie déclare son topic utilisateur ; les trois messages
      d'équipe produisent les mêmes effets qu'aujourd'hui (resync des curseurs
      ou rafraîchissement des events, selon le cas).
- [x] Le reset d'identité retire le topic avant l'effacement de
      l'authentification.
- [x] Une même identité rétablie ne crée pas de seconde déclaration ; une
      identité différente n'écoute pas la session précédente.
- [x] Aucune livraison tardive du topic d'une session close n'est traitée.
- [x] Aucun handle propre au store ne subsiste pour ce topic.
