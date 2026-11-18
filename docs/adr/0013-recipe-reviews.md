# ADR 0013 — Avis uniques, projection `recipe_stats`, lecture à la demande

> Statut : accepté (14-11-2026). Complète les contrats UI testés
> (`docs/svelte-app-testing.md`), l'ADR 0006 (tombstones réservées aux
> collections synchronisées), l'ADR 0009 (cache-first et canaux d'erreur) et
> l'ADR 0014 (anonymisation des comptes, qui lève la limite de cet ADR).

> Règle opérante : `docs/avis-et-notes.md` § Collections `recipe_reviews` et
> `recipe_stats` — avis et notes.

## Contexte

Les recettes sont lisibles publiquement, mais l'app ne permet ni de les noter, ni
de capitaliser sur les retours d'usage. Le besoin couvre deux gestes qui vont
souvent ensemble — une note et un commentaire — sans imposer deux parcours. Trois
contraintes du projet bornent la solution :

- **La lecture doit rester publique sans compte**, tandis que l'écriture doit
  rester authentifiée : ouvrir les écritures aux visiteurs est exclu.
- **Le boot et le payload de synchronisation des recettes ne doivent pas
  grossir** : `recipes` est synchronisée en entier au boot et sert d'index aux
  listes et aux cartes. Ajouter la moyenne à `recipes` ferait entrer les avis dans
  ce périmètre et bumperait `recipes.updated`, dont dépend le tri « dernières
  recettes ».
- **Les avis ne sont pas une donnée de travail hors ligne** : on les consulte à
  l'ouverture d'une fiche, pas en permanence. Leur imposer Dexie, un participant
  au registre de sync, des tombstones et du SSE coûterait cher pour un besoin de
  lecture ponctuelle.

## Décision

Quatre arbitrages. Les contraintes de contenu, les hooks de recalcul, le cache
mémoire, le digest et l'orchestration écriture→agrégat sont intégralement dans
`docs/avis-et-notes.md`.

1. **Un avis unique par couple `(recette, utilisateur)`**, porté par un index
   unique composite en base. Le second geste devient une mise à jour, jamais une
   seconde ligne.
2. **`authorName` est un snapshot serveur**, pas un `expand` : un visiteur ne
   peut pas lire `users`, le nom affiché reste donc disponible publiquement sans
   second périmètre de synchronisation utilisateurs.
3. **L'agrégat est une projection séparée, `recipe_stats`**, publique en lecture
   et écrite uniquement par les hooks serveur dans la transaction du save. Un
   client ne peut ni mentir sur la moyenne ni l'écraser à mi-écriture. Une ligne
   existante est conservée à zéro, une projection absente le reste.
4. **Lecture à la demande, en mémoire, hors du moteur de sync.** Pas de table
   Dexie, de participant, de tombstone ni de SSE pour une donnée lue à
   l'ouverture d'une fiche ; un rechargement vide le cache, et l'affichage reste
   utilisable si la lecture échoue.

Le pouce up est différé, et le résumé quotidien reste opt-in : ces deux choix et
leurs modalités sont dans le doc porteur.

## Alternatives rejetées

- **Porter `ratingSum`/`ratingCount` dans `recipes`** : chaque note bumperait
  `recipes.updated`, ferait entrer l'agrégat dans le payload et le cache Dexie de
  toutes les recettes, et exposerait son écriture au client.
- **Synchroniser avis et stats via Dexie/`createSyncCollection`** : une table, un
  participant, des tombstones et un canal realtime pour une donnée lue à
  l'ouverture d'une fiche.
- **Calculer l'agrégat côté client** : un client peut mentir ou échouer à
  mi-écriture ; les hooks serveur dans la transaction du save sont la seule
  source fiable.
- **Autoriser plusieurs avis par utilisateur et par recette** : doublerait les
  entrées pour un même avis d'usage et compliquerait la modération.
- **Email immédiat par avis** : un email par avis submerge un auteur populaire ;
  le résumé quotidien opt-in garde la main à l'utilisateur.
- **`expand=createdBy` à la place du snapshot `authorName`** : un visiteur ne
  peut pas expandre `users` (règle self-only), le nom disparaîtrait pour le
  public.

## Conséquences

- `recipes` et son cache Dexie restent inchangés : le tri et `recipes.updated` ne
  bougent pas sur une note.
- Les deux collections hors sync sont purgées en tête de `DYNAMIC_COLLECTIONS`
  et n'émettent pas de tombstone.
- `recipe_reviews.createdBy` est en `cascadeDelete: false` : à la suppression
  d'un compte, l'avis est anonymisé et l'historique conservé (ADR 0014). La
  modération par l'auteur est exposée dans l'UI.
- Le digest est « au moins une fois » : un doublon reste possible si le curseur
  échoue après un envoi réussi.

## Conditions de réouverture

Besoin de lecture hors ligne des avis ; volume rendant la pagination ou le
recalcul par hook insuffisant ; ajout du pouce up, d'un signalement ou d'une file
de modération ; changement de la politique de suppression des comptes ; besoin
d'un agrégat par variante ou par catégorie. Toute réouverture devra préserver
trois invariants : `recipes` immuable sur une note, agrégat écrit uniquement côté
serveur, lecture publique sans compte.
