# Fabrique harness pour les mocks `eventsStore` des tests composants

> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: someday · Source: code-review du lot document-gate (26-11-08) · Ancre: svelte-app/src/lib/routes/__tests__/

## Constat

Le mock `vi.mock("$lib/stores/EventsStore.svelte", …)` (objet `eventsStore`
avec `getEventById` + `canUserEditEvent`) et le helper `setCanEditEvent`
sont dupliqués à chaque fichier de test composant de page event. Grep du
11-11 : **23 occurrences** de `vi.mock` sur ce module dans les tests (pages,
composants et tests stores). Chaque nouvelle page event ajoute sa copie ; un
changement de forme du mock se répercute à la main partout.

**Fait le 11-11** — fabrique `svelte-app/src/lib/stores/__tests__/harness/mock-events-store.ts`
(`createEventsStoreMock` / `mockEventsStoreModule`) ; 5 pages event migrées
(`EventDocumentsPage`, `EventDocumentEditPage`, `EventDocumentCreatePage`,
`EventTodosPage`, `EventCreatePage`). Reste 18 occurrences (tests stores,
mocks hoisted de composants) : migration opportuniste, nouveau test d'abord.

## Reco

Une fabrique dans `$lib/stores/__tests__/harness/` (ex.
`mock-events-store.ts`) exposant un `eventsStore` mocké paramétrable
(`getEventById` fixe, `canUserEditEvent` pilotable) et consommée par les
factories `vi.mock`. Migrer les fichiers existants opportunistement (pas de
big-bang) ; les nouveau tests y recourent d'office.
