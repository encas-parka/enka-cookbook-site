# 04 — Sélecteurs des parcours de page : marqueurs stables

Type: task · Status: open · Blocked by: none

## But

Aligner les tests de parcours sur le canon déjà écrit dans
`docs/svelte-app.md` § Sélecteurs des tests de parcours : rôle, `aria-label`,
`role="heading"`, marqueur `data-*`. La copie d'action reste un localisateur
tolérable, jamais une assertion ; la structure de classes ne doit pas servir de
sélecteur.

## Périmètre production

- `routes/EventEditPage.svelte` :
  - `data-action="edit-title"` sur le bouton qui porte le `h1` ;
  - `data-action="save"` sur le bouton Enregistrer de `navActions` et sur le
    bouton flottant mobile ;
  - `data-action="add-meal"` sur les deux boutons « Ajouter un repas ».
- `components/eventMateriel/EventMaterielFilters.svelte` :
  `data-action="clear-filters"` sur « Effacer ».
- `components/teamMatos/MaterielFilters.svelte` :
  `data-action="clear-filters"` sur « Effacer ».
- `routes/MaterielPage.svelte` : `data-action="clear-filters"` sur le bouton
  d'état vide « Effacer les filtres ».
- `components/eventMateriel/EventMaterielModal.svelte` :
  `data-action="save"` sur le bouton de soumission du footer.

## Périmètre tests

- `routes/__tests__/EventEditPage.journey.test.ts` : `titleButton` par
  `[data-action="edit-title"]` ; « Ajouter un repas » par
  `[data-action="add-meal"]` ; « Enregistrer » par `[data-action="save"]`.
- `routes/__tests__/EventMaterielPage.journey.test.ts` : « Enregistrer » de la
  modale par `[data-action="save"]` ; « Effacer » du panneau par
  `[data-action="clear-filters"]` (garder `[data-action="reset-filters"]` pour
  le badge).
- `routes/__tests__/MaterielPage.journey.test.ts` : « Effacer » par
  `[data-action="clear-filters"]`.

Conserver : les assertions de contenu rendu (titre relu, libellé de badge) et
l'ordre DOM là où il **est** le contrat (tri). Ne pas remplacer un `aria-label`
par un marqueur quand il porte déjà le contrat.

## Critères

- [ ] Marqueurs ajoutés aux composants ci-dessus.
- [ ] Trois parcours mis à jour, plus aucune sélection par `h1.closest` ni par
  copie d'action.
- [ ] Tests ciblés des trois parcours verts + typecheck.
- [ ] Commit conventionnel (`test(routes): ...`).

## Seam et validation

```sh
bunx vitest run src/lib/routes/__tests__/EventEditPage.journey.test.ts \
  src/lib/routes/__tests__/EventMaterielPage.journey.test.ts \
  src/lib/routes/__tests__/MaterielPage.journey.test.ts
```

Log : `/tmp/agents/tests-journey-selectors.log`.

## Pièges

- Deux `data-action="save"` dans `EventEditPage` : le premier du DOM est la
  barre de navigation, cohérent avec l'ancien `getByText` (premier match).
- `reset-filters` (badge) et `clear-filters` (panneau) sont volontairement
  distincts : ne pas fusionner.
- `flushSync()` après chaque clic avant lecture du DOM.
