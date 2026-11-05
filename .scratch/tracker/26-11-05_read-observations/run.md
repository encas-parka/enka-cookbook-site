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

- **01** : plage de dates posée dès la résolution de l'événement, avant le
  fetch ; en cas de store vide, l'état vide n'accuse plus les filtres.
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

## Findings différés

Vide à l'ouverture.
