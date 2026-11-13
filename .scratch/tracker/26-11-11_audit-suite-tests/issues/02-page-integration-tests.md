# 02 — Tests de page / parcours

Type: task
Status: resolved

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

> **13-11 — résolu.** WIP utilisateur commité (`78ab9c3b..b601e3af`) ; tiers 2–3
> rejoués verts sur le nouveau layout. Commits : `64e590d9` + `13f6a227`
> (édition), `f8ada471` (matériel), `31445db6` (RSVP). Détail, mapping ticket
> 03 et canon ciblé : `../run.md`.
>
> **`[!]` documents** : `32510452` a supprimé `EventDocumentsFieldset` et son
> test, et l'a retiré d'`EventEditPage`. Le parcours combiné n'existe plus ;
> les documents vivent dans l'onglet « Documents » et les blocs
> `EventDocumentsBloc`, déjà couverts au niveau page par
> `EventDocumentsPage.init-failure`, `EventDocumentEditPage.edit-gate` et
> `EventDocumentCreatePage.create-gate`. Rien n'a été restauré.

- [!] **Édition d'événement + documents** : le parcours d'édition (ouverture,
      gate, écriture, retour d'état) est couvert ; la composante documents a
      quitté la page en `32510452` et reste couverte par les tests de page de
      l'onglet Documents.
- [x] **Allocation matériel + resync** : un parcours réel couvre l'ajout d'une
      allocation depuis la page, la mise à jour du store et la reprise après
      resync/liveQuery (attente par condition).
- [x] **Invitation / RSVP** : un parcours réel couvre la décision d'invitation
      (accepter/refuser) et l'état affiché, avec le vrai store.
- [x] Les trois tests suivent le harnais existant (`mountSvelte`, `stub-pb`,
      `resetTestState`, `waitForCondition`) et ne dupliquent pas un mock
      `eventsStore` à la main (utiliser `mockEventsStoreModule` si nécessaire).
- [x] Suites ciblées vertes, `bun run check` vert, commits path-scoped,
      rapport de run amendé (seams parentes créées, fichiers feuilles
      débloqués), attestation.

## Notes

- Les seams exactes sont à confirmer par lecture des pages ; si un parcours
  demandé n'a pas de point d'entrée testable sans refactor, le STOP & report
  est préférable à un test artificiel.
- Le ticket 03 dépend des assertions parentes ajoutées ici. Documenter dans le
  rapport : fichier feuille → assertion parente → fichier de test parent.
- Pas de snapshot, pas de contrat de libellé.
