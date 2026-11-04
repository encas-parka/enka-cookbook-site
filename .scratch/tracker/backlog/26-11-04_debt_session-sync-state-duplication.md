> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `conditional` · Source: review finale sync-hardening (04-11), axe Standards · Ancre: `svelte-app/src/lib/stores/{EventsStore,RecipesStore,TeamdocsStore,MaterielStore,NativeTeamsStore}.svelte.ts` (`syncFailed`, `retry`, `#runWithLoading`, garde `uid`) ; pages `DocumentListPage`, `EventDocumentsPage`, `LoansPage`, `MaterielPage`, `RecipesListPage`, cartes dashboard

# `syncFailed` / `retry()` / rendu vide : duplication entre stores et pages

Le ticket 13 a introduit un état de synchronisation vérifiable (`syncFailed`
null/false/true), un `retry()` et un rendu « chargement / vide légitime /
non chargé ». Chaque store de session le réimplémente (~25 lignes) et chaque
page recopie le même ternaire de template. `ProductsStore` diverge déjà
(rejet synthétique dans le wrapper de registre).

Conséquence : un nouveau store de session doit recopier le contrat, et deux
pages peuvent diverger sur ce qu'elles affirment quand le cache est vide.

Reco : helper `createSyncState()` (état + `retry` + garde d'identité) et
composant `SyncEmptyState` (vide vs non chargé + relance), consommés par les
stores/pages de session. Test de sortie : un nouveau store ne recopie ni
l'état ni le template.
