# Click-through — run sync-hardening

> Passe humaine de fin de vague, exécutée le 04-11. **Aucune entrée vérifiée par
> un test ne figure ici** : une assertion qu'un test peut porter va dans la
> suite, pas dans une checklist navigateur (doctrine `AGENTS.md` § Vérification).
> Chaque item restant porte son régime :
>
> - **[N] navigateur seul** — une identité, aucun levier réseau.
> - **[H] humain** — DevTools ou second profil ; utiliser les primitives ci-dessous.
>
> **Jamais deux onglets du même navigateur pour deux identités** (localStorage/Dexie
> partagés). Un changement d'identité se fait **séquentiellement dans le même onglet**,
> avec un seul onglet par profil.
>
> Serveurs : `bun run dev:pb` (8090) puis, dans `svelte-app/`, `bun run dev` (5173).
> Comptes dev : `dev-ghalb@example.org` + `dev-marionael@example.org`, mot de passe
> `REDACTED-DEV-PASSWORD`. Superuser : `dev-qaldek@example.org`.

## 1. Primitives

Voir `../26-11-01_sync-architecture/clickthrough.md` § 1 pour le détail des gestes
(P1 arrêt PB, P2 offline DevTools, P3 blocage `*api/realtime*`, P4 retour d'onglet,
P5 clear site data, P6a/P6b token, P7 deux navigateurs). Les règles d'usage restent
celles du run précédent : jamais deux onglets pour deux identités, un seul onglet par
profil pendant les passes de session.

## 2. D1 — Realtime et identité

1. `[x]` **Logout → login B, même onglet** (critère clé F1) :
   - ghald connecté, données visibles ; logout ;
   - login marion dans le même onglet ;
   - vérifier : aucune donnée de ghald ne s'affiche après la purge ; le SSE de marion
     fonctionne (une écriture de ghald dans un event partagé arrive en direct) ; aucun
     403 dans la console.
   - `RESULT →` ok
2. `[x]` **P3 au boot + reload** (critère F2/CT 07) :
   - P3 actif, reload ; HTTP fonctionne, SSE mort ;
   - vérifier : les données HTTP/cache s'affichent ; un badge « temps réel indisponible »
     (ou l'état décidé en spec) est visible ; pas d'erreur bloquante.
   - Lever P3, P4 : le badge disparaît et un resync rétablit le direct.
   - `RESULT →` ok : le badge realtime off apparaît sans reload. Délai et mécanisme :
     debounce de 3 s sur `onDisconnect` (`DISCONNECT_DEBOUNCE_MS`) côté `pb-realtime`,
     puis verdict de l'orchestrateur (500 ms de debounce, seuil de visibilité 30 s) ;
     au boot sous P3, c'est directement le verdict de session qui tranche. Le retour
     passe par `PB_CONNECT` → resync → verdict.
3. `[!]` **Login hors-ligne puis retour réseau** (P1/P7) :
   - P1, login ghald → session ouverte en mode hors ligne ;
   - relancer PB, P4 ; une écriture de marion dans un event partagé doit arriver en
     direct, sans re-login.
   - `RESULT →` PB relancé → badge « temps réel indisponible » → navigation dashboard
     → « serveur indisponible », qui persiste chez marion, y compris après un purchase
     réussi. Chez ghald, en P1 : badge « temps réel indisponible » → tentative de
     purchase : toast « Erreur lors de la validation rapide: Something went wrong. »
     et toujours « temps réel indisponible », bascule en « serveur indispo » après un
     retour onglet 30 s. Les deux badges disparaissent rapidement après rétablissement
     de PB, mais pas systématiquement (y compris après une interaction PB réussie).
     Les écritures arrivent/se synchronisent sans re-login. PB coupé (P1) : certaines
     interactions échouent sans feedback (attribution d'un store ou d'un who à un
     produit), d'autres affichent un message générique (« Erreur lors de la création
     du produit. Veuillez réessayer. » dans `AddProductModal`).
   - `→` deux défauts distincts : **statut de connectivité** qui ment et ne se
     rétablit pas (issue 21) ; **canal d'erreur d'action** hétérogène et parfois muet
     (backlog `26-11-04_bug_action-error-feedback-heterogeneous`). Le fait que les
     écritures se synchronisent sans re-login est un point vert.
4. `[x]` **Filtre event-scoped** (si T-D1-04 livré) :
   - ouvrir un event A ; en admin ou avec marion, modifier `event_materiel` d'un event B ;
   - vérifier en DevTools → IndexedDB que la row de B n'entre pas dans la table locale
     pendant que A est ouvert.
   - `RESULT →` ok

## 3. D2 — Fetch, curseurs, reconcile

1. `[x]` **`team_left` → purge** (P7) : ghald et marion partagent une équipe ; ghald
   quitte ; chez ghald, les rows hors périmètre disparaissent au resync (P4) ; chez
   marion, aucun changement.
   - `RESULT →` ok
2. `[x]` **Teams fantômes** : retirer ghald d'une équipe côté admin ; reload ; l'équipe
   ne doit pas réapparaître depuis Dexie (P5 si besoin de vider pour comparer).
   - `RESULT →` ok
3. `[x]` **Delete public chez un visiteur** (si T-D2-06 livré) : visiteur (P5), supprimer
   une recette côté admin ; vérifier qu'elle disparaît du catalogue après le mécanisme
   retenu (full/tombstone), ou que la limite est affichée.
   - `RESULT →` ok

## 4. D3 — Lecture, init, erreur, offline

1. `[x]` **Boot hors ligne avec cache** (P5 puis P1/P2) :
   - visiter un event (produits, matériel) en ligne, puis P1/P2 + reload ;
   - vérifier : les données Dexie s'affichent (pas de liste vide), la navigation reste
     possible, une bannière stale discrète est visible.
   - `RESULT →` sans cache et hors ligne, pas d'event — comportement attendu. Avec
     cache, navigation possible et bannière stale ok.
2. `[x]` **P3 + recettes** (CT 5b) :
   - P3 + reload sur la page recettes ;
   - vérifier : le catalogue du cache reste affiché ; pas d'alerte « Something went
     wrong. » qui remplace la liste ; le cas échéant, bannière stale user-friendly.
   - `RESULT →` ok
3. `[x]` **Optimisme visible** :
   - modifier un champ (produit/événement/todo) et observer l'UI avant la confirmation
     serveur (throttling réseau) ;
   - vérifier : la valeur optimiste s'affiche, le rollback se voit en cas d'échec.
   - `RESULT →` ok
4. `[!]` **Init event en échec** :
   - ouvrir une page event avec P1/P2 (fetch en échec), puis rétablir ;
   - vérifier : l'effet retente sans navigation, ou l'utilisateur dispose d'une action
     « réessayer ».
   - `RESULT →` P1 n'empêche pas la navigation (ok) ; P2 → badge « hors ligne », les
     désactivations correctes sont posées sur les pages event. Rétablissement réseau
     et PB → « hors ligne » devient « temps réel indisponible » **alors que le SSE est
     vivant**.
   - `→` issue 21 (handoff `online` + évidence de la veille) et backlog
     `26-11-04_bug_action-error-feedback-heterogeneous`.

## 5. D4 — Écriture, idempotence, erreurs domaine

1. `[x]` **Delete matériel référencé** (F16) :
   - ghald a un matériel prêté à un event ; tenter de le supprimer ;
   - vérifier : message métier lisible, pas de rejet non géré, pas d'alerte générique,
     état local cohérent.
   - `RESULT →` ok

## 6. Gate machine (hors checklist)

`bun run check` (depuis `svelte-app/`), `bun run test`, `bun run check:cycles`,
`bun fmt <fichiers du diff>`. Ces commandes sont la porte d'entrée du commit, pas une
passe humaine : leur résultat vit dans le rapport de run, pas ici.
