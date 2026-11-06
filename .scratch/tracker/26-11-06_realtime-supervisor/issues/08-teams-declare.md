# 08: `teams/*` déclare

**What to build:** Les changements d'équipe arrivent par le superviseur au
lieu d'un handle écrit à la main, et déclenchent le même rafraîchissement
qu'aujourd'hui. Ce ticket ne touche **pas** la mécanique de fetch de `teams` :
la liste complète manuelle, la table enrichie et la file de revalidation
restent la dette séparée, bloquée sur un hook de transformation.

**Blocked by:** 05.

**Status:** ready-for-agent

- [ ] Un changement d'équipe reçu en direct rafraîchit les équipes comme
      aujourd'hui, par une déclaration au superviseur.
- [ ] Aucun handle de souscription ni compteur de génération propre au store
      ne subsiste.
- [ ] Le reset de session retire la déclaration ; une livraison tardive
      n'écrit pas dans un état d'identité close.
- [ ] Le fetch manuel, la forme enrichie en cache et la file de revalidation
      sont inchangés — ce ticket ne les migre pas.
- [ ] La dette de fetch reste fichée, avec son blocage (hook de
      transformation) et son test de sortie.
