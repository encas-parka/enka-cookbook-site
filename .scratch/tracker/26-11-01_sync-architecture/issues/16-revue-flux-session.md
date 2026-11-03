# 16: Revue du flux de démarrage de session — écarts boot/login et issue ambiguë

Type: task
Status: needs-triage

Revue du refactor du ticket 09 (orchestrateur de session unifié) par lecture
du code, et non par le graphe : trois points ouverts constatés sur le **câblage
app**, là où le ticket 09 ne traitait que la lib. Le flux documenté est dans
[`docs/flux-session.md`](../../../../docs/flux-session.md) ; ce ticket porte les
décisions à prendre.

## 1. Le câblage amont reste double : boot ≠ login

Le ticket 09 dit « `startSession` = le même code pour boot et login » — vrai
dans la lib. Côté app, deux séquences distinctes subsistent :

- boot : `App.svelte:44-56` fait `loadLocalCache()` puis `startSession()` en
  ligne (branche visiteur : `App.svelte:95-102`) ;
- login : `GlobalState.#startHydration` (`GlobalState.svelte.ts:274-366`) fait
  purge + `loadLocalCache` + `initRealtimeSignals` + `startSession`.

Conséquence mesurable : au boot, `#hydration` n'est jamais armé, donc le getter
`hydration` (`GlobalState.svelte.ts:254-256`) répond `true` immédiatement et
`#hydrationOutcome` reste `null`. Un login survenant pendant le boot n'a aucun
moyen d'attendre la passe réseau en cours, et `handleLoginSuccess`
(`App.svelte:174`) lit une hydratation qui n'est pas la sienne.

Note : le ticket 09 prévoyait explicitement que « la phase locale du login
(purge + `loadCache`, point de coupe navigation) reste dans `GlobalState` ».
C'est respecté au login, pas au boot — c'est l'écart à trancher : soit assumé et
documenté, soit le boot rejoint `#startHydration`.

**Reco** : faire du boot un appel à `#startHydration` (la différée de navigation
étant déjà acquise par `refreshAuthAfterLogin`), ou à défaut exposer
`hydration` sur le chemin boot. Test à étendre :
`globalstate-login-hydration.test.ts` couvre le login, pas le boot.

## 2. `startSession` renvoie `false` pour trois causes distinctes

| Cause | Site | Ce qu'en fait l'app |
| --- | --- | --- |
| Refresh proactif refusé (401/400) | `session-orchestrator.ts:164-166` | lit `authModal.expired`, toast « Session expirée » |
| Session remplacée en vol (`isStale`) | `session-orchestrator.ts:167`, `180-183` | **confondue** avec hors-ligne |
| Phase réseau incomplète | `session-orchestrator.ts:178`, `203` | toast « Mode hors ligne » |

`App.svelte:57-83` ne distingue que le refus (via `authModal.expired`). Une
session remplacée en vol affiche donc « Mode hors ligne : données mises en
cache », ce qui est faux : la session n'a pas échoué, elle a été remplacée par
une autre identité. Le contrat « retourne l'issue réseau » (`README.md` §
Session orchestrator) n'est pas tenu pour le cas stale.

**Reco** : retour discriminé (`"complete" | "offline" | "stale" | "refused"`) ou
objet `{ complete, stale }`. Côté app, `stale` ne doit produire aucun toast. Test
épinglé : trois `startSession` avec trois issues distinctes.

**Mise à jour du 03-11** : `c4f3d039 refactor(sync): share network-phase verdict
helper` a introduit `NetworkPhaseOutcome = "complete" | "refused" | "incomplete"`
et le helper `#handleNetworkPhase`. La distinction existe donc désormais **dans
la lib** ; ce qui manque est son passage à la frontière — `startSession` expose
toujours `Promise<boolean>`. La reco se réduit à « remonter l'union publique »
(et à lui ajouter la 4ᵉ valeur `stale`, aujourd'hui absorbée par un `return
false` avant le helper).

## 3. La purge d'identité a deux propriétaires

`ensureCacheForIdentity` est appelé depuis `initializeAuth`
(`GlobalState.svelte.ts:195`) et depuis `#startHydration` (`:285`). Ce n'est pas
un bug — le marqueur `CACHE_OWNER_KEY` rend l'opération no-op quand le cache
appartient déjà à l'identité, et `#identityPurge` sérialise les appels
concurrents. Mais l'invariant « purge AVANT les trois phases » n'a pas de
propriétaire unique : un troisième point d'entrée de session (SSR, second
consommateur, reprise d'onglet) qui oublierait l'appel ne serait rattrapé par
rien.

**Reco** : funnel unique (une seule fonction publique appelée par les deux
chemins) ou test d'architecture qui vérifie que chaque point d'entrée de session
passe par `ensureCacheForIdentity`.

## Ce que cette revue ne couvre pas

- Le click-through des items 1-7 du ticket 09 reste à faire (`clickthrough.md`).
- L'échec d'extraction AST sur `aw-bridge.ts` (erreur de syntaxe signalée
  ligne 100 par tree-sitter) n'a pas été vérifié à la main.
