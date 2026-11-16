# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root, or
- **`CONTEXT-MAP.md`** at the repo root if it exists: it points at one `GLOSSARY.md` per context. Read each one relevant to the topic.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in. In multi-context repos, also check `src/<context>/docs/adr/` for context-scoped decisions.
- **`scripts_dev/doc_migrationPb.md` § Contrat de migrabilité**: required before any change that touches data shape, id resolution, or the post-import scripts — the rest (client behaviour, UI, tests, docs) is unconstrained.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

Single-context repo (most repos):

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

Multi-context repo (presence of `CONTEXT-MAP.md` at the root):

```
/
├── CONTEXT-MAP.md                        ← system-wide entry point
├── docs/adr/                             ← system-wide decisions
└── src/
    ├── ordering/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                     ← context-specific decisions
    └── billing/
        ├── GLOSSARY.md
        └── docs/adr/
```

Ce repo est **single-context** (pas de signal monorepo : pas de `workspaces`, pas de `packages/*`). Un `docs/svelte-app.md` (référence stack) et `docs/hugo.md` (legacy) complètent la couche domaine ; le glossaire vit dans `GLOSSARY.md` à la racine, mis à jour par `/domain-modeling` quand un terme se résout.

ADRs posés : [0001 — curseurs de session, delta sync](../adr/0001-delta-sync-cursor-invalidation.md) · [0002 — le RSVP porte l'accès côté client](../adr/0002-client-side-rsvp.md) · [0003 — modèle de stock : soldes projetés, manquants définitifs, journal différé](../adr/0003-materiel-stock-model.md) · [0004 — tests composants pour les contrats UI](../adr/0004-component-tests-ui-contracts.md) · [0005 — registre SyncManager et orchestrateur de session unifié](../adr/0005-sync-registry-session-orchestrator.md) · [0006 — suppressions : tombstones `deletions` + filet `reconcile`](../adr/0006-delete-semantics-tombstones.md) · [0007 — temps réel : cycle de vie et identité](../adr/0007-realtime-lifecycle-and-identity.md) · [0008 — moteur de fetch : concurrence et périmètre](../adr/0008-fetch-engine-concurrency-and-perimeter.md) · [0009 — lecture cache-first, révision locale et canaux d'erreur](../adr/0009-cache-first-read-local-revision-and-error-channels.md) · [0010 — références faibles vs relations](../adr/0010-weak-references-and-relations.md) · [0011 — superviseur temps réel : lot et badge global](../adr/0011-realtime-supervisor.md) · [0012 — participant de sync `teams`](../adr/0012-teams-sync-participant.md) · [0013 — avis uniques et projection `recipe_stats`](../adr/0013-recipe-reviews.md).

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced-orders), but worth reopening because…_
