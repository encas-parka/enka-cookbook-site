> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: someday · Source: revue standards lot emprunts 13-11 · Ancre: svelte-app/src/lib/components/teamMatos/MaterielCard.svelte:94

- **Constat** : plusieurs cartes cliquables portent `role="button"` + `tabindex` sur un conteneur qui contient déjà des boutons ou contrôles interactifs (`TeamCard`, `MaterielCard`, `EventMaterielCard`, `ProductCard`). `EventCard` est passée au bouton superposé (`absolute inset-0`, actions en `relative`), conformément à l'invariant 9 de `docs/ui-conventions.md`.
- **Impact** : structure ARIA invalide (contrôles imbriqués), double annonce lecteur d'écran, ordre clavier ambigu ; chaque nouvelle action dans une carte rouvre le risque.
- **Reco** : appliquer le patron d'`EventCard` au contact, en commençant par `MaterielCard` et `TeamCard` ; un test composant par carte pour l'ouverture et la non-propagation. Décision d'architecture : généraliser ou documenter l'exception.
