# Spec — Lecture honnête (plage de dates, observations, bannière)

> Feature `26-11-05_read-observations`. Trois tickets, un seul seam d'observation.
> Base de rédaction : `a49640ee`.

## Problème

Trois symptômes observés à la passe manuelle du 05-11, tous sur le chemin de
**lecture** :

1. **Fresh load avec PocketBase coupé, page produits** : les produits du cache ne
   s'affichent pas ; l'écran dit « Aucun produit trouvé avec les filtres actuels »
   alors que les modèles sont chargés. La plage de dates n'est posée que sur le
   chemin de succès de `initialize`, et `#rebuildGroups` filtre tout quand elle
   est vide.
2. **Badge de connectivité** : un échec de transport d'une lecture de page n'est
   observé nulle part. `afterSend` ne voit que les réponses ; la sonde ne part que
   sous `unreachable`. Le badge n'apparaît donc pas, et la sonde ne peut pas
   s'armer.
3. **Bannière de fraîcheur** : elle ne suit que les passes de l'orchestrateur.
   Elle ne s'allume pas sur un échec de lecture de page et ne s'éteint pas quand
   une lecture réussit — elle peut rester affichée après un retour de PB, ou
   rester muette alors que l'écran affiche du cache.

## Solution

Un seul seam d'observation dans le moteur de fetch, et trois corrections :

- la plage de dates est posée **avant** la phase réseau, donc le cache est groupé
  et affichable au verdict `stale` ;
- un échec de **transport** de `runFetch` devient une observation de présence
  (`unreachable`), réfutée par la première preuve positive (2xx ou `PB_CONNECT`,
  déjà en place) ;
- les **issues de lecture** (succès / échec de transport) alimentent la bannière,
  qui devient un indicateur de dernière observation, et non plus le seul miroir
  des passes.

## Décisions

1. **Un seam, pas quarante.** L'observation de lecture est émise par `runFetch`
   (`pb-collection`) via un petit module `db-sync`, consommé par le câblage app
   (`main.ts`). Aucun store ni handler n'émet ces signaux.
2. **Transport ≠ refus.** Seuls `status 0` et `TypeError` (échec `fetch`) sont
   des échecs de transport. Une `Error` nue (Dexie, erreur locale) n'en est pas
   un. `AbortError` (annulation, auto-cancel SDK) n'est **jamais** une
   observation. Un 4xx/5xx n'est pas un échec de transport : le serveur a
   répondu.
3. **Un succès de lecture est déjà observé par `afterSend`** pour la présence :
   ne pas dupliquer. Pour la fraîcheur, c'est le **succès de lecture** (fetch
   terminé et transaction Dexie committée) qui compte, pas n'importe quel 2xx —
   une écriture ne rafraîchit pas l'écran.
4. **La sonde de santé reste hors du canal de fraîcheur** : elle prouve la
   joignabilité, pas la fraîcheur. Elle n'émet aucune observation de lecture.
5. **La bannière est un indicateur de dernière observation** : un échec de
   lecture la lève, un succès de lecture l'éteint. Elle ne prétend pas que tous
   les périmètres sont frais — le texte « données du cache » décrit l'écran
   courant. C'est le modèle retenu (option b du grilling du 05-11).
6. **L'horodatage ne bouge pas** : « dernière synchro » reste la dernière **passe
   complète**. Une lecture de page n'est pas une passe complète ; l'avancer
   serait mentir.
7. **La plage de dates est posée dès la résolution de l'événement**, avant
   `#startDataSubscription` et `initialFetch`. Le doublon de l'étape 5 disparaît.
8. **L'état vide n'accuse plus les filtres** quand le store n'a aucune donnée :
   le message « filtres » n'est affiché que si `hasDataFor` est vrai.

## Hors périmètre

- **Rattrapage sur retour de sonde** (probe → resync) : **différé**. La sonde ne
  s'arme que sous `unreachable` ; le scénario résiduel — PB injoignable pour ce
  client seul, SSE non armé, aucune navigation — est étroit, et le superviseur
  doit garantir la reconnexion. Condition de réexamen : si le superviseur ne
  garantit pas qu'une reconnexion aboutit à un `PB_CONNECT` (donc à un resync),
  ou si un utilisateur rapporte des données périmées sans badge après une panne.
- **Delta + TTL accepté** : les collections à `sessionCursor` rattrapent les
  suppressions dures au full de session (boot/login) ou après 24 h. Choix assumé.
- **Suppression dure hors app** de `products` / `purchases` /
  `event_materiel` (admin) : ces collections n'ont ni `sessionCursor` ni
  reconcile ; la tombstone app-side est le seul canal. Scénario non réaliste en
  production, mais trou connu — noté ici plutôt qu'oublié.
- Pas de changement de libellé, pas de bouton « vérifier », pas de superviseur.

## Tests

- **Seam le plus haut** : `createSyncCollection` + fake PB (prior art :
  `pb-collection-reconcile.test.ts`, `pb-collection-subscribe.test.ts`) pour
  l'émission des observations.
- **Réducteur pur** : `presence.test.ts` (nouvelle transition, abort, 4xx).
- **Store** : `ProductsStore` avec Dexie réelle et faux PB (prior art :
  `products-store-init-verdict.test.ts`) pour les verdicts `stale` et `failed`.
- **Composant** : `ProductsCards` pour l'état vide (ADR 0004 : le message est un
  contrat de données affiché).
- **Fraîcheur** : `SyncFreshnessStore` unitaire, contrat de
  `SyncFreshnessBanner.test.ts` amendé.
