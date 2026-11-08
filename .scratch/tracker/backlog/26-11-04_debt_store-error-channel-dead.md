> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-archi · Urgence: light · Source: review finale sync-hardening (04-11) · Ancre: svelte-app/src/lib/stores/*.svelte.ts (#error/get error), docs/adr/0009-cache-first-read-local-revision-and-error-channels.md §4

# Le canal `#error` des stores n'a plus de consommateur

ADR 0009 §4 réserve `#error` aux pages **non rendables** (event introuvable,
données incohérentes), scopées à la page. Le ticket 13 a retiré les branches
qui remplaçaient le contenu par une alerte, et `App.svelte` n'a plus
`displayError` : plus aucun composant ne lit `store.error`. Les stores
continuent pourtant d'y écrire des messages bruts.

Conséquence : l'état est mort, et le cas « page non rendable » n'a plus de
canal d'affichage. Soit brancher un consommateur page explicite (un seul
endroit, pas un retour des alertes globales), soit retirer la capacité des
stores et amender ADR 0009 §4 pour dire ce qui reste.

Test de sortie : aucun `#error` écrit sans lecteur, et le cas « event
introuvable » a un rendu décidé.
