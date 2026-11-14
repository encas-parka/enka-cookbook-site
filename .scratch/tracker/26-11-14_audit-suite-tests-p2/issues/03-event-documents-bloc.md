# 03 — `EventDocumentsBloc` : marqueurs + test dédié

Type: task · Status: open · Blocked by: none

## But

Couvrir le bloc documents inline (filtre par tag, liens, création) monté par
`EventMaterielPage`, `EventProductsPage`, `EventRecipesPage` et
`EventTodosPage`. Les suites de pages Documents couvrent l'onglet et l'éditeur,
pas ce bloc.

## Périmètre

### Composant `components/documents/EventDocumentsBloc.svelte`

- Ajouter les marqueurs stables :
  - `data-action="create-document"` sur le bouton « Nouveau » ;
  - `data-action="see-all-documents"` sur le lien « Voir les N documents » ;
  - `data-doc-id={doc.id}` sur chaque lien de document.
- Retirer le `{#if canEdit}` interne redondant (le bloc est déjà dans un
  `{#if canEdit}`).

### Nouveau test `components/documents/__tests__/EventDocumentsBloc.test.ts`

Seam : vrai composant + `teamdocsStore` mocké (objet hoisted, comme
`components/documents/__tests__/DocQuickAccess.test.ts`) + routeur mocké
(`navigate`). Fixtures `makeTeamdocsRecord` avec `tags`.

Cas à couvrir :
1. filtre `eventId` + tag : un doc d'un autre tag ou d'un autre événement est
   absent ;
2. tri `updated` décroissant (ordre DOM) ;
3. plafond à 5 documents ; le lien « Voir les N documents » n'apparaît qu'au-delà
   de 5 et pointe vers `/event/<id>/documents` ;
4. bouton « Nouveau » : `navigate` reçoit
   `/event/<id>/document/create` avec `search: { tag }` ;
5. `canEdit=false` : rien n'est rendu ; état vide : message affiché.

## Critères

- [ ] Marqueurs ajoutés, garde redondante retirée.
- [ ] 5 cas verts au seam composant.
- [ ] Tests ciblés + typecheck verts.
- [ ] Commit conventionnel (`test(documents): ...`).

## Pièges

- Le composant utilise `navigate` (pas `p`) : mocker `$lib/router` avec
  `navigate: vi.fn()`.
- `formatDateRelative` est réel : ne pas asserter la copie de date, seulement la
  présence/ordre des titres.
- `makeTeamdocsRecord` accepte `tags` et `eventId` en overrides.
