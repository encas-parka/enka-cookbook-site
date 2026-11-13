> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: someday · Source: revue standards lot emprunts 13-11 · Ancre: svelte-app/src/lib/components/dashboard/EventCard.svelte:60, svelte-app/src/lib/components/teamMatos/MaterielCard.svelte:94

- **Constat** : plusieurs cartes cliquables portent `role="button"` + `tabindex` sur un conteneur qui contient déjà des boutons ou contrôles interactifs (`EventCard`, `TeamCard`, `MaterielCard`, `EventMaterielCard`, `ProductCard`). `LoanCard` est passée au bouton superposé (`absolute inset-0`, actions en `relative`), désormais acté par l'invariant 9 de `docs/ui-conventions.md`.
- **Impact** : structure ARIA invalide (contrôles imbriqués), double annonce lecteur d'écran, ordre clavier ambigu ; chaque nouvelle action dans une carte rouvre le risque.
- **Reco** : appliquer le patron de `LoanCard` au contact, en commençant par `MaterielCard` et `TeamCard` ; un test composant par carte pour l'ouverture et la non-propagation. Décision d'architecture : généraliser ou documenter l'exception.
