> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: light · Source: click-through « droits d'écriture des recettes par events liés » (16-11), suites de 0fcfabf3 · Ancre: svelte-app/src/lib/routes/RecipeEditPage.svelte, EditDocumentPage.svelte, EventDocumentEditPage.svelte, EventEditPage.svelte

# Cycle de vie des verrous d'édition — primitive partagée (option A)

## Mode d'emploi (ordre imposé)

1. **Vérification adversariale de l'implémentation recette** (§3) : écrire les
   tests, tenter de falsifier les cinq gardes de `RecipeEditPage`. Un
   contre-exemple bloque la généralisation : il se corrige d'abord, et la
   primitive doit ensuite l'encoder.
2. **Reproduire au moins deux courses des pages document** (§4) avec le harnais
   existant. Requalifier chaque constat : reproduit / contredit / non
   reproductible. Retirer du dossier ce qui n'est pas reproductible.
3. Seulement ensuite : spec courte de la primitive (§7–§8), matrice de
   politique validée (§6), découpage (§10).
4. Implémentation : T1 → T2 → (T3 ∥ T4) → T5.

Le reste de ce fichier est la matière de ces étapes. Ne pas re-investiguer ce
qui est déjà daté ici ; en revanche, tout constat marqué « lecture » doit être
prouvé par un test avant d'être présenté comme un bug.

## 1. Le problème

Le verrou d'édition est un record `locks` par ressource (`id = resourceId`),
avec un TTL de 7 minutes, acquis/rafraîchi par le client, observé en SSE et
libéré en réécrivant `userId` à vide. Quatre pages réimplémentent à la main le
même cycle de vie :

- `RecipeEditPage` (`recipe_<uuid>`) ;
- `EditDocumentPage` (`doc_<id>`, document d'équipe) ;
- `EventDocumentEditPage` (`doc_<id>`, document d'event) ;
- `EventEditPage` (`event_<id>`).

Le défaut de fond est que ces pages confondent **deux durées de vie** :

| Durée de vie | Ce qu'elle porte | Portée correcte |
| --- | --- | --- |
| Observation | souscription SSE + état courant du verrou | vie de la page |
| Propriété (bail) | acquisition, heartbeat, libération | une session d'édition |

Tant que les deux sont dans le même sac de variables, toute complétion
asynchrone (acquisition, souscription, release, heartbeat) d'une session
terminée peut muter l'état de la session suivante ou d'un composant détruit.
C'est la classe de course, pas un bug isolé.

### Symptôme de référence (reproduit à l'écran le 16-11)

Séquence observée sur la recette :

```mermaid
sequenceDiagram
  participant U as Utilisateur
  participant P as RecipeEditPage
  participant S as locksService
  participant PB as PocketBase
  U->>P: Enregistrer
  P->>S: update recipe
  P->>S: releaseLock(recipe_x)
  S->>PB: userId = null, expiresAt = 1970
  PB-->>P: SSE UPDATE (lock libre)
  Note over P: l'effet d'acquisition rejoue<br/>car la page est encore montée
  P->>S: acquireLock(recipe_x)
  S->>PB: userId = moi
  Note over U: navigation vers la fiche,<br/>mais le verrou reste posé
```

Conséquence : « wall lock » pour l'utilisateur suivant, alors que le premier a
sauvegardé et quitté. `0fcfabf3` a corrigé localement par un latch
`lockReleased` (une libération est définitive pour le montage) plus des gardes
`isDestroyed` / génération tardive. C'est correct pour la recette, mais ce
n'est pas un contrat réutilisable : les mêmes fenêtres existent ailleurs.

Deux 404 différents ont pollué le diagnostic, ne pas les confondre :

- `GET /api/collections/locks/records/recipe_...` → 404 **normal** quand aucun
  verrou n'existe encore ; PB logue toute réponse non-2xx au niveau 8.
- `GET /api/collections/recipes/...?event=...` → 404 causé par l'ancien
  `navigateTo` qui mettait la query dans le `pathname` ; corrigé par
  `d6b57e82`, sans rapport avec le cycle de vie.

## 2. Décision de méthode

**Option A retenue** : extraire une primitive partagée (observation +
propriété) et y migrer les quatre pages. L'option B (porter localement le latch
de la recette sur chaque page avant d'extraire) est rejetée : elle serait
remplacée immédiatement, et elle figerait un contrat « libération définitive
pour le montage » qui empêcherait de revenir en mode édition sur les pages
document.

La primitive ne remplace ni le service `pb-locks` (transport), ni les règles
serveur, ni les politiques d'autorisation. Elle possède le séquencement et les
garanties de destruction ; les pages décident **quand** ouvrir/fermer une
session et **ce qu'elles affichent** quand le verrou est pris.

## 3. Vérification adversariale de la recette (préalable)

État au 16-11 : `0fcfabf3` n'avait ajouté **aucun test**. La vérification
adversariale demandée ici a été faite ; elle est consignée dans
`.scratch/tracker/26-11-16_verrous-edition/spec.md` §3. Résultats : G1–G5
vertes sur HEAD (G1 rouge sur `0fcfabf3^`, preuve du symptôme), mais **un
contre-exemple Q9** (échec d'acquisition en boucle, gate instable) et cinq
rouges sur les pages document (T2). Les gardes G2–G5 restent correctes à la
lecture ; G1 est épinglée par test.

### 3.1 Les cinq gardes à épingler

| Garde | Code | Ce qu'un test doit prouver |
| --- | --- | --- |
| G1 — latch posé avant tout `await` | `RecipeEditPage.svelte:474-492` | `releaseLock()` rend l'acquisition impossible même si le SSE de libération arrive avant la navigation ; `canEdit` reste faux (`:149-156`), l'effet d'acquisition (`:274-286`) ne rejoue pas |
| G2 — destruction prioritaire | `:316-326` | `onDestroy` marque `isDestroyed` avant d'arrêter heartbeat / release ; aucune mutation d'état après |
| G3 — acquisition en vol rendue au démontage | `:438-445` | acquire différé, démontage, résolution : `releaseLock` est appelée, aucun heartbeat ne démarre |
| G4 — souscription tardive annulée | `:388-401` | subscribe différé, démontage, résolution : `unsubscribe` est appelée une fois |
| G5 — un seul heartbeat par montage | `:343-365` + `:449-450` | deux acquisitions (retry) ne laissent pas deux `setInterval` ; `onDestroy` les nettoie |

### 3.2 Questions adverses à trancher par test

1. **Régression du symptôme** : `save()` → `releaseLock()` → SSE lock libre →
   l'effet ne doit pas re-acquérir. Le test doit échouer sur `0fcfabf3^` et
   passer sur HEAD. C'est le test de référence de tout le chantier.
2. **Release en échec** (réseau, 404 de règle) : le latch tient-il ? Le verrou
   serveur peut survivre jusqu'au TTL ; l'UI doit rester non éditable, sans
   reprise automatique.
3. **SSE après release, page encore montée** : le callback (`:391-393`) ne
   filtre que `isDestroyed`. Si un autre utilisateur prend le verrou pendant
   la navigation, `activeLock` devient le sien → `pageState` passe en gate et
   la status bar affiche « verrouillé par autre » sur une page qui s'en va.
   Décider : ignorer le SSE après `lockReleased`, ou l'accepter comme vérité
   d'observation. Le test doit figer la décision.
4. **`retryAcquisition`** (`:500-517`) : pas de double souscription, pas de
   double heartbeat, `lockReleased` remis à faux, `smartLock` recalculé,
   `hasBeenGated` remis à faux, et une nouvelle acquisition aboutit.
5. **Lecture initiale tardive** : `getLock` résolu après `releaseLock` ne doit
   pas poser `activeLock` (`:384`).
6. **Double release** (save puis destroy) : idempotent, un seul appel réseau.
7. **Suppression** : `handleDelete` ne libère que si `isLockedByMe`
   (`:621-625`) ; smart lock → no-op ; pas de verrou orphelin.
8. **`save()` sans bail** : `save()` (`:531-588`) ne teste pas le bail, il
   repose sur le gate et `canEdit`. Vérifier qu'aucun chemin (bouton, clavier,
   handler) ne l'atteint hors formulaire ; sinon ajouter l'assertion au bail.
9. **Échec technique d'acquisition** : **contredit par test**. L'effet
d'auto-acquisition dépend de `isAcquiringLock` (lu par le garde d'`acquireLock`),
donc un échec relance immédiatement une tentative : 10 tentatives en 10 ticks,
gate jamais stable. Test rouge : `RecipeEditPage.lock-lifecycle.test.ts:409`.
La primitive encode l'inverse (état `error`, pas de reprise auto) ; T4 corrige
la page.
10. **Acquisitions concurrentes** : `isAcquiringLock` (`:408-416`) garantit un
    seul appel réseau même si l'effet rejoue.

Si l'un de ces tests échoue, le contre-exemple est corrigé **avant** T1
(dans la page ou dans le contrat), puis la primitive l'encode ; T4 migre la
page et conserve le test de régression. Ne pas reproduire le latch « pour le
montage » comme invariant général.

**Séquencement retenu pour Q9.** Le contre-exemple ne contredit pas les cinq
gardes : il contredit l'attente « gate unresolved » de la question 9. La
primitive encode déjà l'inverse (état `error`, aucune reprise auto, P6), donc
la généralisation ne fige pas le défaut. Le correctif de page est le premier
critère d'acceptation de T4 ; T2/T3 ne doivent pas copier le motif d'effet qui
relance `begin()` sur `isAcquiring`. Si le mainteneur veut appliquer la règle à
la lettre, il faut corriger la page avant de figer l'API de T1.

## 4. Constat page par page

Verdicts : « reproduit » = observé à l'écran ou par un test existant ;
« lecture » = confirmé par lecture du code, à prouver par test avant spec.

### 4.1 `EditDocumentPage.svelte`

| Constat | Preuve | Impact |
| --- | --- | --- |
| Acquisition en vol puis démontage : le verrou est acquis après `onDestroy`, le heartbeat démarre, personne ne le libère | `:163-201` (aucun `isDestroyed`) ; `onDestroy` `:315-325` s'exécute avant que `lockedResourceId` soit posé. **Reproduit** : `EditDocumentPage.lock-lifecycle.test.ts:149` | Verrou orphelin jusqu'au TTL (7 min), heartbeat qui continue dans un composant détruit |
| Souscription tardive : `lockUnsub` est affecté après le démontage et jamais appelé | `:290-304`. **Reproduit** : `EditDocumentPage.lock-lifecycle.test.ts:174` | Écouteur SSE orphelin |
| `canEdit` sans propriété du verrou | `:148-154` n'inclut ni `isLockedByMe` ni un latch. **Reproduit** par Ctrl+S : `EditDocumentPage.lock-lifecycle.test.ts:200` | Après un échec technique d'acquisition, le formulaire est éditable sans verrou |
| Save et Ctrl+S sans vérification de propriété | `handleSave` `:432-463`, `handleKeydown` `:468-474`. **Reproduit** : même test — `updateDocument` appelé hors bail | Écriture possible hors bail (même bug, autre chemin) |
| Release non atomique | `:203-218` : cleanup local synchrone puis réseau ; `onDestroy` ne l'attend pas | Un release lent laisse `lockedResourceId` déjà nul mais le serveur verrouillé ; pas de retry |
| Refresh de visibilité après démontage | `:359-382` : l'async continue après le cleanup de l'effet | `activeLock` peut être réécrit après destruction |

### 4.2 `EventDocumentEditPage.svelte`

Mêmes défauts que `EditDocumentPage`, plus l'autosave :

| Constat | Preuve | Impact |
| --- | --- | --- |
| Acquisition en vol puis démontage → heartbeat/autosave orphelin | `:149-186`, `startAutosave` `:165`, `onDestroy` `:352-362`. **Reproduit** : `EventDocumentEditPage.lock-lifecycle.test.ts:172` — heartbeat de fond et release manquant ; l'écriture de contenu n'est pas observée dans ce montage | Heartbeat qui rafraîchit indéfiniment un verrou sans propriétaire (le TTL ne le sauve plus), pas de release |
| Souscription tardive | `:327-341` | Écouteur SSE orphelin |
| `canEdit` sans propriété | `:135-142` | Formulaire éditable sans verrou après échec |
| Autosave rafraîchit le verrou **avant** le test dirty | `:216-227` avant `:229-238` | Un autosave sans modification prolonge le verrou ; une course avec « quitter sans sauvegarder » peut encore écrire |
| Autosave en vol non annulée par `releaseLock` | `releaseLock` `:188-203` arrête l'intervalle mais pas l'appel déjà lancé. **Reproduit** : `EventDocumentEditPage.lock-lifecycle.test.ts:213` — l'écriture aboutit après la décision | Écriture après la décision de quitter |
| Save manuel / Ctrl+S sans propriété | `:439-473`, `:475-480` | Écriture hors bail |
| Release après save dépend du mode | `:465` pose `mode=preview`, l'effet `:384-386` libère si `!isDirty` | OK si le snapshot est à jour ; à couvrir par test |

### 4.3 `EventEditPage.svelte`

Pas d'auto-acquisition (acquisition explicite via `startEditing`, `:177-194`),
donc pas la séquence exacte de la recette. Bugs distincts :

| Constat | Preuve | Impact |
| --- | --- | --- |
| `initializeLock` périmé sur A→B | `:362-380` : `await getLock(A)` puis `await subscribe(A)` sans vérifier que l'id est toujours A ; `lockUnsub` écrase celui de B | L'état du verrou de A s'applique à B ; souscription de B perdue |
| Acquisition en vol sur navigation | `:421-424` compare `eventId !== requestedId` mais ne couvre pas le démontage : la page détruite pendant l'acquisition voit le verrou se poser sans propriétaire | Verrou d'une page détruite, libéré seulement au TTL |
| Autosave après takeover | `performAutoSave` `:604-640` ne teste que `isEditing` | Écriture alors que le verrou appartient à un autre |
| Release non atomique | `:471-479` attend le réseau avant de vider `lockedEventId` et `isEditing` | Autosave / visibilité peuvent voir un état encore « détenu » |
| Handlers morts | `handleLeaveWithoutSave` / `handleSaveAndLeave` `:488-507` | À confirmer : code non référencé, à supprimer ou à brancher |
| Pas de gate, édition inline | rendu de la page | Différence produit à conserver, pas un bug |

### 4.4 Surfaces voisines

- `PermissionsManager.svelte:56-65` : n'utilise pas `locksService` ; son TODO
  porte sur la rétention du verrou au simple focus. Hors périmètre.
- `EventsStore.assertEventUnlocked` : lecture seule, `updateEvent` non gardé
  (TOCTOU assumée). Hors périmètre.
- Les écritures hors formulaire (putaside d'une recette vers un event) lisent
  le verrou et lèvent `ResourceLockedError` (`docs/ui-conventions.md:190-195`).
  Elles ne passent pas par un bail de page et gardent leur politique : un
  verrou illisible n'empêche pas une écriture online-only. Ne pas les migrer.

## 5. Matrice de politique actuelle

| Page | Ressource | Autorisation d'écriture | Entrée en session | Heartbeat / autosave | Rendu si verrou d'autrui | Sortie de session | Écriture gardée par le bail ? | Changement d'id |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `RecipeEditPage` | `recipe_<uuid>` ; smart lock si `hasMultiplePotentialEditors` faux | `canEditRecipe` + `allowWrite` | auto à l'ouverture (effet quand chargé et libre) | heartbeat 4 min | gate bloquant (aucun formulaire) + attente SSE puis re-cycle | save, delete, unmount ; latch définitif | UI oui (gate + `canEdit`), `save()` non | wrapper `{#key}` (`RecipeEditRoute.svelte:10-15`) |
| `EditDocumentPage` | `doc_<id>` | appartenance équipe (`allowWrite`) | `?mode=edit` (effet) | heartbeat 4 min + refresh visibilité | preview forcé + bandeau | save → preview, quitter sans sauver, unmount | non : `canEdit` ignore la propriété | wrapper `{#key}` (`EditDocumentRoute.svelte:9-14`) |
| `EventDocumentEditPage` | `doc_<id>` | `canUserEditEvent` (RSVP) + `allowWrite` | `?mode=edit` (effet) | autosave 5 min fait aussi heartbeat ; pas de heartbeat séparé | preview forcé + bandeau | save → preview, quitter sans sauver, unmount | autosave oui (`isLockedByMe`), save manuel non | wrapper `{#key}` (`EventDocumentEditRoute.svelte:11-15`) |
| `EventEditPage` | `event_<id>` | participation / `allowWrite` | première mutation (`startEditing`) | autosave 5 min ; heartbeat au seul échec d'autosave ; refresh visibilité | édition inline désactivée + toast | save/autosave réussi, annulation, unmount, changement d'id | non : autosave teste `isEditing` seul | effet de cycle de vie sur `eventId` (`:322-355`) |

Le smart lock n'existe que pour la recette : c'est le seul cas où l'ensemble
des éditeurs potentiels est calculable côté client. Ailleurs (participants
d'event, membres d'équipe) il faut verrouiller.

## 6. Les différences sont-elles justifiées ?

### 6.1 Différences justifiées (à conserver)

| Différence | Pourquoi elle existe | Verdict |
| --- | --- | --- |
| Recette : acquisition à l'ouverture | La page n'a pas de mode lecture ; ouvrir = éditer | justifiée |
| Documents : acquisition à l'entrée en `?mode=edit` | La page est lisible sans éditer ; prendre le verrou à l'ouverture bloquerait les autres pour une simple lecture | justifiée |
| Événement : acquisition à la première mutation | Page de consultation et de gestion ; l'édition est inline et déclenchée par un geste | justifiée |
| Recette : gate bloquant | Pas de rendu lecture utile ; le gate rend l'écrasement impossible par construction | justifiée |
| Documents : preview forcé + bandeau | La lecture reste utile ; le bandeau explique le verrou | justifiée |
| Événement : édition inline désactivée | La page reste consultable et les actions non éditoriales restent disponibles | justifiée |
| Smart lock recette | Ensemble d'éditeurs connu et ≤ 1 | justifiée, spécifique à la recette |

### 6.2 Différences accidentelles (à supprimer)

| Différence | Pourquoi c'est accidentel | Décision proposée |
| --- | --- | --- |
| Heartbeat couplé à l'autosave (event doc) vs séparé (team doc, recette) | Ce sont deux horloges sans rapport : le heartbeat maintient le bail, l'autosave persiste le contenu | heartbeat possédé par le bail, autosave par la page |
| `canEdit` inclut la propriété (recette) vs pas (documents) | Même question, réponses différentes | toute écriture exige le bail, échec d'acquisition = lecture seule |
| Autosave qui termine la session (event) vs la maintient (event doc) | Même geste, deux politiques | à trancher : l'autosave ne devrait pas terminer la session ; un timeout d'inactivité, s'il est voulu, doit être explicite |
| Release après save : immédiat (recette) vs via `mode=preview` (docs) | Détail de navigation | même règle : une sauvegarde réussie termine la session ; la page navigue ou repasse en lecture |
| A→B : wrapper `{#key}` vs effet de cycle de vie | Détail de route | le bail est keyé par ressource ; l'effet de l'event page se réduit au draft et à l'autosave, le verrou sort de son périmètre |
| Échec d'acquisition : gate (recette) vs éditable (docs) | Oubli, pas choix | fail-closed partout, état d'erreur + retry |

### 6.3 Politique unifiée proposée

> Une page n'écrit que pendant un **bail vivant** sur la ressource, ou si la
> ressource est déclarée mono-éditeur. Le bail possède l'acquisition, le
> heartbeat, la souscription et la libération. Il est ouvert par la page au
> point d'entrée qu'elle choisit, et fermé quand la session d'édition se
> termine (save réussi, annulation, retour en lecture, démontage, changement
> d'id). Aucun chemin d'écriture ne contourne le bail. Un échec d'acquisition
> ou de libération laisse la page en lecture seule avec une reprise explicite.

Ce qui reste paramétrable par page, et seulement cela :

- **Entrée** : ouverture, entrée en mode édition, première mutation.
- **Rendu en attente / verrou d'autrui** : gate, preview, inline read-only.
- **Autorisation** : `canEditRecipe`, RSVP, équipe — composée **avec** le
  bail, jamais fusionnée dedans.

Point à trancher (produit) : l'autosave doit-il terminer la session ? La
recommandation est non — l'autosave persiste, le bail continue ; la sortie est
un geste explicite. Si un timeout d'inactivité est souhaité, il se mesure sur
l'activité utilisateur, pas sur un `setInterval` de 5 minutes armé à
l'acquisition.

## 7. Design cible de la primitive

```mermaid
flowchart LR
  subgraph Page[Vie de la page]
    O[Observation<br/>SSE + état du verrou]
  end
  subgraph Session[Session d'édition]
    I[idle] -->|begin| A[acquisition]
    A -->|succès| H[tenu]
    A -->|refus| R[verrou d'autrui / erreur]
    H -->|end| I
    R -->|begin| A
  end
  O -. nourrit .-> A
  H -. rafraîchit .-> H
```

### 7.1 Deux objets, deux durées

- **Observation** : `getLock` initial + `subscribeToLock`, pour la vie de la
  page. Elle expose l'état courant (`free` / `mine` / `other` / `unknown`) et
  le détenteur. Elle ne décide rien.
- **Bail** (`begin` / `end` / `destroy`) : une session d'édition. Il possède
  le heartbeat, la génération, et la garantie qu'aucun résultat async d'une
  session close ne touche la suivante.

### 7.2 API proposée (à valider par la spec)

```ts
// lib/locks/edit-lock.svelte.ts
type LeaseState = "idle" | "acquiring" | "held" | "other" | "error";

createEditLock({
  resourceId: string,          // fixe pour un montage ; le wrapper {#key} gère A→B
  userId: () => string,
  userName: () => string,
  enabled: () => boolean,      // false = smart lock (recette mono-éditeur)
});

// Retour
{
  observation: { state, lock, holderName }, // $state, lecture seule
  lease: { state, held, acquiring },         // $state, lecture seule
  begin(): Promise<boolean>,                 // idempotent, une seule acquisition en vol
  end(): Promise<void>,                      // termine la session ; idempotent
  destroy(): void,                           // synchrone : flags, heartbeat, unsubscribe, release best-effort
}
```

Contraintes de contrat :

1. `begin()` après `end()` crée une **nouvelle** session (génération
   incrémentée) ; ce n'est pas un latch définitif pour le montage.
2. Toute complétion async vérifie `destroyed` et sa génération avant de muter
   l'état. Une souscription obtenue après `end()`/`destroy()` est annulée.
3. `end()` pose les drapeaux localement avant l'`await` réseau ; un release
   lent ne laisse pas la page « tenue ».
4. `destroy()` est terminal et synchrone ; le release réseau est lancé mais
   jamais attendu.
5. Un seul heartbeat par session ; `end()`/`destroy()` l'arrêtent.
6. `enabled=false` : `begin()` rend `held` sans appel réseau ; `end()` est un
   no-op réseau.
7. Le bail ne lit ni n'écrit `statusBarStore`, ne produit aucun toast, ne
   connaît pas le routing.
8. `begin()` pendant une acquisition en vol ne lance pas un second appel :
   même promesse ou `false`.

### 7.3 Contrat de service à clarifier (prérequis T1)

`locksService.releaseLock` (`services/pb-locks.ts:160-178`) avale toutes les
erreurs sauf le 404, et un 404 de refus de règle est logué « déjà libéré ».
Le bail a besoin de distinguer « libéré / déjà libre » (succès) de « refusé /
réseau » (échec, le verrou peut survivre). Options :

- retourner un résultat `{ ok, reason }` (recommandé) ;
- lever sur tout sauf 404 ;
- conserver l'avalement et accepter que le verrou vive jusqu'au TTL.

Le changement touche les quatre pages en même temps que leur migration, pas
avant.

## 8. Exemples d'acceptation

Les tests de la primitive sont unitaires (pas de composant) ; ceux des pages
sont des tests composants (ADR 0004) car ils portent un contrat d'écriture.

| # | Given / When / Then |
| --- | --- |
| P1 | acquisition différée, `destroy()` avant résolution → `releaseLock` appelé pour la ressource, aucun heartbeat, aucune mutation après destroy |
| P2 | acquisition différée, `end()` avant résolution → release si acquis, état `idle`, puis `begin()` suivant réussit (nouvelle génération) |
| P3 | `subscribeToLock` différé, `destroy()` avant résolution → `unsubscribe` appelé une fois, aucun `lockUnsub` conservé |
| P4 | SSE « libre » après `end()` → l'observation passe à `free`, le bail ne re-acquiert pas, un `begin()` explicite fonctionne |
| P5 | SSE « autre utilisateur » pendant la session → `lease.state = other`, écritures refusées, le bail ne vole pas le verrou |
| P6 | échec réseau d'acquisition → `lease.state = error`, aucune écriture possible, `begin()` peut réessayer |
| P7 | release en échec → la session reste close localement, pas de reprise automatique, l'UI est en lecture seule ; le verrou expirera par TTL |
| P8 | deux `begin()` concurrents → un seul `acquireLock` réseau |
| P9 | heartbeat : timers factices avancés de 4 min → un refresh ; `end()` → plus aucun refresh |
| P10 | `enabled=false` (smart lock) → aucun appel `acquireLock`, `held` vrai, `end()` sans réseau |
| P11 | recette : save → release → SSE libre → aucune ré-acquisition (le test de régression du symptôme) |
| P12 | document d'équipe : `?mode=preview` → aucun verrou ; `?mode=edit` → acquisition ; échec d'acquisition → formulaire non éditable ; Ctrl+S n'écrit pas |
| P13 | document d'event : quitter sans sauvegarder pendant un autosave en vol → aucune écriture après la décision ; le heartbeat n'est pas rafraîchi après la sortie |
| P14 | événement : autre utilisateur détient le verrou → l'autosave n'écrit pas ; release en cours → l'autosave ne voit pas un état « encore tenu » |
| P15 | événement : A→B → le bail de A est libéré avant l'acquisition de B, aucune souscription ni heartbeat de A ne survit |

## 9. Seams et outillage

- **Primitive** : tests unitaires `src/lib/locks/__tests__/` avec un faux
  `locksService` contrôlable (promesses différées) et `vi.useFakeTimers()`.
  Pas besoin de PB pour le séquencement.
- **Pages** : `mountSvelte` / `cleanupSvelte`, `flushSync`,
  `waitForCondition` (`stores/__tests__/harness/wait-for-condition.ts`),
  faux SDK `stores/__tests__/harness/stub-pb.ts`, `clearDexie`,
  `currentFakePb()`. Les promesses différées se posent sur le `locksService`
  mocké (module) ou sur un wrapper de test, pas sur `getFullList` : le
  `deferFetch` du stub ne couvre que les listes.
- **Test existant à durcir** :
  `routes/__tests__/EventDocumentEditPage.edit-gate.test.ts:67-79` mocke
  `acquireLock` en résolution immédiate. Le passer à une promesse différée
  pour couvrir acquisition/démontage et autosave.
- **Point d'architecture** : `db-sync/__tests__/architecture.test.ts` épingle
  l'exemption `locks` des souscriptions SSE. La primitive devient le seul
  site `locks` ; mettre à jour l'ancre, ne pas élargir l'exemption.
- **Service** : `services/__tests__/pb-locks.test.ts` épingle le contrat
  actuel ; à ajuster si T1 change `releaseLock`.
- **Commandes** : `bun run check:app` depuis la racine ; `cd svelte-app &&
  bun run test` (log `/tmp/agents/tests-lock-lifecycle.log`) ; `bun fmt` sur
  les fichiers du diff ; `bun run check:cycles` si un module est déplacé.

## 10. Découpage proposé

Regrouper par **surface d'écriture**, pas par type de correctif : un agent qui
ouvre une page doit avoir sous les yeux tous ses chemins d'écriture, son
heartbeat et son guard.

| Ticket | Périmètre | Fichiers | Dépend de |
| --- | --- | --- | --- |
| T1 — Primitive + contrat de service | module de bail + tests unitaires + ADR | `lib/locks/edit-lock.svelte.ts` (neuf), `lib/locks/__tests__/`, `services/pb-locks.ts` si résultat de release, `docs/adr/0015-*` | verdict §3 (aucun contre-exemple ouvert) |
| T2 — Pages document | team doc + event doc, wrappers, tests | `EditDocumentPage.svelte`, `EditDocumentRoute.svelte`, `EventDocumentEditPage.svelte`, `EventDocumentEditRoute.svelte`, `EventDocumentEditPage.edit-gate.test.ts`, nouveaux tests de cycle de vie | T1 |
| T3 — `EventEditPage` | acquisition explicite, autosave, A→B, release | `EventEditPage.svelte`, tests | T1 (et API stabilisée par T2) |
| T4 — `RecipeEditPage` | migration sur la primitive, gate conservé, auto-begin une seule fois par montage (politique de page), tests adverses §3 | `RecipeEditPage.svelte`, `RecipeEditRoute.svelte` si nécessaire, tests | T1 + tests de régression §3 |
| T5 — Docs | invariant réel, politique de page, ADR si non faite en T1 | `docs/svelte-app.md`, `docs/ui-conventions.md` | T2–T4 |

Parallélisation : T2 d'abord (elle prouve l'API sur deux pages), puis T3 et T4
en parallèle (fichiers disjoints). T5 après. Si T1 doit changer l'API en
cours de route, T3/T4 attendent la stabilisation : ne pas figer une API sur
une seule page.

Chaque ticket transmet à l'agent suivant : les signatures exactes de T1, les
invariants de §7.2, et le rappel que le latch de `RecipeEditPage` n'est pas
l'invariant général.

## 11. Hors périmètre

- Changer le TTL (7 min), le heartbeat (4 min), la collection `locks` ou les
  règles serveur (`docs/pocketbase_collections.md` § Règles par famille).
- Déplacer l'autorisation (auteur, `permissionWrite`, RSVP, équipe) dans le
  bail : elle reste une composition de page.
- Les écritures hors formulaire (`ResourceLockedError` dans
  `docs/ui-conventions.md:190-195`) : politique distincte, ne pas les migrer.
- Ajouter des verrous aux todos, au matériel ou aux prêts : décision produit
  existante, éditions rapides sans verrou.
- La file d'écriture hors ligne (`26-11-03_debt_offline-write-queue`) et la
  suppression du compte (`26-11-14_debt_suppression-compte`).
- Un inventaire global des verrous ou un store de verrous : une souscription
  par ressource est le pattern actuel, l'exemption `locks` est épinglée.
- Le champ `recipes.lockedBy` (vestige d'affichage, `docs/pocketbase_collections.md`
  § Champs inutilisés) : ne pas le confondre avec la collection `locks`.
- Le statut `events.status = "locked"` : **legacy sans rapport** avec les
  verrous, en cours de retrait par une migration locale. Ne pas le câbler.
- Le TODO de `PermissionsManager` sur la rétention au focus.

## 12. Décisions ouvertes

| Question | Recommandation |
| --- | --- |
| Heartbeat possédé par le bail ou piloté par l'autosave ? | bail : deux horloges distinctes |
| `canEdit` / save exigent-ils le bail ? | oui, fail-closed partout ; l'autorisation reste séparée |
| Une sauvegarde réussie termine-t-elle la session ? | oui par défaut ; l'autosave ne termine pas |
| L'autosave de l'event doit-il sortir du mode édition ? | non ; si un timeout d'inactivité est voulu, le rendre explicite |
| Échec de release : retry, résultat, ou TTL ? | résultat du service + pas de reprise automatique ; TTL en filet |
| A→B : wrapper `{#key}` ou bail réactif ? | wrapper pour les pages document/recette ; l'event page peut en recevoir un, ce qui réduit son effet de cycle de vie au draft/autosave |
| Smart lock : option du bail ou décision de page ? | décision de page (`enabled`), le bail traite `false` comme « tenu sans réseau » |
| Le bail doit-il exposer `lockedByUserName` ? | oui, l'observation porte l'état et le nom ; l'UI décide du message |

## 13. Carte de repères (pour ne pas re-fouiller)

- **Service** `services/pb-locks.ts` : TTL `:55` ; `getLock` rend `null` sur
  404/expiré `:86-97` ; `acquireLock` rend **toujours** l'état après tentative
  (le sien ou celui d'autrui) et lève sur erreur technique `:114-154` ;
  `releaseLock` met `userId=null` / `expiresAt=1970` et avale les erreurs
  `:160-178` ; `subscribeToLock` `:186-202`.
- **Règles PB** : `locks` create/list/view authentifié ; update = détenteur,
  lock vide ou expiré (takeover) ; delete = propriétaire
  (`docs/pocketbase_collections.md` § Règles par famille). Un release par un
  non-détenteur répond 404 — c'est aussi la réponse « déjà libre ».
- **404 normaux** : `GET locks/<id>` sans record ; PB logue tout non-2xx au
  niveau 8. Ne pas les traiter comme des bugs.
- **Un release ne supprime pas le record** : `userId=""` et
  `expiresAt=1970-01-01` est l'état libéré attendu.
- **WIP utilisateur intouchable** : `svelte-app/src/app.css` (modifié) et
  `pocketbase/pb_migrations/1794793770_updated_events.js` (non suivi). Aucun
  `add -A`, `commit -a`, `stash`, `restore`, `reset --hard`.
- **Test instable préexistant** :
  `svelte-app/src/lib/recipes/__tests__/recipe-event-sharing.test.ts`
  (« crée le fork… », « idempotent… ») échoue par intermittence selon l'ordre
  (rangs `v2`/`v3`, `menuAdded`). Trois passes seules étaient vertes ; ne pas
  l'attribuer aux verrous.
- **Commandes** : `bun run check:app` depuis la racine (dans `svelte-app/`,
  `bun check` exécute le script local) ; tests depuis `svelte-app/` ; logs
  dans `/tmp/agents/` ; `bun fmt` sur le diff seul.
- **Piège de rédaction** : `docs/svelte-app.md:92` énonçait le latch comme un
  invariant général ; le 16-11, la phrase a été restreinte au scope recette
  (les pages document/événement ne partagent pas ce contrat). T5 la remplace
  par le contrat du bail.
