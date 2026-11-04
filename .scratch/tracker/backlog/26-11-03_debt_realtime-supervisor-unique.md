> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: `debt` · Urgence: `soon` · Source: code review intermédiaire D1 (26-11-03) · Ancre: `svelte-app/src/lib/db-sync/{pb-collection,pb-realtime,registry,session-orchestrator}.ts`

**Spécifié** : `docs/adr/0011-realtime-supervisor.md` (accepté 04-11) — grilling Q1–Q11, puis deux relectures (dont une adversariale). **Séquencement** : les correctifs minimaux (écouteur orphelin, observation du submit, récupération sur `403` observé) sont livrés d'abord et couvrent ~80 % des récits membre ; le superviseur reste la cible, la spec est parkée (`.scratch/tracker/26-11-04_realtime-supervisor/spec.md`, `Status: parked`). L'entrée reste ouverte jusqu'à implémentation.

- Quatre registres de souscriptions coexistent — SDK `RealtimeService`, map `pb-collection`, handles `pb-realtime`, handles custom (`user-topics`, `deletions`, `teams`) — sans propriétaire unique ni réconciliation. Un `pb.realtime.unsubscribe()` global (récupération 403, suspension, logout) vide la map SDK sans invalider les registres app-side : `isRegistered` / `realtimeActive` / `accepted` restent « verts », le ré-armement ne rejoue rien, et le statut peut afficher `connected` sur un direct partiellement mort.
- Impact : classe de bugs d'identité et de vivacité ; tout nouveau participant doit connaître les quatre registres et les protocoles de reset. Le lot P0 du run introduit un protocole de reset explicite (`resetRealtime` + `ensureSubscribed` + `resetRealtimeSignals`) comme pont, pas comme destination.
- Reco : **ADR 0011 « superviseur realtime unique »** — un module possède toutes les déclarations (collections, filtres, topics custom), rejoue après un wipe, expose la vivacité réelle et supprime le double registre, les capabilities `resetRealtime` et le faux `accepted`. À concevoir après le run. Test de sortie : un wipe global suivi d'un ré-armement restaure toutes les souscriptions sans intervention des stores.

## Addendum 04-11 — premier incrément livré (ticket 21)

La **présence dérivée** est en place : `db-sync/presence.ts` (réducteur pur) et
`db-sync/presence-runtime.ts` (réseau local + sonde `health.check` sous
`unreachable`) possèdent désormais l'état de connectivité, alimenté par
`pb.afterSend`, `PB_CONNECT`/`onDisconnect`, les verdicts de passe et les
refus d'auth. `StatusBarStore` ne fait plus que projeter.

Conséquence pour ce ticket : le superviseur n'a plus à **inventer** le modèle de
présence — il lui reste à y faire entrer **les déclarations de souscriptions**
(collections, filtres, topics custom) et la réconciliation après wipe. Le
réducteur et sa table de transitions sont la spec vivante de l'ADR 0011.

Limite constatée et documentée (ADR 0007 §8) : la re-soumission
silencieusement refusée d'une souscription **déjà acceptée** n'est visible ni
par `ref.established` ni par `isLive()` (l'entrée reste enregistrée, socket
haute). C'est le cas d'usage qui justifie le superviseur : lui seul peut
détenir l'accusé de réception de chaque déclaration.
