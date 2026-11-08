> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: light · Source: run superviseur temps réel (26-11-06), revue finale · Ancre: svelte-app/src/lib/db-sync/read-observations.ts

# Lectures `pb-invitations` / `pb-locks` hors du seam d'observation

Le seam `read-observations` refuse une lecture de page sans observation datée —
mais seulement pour les lectures qui passent par `runFetch`. Deux familles
lisent en direct, hors seam : les invitations (`services/pb-invitations.ts`) et
les verrous (`services/pb-locks.ts`). Le module le documente lui-même. La
famille `teams` est sortie de cette limite avec le plan C (ADR 0012) : ses
fulls et deltas passent par `runFetch`.

Conséquence : un échec de transport sur ces lectures n'alimente pas le statut
`unreachable` ; il ne se constate qu'au classement de la passe suivante, ou pas
du tout pour un verrou.

Reco : router ces lectures par le seam (ou par un seam frère) — les deux sont
de la même forme, un seul chantier. Test de sortie : une lecture `pb-invitations`
ou `pb-locks` en échec allume le badge « Serveur indisponible ».
