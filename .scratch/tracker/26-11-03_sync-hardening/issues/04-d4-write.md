# 04: D4 — Écriture, idempotence, erreurs domaine

Type: grilling
Status: resolved
Findings: F8, F13, F16
Domain: D4
Spec: spec.md (produit, à produire après les grillings)
Blocked by: 02

## Question

> Après D2. Peut être grillé en parallèle de D3.

## Findings couverts

- **F8** — écritures multi-collections non atomiques ; compteurs faux en cas d'échec
  partiel ; duplication au retry.
- **F13** — idempotence de création limitée aux events.
- **F16** — delete d'un matériel référencé : 400 serveur non typé, rollback local et
  rejet non géré.
- **CT 11** — le scénario SSE a été invalidé par ce 400 : aucune tombstone produite.

## Contexte à charger

| Source | Pourquoi |
|---|---|
| Audit § F8, F13, addendum F16 | Constat et ancres |
| Click-through § 11 | Le geste et l'erreur observée |
| ADR 0003 | Modèle de stock et prêts |
| ADR 0006 | Sémantique des suppressions |
| `pb-collection.ts` :: `createBatch`, `bulk*`, `create`, `remove` | Les primitives |
| `ProductsStore` :: `createGroupPurchase`, `createPurchase`, `batchUpdateProducts` | Écritures multi |
| `MaterielStore` :: `createLoan`, `updateLoan`, `completeLoanWithReturn`, `deleteMateriel` | Prêts et stock |
| `EventMaterielStore` :: `addHeaderWithAllocation`, `syncFromLoan`, `#removeItemAndUpdateLoan` | Projection event |
| `docs/pocketbase_collections.md` | Relations et cascades |
| SDK `BatchService` | Batch multi-collections et transaction serveur |

## Décisions à trancher

| # | Question | Options à exposer |
|---|---|---|
| 1 | Batch multi-collections | builder lib / compositions par opération / laisser les stores faire N appels |
| 2 | Ids client | `newPbId` par create / ids seulement sur les flux critiques / ids générés par PB (actuel) |
| 3 | Échec partiel | rollback total / compensation / résultat partiel explicite avec compteurs exacts |
| 4 | Chunking | transaction par chunk / taille adaptative / refus au-delà d'un seuil |
| 5 | Erreurs domaine | classes typées dans la lib / mapping dans les stores / messages bruts (actuel) |
| 6 | Invariants inter-collections | batch client / hook serveur transactionnel / les deux |
| 7 | Delete référencé | refus métier / détachement / cascade ; alignement ADR 0003/0006 |
| 8 | Retry | idempotence par id / réconciliation / interdiction de re-soumettre |

## Ancres et greps

- `pb-collection.ts` :: `createBatch`, `bulkCreate`, `bulkUpdate`, `bulkUpsert`,
  `bulkDelete`, `create`, `remove`
- `ProductsStore` :: `createGroupPurchase`, `createPurchase`, `batchUpdateProducts`,
  `#ensureSyncedProduct`
- `MaterielStore` :: `createLoan`, `updateLoan`, `completeLoanWithReturn`, `deleteMateriel`
- `EventMaterielStore` :: `addHeaderWithAllocation`, `syncFromLoan`,
  `#removeItemAndUpdateLoan`
- `EventsStore` :: `createEventWithTeams`, `#reconcileCreatedEvent`
- `utils/pb-id.ts` :: `newPbId`
- Greps : `createBatch|bulkCreate|success: false|newPbId|submissionKey|required relation`
- Tests : `pb-collection-bulk-chunking`, `pb-collection-upsert`, `events-store-create`,
  `materiel-store-loan-sync`, `GroupPurchaseModal`, `pb-collection-errors-remove`

## Preuves à prescrire

1. **Batch multi-collections** : une opération sur deux collections échoue ; aucune des
   deux n'est commitée (ou le résultat partiel est explicite et exact).
2. **Retry sans doublon** : une création dont la réponse est perdue, re-soumise avec le
   même id, ne duplique pas.
3. **Échec partiel de group purchase** : `success: false` ne doit pas prétendre que tous
   les produits ont été créés ; les compteurs reflètent le commit réel.
4. **Delete référencé** : un matériel prêté renvoie une erreur métier lisible, pas un
   rejet non géré ni une alerte générique.
5. **Projection event** : l'échec de `syncFromLoan` ne laisse pas un prêt fantôme.

## Dépendances

- D2 pour la règle d'upsert, les ids et la concurrence.
- D3 pour l'affichage des erreurs domaine (ne pas dupliquer la politique UI).

## Questions ouvertes pour l'utilisateur

- Un batch multi-collections doit-il être **tout ou rien** (transaction PB) ou accepter
  un résultat partiel explicite ? Le premier est plus sûr, le second plus tolérant aux
  gros lots.
- Généralise-t-on les ids client à **tous** les creates, ou seulement aux flux où le
  doublon est coûteux (achats, prêts, invitations) ?
- Pour un matériel prêté : refus, détachement du prêt, ou cascade ? La réponse est
  produit autant que technique.

## Answer

### Décisions

**1 — Batch multi-collections : primitive `createSyncBatch`.**
Nouvelle primitive de la lib : un seul `pb.createBatch()` portant des sous-requêtes sur
plusieurs collections, donc **une transaction serveur** (mesuré : `POST /api/batch`
rollback complet dès qu'une sous-requête échoue). Écritures optimistes Dexie et rollback
par collection. Le `createBatch` mono-collection reste pour les usages simples. Une
opération dont l'invariant traverse des collections et qui dépasse la limite de batch est
**refusée**, jamais découpée (voir 3).

**2 — Ids client : invariant « tout create porte un id client ».**
Un id est généré **au point d'intention** (`newPbId()`), transmis à `create`/`upsert`
(`keepId`) et **réutilisé entre les tentatives**. PocketBase le préserve et rejette un
second create portant le même id (`400 validation_not_unique`) : c'est la clé
d'idempotence. Le pattern existe déjà pour l'event (`EventsStore.createEventWithTeams` +
`#reconcileCreatedEvent`, `submissionKey` portée par l'écran) ; D4 le généralise aux
créations de son périmètre. Un module partagé fournit le geste (génération + réutilisation
+ réconciliation par relecture) pour éviter les variantes maison par store.

**3 — Échec partiel : hybride, jamais de faux succès.**
- Les opérations qui doivent être tout-ou-rien (`createSyncBatch`) refusent au-delà de la
  limite de batch plutôt que de se découper.
- Les `bulk*` volumineux (achats groupés, todos, éditions en masse) restent découpés : le
  découpage est une frontière de transaction, donc un échec au chunk N laisse les chunks
  précédents committés. La primitive remonte alors une erreur typée portant le **committé
  réel** (`PartialBatchError { committed, failedAt, cause }`) ; les stores en dérivent des
  compteurs exacts. `success: false` ne prétend jamais que tout est créé.
- **Pas de compensation** (re-supprimer les chunks committés) : coûteuse, faillible et
  destructrice de travail concurrent.

**4 — Erreurs domaine : classes typées dans la lib, message côté app.**
`RecordReferencedError`, `RecordConflictError`, `RecordForbiddenError`,
`RecordValidationError`. Le message utilisateur vit dans l'app (politique D3/Q8), pas dans
la lib. Le 400 « relation requise » est classé en **best-effort** : la garantie autoritaire
est le hook serveur, pas la traduction du code HTTP.

**5 — Invariants inter-collections : batch client + hook serveur ciblé.**
Critère : *batch client quand le store voit tous les records concernés ; hook serveur quand
l'invariant dépend de records invisibles du client*. F16 n'introduit **pas** d'endpoint
dédié : un hook `beforeDelete` ciblé sur `materiel`.

**6 — Delete d'un matériel : hard delete + hook.**
Hard delete (ADR 0006) ; le soft delete est une feature « corbeille / restauration »
(UI, filtres, règles), hors D4, au backlog. Politique :
- prêt **actif** (`asked`/`accepted`) référençant le matériel → **refus métier** lisible ;
- prêt `completed`/`refused`/`canceled` → **ne bloque pas** (le matériel est revenu, la
  trace vit dans le JSON du prêt) ;
- cascade rejetée (elle effacerait l'historique de l'événement).

**7 — `sourceMaterielId` et `loanId` : références faibles (texte), pas des relations.**
Les deux champs sont convertis de `RelationField` en `TextField` **avant l'implémentation
D4** (migration de conversion + scripts d'import + types régénérés). Justification : aucun
usage serveur (ni règle, ni hook, ni expand, ni filtre), usage client limité à la clé de
réconciliation de `syncFromLoan` ; le champ est une **provenance historique**, pas une
arête du graphe vivant — même logique que `materiel_loan.materiels` (JSON) et
`recipes.ingredients` (snapshot). Conséquences :
- la suppression d'un matériel **ne dépend plus** d'aucune projection → disparition de
  l'étape de détachement destructrice et non atomique du hook ;
- la suppression d'un prêt n'est plus bloquée par ses projections ;
- un id orphelin devient une **information** exploitable (existence vérifiable dans Dexie),
  pas une erreur d'écriture ;
- perte assumée : plus de validation d'existence à l'écriture (impact borné : l'affichage
  lit les snapshots).

**8 — Retry : clé d'intention explicite, aucun rejeu automatique.**
La clé vit dans l'écran qui porte l'intention et survit aux tentatives ; le store la reçoit.
Un échec ambigu (requête partie, réponse perdue) est résolu par **relecture sous la clé**
(comportement `#reconcileCreatedEvent` généralisé). Pas de file de rejeu automatique en D4
(elle est au backlog : `26-11-03_debt_offline-write-queue`).

Deux précisions de mise en œuvre :
- **Durabilité de la clé** : en mémoire pour les flux anodins ; persistée en
  `sessionStorage`, liée à l'instance de formulaire et effacée au succès, pour les flux
  coûteux (achats, prêts, invitations). Sinon le scénario « réponse perdue → rechargement →
  resoumission » recrée le doublon. Le module partagé porte les deux modes derrière la même
  API.
- **Rejeu d'un lot partiellement committé** : **pré-filtrer** — lire les ids déjà présents
  et n'envoyer que les manquants. Jamais d'`upsert` de rejeu (il écraserait une
  modification concurrente). `PartialBatchError.committed` évite la lecture quand le
  contexte de session est encore disponible.

**9 — Chunking : constante fixe à 50, documentée.**
La constante client passe à `50` (défaut PocketBase) : elle est sûre sur toute instance,
y compris non configurée, alors qu'une constante à 100 échoue si le réglage de déploiement
est oublié. Ce n'est **pas une option** (pas de réglage runtime, pas de probe : l'API
settings est réservée aux superusers) : c'est une constante documentée.
- Documentation obligatoire : section « Deployment prerequisites » du README
  `svelte-app/src/lib/db-sync/README.md` (activation de `batch`, `maxRequests`, `timeout`,
  conséquence d'un serveur non configuré) et JSDoc de la constante.
- L'item S2 « aligner la constante client sur le setting serveur » disparaît : le client
  est conservateur, il n'a plus à s'aligner.
- `createSyncBatch` refuse au-delà de 50 ; `options.batchSize` reste disponible pour
  affiner un lot précis.

### Décisions de clôture

- **Chunking / taille de lot** : constante fixe 50 + README « Deployment prerequisites » +
  JSDoc (décision 9).
- **Rejeu d'un lot partiellement committé** : pré-filtrage des ids existants (décision 8).
- **Durabilité de la clé d'intention** : `sessionStorage` pour les flux coûteux
  (décision 8).

### Conséquences sur le hook `beforeDelete` (F16)

1. prêt `asked`/`accepted` référençant le matériel → `400` métier (`RecordReferencedError`
   côté client) ;
2. `materiel.storeIn` non vide → détachement serveur des enfants (`storeIn → ''`) + log,
   **tant que la feature rangement n'existe pas** (entrée backlog dédiée) ;
3. delete → tombstone `deletions` post-commit (mécanisme ADR 0006, inchangé).

Correction d'ancre F16 : `materiel_loan.materiels` est un **JSON**, pas une relation ; après
la décision 7, la seule relation encore bloquante est `materiel.storeIn`.

### Preuves à prescrire

1. Batch multi-collections : échec sur la seconde collection → aucune des deux committée.
2. Retry sans doublon : réponse perdue puis re-soumission avec la même clé → une seule ligne.
3. Achat groupé partiel : `success: false` + compteurs égaux au commit réel (erreur typée).
4. Delete d'un matériel prêté (actif) : erreur métier lisible, état local cohérent.
5. Delete d'un matériel projeté (prêt complété) : **sans** détachement ni refus, ligne
d'événement conservée avec son snapshot.
6. `syncFromLoan` en échec : aucun prêt fantôme (compensation conservée du chemin existant).
7. Rejeu après rechargement : la clé persistée en `sessionStorage` évite le doublon.
8. Rejeu d'un lot partiellement committé : seuls les ids manquants sont envoyés (aucune
   écriture sur l'existant).

### Prérequis d'implémentation

La conversion des références faibles (décision 7) — migration de type, scripts d'import,
validation, types régénérés — doit précéder les tickets d'écriture de D4 : le hook de
suppression et les tests de projection en dépendent.

### Hors périmètre (backlog)

Soft delete / corbeille ; feature « rangement » (`storeIn`/`isStorage`, champ importé non
maintenu) ; file d'écriture hors ligne ; rejeu automatique.

## Comments

### Séance 03-11-2026 — reprise et clôture des décisions

Confirmés par l'utilisateur : hard delete (décision 6), prêt `completed` non bloquant,
hybride d'échec partiel (décision 3), double origine des erreurs domaine (pré-contrôle
client pour le message + hook serveur pour la garantie + mapping 400 best-effort),
et clé d'intention explicite (décision 8).

Ajouté en séance : la conversion `sourceMaterielId` / `loanId` en texte (décision 7),
validée avant implémentation — elle supprime l'étape de détachement du hook et retire du
même coup le blocage à la suppression des prêts.

Faits mesurés qui fondent les décisions :

- `pb.createBatch()` multi-collections = une transaction ; le 400 détaille la sous-requête
  fautive. `batch.maxRequests` : **défaut PB 50**, settings dev et cible prod **100** — la
  constante client est un invariant de déploiement, pas un défaut.
- PocketBase bloque la suppression de tout record référencé par une relation
  (`cascadeDelete: false`), indépendamment de `required` (constaté au CT 11 ; aucune FK
  SQLite dans le schéma — contrôle applicatif).
- `sourceMaterielId` / `loanId` : aucun usage dans les règles API, les hooks ou `expand` ;
  usage client limité à `syncFromLoan` et `#removeItemAndUpdateLoan`.
- Base dev : 113 matériels, **0 `storeIn`** ; 447 `event_materiel`, **164 avec
  `sourceMaterielId`** (toutes avec `loanId`). `storeIn`/`isStorage` ne sont écrits par
aucun chemin applicatif (seulement l'import Appwrite).
- Un prêt `completed` est figé en lecture seule (`LoanForm` : `loanReturned` / `isFrozen`) :
  aucune re-synchronisation de projection n'est possible depuis l'UI.
