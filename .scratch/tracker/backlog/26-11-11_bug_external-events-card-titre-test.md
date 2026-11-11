> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: bug · Lane: quick-win · Urgence: light · Source: run dashboard matériel 11-11 · Ancre: svelte-app/src/lib/components/dashboard/__tests__/ExternalEventsCard.test.ts:100

Le test attend « Tous mes événements » alors que `ExternalEventsCard` rend « Tous vos événements ». Échec reproductible en isolation, hors périmètre du lot TeamMaterielCard.
Impact : la suite complète reste rouge localement/CI malgré 1411 tests verts.
Reco : trancher le libellé produit, puis aligner le test (ou le composant) — un seul mot.
