# 02 — Surfaces mortes : `Suggestions.title`, `MaterielForm.loading` / `error`

Type: task · Status: open · Blocked by: none

## But

Supprimer la surface morte de `Suggestions` et réactiver la garde d'envoi de
`MaterielForm` (décision du run : câbler, pas retirer).

## Périmètre

### `components/ui/Suggestions.svelte`

- Retirer `title?: string` de `Props`, de la déstructuration et le bloc
  `{#if title}`. Aucun parent de production ne la passe (4 usages vérifiés).

### `components/teamMatos/MaterielForm.svelte`

- `onSubmit` accepte `void | Promise<void>` (le seul appelant,
  `MaterielModal.svelte`, passe déjà une fonction async).
- `handleSubmit` devient `async`, garde `if (!isValid || loading) return`,
  `loading = true` / `finally { loading = false }` autour de
  `await onSubmit?.(data)`. Les `disabled={loading}`, le spinner et
  `isValid` redeviennent actifs.
- Retirer `error` (état jamais assigné) et son bloc d'alerte : le parent porte
  déjà l'affichage d'erreur.
- Tester la garde dans `components/teamMatos/__tests__/MaterielForm.test.ts` :
  promesse différée, clic Enregistrer, champs + bouton désactivés pendant
  l'attente, réactivés après résolution. Vérifier aussi qu'un second clic
  pendant l'attente ne re-soumet pas.

## Critères

- [ ] Prop `title` supprimée, aucun appelant modifié.
- [ ] `loading` assigné pendant l'await, `error` mort retiré.
- [ ] Test de garde ajouté (promesse différée + non-réentrance).
- [ ] Tests ciblés verts + typecheck.
- [ ] Deux commits possibles (Suggestions / MaterielForm), chacun vert.

## Seam et validation

- `bunx vitest run src/lib/components/teamMatos/__tests__/MaterielForm.test.ts`
  et, si le test de `Suggestions` existe encore, la suite UI concernée.
- Logs `/tmp/agents/tests-materielform-loading.log`.

## Pièges

- Les tests existants cliquent puis lisent `submitted` immédiatement : le
  callback est invoqué **avant** le premier `await`, donc l'assertion reste
  valide ; ne pas ajouter d'attente inutile.
- `flushSync()` après le clic avant de lire les attributs `disabled`.
- Ne pas déplacer l'affichage d'erreur : `MaterielModal` le porte.
