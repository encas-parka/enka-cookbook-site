# Concurrence d'écriture des tableaux JSON d'event

Type: grilling
Status: resolved

## Question

Quelle cohérence multi-utilisateur promet-on sur les champs JSON d'un event —
`contributors`, `todos`, `meals` — écrits aujourd'hui en read-modify-write depuis la map
locale, sans aucune `mergeStrategies` (audit C6 ; ex.
`svelte-app/src/lib/stores/EventsStore.svelte.ts` `respondToInvitation` ~L782) ?

Scénario de perte : deux participants RSVP (ou cochent un todo) à une seconde d'écart →
le second écrase la première écriture (dernier écrivain gagnant). `mergeByKey` existe dans
la lib, est testé, et n'est câblé nulle part.

Options à peser :
- **Merge strategies côté client** : `mergeStrategies` sur les champs tableau (par clé id)
  — léger, mais merge local au moment du push, pas de garantie serveur.
- **Écritures atomiques serveur** : hook/endpoint PB pour RSVP et todo-toggle (append ciblé
  au lieu de tableau entier) — garanti, mais ajoute du backend.
- **Statu quo assumé** : si l'usage réel est mono-éditeur par event, documenter la limite.

Décision produit (cohérence promise vs coût) — l'exposé pédagogique ouvrira la session.

## Answer

Résolu le 01-11 — grilling HITL, deux rounds, l'auteur a tranché chaque question.

**Décisions** :
1. **Promesse** : pas de perte d'écriture concurrente sur les trois tableaux JSON d'event —
   `contributors`, `todos`, `meals`.
2. **`contributors`** : merge strategies côté client, [`mergeByKey`](../../../../svelte-app/src/lib/db-sync/pb-collection.ts)
   sur la clé id (union, conflit même-clé = **local fait foi** — sémantique « mon entrée
   RSVP fait foi »). Caveat enregistré : fenêtre résiduelle de millisecondes après les
   fixes C1/C3 ; hooks serveur transactionnels gardés **en réserve** si incidents réels.
3. **`meals`** : idem (a). L'édition via `EventEditPage` est déjà sous lock ; le chemin
   libre `addRecipeToEvent` (« mettre de côté ») est couvert par la ceinture.
4. **`todos`** : **activation de la collection `event_todos`** (dormante mais pré-câblée :
   règles + `assignedTo` relationnel + table Dexie indexée + type dans `pb-types`), **dans
   cet effort** — l'auteur requalifie au passage la gate click-through Phase 1 en « repasse
   finale » plutôt que bloquante : la bascule rouvre sciemment le script d'import
   Appwrite → PB. Les todos quittent le périmètre mergeStrategies : un record par todo,
   plus de read-modify-write.
5. **Bascule** : pas de dual-write ; migration one-shot `events.todos` JSON → lignes
   `event_todos` (ids conservés) ; champ JSON gelé (ni lu ni écrit) puis supprimé par une
   migration PB ultérieure ; les 17 records d'archive deviennent des lignes ordinaires.
6. **Conséquences système** (intégrées au spec) : `event_todos` rejoint le registre
   SyncManager comme nouveau store, la liste `resetCursorAndSync` des grants dynamiques
   (sessionCursor ADR 0001 — à confirmer au spec selon ses règles), et la liste des hooks
   tombstone `deletions` du ticket « Sémantique des suppressions ».
7. **Règle d'authoring** inscrite au spec : « données sujettes à édition concurrente →
   collections à lignes, pas JSON array ».
