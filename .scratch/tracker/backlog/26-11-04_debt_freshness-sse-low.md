> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: decision-produit · Urgence: someday · Source: review finale sync-hardening (04-11), ticket 13 · Ancre: svelte-app/src/lib/stores/SyncFreshnessStore.svelte.ts (isStale), docs/adr/0009-... §6

# Bannière de fraîcheur : le cas « SSE bas sans passe réussie » n'est pas couvert

ADR 0009 §6 promettait une bannière quand le flux temps réel reste bas
au-delà d'un seuil sans passe réseau réussie. L'implémentation ne couvre que
la **dernière passe incomplète** ; le canal SSE reste la StatusBar. L'ADR a
été amendé pour dire ce qui est réellement garanti, mais le scénario
« connecté en lecture, SSE mort, aucune passe récente » n'a pas de signal de
fraîcheur.

Décision à prendre : spécifier un seuil et une sortie (durée, retour d'une
passe), ou acter que la StatusBar suffit et retirer la promesse du produit.
Ne pas improviser dans un correctif d'écran.
