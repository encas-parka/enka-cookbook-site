# ADR 0005 — Registre SyncManager et orchestrateur de session unifié dans la lib db-sync

> Statut : accepté (01-11-2026). Implémentation séquencée dans le spec de
> l'effort sync (`26-11-01`), phases E2-E3. Complété par l'ADR 0007 pour le
> cycle de vie realtime, les deux états de souscription et la taxonomie
> d'erreur.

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

1. **Registre SyncManager dans la lib** (`db-sync/registry.ts`) : chaque
   participant (store ou cache applicatif) déclare **une fois** ses capacités —
   `loadCache`, `syncInitial`, `syncRevalidate`, `setupRealtime`,
   `purgeLocal`, `resetCursorAndSync` — son scope (`auth-scoped` / `public` /
   `event-scoped`) et son état `realtimeActive`. Self-registration idempotente
   à l'instanciation des singletons. Les onze listes deviennent des requêtes
   (`withCapability(...)`, filtre par scope). Un test d'architecture (vitest,
   pas de lint rule — pas d'eslint dans le repo) garantit que toute
   `createSyncCollection` instanciée a son participant enregistré.
2. **Orchestrateur de session unifié dans la lib**
   (`db-sync/session-orchestrator.ts`) : `startSession(identity)` est **le
   même chemin** pour le boot et le login ; `setupRealtime` y est exécuté
   succès ou échec de la phase réseau (symétrie rétablie). `resync(reason)`
   conserve la mécanique éprouvée de `main.ts` (debounce, seuils, bfcache) en
   itérant le registre, et ré-arme le realtime manquant (`ensureRealtime` :
   `setupRealtime` rappelé pour tout participant `realtimeActive === false`).
   `purgeIdentity` délègue au registre. La phase locale du login (purge +
   `loadCache`, point de coupe navigation) reste dans `GlobalState` : c'est de
   l'UX, pas de la sync.
3. **La lib signale, l'app décide** : `pb-realtime` et l'orchestrateur
   n'exposent que des callbacks (`onStatus`, `onReconnect`, `onAuthError`) —
   zéro import vers `$lib/stores|services|routes|components`, règle testée
   par un second test d'architecture. `EnkaDB` déménage côté app (`$lib/db/`),
   la table `syncMeta` est injectée aux collections (le reste l'est déjà :
   `pb`, table, par appel).
4. **Join-in-flight généralisé** : le pattern `RecipesStore`
   (`#revalidatePromise`) remplace les gardes booléennes — un appel concurrent
   joint le fetch en vol, il ne le skippe plus.

   > **Remplacé (ticket 08, ADR 0008 — file sérialisée)** : la jointure de
   > promesses par store a disparu au profit d'une file par collection +
   > périmètre dans le moteur de fetch. Un appel concurrent est mis en file et
   > exécute sa propre passe — rejoindre et mettre en file sont incompatibles,
   > et seule la file empêche un full d'être annulé par un delta.

5. **Contrat du statut serveur** : écrivains uniques par état —
   `disconnected` (signaux SSE, debouncé — précisé et renommé
   `realtime-unavailable` par l'ADR 0007), `connected` (orchestrateur, resync
   complet réussi **et** SSE haut), `unreachable` (orchestrateur, échec),
   `expired` (couche auth, refus serveur), `null` (teardown) ; priorité
   d'affichage `expired > unreachable > disconnected > connected`. Un
   PB_CONNECT ne pose pas `connected` : il déclenche le resync qui tranche.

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

- Oublier un store du cycle de vie devient structurellement impossible : une
  collection non enregistrée rougit le test d'architecture, un store
  enregistré participe à toutes les phases qu'il déclare.
- `App.svelte`, `GlobalState` et `main.ts` perdent leurs listes nommées ;
  `GlobalState` se recentre sur identité/auth/modale et fournit les deux
  participants non-collection (cache joinLinks, topic utilisateur).
- Les tests épinglés (`globalstate-login-hydration`,
  `globalstate-team-join-resync`) se re-ciblent sur les contrats de
  l'orchestrateur et du registre ; le reset `team_joined` gagne
  `materiel_loan` (fermeture du trou ADR 0001 résiduel).
- Le geste « ajouter un store » se documente (checklist : une déclaration au
  registre au lieu de cinq inscriptions).
- La lib expose un ordonnanceur par phases : toute future politique de session
  (pré-fetch, refresh proactif, filets) a un point d'ancrage unique.
