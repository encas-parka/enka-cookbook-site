# ADR 0020 — Prix des ingrédients : données séparées, publiques et recalculées côté client

> Statut : accepté (25-11-2026). La règle opérante (règles API, licence,
> attribution, absence de prix dans les recettes) est dans
> [`ingredient-prices.md`](ingredient-prices.md) §§ Licence et exposition et
> Consommation côté app ; les règles de collection dans
> [`pocketbase_collections.md`](pocketbase_collections.md). Cet ADR n'enregistre
> que l'arbitrage et le coût des options écartées.

## Contexte

Les prix viennent d'**Open Prices** (Open Food Facts), publiés sous **ODbL 1.0**
— une licence virale sur les bases dérivées, avec obligation d'attribution. Le
dépôt de l'application est public et ses recettes sont exposées publiquement.
Les prix, eux, varient par enseigne, saison et format, et sont mis à jour au
mieux une à deux fois par an.

L'application est offline-first : les recettes vivent dans Dexie et se
synchronisent avec PocketBase. Une donnée de référence, quasi statique et
publique, n'a pas le même cycle de vie.

Trois options étaient sur la table : stocker le prix dans l'ingrédient, calculer
le coût côté serveur, ou séparer la donnée et calculer côté client.

## Décision

1. **Collection dédiée** `ingredient_prices`, une ligne par `ref` × `country` ×
   `quality`, jointe à l'exécution. Aucun prix n'est copié dans `recipes` ni
   dans `ingredients`.
2. **Lecture publique, écriture serveur.** `listRule`/`viewRule` vides ;
   `create`/`update`/`delete` réservés au superuser et aux migrations. Le seed
   est produit par le build et poussé par un import idempotent.
3. **Hors synchronisation Dexie.** Pas de tombstone, pas d'inscription au
   registre de sync : la donnée est lue à la demande par le calcul de coût.
4. **Seed publié sous ODbL**, attribution visible côté UI, dans le même esprit
   que la source. Pas de réappropriation : le dépôt est public, la base dérivée
   l'est aussi.
5. **Calcul du coût côté client**, à partir des quantités de la recette et de
   `pricePer`.

## Alternatives rejetées

**Stocker le prix sur l'ingrédient.** Rejetée pour trois raisons cumulatives :
couplage (le catalogue d'ingrédients devient dépendant d'un snapshot de prix),
licence (les recettes publiques porteraient une donnée ODbL sans attribution
possible ligne à ligne), et fraîcheur (un prix figé dans le catalogue vieillit
sans signal).

**Calculer le coût côté serveur.** Rejetée : l'app est offline-first, une route
serveur de calcul ajouterait une dépendance réseau à un affichage fréquent, pour
une donnée que le client a déjà.

**Synchroniser la collection via le moteur de sync.** Rejetée : le moteur est
conçu pour des données écrites par les utilisateurs (tombstones, curseurs,
réconciliation). Une table de référence en lecture seule n'y gagne rien et y perd
sa simplicité d'import.

## Conséquences

- La fraîcheur de la donnée dépend d'une **opération d'import**, pas d'une
  synchronisation : une mise à jour annuelle est un build + import, rejouable.
- Le premier chargement d'un coût nécessite un accès réseau ; un cache
  applicatif côté UI est à prévoir si l'affichage doit fonctionner hors ligne.
- Toute évolution de schéma passe par une migration et `bun run generate-types`,
  comme le reste du schéma.
- Le client doit tolérer l'absence d'une ligne (qualité non mesurée, ref
  `unpriced`) sans afficher zéro.

## Conditions de réouverture

- **Multi-pays ou multi-devises** : `country` et `currency` deviennent des clés
  de sélection, la jointure et l'UI changent de dimension.
- **Besoin d'historique** (courbe de prix, comparaison annuelle) : le modèle
  « un snapshot, une ligne » ne le porte pas ; il faudrait une série temporelle.
- **Calcul serveur** rendu nécessaire par un partage de coût d'équipe ou une
  contrainte de cohérence entre clients.
- **Contrainte juridique** sur la diffusion du seed dérivé ou sur l'attribution
  exigée par ODbL.
