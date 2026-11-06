> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `light` · Source: run superviseur temps réel (26-11-06), revue finale · Ancre: `svelte-app/src/lib/db-sync/read-observations.ts`

# Lectures hors du seam d'observation

Le seam `read-observations` refuse une lecture de page sans observation datée —
mais seulement pour les lectures qui passent par `runFetch`. Trois familles
lisent en direct, hors seam : les équipes (`NativeTeamsStore`), les invitations
et les verrous (`services/pb-locks.ts`). Le module le documente lui-même.

Conséquence : un échec de transport sur ces lectures n'alimente pas le statut
`unreachable` ; il ne se constate qu'au classement de la passe suivante, ou pas
du tout pour un verrou. Recoupe la dette `teams` (26-11-03_debt_teams-singular-sync.md)
par le premier chemin ; les deux autres sont indépendants.

Reco : router ces lectures par le seam (ou par un seam frère) quand la dette
`teams` sera régularisée — les trois sont de la même forme, un seul chantier.
