> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: light · Source: revue de fin de run audit-suite-tests (13-11) · Ancre: svelte-app/src/lib/components/documents/EventDocumentsBloc.svelte

# EventDocumentsBloc inline sans test dédié

**Constat** — le bloc documents inline (filtre par tag, liens, bouton de
création) est monté dans `EventMaterielPage`, `EventProductsPage`,
`EventRecipesPage` et `EventTodosPage`. Les trois suites de pages Documents
couvrent l'onglet et l'éditeur, pas ce bloc. Le `[!]` du ticket 02 est justifié
par la suppression d'`EventDocumentsFieldset` par le WIP, mais la formulation
« déjà couverts » est plus large que la réalité.

**Impact** — le bloc inline peut régresser sans test ; la couverture
revendiquée par le run est supérieure à la couverture réelle.

**Reco** — ajouter un test composant/page du bloc inline (filtre tag, liens,
création) ou acter explicitement le gap. Ne pas restaurer le fieldset supprimé.
