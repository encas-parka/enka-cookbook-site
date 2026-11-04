# 12: Lecture — visibilité de l'optimisme (`_rev`)

Type: task

**What to build:** une modification faite à l'écran est visible immédiatement, avant la confirmation serveur, et son retour arrière est visible si le serveur refuse. L'horodatage serveur n'est jamais falsifié pour cela.

**Blocked by:** 11 — Lecture : cache-first et verdict d'initialisation.

**Status:** done

**Surfaces :** pont réactif, chemin d'écriture, stores.

- [x] Une écriture locale est visible immédiatement, sans modifier l'horodatage serveur de l'enregistrement. (`update()` écrit `{ ...data, _rev: (current._rev ?? 0) + 1 }`, `updated` intact ; `aw-bridge.test.ts` et `pb-sync-fullchain.test.ts` montrent la map qui change à couple `updated` constant ; `products-store-reactivity.test.ts` montre le modèle avant la réponse serveur)
- [x] Un rollback restaure l'état précédent de façon visible. (`table.put(current)` restitue aussi l'ancien `_rev` ; pont, fingerprint `ProductsStore` et Dexie reverts couverts par les trois mêmes suites)
- [x] La révision locale n'est jamais incluse dans la charge envoyée au serveur. (`SYSTEM_FIELDS`/`SYSTEM_FIELDS_KEEP_ID` incluent `_rev` ; `pb-collection-local-revision.test.ts` vérifie `create`, `update` et les charges `create`/`update`/`upsert` de `createBatch` sur les records du faux transport)
- [x] Les ponts réactifs et les empreintes de dérivation comparent le couple (horodatage serveur, révision locale). (`aw-bridge.ts` compare `(updated, _rev)` ; l'empreinte de `ProductsStore.#onDataChange` inclut `raw._rev` et le couple des achats)
- [x] Une écriture confirmée remplace la révision locale sans clignotement ni perte d'affichage. (la confirmation écrit le record serveur sous le même id/clef de map ; `products-store-reactivity.test.ts` et `pb-sync-fullchain.test.ts` gardent la valeur affichée après `updated` avancé)
