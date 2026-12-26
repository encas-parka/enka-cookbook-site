# ADR 0010 — Références faibles : provenance historique en texte, liens vivants en relation

> Statut : accepté (03-11-2026).

> Règle opérante : `docs/pocketbase-flux-metier.md` § Relations vs références
> faibles.

## Contexte

La migration Appwrite → PocketBase a transformé mécaniquement les relations déclarées
côté Appwrite. Deux champs de `event_materiel` en ont hérité alors qu'ils n'ont **aucun
usage serveur** : `sourceMaterielId` (vers `materiel`) et `loanId` (vers
`materiel_loan`). Aucune règle API, aucun hook, aucun `expand`, aucun filtre ne les
traverse ; leur seul usage est client — clé d'appariement dans `syncFromLoan`, filtre dans
`#removeItemAndUpdateLoan`.

Détacher ces projections avant une suppression serait une écriture préalable dans une
autre transaction que le delete : si le delete échoue ensuite, le lien est coupé sans
snapshot, donc irrécupérable. Le hook s'encombrerait en plus de distinguer prêt actif
et prêt historique pour une garantie dont l'application n'a pas besoin.

> **Correction (16-11, sonde sur 0.41.1)** : le refus de suppression dépend du flag
> `required`. Relation non requise (`cascadeDelete: false`) : mono → nullify, multi →
> retrait de l'id de la cible supprimée (204). Relation requise : 400 « not part of a
> required relation reference ». Le 400 observé au click-through venait donc d'un
> champ requis (ou d'un binaire antérieur), pas d'un refus généralisé. La décision
> ci-dessous (références faibles) reste inchangée.

## Décision

Trois arbitrages. La règle d'authoring, le patron de migration, la table des formes
et le comportement du hook sont intégralement dans `docs/pocketbase-flux-metier.md`
§ Relations vs références faibles.

1. **`sourceMaterielId` et `loanId` deviennent des champs texte** : les valeurs ne
   changent pas, seul le type de relation disparaît. Une migration de type est
   nécessaire (sauvegarde, remplacement du champ, restauration) ; les ids orphelins
   qu'elle rend possibles sont normaux.
2. **Règle d'authoring** : un id n'est une **relation** que si le serveur doit la
   traverser (règle, hook, filtre, `expand`) ou imposer une intégrité d'écriture.
   Sinon c'est une référence faible. Les corollaires par collection sont dans le
   doc porteur.
3. **La suppression d'un matériel ne dépend plus de ses projections** : le hook
   refuse un prêt actif et détache `storeIn`, mais un prêt clos ne bloque pas. Un id
   orphelin est une information, pas une erreur : la ligne garde son snapshot et
   l'existence se vérifie localement, sans requête serveur.

## Alternatives rejetées

- **Garder la relation et détacher avant le delete** : écriture destructive non
  atomique, lien irrécupérable si le delete échoue, hook plus complexe pour aucune
  garantie utile.
- **Garder la relation et refuser la suppression** : un matériel projeté une fois ne
  pourrait plus jamais être supprimé — impasse produit.
- **Cascade delete** : supprimerait la trace de l'événement, contraire au rôle
  d'historique de la projection.
- **Valider l'existence par un hook d'écriture** : réintroduit le couplage et la
  course que la référence faible élimine ; un id fantôme n'a pas d'effet visible.

## Conséquences

- Suppression d'un matériel et suppression d'un prêt découplées de leurs
  projections ; la branche « projection historique à détacher » du hook disparaît.
- La validation d'existence à l'écriture est perdue — assumée, les ids provenant de
  l'inventaire lu par l'app.
- Toute nouvelle collection se pose la question « relation ou référence faible » à
  l'authoring ; la règle et la table sont dans `docs/pocketbase-flux-metier.md`.
- Aucun script de nettoyage ne traite les ids orphelins comme une corruption.

## Amendement 26-12-2026 — `sourceMaterielId` et `loanId` lus côté serveur

Le contexte ci-dessus (« aucun usage serveur ») est historique : depuis
[ADR 0033](0033-projection-serveur-event-materiel.md), la projection
`event_materiel` des lignes de prêt est écrite par le planificateur serveur
`pocketbase/pb_hooks/lib/event-materiel-projection.js`, qui lit
`sourceMaterielId` (appariement allocation ↔ item de
`materiel_loan.materiels`) et `loanId` (provenance et sélection par prêt) ;
l'index `idx_event_materiel_loanId` sert la cascade d'équipe. Les deux champs
restent des références faibles texte (valeurs conservées, ids orphelins
tolérés : un événement passé garde la trace d'un `loanId` mort) ; les symboles
client cités (`syncFromLoan`, `#removeItemAndUpdateLoan`) n'existent plus. La
règle opérante vit dans `docs/pocketbase-flux-metier.md` §
`event_materiel.sourceMaterielId` et `loanId` et
`docs/pocketbase_collections.md` § Projection serveur `event_materiel`.
