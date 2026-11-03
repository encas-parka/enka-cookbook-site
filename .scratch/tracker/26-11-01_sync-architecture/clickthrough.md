# Click-through — passes humaines du run 07-15

> Passe de validation à l'écran, à faire en fin de lot (ou au portal de
> chaque ticket). Les critères click-through des tickets restent `[ ]` tant
> que la passe n'est pas faite.
>
> Chaque item porte son régime :
>
> - **[N] navigateur seul** — une identité, aucun levier réseau. Délégable à un
>   agent outillé (panneau navigateur : snapshot, clic, saisie, `consoleProblems`).
> - **[H] humain** — DevTools ou second profil. Les primitives sont nommées
>   (`P1`…`P7`, §1) : ne pas improviser un `pkill` là où le document demande P3.
> - **[M] machine** — commande ou probe serveur, pas un geste à l'écran (§3).
>
> Serveurs : `bun run dev:pb` (8090) puis, dans `svelte-app/`, `bun run dev`
> (5173). Comptes dev : `dev-ghalb@example.org` + `dev-marionael@example.org`, mot de
> passe `REDACTED-DEV-PASSWORD`. Superuser admin : `dev-qaldek@example.org`.
>
> **Jamais deux onglets du même navigateur pour deux identités** (mono-identité :
> localStorage/Dexie partagés, le login de l'un purge le cache de l'autre). Deux
> navigateurs, ou un profil + une fenêtre privée.
>
> Pendant les passes de session (login, logout, expiration), **un seul onglet
> par profil, même à identité unique** : un onglet laissé ouvert conserve
> l'identité en mémoire après la déconnexion faite ailleurs et lève
> `403 The current and the previous request authorization don't match`
> (mesuré le 03-11). Fermer les onglets secondaires avant de manœuvrer la
> session.

## 1. Primitives

| Code | Geste exact | Ce que ça coupe | Garde-fou |
| --- | --- | --- | --- |
| `P1` | `pkill pocketbase`, puis `bun run dev:pb` | le serveur **entier**, donc tous les clients | interdit dès qu'un autre client doit écrire pendant la coupure |
| `P2` | DevTools du profil → Network → Offline | tout, pour ce client seul | à préférer à `P1` dès qu'il y a deux acteurs |
| `P3` | DevTools → Network → Request blocking → `*api/realtime*`, puis **reload de l'onglet** | le SSE seul, HTTP debout | c'est la seule façon de produire « resync réussi, SSE mort » |
| `P4` | basculer sur une autre app > 30 s, revenir (ou attendre `online`) | — déclenche le resync `visibilitychange` | ne pas compter sur un simple changement d'onglet pour un seuil long |
| `P5` | DevTools → Application → Clear site data | localStorage + IndexedDB de l'origine | vrai « boot vierge » ; le logout ne le remplace pas |
| `P6a` | admin → collection `users` → options → durée du token à **8 j**, puis re-login | — place `exp` dans la marge de refresh (7 j) | remettre **30 j** après la passe |
| `P6b` | DevTools → Local Storage → `pocketbase_auth` → jeton expiré/illisible, reload | la session côté client | produit le **refus 401**, pas le refresh silencieux |
| `P7` | deux navigateurs, ou profil + fenêtre privée | — deux identités simultanées | jamais deux onglets (voir en-tête) |

**Pourquoi P6a et P6b sont distincts.** Éditer `exp` à la main invalide la
signature : le refresh proactif échouerait en 401 et produirait le chemin
« refus », jamais le « refresh silencieux ». Pour ce dernier, il faut un jeton
**réellement émis** avec une durée courte (P6a).

## 2. Préparation commune

À faire une fois, avant les sections qui suivent :

1. ghald dans le navigateur 1, marion dans le navigateur 2 (P7), toutes deux
   connectées, DevTools ouvert sur les deux.
2. Ouvrir le même event partagé (enfants : products, purchases,
   event_materiel, teamdocs) et noter les comptes affichés.
3. Pour les passes multi-users, laisser l'onglet observateur au premier plan :
   c'est lui qui reçoit `P3`.

## Ticket 07 — resync event_materiel scoppé

**Flux** : les rows `event_materiel` de l'event actif se rattrapent au retour
réseau, sans reload.

1. `[x]` ghald ouvre une page event avec des materiels d'event — noter le
   compte affiché.
2. `[x]` **P3** sur l'onglet ghald, puis reload : le SSE est mort, le HTTP
   continue.
3. `[x]` Faire apparaître un nouvel apport sur cet event, au choix :
   - **marion** (navigateur 2, P7) ajoute un item depuis le même event ;
   - **admin** dans un onglet séparé du navigateur 1 : cloner une row
     `event_materiel` existante de cet event (nouvel id généré, `updated` frais).
     L'admin n'utilise pas l'identité de l'app : pas de conflit mono-identité.
4. `[x]` **P4** sur l'onglet ghald (masquer > 30 s, revenir).
5. **Attendu sans reload** : la nouvelle ligne apparaît dans la liste.

> Ancienne variante « injecter en sqlite pendant que PocketBase est arrêté » :
> supprimée. Les ids PocketBase font 15 caractères sur un alphabet dédié, et
> écrire dans `data.db` à chaud n'apporte rien que P3 + un second acteur ne
> fassent proprement.

RESULT→ Ok, mais pas de badge indiquant la perte du SSE.

## Ticket 08 — registre (à périmètre constant)

Non-régression absorbée par la passe du 09 (le registre coexiste, les listes
pilotent encore). Pas de passe dédiée.

## Ticket 09 — orchestrateur de session unifié

**Périmètre** : les 11 listes sont mortes — boot, login, resync, purge et
reset `team_joined` itèrent le registre via `session-orchestrator`. La passe
vérifie les six flux à périmètre constant.

1. `[N]` **Boot authentifié** (ghald, onglet frais) : dashboards/événements
   chargés, toast « Données mises à jour », StatusBar sans « connexion
   perdue » stable (> 3 s). *Toast éphémère : capturer dans la seconde.*
2. `[X]` **Boot visiteur** : **P5**, reload → catalogue recettes seul, pas de
   toast d'erreur, pas de crash console sur les collections privées.
   *(Le logout ne remplace pas P5 : il ne prouve pas le premier boot.)*
3. `[N]` **Login**, volet en ligne : navigation au point de coupe (jamais le
   cache d'un autre compte), toast final selon l'issue réseau.
   `[X]` Variante hors ligne : **P1** avant le login → toast warning « Mode hors
   ligne », session ouverte, PAS d'erreur d'auth.
 RESULT→ "Serveur indiponible"
4. `[N]` **Logout** : retour home visiteur, StatusBar remise à neutre (plus de
   « connexion perdue »), re-login possible.
5. `[X]` **Resync + statut honnête**, deux constats distincts :
   - a. **P1** (PB arrêté) > 30 s, **P4** → « Serveur indisponible » pendant la
     coupure ; relancer PB, **P4** → statut neutre.
    - b. **P3** (SSE mort, HTTP debout), **P4** → le resync réussit, mais le
     statut ne doit JAMAIS afficher « connecté » tant que le SSE n'est pas
     ré-armé. Lever P3, **P4** → statut neutre.
    RESULT → Ok,  mais l'alert error "Erreur : Something went wrong." dans la page repice reste. Les recette n'était et ne sont pas reaffichées. Je ne pense pas que l'affichage des recette aurait du etre bloqué initialement (celles du cache dexies), et l'alert est surement superflue (badge serveur indiponible suffisant), ou alors elle devrait non seulement disparaitre après le resync, ne pas empecher l'affichage, et surtout signaler que d'une façon user friendly (non tech) que c'est servi a partir du cache et donc peut etre stale. Idem dashboard: aucun affichage ormis l'alert "Something went wrong." (la navigation recipe ←→ dashboard ne change rien, toujours que l'alert error affichée → il faut reflechir et décidé ce que permet d'afficher le mode "hors ligne" (que ce soit coupure réseaux ou serveur PB indipo).
6. `[H]` **Login hors-ligne puis retour réseau** (ensureRealtime, critère clé) :
   **P7** ; **P1** → login ghald (warning hors ligne) → relancer PB → **P4** →
   les données rattrapent ET une écriture distante arrive en direct (marion
   modifie un event partagé) — preuve que le SSE s'est ré-armé sans re-login.
 RESULT → non concluant, pour les raisons du point precedents.
7. `[X]` **Team join** (**P7**) : ghald logged, marion invite ghald dans une
   équipe ayant des records ANCIENS (event/doc/matériel/prêt créés avant le
   join) → l'invitation acceptée, les records de l'équipe apparaissent chez
   ghald sans reload (reset curseurs + resync via le registre).

## Ticket 10 — refresh proactif, modale bloquante, statut « Session expirée »

**Périmètre** : la session zombie C4 disparaît — refresh silencieux dans la
marge 7 j (sur 30), modale bloquante sur refus serveur 401/400, statut
`expired` distinct, boot avec token expiré annoncé (identité et cache
conservés). Un échec réseau (status 0) ne doit **jamais** produire de modale :
il reste « Serveur indisponible ».

Préparation : `P6a` pour le refresh, `P6b` pour le refus. La durée de 30 j est
déjà en base (migration `1793575405_users_auth_token_30d`).
30j=2592000

1. `[H]` **Refresh silencieux (marge 7 j)** — **P6a** : durée du token `users`
   à 8 j, re-login ghald, reload → aucun écran d'auth, aucune interruption ;
   console : « Token rafraîchi proactivement » ; l'onglet reste sur sa page,
   données à jour. **Remettre 30 j ensuite.**
2. `[H]` **Refus serveur → modale bloquante** — **P6b** : reload → modale
   « Session expirée » avec bandeau, **croix, backdrop et Escape inopérants** ;
   StatusBar affiche « Session expirée » (distinct de « Connexion perdue »).
3. `[H]` **Échappatoire « Continuer sans compte »** : depuis la modale, cliquer
   → logout propre, caches privés purgés (recettes publiques préservées),
   retour home visiteur ; re-login ensuite possible.
4. `[H]` **Réauth même compte** : depuis la modale, se reconnecter avec le même
   compte → la modale se ferme, l'utilisateur **reste sur sa page** (pas de
   redirection dashboard), resync delta en fond, statut « Session expirée »
   disparaît.
5. `[H]` **Échec réseau ≠ refus** : **P1** puis reload avec une session valide
   → statut « Serveur indisponible », **aucune modale** ; relancer PB puis
   **P4** → statut repasse neutre.
6. `[H]` **Deux navigateurs** (**P7**) : ghald garde une session valide, marion
   a un token mort (**P6b**) → marion voit la modale, ghald continue de
   travailler sans être affecté ; après réauth de marion, les deux sessions
   sont cohérentes.

**RESULT** → je ne parviens pas à effectuer le test: j'ai modifié le tocken duration à 10s dans la console PB (je ne voyais pas comment faire expirer le token du localStorage), mais rien ne semble bloquer sur l'user test Ghald (pas de 'token' en log, pas de toast ou deconnexion...)

## Ticket 11 — tombstones `deletions` (deletes multi-users)

**Périmètre** : un delete serveur (racine ou unitaire) pendant une coupure SSE
se rattrape à la reconnexion sans reload ni fetch complet — la collection
tombstone `deletions` porte le deuil, le canal lib purge la table locale.

> La coupure est **celle de l'observateur** (**P3**), pas du serveur : marion
> doit rester en ligne pour agir. Un `pkill` rendrait la passe impossible — les
> deux clients perdraient le serveur.

1. `[H]` **Delete racine event pendant SSE coupé** — critère clé : ghald ouvre
   un event avec enfants, note les comptes. **P3** sur l'onglet ghald. Marion
   (P7) supprime l'event racine. **P4** sur ghald → l'event et **tous ses
   enfants** disparaissent de la liste sans reload ; aucun fantôme.
 RESULT → pas d'ui pour la suppression d'event (to-ticket)
2. `[H]` **Delete unitaire materiel par un autre user** : ghald et marion voient
   le même materiel d'équipe. **P3** sur ghald, marion supprime le materiel,
   **P4** → il disparaît localement (tombstone `users`/`teams`) sans reload.
3. `[H]` **Purge d'identité** : ghald se déconnecte → la table `deletions`
   locale est vidée (DevTools → IndexedDB, base `enka-db`) ; re-login → fetch
   complet des tombstones visibles, aucune fuite d'un autre compte.
4. `[M]` **Règle API** : probe serveur, **pas** click-through — voir §3.

RESULT → testé sur la suppression de materiel Teams 'Q-click': probleme annexe: erreur lors de la suppression de materiel →
`DELETE
http://localhost:8090/api/collections/materiel/records/l9peip3daznyl2x
[HTTP/1.1 400 Bad Request 2ms]
[pb-sync] remove ROLLBACK materiel/l9peip3daznyl2x Failed to delete record. Make sure that the record is not part of a required relation reference. pb-collection.ts:615:12
Uncaught (in promise) ClientResponseError 400: Failed to delete record. Make sure that the record is not part of a required relation reference.
    ClientResponseError http://localhost:5173/node_modules/.vite/deps/pocketbase.js?v=daffc6eb:4
    send http://localhost:5173/node_modules/.vite/deps/pocketbase.js?v=daffc6eb:1209
    promise callback*send http://localhost:5173/node_modules/.vite/deps/pocketbase.js?v=daffc6eb:1208
    delete http://localhost:5173/node_modules/.vite/deps/pocketbase.js?v=daffc6eb:575
    delete http://localhost:5173/node_modules/.vite/deps/pocketbase.js?v=daffc6eb:641
    remove http://localhost:5173/src/lib/db-sync/pb-collection.ts:605
    deleteMateriel http://localhost:5173/src/lib/stores/MaterielStore.svelte.ts:405`
  alert error (plus de liste sur la page materiel: `Record "l9peip3daznyl2x" was deleted from "materiel"`) → mais au relaod, le materiel est bien supprimé de la liste.
  Pour Ghald P3, apres retablissement du SSE, retour sur l'onglet >30s : le materiel n'est pas supprimé. Console warn: `[pb-sync] deletions: delta filter returned 0, local DB empty — retrying without updated filter`; IDB 'deletions' vide. Log complet au retour sur l'onglet:
  `[sync] Resyncing active stores (reason=visibility)... session-orchestrator.ts:228:11
  [EventsStore] Synchronisation depuis PocketBase... EventsStore.svelte.ts:299:11
  [RecipesStore] Synchronisation depuis PocketBase... RecipesStore.svelte.ts:188:11
  [ProductsStore] syncRevalidate() appelé sans currentEventId ProductsStore.svelte.ts:1775:12
  [pb-sync] events: fetching with filter="updated >= "2026-11-03 10:07:34.216Z"" (localCount=6) pb-collection.ts:306:11
  [pb-sync] recipes: fetching with filter="updated >= "2026-10-22 22:55:04.297Z"" (localCount=458) pb-collection.ts:306:11
  [pb-sync] event_materiel:p8jgh7zqjc0fw1d: fetching with filter="(eventId = "p8jgh7zqjc0fw1d") && updated >= "2026-11-03 11:15:58.601Z"" (localCount=133) pb-collection.ts:306:11
  [pb-sync] materiel: fetching with filter="updated >= "2026-11-03 11:17:12.955Z"" (localCount=104) pb-collection.ts:306:11
  [pb-sync] ingredients: fetching with filter="updated >= "2026-10-20 00:49:53.875Z"" (localCount=845) pb-collection.ts:306:11
  [pb-sync] categories: fetching with filter="updated >= "2026-10-20 00:49:53.928Z"" (localCount=60) pb-collection.ts:306:11
  [pb-sync] teamdocs: fetching with filter="updated >= "2026-11-03 11:16:19.458Z"" (localCount=14) pb-collection.ts:306:11
  [pb-sync] deletions: fetching with filter="updated >= "2000-01-01 00:00:00.000Z"" (localCount=0) pb-collection.ts:306:11
  [pb-sync] deletions: delta filter returned 0, local DB empty — retrying without updated filter pb-collection.ts:326:12
  [pb-sync] events: 1 records synced (since: 2026-11-03 10:07:34) pb-collection.ts:368:11
  [EventsStore] Synchronisation terminée: 6 événements EventsStore.svelte.ts:310:12
  [pb-sync] recipes: 1 records synced (since: 2026-10-22 22:55:04) pb-collection.ts:368:11
  [RecipesStore] Synchronisation terminée: 458 recettes RecipesStore.svelte.ts:199:12
  [NativeTeamsStore] Sync terminé : 3 équipes NativeTeamsStore.svelte.ts:183:12
  [pb-sync] materiel: 1 records synced (since: 2026-11-03 11:17:12) pb-collection.ts:368:11
  [pb-sync] event_materiel: 1 records synced (since: 2026-11-03 11:15:58) pb-collection.ts:368:11
  [pb-sync] categories: 1 records synced (since: 2026-10-20 00:49:53) pb-collection.ts:368:11
  [pb-sync] ingredients: 2 records synced (since: 2026-10-20 00:49:53) pb-collection.ts:368:11
  [RecipeDataStore] Sync terminé: 845 ingrédients RecipeDataStore.svelte.ts:289:12
  [pb-sync] teamdocs: 1 records synced (since: 2026-11-03 11:16:19) pb-collection.ts:368:11
  [TeamdocsStore] Sync terminé : 14 documents TeamdocsStore.svelte.ts:175:12
  [pb-sync] materiel_loan: fetching with filter="updated >= "2026-10-24 13:12:32.401Z"" (localCount=5) pb-collection.ts:306:11
  [pb-sync] deletions: 0 records synced (since: 2000-01-01 00:00:00) pb-collection.ts:368:11
  [pb-sync] materiel_loan: 1 records synced (since: 2026-10-24 13:12:32) pb-collection.ts:368:11
  [MaterielStore] Sync terminé : 104 matériels, 5 emprunts MaterielStore.svelte.ts:275:12
  [sync] All stores resynced successfully`


## Ticket 12 — `reconcile` + unification deletes

**Périmètre** : filet de purge par diff (`reconcile()` lib-internal) sur chaque
fetch exhaustif — session full `sessionCursor` (events, teamdocs, materiel,
materiel_loan) et fetch d'event fenêtré `epochFilter`. `team_left` → purge via
`resetCursorAndSync`. Unification hard-delete : `softDelete` materiels et
`softDeleteRecipe` morts ; les delete materiel et recipes passent par `remove`.

1. `[H]` **Deletes multi-users** — **P7** ; **P3** sur l'onglet marion ; ghald
   supprime le record ; marion recharge la page (SSE toujours bloqué) → le
   record disparaît chez marion.
2. `[H]` **Delete materiel owner → autre client après reload sans SSE** :
   **P3** sur marion, ghald (owner) supprime ; marion recharge → le materiel
   disparaît (tombstone + session full).
3. `[H]` **`team_left` → purge** : **P7**, ghald et marion partagent une équipe
   (events, materiel, prêts). ghald quitte l'équipe. Chez ghald, les rows hors
   nouveau périmètre sont purgées au resync (**P4** → `resetCursorAndSync` →
   fetch exhaustif → reconcile). Chez marion, aucun changement.
4. `[H]` **Prêt/retour materiel** : **P7**, ghald prête du materiel à un event ;
   marion voit le prêt. ghald enregistre le retour ; marion voit le retour
   après reload (SSE bloqué si l'on veut le prouver « sans SSE »). Les
   snapshots `materielName` restent lisibles après hard-delete du materiel.
   *Tranche mono-user déléguable en [N].*
5. `[H]` **Produits virtuels survivent** : après un delete d'event ou un
   `team_left`, un produit virtuel matérialisé localement (id sémantique)
   survit au `reconcile` (exclusion `reconcileExclude`) tant qu'il n'est pas
   (re)servi par le serveur.

## Ticket 13 — bascule `event_todos` (lignes, fin du JSON)

**Périmètre** : la page Tâches lit/écrit la collection `event_todos` (un record
par todo) via `EventTodosStore` — plus aucun read-modify-write sur le JSON
`events.todos` (gelé, ni lu ni écrit). Curseur scoppé `eventId`.

1. `[H]` **Parcours Tâches multi-users** — **P7** : ghald crée une tâche ;
   marion la voit (SSE ou reload). marion coche une tâche ; ghald voit le
   statut à jour. ghald supprime une tâche ; elle disparaît chez marion.
   Aucune perte : records distincts, pas de RMW. *Tranche mono-user
   déléguable en [N].*
  **RESULT** → pas d'ui de suppression de todo (to-ticket). Ok pour le reste.
2. `[H]` **Coche concurrente** — **P7** : ghald et marion cochent deux tâches
   différentes en même temps → les deux statuts persistent (aucun écrasement
   mutuel).
 RESULT → humainement irrealiable / intestable
3. `[N]` **Todos d'archive visibles** — les todos issus du pipeline (base dev)
   sont visibles dans l'UI, groupés par `taskOn` (avant/pendant/après).
   *Compte non figé : le 17 de la première rédaction est périmé (mesuré le
   03-11 : 11 todos sur l'event « Passe navigateur 20-10 », 5 avant / 6
   pendant — le regroupement est le critère, pas le total. Ticket validé par
   la passe du 02-11.)*
4. `[M]` **Import one-shot rejoué** — rejeu contrôlé du script d'import (la
   bascule rouvre sciemment le pipeline) → 0 doublon, ids conservés. **À
   exécuter par l'auteur**, base dev jetable.

## Ticket 14 — merge `contributors` + garde lock du putaside

**Périmètre** : le registre RSVP `contributors` déclare un merge write-side
(union par `id`, local fait foi ; `removeContributor` passe `merge: false`) ;
le putaside (`addRecipeToEvent`) refuse une écriture quand l'event est
verrouillé par un autre utilisateur. `meals` reste RMW sous lock (faux-ami
écarté — backlog data-model).

1. `[H]` **RSVP concurrent** — **P7** + **P3** sur l'onglet marion (elle ne doit
   pas avoir reçu la mise à jour SSE), aucune entrée au registre. Les deux
   répondent à ~1 s d'écart. Les deux entrées persistent, aucune perte.
2. `[H]` **Conflit même-clé** — **P7** + **P3** marion : ghald modifie le
   statut de marion (permissions) puis marion re-répond depuis son cache non
   rafraîchi → la réponse de marion fait foi (local gagne), comportement
   documenté.
3. `[X]` **Putaside pendant édition** — **P7** : ghald ouvre l'édition de
   l'event (verrou tenu). marion met une recette de côté vers cet event →
   message « en cours d'édition par ghald », aucune écriture. ghald sauvegarde
   → aucun fantôme.
 → OK
4. `[N]` **Putaside hors édition** : sans verrou, la recette est mise de côté
   (repas sans date), visible après reload.
→ OKagent
5. `[N]` **Retrait de contributeur** : ghald retire marion ; après reload,
   marion n'apparaît plus dans le registre (pas de résurrection par le merge).

## 3. Vérifications machine

Ce ne sont pas des gestes à l'écran : la preuve est le log du commit, pas une
observation. Comptes du run 01-11, indicatifs — le log fait foi.

| Vérification | Commande | Attendu |
| --- | --- | --- |
| Types + Svelte | `cd svelte-app && bun run check` | 199 fichiers, 0 erreur |
| Suite complète | `cd svelte-app && bun run test` | 120 fichiers / 808 tests, exit 0 |
| Cycles d'import | `bun run check:cycles` | 4 SCC baseline, aucun cycle nouveau |
| Gates par ticket | logs `check-NN*.log`, `tests-NN*.log` dans `/tmp/opencode` | voir le ticket |

**Probe 11.4 — règle API des tombstones** (serveur, pas click-through) :

1. ghald supprime un materiel d'équipe partagée ; récupérer une tombstone :
   `GET /api/collections/deletions/records?filter=(targetId='<id>')`.
   - token de ghald (membre de l'équipe) → 200, tombstone visible ;
   - token de marion hors équipe → 0 item (la règle unique de l'ADR 0006
     s'applique).
2. Suppression en cascade (event + enfants) : le log PocketBase porte
   `Tombstone created without dangling event` — c'est le retry de
   `pb_hooks/tombstones.pb.js` quand la relation `event` pointe déjà vers un
   record supprimé.
