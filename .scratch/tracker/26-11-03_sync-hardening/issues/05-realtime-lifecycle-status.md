# 05: Temps réel — cycle de vie, ré-armement et statut

Type: task

**What to build:** la connexion temps réel appartient à la session. Elle se ferme avant la purge au logout, ne survit jamais à un changement d'identité, se ré-arme d'elle-même après une coupure, et son état est affiché sans ambiguïté (« Temps réel indisponible », jamais « connecté » quand le transport est bas). Le contrat de sousscription distingue « enregistrée » (elle existe) de « vivante » (transport connecté et dernier envoi accepté).

**Blocked by:** None (can start immediately).

**Status:** resolved

**Surfaces :** cœur temps réel, registre de souscriptions, orchestrateur de session, état d'authentification, barre de statut.

- [x] Logout puis login B dans le même onglet : aucune donnée de A ne reste visible, aucune souscription de A ne subsiste, B reçoit une modification SSE sans rechargement. (`globalstate-identity-cache` : « logout puis login B »)
- [x] L'ordre du teardown est vérifiable : désabonnement → purge du cache → fermeture du transport → effacement de l'authentification ; un événement émis pendant la séquence n'atterrit pas dans le cache. (`session-orchestrator` endSession ; `globalstate-identity-cache` ordre + événement tardif)
- [x] Une souscription rejetée laisse l'état « non enregistrée », ne produit aucune promesse non gérée, et le prochain resync la ré-arme. (`pb-collection-subscribe`)
- [x] Le ré-armement est idempotent : une souscription déjà enregistrée n'est jamais re-souscrite ; un retour réseau ou d'onglet rétablit le direct. (`pb-collection-subscribe` ; `ensureRealtime` ne rappelle que `realtimeActive === false`)
- [x] Le statut « Temps réel indisponible » apparaît quand le transport est bas alors que HTTP fonctionne, et disparaît au rétablissement ; l'état connecté reste silencieux. (`session-orchestrator` + `pb-realtime-signals` ; StatusBar : priorité et libellé)
- [x] Aucun cinquième déclencheur de resync n'est ajouté ; la limite « redémarrage serveur sans événement » est documentée. (`docs/flux-session.md` § 4)

## Comments

**Révision review P0 (03-11).** Finding critique fermé : la récupération 403
n'était qu'un `pb.realtime.unsubscribe()` qui vidait la map SDK (`PB_CONNECT`
compris) sans réconcilier les trois registres app-side. Le protocole est
désormais : `resetRealtime()` des déclarations → wipe SDK →
`resetRealtimeSignals()` → ré-armement des signaux → `ensureRealtime(false,
true)` ; un resync de constatation (`realtime-recovery`) écrit le statut, la
récupération n'écrit rien. Le resync ré-arme aussi les signaux en préambule
(finding « démarrage hors-ligne »). Ajouts : `forgetSubscriptions()` +
late-close non bloquant dans `pb-collection` (findings 2/8), guard in-flight
et nettoyage `PB_CONNECT` dans `pb-realtime`, capability `resetRealtime` et
assertion d'architecture `setupRealtime ⇒ realtimeLive + resetRealtime`.
Preuves : `realtime-recovery.test.ts` (faux SDK fidèle, wipe réel),
`pb-realtime-signals.test.ts`, `pb-collection-subscribe.test.ts`,
`architecture.test.ts`. Restent différés : modèle `accepted` profond,
superviseur unique (backlog), discrimination 403 (P1).

**Révision review P0.5 (03-11).** `endSession` invalide désormais **toutes**
les déclarations realtime restantes (`resetRealtime()` de chaque participant,
participants publics/page-scoped sans `purgeLocal` compris) entre la purge
d'identité et le wipe SDK : `RecipeDataStore` ne se croit plus vivant après un
logout et `ensureRealtime` le ré-arme au login suivant. Les topics custom
(`user-topics`, `teams`, `deletions`) sont late-close : un `setupRealtime`
résolu après un reset/teardown referme son handle au lieu de l'assigner (un
seul listener vivant, `realtimeActive` reste faux). La récupération 403 est
bornée à la session : rejets tardifs d'entrées oubliées non signalés, garde
`isAuthenticated()` + session fermée/génération. Preuves :
`recipe-data-store-realtime`, `native-teams-store-realtime`,
`deletions-channel`, `globalstate-identity-cache`, `session-orchestrator`,
`pb-collection-subscribe`.
