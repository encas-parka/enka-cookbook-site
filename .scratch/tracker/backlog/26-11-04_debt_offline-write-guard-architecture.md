> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `conditional` · Source: review intermédiaire puis finale sync-hardening (04-11) · Ancre: `svelte-app/src/lib/utils/write-guard.svelte.ts` (`isOnline`, `allowWrite`) ; ~40 sites `allowWrite` ; tests composants limités à `EventTodoModal` et `CreateCategoryModal`

# Garde d'écriture hors ligne : règle dispersée dans chaque handler

ADR 0009 §5 a choisi une garde app-side (`allowWrite`) appelée en tête de
chaque handler d'écriture. L'audit du ticket 13 a trouvé un handler oublié
(`EventTodoModal.handleBulkSave`), corrigé — mais la règle reste portée par
la mémoire du développeur sur ~40 sites, avec deux tests composants
seulement. ADR 0004 exige un test pour chaque écriture déclenchée depuis
l'UI.

Conséquence : un nouveau bouton d'écriture peut oublier la garde ; le
harnais ne le voit pas.

Options : (a) déplacer la garde au seam d'écriture des stores (une règle,
un test) ; (b) garder l'UI et ajouter un test structurel/lint des handlers
d'écriture ; (c) accepter et documenter la discipline. Décision à prendre
avant d'ajouter des surfaces d'écriture.
