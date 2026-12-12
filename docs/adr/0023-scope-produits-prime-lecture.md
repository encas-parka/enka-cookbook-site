# ADR 0023 — Propriété du scope produits : prime en lecture, initialize en page, purge par réconciliation

> Statut : accepté (12-12-2026). La règle opérante vit dans
> [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) au flux
> `ingredients.ref` ↔ `recipes.ingredients` ↔ `products.ingredientRef`. Cet ADR
> enregistre l'arbitrage de propriété entre le prime du layout et
> l'initialisation de la page produits, et le coût des options écartées.

## Contexte

La mention « remplacé aux courses » sur les cartes recette est dérivée en
lecture seule des records bruts `db.products` de l'event, sans écriture dans
`meals`. Jusqu'ici la table n'était synchronisée que par
`ProductsStore.initialize`, possédé par la page produits : sur un navigateur qui
n'avait jamais ouvert cette page pour l'event, la mention était absente alors
que la fusion existait côté serveur (cache froid). La question n'était pas de
rendre la donnée temps réel, mais de la rendre présente dans le cache local dès
qu'une page d'event est visitée.

Trois décisions ont été arbitrées avant l'implémentation :

- **D1** — le prime est appelé depuis `EventLayout`, pas depuis
  `EventRecipesPage` : le layout est la surface commune à toute la branche
  `/event/:id` et il est réutilisé entre events.
- **D2** — le prime ne synchronise que `products` : les achats ne portent aucun
  signal de fusion, et les besoins sont déjà fusionnés côté produit.
- **D3** — pas de SSE pour le prime : la fraîcheur temps réel reste la affaire de
  l'initialisation de la page produits.

## Décision

1. **Propriété du prime — `EventLayout`.** Un `$effect` keyé sur
   `currentEvent?.id` (event matérialisé), pas sur le paramètre brut de la
   route, appelle `void productsStore.primeEventProducts(id)`. Aucun rendu
   n'attend la promesse. La clé primitive rejoue au changement d'event, pas aux
   mutations internes du même event. Le layout ne possède ni état de page ni
   verdict.
2. **Primitive du store — `primeEventProducts(eventId)`.** Une seule passe
   `productsCollection.initialFetch({ filter: ["eventId = {:eventId}", { eventId }],
   scopeKey: eventId })`. Une `Map` de promesses en vol par `eventId` déduplique
   les appels concurrents ; l'entrée est supprimée en `finally`, donc aucun
   succès n'est mémorisé. No-op si le store est déjà initialisé pour cet event.
   La méthode n'écrit ni `#currentEventId` ni `#isInitialized` ni `dateStore`,
   n'arme aucun abonnement, ne crée aucun effet, ne calcule aucun besoin et ne
   pose jamais `#error` : toute erreur est tracée par `console.warn`.
3. **Pas de SSE (D3).** Le prime est une passe de lecture ponctuelle. Le cycle
   de vie realtime reste possédé par `initialize` (ADR 0011 — superviseur
   unique) ; un prime n'enregistre aucune souscription et n'en désabonne aucune.
4. **Qui fait quoi.** `EventLayout` prime ; la page produits initialise
   (`initialize`, verdict, dates, besoins, SSE) ; `reset`/`softReset` et la
   transition de scope désabonnent ; la réconciliation exhaustive de la lib
   (ADR 0008 — périmètre de purge) purge. Le premier prime d'un scope pose le
   curseur et purge les lignes fantômes du périmètre interrogé ; l'`initialize`
   suivant est un delta et ne purge pas.

## Alternatives écartées

- **Initialiser depuis `EventRecipesPage`.** Cela ferait d'une page de lecture
  le propriétaire du cycle de vie event-scoped : plage de dates, calcul des
  besoins, verdict d'initialisation et deux abonnements SSE. Un changement
  d'event resettrait le store courant et amplifierait la portée d'une simple
  mention indicative.
- **Primers depuis `EventRecipesPage` seulement.** Le layout est la seule
  surface commune aux pages de la branche ; multiplier l'effet dans chaque page
  laisserait les autres pages (documents, todos, matériel) à cache froid.
- **Synchroniser `products` au niveau session / armer un SSE au montage du
  layout.** Le cycle de vie des souscriptions devrait alors survivre aux
  transitions d'identité et aux changements de périmètre pour un signal purement
  indicatif ; coût disproportionné (ADR 0011 — superviseur unique).
- **Écrire le signal dans `meals`.** Explicitement exclu : la mention est un
  reflet de la fusion des produits, pas une donnée de repas (voir le finding
  d'origine, promu ici).

## Conséquences

- **Bannière de fraîcheur acceptée.** Le prime ne pose ni `lastSync` ni verdict :
  la mention peut rester absente le temps de la passe, sans signal UI dédié.
  C'est le prix d'un prime qui ne possède aucun état de page.
- **Réconciliation consommée.** Le prime exhaustif purge les lignes locales du
  scope absentes de la réponse. Un `initialize` suivant, reposant sur le curseur
  posé, est un delta et ne purge pas : les purges ultérieures restent celles de
  la lib et des transitions de scope.
- **Verdict d'issue partagé.** `onPassOutcome` de la collection alimente les
  collecteurs ouverts par un `initialize` concurrent : une issue de prime peut
  être observée dans le lot de passes d'une autre opération. Le prime n'ouvre
  pas son propre collecteur et ne pose pas de verdict ; l'impact reste borné à
  la fraîcheur calculée par l'init.
- Le cache froid n'est plus une cause d'absence permanente de la mention sur
  les pages d'event ; la lecture reste best-effort (aucun retry, aucun toast).

## Conditions de réouverture

- La mention doit devenir temps réel (fusion écrite par un autre acteur pendant
  la visite) : réévaluer le SSE de `products` et son cycle de vie.
- Le prime doit porter un verdict, des dates ou des besoins : il cesse d'être un
  prime et redevient une initialisation — déplacer la propriété et réécrire cet
  ADR.
- Le signal doit couvrir `purchases` ou d'autres collections : D2 tombe, la
  primitive et son contrat de passe changent.
- La purge du premier prime devient indésirable : prévoir un mode non exhaustif
  explicite dans la lib et réévaluer qui possède le curseur du scope.
