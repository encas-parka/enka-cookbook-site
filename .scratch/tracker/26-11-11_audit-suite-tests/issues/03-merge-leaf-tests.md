# 03 — Fusionner les tests feuilles

Type: task
Status: open
Blocked by: 02

## Goal

Pour chaque fichier feuille classé « Fusionner », ajouter d'abord l'assertion
de contrat au seam du parent (créé par le ticket 02 ou déjà existant), vérifier
qu'elle rougit sans le comportement, puis supprimer le fichier feuille. Aucune
perte de couverture.

Lire `.agents/plans/26-11-11_audit-suite-tests.md` § « Fusionner » et le
rapport de run (mapping feuille → parent laissé par le ticket 02).

## Acceptance criteria

- [ ] `eventMateriel/__tests__/EventMaterielControls.test.ts` → assertion
      tri/filtre dans le test de page matériel.
- [ ] `eventMateriel/__tests__/EventMaterielFilters.test.ts` → assertion
      d'état des filtres dans le test de page matériel.
- [ ] `teamMatos/__tests__/MaterielFilters.test.ts` → assertion de filtre dans
      le test de page matériel d'équipe.
- [ ] `teams/__tests__/TeamFormFields.test.ts` → assertion de binding dans
      `TeamDetailModal` / `CreateTeamModal`.
- [ ] `ui/__tests__/CheckboxBadge.test.ts` → assertion coché/onchange dans un
      parent (filtre ou formulaire).
- [ ] `ui/__tests__/RadioBadge.test.ts` → couvert par `RadioBadgeGroup`/parent.
- [ ] `ui/__tests__/RadioBadgeGroup.test.ts` → assertion de sélection dans le
      parent filtre.
- [ ] `ui/__tests__/RetryNotice.test.ts` → états d'erreur des cartes/pages déjà
      couverts ; vérifier avant suppression.
- [ ] `ui/__tests__/Suggestions.test.ts` → max/disabled/titre dans
      `AutocompleteInput`.
- [ ] Chaque suppression est justifiée dans le rapport par l'assertion parente
      et une preuve de rouge sans le comportement.
- [ ] Suites ciblées vertes, `bun run check` vert, commits path-scoped,
      attestation.

## Notes

- Ne supprimer aucun fichier avant que l'assertion parente existe et soit
  vérifiée. Si un parent manque, STOP & report (ne pas recréer un test feuille
  sous un autre nom).
- Un fichier feuille peut rester si le parent ne peut pas porter le contrat
  sans devenir artificiel ; le justifier dans le rapport.
