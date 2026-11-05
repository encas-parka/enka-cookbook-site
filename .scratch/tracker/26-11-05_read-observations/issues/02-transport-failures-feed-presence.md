# 02: Les échecs de transport d'une lecture nourrissent la présence

Type: task

**What to build:** le moteur de fetch signale chaque échec de **transport** d'une
lecture via un seam unique. La présence le consomme comme observation datée
(`unreachable`), réfutée par la première preuve positive déjà en place (2xx ou
`PB_CONNECT`). Aucun store ni handler n'émet le signal à la main.

**Blocked by:** —

**Status:** ready-for-agent

**Surfaces :** `svelte-app/src/lib/db-sync/pb-collection.ts` (`runFetch`),
un petit module `svelte-app/src/lib/db-sync/read-observations.ts`,
`svelte-app/src/lib/db-sync/presence.ts`, `svelte-app/src/main.ts` (câblage),
`architecture.test.ts`, `presence.test.ts`, `pb-collection-*.test.ts`.

## Contexte mesuré

- `presence` reçoit aujourd'hui : passes de l'orchestrateur, signaux SSE,
  `afterSend` (**réponses** seulement), réseau navigateur, sonde de santé.
- Un échec de transport (`status 0`, `TypeError`) ne produit aucune réponse :
  `afterSend` ne le voit pas, et un fetch de page n'est pas une passe
  d'orchestrateur. Le trou est total pour une lecture de page.
- La sonde ne part que sous `unreachable` (`needsServerProbe`) : sans observation
  d'échec, elle ne s'arme jamais.

## Décisions

1. L'observation est émise au seul endroit qui exécute les lectures applicatives :
   `runFetch`. Pas de `pb.send` monkey-patché, pas d'émission par store.
2. Classification stricte : `status === 0` ou `TypeError` (échec `fetch`) →
   échec de transport. Une `Error` nue (échec Dexie, erreur locale) n'en est
   **pas** un : elle n'a pas de statut et ne prouve rien sur le serveur.
   `AbortError` / requête annulée → **aucune** observation. Un 4xx/5xx n'est pas
   un échec de transport (le serveur a répondu).
3. **La présence ne consomme que l'échec.** Le seam porte l'issue
   (`ok` / `transport-failure`), mais le câblage n'envoie que l'échec à
   `presence` : une réponse 2xx est déjà observée par `afterSend`
   (`presence.recordHttpResponse`). Ne pas dupliquer la preuve positive.
4. Double observation assumée : un resync échoué est déjà compté par
   `#handleNetworkPhase` ; la nouvelle observation est idempotente (même état
   dérivé, seule la datation bouge).
5. La sonde de santé reste hors de ce canal.
6. Le module `read-observations` vit dans `db-sync` et n'importe rien de l'app ;
   le câblage se fait dans `main.ts`.

## Critères

- [ ] `isTransportFailure(err)` couvert : `status 0` oui, `TypeError` oui,
      `AbortError` non, `Error` nue non, `403` non.
- [ ] Une lecture de page échouée avec PB coupé allume le badge `unreachable`
      sans attendre un resync (test de collection avec fake PB).
- [ ] Une requête annulée ne change pas l'état de présence (test).
- [ ] Une réponse 2xx ultérieure efface `unreachable` sans passe (test existant
      `presence.test.ts`, à étendre au nouveau chemin).
- [ ] Le succès de lecture n'écrit rien dans `presence` (test).
- [ ] `architecture.test.ts` : `db-sync` n'importe pas l'app ; le câblage est dans
      `main.ts`.
- [ ] `bun run check`, `bun run test`, `bun run check:cycles` verts.
