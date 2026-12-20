# ADR 0024 — Besoins génériques du catalogue matériel : couche TS hors collection, champ `couvre`, sémantique besoin-seul

> Statut : accepté (20-12-2026). La règle opérante vit dans
> [`pocketbase_collections.md`](../pocketbase_collections.md) § Collection
> `materiel_catalog` pour la couche de données et dans
> [`ui-conventions.md`](../ui-conventions.md) § Catalogue matériel — tri
> incitatif main/variantes pour l'affichage et les contextes autorisés. Cet ADR
> enregistre l'arbitrage et le coût des options écartées.

## Contexte

Les recettes déclarent des besoins génériques (« Four », « Friteuse ») qui
n'ont pas d'entrée unique dans `MATERIEL_CATALOG` : chaque famille porte
plusieurs mains (four domestique / gastro, par énergie ; friteuse gaz / 220 V /
triphasé), et ces familles ne partagent ni le même type nominal ni les mêmes
variantes. Le modèle main + variantes (ADR 0022) ne suffit pas : un générique
doit couvrir plusieurs familles entières, dans les deux sens, et ne doit
jamais devenir une ligne d'inventaire.

## Décision

1. **Couche TS compagnon, hors collection.** `MATERIEL_GENERIC_NEEDS`
   (`svelte-app/src/lib/constants/materiel-generic-needs.ts`) est la source
   unique des génériques (`four`, `friteuse`). Ce ne sont ni des lignes
   `materiel_catalog`, ni des entrées de seed, ni des lignes du cache Dexie :
   seule la curation physique du catalogue est seedée et synchronisée.
2. **`couvre` séparé de `ref`.** Chaque générique porte `couvre`, liste de slugs
   de familles couvertes (mains ; une variante listée est résolue vers son
   main) ; `ref` reste la relation main → variante de profondeur 1. Le graphe
   (`materiel-catalog-graph.ts` : `buildGenericNeedIndex`,
   `genericNeedCoversCatalogSlug`, `genericNeedsCoveringCatalogSlug`) indexe la
   couverture dans les deux sens, variantes incluses. Aucune profondeur
   supplémentaire n'est introduite.
3. **Sémantique besoin-seul.** Un générique est sélectionnable dans les
   contextes besoin — matériel de recette (`RecipeMaterielSelect`) et
   déclaration de besoin événement (`AddMaterielNeedsModal`,
   `MaterielNameSuggest`, `EventMaterielForm`) — et jamais proposé en création
   d'inventaire d'équipe (`QuickAddCatalogModal`, `MaterielForm`). Le moteur
   `searchMaterielCatalog` n'accepte `genericNeeds` qu'en contexte `"need"` :
   un générique présent dans les résultats précède ses spécifiques à pertinence
   égale et injecte ses familles couvertes en suggestions `family`.
4. **Représentation en données.** Un générique porte `type: "other"` ; dans
   `event_materiel`, le besoin enregistré porte `catalogRef` = slug générique
   et `type: "other"`. Le regroupement d'affichage isole une section « Besoins
   génériques » au-dessus des groupes par type.

## Alternatives rejetées

**Ajouter les génériques comme lignes de `materiel_catalog`.** Rejetée : ils
entrent de fait dans le seed, le cache Dexie et les surfaces d'inventaire, où
une ligne générique n'a aucun sens physique (on ne possède pas « un Four », on
possède un four domestique ou un four gastro) ; un simple `type: "other"` ne
suffit pas à distinguer un besoin d'un stock.

**Les exprimer par des alias ou des familles du catalogue.** Rejetée : un alias
est un pont de recherche seul (ADR 0022), jamais un canal de compatibilité ; et
un générique couvre plusieurs familles de types différents, ce qu'un main unique
ne peut pas représenter sans mélanger des équipements non substituables.

**Un champ `types` multi-valeurs sur les génériques.** Envisagé puis abandonné :
le multi-type ne dit rien de la couverture (`couvre`) et alourdit les moteurs
de recherche et de compatibilité pour un besoin d'affichage résolu par une
section dédiée et un `type: "other"` en données.

## Conséquences

- Le catalogue physique reste à 224 entrées ; ajouter un générique est une
  édition TS déployée avec l'app, sans re-seed ni migration.
- La compatibilité besoin ↔ stock reste bidirectionnelle et de profondeur 1 :
  un besoin générique est servi par les stocks de toutes les familles
  couvertes (mains et variantes), un stock couvert remonte vers son générique.
- Une saisie libre d'un générique en recette ou en besoin événement se rattache
  par nom normalisé ou alias exact (`resolveMaterielByNameExact`), sans
  inférence floue.

## Conditions de réouverture

- **Génériques persistés ou définis par les utilisateurs** : ils quittent la
  source TS pour une collection PocketBase, avec seed, cache Dexie et règles.
- **Couverture de profondeur > 1 ou liens inter-familles arbitraires** : `couvre`
  et la matrice de compatibilité doivent être redéfinis, pas étendus en silence.
- **Générique proposé en création d'inventaire ou rapprochement stock inverse
  modifié** : la sémantique besoin-seul tombe, revoir les surfaces concernées.
- **Type multi-valeurs requis par un besoin réel** : arbitrer un modèle `types`
  et le propager au graphe, au moteur et aux surfaces.
