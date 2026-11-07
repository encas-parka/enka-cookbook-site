> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `conditional` · Source: code review plan C (07-11) · Ancre: `svelte-app/src/lib/stores/EventsStore.svelte.ts:79`, `svelte-app/src/lib/stores/TeamdocsStore.svelte.ts:21`

# Ponts liveQuery créés au constructeur

Plusieurs stores à identité construisent leur pont Dexie `bridgeToMap` au champ
de classe, donc à l'évaluation du module — avant la purge d'identité du boot.
`docs/svelte-app.md` § Pattern store et ADR 0009 §1 l'interdisent explicitement :
le pont doit démarrer dans `loadCache()`, après la purge, pour qu'un cache hérité
d'une autre identité ne soit jamais exposé à l'UI.

Impact : fenêtre d'identité au boot (les équipes/documents de l'identité
précédente peuvent apparaître avant la purge), et travail inutile pour un
visiteur. Le défaut est antérieur au plan C ; `TeamsStore` a été corrigé par
les suites de revue du 07-11 (pont armé dans `loadCache`).

Reco : créer le pont dans `loadCache()` de façon idempotente (ou le garder
inactif jusqu'à cet appel), avec un test de boot sur un cache d'une autre
identité. Vérifier l'ensemble des stores à identité (`EventsStore`,
`TeamdocsStore`, autres `bridgeToMap` au champ) avant de trancher.
