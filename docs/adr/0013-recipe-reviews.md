# ADR 0013 — Avis uniques, projection `recipe_stats`, lecture à la demande

> Statut : accepté (14-11-2026). Complète les contrats UI testés
> (`docs/svelte-app-testing.md`), l'ADR 0006 (tombstones réservées aux
> collections synchronisées), l'ADR 0009 (cache-first et canaux d'erreur) et
> l'ADR 0010 (relations vs références faibles).

> Règle opérante : `docs/avis-et-notes.md` § Collections `recipe_reviews` et
> `recipe_stats` — avis et notes.

## Contexte

Les recettes sont lisibles publiquement, mais l'app ne permet ni de les noter, ni
de capitaliser sur les retours d'usage. Le besoin couvre deux gestes qui vont
souvent ensemble — une note et un commentaire — sans imposer deux parcours. Trois
contraintes du projet bornent la solution :

- **La lecture doit rester publique sans compte** (recettes, ingrédients et
  catégories le sont déjà), tandis que l'écriture doit rester authentifiée : ouvrir
  les écritures aux visiteurs est exclu.
- **Le boot et le payload de synchronisation des recettes ne doivent pas
  grossir** : `recipes` est synchronisée en entier au boot et sert d'index aux
  listes et aux cartes. Ajouter la moyenne à `recipes` ferait entrer les avis dans
  ce périmètre et bumperait `recipes.updated`, dont dépend le tri « dernières
  recettes ».
- **Les avis ne sont pas une donnée de travail hors ligne** : on les consulte à
  l'ouverture d'une fiche, pas en permanence. Leur imposer Dexie, un participant
  au registre de sync, des tombstones et du SSE coûterait cher pour un besoin de
  lecture ponctuelle.

La version initiale exclut explicitement le pouce up sur les avis.

## Décision

1. **Un avis unique par couple `(recette, utilisateur)`**, porté par
   `recipe_reviews`. Un avis contient une note optionnelle entière de 1 à 5
   (`0` = pas de note) et un commentaire optionnel en texte brut (2000
   caractères), avec au moins l'un des deux (`rating > 0 || comment != ""`).
   L'index unique composite `(recipe, createdBy)` rend le doublon impossible en
   base ; le service fait un upsert (lecture de « mon avis », puis create ou
   update), et retente en update sur `validation_not_unique`.
2. **`authorName` est un snapshot serveur**, posé à la création depuis le compte
   `createdBy` (nom, puis email, puis chaîne vide). Un visiteur ne peut pas
   `expand` l'auteur : la `viewRule` de `users` exige une session. Le nom affiché
   est donc le snapshot, sans second périmètre de synchronisation utilisateurs.
3. **Seuls `rating` et `comment` sont modifiables** par le client.
   `onRecordUpdateRequest` réinitialise `createdBy`, `recipe` et `authorName`
   depuis l'original ; la garde couvre les updates API, superuser compris. Un
   update qui aboutirait à un avis vide (note ≤ 0 et commentaire blanc après
   trim) est refusé en 400 : l'invariant « au moins l'un des deux » vaut aussi
   après édition, et le formulaire désactive déjà l'envoi dans cet état.
4. **L'auteur de la recette peut supprimer un avis sur sa recette** ; l'auteur
   d'un avis peut toujours le modifier ou le supprimer. La règle de delete est
   `createdBy = auth || recipe.createdBy = auth`. La V1 livrée ouvre ce droit
   côté serveur mais n'expose pas encore d'affordance UI sur l'avis d'autrui :
   c'est une limite assumée, à couvrir par un incrément UI.
5. **L'agrégat est une projection séparée, `recipe_stats`**, par recette :
   `ratingSum`, `ratingCount` (notes > 0 uniquement) et `reviewCount` (avis avec
   note ou commentaire). Elle est **publique en lecture** et **écrite uniquement
   par les hooks serveur** (`create`/`update`/`delete` clients refusés en 403).
   Les hooks recalculent la ligne en entier après chaque create/update/delete
   d'avis, dans la transaction du save (`e.app`). Le recalcul est paginé au-delà
   de 1000 avis, tolère une recette déjà supprimée (cascade) et ne crée jamais
   une ligne à zéro : une ligne existante est conservée à zéro, une projection
   absente le reste. Un agrégat absent ou `ratingCount = 0` n'affiche ni moyenne
   ni badge.
6. **Lecture à la demande, en mémoire, hors du moteur de sync.** Le service
   `pb-reviews` lit PocketBase directement (liste paginée par recette, avis
   personnel, stats publiques). `RecipeReviewsStore` et `RecipeStatsStore` sont
   des caches mémoire par onglet : TTL de 60 s, page de 10 avis, aucun accès
   Dexie, aucun participant au registre, aucune tombstone, aucun SSE. Un
   rechargement de page vide les caches ; ils ne sont ni persistants, ni
   partagés entre onglets, ni disponibles hors ligne. Le service lit l'identité
   dans `pb.authStore.record.id` et le store la reçoit par `setIdentity(userId)`,
   mis à jour ensemble par un effet keyé sur `(userId, recipeId)` avec
   `untrack` — jamais de sync ni d'écriture Dexie depuis un `$effect` qui lit
   ces données.
7. **L'écriture et l'agrégat restent orchestrés par l'UI.** Après `save` ou
   `remove`, la fiche appelle `RecipeStatsStore.refresh(recipeId)` ; les deux
   stores s'ignorent. La liste des recettes réchauffe les agrégats une fois au
   montage (`ensureLoaded()`) ; chaque carte lit `recipeStatsStore.get(id)` dans
   un dérivé (`SvelteMap`), donc un chargement tardif remplit les badges sans
   remontage. Aucun champ n'est ajouté à `RecipeIndexEntry`, et une note ne
   touche jamais `recipes.updated`.
8. **Résumé quotidien opt-in.** Un cron `review_digest` (`0 7 * * *`, heure du
   serveur) envoie au plus un email par auteur et par run, groupé par recette,
   uniquement aux comptes à email réel dont `notifyRecipeReviews = true`. Le
   flag `ENKA_REVIEW_DIGEST_ENABLED=1` conditionne l'exécution ; `ENKA_BASE_URL`
   fournit les liens et le `TZ` du conteneur décide de l'heure. Le curseur
   `users.recipeReviewsNotifiedAt` est écrit au début du run pour les comptes à
   préférence active : il avance sur envoi et sur absence d'avis, mais **pas**
   sur échec du mailer (retour `{ ok: false }` ou exception de
   `getSenderAddress`). Les comptes à préférence désactivée sont ignorés
   (aucune écriture). La sémantique est « au moins une fois » : un doublon
   reste possible si l'écriture du curseur échoue après un envoi réussi.
9. **Le pouce up est différé.** Il n'y a ni compteur de likes, ni table dédiée,
   ni champ dans `recipe_reviews` dans cette version.

## Alternatives rejetées

- **Porter `ratingSum`/`ratingCount` dans `recipes`** : chaque note bumperait
  `recipes.updated` (tri « dernières recettes » et date de modification), ferait
  entrer l'agrégat dans le payload et le cache Dexie de toutes les recettes, et
  exposerait l'écriture de l'agrégat au client. Une projection séparée garde
  `recipes` immuable sur une note et permet une lecture publique ciblée.
- **Synchroniser avis et stats via Dexie/`createSyncCollection`** : ajouterait
  une table, un participant, des tombstones et un canal realtime pour une donnée
  lue à l'ouverture d'une fiche ; le boot et le stockage local grossiraient pour
  un besoin qui n'est pas hors ligne. La lecture à la demande avec cache mémoire
  borné couvre l'usage réel et laisse la checklist « ajouter une collection au
  sync » hors du chemin.
- **Calculer l'agrégat côté client** : un client peut mentir ou échouer à
  mi-écriture ; la moyenne serait incohérente entre appareils et falsifiable.
  Les hooks serveur, dans la transaction du save, sont la seule source fiable.
- **Autoriser plusieurs avis par utilisateur et par recette** : doublerait les
  entrées pour un même avis d'usage et compliquerait la modération. L'unicité
  `(recipe, createdBy)` transforme le second geste en mise à jour et rend le
  doublon impossible en base.
- **Email immédiat par avis** : un email par avis submerge un auteur populaire.
  Le résumé quotidien opt-in garde la main à l'utilisateur et un seul email par
  auteur et par run.
- **`expand=createdBy` à la place du snapshot `authorName`** : un visiteur ne
  peut pas expandre `users` (règle self-only) ; le nom disparaîtrait pour le
  public. Le snapshot serveur est la seule source lisible par tous, et il reste
  borné à 255 caractères.

## Conséquences

- `recipes` et son cache Dexie restent inchangés : les cartes affichent un badge
  à partir d'un store mémoire, la fiche lit la moyenne et la liste à la demande.
  Le tri « dernières recettes » et `recipes.updated` ne bougent pas sur une note.
- Deux collections hors sync et hors import : `cleanup-pb.ts` les purge en tête
  de `DYNAMIC_COLLECTIONS` (avant `users` et `recipes`), `validate-migration.ts`
  les ignore délibérément, et elles n'émettent pas de tombstone.
- Limite assumée : pas de lecture hors ligne des avis ; le cache est vidé au
  rechargement. Un échec de lecture s'affiche inline et n'empêche pas la fiche
  ou le formulaire de rester utilisables.
- Limite assumée : `recipe_reviews.createdBy` est en `cascadeDelete: false` ; un
  compte porteur d'avis ne peut pas être supprimé tant que la politique
  d'anonymisation/suppression des comptes n'est pas tranchée (ADR 0010).
- Limite assumée : la modération par l'auteur existe côté serveur mais pas dans
  l'UI ; la suppression reste possible via l'API en attendant l'affordance.
- Le digest est « au moins une fois » ; un doublon reste possible si le curseur
  échoue après un envoi réussi. Un serveur de dev n'envoie rien sans
  `ENKA_REVIEW_DIGEST_ENABLED=1`.
- **Conditions de réouverture** : besoin de lecture hors ligne des avis ; volume
  rendant la pagination ou le recalcul par hook insuffisant ; ajout du pouce up,
  d'un signalement ou d'une file de modération ; politique de suppression ou
  d'anonymisation des comptes ; besoin d'un agrégat par variante ou par
  catégorie. Toute réouverture devra préserver trois invariants : `recipes`
  immuable sur une note, agrégat écrit uniquement côté serveur, et lecture
  publique sans compte.
