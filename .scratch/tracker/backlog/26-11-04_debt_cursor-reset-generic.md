> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `light` · Source: review finale sync-hardening (04-11) · Ancre: `docs/adr/0008-fetch-engine-concurrency-and-perimeter.md` (Conséquences) ; `svelte-app/src/lib/db-sync/registry.ts`

# `resetCursor` n'est pas une sortie générique

ADR 0008 présentait `resetCursor` comme la sortie d'un curseur empoisonné.
L'API n'est exposée que pour `events`, `teamdocs`, `materiel` et
`materiel_loan` — pas pour `products`, `purchases`, `recipes` ni les
collections event-scoped. L'ADR a été reformulé pour ne plus surpromettre,
mais un curseur futur sur ces collections gèlerait les deltas sans recours
applicatif.

Reco : soit exposer un reset générique via le registre (capacité + resync
orchestré), soit acter que seules les quatre surfaces sont réparables et le
documenter par collection.
