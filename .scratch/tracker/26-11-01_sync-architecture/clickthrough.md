# Click-through — passes humaines du run 07-15

> Passe de validation à l'écran, à faire en fin de lot (ou au portal de
> chaque ticket). Les critères click-through des tickets restent `[ ]` tant
> que la passe n'est pas faite. Deux navigateurs/profiles réels si
> multi-users — **jamais deux onglets du même profil** (mono-identité :
> localStorage/Dexie partagés, le login de l'un purge le cache de l'autre).
> Serveurs : `bun run dev:pb` (8090) puis, dans `svelte-app/`, `bun run dev`
> (5173). Comptes dev : `dev-ghalb@example.org` + `dev-marionael@example.org`,
> mot de passe `REDACTED-DEV-PASSWORD`.

## Ticket 07 — resync event_materiel scoppé

**Flux** : les rows `event_materiel` de l'event actif se rattrapent au retour
réseau, sans reload.

1. Se connecter (ghald), ouvrir une page event avec des materiels d'event —
   noter le compte affiché.
2. Couper PocketBase (`pkill pocketbase`).
3. Pendant la coupure, faire apparaître un nouvel apport sur cet event,
   au choix :
   - **Variante A (un seul navigateur)** : injecter une row dans
     `pocketbase/pb_data/data.db` (sqlite CLI ou `python3` + module sqlite3) —
     cloner une row existante de la table `event_materiel` de cet event,
     nouvel id, `updated` frais. Base dev jetable.
   - **Variante B (deux navigateurs)** : dans le second navigateur/profile,
     marion ouvre le même event et ajoute un item.
4. Relancer `bun run dev:pb`.
5. Attendre la reconnexion SSE (ou masquer l'onglet ghald > 30 s puis le
   réactiver — `visibilitychange` déclenche le resync).
6. **Attendu sans reload** : la nouvelle row apparaît dans la liste.

## Ticket 08 — registre (à périmètre constant)

Boot authentifié / boot visiteur / login / logout / resync : comportement
identique à l'avant-ticket (le registre coexiste, les listes pilotent encore).
Rien de nouveau à l'écran — passe légère de non-régression si le lot 07-08
est passé d'un coup. *(Repassée sous orchestrateur au 09 ci-dessous.)*

## Ticket 09 — orchestrateur de session unifié

**Périmètre** : les 11 listes sont mortes — boot, login, resync, purge et
reset `team_joined` itèrent le registre via `session-orchestrator`. La passe
vérifie les six flux à périmètre constant, deux navigateurs pour le team join.

1. **Boot authentifié** (ghald, onglet frais) : dashboards/événements
   chargés, toast « Données mises à jour » ; StatusBar sans « connexion
   perdue » stable (> 3 s).
2. **Boot visiteur** (session vide) : catalogue recettes seul, pas de toast
   d'erreur, pas de crash console sur les collections privées.
3. **Login** : navigation au point de coupe (jamais le cache d'un autre
   compte), toast final selon l'issue réseau. Variante honnête : couper PB
   avant le login → toast warning « Mode hors ligne », session ouverte, PAS
   d'erreur d'auth.
4. **Logout** : retour home visiteur, StatusBar remise à neutre (plus de
   « connexion perdue »), re-login possible.
5. **Resync + statut honnête** : couper PB > 30 s, réactiver l'onglet →
   « Serveur indisponible » pendant la coupure ; relancer PB puis masquer
   > 30 s / réactiver → statut repasse neutre. Un resync qui réussit pendant
   que le SSE est mort ne doit JAMAIS afficher « connecté » (couper PB,
   attendre le toast/latence, observer : le statut reste « indisponible »).
6. **Login hors-ligne puis retour réseau** (ensureRealtime, critère clé) :
   couper PB → login (warning hors ligne) → relancer PB → masquer l'onglet
   30 s et le réactiver (ou attendre `online`) → les données rattrapent ET
   une écriture distante arrive en direct (variante B : marion modifie un
   event partagé) — preuve que le SSE s'est ré-armé sans re-login.
7. **Team join** (deux navigateurs) : ghald logged, marion invite ghald dans
   une équipe ayant des records ANCIENS (event/doc/matériel/prêt créés avant
   le join) → l'invitation acceptée, les records de l'équipe apparaissent
   chez ghald sans reload (reset curseurs + resync via le registre).

*(les entrées 10-15 s'ajoutent à mesure des portals)*

## Ticket 10 — refresh proactif, modale bloquante, statut « Session expirée »

**Périmètre** : la session zombie C4 disparaît — refresh silencieux dans la
marge 7 j (sur 30), modale bloquante sur refus serveur 401/400, statut
`expired` distinct, boot avec token expiré annoncé (identité et cache
conservés). Un échec réseau (status 0) ne doit **jamais** produire de modale :
il reste « Serveur indisponible ».

Préparation : la durée du token `users` passe à 30 j (migration
`1793575405_users_auth_token_30d`). Pour rejouer l'expiration sans attendre
30 j, écrire un token mort dans le localStorage du profil visé (ou utiliser
DevTools → Application → Local Storage → clé `pocketbase_auth`, champ
`token` remplacé par un JWT expiré), puis recharger.

1. **Refresh silencieux (marge 7 j)** — critère clé : poser un token dont
   `exp` tombe dans 7 j (< 7 jours restants), recharger → aucun écran
   d'auth, aucune interruption ; console : « Token rafraîchi
   proactivement » ; l'onglet reste sur sa page, données à jour.
2. **Refus serveur → modale bloquante** : poser un token expiré (ou
   révoqué), recharger → modale « Session expirée » avec bandeau, **croix,
   backdrop et Escape inopérants** ; StatusBar affiche « Session expirée »
   (distinct de « Connexion perdue »).
3. **Échappatoire « Continuer sans compte »** : depuis la modale, cliquer →
   logout propre, caches privés purgés (recettes publiques préservées),
   retour home visiteur ; re-login ensuite possible.
4. **Réauth même compte** : depuis la modale, se reconnecter avec le même
   compte → la modale se ferme, l'utilisateur **reste sur sa page** (pas de
   redirection dashboard), resync delta en fond (les données à jour
   arrivent sans reload) ; statut « Session expirée » disparaît.
5. **Échec réseau ≠ refus** : couper PocketBase puis recharger avec une
   session valide → statut « Serveur indisponible », **aucune modale** ;
   relancer PB puis masquer > 30 s / réactiver → statut repasse neutre.
6. **Deux navigateurs** (session expirée d'un côté, active de l'autre) :
   ghald garde une session valide, marion a un token mort → marion voit la
   modale, ghald continue de travailler sans être affecté ; après réauth de
   marion, les deux sessions sont cohérentes.

## Ticket 11 — tombstones `deletions` (deletes multi-users)

**Périmètre** : un delete serveur (racine ou unitaire) pendant une coupure SSE
se rattrape à la reconnexion sans reload ni fetch complet — la collection
tombstone `deletions` porte le deuil, le canal lib purge la table locale.
Deux navigateurs/profils réels distincts (ghald + marion), jamais deux onglets
du même profil (mono-identité). Serveurs : `bun run dev:pb` (8090) puis, dans
`svelte-app/`, `bun run dev` (5173).

1. **Delete racine event pendant SSE coupé** — critère clé : ghald ouvre un
   event avec enfants (products, purchases, event_materiel, teamdocs), note
   les comptes affichés. Couper PocketBase (`pkill pocketbase`). Pendant la
   coupure, marion (second navigateur) supprime l'event racine. Relancer PB,
   attendre la reconnexion SSE (ou masquer l'onglet > 30 s / réactiver) →
   l'event et **tous ses enfants** disparaissent de la liste de ghald sans
   reload ; aucun fantôme ne reste.
2. **Delete unitaire materiel par un autre user** : ghald et marion voient le
   même materiel d'équipe. ghald coupe PB. marion supprime le materiel. ghald
   relance, reconnecte → le materiel disparaît localement (tombstone
   `users`/`teams` visible) sans reload.
3. **Purge d'identité** : ghald se déconnecte → la table `deletions` locale
   est vidée (DevTools IndexedDB, base `enka-db`) ; re-login → fetch complet
   des tombstones visibles, aucune fuite d'un autre compte.
4. **Règle API** (probe serveur, pas click-through) : une tombstone n'est
   lisible que par les mêmes gens qui voyaient le record vivant — le probe PB
   confirme le 400 sur relation pendante et la règle unique (ADR 0006).
   Horizon 90 j : cron `purge_deletions` côté serveur (batch 500), vérifié par
   le hook au boot, pas en click-through.
5. **Gate** : `bun run check` (198 fichiers, 0 erreur, 0 warning) + suite
   complète UNE fois (111 fichiers / 755 tests, exit 0) — logs
   `/tmp/opencode/check-11-tombstones.log` et
   `/tmp/opencode/tests-11-tombstones.log`.

## Ticket 12 — `reconcile` + unification deletes

**Périmètre** : filet de purge par diff (`reconcile()` lib-internal) exécuté
sur chaque fetch exhaustif par construction — session full des collections
`sessionCursor` (events, teamdocs, materiel, materiel_loan) et fetch complet
d'event fenêtré `epochFilter`. Purge des rows locales absentes de la réponse
avec exclusions explicites (produits virtuels locaux). `team_left` → purge via
`resetCursorAndSync` (reset curseur + fetch exhaustif → reconcile). Unification
hard-delete : `softDelete` materiels et `softDeleteRecipe` morts ; les delete
materiel et recipes passent par `remove` (hard + tombstone). Deux navigateurs
réels distincts pour le multi-users.

1. **Deletes multi-users deux navigateurs** — critère clé : ghald (navigateur 1)
   et marion (navigateur 2) voient le même event / materiel / recette partagé.
   ghald supprime le record. marion recharge la page (sans SSE) → le record
   disparaît chez marion.
2. **Delete materiel owner → autre client après reload sans SSE** : ghald
   (owner) supprime le materiel. marion recharge → le materiel disparaît sans
   SSE actif (tombstone + session full).
3. **`team_left` → purge** : ghald et marion partagent une équipe (events,
   materiel, prêts). ghald quitte l'équipe. Chez ghald, les rows hors nouveau
   périmètre sont purgées au resync (`resetCursorAndSync` → fetch exhaustif →
   reconcile). Chez marion, aucun changement.
4. **Prêt/retour materiel** : ghald prête du materiel à un event ; marion voit
   le prêt. ghald enregistre le retour ; marion voit le retour après reload.
   Les snapshots `materielName` restent lisibles après hard-delete du materiel.
5. **Produits virtuels survivent** : après un delete d'event ou un team_left, un
   produit virtuel matérialisé localement (id sémantique) survit au `reconcile`
   (exclusion `reconcileExclude`) tant qu'il n'est pas (re)servi par le serveur.
6. **Gate** : `bun run check` complet + suite complète UNE fois — logs
   `/tmp/opencode/check-12-reconcile.log` et
   `/tmp/opencode/tests-12-reconcile.log`.

## Ticket 13 — bascule `event_todos` (lignes, fin du JSON)

**Périmètre** : la page Tâches lit/écrit la collection `event_todos` (un record
par todo) via `EventTodosStore` — plus aucun read-modify-write sur le JSON
`events.todos` (gelé, ni lu ni écrit). Curseur scoppé `eventId` comme
`event_materiel`. Deux navigateurs réels distincts pour le multi-users.

1. **Parcours Tâches multi-users** — ghald (navigateur 1) et marion (navigateur 2)
   voient le même event. ghald crée une tâche ; marion la voit (SSE ou reload).
   marion coche une tâche ; ghald voit le statut à jour. ghald supprime une
   tâche ; elle disparaît chez marion. Aucune perte : records distincts, pas de
   RMW.
2. **Coche concurrente** — ghald et marion cochent deux tâches différentes en
   même temps → les deux statuts persistent (aucun écrasement mutuel).
3. **Todos d'archive visibles** — les 17 todos issus du pipeline (base dev) sont
   visibles dans l'UI, groupés par `taskOn` (avant/pendant/après).
4. **Import one-shot rejoué** — rejeu contrôlé du script d'import (la bascule
   rouvre sciemment le pipeline) → 0 doublon, ids conservés. À exécuter par
   l'auteur, base dev jetable.
5. **Gate** : `bun run check` complet + suite complète UNE fois — logs
   `/tmp/opencode/tests-13-event-todos.log` (déjà vert au run 13 : 113/773).

## Ticket 14 — merge `contributors` + garde lock du putaside (02-11)

**Périmètre** : le registre RSVP `contributors` déclare un merge write-side
(union par `id`, local fait foi ; `removeContributor` passe `merge: false`) ;
le putaside (`addRecipeToEvent`) refuse une écriture quand l'event est
verrouillé par un autre utilisateur. `meals` reste RMW sous lock (faux-ami
écarté — backlog data-model). Deux navigateurs réels distincts pour le
multi-users.

1. **RSVP concurrent** — ghald (navigateur 1) et marion (navigateur 2) sur le
   même event, aucune entrée au registre. Les deux répondent à ~1 s d'écart
   (marion depuis une page ouverte avant le SSE). Les deux entrées persistent,
   aucune perte.
2. **Conflit même-clé** — ghald modifie le statut de marion (permissions) puis
   marion re-répond depuis un cache non rafraîchi : la réponse de marion fait
   foi (local gagne), comportement documenté.
3. **Putaside pendant édition** — ghald ouvre l'édition de l'event (verrou
   tenu). marion met une recette de côté vers cet event → message « en cours
   d'édition par ghald », aucune écriture. ghald sauvegarde → aucun fantôme.
4. **Putaside hors édition** — sans verrou, la recette est mise de côté (repas
   sans date), visible chez ghald après reload.
5. **Retrait de contributeur** — ghald retire marion ; après reload, marion
   n'apparaît plus dans le registre (pas de résurrection par le merge).
6. **Gate** : check complet + suite complète UNE fois — logs
   `/tmp/opencode/check-14.log`, `/tmp/opencode/tests-14-merge-strategies.log`
   (118 fichiers / 799 tests, exit 0).
