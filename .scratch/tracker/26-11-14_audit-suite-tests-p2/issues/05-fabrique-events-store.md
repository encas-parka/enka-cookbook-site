# 05 — Fabrique `eventsStore` : migrer les 18 occurrences

Type: task · Status: open · Blocked by: none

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

- [ ] 18 fichiers migrés, plus aucun mock inline du module (grep de contrôle).
- [ ] Overrides et assertions préservés (les `vi.fn` hoisted restent les mêmes
  instances quand le test les asserte).
- [ ] Deux paliers committables : stores (1–11), composants (12–18), chacun vert.
- [ ] Suites ciblées vertes + typecheck ; run complet au portail.

## Pièges

- `createEventsStoreMock` enveloppe `getEventById` fourni dans un nouveau
  `vi.fn` : les appels sont bien enregistrés sur l'inner si le test asserte
  l'inner hoisted ; si un test asserte l'identité de fonction, vérifier.
- Ne pas ajouter de comportement : la fabrique ajoute `canUserEditEvent` par
  défaut (`false`), inoffensif.
- Les tests stores utilisent parfois `eventsStore.getEventById` directement :
  la valeur de retour doit rester identique.
