> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `conditional` · Source: review finale read-observations (05-11) · Ancre: `svelte-app/src/lib/db-sync/read-observations.ts`, `svelte-app/src/lib/stores/NativeTeamsStore.svelte.ts` (`#loadTeams`), `svelte-app/src/lib/services/pb-invitations.ts`, `svelte-app/src/lib/services/pb-locks.ts`

# Les lectures ponctuelles hors `runFetch` restent invisibles au badge

Le seam `read-observations` ne couvre que `runFetch`. `NativeTeamsStore`
(`getFullList` / `getOne`), `pb-invitations` et `pb-locks` lisent directement le
client : une panne de transport sur ces lectures n'allume pas « Serveur
indisponible » et n'arme pas la sonde. Les passes d'orchestrateur couvrent les
collections du registre, pas ces point reads.

Impact : badge muet alors qu'une action ponctuelle échoue ; la limite est
consignée dans `db-sync/README.md` (contrat du seam) depuis le ticket 02.

Reco : étendre l'émission au client (wrapper `pb.send`, ou helper partagé) ou
acter la limite. Test de sortie : une lecture `teams` en échec allume le badge.
Voir aussi `26-11-03_debt_teams-singular-sync.md` pour la sync manuelle de teams.
