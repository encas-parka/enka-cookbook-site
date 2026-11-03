# Click-through — run sync-hardening

> Passe humaine de fin de vague. Les critères restent `[ ]` tant que la passe n'est pas
> faite. Chaque item porte son régime :
>
> - **[N] navigateur seul** — une identité, aucun levier réseau, délégable à un agent outillé.
> - **[H] humain** — DevTools ou second profil ; utiliser les primitives ci-dessous.
> - **[M] machine** — commande ou probe, pas un geste à l'écran.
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

1. `[ ]` **Logout → login B, même onglet** (critère clé F1) :
   - ghald connecté, données visibles ; logout ;
   - login marion dans le même onglet ;
   - vérifier : aucune donnée de ghald ne s'affiche après la purge ; le SSE de marion
     fonctionne (une écriture de ghald dans un event partagé arrive en direct) ; aucun
     403 dans la console.
   - `RESULT →`
2. `[ ]` **P3 au boot + reload** (critère F2/CT 07) :
   - P3 actif, reload ; HTTP fonctionne, SSE mort ;
   - vérifier : les données HTTP/cache s'affichent ; un badge « temps réel indisponible »
     (ou l'état décidé en spec) est visible ; pas d'erreur bloquante.
   - Lever P3, P4 : le badge disparaît et un resync rétablit le direct.
   - `RESULT →`
3. `[ ]` **Login hors-ligne puis retour réseau** (P1/P7) :
   - P1, login ghald → session ouverte en mode hors ligne ;
   - relancer PB, P4 ; une écriture de marion dans un event partagé doit arriver en
     direct, sans re-login.
   - `RESULT →`
4. `[ ]` **Filtre event-scoped** (si T-D1-04 livré) :
   - ouvrir un event A ; en admin ou avec marion, modifier `event_materiel` d'un event B ;
   - vérifier en DevTools → IndexedDB que la row de B n'entre pas dans la table locale
     pendant que A est ouvert.
   - `RESULT →`
5. `[ ]` **403 deux onglets** (invariant documenté) :
   - reproduire le 403 `current and previous request authorization don't match` ;
   - vérifier le comportement attendu après la spec (fermeture/reconnexion, pas de
     session zombie).
   - `RESULT →`

## 3. D2 — Fetch, curseurs, reconcile

1. `[M]` **Event J-120 conservé** : test unitaire `pb-collection-reconcile` avec un event
   local hors fenêtre et un event serveur récent ; l'ancien survit.
2. `[ ]` **`team_left` → purge** (P7) : ghald et marion partagent une équipe ; ghald
   quitte ; chez ghald, les rows hors périmètre disparaissent au resync (P4) ; chez
   marion, aucun changement.
   - `RESULT →`
3. `[ ]` **Teams fantômes** : retirer ghald d'une équipe côté admin ; reload ; l'équipe
   ne doit pas réapparaître depuis Dexie (P5 si besoin de vider pour comparer).
   - `RESULT →`
4. `[ ]` **Delete public chez un visiteur** (si T-D2-06 livré) : visiteur (P5), supprimer
   une recette côté admin ; vérifier qu'elle disparaît du catalogue après le mécanisme
   retenu (full/tombstone), ou que la limite est affichée.
   - `RESULT →`
5. `[ ]` **Concurrence** (difficile, [H]) : provoquer un fetch lent (DevTools throttling)
   et une écriture pendant le fetch ; vérifier qu'aucune donnée plus récente n'est perdue
   ni écrasée à l'écran.
   - `RESULT →`

## 4. D3 — Lecture, init, erreur, offline

1. `[ ]` **Boot hors ligne avec cache** (P5 puis P1/P2) :
   - visiter un event (produits, matériel) en ligne, puis P1/P2 + reload ;
   - vérifier : les données Dexie s'affichent (pas de liste vide), la navigation reste
     possible, une bannière stale discrète est visible.
   - `RESULT →`
2. `[ ]` **Erreur collante** (P1 puis retour) :
   - provoquer une erreur réseau sur une page, puis rétablir ;
   - vérifier : l'alerte disparaît, le contenu revient, aucune alerte globale ne reste
     sur une autre page.
   - `RESULT →`
3. `[ ]` **P3 + recettes** (CT 5b) :
   - P3 + reload sur la page recettes ;
   - vérifier : le catalogue du cache reste affiché ; pas d'alerte « Something went
     wrong. » qui remplace la liste ; le cas échéant, bannière stale user-friendly.
   - `RESULT →`
4. `[ ]` **Optimisme visible** :
   - modifier un champ (produit/événement/todo) et observer l'UI avant la confirmation
     serveur (throttling réseau) ;
   - vérifier : la valeur optimiste s'affiche, le rollback se voit en cas d'échec.
   - `RESULT →`
5. `[ ]` **Init event en échec** :
   - ouvrir une page event avec P1/P2 (fetch en échec), puis rétablir ;
   - vérifier : l'effet retente sans navigation, ou l'utilisateur dispose d'une action
     « réessayer ».
   - `RESULT →`

## 5. D4 — Écriture, idempotence, erreurs domaine

1. `[ ]` **Delete matériel référencé** (F16) :
   - ghald a un matériel prêté à un event ; tenter de le supprimer ;
   - vérifier : message métier lisible, pas de rejet non géré, pas d'alerte générique,
     état local cohérent.
   - `RESULT →`
2. `[ ]` **Group purchase partiel** :
   - provoquer l'échec du second lot (P2 au bon moment ou faux serveur) ;
   - vérifier : pas de faux succès, compteurs exacts, pas de doublon au retry.
   - `RESULT →`
3. `[ ]` **Retry sans doublon** :
   - couper la réponse après envoi (P2 juste après le clic), re-soumettre ;
   - vérifier : une seule ligne créée (id client).
   - `RESULT →`
4. `[M]` **Batch multi-collections** : test unitaire d'échec sur la seconde collection ;
   rollback ou résultat partiel explicite.

## 6. Vérifications machine

| Vérification | Commande | Attendu |
|---|---|---|
| Types + Svelte | `cd svelte-app && bun run check` | 0 erreur |
| Suite complète | `cd svelte-app && bun run test` | exit 0 |
| Cycles | `bun run check:cycles` | aucun cycle runtime nouveau |
| Format | `bun fmt <fichiers>` | périmètre du diff |

Logs de tests : `/tmp/opencode/` (un run par question, puis `grep`/`tail`).

## 7. Requalification de l'ancien click-through

- **CT 11 (delete matériel)** : le 400 `required relation` avait invalidé la passe SSE.
  Rejouer le scénario sur un matériel **non référencé** après D4.
- **CT 10 (token)** : utiliser `P6b` (localStorage) ou une durée serveur réellement
  courte ; noter la procédure exacte dans le `RESULT`.
- **CT 09.5b** : rejouer après D3 ; le critère est « contenu du cache affiché + bannière
  stale », pas « aucune erreur ».
