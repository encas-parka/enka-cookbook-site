# ADR 0009 — Lecture cache-first, révision locale `_rev` et modèle d'erreur à canaux

> Statut : accepté (03-11-2026). Complète l'ADR 0008 sur le versant lecture et
> erreur : l'ADR 0008 rend le cache fiable, cet ADR dit quand l'afficher, comment
> rendre l'écriture locale visible, et par où passer pour signaler un échec.

## Contexte

L'application est offline-first en intention : Dexie garde les données, la
navigation du login est coupée après `loadCache`, et l'orchestrateur de session
expose une issue réseau. Le code ne tient pas cette promesse sur quatre points.

**Le cache n'est pas toujours lu.** `RecipesStore` et `EventsStore` créent leur
pont `liveQuery` au constructeur ; `MaterielStore` et `ProductsStore` ne le font
qu'**après** un fetch réussi. Hors ligne, les tables Dexie contiennent les
données, mais ces deux stores exposent `[]`.

**L'écriture optimiste est invisible.** `update()` écrit immédiatement dans Dexie
sans modifier `updated` (champ système serveur, retiré du payload). Le pont
compare `existing.updated !== item.updated` : à valeur égale, il saute la mise à
jour. L'utilisateur ne voit donc sa saisie qu'à la confirmation serveur, et le
rollback est invisible aussi. `ProductsStore` a le même angle mort via son
fingerprint.

**Une init de page event ne se retente pas.** `initializeForEvent` attrape
l'erreur sans la relancer, et la page marque l'event comme initialisé : une
panne réseau d'une seconde fige la page jusqu'au rechargement.

**Les erreurs se disputent trois canaux.** `App.svelte` promeut toute erreur de
`ProductsStore` en alerte globale ; huit pages remplacent leur contenu par une
alerte ; les stores n'effacent pas leur erreur au succès. Une panne transitoire
remplace donc les données du cache par un écran mort, et le message générique du
SDK (`Something went wrong.` pour un status 0) s'affiche tel quel. C'est le
constat du click-through 09.5b.

## Décision

1. **L'observation Dexie démarre avant le réseau** : dans `loadCache()` pour les
   stores de session (après la purge d'identité), au début de `initialize()` /
   `initializeForEvent()` pour les stores event-scoped (dès que le scope est
   posé). Le démarrage est idempotent et ne dépend jamais d'un fetch réussi. Pas
   de pont au constructeur pour les stores à identité : il serait vivant avant la
   purge au boot.
2. **Contrat d'init d'une page event** : `initializeForEvent` pose le scope et
   l'observation, exécute le réseau derrière et retourne un verdict `ready`
   (cache + réseau), `stale` (cache affiché, réseau en échec) ou `failed` (ni
   cache ni réseau). La page marque l'event sur `ready`/`stale` ; `failed` affiche
   une action « Réessayer » et la méthode `retry()` relaie. Le resync de
   l'orchestrateur reste le retry automatique.
3. **Révision locale `_rev`** : un entier stocké dans Dexie à côté du record,
   incrémenté à chaque écriture optimiste et restauré au rollback, **jamais
   envoyé** à PocketBase. Le pont compare le couple `(updated, _rev)` et le
   fingerprint de `ProductsStore` inclut `_rev`. `updated` n'est pas modifié : il
   reste la vérité serveur, lue par le curseur et l'upsert conditionnel. **La
   confirmation serveur remplace la ligne** (`put` pour un update, `bulkPut`
   pour un lot) : `_rev` disparaît — il ne marque qu'une écriture en attente,
   jamais un état confirmé.
4. **Un canal par information** :
   - transport / synchronisation → StatusBar (taxonomie D1) + bannière de
     fraîcheur ;
   - action utilisateur → toast ou message inline ;
   - page non rendable (event introuvable, données incohérentes) → `#error` du
     store, scopé à la page, effacé au début de chaque passe ;
   - boot fatal → écran `ERROR` (`initError`).
     Le contenu est **toujours** rendu depuis Dexie ; une erreur de transport ne le
     remplace jamais. `displayError` global disparaît.
5. **Hors ligne en lecture seule** : lecture, navigation, recherche et filtres
   locaux restent disponibles ; les écritures sont désactivées avec un toast
   « Connexion requise pour enregistrer ». Une file d'écriture (optimistic +
   replay) est une feature distincte, hors périmètre de cet ADR.
6. **Fraîcheur des données** : la bannière globale « Données du cache —
   dernière synchro à HH:MM » est un indicateur de **dernière observation**,
   pas un miroir de passe. L'orchestrateur fournit l'horodatage de la dernière
   passe **complète** (`lastSyncAt` + verdict) ; les issues de lecture de page
   (`runFetch` → seam `read-observations`) la lèvent ou l'éteignent : un échec
   de transport lève la bannière, une lecture réussie la referme sans avancer
   l'horodatage. Une passe incomplète la lève, la passe complète suivante la
   ferme ; le verdict de passe est écrit après tous les fetches et gagne donc
   sur les succès de lecture intermédiaires d'un resync. La bannière n'apparaît
   qu'avec un horodatage existant (passe complète ou curseur `syncMeta`).
   Limite assumée : l'indicateur est **global**, non scopé par collection. Un
   rafraîchissement de fond réussi (`events` après `team_updated`, par exemple)
   peut donc l'éteindre alors que le périmètre affiché est encore périmé ; la
   lecture échouée suivante le rallume. C'est un choix — pas d'attribution par
   portée — et non un bug. La sonde de santé n'émet aucune observation de
   lecture : elle peut éteindre le badge de connectivité sans éteindre la
   bannière — les deux canaux disent des vérités différentes. Une dégradation
   SSE **sans** passe en échec n'ouvre pas la bannière (StatusBar). La bannière
   ne dit pas la connectivité.
7. **Messages app-side** : une classification unique (réseau, 401, 403/404,
   400, 409, 5xx, inconnu) porte deux vocabulaires. Le canal de
   synchronisation parle de ce qui est _affiché_ (`describeSyncError`) ; le
   canal d'action parle de ce qui a été _écrit_ (`describeActionError`). Un
   échec d'écriture n'est jamais traduit par le vocabulaire du cache : il
   affirmerait le contraire de ce qui s'est passé. Un point d'entrée unique,
   `reportActionError(err, { resolveDomainMessage, context })`, ordonne la
   résolution — message métier du domaine, puis classification, puis repli
   « L'opération n'a pas abouti. Réessayez. » — et affiche un toast en laissant
   le détail technique en console. Le texto d'une erreur n'atteint jamais
   l'écran : ni `Something went wrong.`, ni un message brut de PocketBase, ni
   une concaténation. Les refus de validation locale ne passent pas par le
   seam : leur message est l'information, pas un repli. `toastService.track`
   applique la traduction d'action par défaut, un résolveur métier restant
   prioritaire. `alert()` et l'ouverture d'un canal de toast parallèle sont
   interdits par un test structurel (`src/__tests__/error-feedback-boundary`).

## Mise en œuvre

- **Garde hors ligne** : `svelte-app/src/lib/utils/write-guard.svelte.ts` —
  `isOnline()` projette l'évidence réseau de `presence` (propriétaire unique de
  la connectivité), et seul un réseau local absent (`offline`) refuse : un
  serveur injoignable laisse tenter l'écriture, dont l'échec est couvert par le
  rollback (§3) et le canal d'action (§7). `allowWrite()` refuse un geste avec
  le toast « Connexion requise pour enregistrer ». Les formulaires et boutons
  d'action l'appellent en tête de handler ; le moteur `pb-collection` n'en
  dépend pas (les passes de sync et les tests écrivent sans navigateur).
  Lecture, navigation, recherche et filtres ne le traversent jamais.
- **Messages** : `svelte-app/src/lib/utils/sync-error-messages.ts` —
  `describeSyncError(err)` (canal de lecture) et `describeActionError(err)`
  (canal d'écriture) partagent la classification ; le statut 409 (`conflict`)
  n'est plus classé « inconnu ». `svelte-app/src/lib/utils/report-action-error.ts`
  — `reportActionError(err, options)` : résolveur métier → classification →
  repli action, un toast, détail en console, message rendu pour l'affichage
  inline. `svelte-app/src/lib/utils/report-read-error.ts` — `reportReadError`
  pour un échec de chargement : même forme, vocabulaire de synchronisation.
  Les formulaires d'écriture appellent le seam dans leur `catch` ; dans un
  résolveur de `toastService.track` (toast déjà en vol), la même résolution
  s'écrit `resolveXWriteError(err) ?? describeActionError(err)` pour ne pas
  empiler un second toast. `toastService.track` applique la traduction d'action
  par défaut.
- **Fraîcheur** : `SyncFreshnessBanner.svelte`, alimentée par
  `SyncFreshnessStore`. Le verdict de passe de l'orchestrateur (`onSyncPass`)
  date la dernière passe **complète** et lève ou éteint la bannière ; les
  issues de lecture émises par `runFetch` (`read-observations`, câblées dans
  `main.ts`) sont la dernière observation — un échec de transport lève la
  bannière, une lecture réussie l'éteint sans avancer l'horodatage. Une lecture
  de cache en vol (repli `syncMeta` au premier boot hors ligne) est invalidée
  par toute observation plus récente, `reset()` compris. La sonde de santé
  n'émet aucune observation de lecture. Elle ne dit jamais la connectivité.

## Alternatives rejetées

- **Pont au constructeur** : fenêtre d'identité au boot (émission des lignes de
  l'identité précédente avant la purge) et travail inutile pour un visiteur.
- **`map.set` systématique** : détruit la stabilité de référence des modèles de
  `ProductsStore` et provoque des reconstructions d'UI inutiles.
- **Comparaison de contenu / hash** : exacte, mais sur le chemin chaud de chaque
  émission `liveQuery`.
- **Incrémenter `updated` localement** : mélange vérité serveur et intention
  locale, impose de parser et reformater le format PB, et peut faire passer la
  confirmation serveur pour périmée face à l'upsert conditionnel de l'ADR 0008.
- **Erreur globale / remplacement de contenu** : c'est précisément le défaut
  observé en 09.5b — une panne transitoire efface des données présentes.
- **Bannière de fraîcheur permanente** : bruit quand tout va bien ; la bannière
  doit signaler un état, pas occuper l'écran.
- **File d'écriture hors ligne dans ce lot** : feature à part entière (journal,
  ids client, conflits), pas une correction d'écran.
- **Afficher le message du SDK** : technique et faux dans la plupart des cas
  (le status 0 n'a pas de message métier).

## Conséquences

- Un boot hors ligne affiche le cache des stores qui l'ignoraient ; une panne
  réseau ne produit plus d'écran mort.
- L'écriture optimiste et son rollback sont visibles immédiatement, sans
  attendre la confirmation serveur, sans toucher à `updated`.
- Une page event échouée reste utilisable (cache) ou propose explicitement de
  réessayer ; elle ne se fige plus.
- Chaque information a un seul canal : plus d'alerte globale pour une erreur de
  transport, plus de toast pour une erreur de synchronisation.
- Coûts assumés : un champ local `_rev` sur les records, une discipline
  d'effacement des erreurs au début de chaque passe, `lastSyncAt` à exposer dans
  l'orchestrateur, et les écritures désactivées hors ligne (choix produit).
