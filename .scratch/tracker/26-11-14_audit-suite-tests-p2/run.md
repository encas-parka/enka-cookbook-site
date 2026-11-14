# Run — Audit suite de tests, P2 (coût + dette résiduelle)

Profil : **delegated**. Base : `1e362b1693f145043cc5cc05ffa7ebecfcb98ccc`
(`mig/pocketbase`, 14-11-2026). Investigation préalable faite par l'orchestrateur
(pas d'agent Investigator) : les faits ci-dessous viennent des runs du 14-11.

Source : `.scratch/tracker/backlog/26-11-08_debt_audit-suite-tests.md` et son
annexe `.agents/plans/26-11-11_audit-suite-tests.md`.

## État du monde

- Canon tests à la base : **194 fichiers / 1508 tests verts, 155,82 s**
  (`/tmp/agents/tests-baseline.log`, `bunx vitest run`).
- `pool: "threads"` **adopté** (ticket 01, `5ae5c0f6`) : run complet
  post-configuration **194 fichiers / 1508 verts, 151,00 s**
  (`/tmp/agents/tests-pool-threads.log`) ; A/B contrôlé du 14-11 : 155,8 →
  121,9 s, l'écart du run frais relevant du bruit machine.
- Canon post-ticket 02 : **194 fichiers / 1509 tests verts, 120,64 s** — le
  test de garde de `MaterielForm` ajoute un cas
  (`/tmp/agents/tests-ticket02-full-rerun.log`).
- Post-ticket 03 : suite ciblée **1 fichier / 5 tests verts**
  (`/tmp/agents/tests-ticket03-targeted.log`) ; check complet **223 fichiers /
  0 erreur / 0 warning** (`/tmp/agents/check-ticket03.log`) ; run complet attendu
  **195 fichiers / 1514 tests**, réservé au portail.
- Post-ticket 04 : parcours ciblés **3 fichiers / 11 tests verts, 11,45 s**
  (`/tmp/agents/tests-journey-selectors.log`) ; check complet **223 fichiers /
  0 erreur / 0 warning** (`/tmp/agents/check-journey-selectors.log`). Aucun cas
  ajouté : canon complet inchangé, **195 fichiers / 1514 tests**, portail.
- Post-ticket 05 : suites ciblées **11 fichiers / 93 tests verts** (stores,
  `/tmp/agents/tests-ticket05-stores.log`) et **7 fichiers / 40 tests verts**
  (composants, `/tmp/agents/tests-ticket05-components-rerun.log`) ; check
  complet **223 fichiers / 0 erreur / 0 warning**
  (`/tmp/agents/check-ticket05-full.log`). Aucun cas ajouté : canon complet
  inchangé, **195 fichiers / 1514 tests**, portail.
- Portail (HEAD `da717d80`) : premier run **2 rouges / 1512 verts** (195
  fichiers, 125,54 s, `/tmp/agents/tests-portal-final.log`) —
  `LoansPage.journey` (« Annulée » absent) et `pb-sync-fullchain`
  (`recipes`, 0/456). Rejeu ciblé **2 fichiers / 13 verts**
  (`/tmp/agents/tests-portal-retry-targeted.log`) ; run complet rejoué
  **195 fichiers / 1514 verts, 120,93 s**
  (`/tmp/agents/tests-portal-final-retry.log`).
- Clôture (HEAD `6d414e15`) : les deux flakes observés sont corrigés (attente
  de l'état rendu et de la propagation bridge, plus de budget de ticks figé) ;
  run complet **195 fichiers / 1514 tests verts, 132,66 s**
  (`/tmp/agents/tests-final-head-2.log`). Le motif `waitForTick` restant dans
  les tests de store sort en backlog (`26-11-14_debt_waitfortick-bridge.md`).
- Variante rejetée : `--no-isolate` = 38,07 s mais **26 fichiers / 84 tests
  rouges** (`/tmp/agents/tests-no-isolate.log`).
- Typecheck : `cd svelte-app && bun run check` (svelte-check-native + tsc).
  Dernier canon P1 : 223/0, à rejouer au portail.
- WIP étranger : `.scratch/tracker/26-11-14_avis-recettes/` (untracked, hors
  zone). Ne pas toucher, ne pas committer.

## Faits localisés

| # | Fait | Ancrage | Certitude | Preuve |
|---|---|---|---|---|
| 1 | L'outlier `QuickAdd` n'est pas le fichier : le premier fichier d'un worker paie le graphe partagé | `components/eventMateriel/__tests__/QuickAddEventCatalogModal.test.ts` | mesuré | seul 13,47 s (transform 44 %, import 26 %, tests 20 %) ; `EventMaterielForm.test.ts` seul 12,07 s ; les deux ensemble 13,99 s |
| 2 | `isolate: false` pollue mocks de module et singletons | `svelte-app/vitest.config.ts` | mesuré | 26 fichiers / 84 tests rouges ; `session-realtime-signals` 12, `globalstate-identity-cache` 11, `pb-collection-subscribe` 10… |
| 3 | `pool: "threads"` est vert et plus rapide | `svelte-app/vitest.config.ts` | mesuré | 121,94 s, 1508/1508 |
| 4 | `Suggestions.title` n'est passée par aucun parent | `components/ui/Suggestions.svelte` | mesuré | 4 usages de `<Suggestions`, aucun `title=` |
| 5 | `MaterielForm.loading` et `error` ne sont jamais assignés | `components/teamMatos/MaterielForm.svelte` | mesuré | grep : lectures seules ; seul appelant `MaterielModal.svelte`, `handleSubmit` async |
| 6 | `EventDocumentsBloc` est monté par 4 pages, sans test dédié | `components/documents/EventDocumentsBloc.svelte` | mesuré | `EventMaterielPage`, `EventProductsPage`, `EventRecipesPage`, `EventTodosPage` |
| 7 | 18 mocks `eventsStore` restent hors fabrique | `svelte-app/src/lib/**/__tests__/` | mesuré | liste au ticket 05 |
| 8 | Les parcours de page sélectionnent par copie/markup | `routes/__tests__/*.journey.test.ts` | mesuré | `getByText(..., "Enregistrer"/"Ajouter un repas"/"Effacer")`, `h1.closest("button")` |
| 9 | Le canon de sélection est déjà écrit | `docs/svelte-app.md` § Canons de vérification | doc | rôle, `aria-label`, `role="heading"`, `data-section`/`data-value`/`data-action`/`data-sort`/`data-facet` |

## Pièges

- `vi.restoreAllMocks()` ne restaure pas les mocks de module : c'est la cause
  principale des 84 rouges en `isolate: false`.
- Dans `svelte-app/`, `bun check` exécute le script local ; le check TS seul est
  `bun run check` depuis la racine.
- Formatter = `bun fmt <fichiers>` (natif bun), jamais le format global.
- `data-action="reset-filters"` existe déjà sur le badge de remise à zéro
  (`EventMaterielControls`) : les boutons de panneau prennent `clear-filters`
  pour rester ciblables séparément.
- Un `data-action="save"` peut exister deux fois dans `EventEditPage` (barre de
  navigation + bouton flottant mobile) : le premier du DOM est celui de la barre.

## Décisions du run

- **Coût** : adopter `pool: "threads"` ; rejeter `isolate: false` avec la
  mesure écrite dans le canon. Aucun test supprimé.
- **`MaterielForm.loading`** : câbler sur la soumission (`onSubmit` peut être
  async) plutôt que retirer — la surface (disabled + spinner) était voulue et
  la garde anti-double-submit a une valeur réelle ; `error` mort est retiré.
- **`Suggestions.title`** : retirer la prop et son rendu.
- **`EventDocumentsBloc`** : test dédié au seam composant, marqueurs stables.
- **Parcours de page** : marqueurs `data-action`, copie réservée aux assertions
  de contenu rendu ; l'ordre DOM reste réservé au contrat de tri.
- **Fabrique `eventsStore`** : migrer les 18 occurrences maintenant, en deux
  paliers committables (stores puis composants).

## Tickets

| # | Ticket | État |
|---|---|---|
| 01 | `issues/01-cout-execution.md` | résolu (`5ae5c0f6`) |
| 02 | `issues/02-surfaces-mortes.md` | résolu (`e9550767`, `809d2335`) |
| 03 | `issues/03-event-documents-bloc.md` | résolu (`9547c26b`) |
| 04 | `issues/04-selecteurs-parcours.md` | résolu (`30417256`) |
| 05 | `issues/05-fabrique-events-store.md` | résolu (`066d5afe`, `1673d346`, `0493f554`) |

## Détail ticket 03 — `EventDocumentsBloc`

- Marqueurs posés : `data-action="create-document"` (bouton Nouveau),
  `data-action="see-all-documents"` (lien de liste), `data-doc-id={doc.id}`
  (chaque lien de document). Garde `{#if canEdit}` interne retirée ; la garde
  externe du composant porte `canEdit=false` (les 4 pages montantes passent la
  prop, aucune ne double la condition).
- Test `components/documents/__tests__/EventDocumentsBloc.test.ts` : 5 cas au
  seam composant (store `teamdocsStore` hoisted + `navigate` mocké), assertions
  sur les marqueurs (`data-doc-id`, `data-action`) et l'ordre DOM, jamais sur la
  copie de date ; la copie n'apparaît que pour le message d'état vide.
- Document durable : aucun ajout — les marqueurs relèvent du canon déjà écrit
  (`docs/svelte-app.md` § Canons de vérification, sélecteurs de test).

## Détail ticket 04 — sélecteurs des parcours

- Marqueurs posés : `data-action="edit-title"` (bouton porteur du `h1`),
  `data-action="save"` (barre de navigation + flottant mobile),
  `data-action="add-meal"` (les deux boutons) dans `EventEditPage` ;
  `data-action="clear-filters"` sur les panneaux `EventMaterielFilters` et
  `MaterielFilters` ainsi que sur l'état vide de `MaterielPage` ;
  `data-action="save"` sur le footer d'`EventMaterielModal`.
- Écart ticket : le « Enregistrer » du parcours d'allocation appartient au footer
  de la modale inline d'`EventMaterielPage`, pas à `EventMaterielModal`. Le
  marqueur `save` y est posé aussi (même sémantique ; modales montées à la
  demande, donc sélecteur unique au clic).
- Trois parcours migrés sur les marqueurs : plus de `h1.closest("button")`, plus
  de `getByText` d'action. Conservés : titre relu, libellé de badge, valeur du
  `h1`, ordre DOM des groupes (contrat de tri) et assertions `reset-filters` du
  badge.
- Tests ciblés 3 fichiers / 11 verts ; check 223/0/0. Commit `30417256`.

## Détail ticket 05 — fabrique `eventsStore`

- 18 fichiers migrés (11 stores, 7 composants). Grep de contrôle : plus aucun
  `vi.mock("$lib/stores/EventsStore.svelte", () =>` inline ; les 23 occurrences
  `async` restantes sont les 18 fichiers migrés + les 5 fichiers déjà migrés
  antérieurement (`5f155267`, ancêtre de la base du run).
- Écart mesuré : `ExternalEventsCard` mute `count`/`syncFailed` sur l'objet
  hoisted entre deux cas. La copie faite par `mockEventsStoreModule` fige ces
  scalaires à l'évaluation du factory → 2 rouges au premier run composants
  (`/tmp/agents/tests-ticket05-components.log`). Correction locale : fusion des
  méthodes de contrat **dans** l'objet vivant
  (`Object.assign(eventsStoreMock, mockEventsStoreModule().eventsStore)`) puis
  retour de cet objet — overrides, mutations et assertions inchangés.
- Piège durable consigné : `docs/svelte-app.md` § Canons de vérification
  (fabrique `eventsStore` : copie à l'évaluation, identité requise pour les
  scalaires mutés).
- Aucun test ajouté ni retiré (diff limité aux blocs de mock) ; canon complet
  attendu 195 fichiers / 1514 tests, portail.
- Commits : `066d5afe` (`test(stores): …`), `1673d346`
  (`test(components): …`), `0493f554` (`docs(test): …`).

## Revue de fin de run

Deux reviewers (standards et spec) sur `9ed73acb..HEAD`, lecture seule.
Verdict : spec satisfaite sur le fond, aucun bloquant ; écarts mineurs, tous
corrigés dans le correctif de revue.

- **Traçabilité du portail** (majeur, standards) : le rouge du premier run et le
  vert au rejeu sont désormais dans l'état du monde ci-dessus ; la flakiness
  sort en backlog (voir Constats différés).
- **Assertion de copie** (mineur, standards) : l'état vide d'`EventDocumentsBloc`
  porte `data-state="empty"` ; le test asserte le marqueur, plus le message.
- **Garde non exercée** (mineur, deux reviewers) : le test de non-réentrance
  retire `disabled` avant le second clic — jsdom délivre alors réellement
  l'événement et la garde `loading` est prouvée.
- **Marqueur ambigu** (mineur, deux reviewers) : le CTA d'état vide de
  `MaterielPage` prend `data-action="clear-filters-empty"` ; `clear-filters`
  reste unique au panneau. Canon complété (unicité du marqueur dans l'état
  testé).
- **Doc de fabrique** (mineur, deux reviewers) : la note ne promet plus
  l'identité des deux méthodes de contrat (enveloppées dans un nouveau
  `vi.fn`) et signale l'écrasement possible par `Object.assign`.
- **Traçabilité des commits** (mineur, standards) : `0493f554` ajouté ;
  l'attribution des 5 fichiers déjà migrés est corrigée (`5f155267`).
- **Guard redondant** (nit, standards) : `if (!isValid || loading)` conservé
  comme garde défensive explicite ; le test couvre désormais la branche.
- **Flakes de clôture** : `LoansPage.journey` attendait l'écriture transport
  sans attendre le rendu ; `pb-sync-fullchain` attendait un nombre de ticks
  figé après `initialFetch`. Les deux passent à une attente par condition
  (commit `6d414e15`) ; le motif `waitForTick` restant est inventorié en
  backlog.
- Correctifs de revue : `bdfe7b56` (tests), `5d68c5ab` (docs), `34ba567f`
  (tracker), `6d414e15` (flakes).

## Constats différés

- **Attentes par ticks fixes après le bridge** — sorti en backlog :
  `.scratch/tracker/backlog/26-11-14_debt_waitfortick-bridge.md`. Les deux
  flakes observés au portail (`LoansPage.journey`, `pb-sync-fullchain`) sont
  corrigés par une attente conditionnelle au HEAD `6d414e15` ; restent les
  `waitForTick(5)` suivis d'assertions sur le bridge/store dans les autres
  suites de stores (motif latent, non observé après correctif). Aucun test
  supprimé.
