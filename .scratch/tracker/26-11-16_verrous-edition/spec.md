# Bail d'édition — primitive partagée pour les verrous `locks`

Statut : spec ouverte (vérification adversariale faite le 16-11 sur `0fcfabf3`).
Tickets : `issues/01` … `issues/05`.

## 1. Problème

Le verrou d'édition est un record `locks` par ressource (`id = resourceId`), TTL
7 min, acquis/rafraîchi par le client, observé en SSE, libéré en réécrivant
`userId` à vide (`svelte-app/src/lib/services/pb-locks.ts:55-202`). Quatre pages
réimplémentent le même cycle de vie à la main :

| Page | Ressource |
| --- | --- |
| `routes/RecipeEditPage.svelte` | `recipe_<uuid>` |
| `routes/EditDocumentPage.svelte` | `doc_<id>` |
| `routes/EventDocumentEditPage.svelte` | `doc_<id>` |
| `routes/EventEditPage.svelte` | `event_<id>` |

Le défaut de fond est la confusion de **deux durées de vie** :

```mermaid
flowchart LR
  subgraph Page[Vie de la page]
    O[Observation<br/>getLock + SSE]
  end
  subgraph Session[Session d'édition]
    I[idle] -->|begin| A[acquisition]
    A -->|succès| H[tenu]
    A -->|refus| R[autre / erreur]
    H -->|end| I
  end
  O -. nourrit .-> H
```

Tant que l'observation et la propriété partagent les mêmes variables, toute
complétion asynchrone d'une session terminée peut muter la session suivante ou
un composant détruit. Ce n'est pas un bug isolé : c'est une classe de courses.

### Symptôme de référence (recette)

`save()` → `releaseLock()` → SSE « verrou libre » → l'effet d'acquisition
rejoue car `activeLock` redevient `null` et la page est encore montée : le
verrou est repris après la sauvegarde, alors que l'utilisateur quitte. `0fcfabf3`
a corrigé la recette localement par un latch `lockReleased` définitif pour le
montage (`RecipeEditPage.svelte:99-106`, `:474-492`) ; ce latch n'est pas un
contrat général et les pages document ne l'ont pas.

Deux 404 normaux ne sont pas des bugs : `GET locks/<id>` sans record, et le
release d'un non-détenteur (la règle `update` répond 404). Un release réussi
laisse le record avec `userId=""` et `expiresAt=1970` — il ne le supprime pas
(`docs/pocketbase_collections.md` § Règles par famille, `locks`).

## 2. Décision

Extraire une primitive `createEditLock` qui possède **l'observation** (vie de la
page) et **le bail** (une session d'édition), puis migrer les quatre pages. Le
transport reste `services/pb-locks.ts` ; les règles serveur et les autorisations
restent inchangées. Les pages décident **quand** ouvrir/fermer une session et
**ce qu'elles affichent** quand le verrou est pris.

Politique unifiée : une page n'écrit que pendant un bail vivant sur la
ressource, ou si la ressource est déclarée mono-éditeur (`enabled=false`). Aucun
chemin d'écriture ne contourne le bail ; un échec d'acquisition ou de libération
laisse la page en lecture seule avec une reprise explicite.

## 3. Vérification adversariale (résultats)

Fichiers : `routes/__tests__/RecipeEditPage.lock-lifecycle.test.ts`,
`routes/__tests__/EditDocumentPage.lock-lifecycle.test.ts`,
`routes/__tests__/EventDocumentEditPage.lock-lifecycle.test.ts`.
Le harnais `harness/locks-control.ts` mocke `locksService` avec des promesses
différées et capture les callbacks SSE ; les sections de formulaire hors contrat
sont remplacées par des stubs (`stubs/`).

### 3.1 Les cinq gardes de la recette

| Garde | Test (ligne) | HEAD | Preuve parent `d6b57e82` |
| --- | --- | --- | --- |
| G1 latch avant `await` | `G1 — save → release → SSE libre` (`:251`) | vert | **rouge** : 2 acquisitions au lieu d'une |
| G2 destruction prioritaire | `G3`/`G4` (`:278`, `:307`) | vert | n/a |
| G3 acquisition en vol rendue | `G3 — acquisition différée puis démontage` (`:278`) | vert | n/a |
| G4 souscription tardive annulée | `G4 — souscription différée puis démontage` (`:307`) | vert | n/a |
| G5 un seul heartbeat | `G5 — retryAcquisition` (`:347`) | vert | n/a |

La preuve parent a été faite dans un worktree jetable sur `0fcfabf3^`
(`d6b57e82`) : le même test échoue avec
`AssertionError: expected "vi.fn()" to be called 1 times, but got 2 times`
(log `/tmp/agents/tests-lock-parent-G1.log`). Les gardes G2–G5 n'ont pas été
rejouées sur le parent : elles sont vertes sur HEAD et la revue de `0fcfabf3`
montre qu'elles y ont été ajoutées.

### 3.2 Questions adverses

| # | Question | Verdict | Test |
| --- | --- | --- | --- |
| 1 | save → release → SSE libre → aucune ré-acquisition | **confirmé** (vert HEAD, rouge parent) | `RecipeEditPage.lock-lifecycle.test.ts:254` |
| 2 | release en échec : le latch tient, pas de reprise auto | **confirmé** | `:485` |
| 3 | SSE d'autrui après release | décision : l'observation reste la vérité de la ressource, le bail reste fermé ; aucune reprise. Non testé séparément (le cas « libre » couvre la reprise) | — |
| 4 | `retryAcquisition` : pas de double souscription/heartbeat | **confirmé** | `:347` |
| 5 | `getLock` initial tardif après release | **confirmé** : l'état d'autrui n'est pas posé, la souscription tardive est annulée | `:452` |
| 6 | double release save + destroy | **confirmé** : un seul appel | `:331` |
| 7 | suppression : release si `isLockedByMe` | non testé (coût du flux de suppression) ; lecture conforme `RecipeEditPage.svelte:610-644` | — |
| 8 | `save()` sans bail | **non falsifiable via l'UI rendue** : les boutons sont désactivés par `canEdit`, aucun raccourci clavier. Le contrat l'exige désormais au niveau du jeton d'écriture | — |
| 9 | échec technique d'acquisition → gate « unresolved » | **contredit** : la page re-tente en boucle (10 tentatives en 10 ticks) et le gate n'est pas stable. `RecipeEditPage.lock-lifecycle.test.ts:409` est **rouge** | rouge |
| 10 | acquisitions concurrentes | non testé au niveau page ; à faire sur la primitive (P8) | — |

**Contre-exemple Q9 (à corriger avant T4).** L'effet d'acquisition
(`RecipeEditPage.svelte:274-286`) appelle `acquireLock()`, dont le garde lit
`isAcquiringLock` (`:407-416`) : l'effet dépend donc de cet état. Sur échec,
`finally` remet `isAcquiringLock` à `false`, l'effet rejoue, et ainsi de suite.
En production, chaque tentative attend le réseau ; en test avec un rejet
immédiat, la boucle affame la boucle d'événements. Conséquence : pas de gate
stable, pas de bouton « Réessayer », et martèlement du serveur tant que la panne
dure. La primitive encode l'inverse (état `error`, aucune reprise automatique,
P6) ; la correction de la page reste le premier critère d'acceptation de T4.

### 3.3 Courses des pages document

| Page | Course | Verdict | Test |
| --- | --- | --- | --- |
| `EditDocumentPage` | acquisition différée → démontage → résolution : verrou acquis après destroy, heartbeat orphelin, pas de release | **reproduit**, rouge | `EditDocumentPage.lock-lifecycle.test.ts:149` |
| `EditDocumentPage` | souscription différée → démontage : `unsubscribe` jamais appelé | **reproduit**, rouge | `:174` |
| `EditDocumentPage` | échec d'acquisition : Ctrl+S écrit sans bail | **reproduit**, rouge | `:200` |
| `EventDocumentEditPage` | acquisition différée → démontage : heartbeat d'autosave orphelin, verrou non libéré | **reproduit**, rouge ; l'écriture de contenu n'est pas observée dans ce montage (seul le heartbeat est prouvé), mais l'écriture après décision l'est par la course suivante | `EventDocumentEditPage.lock-lifecycle.test.ts:172` |
| `EventDocumentEditPage` | autosave en vol (heartbeat) → « quitter sans sauvegarder » → l'écriture aboutit | **reproduit**, rouge | `:213` |

Le constat « autosave orpheline écrit après le départ » du dossier initial est
donc **partiellement contredit** pour le seul chemin « démontage » : c'est le
heartbeat qui survit et maintient le verrou, pas l'écriture (dans ce montage).
L'écriture après décision est bien reproduite par la course « heartbeat en vol
+ release ». Les reds sont l'acceptation de T2 ; ne pas les supprimer avant la
migration.

### 3.4 Non couvert par cette passe

`EventEditPage` (T3) n'a pas de test de course : les constats de son dossier
(A→B périmé, acquisition pendant navigation, autosave après takeover, release
non atomique) restent des lectures à épingler en T3. La suppression de recette,
les acquisitions concurrentes et `save()` hors UI sont délégués aux tests
unitaires de la primitive (P2, P8) et à T4.

## 4. Matrice de politique

| Page | Entrée en session | Rendu si verrou d'autrui | Autorisation | Fin de session |
| --- | --- | --- | --- | --- |
| Recette | auto à l'ouverture, **une fois par montage** ; reprise explicite | gate bloquant | `canEditRecipe` + `allowWrite` | save, delete, sortie sans sauvegarde, démontage |
| Doc équipe | `?mode=edit` | preview + bandeau | appartenance équipe (`allowWrite`) | save, sortie sans sauvegarde, preview sans dirty, démontage |
| Doc event | `?mode=edit` + RSVP | preview + bandeau | `canUserEditEvent` + `allowWrite` | idem doc équipe ; **l'autosave ne termine pas** |
| Événement | première mutation (`startEditing`) | édition inline désactivée + toast | participation + `allowWrite` | save manuel, annulation, sortie, changement d'id, démontage ; **l'autosave ne termine pas** |

Différences **justifiées** (conservées) : point d'entrée (produit), rendu quand
le verrou est pris (la recette n'a pas de lecture utile ; les documents gardent
la lecture ; l'événement reste consultable), composition de l'autorisation, et
smart lock recette (seul cas où les éditeurs potentiels sont énumérables).

Différences **accidentelles** (supprimées) :

- heartbeat couplé à l'autosave (doc event) vs séparé : le bail possède le
  heartbeat, l'autosave le contenu ;
- `canEdit` qui ignore la propriété (documents) : toute écriture exige le bail ;
- autosave qui termine la session (événement) vs la maintient (doc event) :
  même politique, l'autosave persiste et la session continue ;
- release après save immédiat vs via `mode=preview` : une sauvegarde réussie
  termine la session, la page navigue ou repasse en lecture ;
- A→B par effet de cycle de vie vs wrapper `{#key}` : wrapper pour les quatre
  pages (T3 ajoute `EventEditRoute.svelte`) ;
- échec d'acquisition : gate (recette) vs éditable (documents) : fail-closed
  partout, état d'erreur + reprise explicite.

## 5. Design de la primitive

Module neuf : `svelte-app/src/lib/locks/edit-lock.svelte.ts` (runes, sans
`$effect` interne ; les horloges sont des `setInterval` possédés et nettoyés).

```ts
// Signatures exactes — transmises telles quelles aux tickets 02–04.
export type LockObservationState = "unknown" | "free" | "mine" | "other";
export type LeaseState = "idle" | "acquiring" | "held" | "other" | "error";

export interface LockObservation {
  readonly state: LockObservationState;
  readonly lock: Lock | null;
  readonly holderName: string | null;
}

export interface LeaseRef {
  readonly state: LeaseState;
  readonly held: boolean; // state === "held"
  readonly acquiring: boolean; // state === "acquiring"
  readonly error: unknown; // dernière erreur technique (state === "error")
}

export interface EditLockOptions {
  /** Fixe pour un montage : le wrapper {#key} gère A→B. */
  resourceId: string;
  userId: () => string | null;
  userName: () => string;
  /** false = ressource mono-éditeur (smart lock) : tenu sans réseau. */
  enabled?: () => boolean;
}

export interface EditLock {
  readonly observation: LockObservation;
  readonly lease: LeaseRef;
  begin(): Promise<boolean>;
  end(): Promise<ReleaseOutcome>;
  destroy(): void;
  /** Heartbeat manuel (visibilité d'onglet) ; no-op hors bail réseau. */
  refresh(): Promise<void>;
  /** Jeton d'écriture : null hors bail. À capturer avant toute écriture. */
  token(): symbol | null;
  holds(token: symbol): boolean;
}

export const LOCK_HEARTBEAT_MS = 240_000;

export function createEditLock(options: EditLockOptions): EditLock;
```

`ReleaseOutcome` (contrat de service, T1) :

```ts
export type ReleaseOutcome =
  | { ok: true; freed: boolean } // freed=false : déjà libre ou non-détenteur
  | { ok: false; reason: "network" | "denied" | "unknown" };

releaseLock(resourceId: string, userId: string): Promise<ReleaseOutcome>;
```

### 5.1 Invariants du bail

1. `begin()` est idempotent : tenu → `true` ; acquisition en vol → la même
   promesse (un seul `acquireLock` réseau) ; détruit → `false`.
2. `begin()` après `end()` crée une **nouvelle** session (génération
   incrémentée) ; ce n'est pas un latch définitif pour le montage.
3. **Toutes les mutations réseau du verrou passent par une file sérialisée par
   instance** (`acquire` de `begin`, `refresh`, `release`), et la génération est
   vérifiée à l'exécution de chaque opération. La file garantit qu'un release
   d'`end()` s'exécute après un refresh déjà en vol, qu'un `begin()` suivant
   attend le release de la session close, et qu'une acquisition périmée ne
   libère jamais le verrou d'une session plus récente. Sans elle, un heartbeat
   en vol peut ré-acquérir après le release, et un `begin()` immédiat peut voir
   son verrou libéré par l'acquisition périmée.
4. Toute complétion asynchrone (acquisition, refresh, souscription) capture la
   génération et `destroyed` avant l'`await`, et vérifie les deux après. Une
   acquisition devenue obsolète qui a obtenu le verrou le **rend** (release
   best-effort dans la même opération sérialisée) sans heartbeat.
5. `end()` ferme localement **avant** le réseau : `state=idle`, jeton invalidé,
   heartbeat arrêté. Un release lent ne laisse pas la page « tenue ». Le
   résultat (`ReleaseOutcome`) est rendu à l'appelant ; aucune reprise auto.
6. `destroy()` est terminal et synchrone : `destroyed=true`, génération
   incrémentée, heartbeat arrêté, désinscription (ou annulation si elle est en
   vol), release enfilé sans être attendu.
7. Un seul heartbeat par session ; `end()`/`destroy()`/takeover l'arrêtent. Une
   erreur de heartbeat ne ferme pas le bail (le TTL est le filet) ; un refresh
   qui rend le verrou d'autrui passe `lease.state="other"`, invalide le jeton,
   arrête le heartbeat, sans voler le verrou.
8. `enabled=false` : `begin()` rend `held` sans réseau (`freed` n'est jamais
   demandé) ; `end()` est un no-op réseau ; `refresh()` est un no-op. Si
   `userId()` rend `null`, `begin()` rend `false` sans réseau et
   `refresh()`/`end()` ne font aucun appel.
9. Le bail ne lit ni n'écrit `statusBarStore`, ne produit aucun toast, ne
   connaît pas le routing. L'observation porte l'état et le nom ; l'UI décide du
   message.
10. `token()` n'est non-null qu'en `held` et non détruit ; `holds(token)` devient
    faux dès `end()`, `destroy()` ou takeover. Les pages capturent le jeton avant
    une écriture et le revérifient après tout `await` qui précède l'écriture.
11. `resourceId` est fixe. Un changement d'id impose un remontage (`{#key}`) :
    le bail n'est pas réactif à la ressource.

### 5.2 Observation

- Démarre à la création (`getLock` puis `subscribeToLock`), vit jusqu'à
  `destroy()`. Une souscription obtenue après `destroy()` est annulée une fois.
- États : `unknown` (lecture initiale non résolue), `free` (null), `mine`,
  `other`. Le nom du détenteur est conservé jusqu'au prochain état (`holderName`).
- Le bail est nourri par l'observation : si `held` et l'observation passe à
  `other`, le bail passe `other` et le jeton meurt. Si `held` et l'observation
  passe à `free` sans que ce soit notre `end()`, le bail passe `error`
  (fail-closed) ; aucune reprise auto.
- L'observation continue après `end()` (la page peut afficher l'état réel) ;
  elle ne décide jamais d'acquérir.

### 5.3 Erreur d'acquisition

En cas de rejet technique, une seule réconciliation `getLock` : verrou à nous
→ `held` + heartbeat ; verrou d'autrui → `other` ; sinon → `error`. Aucune
nouvelle acquisition automatique. `begin()` explicite peut réessayer.

### 5.4 Smart lock et changement d'`enabled`

`enabled()` est lu à chaque `begin()` ; un changement en cours de session ne
convertit pas rétroactivement un bail. Si la page lie la recette à un event
(`enabled` false → true) alors qu'elle tient un smart lock, elle doit
`end()` puis `begin()` pour acquérir un vrai verrou. Si `enabled` passe true →
false pendant un bail réseau, le bail reste tenu jusqu'à la fin de session
(sûr).

### 5.5 Contrat de service

`releaseLock` ne lève plus : 404 → `{ok:true, freed:false}` (déjà libre ou
non-détenteur ; pas de retry) ; succès → `{ok:true, freed:true}` ; réseau/5xx →
`{ok:false, reason:"network"}` ; 401/403 → `{ok:false, reason:"denied"}` ;
autres → `{ok:false, reason:"unknown"}`. Le log « déjà libéré » passe en
niveau debug. `getLock`/`acquireLock` gardent leur contrat (404 → null / Lock
ou throw).

## 6. Politiques de page après migration

- **Recette** : auto-begin une seule fois par montage (`autoBeginConsumed`),
  jamais relancé par un SSE libre ; `hasBeenGated` reste une politique de page
  (après avoir vu autrui, seule l'action explicite relance). Gate bloquant.
  `save`, delete, sortie sans sauvegarde passent par le jeton puis `end()`.
  Après lien/délien d'event, réévaluer le smart lock (5.4).
- **Doc équipe / doc event** : `?mode=edit` → `begin()` ; preview → `end()` si
  non dirty ; toute écriture (save, Ctrl+S, autosave) exige le jeton ; l'échec
  d'acquisition force la lecture seule avec une reprise explicite ; l'autosave
  n'est pas un heartbeat et ne termine pas la session.
- **Événement** : `startEditing` → `begin()` ; autosave avec jeton, ne termine
  pas la session ; save/cancel/leave → `end()` ; wrapper `{#key}` sur l'id ;
  les handlers morts `handleLeaveWithoutSave`/`handleSaveAndLeave`
  (`EventEditPage.svelte:488-507`, non référencés) sont supprimés ou branchés.

## 7. Exemples d'acceptation

Les tests de la primitive sont unitaires (`lib/locks/__tests__/`) ; ceux des
pages sont des tests composants (ADR 0004).

| # | Given / When / Then | Couverture |
| --- | --- | --- |
| P1 | acquisition différée, `destroy()` avant résolution → release si acquis, aucun heartbeat, aucune mutation après destroy | T1 + `RecipeEditPage:281` |
| P2 | acquisition différée, `end()` avant résolution → release si acquis, état `idle`, `begin()` suivant réussit et attend le release de la session close | T1 |
| P2b | `end()` pendant une acquisition puis `begin()` immédiat → l'ancienne acquisition est rendue avant la nouvelle ; le release périmé ne libère jamais le verrou de la nouvelle session | T1 |
| P3 | `subscribeToLock` différé, `destroy()` avant résolution → `unsubscribe` appelé une fois | T1 + `RecipeEditPage:310`, `EditDocumentPage:174` |
| P4 | SSE « libre » après `end()` → observation `free`, bail ne re-acquiert pas | T4 + `RecipeEditPage:254` |
| P5 | SSE « autre » pendant la session → `lease=other`, écritures refusées, pas de vol | T1 |
| P6 | échec réseau d'acquisition → `lease=error`, aucune écriture, `begin()` peut réessayer, **pas de boucle** | T1 + T4 (`RecipeEditPage:409`) |
| P7 | release en échec → session close localement, pas de reprise, lecture seule, TTL en filet | T4 + `RecipeEditPage:490` |
| P8 | deux `begin()` concurrents → un seul `acquireLock` | T1 |
| P9 | timers +4 min → un refresh ; `end()` → plus aucun | T1 + `RecipeEditPage:350` |
| P9b | refresh en vol puis `end()` → le release s'exécute après le refresh, état final libre, aucune ré-acquisition | T1 |
| P10 | `enabled=false` → aucun appel réseau, `held`, `end()` no-op | T1 |
| P11 | recette : save → release → SSE libre → aucune ré-acquisition | `RecipeEditPage:254` |
| P12 | doc équipe : preview sans verrou ; edit → acquisition ; échec → formulaire non éditable ; Ctrl+S n'écrit pas | `EditDocumentPage:149`, `:174`, `:200` |
| P13 | doc event : quitter sans sauvegarder pendant un autosave en vol → aucune écriture après la décision | `EventDocumentEditPage:213` |
| P14 | événement : autre détenteur → l'autosave n'écrit pas ; release en cours → pas d'état « encore tenu » | T3 |
| P15 | événement : A→B → bail de A libéré, aucune souscription ni heartbeat de A ne survit | T3 |

## 8. Hors périmètre

- TTL 7 min, heartbeat 4 min, collection `locks`, règles serveur.
- Déplacer l'autorisation (auteur, `permissionWrite`, RSVP, équipe) dans le
  bail : elle reste une composition de page.
- Les écritures hors formulaire (putaside recette → event, `ResourceLockedError`,
  `docs/ui-conventions.md:190-195`) : politique distincte, non migrée.
- Ajouter des verrous aux todos, au matériel, aux prêts.
- File d'écriture hors ligne et suppression de compte.
- Un store global des verrous : une souscription par ressource reste le pattern ;
  l'exemption `locks` de `db-sync/__tests__/architecture.test.ts:245-250` reste
  ancrée dans `pb-locks.ts` (la primitive consomme le service, pas le SDK).
- `recipes.lockedBy` (vestige d'affichage) et `events.status="locked"` (legacy
  sans rapport).

## 9. Décisions ouvertes et recommandations

| Question | Recommandation |
| --- | --- |
| L'auto-begin recette repart-il sur un SSE libre ? | non : une fois par montage ; la reprise est le bouton du gate. C'est une politique de page, pas un invariant du bail. |
| L'autosave termine-t-il la session ? | non : l'autosave persiste, le bail continue ; un timeout d'inactivité éventuel se mesure sur l'activité utilisateur, pas sur l'intervalle. |
| Échec d'acquisition : gate ou formulaire grisé ? | lecture seule + reprise explicite ; recette : gate bloquant, documents/événement : preview ou inline désactivé. |
| Release en échec : retry, résultat, TTL ? | résultat du service, pas de reprise auto, TTL en filet ; log console, pas de toast bloquant. |
| Smart lock après lien d'event | `end()` puis `begin()` si la page est en session ; sinon au prochain `begin()`. |
| A→B | wrapper `{#key}` pour les quatre pages ; T3 ajoute `EventEditRoute.svelte`. |
