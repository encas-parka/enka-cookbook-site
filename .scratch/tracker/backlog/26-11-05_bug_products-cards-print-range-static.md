> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `bug` · Urgence: `light` · Source: review finale read-observations (05-11) · Ancre: `svelte-app/src/lib/components/eventProducts/ProductsCards.svelte` :: `formatedStartDateRange`, `formatedEndDateRange`

# L'en-tête d'impression des cartes produit est figé à la première lecture

Les deux libellés sont des `const` calculés une fois (`formatDateWdDayMonthShort`
appelé à l'évaluation du composant), pas des `$derived`. Quand la plage de dates
change sans remontage du composant — `#syncWithEventMeals` repose la plage —
l'en-tête d'impression (`print-only`) garde l'ancienne période.

Impact : impression d'un event avec une période obsolète. Visible uniquement à
l'impression ; le rendu écran utilise la plage courante.

Reco : passer les deux en `$derived`, et couvrir par un test composant
(changement de `dateStore` → texte d'impression mis à jour).
