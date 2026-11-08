> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: light · Source: click-through sync-hardening (04-11), item D2.5 · Ancre: svelte-app/src/lib/db-sync/__tests__/pb-collection-queue.test.ts, pb-collection-local-revision.test.ts

# Pas de test ciblé « écriture pendant un fetch lent »

La file de fetch sérialise les passes **entre elles** par collection + scope
(`pb-collection-queue.test.ts`), et la révision locale prouve l'écriture
optimiste pendant qu'une confirmation est retenue
(`pb-collection-local-revision.test.ts`). Mais aucun test ne couvre le cas
concurrent qui a motivé F9 : **une écriture utilisateur pendant un fetch en
vol** — la réponse du fetch peut écraser la ligne optimiste, ou le curseur
avancer sur une lecture antérieure à l'écriture.

La course n'a pas été reproduite à l'écran (impossible à déclencher
manuellement de façon fiable) ; la passe click-through ne peut donc pas la
requalifier.

Test de sortie : `deferFetch` sur la collection, `update`/`upsert` de la même
row pendant la retenue, libération, puis assertion : la valeur écrite survit,
aucune ligne perdue, le curseur n'a pas dépassé l'écriture. À défaut, consigner
un test rouge si la course est réelle et ouvrir le correctif.
