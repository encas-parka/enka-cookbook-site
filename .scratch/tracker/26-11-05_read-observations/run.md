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

## Findings différés

Vide à l'ouverture.
