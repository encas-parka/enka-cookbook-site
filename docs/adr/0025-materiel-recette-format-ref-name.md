# ADR 0025 — Matériel de recette : format `{ ref, name }[]`, nom catalogue courant à l'affichage

> Statut : accepté (20-12-2026). La règle opérante vit dans
> [`pocketbase-flux-metier.md`](../pocketbase-flux-metier.md) § Matériel de
> recette — `recipes.materiel` en `{ ref, name }[]` et dans
> [`ui-conventions.md`](../ui-conventions.md) § Catalogue matériel — tri
> incitatif main/variantes pour le sélecteur. Cet ADR enregistre l'arbitrage et
> le coût des options écartées.

## Contexte

`recipes.materiel` était un tableau de chaînes issues des `equipment_tag`
Appwrite/Hugo, complété par une liste locale (`custom-materiel`, `db.catalog`,
jamais synchronisée) et un catalogue recette dédié (`DEFAULT_MATERIEL`). Ce
matériel n'avait aucun lien avec `MATERIEL_CATALOG` : aucun renommage de
catalogue ne se propageait, les besoins génériques étaient inexprimables, et
les ajouts locaux restaient invisibles des autres pages et appareils. Le champ
reste un JSON PocketBase, sans relation serveur.

## Décision

1. **Format stocké unique : `{ ref, name }[]`.** Type `RecipeMaterielRef`
   (`svelte-app/src/lib/types/recipe-materiel.types.ts`). `ref` est un slug du
   catalogue ou d'un besoin générique ; `""` pour une saisie libre hors
   catalogue. `name` est l'instantané de repli. `recipes.materiel` reste un
   champ JSON : aucun changement de schéma.
2. **Affichage par nom courant.** Quand `ref` résout dans le catalogue ou les
   génériques, l'affichage rend le **nom courant** de la source (un renommage
   futur se propage) ; sinon il retombe sur `name`. Un helper unique,
   `svelte-app/src/lib/utils/recipe-materiel.ts` (`parseRecipeMateriel`,
   `recipeMaterielDisplayName`, `recipeMaterielDisplayItems`), porte la lecture,
   l'affichage et la clé d'identité (`ref:<slug>` ou nom normalisé) pour toutes
   les surfaces : fiche, carte, détail d'événement, versions, fork,
   normalisation à la sauvegarde.
3. **Rattachement exact au geste.** Une saisie libre est rattachée si son nom
   normalisé ou un alias correspond exactement à une entrée catalogue ou un
   générique (`resolveMaterielByNameExact`, catalogue puis génériques) ; sinon
   `ref: ""`. Aucune inférence floue.
4. **Pas de compatibilité legacy `string[]`.** La conversion est portée par
   l'étape de migration `2g` (`scripts_dev/normalize-recipe-materiel.ts`, table
   de mapping déclarative testée), rejouée avant la mise en service
   (déploiement) ; aucun script de
   maintenance séparé, aucune conversion des snapshots `recipe_revisions`. La
   liste locale `custom-materiel`, `DEFAULT_MATERIEL` et `CreateMaterielModal`
   sont retirés.

## Alternatives rejetées

**Garder `string[]` et résoudre le nom à l'affichage.** Rejetée : un renommage
du catalogue casserait l'affichage ou exigerait un appariement par nom à
chaque lecture ; les besoins génériques et la distinction catalogue/libre
seraient indistinguables.

**Stocker le slug seul.** Rejetée : la saisie libre hors catalogue est prévue
(il faut un nom de repli), et un slug cassé laisserait un élément sans libellé.

**Relation PocketBase vers `materiel_catalog`.** Rejetée : le catalogue est une
donnée de référence hors sync, mise à jour par seed ; une relation entraînerait
des `expand`, un couplage fort au seed et une migration de schéma pour un champ
de contenu éditable hors ligne.

**Shim de lecture convertissant `string[]` à la volée.** Rejetée : la spec
exclut la compatibilité legacy ; la migration complète étant rejouée, aucune
ligne mixte ne doit exister, et un shim masquerait une migration incomplète.

## Conséquences

- Toute nouvelle surface de lecture de `recipes.materiel` passe par le helper
  unique ; une lecture directe du JSON brut réintroduirait le nom figé.
- Le rejeu complet de la migration (étape `2g`) et le re-seed `materiel_catalog`
  à 224 entrées sont des dépendances de déploiement.
- Le type `RecipeMaterielRef` reste un module feuille sans import pour ne pas
  élargir les cycles de types entre `recipes.types` et le helper.

## Conditions de réouverture

- **Historique des renommages requis pour les anciennes révisions** : les
  snapshots `recipe_revisions` devraient être convertis ou conserver l'ancien
  nom, et la règle d'affichage être réévaluée.
- **Besoin d'apparier les recettes à l'inventaire par relation serveur** : le
  JSON ne suffit plus, revoir le schéma et les flux de synchronisation.
- **Validation serveur du `ref` exigée** : aujourd'hui le rattachement est
  purement client ; une contrainte serveur demande un hook ou une relation.
- **Source de matériel autre que le catalogue unique** (plusieurs catalogues ou
  types de ressources) : `ref` ne peut plus être un slug global.
