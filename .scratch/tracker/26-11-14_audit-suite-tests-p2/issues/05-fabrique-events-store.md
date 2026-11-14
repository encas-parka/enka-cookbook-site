# 05 — Fabrique `eventsStore` : migrer les 18 occurrences

Type: task · Status: resolved · Blocked by: none

## But

Ramener les mocks `vi.mock("$lib/stores/EventsStore.svelte", …)` restants sur la
fabrique `stores/__tests__/harness/mock-events-store.ts`
(`createEventsStoreMock` / `mockEventsStoreModule`). La fabrique ajoute les deux
méthodes de contrat (`getEventById`, `canUserEditEvent`) en `vi.fn` et laisse
passer les overrides.

## Patron de migration

```ts
const eventsStoreMock = vi.hoisted(() => ({
  // overrides spécifiques au fichier, y compris des vi.fn si le test les asserte
}));

vi.mock("$lib/stores/EventsStore.svelte", async () => {
  const { mockEventsStoreModule } = await import(
    "$lib/stores/__tests__/harness/mock-events-store"
  );
  return mockEventsStoreModule(eventsStoreMock);
});
```

Quand le fichier n'a pas besoin de garder une référence aux mocks, l'import
dynamique seul suffit (`return mockEventsStoreModule({...overrides})`).

## Fichiers (18)

Stores :
1. `src/lib/stores/__tests__/pb-sync-delta-realtime.test.ts`
2. `src/lib/stores/__tests__/products-store-create.test.ts`
3. `src/lib/stores/__tests__/products-store-init-verdict.test.ts`
4. `src/lib/stores/__tests__/products-store-merge.test.ts`
5. `src/lib/stores/__tests__/products-store-orphans.test.ts`
6. `src/lib/stores/__tests__/products-store-reactivity.test.ts`
7. `src/lib/stores/__tests__/products-store-recipe-recalc.test.ts`
8. `src/lib/stores/__tests__/products-store-scope-guard.test.ts`
9. `src/lib/stores/__tests__/products-store-update-upsert.test.ts`
10. `src/lib/stores/__tests__/products-store-url-filters.test.ts`
11. `src/lib/stores/__tests__/products-store-write-invariant.test.ts`

Composants :
12. `src/lib/components/__tests__/EventInvitationBanner.test.ts`
13. `src/lib/components/dashboard/__tests__/ExternalEventsCard.test.ts`
14. `src/lib/components/documents/__tests__/DocQuickAccess.test.ts`
15. `src/lib/components/eventProducts/__tests__/AddProductModal.test.ts`
16. `src/lib/components/eventProducts/__tests__/GroupPurchaseModal.test.ts`
17. `src/lib/components/eventProducts/__tests__/ProductModal.test.ts`
18. `src/lib/components/eventProducts/__tests__/PurchaseManager.test.ts`

## Critères

- [x] 18 fichiers migrés, plus aucun mock inline du module (grep de contrôle).
- [x] Overrides et assertions préservés (les `vi.fn` hoisted restent les mêmes
  instances quand le test les asserte).
- [x] Deux paliers committables : stores (1–11), composants (12–18), chacun vert.
- [x] Suites ciblées vertes + typecheck ; run complet au portail.

## Pièges

- `createEventsStoreMock` enveloppe `getEventById` fourni dans un nouveau
  `vi.fn` : les appels sont bien enregistrés sur l'inner si le test asserte
  l'inner hoisted ; si un test asserte l'identité de fonction, vérifier.
- Ne pas ajouter de comportement : la fabrique ajoute `canUserEditEvent` par
  défaut (`false`), inoffensif.
- Les tests stores utilisent parfois `eventsStore.getEventById` directement :
  la valeur de retour doit rester identique.

## Résultat

- 18 fichiers migrés sur la fabrique. Les 15 fichiers sans référence aux mocks
  passent `mockEventsStoreModule({...overrides})` en import dynamique ; les 3
  composants qui gardent un `vi.hoisted` (`EventInvitationBanner`,
  `ExternalEventsCard`, `DocQuickAccess`) la consomment aussi.
- Écart mesuré : `ExternalEventsCard` mute `count`/`syncFailed` sur l'objet
  hoisted entre deux cas. `mockEventsStoreModule(eventsStoreMock)` copie ces
  scalaires à l'évaluation du factory → 2 rouges (« état vide », « erreur de
  première passe », premier run `/tmp/agents/tests-ticket05-components.log`).
  Le fichier fusionne donc les méthodes de contrat dans l'objet vivant
  (`Object.assign(eventsStoreMock, mockEventsStoreModule().eventsStore)`) et
  retourne cet objet : overrides, mutations et assertions inchangés. Piège
  consigné dans `docs/svelte-app.md` § Canons de vérification.
- Suites ciblées : stores 11 fichiers / 93 verts
  (`/tmp/agents/tests-ticket05-stores.log`) ; composants 7 fichiers / 40 verts
  (`/tmp/agents/tests-ticket05-components-rerun.log`).
- Check complet : 223 fichiers / 0 erreur / 0 warning
  (`/tmp/agents/check-ticket05-full.log`).
- Grep de contrôle : plus aucun `vi.mock("$lib/stores/EventsStore.svelte", () =>`
  inline ; les 23 occurrences `async` restantes sont les 18 fichiers migrés et
  les 5 fichiers déjà migrés antérieurement (`5f155267`, ancêtre de la base du
  run).
- Aucun test ajouté ni retiré : canon complet attendu 195 fichiers / 1514
  tests, réservé au portail.
- Commits : `066d5afe` (stores), `1673d346` (composants), `0493f554` (note
  durable).
