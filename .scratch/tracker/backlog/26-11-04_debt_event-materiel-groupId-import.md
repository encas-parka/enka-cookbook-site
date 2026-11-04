> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `light` · Source: audit schéma / ticket 14 (04-11) · Ancre: `scripts_dev/3-import-pb.ts` (`RELATION_FIELDS.event_materiel.groupId`), `pocketbase/pb_migrations/` (`event_materiel.groupId` en `text`)

# Import : `event_materiel.groupId` déclaré en relation alors que le schéma le type `text`

`3-import-pb.ts` liste `event_materiel.groupId` dans `RELATION_FIELDS`, ce
qui déclenche le remap relationnel de l'import, alors que le champ est un
`text` (référence faible, ADR 0010). Le remap produit bien un id PB, donc
l'anomalie est de **déclaration**, pas de valeur ; `validate-migration.ts` ne
liste pas ce champ.

Conséquence : la déclaration ment sur le schéma et peut masquer une vraie
relation lors d'un futur audit. Reco : retirer l'entrée de `RELATION_FIELDS`
(ou l'aligner sur le type réel) et vérifier qu'un import à blanc produit les
mêmes ids. Aucune migration de données attendue.
