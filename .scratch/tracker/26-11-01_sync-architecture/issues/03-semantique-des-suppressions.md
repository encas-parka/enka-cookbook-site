# Sémantique des suppressions

Type: grilling
Status: resolved
Blocked by: 01

## Question

Quels deletes hard sont légitimes dans le produit, et comment les autres clients les
rattrapent-ils ? Décision la plus engageante de l'effort : elle détermine ce que la lib
db-sync doit exposer (primitive `reconcile()` ?) et touche le schéma serveur.

Options à peser (l'exposé pédagogique de l'état actuel ouvrira la session) :
- **Tombstones serveur** : collection dédiée alimentée par hook `afterDelete`, purge par
  cron JSVM ; le delta des tombstones (ou une rescope du fetch) pilote les deletes locaux.
- **Réconciliation client** : au fetch complet de session, diff ids locaux vs servis par
  scope → prune ; pas de changement serveur, mais ne couvre que les fenêtres fetchées
  (epochFilter des events) et coûte une passe de diff.
- **Généralisation du soft-delete `status`** : pattern déjà en place sur `recipes` et
  `purchases` (suppression = mutation `status: "deleted"`, delta-visible) ; uniformise,
  mais touche les règles API et l'UI de chaque collection.

Inclure le cas rétrécissement de grant (audit C1 variante) : `team_left`, retrait
`guestUsers` — le record reste visible localement car invisible au delta comme au fetch.

Input (résolution de « Patterns PocketBase pour les suppressions ») : rapport
[`.scratch/research/26-11-01_patterns-deletes-pocketbase.md`](../../.scratch/research/26-11-01_patterns-deletes-pocketbase.md) —
reco tombstone `deletions` + hooks post-commit + cron ; constat aggravant : les hooks
cascade locaux purgent jusqu'à 7 collections par delete racine.

## Comments

### Round 1 (01-11)
- **Inventaire** : validé — hard delete conservé (events, event_materiel, materiel_loan,
  teamdocs, cascades). **Correction user sur materiels** : cascade → purge franche (pas de
  flag local préservé) — vérifié safe (snapshots `materielName` dans les prêts,
  [LoanReturnForm](svelte-app/src/components/teamMatos/loan/LoanReturnForm.svelte) l.124 ;
  retour undefined-safe, MaterielStore l.719). L'option lib `softDelete: true` sur materiels
  meurt au spec. Delete unitaire membre → arbitré en Q3 (ci-dessous).
- **Mécanisme** : « a priori ok » pour tombstones (A) + filet (B), C rejeté — sous réserve
  de la clarification du modèle (pauses demandées, voir rounds suivants).

### Round 2 (01-11)
- **Q3 a priori ok** : materiels unifié (hard + tombstone, y compris delete unitaire membre),
  purchases garde son soft `status: "deleted"` (état d'un cycle d'achat réel — machine
  ordered/accepted/expense), recipes unifié (fallback « Recette inconnue » équivalent).
  Provisionnel jusqu'à clarification tombstone.
- **Q4 a priori ok** : canal tombstone central dans la lib (déclaré au registre C2 comme une
  capacité unique), zéro couplage par store. Provisionnel.

### Pause pédagogique (01-11) — matrice des règles extraites verbatim (sous-agent)
Corrections apportées au modèle : `share_links` = auteur-only (hardening ; aucune relation),
`materiel_loan` = team/emprunteur (eventId hors règles), `isPublic` inexistant/nullement
utilisé (renommé `publicData`, marqueur de la tombstone), recipes/ingredients/categories
public-read confirmé (list/view vides).

### Round 3 (01-11)
- **Q6 acté** : (b) filet borné — purge par diff aux fetchs complets exhaustifs (collections
  `sessionCursor` + init de scope), exclusions explicites (products virtuels), `reconcile`
  appelé par la lib elle-même, pas par les stores.
- **Q7 acté** : purge par diff dans la fenêtre fetchée d'events (`epochFilter`) — couvre
  team_left, retrait guestUsers, et les fantômes du membre parti d'une team supprimée.
  Même mécanisme `reconcile` que Q6, zéro plomberie serveur supplémentaire.
- **Q5 en suspens** : user trouve la règle API lourde → analyse de simplification relancée
  (fusion `guests` → `users`, deux pôles : règle déclarative vs hooks résolvants).

## Answer

Résolu le 01-11 (grilling 3 rounds + pause pédagogique sur la matrice des règles, extraite
verbatim des migrations par sous-agent). Décisions :

**1. Inventaire des deletes** — le hard delete reste légitime pour `events`,
`event_materiel`, `materiel_loan`, `teamdocs` (+ cascades serveur). Dérogations :
- `purchases` garde son soft-delete `status: "deleted"` : le champ `status` EST le cycle
  d'achat (ordered/accepted/incomplete/completed/expense/rejected) ; « deleted » y est un
  état traçant une ligne de facture annulée (audit latent, aucune UI ne le lit — choix
  assumé de conserver la trace).
- `materiels` et `recipes` : **unifiés en hard + tombstone**, y compris le delete unitaire
  membre. Faits : aucune UI n'exploite le flag `deleted: bool` de materiels au-delà du
  filtre, prêts blindés par snapshots (`MaterielLoanItem.materielName`) et retour
  undefined-safe (MaterielStore l.719) ; côté recipes le fallback « Recette inconnue »
  (épinglé par test) équivaut à une purge. Conséquence : l'option lib `softDelete: true`
  (MaterielStore l.58) meurt au spec ; `softDeleteRecipe` devient un `remove`.

**2. Mécanisme — collection tombstone `deletions` unique** :
- champs : `targetCollection` + `targetId` (identité) et transporteurs de grant normalisés :
  `users` (multi-relation users : créateur/propriétaire/emprunteur **et invités**, valeurs
  figées au delete), `teams` (multi-relation teams, valeurs figées), `event` (relation
  events — pour les enfants d'event : pointeur vers l'event vivant, traversal temps réel),
  `publicData` (bool). Pas de json de grant : pas de traversal relationnelle depuis un json
  (doc API rules v0.41.1).
- règle API unique — **pôle déclaratif** : la logique de grant vit dans LA règle (une), pas
  en JS dupliqué par hook (7 migrations de durcissement de règles dans l'historique du repo
  = 7 chances de drift invisible au pôle hooks) :

  ```
  @request.auth.id != "" && (
      users ~ @request.auth.id
   || (event != "" && (event.teams.members ~ @request.auth.id
                    || event.guestUsers ~ @request.auth.id
                    || event.createdBy = @request.auth.id))
   || teams.members ~ @request.auth.id
   || publicData = true
  )
  ```

- hooks `onRecordAfterDeleteSuccess` **post-commit** par collection syncée (pas de
  tombstone fantôme sur rollback ; cascades existantes → tombstones enfants automatiques).
  Exclusions : `locks` (éphémère, auto-inoffensif via `expiresAt`) ;
  `ingredients`/`categories` (delete impossible hors superuser — hook optionnel). Pas de
  hook sur `teams` (non syncée côté client ; ce sont les tombstones des enfants syncés qui
  rattrapent une suppression de team).
- cron de purge, horizon **90 j** (aligné `epochFilter`).
- client : **canal central dans la lib** — la lib possède sa propre `createSyncCollection`
  sur `deletions` (table Dexie + résolution `targetCollection` → table + purge par
  `targetId`), déclarée au registre C2 comme capacité centrale unique. Zéro couplage des
  stores (couplage inverse : la lib dépend de son schéma).

**3. Mapping hooks (grant réel vérifié verbatim dans les migrations)** :
`events` → users+teams (valeurs) ; products/purchases/event_materiel/event_todos → event ;
teamdocs → teams et/ou event (les deux optionnels) ; materiels → users et/ou teams
(ownerUser/teamId) ; materiel_loan → users et/ou teams (borrowerUser/ownerId — **PAS
event** : le champ eventId n'entre dans aucune règle) ; share_links → users (auteur-only
depuis hardening, aucune relation) ; recipes/ingredients/categories → publicData.

**4. Filet + narrowing — une primitive, appelée par la lib** : `reconcile()` exécuté par la
lib après chaque fetch complet **exhaustif par construction** (collections `sessionCursor` :
events, teamdocs, materiel, materiel_loan ; init de scope pour les collections scopées) :
purge des lignes locales absentes de la réponse, **exclusions explicites** (products
virtuels). Appliqué aussi au fetch complet d'events **dans la fenêtre `epochFilter`** :
couvre `team_left`, le retrait `guestUsers`, et les fantômes du membre parti d'une team
ensuite supprimée — cas que les tombstones ne couvrent pas (la règle, évaluée en temps
réel, exclut les partis). Le SSE `team_left` déclenche déjà un `forceRefresh` ; il ne
manquait que la purge.

**5. Frontières documentées** : membre parti avant le delete (→ filet/narrowing) ; échec
post-commit de l'écriture de la tombstone (→ filet) ; absence > 90 j (→ filet) ; la
collection `deletions` exigera l'authentification (pas de lecture anonyme de « ce record a
été supprimé »).

**6. Documentation requise (demande explicite de l'auteur)** : le mécanisme tombstone doit
rester correct à la **création de nouvelles collections** — checklist d'authoring étendue
(hook `deletions` : transporteurs à remplir + clause de règle à vérifier), section
`deletions` dans `docs/pocketbase_collections.md`, ADR au moment du spec. Reporté au
ticket 06 (item 4 ; asymétrie `event_todos` à aligner item 5).

Corrections apprises en route (verbatim migrations) : `share_links` = auteur-only ;
`materiel_loan` non event-scopé ; `teams.isPublic` inutilisé, `events` sans `isPublic` ;
`categories.deleteRule` référence un champ `createdBy` inexistant (delete impossible) ;
`event_todos` n'a pas la clause créateur des autres enfants d'event.
