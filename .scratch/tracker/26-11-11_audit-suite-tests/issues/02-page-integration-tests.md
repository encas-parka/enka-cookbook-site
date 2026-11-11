# 02 — Tests de page / parcours

Type: task
Status: open

## Goal

Ajouter 2–3 tests de page au niveau parcours (vraie page + vrais stores +
`stub-pb` + Dexie), pour couvrir les flux critiques et créer les seams parentes
dont dépend le ticket 03. Ces tests remplacent des assertions de feuilles, pas
la passe click-through visuelle.

Lire `.agents/plans/26-11-11_audit-suite-tests.md` § « Fusionner » et les tests
de page existants comme modèles :
`routes/__tests__/EventDocumentsPage.init-failure.test.ts`,
`routes/__tests__/EventDocumentEditPage.edit-gate.test.ts`,
`routes/__tests__/EventCreatePage.email-flag.test.ts`.

## Acceptance criteria

- [ ] **Édition d'événement + documents** : un parcours réel couvre l'ouverture
      de la page, la gate d'édition, une écriture (ou son refus) et le retour
      d'état visible — au niveau comportement, pas de copie décorative.
- [ ] **Allocation matériel + resync** : un parcours réel couvre l'ajout d'une
      allocation depuis la page, la mise à jour du store et la reprise après
      resync/liveQuery (attente par condition).
- [ ] **Invitation / RSVP** : un parcours réel couvre la décision d'invitation
      (accepter/refuser) et l'état affiché, avec le vrai store.
- [ ] Les trois tests suivent le harnais existant (`mountSvelte`, `stub-pb`,
      `resetTestState`, `waitForCondition`) et ne dupliquent pas un mock
      `eventsStore` à la main (utiliser `mockEventsStoreModule` si nécessaire).
- [ ] Suites ciblées vertes, `bun run check` vert, commits path-scoped,
      rapport de run amendé (seams parentes créées, fichiers feuilles
      débloqués), attestation.

## Notes

- Les seams exactes sont à confirmer par lecture des pages ; si un parcours
  demandé n'a pas de point d'entrée testable sans refactor, le STOP & report
  est préférable à un test artificiel.
- Le ticket 03 dépend des assertions parentes ajoutées ici. Documenter dans le
  rapport : fichier feuille → assertion parente → fichier de test parent.
- Pas de snapshot, pas de contrat de libellé.
