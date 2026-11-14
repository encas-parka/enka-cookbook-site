# Spec — Avis et notes sur les recettes

Status: ready-for-agent

> Spec scratch de première implémentation, issue de la discussion de conception.
> Les décisions durables (modèle d'avis, projection `recipe_stats`, lecture à la
> demande) seront reversées dans un ADR et dans `docs/` au moment de
> l'implémentation. Le pouce up est explicitement différé.

## Problem Statement

Les recettes sont lisibles publiquement, mais l'application ne permet pas de
capitaliser sur leur usage réel :

- Un visiteur ou un membre ne peut pas dire qu'il a testé une recette, proposer
  une adaptation, ou signaler un problème.
- L'auteur d'une recette n'a aucun retour sur la façon dont elle est reçue et
  utilisée.
- Les notes ne peuvent pas être agrégées sans parcourir tous les avis ; une
  liste de recettes ne peut donc pas afficher une moyenne sans requête
  supplémentaire par recette.
- Le seul email existant est l'invitation ; il n'y a pas de boucle de
  notification sur le contenu publié.
- Ouvrir les écritures aux visiteurs est exclu : il faut un modèle **public en
  lecture, authentifié en écriture**.
- Les avis ne doivent ni alourdir le boot, ni ajouter une collection Dexie, ni
  faire grossir le payload de synchronisation des recettes.

Le besoin couvre deux gestes qui vont souvent ensemble — laisser une note et
laisser un commentaire — sans imposer deux parcours distincts à l'utilisateur.

## Solution

Un **avis** unique par couple `(recette, utilisateur)`, portant une note
optionnelle de 1 à 5 et un commentaire optionnel. L'utilisateur peut modifier ou
supprimer son avis ; l'auteur de la recette peut supprimer un avis sur sa
recette. Tout le monde peut lire les avis, mais seul un utilisateur authentifié
peut en écrire.

La moyenne et le nombre de notes sont projetés dans une petite collection
`recipe_stats`, écrite uniquement par hook serveur. Cette projection évite de
toucher `recipes.updated` et de déclencher un refetch de la recette complète à
chaque note, tout en restant publique en lecture.

Les avis et les stats sont chargés **à la demande**, en mémoire, sans Dexie :

- les stats sont chargées une fois par onglet dans un store mémoire partagé,
  puis réutilisées par toutes les pages ;
- les avis sont chargés par recette ouverte, avec un cache mémoire court ;
- un rechargement de page vide ces caches ; ils ne sont ni persistants, ni
  partagés entre onglets, ni disponibles hors ligne.

Un **résumé quotidien opt-in** est envoyé à l'auteur de la recette, une fois par
jour et par auteur, uniquement s'il y a de nouveaux avis. La préférence se règle
dans la page « Mon compte ».

Le pouce up sur les avis est hors périmètre de cette première implémentation.

```mermaid
sequenceDiagram
    participant V as Visiteur
    participant U as Utilisateur connecté
    participant App as SPA
    participant PB as PocketBase
    participant Hook as Hook agrégat

    V->>App: ouvre une recette
    App->>PB: GET recipe_stats (public)
    App->>PB: GET recipe_reviews (public)
    PB-->>App: moyenne + avis
    U->>App: note + commentaire
    App->>PB: create/update recipe_reviews
    PB->>Hook: after create/update (même transaction)
    Hook->>PB: recompute recipe_stats
    PB-->>App: avis enregistré
    App->>PB: GET recipe_stats (rafraîchi)
```

## User Stories

1. En tant que visiteur, je veux voir la note moyenne et le nombre de notes
   d'une recette, pour me faire une idée avant de la cuisiner.
2. En tant que visiteur, je veux lire les avis d'une recette, pour profiter de
   l'expérience des autres.
3. En tant que visiteur, je veux voir le nom de l'auteur d'un avis, pour savoir
   d'où vient le retour.
4. En tant que visiteur, je veux voir la date d'un avis, pour juger de sa
   fraîcheur.
5. En tant que visiteur, je veux un bouton clair pour me connecter si je veux
   laisser un avis, pour ne pas chercher où commencer.
6. En tant que visiteur, je veux que les avis d'un brouillon ne me soient pas
   montrés, pour ne pas exposer un travail en cours.
7. En tant que visiteur, je veux que les avis soient masqués à l'impression,
   pour que la fiche recette imprimée reste propre.
8. En tant que visiteur, je veux voir un état vide explicite quand une recette
   n'a pas encore d'avis, pour comprendre qu'il n'y a rien à lire.
9. En tant que membre connecté, je veux laisser une note sans commentaire, pour
   donner un retour rapide.
10. En tant que membre connecté, je veux laisser un commentaire sans note, pour
    partager une astuce ou une remarque.
11. En tant que membre connecté, je veux faire les deux dans un seul formulaire,
    pour n'avoir qu'un geste à faire.
12. En tant que membre connecté, je veux retrouver mon avis prérempli quand je
    reviens sur la recette, pour le modifier sans le recréer.
13. En tant que membre connecté, je veux modifier ma note, pour que la moyenne
    reflète mon avis actuel.
14. En tant que membre connecté, je veux modifier mon commentaire, pour corriger
    ou compléter ce que j'ai écrit.
15. En tant que membre connecté, je veux supprimer mon avis, pour le retirer si
    je change d'avis.
16. En tant que membre connecté, je veux voir mon avis épinglé dans la liste,
    pour le distinguer de ceux des autres.
17. En tant que membre connecté, je veux voir la moyenne se mettre à jour après
    mon avis, pour constater l'effet de ma contribution.
18. En tant que membre connecté, je veux être empêché d'envoyer un avis vide,
    pour éviter les entrées sans contenu.
19. En tant que membre connecté, je veux un seul avis par recette, pour éviter
    les doublons et le spam.
20. En tant que membre connecté, je veux pouvoir commenter ma propre recette,
    pour ajouter un retour d'usage ou une précision.
21. En tant que membre connecté, je veux lire les avis d'un brouillon, pour
    discuter d'une recette en cours de travail avec les autres membres.
22. En tant que membre connecté, je veux être averti clairement si l'écriture
    échoue, pour ne pas croire que mon avis est enregistré.
23. En tant que membre connecté, je veux être refusé poliment hors ligne, pour
    ne pas perdre mon texte sans explication.
24. En tant qu'auteur de recette, je veux recevoir un email quand quelqu'un
    laisse un avis sur ma recette, pour réagir et remercier.
25. En tant qu'auteur de recette, je veux recevoir un résumé quotidien plutôt
    qu'un email par avis, pour ne pas être submergé.
26. En tant qu'auteur de recette, je veux activer ou désactiver ce résumé dans
    mon compte, pour garder la main sur mes emails.
27. En tant qu'auteur de recette, je veux ne recevoir un email que s'il y a de
    l'activité, pour ne pas recevoir de message vide.
28. En tant qu'auteur de recette, je veux que mes propres avis ne me soient pas
    notifiés, pour ne pas m'envoyer un email à moi-même.
29. En tant qu'auteur de recette, je veux un lien direct vers la recette dans
    l'email, pour ouvrir le contexte en un clic.
30. En tant qu'auteur de recette, je veux pouvoir supprimer un avis
    inapproprié sur ma recette, pour modérer sans passer par l'admin.
31. En tant qu'auteur de recette, je veux que le résumé ne répète pas les avis
    déjà envoyés, pour ne pas relire deux fois la même chose.
32. En tant qu'auteur de recette, je veux que le résumé soit lisible sur mobile,
    pour le consulter rapidement.
33. En tant que mainteneur, je veux que la moyenne reste correcte après création,
    modification et suppression d'un avis, pour que l'affichage soit fiable.
34. En tant que mainteneur, je veux que l'agrégat soit écrit uniquement côté
    serveur, pour qu'un client ne puisse pas le falsifier.
35. En tant que mainteneur, je veux un index unique sur `(recipe, createdBy)`,
    pour rendre les doublons impossibles au niveau de la base.
36. En tant que mainteneur, je veux un index de lecture `(recipe, created)`,
    pour que la liste des avis reste rapide.
37. En tant que mainteneur, je veux que `recipes.updated` ne soit pas modifié
    par une note, pour préserver le sens de « dernières recettes » et la date
    de modification affichée.
38. En tant que mainteneur, je veux que les stats soient publiques en lecture,
    pour que les visiteurs voient la moyenne sans compte.
39. En tant que mainteneur, je veux que les avis soient publics en lecture mais
    authentifiés en écriture, pour garder la consultation ouverte sans ouvrir
    le spam.
40. En tant que mainteneur, je veux un nom d'auteur dénormalisé dans l'avis,
    pour que les visiteurs voient un nom sans pouvoir lire la collection
    `users`.
41. En tant que mainteneur, je veux empêcher un client de déplacer un avis vers
    une autre recette ou d'en changer l'auteur, pour garder l'identité stable.
42. En tant que mainteneur, je veux que le store de stats survive aux
    navigations dans le même onglet, pour éviter un refetch à chaque page.
43. En tant que mainteneur, je veux que le store de stats se recharge après un
    avis, pour que la moyenne soit immédiatement à jour.
44. En tant que mainteneur, je veux que la liste des recettes puisse afficher
    une note sans table Dexie supplémentaire, pour ne pas alourdir
    l'architecture de sync.
45. En tant que mainteneur, je veux que le reset de la base supprime les avis et
    les stats avant les utilisateurs et les recettes, pour ne pas bloquer sur
    les dépendances.
46. En tant que mainteneur, je veux qu'aucun script d'import ne soit modifié,
    parce que ces collections sont générées par les utilisateurs et n'ont pas de
    source Appwrite/Hugo.
47. En tant que mainteneur, je veux que l'exception « pas de sync Dexie » soit
    documentée, pour que le prochain agent ne la prenne pas pour un oubli.
48. En tant que mainteneur, je veux un ADR qui acte le modèle d'avis et la
    projection `recipe_stats`, pour que les décisions survivent à la spec.

## Implementation Decisions

### Vocabulaire

- **Avis** : enregistrement unique par `(recette, utilisateur)`, portant une note
  optionnelle et un commentaire optionnel.
- **Note** : entier de 1 à 5. `0` signifie « pas de note ».
- **Agrégat** : projection `ratingSum`, `ratingCount`, `reviewCount` dans
  `recipe_stats`. `ratingCount` est le nombre de notes ; `reviewCount` le nombre
  d'avis, y compris ceux sans note.
- **Résumé** : email quotidien regroupant les nouveaux avis d'un auteur.

### Schéma

#### `recipe_reviews`

| Champ        | Type                         | Décision                                                          |
| ------------ | ---------------------------- | ----------------------------------------------------------------- |
| `recipe`     | relation mono → `recipes`    | Requis, `cascadeDelete: true` : supprimer une recette supprime ses avis |
| `createdBy`  | relation mono → `users`      | Requis, `cascadeDelete: false` : la suppression d'un compte est un sujet séparé |
| `authorName` | texte, max 255               | Snapshot du nom, posé côté serveur, lisible par les visiteurs      |
| `rating`     | nombre entier, 0–5           | `0` = pas de note                                                  |
| `comment`    | texte, max 2000              | Texte brut, pas de markdown en V1                                  |
| `created`    | autodate                     | Tri et affichage                                                   |
| `updated`    | autodate                     | Édition                                                            |

Index :

- unique `(recipe, createdBy)` : un avis par utilisateur et par recette ;
- `(recipe, created)` : liste des avis d'une recette, du plus récent au plus
  ancien ;
- `(created)` : balayage du résumé quotidien.

Le champ `likedBy` n'est **pas** créé en V1. Il sera ajouté par migration
additive quand le pouce up sera repris.

#### `recipe_stats`

| Champ         | Type                      | Décision                                      |
| ------------- | ------------------------- | --------------------------------------------- |
| `recipe`      | relation mono → `recipes` | Requis, unique, `cascadeDelete: true`         |
| `ratingSum`   | nombre entier             | Somme des notes > 0                           |
| `ratingCount` | nombre entier             | Nombre de notes > 0                           |
| `reviewCount` | nombre entier             | Nombre d'avis, notes et commentaires compris  |
| `created`     | autodate                  | Création de la ligne                          |
| `updated`     | autodate                  | Dernière recomposition                        |

La ligne de stats est **conservée à zéro** quand le dernier avis est supprimé :
la collection reste petite et l'UI traite `reviewCount = 0` comme « pas encore
d'avis ». Elle est supprimée par cascade quand la recette disparaît.

#### `users`

- `notifyRecipeReviews` : booléen, défaut `false` (opt-in).
- `recipeReviewsNotifiedAt` : date, curseur du dernier résumé envoyé.

### Règles API

`recipe_reviews` :

| Règle    | Valeur proposée                                                                                                                              |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `list`   | `@request.auth.id != "" \|\| recipe.draft != true` : public pour les recettes publiées, réservé aux connectés pour les brouillons           |
| `view`   | même règle que `list`                                                                                                                        |
| `create` | `@request.auth.id != "" && @request.body.createdBy = @request.auth.id && (@request.body.rating > 0 \|\| @request.body.comment != "")`        |
| `update` | `@request.auth.id != "" && createdBy = @request.auth.id`                                                                                     |
| `delete` | `@request.auth.id != "" && (createdBy = @request.auth.id \|\| recipe.createdBy = @request.auth.id)`                                          |

`recipe_stats` :

| Règle    | Valeur                                      |
| -------- | ------------------------------------------- |
| `list`   | vide (public)                               |
| `view`   | vide (public)                               |
| `create` | `null` (hooks serveur uniquement)           |
| `update` | `null`                                      |
| `delete` | `null`                                      |

`users` conserve sa règle self-only de mise à jour. Les deux nouveaux champs
sont donc modifiables par l'utilisateur lui-même.

### Comportement serveur

- **Création d'un avis** : un hook `onRecordCreate` pose `authorName` depuis le
  compte `createdBy` (nom, fallback email, ou chaîne vide). Le client ne peut pas
  le fournir.
- **Édition d'un avis** : un hook `onRecordUpdateRequest` réinitialise
  `createdBy`, `recipe` et `authorName` depuis `e.record.original()`. Seuls
  `rating` et `comment` sont réellement modifiables par le client.
- **Agrégat** : sur `AfterCreateSuccess`, `AfterUpdateSuccess` et
  `AfterDeleteSuccess` d'un avis, un hook recalcule l'agrégat de la recette
  concernée :
  - `ratingCount` = nombre d'avis avec `rating > 0` ;
  - `ratingSum` = somme de ces notes ;
  - `reviewCount` = nombre total d'avis ;
  - upsert de la ligne `recipe_stats` par `recipe` ;
  - sauvegarde seulement si les valeurs changent.
- Le recalcul est volontairement complet plutôt qu'incrémental : il est
  auto-réparateur, et le nombre d'avis par recette reste faible. Il s'exécute
  dans la transaction du save de l'avis. Si la recette n'existe plus (cascade),
  il ne fait rien.
- Aucun client n'écrit dans `recipe_stats` : les règles `create`/`update`/
  `delete` sont `null`.
- Aucune modification de `recipes.updated` : la projection est séparée.

### Comportement client

- **Service d'avis** : liste paginée par recette (public, tri `-created`),
  récupération de « mon avis », upsert (create si absent, update sinon), delete.
  En cas de course sur l'index unique, l'upsert retente en update. Les filtres
  PocketBase sont liés par paramètres, jamais concaténés.
- **Store de stats** : singleton de module, map réactive
  `recipeId → stats`, `ensureLoaded()`, `get(recipeId)`, `refresh(recipeId)`.
  Chargé une fois par onglet, avec un TTL court. Il est public : pas de reset au
  logout. Un préchargement au boot est possible mais optionnel ; sans lui, la
  première page qui affiche des notes déclenche le fetch.
- **Store d'avis** : cache par `recipeId` avec TTL court, `load(recipeId)`,
  `save`, `remove`. La liste publique peut survivre à un logout ; l'état
  « mon avis » est recalculé au changement d'identité.
- **Page recette** : section « Avis et notes » sous le contenu, masquée à
  l'impression. En-tête avec moyenne (une décimale) et nombre de notes ; liste
  des avis ; état vide ; pagination « Voir plus ».
- **Formulaire** : étoiles 1–5, textarea 2000 caractères, submit désactivé si
  note et commentaire sont vides ou si une écriture est en cours. Prérempli si
  l'utilisateur a déjà un avis ; bouton de suppression avec confirmation.
  L'avis de l'utilisateur est épinglé en tête de liste.
- **Visiteur** : la liste et la moyenne restent visibles ; le formulaire est
  remplacé par un bouton qui ouvre la modale de connexion existante.
- **Cartes recette** : badge de note compact alimenté par le store de stats ;
  rien n'est affiché si `ratingCount = 0`. La page liste appelle
  `ensureLoaded()` et peut afficher un squelette discret pendant le premier
  chargement. Aucun champ n'est ajouté à `RecipeIndexEntry`.
- **Hors ligne** : le geste d'écriture appelle la garde d'écriture existante et
  est refusé avec le toast « Connexion requise pour enregistrer ». La liste et
  les stats affichent un message d'indisponibilité ; pas d'écriture optimiste.
- **Mon compte** : carte « Notifications » avec un toggle « Recevoir un résumé
  quotidien quand quelqu'un laisse un avis sur mes recettes ». Sauvegarde
  immédiate avec toast et rollback en cas d'échec. Le changement remet
  `recipeReviewsNotifiedAt` à maintenant, pour éviter un rattrapage massif à la
  réactivation ou à la désactivation.
- **Texte** : rendu en texte brut, retours à la ligne préservés, aucun HTML ni
  markdown. Le rendu Svelte échappe le contenu.

### Résumé quotidien

- Cron quotidien à 07:00, heure du serveur. Identifiant stable, handler mince.
- Activation explicite par variable d'environnement
  (`ENKA_REVIEW_DIGEST_ENABLED=1`), pour qu'un serveur de dev n'envoie pas
  d'emails réels. Le fuseau du conteneur est documenté (`TZ`).
- Pour chaque utilisateur avec `notifyRecipeReviews = true`, le cron lit les
  avis créés depuis `recipeReviewsNotifiedAt` sur les recettes dont il est
  `createdBy`, exclut ses propres avis, groupe par recette et envoie **un seul**
  email.
- S'il n'y a aucun avis, aucun email n'est envoyé, mais le curseur avance.
- En cas de succès, le curseur est posé au début du run. En cas d'échec SMTP, il
  ne bouge pas : le résumé repart le lendemain. C'est du « au moins une fois » ;
  un doublon reste possible si le curseur échoue après l'envoi.
- Le contenu utilise le mailer et les helpers d'échappement existants. Chaque
  avis affiche le nom, la note, un extrait du commentaire et un lien vers la
  recette. Le pied de page renvoie vers « Mon compte ».
- Les recettes importées peuvent avoir un `createdBy` vide ou partagé : seuls
  les comptes réels avec email sont notifiés. L'opt-in par défaut évite de
  spammer un compte de migration.

### Migration et pipeline

- Une migration PocketBase crée `recipe_reviews`, `recipe_stats` et les deux
  champs `users`. Aucun champ n'est ajouté à `recipes`.
- Le reset (`cleanup-pb`) ajoute `recipe_reviews` et `recipe_stats` **en tête**
  de sa liste de collections dynamiques, avant `users` et `recipes`, pour
  respecter les dépendances.
- Les scripts d'import et `validate-migration` ignorent ces collections : elles
  n'ont pas de source Appwrite/Hugo et ne figurent pas dans le mapping d'ids.
- Les types PocketBase sont régénérés après la migration.

### Documentation durable

- `docs/pocketbase_collections.md` : collections, règles, hooks, ordre de purge
  et exception « lecture à la demande, pas de sync Dexie ».
- `docs/svelte-app.md` : exception assumée des stores de stats et d'avis,
  à côté des autres accès directs à PocketBase.
- `CONTEXT.md` : ajout des termes « Avis », « Note » et « Agrégat de notes ».
- ADR 0012 : modèle d'avis unique, projection `recipe_stats`, lecture à la
  demande, pouce up différé.
- `scripts_dev/doc_migrationPb.md` : note sur les collections non importées et
  leur purge.

## Testing Decisions

Un bon test vérifie le **comportement externe** : la valeur de l'agrégat, la
liste des avis notifiés, l'état du formulaire, les actions visibles, le contenu
de l'email. Pas de test sur les détails d'implémentation, les classes CSS ou la
forme interne d'un store.

### Seams proposés

1. **Domaine pur (nouveau, le plus haut)** — helpers partagés entre les hooks
   JSVM et les tests, sur le modèle de la décision de suppression du matériel :
   - `computeRecipeStats(reviews)` : notes 0, notes 1–5, mélange, aucun avis,
     notes négatives impossibles, `reviewCount` incluant les avis sans note ;
   - `selectReviewsForDigest(reviews, authorId, cursor)` : avis depuis le
     curseur, exclusion de l'auteur, avis supprimés absents ;
   - `groupReviewsForDigest(reviews, recipes)` : regroupement par recette,
     recette disparue, titre manquant ;
   - `buildReviewDigestEmail(digest)` : sujet, singulier/pluriel, extrait
     tronqué, échappement HTML, lien recette, pied de page.
2. **Service et stores (nouveau)** — tests avec un faux client PocketBase :
   - stats : chargement une fois, partage entre deux consommateurs, TTL,
     `refresh` après écriture, état d'erreur, absence de toute écriture Dexie ;
   - avis : pagination, upsert, delete, changement d'identité (mon avis),
     erreur hors ligne, retry sur conflit d'unicité.
3. **UI et composants (existant, ADR 0004)** :
   - formulaire d'avis : vide refusé, préremplissage, dirty, édition,
     suppression confirmée, CTA visiteur, états saving/error ;
   - liste d'avis : état vide, pagination, avis personnel épinglé, noms, dates,
     moyenne ;
   - badge de note sur la carte recette : absent si `ratingCount = 0`,
     moyenne formatée, mise à jour après chargement du store ;
   - toggle de notifications dans « Mon compte » : chargement, sauvegarde,
     rollback en cas d'échec.
4. **Probe d'intégration des hooks (existant)** — sur le modèle du probe de
   suppression du matériel :
   - création d'un avis avec note → `ratingSum`, `ratingCount`, `reviewCount` ;
   - création d'un avis sans note → `reviewCount` seulement ;
   - modification de note → agrégat recalculé ;
   - suppression → agrégat décrémenté ;
   - suppression de la recette → cascade des avis et des stats ;
   - `authorName` posé côté serveur malgré une valeur client ;
   - tentative client de changer `createdBy`, `recipe` ou `authorName` →
     réinitialisée ;
   - aucune écriture client possible dans `recipe_stats`.
5. **Résumé quotidien (nouveau)** — logique pure testée exhaustivement ; un
   probe mince vérifie le regroupement et le curseur avec un faux mailer, sans
   SMTP réel. Vérifier : préférence off → pas d'email, curseur avancé ; aucun
   avis → pas d'email, curseur avancé ; échec mailer → curseur non avancé ;
   avis de l'auteur → exclu.
6. **Click-through (humain)** — visiteur, deux utilisateurs, auteur de recette :
   lecture, connexion depuis le CTA, création, édition, suppression,
   modération par l'auteur, toggle de notification, affichage mobile et
   impression. Le cron reste désactivé en dev ; le contenu de l'email est
   vérifié via le test pur.

### Prior art

- Helper JSVM pur testé depuis Vitest : `materiel-delete-guard.test.ts` importe
  le module réel chargé par `require()`.
- Tests de stores : suites existantes de `RecipesStore` et des stores de
  matières, avec faux IndexedDB et client PocketBase simulé.
- Tests de parcours : `EventEditPage.journey.test.ts` pour les enchaînements
  d'écran.
- Tests composants : ADR 0004 et les formulaires existants.
- Probe de hook : `probe-t19-materiel-delete.ts`.
- Validation de schéma et d'import : scripts existants de migration.

### Vérification

- `bun fmt` sur les fichiers modifiés, check complet depuis `svelte-app/`,
  tests Vitest.
- Un run de tests par question, la suite la plus étroite d'abord, log dans
  `/tmp/agents/`.
- Aucun test d'architecture à modifier : aucune collection n'entre dans le
  registre de sync. Un test de documentation ou une note explicite empêche de
  prendre l'absence de `createSyncCollection` pour un oubli.

## Out of Scope

- **Pouce up** sur les avis : différé ; le schéma n'inclut pas `likedBy`.
- **Fil de discussion** : réponses à un avis, mentions, notifications de
  réponse. Le modèle « avis unique » ne le permet pas ; il faudra un autre
  modèle si le besoin devient réel.
- **Signalement et file de modération** : au-delà de la suppression par l'auteur
  de la recette et de l'Admin PocketBase.
- **Notification des co-auteurs** (`permissionWrite`) : seul `recipes.createdBy`
  est notifié en V1.
- **Agrégation des variantes** à la recette racine : chaque recette et chaque
  variante porte ses propres avis et sa propre moyenne.
- **Lecture hors ligne** des avis et des stats ; **persistance Dexie** ;
  **synchronisation** dans le registre ; **tombstones** ; **temps réel** des
  avis.
- **Tri des recettes par note** dans la liste : la projection le permettra, mais
  l'interface de tri n'est pas dans ce lot.
- **Notifications in-app** et réactivation de la collection `notifications`,
  morte à l'exécution.
- **Email par avis**, résumé en temps réel, désabonnement en un clic,
  abonnement par recette.
- **Anti-spam** au-delà de l'unicité `(recipe, createdBy)`, rate limiting dédié,
  captcha.
- **Politique de suppression/anonymisation des comptes** : la relation
  `createdBy` reste `cascadeDelete: false` ; la suppression d'un compte qui a
  des avis est un sujet séparé.
- **Import d'avis historiques** : aucune source Appwrite/Hugo n'en contient.
- **UI d'administration** dédiée : l'Admin PocketBase suffit.
- **Markdown** dans les commentaires.

## Further Notes

- **« Page-scoped » n'est pas « détruit à la navigation ».** Le store de stats
  est un singleton de module : la première page qui en a besoin fetch, les
  autres réutilisent, et le cache ne meurt qu'au rechargement de l'onglet. Ce
  n'est ni la session PocketBase, ni un cache persistant, ni un cache partagé
  entre onglets.
- **Pourquoi `recipe_stats` plutôt que des champs sur `recipes`** : ne pas
  salir `recipes.updated` (tri « dernières recettes », date de modification
  affichée), ne pas déclencher un événement realtime avec la recette complète à
  chaque note, et garder l'agrégat hors de portée des éditeurs de recette. Le
  coût est une petite collection publique et une jointure côté client.
- **Pourquoi un recalcul complet de l'agrégat** : le nombre d'avis par recette
  reste faible, et le recalcul est auto-réparateur. Si le volume devenait
  important, un delta ou un script de recomposition globale pourrait être
  ajouté sans changer le contrat.
- **Nom d'auteur** : les visiteurs lisent le snapshot `authorName` ; les
  utilisateurs connectés peuvent préférer le nom courant via `expand`, avec
  repli sur le snapshot. Un changement de nom ne réécrit pas les anciens avis.
- **Brouillons** : les avis sont réservés aux connectés, mais les stats restent
  publiques (ce sont des nombres). Si cette asymétrie gêne, il faudra rendre le
  store de stats dépendant de l'identité et le recharger au login/logout.
- **Recettes importées** : elles peuvent partager un `createdBy` de migration ou
  ne pas en avoir. L'opt-in par défaut évite de spammer ce compte ; le résumé ne
  part que vers un email réel.
- **Livraison du résumé** : « au moins une fois ». Un doublon est préférable à
  un avis perdu ; le curseur n'avance qu'après un envoi réussi.
- **Ordre de purge** : `recipe_reviews` et `recipe_stats` doivent être supprimés
  avant `users` et `recipes`. C'est une contrainte de reset, pas de production.
- **Migrabilité** : la spec n'ajoute aucune collection importée et ne change pas
  la forme des données Appwrite/Hugo. Le seul point de pipeline est l'ordre de
  purge et la documentation.
- **Pouce up plus tard** : le modèle d'avis l'accueille par migration additive
  (`likedBy` json ou collection dédiée). Il faudra alors une route serveur pour
  le toggle et une garde de request hook, car l'auteur d'un avis ne doit pas
  pouvoir modifier les likes par une mise à jour directe.
- **Spec scratch** : les décisions durables seront versées dans l'ADR 0012,
  `docs/pocketbase_collections.md`, `docs/svelte-app.md` et `CONTEXT.md` à
  l'implémentation. La spec elle-même est destinée à être archivée avec le
  dossier de feature.
