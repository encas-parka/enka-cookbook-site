> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: light · Source: revue faible-refs / ticket 14 (04-11) · Ancre: scripts_dev/2-transform-data.ts :: resolveRelation

# Import : orphelins de références faibles encore résolus par `resolveRelation`

`2-transform-data.ts` passe encore les projections par `resolveRelation` :
un id orphelin (cible absente) devient `null` avec un warn. ADR 0010 rend
pourtant la référence faible légitime — la valeur orpheline doit survivre
comme snapshot et non être effacée.

Conséquence : un import d'archive peut perdre la provenance d'une projection
dont le matériel ou le prêt a disparu, alors que le schéma l'autorise.

Reco : décision de données — conserver la valeur remappée quand la cible
manque (avec log), ou assumer la perte et le documenter. Test de sortie : un
`event_materiel` orphelin importé garde son `sourceMaterielId`/`loanId`.
