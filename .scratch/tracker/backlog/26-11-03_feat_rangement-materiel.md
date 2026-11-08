> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: feat · Lane: decision-produit · Urgence: someday · Source: grilling D4 (26-11-03) · Ancre: svelte-app/src/lib/stores/MaterielStore.svelte.ts :: createMateriel, deleteMateriel ; materiel.storeIn, materiel.isStorage

- **Constat** : `storeIn` (self-relation) et `isStorage` existent en schéma et sont alimentés par l'import Appwrite, mais aucun chemin applicatif ne les lit ni ne les écrit — `createMateriel` force `isStorage: false, storeIn: null`. Base dev : 0 matériel avec `storeIn`.
- **Effet collatéral** : `storeIn` est la seule relation encore bloquante à la suppression d'un matériel (après la conversion de `event_materiel.sourceMaterielId`/`loanId` en références faibles). Le hook `onRecordDeleteRequest` (`pocketbase/pb_hooks/materiel-delete-guard.pb.js`, ticket 19) détache les enfants (`storeIn → ''`) en attendant que la feature existe.
- **Reco** : feature à part entière — UI de rangement (définir un contenant, afficher le contenu), sémantique de suppression (refus tant que non vide, détachement, ou cascade), et décision sur `isStorage` (champ mort ou rôle réel).
- **À ne pas improviser** en corrigeant le delete de D4 : le détachement actuel est un expédient documenté, pas la sémantique cible.
