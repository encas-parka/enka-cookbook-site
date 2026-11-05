# Run — Lecture honnête (observations de lecture)

> **Profil** : pas-à-pas — portail après chaque ticket.
> **Spec** : `spec.md` · **Tickets** : `issues/01` à `03`.
> **Base d'implémentation** : le commit de baseline — celui qui introduit ce
> fichier (`git log --grep "open the read-observations run"`) ·
> **HEAD à l'ouverture** : `a49640ee`.
> **Clôture** : review `base…HEAD`, purge du dossier de run.

## État du monde (ouverture, 05-11)

- **Canon** : `check` 204 fichiers / 0 erreur ; `test` 157 fichiers / 1135
  tests verts ; `cycles` 474 fichiers, 4 SCC baseline, aucun nouveau.
  Logs : `/tmp/orchestrate/canon-check.log`, `canon-tests.log`,
  `canon-cycles.log`.
- **WIP étranger** :
  - `.scratch/tracker/26-10-08_feat_admin-only-server-enforcement.md` supprimé
    dans l'arbre (déplacement vers `backlog/`, copie commitée en `b2058826`) —
    non commité, hors zone de code, laissé tel quel.
  - Claims `.scratch/wip/action-error-seam.md` et
    `.scratch/wip/ticket15-ui-frontiere.md` en `AWAITING-OK` (travaux
    antérieurs) — aucun chevauchement actif avec les tickets 01–03.
- **Zones du run** : `stores/ProductsStore.svelte.ts` (plage de dates),
  `components/eventProducts/ProductsCards.svelte`, `db-sync/pb-collection.ts`,
  `db-sync/presence.ts`, `main.ts`, `stores/SyncFreshnessStore.svelte.ts`,
  `components/ui/SyncFreshnessBanner.svelte`.
- **Harnais disponibles** : `pb-collection-*.test.ts` (fake PB + Dexie réelle),
  `presence.test.ts` / `presence-runtime.test.ts` (réducteur pur),
  `products-store-init-verdict.test.ts` (Dexie réelle),
  `SyncFreshnessBanner.test.ts` (composant, `mountSvelte`).

## Faits mesurés à l'ouverture

Détail et conséquences dans `spec.md` ; ici l'ancre et le label.

- `#rebuildGroups()` rend `#groups = {}` tant que `dateRange.start`/`end` sont
  nuls ; `initialize` ne pose la plage qu'à l'étape 5, après `initialFetch`.
  Le `catch` sort avant → cache chargé, groupes vides. (`mesuré`, lecture)
- `presence` ne reçoit un échec réseau que d'une passe d'orchestrateur :
  `afterSend` ne voit que les réponses, et `needsServerProbe` exige
  `unreachable`. (`mesuré`)
- La bannière ne suit que `onSyncPass` ; aucun fetch de page ne la touche.
  (`mesuré`)
- Politique de curseur : `sessionCursor` pour `events`, `teamdocs`, `materiel`,
  `materiel_loan`, `recipes` ; delta pur pour `products`/`purchases`/
  `event_materiel`. (`doc` : `db-sync/README.md` § Session cursor invariant)

## Décisions du run

- **01** : plage de dates posée dès la résolution de l'événement, avant
  `#startDataSubscription` (`setAvailableDates` porte déjà
  `initializeSmartRange`) ; doublon de l'étape 5 retiré ; l'état vide n'accuse
  les filtres que si `hasDataFor(currentMainId)`.
- **02** : seam `read-observations` émis par `runFetch` ; seul l'échec de
  transport va à `presence` ; `AbortError` jamais observé ; succès déjà couvert
  par `afterSend`.
- **03** : `recordRead` — succès éteint la bannière, échec la lève ;
  horodatage inchangé (dernière passe complète) ; repli `syncMeta`.
- **Différé** (condition de réexamen dans `spec.md`) : sonde → resync.

## Pièges

- Le seam est aussi traversé par les resyncs : la double observation est
  idempotente ; le verdict de passe est écrit après `allSettled` et doit gagner
  sur les succès intermédiaires.
- `architecture.test.ts` interdit les imports app-side depuis `db-sync` :
  câblage dans `main.ts`.
- Ne jamais classifier `AbortError` comme panne (auto-cancel SDK, navigation).
- `SyncFreshnessBanner` ne s'affiche que si `lastSyncAt` existe : le repli
  `syncMeta` est ce qui permet la bannière sur un cold boot hors ligne.
- `import type Default, { Named } from "…"` est refusé par le transform
  oxc/Vite (« a type-only import can specify a default import or named
  bindings, but not both ») — deux imports séparés. Le typecheck ne le voit
  pas ; c'est le test qui rougit.
- `FakePocketBase.failNextFetch(collection, error)` consomme une entrée par
  `getFullList` : pour faire échouer le retry « delta 0 / local vide » (second
  appel), un client local piloté par compteur est plus direct.
- Le filtre de plage est **lexical** : les clés `byDate` sont `YYYY-MM-DD`
  (`TEST_DATE`) alors que `event.date` peut porter une heure ISO complète. Un
  fixture dont la date d'event a une heure exclut le produit du range — aligner
  les deux formats dans les tests store.
- `hasDataFor` exige un `currentMainId` non nul : le composant garde la
  condition `currentMainId !== null && hasDataFor(currentMainId)`.
- Test composant `ProductsCards` : seam composant réel + `productsStore` mocké
  (les deux états testés n'ont aucun groupe, donc les cartes produit ne sont
  jamais instanciées) ; le store a ses propres tests d'intégration.

## Journal des tickets

### 01 — plage de dates avant le fetch (05-11)

- Commits : `adc1b142` (store + test de verdict), `f717a0c8` (composant +
  test d'état vide).
- Canon : check 204 fichiers / 0 erreur ; tests 158 fichiers / 1138 tests
  verts (canon + 1 fichier + 3 tests) ; `check:cycles` non relancé, aucun import
  déplacé.
- `#syncWithEventMeals` repose la plage à la fin sur changement de repas ou de
  recettes (vérifié par lecture) ; `initialize` la pose désormais une seule
  fois, avant la souscription liveQuery.
- Conséquence produit à la click-through : un event **sans repas** et sans
  produit n'affiche plus le message « filtres » (il mentait) — vérifier que le
  parent offre un état lisible sur ce cas.

### 02 — échecs de transport des lectures → présence (05-11)

- Commits : `f19cddab` (seam `read-observations` + `runFetch` + tests),
  `de3d695a` (présence + câblage `main.ts` + tests d'architecture + docs).
- Canon : check 204 fichiers / 0 erreur ; tests 160 fichiers / 1170 tests
  verts (+2 fichiers, +32 tests) ; `check:cycles` 478 fichiers, 4 SCC baseline,
  aucun nouveau. Logs : `/tmp/orchestrate/{tests,check,cycles}-t02-*.log`.
- Le seam porte aussi `ok` (après la phase réseau et l'application locale, le
  cas échéant) mais **seul l'échec est câblé** : `ok` attend le ticket 03
  (fraîcheur), la présence garde `afterSend` comme preuve positive.
- `failNextFetch` est réutilisable par le ticket 03 ; le cas « second appel »
  se teste avec un client local à compteur.
- Fait durable écrit : `db-sync/README.md` (contrat de statut + table des
  modules), `docs/flux-session.md` §5, ADR 0007 §6 (sources d'évidence).

### 03 — la bannière suit la dernière lecture (05-11)

- Commits : `2f0b9c17` (store + tests unitaires), `009e1b98` (câblage
  `main.ts` + contrat composant + test d'architecture + docs), `fa9bf77b`
  (alignement de deux notes de doc devenues inexactes avec le consommateur
  `ok`).
- Canon : check 204 fichiers / 0 erreur ; tests 161 fichiers / 1186 tests
  verts (+1 fichier, +16 tests) ; `check:cycles` 479 fichiers, 4 SCC baseline,
  aucun nouveau. Logs : `/tmp/orchestrate/{tests,check,cycles}-t03-*.log`.
- `recordRead` incrémente la génération sur **chaque** issue : un repli
  `syncMeta` en vol est invalidé par un `ok`, un `recordPass` ou un `reset()`
  postérieur. Sans ce point, une lecture de cache lente pouvait écraser un
  horodatage plus récent.
- L'ordre du resync est figé par deux tests (store + composant) : les `ok`
  intermédiaires sont émis avant `recordPass`, donc le verdict de passe gagne.
- Le succès qui éteint la bannière est l'`ok` de `runFetch`, émis après le
  commit Dexie — jamais un 2xx d'écriture. La sonde de santé n'émet aucune
  observation de lecture ; un test d'architecture scanne `presence.ts` et
  `presence-runtime.ts`.
- `SyncFreshnessBanner.svelte` inchangé (libellé et format d'horodatage).
- Piège évité : les docs §5 de `flux-session.md` disaient encore que le succès
  de lecture n'était « pas rejoué » — vrai pour la présence, faux pour la
  fraîcheur depuis ce ticket ; la phrase est désormais scoppée à la présence.

## Findings différés

Aucun finding hors ticket à l'ouverture ni pendant 03. Le run est prêt pour sa
review `base…HEAD` et la purge du dossier.
