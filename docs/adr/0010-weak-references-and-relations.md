# ADR 0010 — Références faibles : provenance historique en texte, liens vivants en relation

Date : 2026-11-03 · Statut : accepté

## Contexte

La migration Appwrite → PocketBase a transformé mécaniquement les relations déclarées
côté Appwrite. Deux champs de `event_materiel` en ont hérité alors qu'ils n'ont **aucun
usage serveur** : `sourceMaterielId` (vers `materiel`) et `loanId` (vers
`materiel_loan`). Aucune règle API, aucun hook, aucun `expand`, aucun filtre ne les
traverse ; leur seul usage est client — clé d'appariement dans `syncFromLoan`, filtre dans
`#removeItemAndUpdateLoan`.

Or PocketBase refuse la suppression de tout record référencé par une relation
(`cascadeDelete: false`), indépendamment du flag `required` : constaté au click-through 11
sur un matériel projeté (`400 Failed to delete record. Make sure that the record is not
part of a required relation reference.`), sans FK SQLite — c'est un contrôle applicatif,
pas une contrainte de base. Un matériel ayant déjà servi dans un événement ne peut donc
être supprimé qu'après détachement de ses projections.

> **Correction (16-11, sonde sur 0.41.1)** : le refus dépend du flag `required`.
> Relation non requise (`cascadeDelete: false`) : mono → nullify, multi → retrait
> de l'id de la cible supprimée (204). Relation requise : 400 « not part of a
> required relation reference ». Le 400 du click-through 11 venait donc d'un
> champ requis (ou d'un binaire antérieur), pas d'un refus généralisé. La
> décision ci-dessus (références faibles) reste inchangée.

Ce détachement est une **écriture préalable**, dans une autre transaction que le delete :
si le delete échoue ensuite, le lien est coupé sans snapshot, donc irrécupérable. Il
complexifie aussi le hook (distinguer prêt actif et prêt historique) pour une garantie dont
l'application n'a pas besoin.

Le dépôt a déjà tranché ce genre de cas : `materiel_loan.materiels` est un JSON (les ids y
sont des clés, pas des arêtes), `recipes.ingredients` est un snapshot assumé au nom de
l'immuabilité des versions, `deletions.targetId` est du texte parce que la cible n'existe
plus par nature, et `materielName` / `ownerName` / `fromTeamName` sont des snapshots
d'affichage.

## Décision

1. `event_materiel.sourceMaterielId` et `event_materiel.loanId` deviennent des champs
   **texte** (références faibles). Les valeurs sont inchangées (mêmes ids) : la conversion
   est une migration de type (sauvegarde des valeurs, remplacement du champ, restauration),
   avec mise à jour des scripts d'import (`RELATION_FIELDS`, validation) et des types
   générés.
2. Règle d'authoring : un id est une **relation** seulement si (a) une règle API, un hook,
   un filtre ou un `expand` serveur doit le traverser, ou (b) une intégrité d'écriture doit
   être imposée par le serveur. Sinon c'est une **référence faible** en texte. Corollaires :
   `materiel.storeIn` reste une relation (contenance vivante, feature rangement prévue) ;
   `materiel_loan.materiels` reste un JSON ; `purchases.products` reste une relation
   (règles et traversée).
3. La suppression d'un matériel ne dépend plus d'aucune projection : le hook serveur
   refuse un prêt **actif** (`asked`/`accepted`) et détache les enfants `storeIn` tant que
   la feature rangement n'existe pas. Un prêt `completed`/`refused`/`canceled` ne bloque
   pas : le matériel est revenu, la trace vit dans le JSON du prêt.
4. Un id orphelin est une **information**, pas une erreur : la cible peut avoir disparu, la
   ligne d'événement reste valide avec son snapshot. L'existence se vérifie localement
   (Dexie), sans requête serveur.

## Alternatives rejetées

- **Garder la relation et détacher avant le delete** : écriture destructive non atomique,
  lien irrécupérable si le delete échoue, hook plus complexe pour aucune garantie utile.
- **Garder la relation et refuser la suppression** : un matériel projeté une fois ne
  pourrait plus jamais être supprimé — impasse produit.
- **Cascade delete** : supprimerait la trace de l'événement, contraire au rôle d'historique
  de la projection.
- **Valider l'existence par un hook d'écriture** : réintroduit le couplage et la course que
  la référence faible élimine ; l'affichage lit les snapshots, un id fantôme n'a pas
  d'effet visible.

## Conséquences

- Suppression d'un matériel découplée des projections ; suppression d'un prêt découplée de
  ses projections.
- Perte de la validation d'existence à l'écriture (assumée : les ids proviennent de
  l'inventaire lu par l'app ; un id fantôme ne casse rien).
- `syncFromLoan` et `#removeItemAndUpdateLoan` conservent leurs chaînes de
  recherche (`loanId` / `sourceMaterielId`) ; leurs écritures sont désormais
  groupées avec la mise à jour du prêt dans un lot multi-collections (ticket 20).
  La branche « projection historique à détacher » du hook de suppression
  disparaît.
- Toute nouvelle collection doit se poser la question « relation ou référence faible » à
  l'authoring ; la règle est consignée dans `docs/pocketbase-flux-metier.md` avec la
  migration.
- Le schéma produit des ids orphelins légitimes : aucun script de nettoyage ne doit les
  traiter comme une corruption.
