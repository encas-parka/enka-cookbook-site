# Avis, notes et historique des recettes

Scope: les collections hors moteur de sync qui portent les avis
(`recipe_reviews`), la projection d'agrégat (`recipe_stats`), l'historique
attribué (`recipe_revisions`) et le résumé quotidien par email. Lire avant de
toucher une de ces collections, ses hooks ou le cron de digest.
Maintenance: mettre à jour avec le schéma ou un contrat de hook ; la décision est
[ADR 0013](adr/0013-recipe-reviews.md). Schéma général et règles :
[pocketbase_collections.md](pocketbase_collections.md) ; flux métier :
[pocketbase-flux-metier.md](pocketbase-flux-metier.md).

## Collections `recipe_reviews` et `recipe_stats` — avis et notes

Feature « avis et notes » ([ADR 0013](adr/0013-recipe-reviews.md)) : un avis unique par `(recette,
utilisateur)` et une projection d'agrégat séparée, pour ne jamais réécrire
`recipes.updated` (le tri « dernières recettes » en dépend).

`recipe_reviews` :

| Champ        | Type                     | Rôle                                                                         |
| ------------ | ------------------------ | ---------------------------------------------------------------------------- |
| `recipe`     | relation mono, requis    | Recette visée ; `cascadeDelete: true`                                        |
| `createdBy`  | relation mono, optionnel | Auteur ; `cascadeDelete: false` ; vidé à la suppression du compte (ADR 0014) |
| `authorName` | texte, max 255           | Snapshot du nom, posé côté serveur                                           |
| `rating`     | nombre entier 0–5        | `0` = pas de note                                                            |
| `comment`    | texte, max 2000          | Texte brut (le `max` est explicite : `0` → 5000)                             |

Index : unique partiel `(recipe, createdBy) WHERE createdBy != ''` (plusieurs
avis anonymisés par recette, unicité conservée pour les avis rattachés) ;
`(recipe, created)` ; `(created)`.

`recipe_stats` :

| Champ         | Type                  | Rôle                                         |
| ------------- | --------------------- | -------------------------------------------- |
| `recipe`      | relation mono, requis | Unique ; `cascadeDelete: true`               |
| `ratingSum`   | nombre entier ≥ 0     | Somme des notes > 0                          |
| `ratingCount` | nombre entier ≥ 0     | Nombre de notes > 0                          |
| `reviewCount` | nombre entier ≥ 0     | Nombre d'avis, notes et commentaires compris |

Index unique sur `recipe`. Une ligne existante est **conservée à zéro** quand le
dernier avis disparaît (`reviewCount = 0` = « pas encore d'avis ») ; une
projection absente n'est pas créée à zéro. Elle est supprimée par cascade avec
la recette.

**Règles spécifiques :**

1. **Lecture des avis** conditionnée au statut de la recette : publique si
   `recipe.draft != true`, réservée aux connectés sinon. `recipe_stats` est
   publique.
2. **Écriture des avis** réservée à l'auteur (`createdBy = auth`), à
   l'exception du delete ouvert au créateur de la recette. `recipe_stats`
   n'accepte aucune écriture cliente (mesuré : `403` sur POST/PATCH/DELETE
   authentifiés) : les hooks serveur la composent.
3. **Pas de sync Dexie** : les deux collections sont hors `syncRegistry`, hors
   des tables `EnkaPB`, et n'émettent pas de tombstone `deletions` — l'absence
   de ligne locale est l'état normal. Elles sont lues à la demande par le
   service `pb-reviews`, avec cache mémoire. La checklist « ajouter une
   collection au sync » ne s'y applique pas.
4. **Purge** : `cleanup-pb.ts` place les deux collections en tête de
   `DYNAMIC_COLLECTIONS`, avant `users` et `recipes` (ce sont elles qui les
   référencent).
5. **Suppression de compte** (ADR 0014) : `createdBy` est optionnel, le hook
   `account-deletion.pb.js` laisse PocketBase vider la relation — l'avis
   survit avec son `authorName` et sa note, `recipe_stats` ne bouge pas (aucun
   hook d'avis ne tourne sur le nettoyage) et l'auteur de la recette peut
   toujours le supprimer. L'Admin UI peut anonymiser un avis à la main
   (`onRecordUpdateRequest` laisse passer `e.hasSuperuserAuth()`).

**Contrat client** : le service lit l'identité dans `pb.authStore.record.id`,
le store d'avis la reçoit par `setIdentity(userId)`. La fiche recette met les
deux à jour dans un effet keyé sur `globalState.userId` (garde de contexte,
`untrack` sur le cache — jamais de boucle), puis recharge « mon avis » : sur un
cache frais, seule la requête personnelle repart. L'orchestration
écriture → agrégat appartient à l'UI : après `save`/`remove`, elle appelle
`RecipeStatsStore.refresh(recipeId)` ; les deux stores s'ignorent. La liste des
recettes réchauffe les agrégats une fois au montage (`ensureLoaded()`) ; chaque
carte lit `recipeStatsStore.get(recipe.id)` dans un dérivé (`SvelteMap`), donc
un chargement tardif remplit les badges sans remontage. Un agrégat absent ou
`ratingCount = 0` n'affiche aucun badge ; `RecipeIndexEntry` et
`recipes.updated` restent intacts.

**Modération et états de chargement.** L'auteur de la recette (`recipe.createdBy`)
voit l'action de suppression sur l'avis d'autrui — jamais sur le sien, que le
formulaire gère —, confirmée par `ConfirmModal`, puis suivie du même
rafraîchissement d'agrégat. Sur la fiche, l'en-tête n'affiche un état vide
(« Pas encore de note », « N avis ») qu'après résolution de `ensureLoaded()` et
de `load()` ; un squelette neutre couvre l'attente, et l'indisponibilité des
stats ne se double pas d'un « Pas encore de note ».

**Hooks serveur** (`pocketbase/pb_hooks/reviews.pb.js`) :

1. **`authorName` est un snapshot serveur** posé à la création depuis le
   compte `createdBy` (nom, puis email, puis chaîne vide) ; une valeur
   soumise par le client est écrasée. Un visiteur lit ce snapshot sans
   pouvoir `expand` l'auteur (la `viewRule` de `users` exige une session).
2. **Seuls `rating` et `comment` sont modifiables** : `onRecordUpdateRequest`
   réinitialise `createdBy`, `recipe` et `authorName` depuis l'original. Un
   update qui viderait l'avis (note ≤ 0 et commentaire blanc après trim) est
   refusé en `400` ; la règle `create` couvre la création et le formulaire
   client désactive déjà l'envoi dans cet état. La garde couvre les updates
   API (superuser compris) ; un `$app.save` interne n'est pas concerné.
3. **`recipe_stats` est recalculée en entier** après chaque create/update/
   delete d'avis, dans la transaction du save (`e.app`, jamais `$app` :
   l'app parente risque le deadlock sur le verrou SQLite). Le recalcul est
   auto-réparateur, paginé au-delà de 1000 avis, et sort sans erreur si la
   recette a déjà disparu (cascade). Une ligne à zéro est mise à jour mais
   jamais créée : la projection n'existe que s'il reste un avis.

Preuve runtime des trois garanties (authorName, garde d'identité, agrégat,
modération, brouillon, cascade) : `scripts_dev/probe-reviews.ts`, à lancer sur
une copie jetable de `pb_data` (port ≠ 8090, procédure en tête du script).

**Résumé quotidien (cron `review_digest`)** :

- Cron `0 7 * * *`, heure du serveur. Il ne s'exécute que si
  `ENKA_REVIEW_DIGEST_ENABLED=1` ; sans le flag, le handler sort avant de
  charger ses helpers — aucun email possible depuis un serveur de dev.
  `ENKA_BASE_URL` fournit les liens des emails (repli prod bruyant, cf.
  `getBaseUrl`), et le `TZ` du conteneur décide de l'heure réelle du run.
- Un run couvre les comptes à email réel **et à préférence active**
  (`notifyRecipeReviews = true`) : un seul email par auteur et par jour,
  groupé par recette, avis de l'auteur exclus. Les comptes sans email
  (migration) ne sont jamais notifiés ; les comptes à préférence désactivée
  sont ignorés (aucun email, aucune requête d'avis, aucune écriture).
- Curseur `users.recipeReviewsNotifiedAt`, écrit au **début du run**
  (`runStart`) pour les comptes à préférence active : avancé quand un email
  part ou quand il n'y a aucun avis ; **non avancé** sur échec du mailer, sous
  ses deux formes — retour `{ ok: false }` et exception levée par
  `getSenderAddress` (hors du `try` de `sendEmail`). Un curseur absent ou
  illisible est traité comme `runStart` : aucun rattrapage historique massif.
  Le toggle de « Mon compte » remet le curseur à maintenant à l'activation ;
  une activation hors UI avec un curseur absent ne rattrape donc pas
  l'historique.
- Sémantique « au moins une fois » : un échec d'envoi repart au run suivant ;
  un doublon reste possible si l'écriture du curseur échoue après un envoi
  réussi.
- La sélection, le groupement et la construction sont purs
  (`lib/review-digest.js`) ; l'orchestration testable vit dans
  `lib/review-digest-runner.js` (reçoit `app`, `mailer`, `digest`, `baseUrl`,
  `now`, `enabled`) et le handler reste mince. Preuve runtime :
  `scripts_dev/probe-review-digest.ts` (instance jetable, faux mailer, aucun
  SMTP réel).
- Déploiement : le flag, `ENKA_BASE_URL`, l'expéditeur SMTP et le `TZ` du
  conteneur relèvent de la checklist S2 (point S2-8) du plan de migration,
  pas de ce document.

## Collection `recipe_revisions` — historique attribué

Une ligne par update de contenu d'une recette, écrite par le hook serveur
`recipe-revisions.pb.js`. Hors sync Dexie, pas de tombstone (ADR 0006) ;
lecture à la demande, cache TTL côté client (précédent ADR 0013).

| Champ      | Type                     | Rôle                                                                                                                                                |
| ---------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipeId` | relation mono, requis    | Recette révisée ; `cascadeDelete: true` (l'historique meurt avec elle)                                                                              |
| `userId`   | relation mono, optionnel | Personne qui a écrasé cette version ; `cascadeDelete: false` — la suppression de compte nullifie l'attribution sans détruire l'historique (ADR 0014) |
| `snapshot` | json, requis             | **Contenu seul** : exclut `createdBy`, `permissionWrite`, `eventIds` et les champs système/autodate — un revert ne peut jamais restaurer des droits |
| `created`  | autodate                 | Horodatage du remplacement                                                                                                                          |

Index `(recipeId, created)`. Règles : `list`/`view` = `@request.auth.id != ""` ;
`create`/`update`/`delete` = `null` (hook serveur seulement ; un POST client
répond 403).

Le snapshot est l'**état avant remplacement** : la version qui vient d'être
écrasée. La première modification capture donc l'état de création, et la
version actuelle reste portée par la recette — elle n'apparaît jamais dans
l'historique. `created` est l'heure du remplacement et `userId` son auteur.
L'UI liste les versions antérieures, les compare au contenu actuel et
n'offre le revert que dans le panneau de comparaison.

Un update limité aux champs de droits ne crée pas de révision ; le revert
(update de contenu ordinaire) stocke d'abord l'état qu'il remplace, puis
restaure la version choisie. Les écritures superuser (Admin UI, imports) ne
créent rien. L'écriture est best-effort : un échec de révision est journalisé,
il ne refuse jamais l'update de contenu.
