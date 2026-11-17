# ADR 0005 — Registre SyncManager et orchestrateur de session unifié dans la lib db-sync

> Statut : accepté (01-11-2026). Complété par l'ADR 0007 pour le cycle de vie
> realtime, les deux états de souscription et la taxonomie d'erreur.

> **Amendé 06-11-2026.** Les capacités realtime (`setupRealtime` /
> `resetRealtime` / `realtimeActive` / `realtimeLive`) ont quitté le contrat du
> registre ; les déclarations vivent au superviseur
> (`db-sync/realtime-supervisor.ts` + `session-realtime.ts`) et
> `pb-realtime.ts` n'existe plus (ADR 0011, amendement 06-11). Les paragraphes
> ci-dessous qui décrivent ce mécanisme restent comme histoire du design.

> Règles opérantes : `svelte-app/src/lib/db-sync/README.md` § Registre de sync
> et § Orchestrateur de session.

## Contexte

Le cycle de vie de la synchronisation est répété à la main dans toute l'app :
onze listes de stores codées en dur (boot `loadCache`/`syncInitial`/
`setupRealtime` dans `App.svelte`, les trois phases du login dans
`GlobalState`, le resync dans `main.ts`, la purge d'identité dans `GlobalState`,
le reset `team_joined`, le topic custom utilisateur) **ont divergé entre
elles** — `products` présent au resync mais absent du boot, `materiel_loan`
absent du reset `team_joined` alors que sa collection porte `sessionCursor`
(trou d'ADR 0001), `RecipeDataStore.syncRevalidate` écrit mais appelé par
personne. Oublier une inscription n'est pas détectable : c'est la classe de bug
« liste oubliée ».

Deux défauts structurels s'y ajoutent :

- **Asymétrie boot/login** : au boot, `setupRealtime` s'exécute même après un
  échec de sync ; au login, un échec de `syncInitial` court-circuite
  `setupRealtime` — et rien ne le retente jamais (le SDK PocketBase 0.28 ne
  réessaie pas une souscription initiale restée sans connexion). Un login
  hors-ligne produit une session sans temps réel jusqu'au login suivant.
- **Couplage inversé** : `db-sync/pb-realtime` importe `StatusBarStore`
  (`$lib/stores/`) et `db-sync/aw-db` définit le schéma métier `EnkaDB` avec
  les types applicatifs — la lib de transport connaît l'app qui l'utilise.

Enfin, seul `RecipesStore` joint une revalidation en vol ; les cinq autres
stores **skippen** silencieusement un appel concurrent (garde booléenne), si
bien que l'appelant reçoit une résolution prématurée.

## Décision

Trois arbitrages. Le fonctionnement au présent — capacités déclarées, phases de
session, contrat de statut — est intégralement dans le README db-sync
§ Registre de sync et § Orchestrateur de session ; l'ordre des appels côté app
est dans `docs/flux-session.md`.

1. **Un registre unique dans la lib, une déclaration unique par participant.**
   Contre les onze listes de stores codées en dur qui avaient divergé, l'appelant
   interroge des capacités et un scope. La complétude est testée plutôt que
   vérifiée par une règle de lint : le repo n'a pas d'eslint.
2. **Un seul chemin de session pour le boot et le login**, possédé par
   l'orchestrateur de la lib. C'est l'arbitrage qui ferme l'asymétrie boot/login
   (le realtime n'était pas ré-armé après un échec réseau au login) : la lib
   reçoit l'identité et les handlers du câblage, elle ne les importe pas.
3. **La lib signale, l'app décide.** Des callbacks vers l'app, zéro import vers
   `$lib/stores|services|routes|components` — la frontière est tenue par un test
   d'architecture, pas par la discipline des auteurs.

Le quatrième point de la décision d'origine — joindre la revalidation en vol —
a été remplacé par la file sérialisée du moteur de fetch (ADR 0008 — file
sérialisée) : rejoindre et mettre en file sont incompatibles. Le cinquième —
écrivains uniques par état de statut — vit dans `docs/flux-session.md`
§ Contrat de statut.

## Alternatives rejetées

- **Règle lint au lieu des tests** : le repo n'a pas d'eslint ; ajouter un
  outillage pour deux règles est disproportionné. Un test vitest qui scanne
  les sources donne la même garantie dans la gate existante.
- **Auto-enregistrement complet par `createSyncCollection`** (le registre
  dérivé de la seule création de collection) : les capacités sont du niveau
  store (toggle de loading, scoping event, no-op visiteur) — la collection ne
  peut pas les porter ; on aurait un registre à moitié déclaré, pire qu'aucun.
- **Orchestrateur dans `GlobalState`** : l'app garderait la connaissance des
  phases (le boot et le login resteraient deux chemins), et la lib resterait
  dépendante du cycle applicatif au lieu d'en être pilotée par callbacks.
- **Extraction en package workspace** : pas de second consommateur — coût
  YAGNI ; la frontière testée in-repo suffit (décision de cadrage).

## Conséquences

- Oublier un store du cycle de vie devient structurellement impossible : un test
  d'architecture rougit sur toute collection sans participant.
- `App.svelte`, `GlobalState` et `main.ts` perdent leurs listes nommées ; le
  module d'amorçage et l'ordre d'évaluation des stores sont dans le README.
- Les seuils de resync et les écrivains de statut sont dans `docs/flux-session.md` :
  la lib reste productrice d'observations, pas écrivain d'affichage.
