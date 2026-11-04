> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `conditional` · Source: review finale sync-hardening (04-11) · Ancre: `svelte-app/src/lib/stores/MaterielStore.svelte.ts` :: `completeLoanWithReturn`, `refuseLoan`, `cancelLoan`, `deleteLoan`

# Réponse perdue : réconciliation limitée à `createLoan` / `updateLoan`

Le ticket 20 a rendu `createLoan` et `updateLoan` honnêtes après une réponse
perdue (relecture serveur, réconciliation du miroir, succès ou erreur typée).
Les autres chemins d'écriture du prêt — `completeLoanWithReturn`,
`refuseLoan`, `cancelLoan`, `deleteLoan` — ne relisent pas le serveur après
un échec ambigu : si le lot a committé mais que la réponse s'est perdue, le
miroir est rollbacké et le message peut être faux jusqu'au delta suivant.

Conséquence : un retour de prêt ou un refus affiché en échec alors que le
serveur l'a enregistré ; l'utilisateur rejoue et le delta corrige, mais
l'écran a menti un instant.

Reco : extraire la relecture post-échec de `updateLoan` en helper et
l'appliquer aux quatre chemins, avec les mêmes tests « réponse perdue ».
