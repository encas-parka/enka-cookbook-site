> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: someday · Source: revue post quick-win G4 (08-11) · Ancre: `svelte-app/src/lib/**/__tests__/`

# Audit d'optimisation et de simplification de la suite de tests composants

**Constat** — la suite est verte et large (181 fichiers, 1362 tests, ~147 s),
mais elle a grossi par lots successifs sans revue transversale : doublons de
harnais (resetState ×10, mock `eventsStore` ×5 — voir les deux entrées liées
ci-dessous), variations silencieuses entre fichiers, et un warning transitoire
observé en run complet (`failed to load virtual css module … AuthModal.svelte`),
absent en run ciblé. Le coût d'exécution et le risque de fuite inter-tests ne
sont pas mesurés.

**Sortie attendue** — une note d'audit, pas une implémentation :
1. cartographie des harnais et fixtures (duplication, variations, couverture) ;
2. mesures de coût (temps par fichier, isolation, setup jsdom, imports) ;
3. inventaire des flakies/warnings et de leur reproductibilité ;
4. actions classées : fusionner/paramétrer, extraire, supprimer, ou laisser —
   avec le gain attendu et le risque.

**Entrées liées** (à traiter dans l'audit ou à requalifier) :
- `.scratch/tracker/backlog/26-10-26_debt_harness-resetstate-consolidation.md`
- `.scratch/tracker/backlog/26-11-08_debt_events-store-mock-factory.md`

**Reco** — commencer par un inventaire `grep`/mesure, puis un `/wayfinder` si
l'audit ouvre plusieurs chantiers ; ne pas lancer de refactor global avant
d'avoir classé les actions.
