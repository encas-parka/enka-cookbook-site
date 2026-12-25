# ADR 0030 — Duplication emprunteur : primitives extraites, parité ciblée, double-runtime réaffirmé

> Statut : accepté (25-12-2026). La règle opérante du double-runtime vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Hooks et routes
> serveur (« compromis double-runtime JSVM/Vitest, pas une impossibilité
> moteur ») ; le patron de test de parité existant est
> [`borrower-calendar.test.ts`](../../svelte-app/src/lib/db-sync/__tests__/borrower-calendar.test.ts)
> et [`borrower-loan-policy.test.ts`](../../svelte-app/src/lib/utils/__tests__/borrower-loan-policy.test.ts).
> Le travail restant est décrit aux points 2 à 4 et suivi au tracker local
> (`ready-for-agent`), borné à une session.

## Contexte

Le lot Emprunteurs d'équipe a livré des libs JSVM autonomes (`pocketbase/pb_hooks/lib/borrower-*.js`)
qui partagent des primitives, messages et plafonds recopiés : validation
d'items et messages jumeaux entre `borrower-loan-create.js` et
`borrower-loan-edit.js`, `isUniqueViolation` / `isOwner` / `isTeamMember`
entre `borrower-admin.js`, `borrower-settings.js`, `borrower-join.js` et
`borrower-space.js`, tampon de clôture recopié trois fois
(`borrower-admin.js::planAskedLoanCancel`, `borrower-loan-edit.js::decideBorrowerLoanCancel`,
`decideBorrowerLoanReturn`), plafonds du contrat (500, 20, longueur d'`entryId`)
dispersés entre libs serveur et composants SPA, squelette de route rejoué par
`borrower-loan-update/cancel/return.pb.js` et `borrower-revoke.pb.js`.

La contrainte réelle est le compromis double-runtime : les libs sont CJS
(`module.exports`), chargées dans le handler par `require(__hooks + "/lib/…")`,
et importées directement par Vitest ; un `require` relatif top-level
inter-libs casserait l'import Vitest (projet `type: module`).

## Décision

1. **Le compromis double-runtime est réaffirmé tel quel** : libs autonomes,
   `require(__hooks + "/lib/…")` dans le handler, faits injectés, pas de
   `require` inter-libs. L'injection n'est pas généralisée : elle reste
   réservée aux deux règles substantielles extraites (points 2b et 2c), sur
   le patron `account-deletion.js::activeStatuses` / `decideLoanClosure`.
2. **Extraction bornée** à ce qui a un contrat unique ou qui ne traverse pas
   le double-runtime :
   - **a. Constantes client** : `NOTES_MAX_LENGTH = 500` exporté par
     `svelte-app/src/lib/services/pb-borrowers-space.ts` et importé par les
     trois formulaires (`borrowerSpace/*`, copies locales supprimées,
     `RETURN_NOTES_MAX_LENGTH` unifiée) ; `MAX_INVITE_EMAILS` reste dans
     `pb-borrowers-owner.ts`, `newPbId` dans `pb-id.ts`. Aucun import runtime
     SPA → `pocketbase/pb_hooks` (frontière de build) ; c'est un test Vitest
     qui importe les modules réels et vérifie les égalités.
   - **b. Tampon de clôture** : le mapping `stamp`/`keep`/`clear` →
     `completedAt/ById/ByName` rejoint `materiel-loan-trace.js` (déjà
     propriétaire de `decideLoanClosure`), injecté **comme fait obligatoire**
     dans `borrower-admin.js::planAskedLoanCancel`,
     `borrower-loan-edit.js::decideBorrowerLoanCancel` et
     `decideBorrowerLoanReturn` (pas de repli local alternatif).
   - **c. Validation d'items create↔edit** : `validateLoanItems` et les 7
     messages d'items (`emptyItems`, `invalidItem`, `duplicateItem`,
     `unknownItem`, `invalidQuantity`, `outOfStock`, `quantityExceedsStock`)
     dans la lib autonome CJS `borrower-loan-validation.js` (sans `$app`, sans
     require inter-libs), chargée par `borrower-loan-create.pb.js` et
     `borrower-loan-update.pb.js` et injectée comme fait obligatoire dans les
     deux décisions.
3. **Parité ciblée** (patron `borrower-calendar.test.ts`) pour le reste copié :
   constantes client↔serveur et serveur↔serveur ; messages create↔edit
   restants (`forbidden`, `invalidDate`, `invalidDateOrder`, `notesTooLong`,
   `askedCapReached`) et classification de dates sur les cas de contrat
   commun ; `isUniqueViolation` sur admin/join/settings (batterie de formes
   d'erreur PB) ; `isOwner`/`isTeamMember` sur admin/settings/join/space ;
   `TERMINAL_STATUSES`/`isTerminalStatus` et `isValidEntryId` entre
   `borrower-loan-edit.js` et `materiel-loan-trace.js`. Pas de parité dédiée
   pour `text`, `finiteNumber`, `parseArrayOrJson` : coercitions totales de
   3 lignes, déjà exercées par la surface de chaque lib.
4. **Divergences nommées, pas figées par une parité fausse** : `notes`
   non-chaîne (create coerce en `""` et accepte ; edit refuse
   `invalidNotes`) — le ticket tranche (proposé : aligner create sur le
   refus) ; les fonctions de jour homonymes ont des contrats distincts
   (`borrower-calendar.js::dayOf` découpe 10 caractères, `borrower-loan-create.js::dayOf`
   exige `YYYY-MM-DD` avec suffixe minuit UTC optionnel, `borrower-loan-edit.js::parseDay`
   valide le calendrier) — la parité de dates se limite aux cas de contrat
   commun ; `borrower-loan-edit.js::readEntries` et
   `materiel-loan-trace.js::parseModifications` diffèrent sur le filtre des
   éléments non-objets — aligner `readEntries` sur `parseModifications` ou
   documenter l'écart dans le ticket.

## Alternatives rejetées

- **Helper de route partagé pour les quatre routes** (`borrower-loan-update/cancel/return`,
  `borrower-revoke`) : le squelette (auth, lecture fraîche du prêt,
  résolution `team_borrowers`, décision → 403/400/noop, projection) existe,
  mais les points de variation (catalogue, `askedCount`, settings, stocks,
  effets stock, décision) dominent ; extraire exigerait d'injecter `$app`,
  transaction, classes d'erreur et projection, intestable sous Vitest sans
  faux txApp. Les en-têtes de route portent déjà le contrat par route.
- **Extraction généralisée (Option 1)** : coût de signature sur ~10 libs et
  leurs tests, replis locaux existants créeraient deux chemins, et
  l'unification aveugle figerait des contrats distincts (divergences du
  point 4).
- **Option 2 pure — maintenir la duplication + parité** : laisse des copies
  supprimables sans coût runtime (bornes client ×3, tampon de clôture ×3) ;
  la parité reste le garde-fou du reste copié, pas une fin en soi.

## Conséquences

- Les copies supprimables disparaissent (constantes client, tampon de
  clôture, validation d'items) ; les copies restantes sont couvertes par des
  tests de parité qui rougissent à la première dérive.
- Les signatures de `decideBorrowerLoanCreate` / `decideBorrowerLoanUpdate` /
  `decideBorrowerLoanCancel` / `decideBorrowerLoanReturn` et
  `planAskedLoanCancel` portent le fait injecté obligatoire ; les tests
  injectent la lib réelle.
- Une correction de borne ou de message d'items n'a plus qu'un site ; les
  plafonds client et serveur sont alignés par test, sans import croisé.

## Conditions de réouverture

- **Le compromis double-runtime tombe** (projet hors `type: module`, ou JSVM
  acceptant ESM) : un helper partagé chargé directement par les libs redevient
  possible et rouvre les points 1, 2 et l'option du helper de route.
- **Un troisième consommateur de la validation d'items** : étendre
  `borrower-loan-validation.js` et rouvrir la parité plutôt que recopier.
- **Un cinquième consommateur du squelette de route** ou l'arrivée d'un faux
  txApp testable : le helper de route redevient défendable.
- **Une divergence nommée au point 4 devient un comportement voulu** (ex.
  `notes` non-chaîne acceptée à la création) : le documenter au doc de
  domaine plutôt que par un test de parité.
