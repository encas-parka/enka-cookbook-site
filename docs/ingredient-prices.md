# Prix des ingrédients — estimation du coût d'une recette

Scope: contrat de données de `ingredient_prices`, sémantique des grades,
consommation côté app, licence et limites. Lire avant de calculer ou d'afficher
un coût.
Maintenance: mettre à jour à chaque migration de la collection, changement de
barème ou de licence. Le **protocole de production** (source, filtres, cap,
curation, build) vit dans [`scripts_dev/prices/README.md`](../scripts_dev/prices/README.md) —
ce document n'en duplique pas les paramètres.

## Objet

Donner aux utilisateurs un **ordre de grandeur** du coût d'une recette : borne
basse, borne haute, et variante « bio », par ingrédient. Ce ne sont pas des prix
exacts — marque, enseigne, saison et format varient. Chaque valeur est datée,
sourcée et porte un grade de confiance.

La donnée est **séparée des recettes** : aucune valeur de prix n'est copiée dans
une recette, le coût se joint à l'exécution par `ref`.

## Périmètre et fraîcheur

- France, EUR. Les colonnes `country` et `currency` existent pour un
  élargissement ultérieur ; en l'état, toutes les lignes sont `FR` / `EUR`.
- Snapshot de référence : **2026-11-23**, fenêtre de 24 mois glissants. Une
  ligne porte sa propre période (`periodFrom` / `periodTo`), qui peut être plus
  courte que la fenêtre.
- Pas de correction d'inflation : c'est un prix nominal sur la période observée.

## Contrat de données

Collection `ingredient_prices`, une ligne par **`ref` × `country` × `quality`**
(index unique `idx_ingredient_prices_ref_country_quality`).

| Champ | Type | Sens |
|---|---|---|
| `ref` | text | identifiant d'ingrédient, jointure avec `ingredients.u` |
| `country` | text (2) | `FR` |
| `currency` | text (3) | `EUR` |
| `quality` | text | `conventional` ou `organic` |
| `pricePer` | text | unité du prix : `kg`, `l` ou `unit` |
| `median` | number | médiane capée de l'échantillon |
| `p10` / `p90` | number | bornes à 10 % et 90 % |
| `sampleCount` | number | prix effectivement utilisés, **après** cap |
| `productCount` | number | produits distincts **avant** cap ; `0` en `CATEGORY` |
| `storeCount` | number | magasins distincts **avant** cap |
| `periodFrom` / `periodTo` | date | dates observées de l'échantillon capé |
| `confidence` | text | `A`, `B`, `C` ou `D` |
| `source` | text | `open-prices` |
| `sourceRef` | text | URL du dump et date de snapshot |
| `snapshotDate` | date | date du dump de référence |
| `computedAt` | date | horodatage du build |
| `protocolVersion` | text | version du protocole d'agrégation |

**`null` = non mesuré, jamais `0`.** Exception imposée par PocketBase, qui ne
stocke pas `null` dans un champ number : `productCount` vaut `0` en `CATEGORY`
(non applicable). L'import traite `null ↔ 0` comme égal, et le client n'affiche
le compte produits que s'il est supérieur à 0.

## Sémantique des grades

| Grade | Échantillon | Ce que la valeur est |
|---|---|---|
| `A` | n ≥ 50, ≥ 10 produits (`PRODUCT`) ou magasins, échantillon stable | estimation de marché solide |
| `B` | n ≥ 20, ≥ 5 produits ou magasins, stable | bonne estimation |
| `C` | n ≥ 10 | estimation utilisable, dispersion possible |
| `D` | 2 ≤ n < 10 | **fourchette observée**, pas un percentile de marché |

Une ligne `D` n'est pas un quantile de population : avec deux à neuf relevés,
`p10` et `p90` s'approchent des valeurs extrêmes observées. L'UI doit l'afficher
comme « estimation indicative sur N relevés », jamais comme des bornes de marché.
`sampleCount`, `productCount` et `storeCount` restent renseignés pour nuancer.

Une qualité sous le plancher de publication (2 prix) n'a **pas de ligne** : le
client doit gérer l'absence d'une qualité (pas de bio connu, par exemple).

## Consommation côté app

- **Lecture publique** : `listRule` et `viewRule` sont vides ; aucun compte n'est
  requis pour afficher un coût.
- **Hors sync Dexie** (comme `recipe_reviews` / `recipe_stats`) : pas de
  tombstone, pas d'inscription au registre de synchronisation. La donnée est
  quasi statique, lue à la demande.
- **Calcul côté client** : le coût d'une recette se dérive des quantités de
  `recipes.ingredients` et de `pricePer`. La conversion quantité → kg/l/unité
  passe par [`UnitConverter`](../svelte-app/src/lib/utils/UnitConverter.ts), qui
  ne connaît pas encore toutes les conversions pièce → grammes (banane, pomme de
  terre, concombre, chou, patate douce…). Une conversion manquante doit produire
  « coût indisponible », jamais une valeur inventée.
- **UI de coût** : chantier séparé, non livré. Le contrat ci-dessus est ce
  qu'elle consomme.

## Licence et exposition

- Source : [Open Prices](https://prices.openfoodfacts.org), données **ODbL 1.0**.
- Le seed (`ingredient-prices.json`) est publié sous la même licence, avec
  attribution ; voir [`LICENSE-DATA.md`](../scripts_dev/prices/LICENSE-DATA.md).
- Le dépôt est public et le seed est une base dérivée : attribution visible dans
  l'UI de coût (« Prix estimés à partir d'Open Prices (ODbL) ») et pas de
  réappropriation des données.
- Écriture serveur uniquement : `create` / `update` / `delete` sont réservés au
  superuser et aux migrations.

## Rejouer ou rafraîchir

La procédure complète (téléchargement des dumps, build, validation, triage,
import) est dans [`scripts_dev/prices/README.md`](../scripts_dev/prices/README.md)
§ Rejouer. Côté app, retenir que le seed **et** le rapport de build sont
régénérés ensemble, et que l'import est idempotent (une seconde passe n'écrit
rien).

## Limites connues (snapshot 2026-11-23)

| Mesure | Valeur |
|---|---:|
| Ingrédients du catalogue | 845 |
| Ingrédients avec au moins une estimation | 649 |
| Lignes de seed | 1 059 (A 206 · B 247 · C 251 · D 355) |
| Ingrédients sans estimation | 196 |
| Refs utilisées en recette couvertes | 420 / 527 (80 %) |

Les 196 absences sont motivées dans la curation :

- `no-category` (97) — aucun tag Open Prices ne décrit le produit : espèces de
  poisson peu courantes, abats non spécifiés, gibier, coquillages, formes
  fraîches dont seul le transformé est tagué.
- `insufficient-data` (35) — un tag décrit bien le produit, mais l'échantillon
  utilisable est sous le plancher de 2 prix (ou non dérivable au kg/l).
- `duplicate` (55), `composite` (8), `non-food` (1) — décisions de curation.

Autres limites : 31 refs utilisées dans les recettes sont absentes du catalogue
(`pending`, hors seed) ; les herbes fraîches et certains poissons frais n'ont
pas de forme vendable isolable ; les lignes `D` sur petits formats (laurier,
épices, algues) ont une médiane élevée et une dispersion large.

## Voir aussi

- [`scripts_dev/prices/README.md`](../scripts_dev/prices/README.md) — protocole,
  curation, barème, rejouabilité.
- [`scripts_dev/prices/build-report.md`](../scripts_dev/prices/build-report.md) —
  couverture par ref, sensibilité, exclusions.
- [ADR 0019](adr/0019-prix-estimation-graduee.md) — pourquoi une estimation
  graduée plutôt qu'une exclusion.
- [ADR 0020](adr/0020-prix-donnees-separees-publiques.md) — pourquoi la donnée
  est séparée, publique et recalculée côté client.
- [`pocketbase_collections.md`](pocketbase_collections.md) — règles API et index.
