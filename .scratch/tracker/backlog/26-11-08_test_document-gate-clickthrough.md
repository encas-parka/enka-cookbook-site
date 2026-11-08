# Item click-through : un invité n'atteint pas l'édition des documents par URL directe

> Backlog — open while this file exists. Delete when implemented or rejected (git history is the archive).

Tag: test · Urgence: soon · Source: ticket `26-10-22_bug_document-edit-gate` (implété ; item click-through associé rendu orphelin par sa suppression) · Ancre: `svelte-app/src/lib/routes/EventDocumentEditPage.svelte`

## Ce qui reste manuel

La gate RSVP des sous-pages document est couverte par tests composants
(`EventDocumentEditPage.edit-gate.test.ts`, `EventDocumentCreatePage.create-gate.test.ts`) :
onglet Édition masqué, verrou jamais acquis en URL directe `?mode=edit`,
Ctrl+S muet, redirect depuis `/document/create`. Reste la passe navigateur,
non automatisable (ADR 0004) :

- Comptes dev multi-users (cf. AGENTS.md § Dev) : en invité, ouvrir les URLs
  directes `/event/:id/document/:docId/edit?mode=edit` et
  `/event/:id/document/create` → notice « Lecture seule » / redirect au
  dossier, et aucune prise de verrou visible par le créateur sur le même
  document (deux navigateurs).
- Vérifier visuellement la notice de lecture seule et l'absence d'onglets
  pour le non-autorisé (jsdom ne fait pas de layout).
