> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: quick-win · Urgence: light · Source: doc de flux (docs/flux-session.md § 7) · Ancre: svelte-app/src/lib/db-sync/session-orchestrator.ts :: startSession

# `startSession` rend un booléen alors que la lib distingue quatre causes

La lib retourne un `boolean` ; elle porte déjà une union discriminée
(`complete` / `incomplete` / `refused` / `forbidden`) en interne. La frontière
la perd : l'app ne peut pas distinguer « phase réseau incomplète », « accès
refusé » et « session refusée », et doit re-deviner à partir du statut de
présence.

Impact : les toasts et le mode hors ligne de `App.svelte` s'appuient sur une
reconstruction indirecte ; un changement de taxonomie dans la lib ne casse
rien visiblement, il rend juste le message faux.

Reco : remonter l'union à la frontière de `startSession` (l'app en dérive son
message), sans changer la sémantique des phases. Test de sortie : les quatre
causes produisent quatre issues distinctes côté appelant.
