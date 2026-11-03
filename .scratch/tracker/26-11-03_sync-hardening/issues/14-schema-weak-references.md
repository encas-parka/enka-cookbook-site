# 14: Schéma — références faibles des projections

Type: task

**What to build:** les projections d'événement cessent d'être des liens vivants vers l'inventaire et l'emprunt : leurs identifiants de provenance deviennent du texte, au même titre que les noms et quantités déjà figés. Supprimer un matériel ou un prêt ne dépendra plus de lignes d'événement passées.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

**Surfaces :** migrations PocketBase, scripts d'import et de validation, types générés, documentation du schéma.

- [ ] Migration : `sourceMaterielId` et `loanId` des projections passent de relation à texte, valeurs conservées à l'identique, migration réversible.
- [ ] Le pipeline d'import et le script de validation ne déclarent plus ces champs comme relations ; la migration Appwrite → PocketBase reste fidèle.
- [ ] Les types générés sont régénérés et cohérents (chaînes, plus de type de relation).
- [ ] La documentation du schéma porte la règle « relation ou référence faible » et renvoie à l'ADR 0010.
- [ ] Aucun comportement visible pour l'utilisateur ne change.
- [ ] Un test d'import (ou probe) vérifie qu'une projection pointant vers un matériel est acceptée, et qu'un identifiant orphelin n'est pas une erreur.
