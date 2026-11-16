# versionLabel — nom d'utilisateur accentué rejeté à la duplication

> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: bug · Lane: quick-win · Urgence: light · Source: revue de code du lot droits-recettes-event (16-11-2026) · Ancre: svelte-app/src/lib/routes/RecipeEditPage.ts:410

La duplication compose `v{n} - {userName}` ; la validation `versionLabel`
(`^[a-zA-Z0-9\s\-]+$`) refuse les accents alors que celle du titre les accepte
(`:377`). Une duplication par « Mélanie » échoue donc à l'enregistrement. Les
labels de fork sont déjà translittérés (`eventNameSlug`, `recipe-event-sharing.ts`) ;
reco : aligner la regex `versionLabel` sur celle du titre (même jeu de caractères
accentués), plutôt que d'ajouter une seconde normalisation côté données.
