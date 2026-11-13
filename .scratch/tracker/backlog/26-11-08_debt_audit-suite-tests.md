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
44 fichiers composants à garder, 10 à réécrire (assertions de copie), 9 à
fusionner (feuilles couvertes par le parent), 0 à supprimer en bloc. Le volume
n'est pas le problème : 7 % du temps seulement en assertions, la dérive est
localisée (copie, granularité feuille, harnais). Déjà fait : resetState
consolidé, fabrique `eventsStore` + 5 pages migrées, gate de valeur dans
l'ADR 0004.

**Suite** — P1 : réécrire les 10 fichiers de copie, fusionner les 9 feuilles
après assertion parente, ajouter 2–3 tests de page. P2 : outlier
`QuickAddEventCatalogModal` (10,7 s), `isolate: false` avec test de pollution.
Ne pas supprimer de tests pour la vitesse.
