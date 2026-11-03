# 06: Temps réel — filtres event-scoped

Type: task

**What to build:** ouvrir un événement n'abonne le temps réel qu'à cet événement. Les modifications des autres événements n'entrent plus dans le cache local, et changer d'événement réabonne au nouveau périmètre.

**Blocked by:** 05 — Temps réel : cycle de vie, ré-armement et statut.

**Status:** done

**Surfaces :** souscription, stores d'événement, pages événement.

- [x] Une modification d'un événement non ouvert n'entre pas dans le cache pendant qu'un autre événement est affiché.
- [x] Le filtre est appliqué côté serveur, avec le même prédicat que le fetch de l'événement.
- [x] Changer d'événement désabonne l'ancien filtre et enregistre le nouveau ; l'état « enregistrée » reflète l'événement courant.
- [x] La ré-souscription au changement d'événement ne produit ni doublon de souscription ni fenêtre de réception hors périmètre.

## Comments

**Révision review P0 (03-11).** Finding « ré-armement event-scoped absent »
fermé : `EventMaterielStore`, `EventTodosStore` et `ProductsStore` déclarent
`EventTodosStore`, `ProductsStore` déclarent
`setupRealtime` / `resetRealtime`, `realtimeActive` vaut « rien à armer »
(`true` hors event ouvert) et `initialize*` réutilise `ensureSubscribed`
(topic + filtre résolu, idempotent). Garde de transition de scope (`#scoping`)
contre l'intercalage d'un resync sur l'ancien filtre. `RecipeDataStore`
(page-scoped, même classe de bug) couvert. Preuves : les trois tests stores
(ré-armement après un subscribe rejeté, `resetRealtime` puis setup),
`pb-collection-subscribe` (`ensureSubscribed`, `forgetSubscriptions`),
architecture.

**Révision review P0.5 (03-11).** La garde de transition devient ré-entrante :
compteur `#scopeTransitions` + époque par store, `try/finally` couvrant toute
la transition (un échec la libère), `setupRealtime` no-op tant qu'une
transition court, et une `initialize*` dépassée par une plus récente abandonne
avant d'enregistrer son filtre. Deux initialisations entrelacées n'abonnent
donc plus l'ancien event. `registeredFilters()` est retirée (aucun consommateur
de production) : l'idempotence est portée par `ensureSubscribed`, dont
l'identité inclut désormais `query` en plus du topic et du filtre résolu. Le
README ne décrit plus l'ancien contrat. Preuves : `event-materiel-store-resync`
(entrelacement + échec libérant la garde), `EventTodosStore` (idem),
`products-store-scope-guard` (idem), `pb-collection-subscribe`
(`ensureSubscribed` topic + filtre + query).
