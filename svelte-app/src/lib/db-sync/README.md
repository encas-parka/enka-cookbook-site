# db-sync

Couche de synchronisation offline-first faisant le pont entre **PocketBase** (distant) et **Dexie / IndexedDB** (local).

**Ordre de lecture.** Commencer par § Architecture — les couches, le cycle de vie de session et la façon dont l'app s'y branche. Puis aller à la section qui possède la question posée : transfert et curseurs (`pb-collection`), session et identité (registre + orchestrateur), realtime (superviseur + adaptateur + câblage), ou observabilité (présence).

- [Architecture](#architecture) — couches, responsabilités, cycle de vie de session, intégration de l'app
- [Prérequis de déploiement](#prérequis-de-déploiement) — l'API batch doit être activée côté serveur
- [Invariant du curseur de session](#invariant-du-curseur-de-session) — full de session vs delta
- [Invariants d'écriture du fetch (ADR 0008)](#invariants-décriture-du-fetch-adr-0008) — ce qu'un fetch est autorisé à écrire
- [Invariant d'identité du cache](#invariant-didentité-du-cache) — mandat opaque, purge agrégée, tombstones
- [Registre de sync (ADR 0005)](#registre-de-sync-adr-0005) — qui participe, avec quelles capacités de données
- [Orchestrateur de session (ADR 0005)](#orchestrateur-de-session-adr-0005) — démarrage, resync, suspension, fin
- [Seam d'idempotence de création](#seam-didempotence-de-création) · [Primitive upsert](#primitive-upsert)
- Realtime : [superviseur](#superviseur-realtime-noyau) · [adaptateur de transport](#adaptateur-de-transport-realtime-pocketbase) · [câblage de session](#câblage-realtime-de-session-session-realtimets) · [conformité du SDK](#conformité-du-sdk-realtime-client-seul)
- [Diagrammes de flux](#diagrammes-de-flux) — les quatre séquences détaillées
- [Modules](#modules) — une ligne par fichier, groupés par responsabilité
- [Référence d'API](#référence-dapi) · [Usage dans le projet](#usage-dans-le-projet) · [Schéma de base de données](#schéma-de-base-de-données-aw-dbts) · [Gestion des erreurs](#gestion-des-erreurs)

## Architecture

`db-sync` est l'unique seam entre le serveur PocketBase et l'app Svelte. Un composant ne parle jamais à PocketBase ni à IndexedDB : il **lit** une vue réactive posée sur Dexie, et **écrit** via une collection de sync. Tout ce que la couche promet découle de cette séparation — le cache local est ce que l'UI rend, et le réseau ne fait que le faire avancer.

Trois conséquences à poser d'emblée, car elles façonnent chaque module ci-dessous :

1. **Le cache n'est pas le miroir de la dernière requête ; c'est le jeu de travail.** Une lecture n'attend jamais le réseau, une écriture est visible avant la réponse du serveur, et une écriture échouée est annulée (rollback). C'est pourquoi la couche possède les curseurs, les tombstones et la barrière d'identité à jeton au lieu de les laisser aux appelants.
2. **Rien ici ne promet la livraison.** PocketBase accuse réception d'un _lot_ de topics realtime (`204` pour la liste entière), jamais d'un topic seul, et ne prouve jamais qu'un filtre côté serveur a laissé passer un événement. Le module realtime publie donc un verdict de **soumission**, pas une vivacité de chaque souscription (ADR 0011, § Superviseur realtime).
3. **Un seul propriétaire par préoccupation.** La mise en file des fetchs, la purge d'identité, les déclarations realtime et le cycle de vie de session vivent chacun dans un seul module ; le reste du code s'adresse à ce propriétaire. Les tests affirment les frontières de propriété (suite d'architecture), afin qu'un nouveau participant ne puisse pas les contourner en silence.

### Les couches, et ce que chacune possède

```mermaid
flowchart TD
    subgraph APP["Application — Svelte 5"]
        UI["pages et composants"]
        STORES["stores<br/>une collection de sync par domaine"]
    end
    subgraph LIB["db-sync"]
        ENGINE["moteur de fetch<br/>createSyncCollection"]
        REG["registre de session<br/>participants · scopes · capacités de données"]
        ORC["orchestrateur de session<br/>startSession · endSession · resync"]
        RT["realtime<br/>superviseur + adaptateur de transport"]
        PRES["présence<br/>connectivité dérivée"]
    end
    CACHE[("Dexie / IndexedDB<br/>miroirs · tombstones · curseurs")]
    PB[("PocketBase")]

    UI -->|"lecture"| CACHE
    UI -->|"écriture"| STORES
    STORES --> ENGINE
    ENGINE <-->|"fetch delta · upsert · batch"| PB
    ENGINE <--> CACHE
    RT <-->|"SSE: PB_CONNECT + topics"| PB
    RT -->|"application des records"| CACHE
    ORC --> REG
    ORC --> ENGINE
    ORC --> RT
    ENGINE --> PRES
    RT --> PRES
```

| Responsabilité                                                       | Vit dans                                                                           | L'invariant dont elle répond                                                                                                                                         |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transfert distant ↔ local, ordonnancement, curseurs                  | `pb-collection.ts` (`createSyncCollection`)                                        | une file FIFO par collection + scope ; un delta ne rejoint ni n'annule jamais un full ; le curseur ne recule jamais (ADR 0008 — file sérialisée et curseur monotone) |
| Quelles lignes de cache un fetch peut toucher                        | `pb-collection.ts` + `reconcileFilter`                                             | une purge par diff ne retire que les lignes autorisées par l'appelant (ADR 0008 — précédence de la tombstone)                                                        |
| Distinguer les identités                                             | mandat opaque de la barrière (`identity-barrier`) + génération de session de l'orchestrateur | une passe commencée avant une purge n'écrit rien (ADR 0021 — barrière à jeton ; ADR 0007 pour la session)                                                      |
| Suppressions                                                         | `deletions-channel.ts` + le miroir `deletions` de Dexie                            | une tombstone est miroitée, puis purge sa cible ; rejouée une fois, tentatives bornées (ADR 0006)                                                                    |
| Ce qui doit être synchronisé pour la session courante                | `registry.ts` + `register-sync-stores.ts`                                          | chaque participant déclare ses scopes et ses capacités de données, jamais celles de realtime (ADR 0005)                                                              |
| Quand une session démarre, resync et se termine                      | `session-orchestrator.ts`                                                          | purge → cache → réseau, et reset realtime avant l'effacement de l'identité (ADR 0005, ADR 0007)                                                                      |
| Les déclarations realtime et leur sort                               | `realtime-supervisor.ts` + `realtime-transport.ts` + `session-realtime.ts`         | un seul propriétaire des déclarations et des appels ; un lot est l'unité d'accusé, de rejet et de nettoyage (ADR 0011)                                               |
| Ce que l'UI est autorisée à dire sur la connectivité                 | `presence.ts` (+ `presence-runtime.ts`)                                            | le statut est une projection d'observations datées, jamais l'opinion de la dernière passe (ADR 0007 — statut honnête SSE/HTTP, ADR 0009)                             |
| Ce que coûtent une lecture ou une écriture quand le réseau est coupé | `read-observations.ts`, le chemin d'écriture optimiste                             | un échec de transport observé est datable ; une écriture est annulée plutôt que de mentir                                                                            |

### Le cycle de vie de session

Tout ce qui précède est scopé à une session — une identité, un cache, un ensemble de déclarations. L'orchestrateur exécute ce cycle de vie ; l'app le déclenche.

```mermaid
flowchart TD
    START(["boot de l'app"]) --> AUTH{"token valide ?"}
    AUTH -->|"non"| VIS["visiteur<br/>cache public uniquement · pas de SSE"]
    AUTH -->|"oui"| PURGE["purge de l'identité si le marqueur diffère"]
    VIS -->|"login"| PURGE
    PURGE --> CACHE["loadCache — ponts liveQuery + déclarations de session<br/>point de coupe navigation : l'UI peut naviguer ici"]
    CACHE --> NET["syncInitial — full de session (sessionCursor)"]
    NET --> REC["reconcile — un lot ; accusé ou non accusé"]
    REC --> LIVE(["session établie"])
    LIVE -->|"login avec un autre compte"| PURGE
    LIVE -->|"logout"| END["endSession — ranger les signaux → retirer les déclarations → purge agrégée → effacer le token"]
    LIVE -->|"identité changée dans un autre onglet"| ADOPT["barrière armée, vue alignée sur le cache partagé<br/>avis non bloquant — ni gel ni modale"]
    END --> AUTH
    ADOPT --> NET
```

Deux détails que le diagramme cache et qui mordent quand on les change :

- le **point de coupe navigation** est `loadCache`, pas le réseau : l'UI n'attend jamais un fetch pour rendre le cache d'une autre identité (voir § Usage dans le projet, « le pattern en 3 phases ») ;
- un **resync** (changement de visibilité, `online`, reconnexion SSE, récupération `403`) ne ré-arme jamais les déclarations : il demande au superviseur de réconcilier, et les déclarations vivent pour toute la session (ADR 0011).

### Les trois flux d'un écran

```mermaid
flowchart LR
    UI["composant"]
    DEX[("Dexie")]
    PB[("PocketBase")]
    COL["collection de sync"]

    UI -->|"1. lecture"| DEX
    UI -->|"2. écriture"| COL
    COL -->|"optimiste + rollback"| DEX
    COL -->|"batch / upsert"| PB
    PB -->|"3. événement SSE"| RT["superviseur → handler"]
    RT -->|"application du record"| DEX
    PB -->|"fetch delta"| COL
    COL -->|"upsert + curseur, même transaction"| DEX
```

Les séquences détaillées (fetch delta, tour realtime, CRUD optimiste, atomicité du batch) sont en § Diagrammes de flux. Leurs trois règles communes :

- **le chemin d'écriture ne se fie jamais à la seule réponse du serveur** — la ligne optimiste est annulée si le batch échoue, et l'écho qui revient par SSE ou par le delta suivant est idempotent ;
- **le chemin de lecture ne se fie jamais à une source unique** — un composant rend Dexie, alimenté à la fois par le moteur de fetch et par les handlers realtime ;
- **le chemin realtime est un indice, pas une source de vérité** — un événement manqué est rattrapé par le resync suivant (full de session pour les collections liées à un grant), jamais réparé en se fiant au SSE seul.

### Comment l'app s'y branche

- `stores/register-sync-stores.ts` est importé **en premier** dans `main.ts` : il déclare chaque participant (id, scopes, capacités de données) avant qu'aucune session ne démarre. Un store importé en lazy est invisible pour l'orchestrateur — la suite d'architecture échoue sur une collection non enregistrée.
- Chaque store possède une collection de sync et la pilote à travers les trois phases (`loadCache` → `syncInitial` → `syncRevalidate`) ; la déclaration realtime est créée par ce **chemin de données**, jamais par un appel « setup realtime » séparé (ADR 0011).
- L'app n'appelle jamais PocketBase pour les données synchronisées : les écritures passent par la collection (optimiste + batch), les lectures par les ponts Dexie.
- `GlobalState` possède le cycle de vie de l'identité et fournit à l'orchestrateur un callback de statut ; `main.ts` y câble les déclencheurs navigateur (visibilité, `pageshow`, `online`, reconnexion SSE).

### Ce que cette couche ne fait délibérément pas

- **Aucune logique de reconnexion propre.** Le SDK reconnecte l'unique `EventSource` avec son propre backoff ; la couche observe la connexion et débounce une perte _stable_ (3 s) avant d'afficher un statut dégradé.
- **Aucun verdict realtime par collection.** Une socket, un lot : un échec est global par construction.
- **Aucun canari ni heartbeat.** Une sonde de livraison exigerait un hook serveur et ne prouverait rien qu'un observateur puisse voir (ADR 0011, Alternatives).
- **Aucune négociation des réglages serveur.** L'API batch doit être activée côté serveur (voir § Prérequis de déploiement) ; la borne du client est une constante de compilation.

---

## Prérequis de déploiement

Les chemins d'écriture reposent sur l'**API batch** de PocketBase (`POST /api/batch`) : une requête HTTP, une transaction serveur. Un déploiement doit satisfaire trois réglages (_Dashboard > Settings > Application_, ou l'import de réglages équivalent), sinon la surface multi-record échoue d'un bloc :

| Réglage             | Défaut PocketBase | Exigence                                                                                                                                                                                                                                                                  |
| ------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `batch.enabled`     | `false`           | Doit être `true`. Désactivé, l'endpoint répond `403 Batch requests are not allowed.` — les achats groupés, les mises à jour de groupe de facture, les séries de todo et tout ce qui passe par `createSyncBatch()` échouent, **sans repli** vers des requêtes mono-record. |
| `batch.maxRequests` | `50`              | Le client ne dépasse jamais `PB_BATCH_MAX_REQUESTS = 50` (`createSyncBatch` refuse une opération plus grande, les `bulk*` découpent leurs chunks). Un serveur plus permissif est sans effet ; un serveur réglé **sous** 50 impose d'abaisser la constante au build.       |
| `batch.timeout`     | `3` (secondes)    | La transaction entière — chaque sous-requête et chaque hook qu'elle déclenche — doit se terminer dans ce délai. Un batch qui dépasse ce délai est intégralement annulé. Garder les batchs de petite taille et éviter les hooks lents à l'intérieur.                       |

`batch.maxBodySize` s'applique aussi (repli à ≈128 Mo quand il n'est pas défini) ; la couche de sync n'envoie jamais de fichiers dans un batch. Il n'y a pas de sonde à l'exécution : l'API de réglages est réservée au superuser, donc la borne de requêtes est une constante de compilation, pas une négociation avec le serveur.

---

## Invariant du curseur de session

Les collections dont le grant d'autorisation est **dynamique** (`events`, `teamdocs`, `materiel`, `materiel_loan`) — ainsi que le catalogue public de recettes, dont un visiteur ne peut pas lire les suppressions — ne laissent pas leur curseur delta survivre d'une session à l'autre ; la politique vit DANS la collection, via l'option `sessionCursor` de `createSyncCollection` (ADR `docs/adr/0001-delta-sync-cursor-invalidation.md`) :

- `initialFetch` (début de session — boot, login, `forceRefresh`) exécute toujours le fetch complet : le curseur persisté est ignoré, donc tout ce qui a été manqué pendant l'absence est rattrapé — mutations **et** élargissements d'autorisation (join d'équipe hors ligne, invitations), qu'aucun timestamp ne peut exprimer.
- `revalidate` (rattrapage intra-session — trous SSE, reconnexions) reste un delta pur tant que le dernier full de session est frais, et bascule sur le fetch complet au-delà du filet TTL (`SESSION_FULL_SYNC_TTL_MS` par défaut ; `sessionCursor: { ttlMs }` l'ajuste par collection) ou quand aucun full n'a encore réussi sur cette page.
- `resetCursor` + `revalidate` (`resetCursorAndSync` côté stores) répare un élargissement de grant connu en session (SSE `team_joined`, join par share link).

Chaque fetch d'une collection + scope passe par une seule file FIFO (ADR 0008 — file sérialisée) : `initialFetch`, `revalidate` et `resetCursor` du même `collection + scopeKey` sont sérialisés, chaque appel faisant son propre travail dans l'ordre. Un full ne rejoint donc jamais (et n'annule jamais) un delta en vol, et un reset de curseur s'exécute toujours après la passe derrière laquelle il a été mis en file — une écriture de curseur en vol ne peut pas l'annuler. `revalidate` décide full vs delta au moment de son tour, pas au moment de sa mise en file.

L'identité est barrée au point d'écriture (ADR 0008 — garde au point d'écriture, ADR 0021 — barrière à jeton) : la lib possède un **mandat opaque**, armé de façon synchrone par `clearLocal()` et par chaque transition d'identité avant publication de la nouvelle vue. Un fetch capture le mandat avant le réseau et le revérifie au dernier point, y compris dans la transaction d'écriture ; une livraison realtime et une confirmation le capturent à l'entrée et le revérifient avant d'écrire. Une purge ou un changement d'identité entre-temps signifie que la passe n'écrit rien — aucune ligne, aucune purge de réconciliation, aucun curseur, aucune confirmation réinscrite. C'est distinct de la génération de session de l'orchestrateur (ADR 0007), qui abandonne les protocoles realtime d'une session remplacée : la barrière de la lib est la dernière ligne de défense et couvre aussi les fetchs qu'aucune session ne possède (initialisation event-scoped, pages de lecture). Le noyau ignore ce qu'est un utilisateur : il ne reçoit qu'un jeton opaque, que l'app lie au record de l'`authStore`.

L'armement initial est **synchrone au chargement de l'app** : `stores/arm-identity-at-boot.ts` est le premier import de `stores/register-sync-stores.ts`, donc le mandat existe avant que les singlets construisent leurs collections. Chaque collection privée (`requiresIdentity: true`) est refusée à la création sans jeton armé ; le test d'architecture épingle l'ordre d'import et exige l'option sur chaque collection privée, y compris le canal `deletions`. Les scopes publics (`recipes`, `ingredients`, `categories`) n'ont pas d'identité à barrer et ne la déclarent pas.

Le full de session d'`events` est borné par `epochFilter` (`dateEnd >= now - 90 days`, dates vides incluses) — une borne qui ne s'applique jamais aux fetchs incrémentaux. Les collections à curseur aligné (`ingredients` public, `products`/`purchases`/`event_materiel` scopés par `eventId`) gardent le delta simple : pas de `sessionCursor`, pas d'estampille, pas de TTL — leur scope de curseur correspond déjà à leur grant. `recipes` est l'exception délibérée : son grant est public, ses **suppressions ne le sont pas** (le canal `deletions` est auth-scoped). Un visiteur ne reçoit donc jamais de suppression de recette en realtime ; le full de session — boot, puis le TTL de 24 h — fait le rattrapage. Une suppression survenue pendant une longue session visiteur reste en cache jusqu'à l'expiration du TTL ou au boot suivant.

---

## Invariants d'écriture du fetch (ADR 0008)

Chaque écriture dans un miroir passe par les mêmes règles, dans la transaction de fetch **et** dans le handler realtime :

- **Upsert conditionnel** — un record strictement plus vieux que la copie locale est ignoré (`existing.updated > incoming.updated`). L'égalité EST écrite : le replay frontière `updated >= since` reste idempotent, donc une mutation à l'horodatage exact du curseur n'est jamais perdue. Exception : un `_rev` local marque une écriture optimiste que le serveur n'a pas encore confirmée — une réponse à `updated` égal conserve les champs locaux au lieu de restaurer ceux du serveur, tandis que le curseur avance quand même (ADR 0009 — révision locale `_rev`).
- **Précédence de la tombstone** — les ids du miroir local `deletions` (`targetCollection === <collection>`) sont lus au moment de l'écriture et jamais réinsérés : une réponse capturée avant une suppression ne peut pas ressusciter la ligne. Une tombstone reçue en direct est miroitée avant la purge de sa cible, si bien qu'un fetch en vol la voit aussi ; une tombstone commitée après le début de la transaction est appliquée par le drain après le commit (Dexie sérialise). Le handler temps réel applique ces deux règles **sans transaction englobante** — le teardown d'identité doit pouvoir s'intercaler : il relit les tombstones après son écriture et annule la ligne si l'une s'est couchée entre-temps.
- **Curseur monotone** — `max(stored, capToClientClock(maxUpdated(records)))`, calculé dans la transaction d'écriture avec la valeur stockée lue sur place. Le plafond reste au format PocketBase (`YYYY-MM-DD HH:mm:ss.SSSZ`) : une borne au format ISO trierait lexiquement au-dessus de tout timestamp PB du même jour et masquerait les records de la journée. Une passe n'abaisse jamais le curseur ; `resetCursor` et `clearLocal` restent des suppressions. Conséquence : un curseur hérité au-dessus de l'horloge courante n'est plus guéri par un fetch. La sortie est la primitive de collection `resetCursor(scopeKey?)`, exposée par la capacité `resetCursorAndSync` du registre pour `events`, `teamdocs`, `teams` et `materiel` / `materiel_loan` ; `products`, `purchases`, `recipes` et les collections event-scoped n'ont pas de reset ciblé — leur guérison passe par une purge d'identité (`clearLocal`).
- **Périmètre de réconciliation** — une purge par diff ne retire que les lignes locales absentes de la réponse **et** autorisées par le `reconcileFilter` de l'appelant (et `scopeKey`/`reconcileExclude`). Un fetch borné doit déclarer la même borne que son `epochFilter` : `EventsStore` partage un seul `floor` entre les deux, si bien qu'un événement hors de la fenêtre de 90 jours survit à une passe de session.
- **Rejeu des déclencheurs de resync** — un déclencheur arrivé pendant une passe est mémorisé (raison la plus récente, `forceReconnect` en OU) et rejoué une fois à la fin de la passe ; un déclencheur arrivé pendant le rejeu est abandonné avec un log (deux passes maximum, pas de boucle `PB_CONNECT`).

---

## Preuve de session avant réconciliation privée

PocketBase répond `200` + 0 item à un `GET` sur une collection privée avec un jeton invalide (la `listRule` est évaluée en invité). Une réponse vide sur une collection `requiresIdentity` est donc ambiguë : **pas de purge sans preuve**. Quand un fetch exhaustif (`reconcileEnabled && exhaustive`) ramène zéro record alors que des lignes locales sont éligibles à la purge dans le périmètre du fetch (même prédicat que `reconcileLocalRows` : `scopeField`/`scopeKey`, `reconcileExclude`, `reconcileFilter`), `runFetch` appelle `verifySessionProof` (`session-proof.ts`) **hors transaction Dexie**, puis revérifie le mandat et ouvre la transaction (upserts + purge des seuls candidats pré-collectés + curseur).

- Le seam est pur : `setSessionProof(fn | null)` et `verifySessionProof(credential)` dédupliquent les appels concurrents par credential/snapshot (promesse en vol partagée, nettoyée en `finally`) et rendent `"verified" | "unavailable"` sans throw quand aucune preuve n'est enregistrée. L'app enregistre la preuve dans le constructeur de `SessionCoordinator` : `favoritesStore.refreshAfterDrain()` — le même callback que `refreshAuthToken` de l'orchestrateur (le drain des favoris précède `authRefresh`).
- **P0 credential** : le jeton (`pb.authStore.token`) est capturé avant le réseau ; s'il a changé avant la preuve (ré-auth du même compte pendant le fetch), la réponse vide décrit un autre credential → abandon, pas de purge, pas de classement en refus.
- **P1 TOCTOU** : la purge ne porte que sur les lignes candidates collectées avant la preuve — une ligne apparue entre-temps n'est jamais purgée sans preuve.
- **P0 mandat** : `isMandateCurrent` revérifié après l'await (succès ou échec) ; un mandat périmé termine la passe en `abandoned` (ni purge, ni curseur, ni `failed`, ni `ok`).
- **Classification des échecs** : refus d'auth (`isAuthRefusal(err, "authRefresh")`) → `failed` + throw d'une `AuthRefusalError` (marqueur structurel, cause conservée, pas de faux `status: 401`) ; échec transport (`isTransportFailure`) → `failed`, une seule observation `transport-failure`, rethrow tel quel ; toute autre erreur (`403`/`404`/`5xx`/`Error` locale) → `failed` + `SessionProofFailureError` sans statut (jamais classée `complete` ni `forbidden` silencieuse). Une seule issue `onPassOutcome` par passe, au plus une observation de lecture.
- Preuve non enregistrée (`unavailable`) : pas de purge, warn, la passe peut rester `complete` ; pas de destruction.
- `reconcile: false` (canal `deletions`), collections publiques et réponses non vides n'appellent jamais la preuve.

---

## Canal `auth-refusal`

`auth-refusal.ts` (module pur, aucun import) centralise la taxonomie et le canal :

- `isAuthRefusal(err, operation)` : `401` partout, `400` seulement sur `operation === "authRefresh"` (ou `response.code === 401`), `403`/`404`/`0`/`Error` nue → `false` ; l'erreur marqueur `AuthRefusalError` est reconnue **avant** les tests de statut, sans exiger de `status`.
- `setAuthRefusalListener(fn | null)` / `notifyAuthRefusal(err)` : récepteur unique, exceptions isolées, no-op sans listener. Le listener est enregistré dans le constructeur de `SessionCoordinator` et appelle `#handleAuthExpired` — même point de convergence que `onAuthError` : marque l'état de session expiré (`sessionState.markExpired()`, no-op sans identité) et ouvre la modale bloquante (`cutover: false`), idempotent tant qu'elle est déjà ouverte (saisie, préfill et vue conservés).
- Producteurs : `pb.afterSend` (un `401` seulement si le jeton envoyé `options.headers.Authorization` === `pb.authStore.token` courant **et** qu'un record est présent ; sinon rien, ni présence ni listener) et `refreshAuthToken` (`pb-auth.ts` : `401`/`400` d'`authRefresh` avec jeton inchangé → notifie puis rethrow ; transport/`500` ne notifient pas).
- Imports **directs** depuis `$lib/db-sync/auth-refusal` dans `pb.ts`, `pb-auth.ts`, l'orchestrateur et le coordinateur : plusieurs tests mockent partiellement le barrel `$lib/db-sync/pb-sync`.
- Limite documentée : un refus SSE ne passe pas par `afterSend` ; le canal `403 auth-mismatch` du superviseur realtime reste inchangé.

---

## Invariant d'identité du cache

Le cache local (tables privées + curseurs `syncMeta`) appartient à **une seule identité**. Le propriétaire est consigné dans `localStorage` (`enka-cache-owner`, écrit par `SessionCoordinator.#purgePrivateCaches` uniquement après une purge réussie).

Chaque transition d'identité — boot, login, logout, inscription, adoption depuis un autre onglet — exécute `SessionCoordinator.#ensureCacheForIdentity` (sérialisé, idempotent, piloté par la notification `onAuthChange` du SDK plus des appels explicites au boot/login) : l'identité affichée est une **vue du record de l'`authStore`**, la seule autorité (ADR 0021), et le mandat est armé avant que la vue ne bascule. Quand l'identité observée diffère du marqueur, les stores privés sont purgés via leur `purgeLocal()` quand il existe : la livraison est rendue muette et la déclaration retirée du superviseur avant de vider table + curseurs — un participant n'a pas à désabonner lui-même (`teams` est le cas où le reset suffit). Les ponts liveQuery restent vivants — le `setupRealtime` suivant rouvre le chemin. La purge est **agrégée** : un participant en échec n'arrête pas les suivants, le marqueur n'est posé que si personne n'a échoué, et le token est effacé quoi qu'il arrive. `recipes` est public et n'est jamais purgé. `ProductsStore` n'expose que `softReset()` (pas de `purgeLocal()`), il est donc réinitialisé par ce chemin à la place.

Pourquoi c'est important : un cache hérité d'une autre session (onglet fermé sans logout, token expiré) laisse un curseur delta périmé — le `syncInitial` suivant fetch `updated >= staleCursor` (muet) et le repli en fetch complet est bloqué parce que `localCount > 0`. Les données ne chargeraient jamais sans un rechargement manuel. Les curseurs sont des clés par collection dans `syncMeta` ; seul `clearLocal()` les retire — ne jamais traiter un curseur comme indépendant de l'identité.

---

## Registre de sync (ADR 0005)

Chaque participant de sync déclare **une fois** — à l'instanciation du singleton — ses capacités de **données** (`loadCache`, `syncInitial`, `syncRevalidate`, `purgeLocal`, `resetCursorAndSync`) et son scope (`auth-scoped` / `public` / `event-scoped`). Le realtime ne fait PAS partie de ce contrat : les déclarations de la session vivent chez leur unique propriétaire, `session-realtime.ts` autour du noyau `RealtimeSupervisor` (ADR 0011). Un participant qui possède une surface realtime l'arme depuis son propre chemin de données (`loadCache` pour un scope de session, `setupRealtime`/`subscribe` pour un scope ouvert par une page) ; le registre n'est interrogé que pour les phases de session et la purge d'identité. Le registre vit dans `registry.ts` ; le barrel exporte `syncRegistry`, `registeredCollectionNames()` et les types `SyncParticipant` / `SyncScope`.

- Les stores s'auto-enregistrent dans leur constructeur, **en enveloppant leurs méthodes existantes** — pas de réécriture. Les stores pilotant deux collections enregistrent deux participants qui partagent les mêmes méthodes (`materiel` + `materiel_loan`, `products` + `purchases`, `ingredients` + `categories`). `register` est idempotent par id (un ré-enregistrement remplace).
- Les participants hors collection sont déclarés depuis `GlobalState` : `joinLinks-cache` (purgeLocal seul) et `user-topics` (son `loadCache` déclare le topic `user_*` — le chemin de données de la session, comme une collection). Le `deletions-channel` de la lib déclare le topic de session `deletions/*` depuis son `loadCache`/`setupRealtime`.
- `teams` est un participant ordinaire : `createSyncCollection` sur la table brute `db.teams` (`TeamsStore`), `sessionCursor: true`, `reconcile` par défaut. Le fetch demande seulement `expand: "members"` — le **périmètre de lignes appartient à la règle PocketBase** et n'est pas recopié dans le filtre client (ADR 0021 — une seule autorité sur la visibilité). La déclaration de session `teams/*` et la vue enrichie se dérivent de cette table (voir plus bas, « Topic des équipes »).
- `createSyncCollection` déclare le nom de collection au registre à la création (`registeredCollectionNames()`). Les tests d'architecture (`__tests__/architecture.test.ts`) imposent la complétude — une nouvelle collection sans store participant échoue LÀ, pas en prod — un participant au contrat de données incohérent (`syncInitial` sans `syncRevalidate`, ou aucune capacité de données) échoue aussi, ainsi que la règle de dépendance (aucun import `$lib/stores|services|routes|components` dans `db-sync/**`, zéro exception depuis l'inversion du signal SSE dans l'adaptateur). Le test de complétude n'importe QUE le module d'amorçage côté app (`stores/register-sync-stores.ts`) et affirme l'**égalité** du registre avec l'inventaire attendu : un store absent de l'amorçage est aussi rouge qu'une collection sans participant.

**Bascule livrée** : boot, login, resync, purge d'identité et reset de curseur `team_joined` itèrent tous des requêtes du registre — aucune liste nommée de stores ne survit dans `App.svelte` / `GlobalState` / `main.ts`. L'enregistrement doit avoir lieu AVANT `startSession` : les pages importent les stores en lazy, donc l'app les évalue de façon eager depuis UNE entrée déterministe — le module d'amorçage `stores/register-sync-stores.ts`, importé en premier par `main.ts` (l'ordre compte : le cycle d'import MaterielStore ⇄ EventMaterielStore ne se résout que depuis ce point d'entrée ; un graphe qui évalue `GlobalState` en premier saute silencieusement les deux modules).

---

## Orchestrateur de session (ADR 0005)

`session-orchestrator.ts` pilote le cycle de vie de session à partir de requêtes du registre — un seul chemin de code pour le boot et le login. La lib n'apprend jamais l'identité : `isAuthenticated()`, `isAuthExpired()` (session refusée par le serveur : état de session expiré, `sessionState.status === "expired"`), `isStale` et les handlers d'auth viennent du câblage (`GlobalState`), le statut sort par `onStatus` (l'app câble l'affichage), et `ensureRealtimeSignals` ouvre le transport de session (`openSessionRealtime`) sans que la lib n'importe `$lib/stores`.

L'orchestrateur possède aussi le verdict de passe : `lastSyncAt` contient l'horodatage de la dernière passe réseau COMPLÈTE et `lastOutcome` son verdict. `onSyncPass` rapporte les deux à l'app (`SyncFreshnessStore` → `SyncFreshnessBanner`) ; une passe `incomplete` marque le cache comme périmé sans remplacer son contenu, tandis que `refused` et `forbidden` laissent la fraîcheur intacte (la modale de ré-authentification et la barre de statut les portent). `endSession` remet les deux à zéro.

La bannière elle-même suit la DERNIÈRE observation, passe ou lecture : chaque issue de `runFetch` traverse `read-observations` (ADR 0009 — fraîcheur des données), et `main.ts` y abonne le store de fraîcheur — un échec de transport lève la bannière, une lecture réussie (phase réseau terminée, application locale comprise) l'éteint. L'horodatage affiché reste celui de la dernière passe COMPLÈTE ; une lecture de page ne l'avance jamais. L'orchestrateur écrit son verdict de passe après `allSettled`, si bien que ce verdict l'emporte sur les succès de lecture intermédiaires ; une lecture observée après la passe décrit un écran plus récent. La sonde de santé n'émet aucune observation de lecture (elle prouve la joignabilité, pas la fraîcheur) : le badge de statut peut se taire alors que la bannière reste levée, et ce n'est pas une contradiction.

Cette section est le contrat d'API de la lib. L'ordre des appels côté app — qui purge et charge le cache avant `startSession`, en quoi le boot diffère du login, les seuils de resync et les écrivains de statut — est documenté dans `docs/flux-session.md`.

- `startSession({ userId }, isStale)` — préambule d'auth proactif (`refreshAuthToken` quand le token entre dans la marge de 7 jours), puis `ensureRealtimeSignals()` (sessions authentifiées uniquement, avant toute souscription de store), puis phase réseau (`syncInitial` de chaque participant non event-scoped ; public uniquement pour un visiteur). Les déclarations realtime sont créées par le chemin de DONNÉES des participants (`loadCache`, exécuté avant cette passe par la phase locale côté app), **succès ou échec** de la phase réseau (symétrie C3 : le SSE armé après un fetch échoué portera les données du resync suivant). L'orchestrateur n'arme pas les participants : le transport a UN seul point d'entrée, `reconcileSessionRealtime()` — le superviseur regroupe l'ensemble déclaré en un lot, une soumission en attente n'est pas un flux dégradé. Retourne l'issue réseau (`false` = session incomplète, mode hors ligne — pas une erreur d'authentification). `isStale` écarte une session remplacée en vol sans réconcilier ni écrire de statut. Un refus serveur sur le refresh ou sur un fetch de phase avorte la passe et appelle `onAuthError` — l'app marque l'état de session expiré et ouvre la modale bloquante de ré-authentification. La classification est par opération (ADR 0007 — taxonomie d'erreur par opération) : `401` partout, `400` uniquement sur `authRefresh` (ou `response.code === 401`) ; un `400` de validation ailleurs donne `incomplete`, et `403`/`404` donnent `forbidden` — aucun statut, aucune modale, le lot déclaré reste réconcilié (la sync de fond n'interrompt jamais l'utilisateur) ; `status === 0` est un échec réseau, jamais un refus.
- `endSession()` — le cycle de vie est possédé ici (ADR 0011 — superviseur unique, amendé) : `closeSessionRealtime()` (statut `null`, `PB_CONNECT` rangé) → `resetSessionRealtime("logout")` → `purgeIdentity()`. Il n'y a pas de `pb.realtime.unsubscribe()` : une fois la map du SDK vide, le SDK ferme lui-même l'EventSource. `purgeIdentity()` isole chaque participant : un rejet est journalisé et rendu dans `PurgeResult.failed`, les suivants continuent, et `GlobalState` efface le token dans un `finally` — une panne IndexedDB ne laisse pas un compte connecté. Le reset de session retire chaque déclaration (celles des portées publiques/page comprises) ; la map côté app d'une collection élague les entrées dont la déclaration n'existe plus, et le chemin de données de la session suivante les redéclare.
- **Pas de primitive de suspension.** Une session remplacée en vol est écartée par `isStale` au démarrage et par la génération de session au resync et à la récupération ; `endSession` ferme signaux et déclarations. Un changement d'identité dans un autre onglet est adopté dans tous les onglets avec le mandat armé avant publication (ADR 0021, amendement du 09-12 de l'ADR 0011) : un avis non bloquant remplace l'ancien gel et sa modale. Les fetchs déjà en vol sont couverts par la barrière de la lib, pas par un drapeau de gel.
- récupération — un `403` `isSameAuth` est vu par le superviseur comme l'issue d'un lot (le foyer de session le désigne à l'orchestrateur). La récupération est UNE séquence : `reset("auth-mismatch")` — déclarations conservées, retirées du transport — puis **recyclage de la socket** (`recycleSocket` : map SDK vidée, `disconnect()` efface `clientId`, `PB_CONNECT` ré-armé) et le rejeu. Sans un `clientId` neuf, le serveur refuserait à nouveau le rejeu (l'auth est liée à la socket). La récupération n'écrit **aucun statut** : un resync de constatation dédié (`reason: "realtime-recovery"`) écrit `connected` ou `realtime-unavailable`. Une récupération par session ; un second `403` ne fait que journaliser et ne programme rien — pas de boucle de retry. Les refresh de token de même identité ne produisent jamais de 403 (`isSameAuth` compare `Id` + collection).
- échec de transport — la promesse du lot est rejetée ; les déclarations restent `submitted` (en attente n'est pas morte) et le SDK re-soumet sa map à la connexion suivante, où `onConnect` réconcilie une fois. Il n'y a pas de boucle de retry propre.
- `resync` — gate d'expiration : tant que `isAuthExpired()` est vrai, `performResync` rend sans préambule d'auth, sans `ensureRealtimeSignals`, sans revalidation, sans statut ni fraîcheur, et `#recoverAuthMismatch` est ignoré sans consommer la récupération `403` de la session. `startSession` n'est **jamais** gaté : c'est le chemin de (ré)ouverture de la session (la ré-authentification y entre après que `refreshAuthAfterLogin` a repassé le statut `active`). Mécanique des déclencheurs (`notifyVisibilityChange` / `notifyPageShow` / `notifyOnline` / `notifySseReconnect` / `notifyAuthSafety` câblés dans `main.ts` : debounce de 500 ms, seuil de 30 s) et `performResync` : préambule d'auth proactif, puis un `ensureRealtimeSignals()` idempotent (un boot/login dont la souscription `PB_CONNECT` a échoué est réparé par le premier déclencheur réseau/visibilité), puis `syncRevalidate` de chaque participant (visiteur : public uniquement), puis le verdict est lu au superviseur et UN `reconcile()` rejoue l'ensemble déclaré (aucun participant n'est ré-armé : les déclarations vivent pour la session). Un déclencheur arrivé pendant une passe est mémorisé et rejoué UNE fois à la fin de la passe (raison la plus récente, `forceReconnect` en OU) ; un déclencheur arrivé pendant le rejeu est abandonné avec un log — deux passes maximum, pas de boucle `PB_CONNECT` (ADR 0008 — rejeu des déclencheurs de resync).
- `purgeIdentity()` — itère `withCapability("purgeLocal")` et rend `PurgeResult.failed` ; les participants publics (recettes, catalogues) ne la déclarent jamais et ne sont jamais purgés. Un participant en échec n'empêche ni les suivants ni la fin de session.

Contrat de statut — la lib rapporte des **observations**, `presence.ts` est le réducteur réseau pur et `StatusBarStore` compose l'affichage (état de session d'abord, projection réseau ensuite) ; l'état de session est possédé côté app par `sessionState` (écrivain unique `SessionCoordinator`). L'orchestrateur rapporte `unreachable` sur un resync ou une phase réseau de session en échec, `realtime-unavailable` quand une phase réseau réussit alors que le superviseur n'est pas live (socket basse, ou une déclaration refusée), et `connected` UNIQUEMENT sur un resync complet ET un flux live — une déclaration soumise ou mise en file pendant un lot en vol compte comme en attente, pas morte ; `forbidden` (`403`/`404`) ne rapporte rien. Les signaux SSE rapportent le transport lui-même : `up` à chaque `PB_CONNECT` (le premier compris), `down` après le debounce de perte de 3 s, `null` à la fermeture de session (fin du transport : serveur et direct à inconnu, jamais l'état de session). `expired` vient du câblage app : marque l'état de session expiré sur refus convergé (`onAuthError` — 401 partout, 400 sur `authRefresh` — et canal `auth-refusal`) ; toute réponse 401 prouve seulement le serveur joignable.

Un **échec de transport** sur une lecture de l'app est aussi une observation : `runFetch` le rapporte via le seam `read-observations` (`status 0` ou `TypeError` ; jamais un abort, une erreur locale nue ou un 4xx/5xx) et le câblage de `main.ts` le transforme en `recordTransportFailure()`. Une lecture de page qui échoue avec le serveur coupé allume donc `unreachable` — et arme la sonde de santé — sans attendre une passe de l'orchestrateur. Une lecture réussie (`ok`, émise après la phase réseau et l'application locale, quand il y en a une) n'est pas rejouée vers la présence : `afterSend` a déjà observé la réponse.

Limite : les lectures one-off qui contournent `runFetch` (`pb-invitations`, `pb-locks`) n'émettent rien — leurs échecs de transport restent invisibles pour le badge.

Le statut d'affichage composé par `StatusBarStore` suit `expired > offline > unreachable > realtime-down` (`expired` vient de l'état de session, le reste de `presence`), et « connected » reste silencieux. Une preuve positive réfute la dégradation qu'elle contredit : `PB_CONNECT` efface `unreachable` ET `realtime-down`, une réponse 2xx efface `unreachable` seul ; `403`/`404`, `5xx` et les requêtes annulées ne changent rien. Pendant `unreachable`, le runtime de l'app sonde `pb.health.check()` toutes les 15 s (jamais hors ligne, jamais sans session, arrêté dès qu'une observation le réfute) ; `realtime-down` n'est jamais sondé — la reconnexion SSE appartient au SDK. Le passage à `online` invalide l'évidence HTTP/SSE d'avant-coupure : le statut précédent n'est pas réaffiché, l'état reste silencieux jusqu'à la première nouvelle observation. `isLive()` traite une soumission initiale en vol comme live (en attente, pas morte) ; seul un rejet retire l'entrée de la map et rend la déclaration morte.

---

## Seam d'idempotence de création

`create()` transmet à PocketBase un `id` fourni par le client (`keepId`), et PocketBase le **préserve** (format : exactement 15 caractères de `[a-z0-9]`) et **rejette un second create portant le même id** avec `400 validation_not_unique` sur le champ `id` (mesuré sur PB 0.37.5, non re-mesuré sur 0.41.1). Un id client est donc une clé d'idempotence : après un échec ambigu (requête envoyée, réponse perdue), une re-soumission avec la MÊME clé ne peut jamais dupliquer — le record déjà créé est relu sous la clé (`view()`) et miroité vers Dexie, tandis qu'une clé que le serveur n'a jamais vue prouve que l'échec était réel et l'erreur d'origine est relancée.

**Geste partagé** (`$lib/db-sync/intent-key`) : tout chemin de création passe par `createWithIntent(target, data, key, { accept? })`. La cible est une collection de sync, qui porte l'observateur de passe (`reportPassOutcome`) : une réconciliation abandonnée après un changement d'identité remonte `abandoned` à l'observateur de production sans option à repasser à chaque appelant. Il envoie la clé comme id du record, et en cas d'échec relit le record sous la clé (`view`) — le retourne et le miroite s'il existe, relance l'erreur d'origine si le serveur n'a jamais vu la clé (404). `accept` protège contre une collision de clé qui retournerait un record étranger. Les chemins batch utilisent `reconcileIntents` (toutes les clés trouvées ou rien, en phase avec la transaction serveur).

Le cycle de vie de la clé appartient à l'écran, pas au store : `new IntentKey(scope, { persist })`, avec la cible dans le scope chaque fois que l'écran est lié à un événement, une équipe ou une facture (`group-purchase:<eventId>`). `key(slot)` génère à la première utilisation puis réutilise. Un slot désigne une **identité de ligne**, jamais une position : `intentSlot(target, identity)` et `intentSlots(target, identities)` placent la clé dans l'espace de noms de la cible et la dérivent de l'identité stable de la ligne (produit + unité + quantité, moment de tâche + titre), avec un rang d'occurrence uniquement pour des lignes strictement identiques. Réordonner ou retirer d'autres lignes conserve donc les clés restantes, et un autre événement ne peut jamais rejouer les clés d'un événement précédent. `persist: true` stocke la clé dans `sessionStorage` pour qu'un flux coûteux (achats, emprunts) survive à un rechargement, tandis que les flux anodins la gardent en mémoire ; la map en mémoire sert aussi de repli write-through quand `sessionStorage` est présent mais qu'une écriture échoue (quota, navigation privée). `clear()` vide le scope au succès ; `clearPersistedIntentKeys()` s'exécute au logout pour éviter de rejouer l'intention d'une identité précédente. Aucun rejeu automatique : l'utilisateur re-soumet.

Un rejeu **pré-filtre Dexie avec le même prédicat `accept`** que la réconciliation : une ligne en cache dont la cible ne correspond pas n'est ni comptée comme commitée ni traitée comme réutilisable, et est renvoyée sous sa clé (un vrai record étranger fait échouer ce create bruyamment au lieu de laisser tomber la ligne en silence).

`newPbId()` de `$lib/utils/pb-id` est ré-exporté par le module d'intention. Référence : `EventsStore.createEventWithTeams(data, teamIds, submissionKey)`.

Pourquoi c'est important : rien d'autre ne protège de la duplication sur une connexion instable — il n'y a pas de file de rejeu hors ligne (`create` est server-first : échec = throw, rien n'est persisté) ni de retry du SDK ; seule une re-soumission manuelle de l'utilisateur après un toast d'erreur peut dupliquer, et ce seam la ferme.

---

## Primitive upsert

`upsert()` (sucre unitaire), `bulkUpsert(items)` et `createBatch().upsert(data)` exposent l'**upsert natif de PocketBase** (`PUT /api/collections/{name}/records`, enregistré via `pb.createBatch()`) : le serveur exécute la requête comme un **update quand le corps porte un id qui existe déjà**, comme un **create sinon**. À utiliser quand l'appelant ne peut pas savoir si le record est déjà sur le serveur — la primitive tranche dans les deux sens.

- Le SDK n'a **aucun upsert mono-record sur `RecordService`** (0.26.x) — tout passe par un batch ; le sucre unitaire est un batch à une opération.
- Un id fourni par le client est préservé (même seam `keepId` que `create`), donc un upsert rejoué après un échec ambigu ne peut jamais dupliquer.
- `created`/`updated` sont retirés du corps (strip `keepId=true`) — le serveur possède les timestamps sur les deux jambes.
- Miroir local : les lignes avec un id sont écrites de façon optimiste (patch sur une ligne existante, put simple sinon), en incrémentant aussi leur `_rev` local ; le `bulkPut` confirmé après `send()` les remplace par l'état serveur. Les upserts sans id ne se miroitent qu'à la confirmation.
- Rollback sur échec de batch : les snapshots des lignes préexistantes sont restaurés, et les lignes qu'un upsert optimiste a **créées** (aucun snapshot d'avant-batch) sont supprimées — un batch échoué ne laisse aucune ligne orpheline.
- Matérialiser un **record virtuel** (id sémantique du type `cannelle_qq9ziy9kpw`) emprunte la jambe create : depuis l'assouplissement des ids products/locks (min 11-12, `^[a-z0-9_-]+$`), un id sémantique bien formé est admissible, donc la première écriture d'un produit virtuel est un upsert portant son propre id — besoin et produit partagent l'id dès la naissance, la fusion par égalité d'id ne voit jamais une entrée disparaître. `ProductsStore.#ensureSyncedProduct` est ce chemin ; un id malformé (trop court, mauvais motif) atterrit toujours en 400 sur la jambe create.

---

## Superviseur realtime (noyau)

`realtime-supervisor.ts` possède les déclarations realtime de la session et les soumissions de lots au transport. Il ne connaît ni PocketBase ni Svelte ni Dexie : les déclarations portent un `topic` opaque, et la seule dépendance est un **port à quatre membres plus une capacité optionnelle** injecté — `submit(declarations)`, `withdraw(keys)`, `connected` (lecture), `onConnect(listener)` (renvoie un disposer), et `recycle?()` réservé à `reset("auth-mismatch")` (identité de socket neuve). Aucun état de module, aucun singleton : le câblage crée l'instance. Le test d'architecture affirme cette pureté (`no import`, pas d'état de module), ce qui garde le module extractible tel quel.

Une déclaration individuelle passe `declared` → `submitted` (en vol) → `acked` ou `unacked`. `reconcile()` soumet l'ensemble ENTIER en un lot ; deux appels concurrents partagent ce lot, et seul un `declare()` ajouté ou reciblé pendant qu'il est en vol marque un second lot, exécuté à la fin du premier. Redéclarer la même cible (même `topic` et `filter`) remplace le handler sans changer l'état ni programmer de lot. Un `reset(reason)` incrémente une génération et écarte toute issue encore en vol : `logout`/`identity` vident l'ensemble et retirent ses clés, `auth-mismatch` conserve l'ensemble, rembobine chaque déclaration à `declared`, retire les clés, appelle le `recycle()` optionnel (identité de socket neuve) et rejoue ; toute autre raison lève une erreur.

La sémantique des issues est le contrat du port, et elle est délibérément distincte :

- `submit` **résout** `{status:"rejected"}` — le protocole a refusé le lot (par ex. une identité `403`). Ses déclarations deviennent `unacked` avec `lastError` renseigné, en attente d'un rejeu explicite (`reset("auth-mismatch")`) ;
- `submit` **rejette** — le transport a échoué. Ses déclarations restent `submitted`, jamais `unacked` (« en attente n'est pas morte », ADR 0011 — superviseur unique), tandis que `lastError` porte encore la cause pour `diagnostics()`. Le slot en vol est libéré, donc un `reconcile()` ultérieur retente.

`live` est un verdict de **soumission**, pas une promesse de livraison : socket haute ET chaque déclaration `acked` ou `submitted` (un ensemble vide est live dès que la socket est haute). Un lot accepté prouve que le transport a pris l'ensemble, pas qu'un filtre côté serveur laissera passer chaque événement. Les handlers `onEvent` voyagent sur les déclarations mais le noyau ne les invoque jamais — la livraison appartient à l'adaptateur. `onConnect` est le seul signal de cycle de vie du port : une reconnexion déclenche `reconcile()`. Il n'y a pas d'`onDisconnect` ; l'adaptateur lit la propriété du SDK et la débounce.

## Adaptateur de transport realtime (PocketBase)

`realtime-transport.ts` implémente le port à quatre membres (plus `recycle()` pour le rafraîchissement de socket en cas d'auth-mismatch) sur le SDK réel. C'est le seul fichier du couple autorisé à importer `pocketbase` ; le noyau reste pur. Des conventions durables :

- **Traduction des topics.** Le `topic` d'une déclaration est opaque pour le noyau. Pour les collections, l'appelant passe déjà `<collection>/<record|*>` ; l'adaptateur ajoute lui-même le suffixe d'options du SDK : `?options=<encodeURIComponent(JSON.stringify({query: {…query, filter}, headers: undefined}))>`, copié de l'encodeur du SDK. `sdkTopicFor()` est cette clé — la clé de la map SDK, l'entrée du corps POST, et l'identité utilisée pour comparer deux déclarations. Sans `filter` ni `query`, aucun suffixe n'est ajouté (la forme historique `pb.collection().subscribe(..., {})` ajoute un `?options=%7B%22query%22%3A%7B%7D%7D` vide ; les deux sont acceptés par le serveur). Passer `filter`/`query` à `realtime.subscribe()` et à `collection().subscribe()` produit le même corps POST — la variante collection ne fait que préfixer `collection/`.
- **Un listener par déclaration, un handle par listener.** `submit` saute une déclaration dont la cible (`topic` + `filter` + `query`, ordre des clés libre) est déjà enregistrée — le SDK ne re-POSTerait pas et un second `subscribe` empilerait un listener orphelin. `withdraw` retire via le handle renvoyé par `subscribe` ; pour une déclaration refusée avant d'avoir obtenu un handle (le SDK conserve le listener d'un `subscribe` rejeté et ne fournit aucun unsubscribe), l'adaptateur retire la **clé SDK exacte** (`topic?options=…`) via `unsubscribeByPrefix` — jamais `unsubscribe(topic)`, un tueur de préfixe qui emporterait les scopes voisins du même topic.
- **Issue du lot.** `{status, topics}` ; `topics` est lu dans `lastSentSubscriptions` (le corps écrit pour l'envoi), jamais recalculé depuis les déclarations. Un lot vide n'envoie rien. Un refus est classé sur le `status` de la promesse rejetée (4xx), pas sur la socket — un refus au premier submit ferme la socket mais reste un refus de protocole. Tout statut supérieur ou égal à 400, 5xx compris, est un refus ; un rejet sans statut est un échec de transport : l'adaptateur relance, le noyau garde ses déclarations `submitted`.
- **Déclarations déjà enregistrées.** Aucun POST, et `subscribe()` résout sans nouvel accusé ; `topics` vaut `[]`. Lecture honnête : l'enregistrement ne survit que pour une déclaration déjà acceptée (un rejet est nettoyé), et à la reconnexion le SDK re-soumet toute la map avant d'émettre `PB_CONNECT`, donc `accepted` reconfirme un fait, il n'en fabrique pas. Les accusés par topic n'existent pas : une réponse couvre le lot (ADR 0011).
- **Cycle de vie de la connexion.** L'adaptateur possède `PB_CONNECT` (le SDK n'a pas d'`onConnect`) et `RealtimeService.onDisconnect` pour la vie de l'onglet : il prend la propriété quand le premier listener `onStableDisconnect` arrive et restaure la valeur trouvée quand le dernier repart. Le foyer `session-realtime` enregistre son pont à la création de l'instance, avant qu'aucune session ne déclare. Une déconnexion stable est débouncée (3 s) et sort par ce signal supplémentaire, hors du port ; elle ne devient jamais une issue de lot. Une micro-coupure guérie dans la fenêtre n'émet rien (le listener `PB_CONNECT` efface le timer). `closeSignal()` range `PB_CONNECT` à la fin de session et `ensureConnectSignal()` le ré-arme à la prochaine ouverture de session (ou au lot suivant après un wipe externe) — le SDK ferme automatiquement la socket quand la map devient vide.
- Les appels `submit` sont sérialisés pour que `lastSentSubscriptions` ne nomme qu'un seul lot ; le premier lot d'une file inactive démarre de façon synchrone (l'enregistrement des listeners SDK est un effet synchrone de `subscribe`), les suivants attendent. `withdraw` n'est pas mis en file (un reset peut survenir pendant qu'un lot est en vol). Chaque lot répare d'abord un wipe externe : une entrée `PB_CONNECT` perdue de la map SDK est ré-enregistrée (handle mort abandonné, jamais appelé), pour qu'`onConnect` continue de fonctionner pendant la vie de l'onglet. L'adaptateur n'atteint l'app que via `session-realtime.ts` — rien d'autre ne l'importe.

## Câblage realtime de session (`session-realtime.ts`)

Le noyau n'a pas d'état de module ; le **câblage** possède l'unique instance de session, d'où un module nommé plutôt que le singleton `pb` :

- `createSessionRealtime(client)` est la fabrique de test (SDK factice, instance isolée) ; `getSessionRealtime()` construit l'instance de production sur le singleton `pb` à la première utilisation (première déclaration, reconcile ou getter). Le constructeur du noyau enregistre `onConnect`, donc construire le superviseur arme immédiatement le `PB_CONNECT` de l'adaptateur — la paresse est sur l'instance, pas sur le signal ;
- `declare(declaration)` déclare puis réconcilie immédiatement — un scope ajouté hors d'une boucle de session (page event ouverte, transition de scope) doit atteindre le transport sans attendre le resync suivant. La politique de réconciliation vit ici, pas dans les collections ; le superviseur regroupe ; un store hors sync peut déclarer sa cible de session depuis son chemin de données (`ContactRequestsStore.load` déclare `team_contact_requests/*`, signal de refetch — ADR 0027 amendé) : même superviseur, même retrait au reset ;
- `onSettled(listener)` expose les issues de lot au câblage uniquement (utilisé par `pb-collection` pour `ref.established` et la classification `403`) ; les déclarations lisent toujours leur état dans `diagnostics()`, jamais dans une instrumentation parallèle ;
- `reconcileSessionRealtime()` / `resetSessionRealtime(reason)` sont les points d'entrée utilisés par l'orchestrateur (l'ouverture de session réconcilie une fois ; `endSession` reset avant la purge d'identité). `reset` abandonne les listeners d'issue pour `logout`/`identity` et les conserve pour `auth-mismatch` (le rejeu réutilise les déclarations) ;
- `sessionRealtimeLive()` est le verdict de statut (vivacité du superviseur : socket haute ET chaque déclaration `acked`/`submitted`, pas d'instance = socket seule), sans créer l'instance ; `sessionRealtimeConnected()` lit la socket seule pour le diagnostic. `onSessionRealtimeAuthMismatch` désigne un `403` sur un lot à l'orchestrateur (propriétaire du reset d'identité).
- `onSessionRealtimeStatus(listener)` projette l'état du transport vers l'app (`"up"` à chaque `PB_CONNECT`, `"down"` après le debounce de déconnexion stable, `null` à la fermeture de session) ; il peut être enregistré avant que l'instance existe (GlobalState le fait au chargement du module) et le pont est attaché à la création. `onSessionRealtimeReconnect(listener)` se déclenche à chaque connexion APRÈS la première de la session — le déclencheur de resync que câble `main.ts`. `openSessionRealtime()` / `closeSessionRealtime()` sont les signaux d'ouverture et de fermeture de session (`ensureRealtimeSignals` délègue au premier).

L'`isLive()` d'une déclaration de collection est dérivé du superviseur (`diagnostics()` filtré sur les clés de la collection + `transport.connected`), jamais d'une map SDK locale. `unsubscribeAll` fait taire les handlers et vide la map côté app ; la déclaration elle-même vit pour la session, donc c'est le teardown de session qui la retire du transport.

`peekSessionRealtime()` lit l'instance sans la créer — une lecture de statut (ou toute introspection côté app) ne doit pas armer le transport comme effet de bord.

### Canal des suppressions (déclaration de session)

`deletions-channel.ts` est un participant dont la cible SSE est une **déclaration**, pas un handle : clé `deletions`, topic `deletions/*`, handler = miroiter puis purger la cible. La déclaration vit pour la session — `resetSessionRealtime` la retire ; `purgeLocal` ne vide que `processed`/`attempts` et la table `deletions` (le miroir de tombstones survit pour qu'une réponse de fetch en vol ne puisse pas ressusciter une ligne supprimée).

Deux gardes de chemin de données rendent une livraison tardive inoffensive sans handle SDK par canal ni second compteur : le handler revérifie que la déclaration est toujours enregistrée (un reset de session), et le mandat de la barrière est revérifié avant chaque écriture locale (une purge d'identité). `drain()` rejoue toujours le miroir local au boot/à la revalidation avec l'ensemble `processed` et le plafond de 3 tentatives inchangés.

### Topic utilisateur (déclaration de session)

`GlobalState.svelte.ts :: #setupUserRealtime` ne s'abonne plus au SDK. Il déclare `{ key: user_<userId>, topic: user_<userId> }` au superviseur de session : la clé porte l'identité, donc une identité rétablie remplace la déclaration au lieu d'en empiler une seconde. Le participant `user-topics` expose cette déclaration via son `loadCache` (le chemin de données de la session) ; l'état se lit dans `peekSessionRealtime()` (`has`/`liveFor`), sans jamais créer la session. La déclaration appartient à la session — le `resetSessionRealtime` d'`endSession` la retire avant l'effacement du store d'auth. Une livraison tardive pour une session close est arrêtée deux fois : le superviseur n'a plus de déclaration, et le handler revérifie l'identité autorisée à écrire (`#endingSession` ou un `userId` différent est abandonné). Les trois messages d'équipe gardent leurs effets exacts : `team_joined`/`team_left` réinitialisent les curseurs delta avant de resync, `team_updated` rafraîchit les événements.

**Câblage des capacités.** `syncInitial` appelle `revalidate(fetchOptions, true)`
(full), `syncRevalidate` appelle `revalidate(fetchOptions)` (delta, full au TTL ou
sans full réussi) et `resetCursorAndSync` fait `resetCursor()` puis `revalidate`.
Les écritures passent par la collection puis terminent par un full : `createTeam`
(`createWithIntent`), `updateTeam`, `removeMember`, `updateMemberRole` et
`inviteTeamMember` (route `invite-to-team`) ; les retraits utilisent `merge: false`,
`deleteTeam` passe par `collection.remove`, `leaveTeam` = route +
`deleteGuarded(db.teams, …)` (aide barrée de la lib) + `resetCursorAndSync`
best-effort, et `fetchTeam` = revalidate + lookup dans la vue (aucun `getOne`).

### Topic des équipes (déclaration de session)

`TeamsStore.svelte.ts` déclare `{ key: "teams", topic: "teams/*" }` depuis son `loadCache` (chemin de données de session) : le store ne garde ni handle SDK ni compteur de génération realtime. Le handler n'applique jamais l'événement brut — le SSE ne porte pas `expand.members`. `delete` purge la ligne locale par `deleteGuarded` (mandat de la livraison revérifié par la lib) puis revalide ; `create`/`update` revalident. Le delta ramène la row avec `expand.members` (noms des nouveaux membres). Les lectures d'état passent par `peekSessionRealtime()` (`has` / `supervisor.liveFor(["teams"])`). Le reset de session retire la déclaration ; une livraison déjà en vol est arrêtée par les deux mêmes faits que le canal des suppressions : la déclaration n'est plus enregistrée, et le mandat de la barrière est revérifié avant l'écriture locale.

## Conformité du SDK realtime (client seul)

`__tests__/realtime-sdk-conformance.test.ts` épingle le comportement CLIENT du vrai `RealtimeService` (SDK **0.28.1**, `dist/pocketbase.es.mjs`) sans serveur : un `Client` neuf (`new PocketBase(url, new BaseAuthStore())`, jamais le singleton `pb` dont l'`afterSend` est câblé sur la présence), un `EventSource` factice via `vi.stubGlobal` (jsdom/Node n'en ont pas) et un `fetch` factice injecté par `beforeSend` — le POST realtime n'accepte aucune option `fetch` par requête, donc `beforeSend` est le seam. Des fake timers pilotent chaque timer de connexion/backoff et `vi.waitFor` porte les attentes async ; une requête hors `POST /api/realtime` lève bruyamment (bug de harnais, pas comportement du SDK).

Faits re-mesurés le 06-11 contre le SDK 0.28.1 (la formulation de l'ADR 0011 est conservée ; rien n'a bougé) :

- un seul `EventSource` par client pour toutes les souscriptions ; N appels `subscribe()` dans le même lot sont fusionnés en un seul POST ;
- le corps POST est exactement `{clientId, subscriptions}` ; chaque entrée est le topic souscrit, avec `?options=<encodeURIComponent(JSON.stringify({query, headers}))>` ajouté quand des options sont passées ;
- un `204` couvre la liste ENTIÈRE : le client n'expose aucun accusé par topic, et une réponse règle toutes les promesses de subscribe du lot ;
- un `4xx` sur une connexion ÉTABLIE rejette le lot (`status` préservé sur `ClientResponseError`) sans déconnecter : `isConnected` reste vrai, `onDisconnect` n'est pas appelé, la socket n'est pas fermée, et le lot refusé n'est pas retenté sur cette connexion ;
- une reconnexion re-soumet la map ENTIÈRE (pas seulement les ajouts) sous un nouveau `clientId` ;
- un `subscribe()` rejeté laisse son listener dans la map du SDK : un ré-armement naïf ajoute un second listener pour la même clé et ne re-POSTE PAS (le topic est déjà dans la map). Le désabonnement doit passer par le handle retourné (`unsubscribeByTopicAndListener`), jamais `unsubscribe(topic)`, qui est un tueur de préfixe ;
- `lastSentSubscriptions` (champ runtime, `private` dans les typings) reflète le corps du dernier envoi et est écrit AVANT celui-ci : l'adaptateur peut l'utiliser pour nommer le lot, mais jamais comme accusé — le verdict est l'issue des promesses de subscribe (`resolved` = couvert, `rejected` = refusé) plus `isConnected`.

Frontière utile à connaître pour l'adaptateur (mesurée, absente de l'ADR 0011) : un `4xx` au PREMIER submit — dans le handler `PB_CONNECT` — n'est pas le cas établi. Le SDK efface `clientId`, rejette les connexions en attente et ferme la socket (`isConnected` faux). L'adaptateur classe donc sur le `status` de la promesse rejetée (par ex. `403` → `reset("auth-mismatch")`) plutôt que sur l'état de la socket, déjà basse.

Ce que cette suite ne prouve PAS : les faits serveur. Le `204` pour la liste entière, `isSameAuth` → `403`, le silence sur un filtre invalide et les plafonds de topics/longueur ont été mesurés sur PocketBase 0.37.5 (ADR 0011) alors que le runtime est 0.41.1. La passe click-through à deux navigateurs du 06-11 s'est déroulée sur 0.41.1 sans aucune divergence observée ; une re-mesure formelle de chaque fait reste due à la prochaine montée de version de PocketBase (ADR 0011, § Conséquences).

---

## Diagrammes de flux

### 1. Fetch initial — sync delta

`initialFetch()` ne récupère que les records modifiés depuis le curseur persisté de cette collection — scopé par `scopeKey` quand le fetch est filtré (par ex. par event), clé `collection:scope` dans la table `syncMeta`. Les fetchs d'une même collection + scope sont mis en file (ADR 0008 — file sérialisée) ; le curseur est écrit dans la MÊME transaction Dexie que les upserts, après revérification du mandat capturé avant le réseau (ADR 0008 — garde au point d'écriture, ADR 0021). Le filtre delta est `updated >= since` (les records frontière sont rejoués ; l'upsert par id le rend idempotent). Sans curseur encore (première sync d'un scope), `since` est l'époque — un fetch complet du scope, qui guérit aussi les caches laissés par l'ancien curseur dérivé de la table (bump Dexie v10).

Dans cette transaction s'appliquent les règles d'écriture de l'ADR 0008 : les ids tombstonés sont collectés d'abord et leurs upserts sautés, un record plus vieux que la copie locale est sauté (l'égalité est écrite), la purge par diff ne touche que les lignes autorisées par le `reconcileFilter` de l'appelant, et le curseur vaut `max(stored, observed)` — lu et écrit dans la même transaction, il ne recule donc jamais.

```mermaid
sequenceDiagram
%%{init: {'theme': 'base', 'themeVariables': {'background':'#f8f9fa','primaryColor':'#e8f0fe','secondaryColor':'#fef3e2','tertiaryColor':'#e8f5e9','lineColor':'#555','fontSize':'13px'}, 'sequence': {'wrap':true,'width':180,'actorMargin':70,'messageMargin':36,'boxMargin':10,'noteMargin':10}}}%%
    participant UI as App
    participant Q as File (collection + scope)
    participant SC as Sync
    participant DX as Dexie
    participant PB as PocketBase

    UI->>Q: initialFetch / revalidate ({ scopeKey? })
    Q->>SC: s'exécute quand la passe précédente de ce scope se termine
    SC->>DX: syncMeta.get(collection:scope)
    DX-->>SC: since (époque si absent)

    SC->>PB: getFullList(updated >= since)
    PB-->>SC: records frais

    alt delta vide + table locale vide
        SC->>PB: getFullList() — fetch complet
        PB-->>SC: tous les records (imports sans updated)
    end

    SC->>DX: transaction d'écriture
    Note over SC,DX: mandat capturé avant le réseau, revérifié dans la transaction
    alt identité purgée entre-temps
        SC-->>UI: abandonnée — aucune ligne, aucun curseur
    else mandat toujours courant
        SC->>DX: lecture des ids tombstonés (miroir deletions)
        SC->>DX: upserts (saute plus vieux / tombstonés) + reconcile (reconcileFilter) + syncMeta.put(max(cursor, observed))
    end

    SC-->>UI: terminé
```

### 2. Souscription realtime — serveur → UI

PocketBase pousse les événements via SSE. pb-sync les miroite vers Dexie, ce qui déclenche les mises à jour réactives de l'UI.

L'ensemble des sites de souscription SDK est épinglé par `__tests__/architecture.test.ts` (describe « périmètre des souscriptions temps réel ») : un inventaire classé dont le périmètre final est deux sites émetteurs de `realtime-transport.ts` (`#register`, `#armSignal`) plus l'exemption `locks` (`exempt`, scopée page, un topic par record édité). Un site est tout appel `realtime.subscribe(` ou `collection(...).subscribe(` **quel que soit le récepteur** (`pb`, `#client`, une variable locale) ; le scan normalise d'abord les blancs, car un appel multiligne (`pbClient\n .collection(...)\n .subscribe(`) échappe à un grep ligne à ligne. Chaque site déclaré est ancré sur son symbole (définition trouvée dans la source, appel de souscription dans une fenêtre de contexte), donc un site déplacé hors de son symbole fait rougir la suite. `liveQuery(...).subscribe(` de Dexie et `presence.subscribe(` interne ne sont pas des sites ; une contre-épreuve dans la suite le démontre. Le contrat client du transport (un seul `EventSource`, corps POST, `204` pour la liste entière, `4xx` sans déconnexion, reconnexion, listener rejeté) est épinglé séparément par `__tests__/realtime-sdk-conformance.test.ts` contre le SDK réel — voir § Conformité du SDK realtime.

```mermaid
sequenceDiagram
%%{init: {'theme': 'base', 'themeVariables': {'background':'#f8f9fa','primaryColor':'#e8f0fe','secondaryColor':'#fef3e2','tertiaryColor':'#e8f5e9','lineColor':'#555','fontSize':'13px'}, 'sequence': {'wrap':true,'width':180,'actorMargin':70,'messageMargin':36,'boxMargin':10,'noteMargin':10}}}%%
    participant UI as Composant
    participant LQ as liveQuery
    participant DX as Dexie
    participant SC as Sync
    participant PB as Serveur

    UI->>SC: subscribe()
    SC->>PB: ouvre le flux SSE

    Note over PB: un changement distant survient

    PB->>SC: événement (create/update/delete)

    alt suppression
        SC->>DX: marque supprimé ou retire
    else create / update
        SC->>DX: put(record)
    end

    DX-->>LQ: table modifiée
    LQ-->>UI: re-rendu
```

### 3. Écriture CRUD — mise à jour optimiste avec rollback

Les écritures sont optimistes : Dexie est mis à jour immédiatement, puis PocketBase. En cas d'échec, Dexie est restauré (rollback).

Contrat offline-first : quand le record manque au cache local, `update` tente d'abord de le **rattacher** — `getOne`, miroir vers Dexie — puis poursuit l'écriture optimiste. Si le serveur répond aussi 404, `update` lève l'erreur typée `RecordNotFoundError` : l'appelant décide s'il faut upsert (par ex. matérialiser un record virtuel à son id sémantique stable dans la même écriture — voir `ProductsStore.#updateWithUpsert`) ou remonter l'erreur. Un 404 sur le push lui-même est ambigu — record supprimé côté serveur, ou rejet de la règle d'update sur un record resté lisible (PB répond 404 dans les deux cas, leak-protection). `update` re-fetch (`getOne`) pour trancher : record retrouvé → perte d'accès en **écriture** — copie locale conservée (rollback au snapshot pré-écriture), `RecordWriteDeniedError` sur le canal silencieux (ADR 0009 — canal par information), pas de purge ; fetch 404 → suppression réelle — purge de la ligne locale (hard delete — ADR 0006), `RecordDeletedError`. Le même discriminant traite uniformément toutes les collections : pour une collection où view ≡ update, le rejet implique l'illisibilité, le fetch 404 purge.

**Révision locale `_rev`.** `updated` est la vérité serveur et n'est jamais falsifié pour rendre visible une écriture optimiste. L'écriture optimiste incrémente un entier `_rev` stocké à côté du record (`{ ...data, _rev: (current._rev ?? 0) + 1 }`) et laisse `updated` intact ; le rollback restaure tout le snapshot, révision précédente comprise. `_rev` n'est pas un champ PocketBase : `stripSystemFields()` le retire de toute charge utile sortante (`create`, `update`, upsert et jambes de batch — un champ inconnu est un 400 côté serveur). Les ponts réactifs comparent par défaut le couple `(updated, _rev)` et les fingerprints de dérivation (`ProductsStore`) l'incluent, si bien qu'une édition et son rollback sont visibles avant la confirmation du serveur. Une clef `version` optionnelle (`BridgeOptions.version`) étend cette comparaison aux données dérivées hors record — `teams` y ajoute les noms de `expand.members`, qui changent sans bump d'`updated` (création puis full, renommage utilisateur). Au succès, le record serveur REMPLACE la ligne optimiste (`put` pour `update`, `bulkPut` pour un batch), donc le `_rev` local disparaît — il ne marque qu'une écriture en attente — et le nouvel `updated` devient le signal visible.

```mermaid
sequenceDiagram
    participant UI as Service
    participant SC as Sync
    participant DX as Dexie
    participant PB as PocketBase

    UI->>SC: update(id, data)
    SC->>DX: snapshot de l'état courant

    alt record absent du cache
        SC->>PB: getOne(id)
        alt trouvé
            PB-->>SC: record serveur
            SC->>DX: put (rattachement)
        else 404
            PB-->>SC: 404
            SC-->>UI: lève RecordNotFoundError
        end
    end

    SC->>DX: update optimiste (+ _rev)

    alt stratégies de merge
        SC->>PB: getOne(id)
        PB-->>SC: état serveur
        SC->>SC: fusionne les tableaux
    end

    SC->>PB: update(id, fusionné)

    alt succès
        PB-->>SC: confirmé
        SC->>DX: update confirmé (updated avance)
        SC-->>UI: retourne le résultat
    else échec
        PB-->>SC: erreur
        SC->>DX: rollback du snapshot
        SC-->>UI: lève l'erreur
    end
```

### 4. Opérations batch — multi-record atomique

`createBatch()` chaîne des opérations sur UNE collection ; `createSyncBatch(pb, { onPassOutcome })` en couvre plusieurs. Les deux passent par le même cœur : un `pb.createBatch()`, donc une transaction serveur, des écritures Dexie optimistes avant l'appel et un rollback en cas d'échec. La forme multi-collection fait un rollback **par collection** — chaque collection restaure ses propres snapshots, et les lignes créées par un upsert optimiste sont supprimées — donc une opération échouée ne laisse ni ligne orpheline ni miroir à moitié appliqué. Aucune des deux formes ne découpe : au-delà de `PB_BATCH_MAX_REQUESTS`, l'envoi est refusé (`SyncBatchLimitError`). Les opérations `bulk*` sont l'outil de découpage, pour des records indépendants d'une seule collection.

**Exemple — un emprunt et sa projection d'événement.** `MaterielStore` écrit un emprunt (`materiel_loan`) et sa projection `event_materiel` dans UN seul batch : création, update (changement d'événement, quantités), retour (mises à jour de stock `materiel` + statut), refus/annulation et suppression (retrait de la projection + statut/delete). Une jambe échouée annule toutes les collections, donc il n'existe pas d'état « emprunt enregistré, projection manquante » ; l'appelant reçoit `EventMaterielSyncError` (message métier côté app) et rien n'a été écrit. Les lignes de projection créées par un emprunt portent un **id dérivé** (`derivePbId` dans `$lib/utils/pb-id`), stable pour un `(loan, material, role)` donné : un rejeu réécrit la même ligne au lieu d'en ajouter une seconde, et l'en-tête auto-créé porte le `loanId` de l'emprunt comme provenance. Le retrait conserve un en-tête encore référencé par une allocation hors emprunt, en le détachant (`loanId: null`).

**Cache froid.** Avant de planifier une projection, un matériel sans correspondance dans le cache Dexie déclenche une lecture serveur ciblée des projections de l'emprunt (`loanId`, best effort) et les miroite : une ligne créée par une version plus ancienne (id aléatoire, absente du cache) est mise à jour au lieu d'être dupliquée. La même lecture remplit l'ensemble des retraits quand le cache n'a aucune ligne pour l'emprunt. Une lecture échouée retombe sur le cache et ne bloque jamais l'écriture.

**Plafond de taille, par opération** (N = lignes d'emprunt ; au-delà du plafond, `SyncBatchLimitError` est levée telle quelle — jamais de découpage) :

| Opération                              | Sous-requêtes                                                            | N max |
| -------------------------------------- | ------------------------------------------------------------------------ | ----- |
| create (nouvelle projection)           | `1 + 2N`                                                                 | 24    |
| update, même événement                 | jusqu'à `1 + 3N` (updates, créations, retraits)                          | 16    |
| update, changement d'événement         | jusqu'à `1 + 4N` (retraits de l'ancien événement + créations du nouveau) | 12    |
| retour (stock `materiel` + projection) | jusqu'à `1 + 2N`                                                         | 24    |
| delete / refus / annulation            | jusqu'à `1 + 2N`                                                         | 24    |

L'app traduit la limite en un message actionnable (réduire les lignes de l'emprunt) ; l'emprunt est refusé d'un bloc, jamais enregistré en transactions successives.

```mermaid
sequenceDiagram
%%{init: {'theme': 'base', 'themeVariables': {'background':'#f8f9fa','primaryColor':'#e8f0fe','secondaryColor':'#fef3e2','tertiaryColor':'#e8f5e9','lineColor':'#555','fontSize':'13px'}, 'sequence': {'wrap':true,'width':180,'actorMargin':70,'messageMargin':36,'boxMargin':10,'noteMargin':10}}}%%
    participant UI as Service
    participant B as Batch
    participant DX as Dexie
    participant PB as PocketBase

    UI->>B: createBatch() / createSyncBatch(pb, { onPassOutcome })
    loop chaîne
        UI->>B: .create() .upsert() .update() .delete()
    end

    UI->>B: .send()
    B->>DX: snapshot + application optimiste (+ _rev)
    B->>PB: batch.send()

    alt tout réussit
        PB-->>B: résultats
        B->>DX: bulkPut confirmé
        B-->>UI: {records}
    else un échec
        PB-->>B: erreur
        B->>DX: restaure les snapshots + supprime les nouvelles lignes upsert
        B-->>UI: lève l'erreur
    end
```

---

## Modules

Groupés par la responsabilité dont ils répondent (voir § Architecture) : un module appartient à exactement un groupe, et le groupe nomme le propriétaire.

**Transfert — distant ↔ local**

| Fichier                    | Rôle                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pb.ts`                    | singleton client PocketBase (`new PocketBase(PB_URL)`), seam de réponse HTTP pour la présence           |
| `pb-collection.ts`         | `createSyncCollection()` — CRUD, batch, upsert, fetch delta, curseurs, application realtime             |
| `session-proof.ts`         | seam pur de preuve de session (`setSessionProof`/`verifySessionProof`) avant purge de réconciliation privée |
| `intent-key.ts`            | id généré par le client et réutilisé entre les tentatives d'une même soumission (idempotence de create) |
| `aw-db.ts`                 | schéma Dexie (`EnkaPB`) + la table de curseurs `syncMeta`                                               |
| `aw-bridge.ts`             | `bridgeToMap()` / `bridgeToMapFiltered()` — liveQuery Dexie → SvelteMap                                 |
| `aw-types.ts`              | forme canonique `PbDoc` + stratégies de merge                                                           |
| `pb-types.ts`              | types TypeScript partagés (`PbFetchOptions`, `PbSyncOptions`…)                                          |
| `use-live-query.svelte.ts` | wrapper Svelte 5 autour de `liveQuery` de Dexie (lectures one-shot)                                     |
| `pb-sync.ts`               | export barrel — l'unique point d'entrée pour les stores                                                 |

**Session**

| Fichier                   | Rôle                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| `registry.ts`             | registre de session (ADR 0005) — participants, scopes, capacités de **données**                    |
| `session-orchestrator.ts` | cycle de vie de session (ADR 0005/0007) — `startSession` / `endSession` / resync / `purgeIdentity` |
| `auth-refusal.ts`         | taxonomie `isAuthRefusal` + marqueurs + canal `setAuthRefusalListener`/`notifyAuthRefusal` (pur)      |
| `deletions-channel.ts`    | canal de tombstones (ADR 0006) — miroite une suppression puis purge sa cible                       |

**Realtime**

| Fichier                     | Rôle                                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `realtime-supervisor.ts`    | déclarations + soumissions de lots — noyau pur sur un port injecté (aucun import)                                       |
| `realtime-transport.ts`     | adaptateur PocketBase du port — traduction des topics, retrait par déclaration, `PB_CONNECT`, déconnexion débouncée     |
| `session-realtime.ts`       | câblage de session — une instance superviseur/transport, observation des issues, projection de statut, open/close/reset |
| `realtime-auth-mismatch.ts` | classification `403` d'une soumission realtime (`isSameAuth`) pour le diagnostic                                        |

**Observabilité**

| Fichier                | Rôle                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `presence.ts`          | connectivité dérivée — reducer pur sur des observations datées (aucun import, aucun timer)    |
| `presence-runtime.ts`  | câblage navigateur `online`/`offline` + sonde de santé tant que le serveur est injoignable    |
| `read-observations.ts` | issues de lecture émises par `runFetch` (`ok` / `transport-failure`) — seam pur, aucun import |

---

## Référence d'API

### `createSyncCollection<T>(pb, table, collectionName, options)`

Crée une collection de sync qui lie une collection PocketBase à une table Dexie, avec souscriptions realtime et stratégies de résolution de conflits.

**Paramètres :**

| Paramètre        | Type               | Description                                 |
| ---------------- | ------------------ | ------------------------------------------- |
| `pb`             | `PocketBase`       | instance client PocketBase                  |
| `table`          | `Dexie.Table<T>`   | table Dexie à synchroniser                  |
| `collectionName` | `PbCollectionName` | nom de la collection PocketBase             |
| `options`        | `PbSyncOptions<T>` | configuration ; `onPassOutcome` y est obligatoire (voir ci-dessous) |

**Options :**

```ts
interface PbSyncOptions<T> {
  mergeStrategies?: {
    // Fonction de merge par champ : (localValue, remoteValue) => mergedValue
    [K in keyof T]?: (local: T[K], remote: T[K]) => T[K];
  };
  onSubscriptionChange?: (active: boolean) => void;
  // Obligatoire : chaque passe remonte UNE issue, sans valeur par défaut.
  onPassOutcome: (outcome: PassOutcome) => void;
  // Absent sur un scope public ; requis pour une collection privée.
  requiresIdentity?: boolean;
}
```

`PassOutcome` est un vocabulaire fermé : `complete`, `failed`, `abandoned`,
`skipped`. Seuls `complete` et `failed` alimentent un verdict ; `abandoned` et
`skipped` n'écrivent ni succès ni échec et n'avancent ni curseur ni fraîcheur
(ADR 0021 — barrière à jeton).

**Retourne** un objet avec les méthodes suivantes :

#### Cycle de vie

| Méthode            | Signature                                                               | Description                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `initialFetch`     | `(fetchOptions?: PbFetchOptions) => Promise<void>`                      | Fetch de début de session. Avec `sessionCursor` : TOUJOURS complet — le curseur persisté est ignoré (rattrape les mutations et les élargissements de grant). Sans : delta classique depuis le curseur persisté (scopé par `scopeKey`). Mis en file par collection + `scopeKey` ; curseur + upserts écrits dans une seule transaction, après revérification du mandat de la barrière.                                           |
| `revalidate`       | `(fetchOptions?: PbFetchOptions, forceFull?: boolean) => Promise<void>` | Rattrapage intra-session : delta pur tant que le dernier full de session est frais ; fetch complet au-delà du filet TTL (`sessionCursor.ttlMs`, défaut `SESSION_FULL_SYNC_TTL_MS`) ou quand aucun full n'a encore réussi. `forceFull` affirme un début de session. La fraîcheur est évaluée à l'exécution, pas à la mise en file. Delta simple sans `sessionCursor`. Mis en file avec `initialFetch` et `resetCursor` du même scope. |
| `subscribe`        | `(subOptions?: PbSubscribeOptions) => PbSubscriptionRef`                | Déclare le scope au superviseur de session (clé = `subId` interne, cible = topic préfixé + filtre résolu + query, handler = application du record). N'appelle plus le SDK. Synchrone, ne lève jamais ; `ref.established` résout `true` quand un lot contenant la déclaration est accepté, `false` en cas de rejet ou de retrait avant l'issue.                                                                                       |
| `ensureSubscribed` | `(subOptions?: PbSubscribeOptions) => PbSubscriptionRef \| null`        | Déclare un scope uniquement quand le triplet `topic + filtre résolu + query` n'est pas déjà enregistré ; retourne `null` sinon. C'est l'idempotence de scope côté store — aucun store ne lit les filtres du registre.                                                                                                                                                                                                                |
| `unsubscribe`      | `(subRefOrId: PbSubscriptionRef \| string) => Promise<void>`            | Fait taire un scope précis (handler + observateur d'issue, `active = false`) et retire son entrée côté app. La déclaration reste chez le superviseur pour la session ; `reset("logout"\|"identity")` la retire du transport.                                                                                                                                                                                                         |
| `unsubscribeAll`   | `() => Promise<void>`                                                   | Fait taire toutes les entrées côté app (`active = false` AVANT tout teardown, un événement déjà livré n'écrit plus dans Dexie). Les déclarations restent possédées par la session (voir `unsubscribe`).                                                                                                                                                                                                                              |
| `isRegistered`     | `() => boolean`                                                         | L'état _registered_ (ADR 0011 — superviseur unique) : une entrée côté app vit dans la map **et** sa déclaration de session existe encore. Les entrées dont la déclaration a été retirée par un reset de session sont élaguées (`isRegistered` faux), et le chemin de données suivant redéclare le scope. Une coupure réseau ne le rend jamais faux.                                                                                                    |
| `isLive`           | `() => boolean`                                                         | L'état _live_, dérivé du superviseur : transport connecté ET chacune des déclarations de cette collection `acked` ou `submitted`. Une soumission en vol est **en attente, pas morte** ; un rejet de protocole laisse la déclaration `unacked` (`isLive()` faux, erreur dans `lastError()`), et son rejeu appartient au superviseur.                                                                                                  |
| `lastError`        | `() => unknown`                                                         | Dernière erreur d'établissement (`null` après un succès). Un `403` (`isSameAuth`) est classé comme `RealtimeAuthMismatchError` (exportée) et signalé à l'orchestrateur, qui possède le reset d'identité borné puis la réconciliation.                                                                                                                                                                                                |

#### CRUD

| Méthode  | Signature                                                                         | Description                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create` | `(data: Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string }) => Promise<T>` | Crée un record sur PocketBase (id client préservé), puis le miroite vers Dexie.                                                                                                                                                                                                                                                                                                                                                        |
| `update` | `(id: string, data: Partial<T>, options?: { merge?: boolean }) => Promise<T>`     | Écriture optimiste dans Dexie (incrémente le `_rev` local, jamais envoyé), puis PocketBase. En cas d'échec, restaure Dexie dans l'état et la révision précédents. Les stratégies de merge s'appliquent côté écriture par défaut ; `{ merge: false }` les saute pour une écriture destructrice (retrait d'une entrée à clé). Absent du cache : rattache d'abord le record serveur ; `RecordNotFoundError` quand il est absent des deux. |
| `remove` | `(id: string) => Promise<void>`                                                   | Supprime définitivement dans Dexie et PocketBase. Rollback en cas d'échec. Un 404 du serveur est traité comme déjà supprimé (idempotent). Un 400 est classé best effort comme `RecordReferencedError` (le hook est la garde faisant foi, l'app possède le message).                                                                                                                                                                    |

#### Batch et upsert

| Méthode       | Signature                                                                                                         | Description                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `createBatch` | `() => CollectionBatch<T>`                                                                                        | Retourne un constructeur de batch chaînable pour cette collection (une transaction).        |
| `upsert`      | `(data: Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string }) => Promise<T>`                                 | Sucre : upsert en batch à une opération (update si l'id existe côté serveur, create sinon). |
| `bulkCreate`  | `(items: (Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string })[], options?: PbBulkOptions) => Promise<T[]>` | Raccourci : crée plusieurs records (id client préservé).                                    |
| `bulkUpdate`  | `(items: { id, data: Partial<T> }[], options?: PbBulkOptions) => Promise<T[]>`                                    | Raccourci : met à jour plusieurs records.                                                   |
| `bulkUpsert`  | `(items: (Omit<T, 'id' \| 'created' \| 'updated'> & { id?: string })[], options?: PbBulkOptions) => Promise<T[]>` | Raccourci : upsert plusieurs records.                                                       |
| `bulkDelete`  | `(ids: string[], options?: PbBulkOptions) => Promise<void>`                                                       | Raccourci : supprime plusieurs records.                                                     |

**Découpage bulk** — les opérations `bulk*` découpent leurs items en chunks de taille batch pour qu'aucune requête ne dépasse `PB_BATCH_MAX_REQUESTS` (50, valeur par défaut de `batch.maxRequests` sur PocketBase ; le client est délibérément conservateur et ne suit pas un réglage serveur plus permissif). `options.batchSize` force un découpage plus fin. Le rollback est **par chunk** : un chunk qui échoue restaure son propre miroir Dexie, mais les chunks déjà envoyés avant lui restent commités côté serveur et dans Dexie. Le premier chunk en échec lève l'erreur typée `PartialBatchError` : `committed` contient ce que les chunks précédents ont réellement écrit (records pour create/update/upsert, ids pour delete), `failedAt` est l'index du premier item du chunk en échec dans l'entrée, `cause` l'erreur PocketBase d'origine. Aucune compensation n'est tentée — les chunks commités ne sont pas re-supprimés. Un rejeu doit pré-filtrer les ids déjà présents **et acceptés par le prédicat de cible de l'intention** et n'envoyer que les manquants (`ProductsStore.createGroupPurchase`, `EventTodosStore.addTodos`) ; ne jamais renvoyer un chunk commité, et ne jamais l'upsert au rejeu — la ligne a pu changer entre-temps. Utiliser `createSyncBatch()` quand l'atomicité entre collections compte plus que la taille (il ne découpe jamais : il refuse au-delà de la limite).

`CollectionBatch<T>` — chaînable, se termine par `send(): Promise<{ records: T[] }>` :

```ts
interface CollectionBatch<T> {
  create(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): CollectionBatch<T>;
  upsert(
    data: Omit<T, "id" | "created" | "updated"> & { id?: string },
  ): CollectionBatch<T>;
  update(id: string, data: Partial<T>): CollectionBatch<T>;
  delete(id: string): CollectionBatch<T>;
  send(): Promise<BatchResult<T>>;
}
```

#### Lecture (PocketBase direct)

| Méthode | Signature                                               | Description                                           |
| ------- | ------------------------------------------------------- | ----------------------------------------------------- |
| `list`  | `(params?: PbListOptions) => Promise<PaginatedList<T>>` | Requête paginée directement vers PocketBase.          |
| `view`  | `(id: string, params?: PbFetchOptions) => Promise<T>`   | Fetch d'un seul record directement depuis PocketBase. |

#### Utilitaires

| Méthode          | Signature                              | Description                                                                                                                                                                                                                                     |
| ---------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getTable`       | `() => Table<T>`                       | Retourne la table Dexie sous-jacente pour des requêtes directes.                                                                                                                                                                                |
| `reportPassOutcome` | `(outcome: PassOutcome) => void`    | Transmet une issue à l'observateur de la collection. C'est par ce seam que `reconcileIntent` remonte un abandon : aucun appelant ne porte son propre observateur d'intention.                                                                   |
| `collectionName` | getter                                 | Retourne le nom de la collection PocketBase.                                                                                                                                                                                                    |
| `clearLocal`     | `() => Promise<void>`                  | Vide la table Dexie + les curseurs `syncMeta` de cette collection (logout / identité). Arme un mandat neuf de façon synchrone avant de toucher Dexie : un fetch, une livraison realtime ou une confirmation commencés avant la purge n'écrivent rien. |
| `resetCursor`    | `(scopeKey?: string) => Promise<void>` | Supprime le curseur delta de ce scope sans toucher aux lignes locales ; le fetch suivant repart de l'époque. Mis en file avec les fetchs de ce scope, donc une passe en vol ne peut pas l'écraser.                                              |

---

### `createSyncBatch(pb: PocketBase, options: PbSyncBatchOptions)`

Une transaction atomique sur plusieurs collections. Chaque opération mise en file est envoyée par un seul `pb.createBatch()` ; si le serveur rejette une sous-requête, tout le batch est annulé — côté serveur et localement. `options.onPassOutcome` est obligatoire : un lot abandonné remonte `abandoned`, jamais une valeur par défaut.

```ts
const batch = createSyncBatch(pb, {
  onPassOutcome: (outcome) => store.recordOutcome(outcome),
});
batch.collection("materiel_loan").create({ ...loan, id: loanId });
batch.collection("event_materiel").create({ ...projection, loanId });
const { records } = await batch.send();
```

- `collection(name)` retourne un constructeur chaînable : `create`, `upsert`, `update(id, data)`, `delete(id)`. Les opérations gardent leur ordre d'appel.
- Les miroirs locaux sont écrits de façon optimiste avant l'appel, collection par collection. En cas d'échec, chaque collection restaure ses snapshots et supprime les lignes créées par un upsert optimiste — aucune ligne orpheline nulle part. La seule collection sans miroir Dexie est `notifications` : ses jambes batch sont server-only.
- Les charges utiles sont dépouillées de `id`/`created`/`updated` (create et upsert conservent un id client) et du `_rev` local, exactement comme le batch mono-collection.
- Au-delà de `PB_BATCH_MAX_REQUESTS` (50) opérations, `send()` lève `SyncBatchLimitError` avant toute écriture — jamais de découpage silencieux.
- `send()` retourne `{ records }` : les corps serveur dans l'ordre des opérations, les jambes delete omises.

---

### `mergeByKey<T>(key: string)`

Fabrique qui crée une stratégie de merge pour les champs tableau. Fusionne les tableaux local et distant par une clé unique, en préférant les valeurs locales en cas de conflit.

```ts
// Exemple : fusionner les lignes materiels d'un emprunt par leur clé
mergeStrategies: {
  materiels: mergeByKey<MaterielLine>("materielId");
}
```

Le merge est **write-side** : il ne tourne que dans `update()`, au moment du push — `getOne` du record serveur, union par clé, push. Il annule l'effet d'un cache local périmé (une écriture tierce commitée mais pas encore livrée par SSE survit) et laisse ouverte la seule course getOne→push. Les upserts entrants (delta, SSE) écrivent le champ en bloc : aucune fusion côté réception.

Une union par clé ne sait pas exprimer un retrait : toute écriture destructrice d'un champ stratégique passe `update(id, data, { merge: false })`.

---

### `useLiveQuery<T>(querier, deps?)`

Wrapper réactif Svelte 5. Doit être appelé depuis un bloc `<script>` de composant (requiert un contexte `$effect`).

```ts
const query = useLiveQuery(
  () => db.products.get(productId),
  () => [productId], // deps réactives optionnelles
);

// query.current  — dernière valeur
// query.isLoading — booléen
// query.error    — any
```

---

### Options de requête

Tous les fetchs acceptent `PbFetchOptions` :

```ts
interface PbFetchOptions<T extends PbDoc = PbDoc> {
  filter?: string | [template: string, vars: Record<string, unknown>];
  epochFilter?: string | [template: string, vars: Record<string, unknown>];
  // appliqué UNIQUEMENT quand le curseur delta est absent (borne la population initiale)
  scopeKey?: string; // scope le curseur delta de syncMeta (collection:scope) —
  // requis dès que `filter` scope le fetch (par ex. par event)
  reconcileFilter?: (row: T) => boolean;
  // lignes éligibles à la purge par diff — un fetch borné déclare la
  // même borne que son epochFilter (ADR 0008 — périmètre de purge), donc les lignes hors fenêtre survivent
  expand?: string; // par ex. 'author,team'
  fields?: string; // par ex. 'id,title,updated'
  query?: Record<string, string>; // paramètres de requête bruts
}

interface PbSubscribeOptions extends PbFetchOptions {
  record?: string; // id de record précis, ou omettre pour '*'
}

interface PbListOptions extends PbFetchOptions {
  sort?: string;
  page?: number;
  perPage?: number;
}
```

> **Les filtres de souscription sont CÔTÉ SERVEUR (ADR 0007 — filtrage serveur des souscriptions event-scoped)** : `filter` est envoyé à PocketBase, qui ne livre que les records correspondants — évalué contre l'auth figée de la souscription, pas dans le handler client. Un store event-scoped passe le MÊME prédicat que son fetch (`['eventId = {:eventId}', { eventId }]`) ; une garde côté client recevrait quand même le trafic de tous les événements et dupliquerait la règle par store. Au changement d'événement : `unsubscribeAll()` AVANT le nouveau `subscribe({ filter })`, pour que l'ancien filtre n'écrive jamais entre les deux. L'identité d'enregistrement est le triplet `topic + filtre résolu + query` (`ensureSubscribed`), donc un store se ré-arme de façon idempotente. `scopeKey`, `epochFilter` et `reconcileFilter` sont réservés au fetch (scope de curseur, borne de fenêtre initiale, périmètre de réconciliation) et sont ignorés par `subscribe`.

> **Nommage SSE (mesuré sur PB 0.37.5, non re-mesuré sur 0.41.1, cf. `scripts_dev/probe-t05-teamdocs-sse.ts`)** : l'événement SSE porte le nom du MOTIF SOUSCRIT (`teamdocs/*` ou `teamdocs/<id>`), pas du topic concret du record — un client écrit à la main doit matcher sur sa propre chaîne de souscription et sur `record.id` dans la charge utile. La livraison suit la viewRule par record (livraison inter-utilisateurs sondée par `scripts_dev/probe-t05-teamdocs-sse.ts`).
>
> **Chronologie de la règle de livraison (mesurée sur PB 0.37.5, non re-mesurée sur 0.41.1, sonde T06)** : pour une action `update`, la viewRule est évaluée sur l'état du record APRÈS update — une écriture qui ACCORDE une visibilité à un utilisateur (par ex. l'ajouter à `events.guestUsers`) livre cet update même à cet utilisateur en temps réel. Les abonnés voient donc un record apparaître sans refetch dès qu'une clause de règle commence à les couvrir (sondé par `scripts_dev/probe-t06-rsvp-visibility.ts`, mode `--fixed`).

---

## Usage dans le projet

### 1. Mise en place du store — le pattern en 3 phases

Les stores possèdent chacun une collection de sync et la pilotent en trois phases. La déclaration realtime est créée par le chemin de DONNÉES (`loadCache` ou le scope de page), jamais par une capacité `setupRealtime` séparée :

```ts
await store.loadCache(); // Dexie → SvelteMap via bridgeToMap liveQuery + déclaration realtime
await store.syncInitial(); // PocketBase → Dexie — full de session (sessionCursor)
// resync : store.syncRevalidate() — les déclarations restent au superviseur
```

Chaque store déclare aussi ses capacités de sync UNE fois au registre, dans son constructeur, en enveloppant ces méthodes existantes (`syncRegistry.register(...)` — voir « Registre de sync » ci-dessus). Les tests d'architecture échouent sur une nouvelle `createSyncCollection` sans participant enregistré, donc un store non enregistré ne peut pas passer entre les mailles.

Le logout délègue au chemin d'identité du cache (`purgeLocal()` / `clearLocal()`) — voir « Invariant d'identité du cache » ci-dessus.

Au login, `GlobalState.refreshAuthAfterLogin()` scinde les phases en deux : la purge d'identité + `loadCache` sont le **point de coupe navigation** (la promesse résout là, donc la redirection n'affiche jamais le cache d'une autre identité), tandis que `syncInitial` / `setupRealtime` continuent derrière la navigation. L'issue réseau est exposée par `globalState.hydration` (`false` = sync incomplète, session conservée en mode hors ligne).

Les appels de store sont SÉRIALISÉS par la lib, jamais joints (ADR 0008 — file sérialisée) : chaque `initialFetch`, `revalidate` et `resetCursor` d'une même collection + scope passe dans une file FIFO, et chaque appelant attend sa propre passe. Un `syncInitial()` émis pendant qu'une revalidation est en vol met donc une passe complète en file derrière elle au lieu de partager le delta en vol — `forceFull` n'est jamais absorbé. `syncReady` doit valoir pour l'appel du store lui-même, pas pour la passe d'un autre appelant (`event-scoped-store-join.test.ts` épingle l'ordre des deux passes).

### 2. CRUD via la collection

Les composants n'appellent jamais PocketBase directement. Les stores passent par la collection de sync :

```ts
// Création (id client optionnel — seam keepId)
const product = await productsCollection.create({ eventId, productName, ... });

// Update optimiste avec rollback
await productsCollection.update(id, { who: [...] });

// Suppression
await productsCollection.remove(id);
```

### 3. Batch et upsert

```ts
// Chaîner plusieurs opérations en une seule requête atomique
const batch = productsCollection.createBatch();
for (const p of items) batch.update(p.id, { status: "archived" });
const { records } = await batch.send();

// Create-or-update décidé côté serveur (l'id existe → update, sinon create)
const record = await productsCollection.upsert(data);
const many = await productsCollection.bulkUpsert(items);
```

### 4. Lectures réactives des composants

Les composants lisent Dexie — via `bridgeToMap()` (adossé à SvelteMap) ou `useLiveQuery` — jamais directement depuis PocketBase.

`bridgeToMap` accepte une clé `version` optionnelle : `TeamsStore` l'étend aux
`id:name` des membres expandus, parce que `expand.members` change sans bump
d'`updated`. Le défaut `(updated, _rev)` reste en place pour les autres stores.
Un renommage d'utilisateur reste visible seulement jusqu'au prochain fetch
`teams` — aucun SSE ne le signale.

---

## Schéma de base de données (`aw-db.ts`)

`EnkaPB` — une table par collection PocketBase synchronisée (clé primaire `id`, index `updated` pour le curseur delta) plus des tables locales :

```ts
// Collections synchronisées (pb-sync)
(events,
  products,
  purchases,
  recipes,
  materiels,
  materielLoans,
  eventMateriels,
  teamdocs,
  locks,
  eventTodos,
  shareLinks,
  teams, // record brut + expand.members (champ de cache)
  ingredients,
  categories);

// Local uniquement
(recipeData, catalog); // données statiques Hugo
productNeeds; // besoins calculés (event.meals → recipes → ingredients)
joinLinks; // cache des liens d'invitation
syncMeta; // curseurs delta — clé `${collection}:${scopeKey}`
ingredientNutrition: "ref, updated"; // clé `ref`
ingredientPrices: "[ref+quality], ref, quality, updated"; // clé `[ref+quality]`
```

`ingredientNutrition` et `ingredientPrices` (ajoutées en `version(13)`) sont des
caches publics de référence : clé `ref` et index `updated` pour la première, clé
`[ref+quality]` et index `ref`, `quality`, `updated` pour la seconde. Elles ne
participent pas au registre de sync et ne sont **jamais purgées par
`purgeIdentity()`** — aucun participant ne déclare `purgeLocal` pour elles,
comme pour `catalog`. Le raisonnement de ce cache (champs fetchés, lecture
cache-first, cycle de vie) est dans `docs/ingredient-nutrition.md` et
`docs/ingredient-prices.md` **à la racine du dépôt**.

Le nom de la base est celui de l'ère PocketBase (`EnkaPB`) : la base Appwrite
(`EnkaDB`, clé `$id`, ids Appwrite, curseurs d'une autre ère) ne doit jamais
survivre à la bascule. `cleanupLegacyCaches()` supprime `EnkaDB` par nom exact
au boot — l'invalidation est une étape de cutover assumée, pas un effet de bord
du changement de clé primaire Dexie.

Les proxies `$state` de Svelte 5 sont déréférencés à la frontière d'écriture de pb-sync (`toPlain()` dans `pb-collection.ts`) — le `structuredClone` d'IndexedDB ne sait pas cloner les proxies.

---

## Gestion des erreurs

- **Rollback CRUD** : `update()` et `remove()` prennent un snapshot du record local avant l'envoi à PocketBase. En cas d'échec, le snapshot est restauré.
- **Rollback de batch** : `createBatch().send()` prend un snapshot de tous les records affectés avant la phase optimiste. En cas d'échec, les snapshots sont restaurés et les lignes qu'un _nouvel_ upsert a créées localement sont supprimées — aucune ligne orpheline ne survit.
- **Erreurs typées** : `RecordWriteDeniedError` (404 au push d'un `update` + re-fetch lisible — perte d'accès en écriture, copie locale conservée, canal silencieux (ADR 0009 — canal par information)), `RecordDeletedError` (404 au push + re-fetch 404 — supprimé définitivement côté serveur), `RecordNotFoundError` (record absent du cache ET du serveur — l'appelant peut upsert ou remonter l'erreur) et `PartialBatchError` (un chunk `bulk*` a échoué après le commit de chunks précédents — `committed`, `failedAt`, `cause`), toutes exportées par le barrel.
- **Erreurs d'écriture métier (best effort)** : `create`, `update` et `remove` classent un rejet à partir de l'opération, du statut HTTP et de la forme de l'erreur de champ — jamais du texte du message : `403` → `RecordForbiddenError`, `409` ou un champ `validation_not_unique` → `RecordConflictError`, `400` sur `remove` → `RecordReferencedError`, les autres `400` → `RecordValidationError`. Les erreurs typées conservent `status`, `response` et `cause`, donc les mappings existants par code de champ fonctionnent toujours. Un échec de batch reste brut (`PartialBatchError.cause`). Le hook serveur reste la garantie faisant foi (voir `materiel-delete-guard.pb.js`) ; l'app possède le message utilisateur.
- **Échecs de désabonnement** : avalés dans `unsubscribeAll()` (non bloquant) — le teardown n'empêche jamais les transitions d'identité.
