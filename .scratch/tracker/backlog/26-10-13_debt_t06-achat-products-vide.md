> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-produit · Urgence: soon · Source: run 26-10-13 (T06) · Ancre: svelte-app/src/lib/stores/purchases reconciler

- (T06 26-10-13) Achat avec products: [] (ou null) : n'atterrit dans aucune map du reconciler, jamais visible en orphelin (parite soeur) — perte potentielle d'information si le cas existe en donnees ; non mesure.

## Mise à jour 21-10 (audit backlog)

Cas désormais mesuré en base live : `select status,count(*) from purchases where products is null or products='[]'` →
`delivered 229, ordered 5, none 2` = **236 achats visibles nulle part** (hors expense/deleted/**probe_invalid**).
Le « non mesuré » du ticket est levé : le cas existe massivement. À requalifier « incertain → confirmé ».

## Mise à jour 08-11 (triage)

Code confirmé : `purchasesByProduct` n'indexe un achat que via `purchase.products ?? []`
(`ProductsStore.svelte.ts:383-394`) — un tableau vide ou `null` n'atterrit donc dans aucune map,
ni dans `#orphanedPurchasesInfo`. Sonde live 08-11 : `delivered 229, ordered 5, expense 9, deleted 3`.
Décision produit à prendre : bucket UI « achats non rattachés » ou nettoyage de données.
