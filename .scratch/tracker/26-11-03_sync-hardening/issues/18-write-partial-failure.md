# 18: Écriture — échec partiel explicite et compteurs exacts

Type: task

**What to build:** quand une écriture volumineuse ne tient pas dans une transaction et qu'un lot échoue, l'utilisateur apprend exactement ce qui a été enregistré et ce qui ne l'a pas été. Un nouvel essai ne recrée pas ce qui existe déjà et n'écrase pas ce qui a changé entre-temps.

**Blocked by:** 16 — Écriture : lot multi-collections atomique ; 17 — Écriture : ids client et clé d'intention.

**Status:** ready-for-agent

**Surfaces :** primitives bulk, store produits, modal d'achat groupé, todos d'événement.

- [ ] L'échec d'un lot remonte une erreur typée portant le committé réel (enregistrements et position de l'échec).
- [ ] Un achat groupé partiel ne renvoie jamais un faux succès : `success: false` avec des compteurs égaux au commit réel.
- [ ] Le message affiché à l'utilisateur distingue clairement les lignes enregistrées des lignes manquantes.
- [ ] Le rejeu pré-filtre les identifiants déjà présents et n'envoie que les manquants ; aucun `upsert` de rejeu n'écrase l'existant.
- [ ] Aucune compensation destructive (re-suppression de lots committés) n'est introduite.
- [ ] Les compteurs d'un achat groupé réussi restent exacts (produits, achats, dépense).
