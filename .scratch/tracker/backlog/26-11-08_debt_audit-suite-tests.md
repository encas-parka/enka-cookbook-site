> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: someday · Source: revue post quick-win G4 (08-11) · Ancre: `svelte-app/src/lib/**/__tests__/`

# Audit d'optimisation et de simplification de la suite de tests composants

**Constat** — la suite est large (189 fichiers, 1412 tests, 169 s au run du
11-11), mais elle a grossi par lots successifs sans revue transversale :
doublons de harnais (resetState ×10, mock `eventsStore` ×23 — voir les deux
entrées liées ci-dessous), variations silencieuses entre fichiers, et un
warning transitoire observé en run complet (`failed to load virtual css module
… AuthModal.svelte`), absent en run ciblé. Le coût d'exécution et le risque de
fuite inter-tests ne sont pas mesurés. Le warning n'a **pas été reproduit** au
run du 11-11 (189/189 verts) ; à surveiller s'il réapparaît.

**Sortie attendue** — une note d'audit, pas une implémentation :
1. cartographie des harnais et fixtures (duplication, variations, couverture) ;
2. mesures de coût (temps par fichier, isolation, setup jsdom, imports) ;
3. inventaire des flakies/warnings et de leur reproductibilité ;
4. actions classées : fusionner/paramétrer, extraire, supprimer, ou laisser —
   avec le gain attendu et le risque.

**Entrées liées** (à traiter dans l'audit ou à requalifier) :
- resetState ×10 : **consolidé le 11-11**, entrée supprimée (helper `harness/reset.ts`).
- `26-11-08_debt_events-store-mock-factory.md` : fabrique livrée, 5 pages
  migrées ; reste 18 occurrences en migration opportuniste.

**Audit livré le 11-11** — `.agents/plans/26-11-11_audit-suite-tests.md` :
43 fichiers composants à garder à HEAD (44 à l'audit ; `EventDocumentsFieldset`
supprimé par le WIP `32510452`), 10 à réécrire (assertions de copie), 9 à
fusionner (feuilles couvertes par le parent), 0 à supprimer en bloc. Le volume
n'est pas le problème : 7 % du temps seulement en assertions, la dérive est
localisée (copie, granularité feuille, harnais).

**P1 livré le 13-11** (run `26-11-11_audit-suite-tests`) : 10 réécritures,
9 fusions avec preuves de rouge, 3 parcours de page (édition, matériel+resync,
RSVP) + `MaterielPage`. Canon final : **194 fichiers / 1508 tests / 157,5 s**,
typecheck 223/0. Le `[!]` documents est justifié par la suppression du fieldset
par le WIP ; `Suggestions.title` reste une prop morte (entrée dédiée).

**Reste** — P2 : outlier `QuickAddEventCatalogModal` (10,7 s), `isolate: false`
avec test de pollution. 18 occurrences `eventsStore` en migration opportuniste.
Constats de revue : sélecteurs des parcours de page (copie/markup/ordre),
`MaterielForm.loading` mort, `EventDocumentsBloc` inline sans test dédié,
`Suggestions.title` morte. Ne pas supprimer de tests pour la vitesse.
