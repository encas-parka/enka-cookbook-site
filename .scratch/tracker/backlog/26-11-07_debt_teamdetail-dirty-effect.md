> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `light` · Source: code review plan C (07-11) · Ancre: `svelte-app/src/lib/components/teams/TeamDetailModal.svelte:61-78`

# Dirty/save par `$effect` dans `TeamDetailModal`

`TeamDetailModal` initialise et recalcule `hasChanges` par deux `$effect` avec
recapture manuelle. `docs/ui-conventions.md` § Formulaires d'édition impose le
canon `$derived` sur une baseline (`LoanReturnForm.svelte`) : un effet ne re-court
qu'aux changements de champs, donc une baseline recapturée après save reste
invisible et `dirty` peut rester à `true` (bug LoanForm déjà corrigé).

Impact : bouton « Enregistrer » actif à tort après un save, ou dirty incorrect
si la team est remplacée en cours d'édition. Le défaut est antérieur au plan C ;
le hunk a été réécrit par le nettoyage `location`.

Reco : passer à un `$derived` (signature JSON de l'état vs baseline), recapturer
la baseline après `updateTeam`, et ajouter un test « save → dirty false ».
