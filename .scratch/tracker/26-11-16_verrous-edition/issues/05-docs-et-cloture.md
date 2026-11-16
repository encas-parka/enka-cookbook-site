Type: task
Status: ready-for-agent
Depends on: T2, T3, T4

# T5 — Documentation et clôture du constat

## Périmètre

Remplacer la description du latch local par le contrat du bail, documenter la
matrice de politique et le garde d'écriture, puis supprimer l'entrée de backlog
devenue obsolète.

## Fichiers

- `docs/svelte-app.md` — la phrase sur le latch `lockReleased` « local à la
  recette » devient : la recette garde une politique d'auto-begin/gate, mais le
  cycle de vie (observation, heartbeat, release, jeton) est porté par
  `lib/locks/edit-lock.svelte.ts`. Citer le module et l'ADR 0015.
- `docs/ui-conventions.md` — § verrou d'édition : toute écriture exige le jeton
  du bail ; l'autosave ne rafraîchit pas le verrou et ne termine pas la
  session ; un échec d'acquisition ou de release est fail-closed, sans reprise
  automatique ; le release réussi laisse `userId=""`/`expiresAt=1970`.
- `docs/adr/0015-bail-edition.md` — vérifier qu'il est complet (T1) et que les
  conditions de révision sont explicites.
- `.scratch/tracker/backlog/26-11-16_debt_lock-lifecycle-shared-primitive.md` —
  supprimer (l'historique git est l'archive, convention du tracker).
- `docs/pocketbase_collections.md` — ne pas modifier : le schéma et les règles
  `locks` sont inchangés ; `recipes.lockedBy` reste hors périmètre.

## Invariants

- Aucun document durable ne dépend de `.scratch` pour son sens.
- Pas de référence à un ticket ou à un plan dans le code ou les docs ; citer le
  module et l'ADR.
- La matrice de politique de la spec §4 est reprise dans la doc durable, pas
  dupliquée mot pour mot dans deux fichiers : la doc renvoie à la source qui
  fait foi (le module + l'ADR), et garde la politique de page.

## Critères d'acceptation

- `grep` des mentions `lockReleased` dans `docs/` : plus d'invariant général,
  seulement la politique de page si elle reste utile.
- `docs/svelte-app.md` et `docs/ui-conventions.md` décrivent : bail,
  observation, jeton d'écriture, résultat de release, autosave, fail-closed.
- L'entrée de backlog est supprimée ; les tickets T1–T4 sont clos.
- `bun fmt` sur les fichiers modifiés.

## Ne pas faire

- Changer la politique produit (entrée en session, rendu si verrou d'autrui).
- Documenter un TTL ou un heartbeat différent de 7/4 min.
- Réintroduire `.scratch` comme source de vérité.
