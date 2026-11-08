> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-produit · Urgence: someday · Source: grilling D3 (26-11-03) · Ancre: svelte-app/src/lib/db-sync/pb-collection.ts :: update, createBatch.send

- Écritures hors ligne : D3 a choisi la **lecture seule** (actions d'écriture désactivées, toast « Connexion requise pour enregistrer ») et différé une éventuelle file d'écriture (optimistic + replay à la reconnexion).
- Impact : un utilisateur hors ligne ne peut pas saisir un retour, un achat ou une todo ; c'est un choix produit assumé, pas un bug.
- Reco : feature à part entière — journal d'écritures locales, ids client (D4/F13), rejouabilité et résolution de conflits. À rouvrir sur besoin produit explicite ; ne pas l'improviser en corrigeant un écran.
