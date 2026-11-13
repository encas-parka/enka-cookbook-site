# 03 — Fusionner les tests feuilles

Type: task
Status: resolved
Blocked by: 02

## Goal

Pour chaque fichier feuille classé « Fusionner », ajouter d'abord l'assertion
de contrat au seam du parent (créé par le ticket 02 ou déjà existant), vérifier
qu'elle rougit sans le comportement, puis supprimer le fichier feuille. Aucune
perte de couverture.

Lire `.agents/plans/26-11-11_audit-suite-tests.md` § « Fusionner » et le
rapport de run (mapping feuille → parent laissé par le ticket 02).

## Acceptance criteria

> **13-11 — résolu.** Les neuf feuilles sont supprimées ; aucune n'est
> conservée. Mapping as-built et preuves de rouge : `../run.md` § 03.
> Commits : `77f14a10` (page matériel event + CheckboxBadge), `cb684946`
> (TeamFormFields, RadioBadge/Group, Suggestions), `4878469d` (RetryNotice,
> MaterielFilters + nouveau parcours `MaterielPage`), `18380937` et
> `0f2d5b0d` (revue : couverture `Suggestions`, hygiène tests), `4a50c069`
> (canons). Typecheck 223 fichiers / 0 erreur ; suite complète 194 fichiers /
> 1508 tests / 157,5 s.
>
> Assertions de présentation retirées sans report (gate ADR 0004) : classe
> `btn-active`, libellé « Filtres : », compteurs de caractères, bandeau
> admins, badge numérique, tooltip, coche/trait discontinu, titre
> `Suggestions`. `EventMaterielFilters.disabled` est atteignable (chargement
> de page) mais sans conséquence de données ; `RadioBadge`/`RadioBadgeGroup`
> n'ont aucun parent qui passe `disabled = true` (`MaterielForm` ne modifie
> jamais `loading`). La branche `disabled` de `CheckboxBadge` reste couverte
> par `BtnGroupCheck` ; celle de `RetryNotice` par la relance en vol ; celle
> de `Suggestions` (global et valeur courante) par `AddProductModal`.
>
> **`[!]` Suggestions — titre uniquement** : `maxSuggestions` (défaut 15 et
> chemin `Infinity`) et `disabled` (soumission en vol, valeur courante) sont
> portés par des parents réels ; la prop `title` n'a aucun parent de
> production (prop morte) et n'est plus assertée.

- [x] `eventMateriel/__tests__/EventMaterielControls.test.ts` → assertion
      tri/filtre dans le test de page matériel.
- [x] `eventMateriel/__tests__/EventMaterielFilters.test.ts` → assertion
      d'état des filtres dans le test de page matériel.
- [x] `teamMatos/__tests__/MaterielFilters.test.ts` → assertion de filtre dans
      le test de page matériel d'équipe.
- [x] `teams/__tests__/TeamFormFields.test.ts` → assertion de binding dans
      `TeamDetailModal` / `CreateTeamModal`.
- [x] `ui/__tests__/CheckboxBadge.test.ts` → assertion coché/onchange dans un
      parent (filtre ou formulaire).
- [x] `ui/__tests__/RadioBadge.test.ts` → couvert par `RadioBadgeGroup`/parent.
- [x] `ui/__tests__/RadioBadgeGroup.test.ts` → assertion de sélection dans le
      parent filtre.
- [x] `ui/__tests__/RetryNotice.test.ts` → états d'erreur des cartes/pages déjà
      couverts ; vérifier avant suppression.
- [x] `ui/__tests__/Suggestions.test.ts` → max/disabled portés par des
      parents réels : `MaterielForm` (défaut 15) et `AddProductModal`
      (`Infinity` avec 20 types, `disabled` global pendant la soumission).
- [!] `ui/__tests__/Suggestions.test.ts` → `title` : aucun parent de
      production, assertion de copie retirée (le reste du critère est `[x]`).
- [x] Chaque suppression est justifiée dans le rapport par l'assertion parente
      et une preuve de rouge sans le comportement.
- [x] Suites ciblées vertes, `bun run check` vert, commits path-scoped,
      attestation.

## Notes

- Ne supprimer aucun fichier avant que l'assertion parente existe et soit
  vérifiée. Si un parent manque, STOP & report (ne pas recréer un test feuille
  sous un autre nom).
- Un fichier feuille peut rester si le parent ne peut pas porter le contrat
  sans devenir artificiel ; le justifier dans le rapport.
- `AutocompleteInput` n'est pas le parent de `Suggestions` (erreur d'audit) :
  les vrais parents sont `StoreInput`/`WhoInput` (via `AddProductModal` et les
  modales produits), `MaterielForm` et `InviteMembersForm` — ce dernier
  importait `Suggestions` sans le rendre (import mort retiré, `10761c94`).
- `MaterielFilters` importait `RadioBadgeGroup` sans le rendre : import mort
  retiré au même commit ; le seul parent réel du groupe est `MaterielForm`.
