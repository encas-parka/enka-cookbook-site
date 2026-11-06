# 11: Clôture : anciens protocoles, invariant, ADR

**What to build:** Le superviseur est le seul propriétaire des souscriptions
temps réel, et ce qui doit survivre au run est écrit avant que le dossier
disparaisse. Les chemins qui n'existaient que pour l'ancien protocole sont
supprimés (oubli de souscriptions, désabonnements globaux devenus morts,
remise à zéro des signaux). Le test d'architecture de 01 passe à son
inventaire final.

**Blocked by:** 10.

**Status:** ready-for-agent

- [ ] Aucune souscription temps réel hors du superviseur et de l'adaptateur,
      à l'exception nommée de `locks`.
- [ ] Les chemins morts de l'ancien protocole sont supprimés, sans laisser de
      fonction exportée que personne n'appelle.
- [ ] Le test d'architecture épingle le périmètre final et rougit sur un site
      nouveau non classé.
- [ ] L'ADR sur le cycle de vie realtime et celui sur les décisions liantes
      décrivent le design livré et les faits durables re-mesurés.
- [ ] Les docs de session et de schéma pointent les documents qui font foi,
      sans lien mort.
- [ ] Le dossier de run peut être fermé : rien de durable ne dépend de la spec
      éphémère.
