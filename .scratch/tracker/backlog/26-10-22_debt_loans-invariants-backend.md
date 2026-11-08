> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

# Invariants materiel_loan non garantis côté serveur

Tag: debt · Lane: decision-archi · Urgence: someday · Source: runs 26-10-22 dossier emprunt (it. 2 et 5) · Ancre: svelte-app/src/lib/components/teamMatos/loan/LoanForm.svelte (dérivée isFrozen), loan/LoanReturnForm.svelte (onQty), stores/MaterielStore.svelte.ts (completeLoanWithReturn)

Deux invariants ne vivent que dans l'UI — un appel direct (script, autre
client) peut les contourner.

## État vérifié (08-11)

1. **Fichéage des fiches closes** : `LoanForm.svelte:268` —
   `isFrozen = mode === "edit" && (isEndDatePast || loanReturned)` (date de fin
   passée : `:251-258` ; statut `completed` : `:262-264`). L'UI désactive les
   champs. Côté serveur, rien : `materiel_loan.updateRule` =
   `@request.auth.id != "" && (borrowerUser = @request.auth.id || ownerId.members ~ @request.auth.id)`
   (`pocketbase/pb_migrations/1791277647_collections_snapshot.js:2611`) —
   aucune condition de statut ni de date.
2. **Cohérence des déclarations de retour** : `LoanReturnForm.svelte:284-291`
   plafonne `lost + broken ≤ quantity` (`onQty`). `completeLoanWithReturn`
   (`MaterielStore.svelte.ts:1029-1063`) propage les valeurs telles quelles ;
   aucun hook ne les valide.

Hooks existants sur la collection : **aucun en update**. Seuls
`cascade-delete-event.pb.js`, `cascade-delete-teams.pb.js` (suppression),
`tombstones.pb.js` (après delete) et `materiel-delete-guard.pb.js` (lecture de
`materiel_loan.materiels`, json non relationnel) la touchent.

Impact réel : `lost`/`broken` faux faussent `quantity` et `repairQuantity` en
cascade (ADR 0003 — `quantity − enEmprunt − repairQuantity`), donc la
disponibilité affichée et les sélecteurs d'emprunt. Un historique figé
réécrivable rend le registre des pertes non probant.

## Position du mainteneur (08-11)

**Client-only assumé pour le moment** — l'entrée reste ouverte comme dette
d'architecture, urgence abaissée à `someday`. Rien à implémenter avant le
cutover. Conséquence à ne pas perdre de vue : tant que c'est assumé sans être
écrit, l'hypothèse est invisible — si le client-only devient la position
durable, il lui faut une trace (ADR, ou amendement explicite d'ADR 0002 qui
pose « règles serveur volontairement grossières »), sinon la prochaine session
rouvrira le débat depuis zéro.

## Si la décision est rouverte — options (coûts vérifiés)

1. **Rules de collection** (`status != "completed" && endDate > now`) :
   grossier, sans hook — mais **casse le flux de retour** :
   `completeLoanWithReturn` met à jour l'emprunt qu'il clôt dans le même lot
   que les jambes stock (`:1047-1063`). Écartée en l'état, sauf à scinder le
   flux.
2. **Hook JSVM** (`onRecordUpdateRequest` sur `materiel_loan`, ES5) :
   - invariant 1 : refuser la mutation des champs matériels/dates sur un
     emprunt déjà `completed` (transition autorisée, état figé ensuite) ;
   - invariant 2 : à la clôture, valider par ligne `lostQuantity + brokenQuantity
     ≤ quantity` en lisant le **json `materiels` du record serveur** (le body
     client n'est pas la vérité ; `JSON.parse` + `getString`, pas de règle
     traversant du json) ;
   - laisser passer les suppressions (cascades team/event) et ne pas gêner les
     jambes stock du lot ;
   - vérification : pas de tests de hooks dans le repo — sonde
     `scripts_dev/probe-*.ts` (modèle : `probe-t20-loan-projection-atomic.ts`).
3. **Client-only assumé et documenté** (position actuelle).

Reco si réouverture : option 2, actée en ADR ; elle valide la **transition**
au lieu de la bloquer, donc le flux de retour reste intact.

## Déclencheurs qui devraient rouvrir la décision

- Un incident/écart constaté en prod (stock faux après un retour, historique
  d'emprunt modifié) — la dette devient un bug.
- L'arrivée du journal de mouvements de stock (ADR 0003) : une source de
  vérité des variations rend l'invariant `lost + broken ≤ quantity` encore plus
  structurant.
- Toute ouverture d'écriture multi-clients (script d'admin, import, second
  front) — l'UI cesse d'être le seul écrivain.

## Liens

- `svelte-app/src/lib/components/teamMatos/loan/LoanForm.svelte:251-275`
- `svelte-app/src/lib/components/teamMatos/loan/LoanReturnForm.svelte:191, 284-291`
- `svelte-app/src/lib/stores/MaterielStore.svelte.ts:1029-1063`
- `pocketbase/pb_migrations/1791277647_collections_snapshot.js:2606-2616` (rules)
- `pocketbase/pb_hooks/materiel-delete-guard.pb.js` (patron de hook lisant le json)
- `docs/adr/0002-client-side-rsvp.md`, `docs/adr/0003-materiel-stock-model.md`
