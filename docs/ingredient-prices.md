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
(non applicable). L'import traite `null ↔ 0` comme égal. Ce compteur reste un
champ de la collection pour l'audit et le barème ; l'app ne le lit pas.

## Sémantique des grades

| Grade | Échantillon | Ce que la valeur est |
|---|---|---|
| `A` | n ≥ 50, ≥ 10 produits (`PRODUCT`) ou magasins, échantillon stable | estimation de marché solide |
| `B` | n ≥ 20, ≥ 5 produits ou magasins, stable | bonne estimation |
| `C` | n ≥ 10 | estimation utilisable, dispersion possible |
| `D` | 2 ≤ n < 10 | **fourchette observée**, pas un percentile de marché |

Une ligne `D` n'est pas un quantile de population : avec deux à neuf relevés,
`p10` et `p90` s'approchent des valeurs extrêmes observées. Le grade `D` reste
public dans la donnée, mais l'UI ne montre **ni la lettre, ni le nombre de
relevés** : la phrase « estimation indicative sur N relevés » n'est pas
affichée. Une ligne `D` incluse abaisse toujours la confiance affichée à
« basse » (seuils en § Consommation côté app). Les compteurs `sampleCount`,
`productCount` et `storeCount` restent dans la collection pour le barème et
l'audit ; ils ne sont ni fetchés, ni stockés dans le cache app, ni affichés.

**Arbitrage produit du 25-11-2026** : l'[ADR 0019](adr/0019-prix-estimation-graduee.md)
exigeait la phrase « estimation indicative sur N relevés » pour distinguer une
ligne `D`. L'intention — ne jamais présenter un `D` comme un prix de marché — est
préservée par « Confiance : basse » ; la lettre de l'ADR ne l'est pas. L'ADR reste
la référence du barème, sa condition d'affichage est remplacée par cette
décision produit, sans nouvel ADR : cette documentation en porte l'arbitrage.

Une qualité sous le plancher de publication (2 prix) n'a **pas de ligne** : le
client doit gérer l'absence d'une qualité (pas de bio connu, par exemple).

## Consommation côté app

- **Lecture publique** : `listRule` et `viewRule` sont vides ; aucun compte n'est
  requis pour afficher un coût.
- **Hors moteur de sync, cache Dexie public** (comme `ingredient_nutrition`,
  `recipe_reviews`, `recipe_stats`) : ni tombstone, ni inscription au registre.
  Les lignes vont dans la table locale `ingredientPrices` (clé `[ref+quality]`).
  Lecture **cache-first**, rafraîchissement réseau en arrière-plan, cache
  conservé hors ligne et jamais purgé aux transitions d'identité. Pas de fetch
  global au boot ni de SSE : le chargement est déclenché à l'ouverture de la
  fiche recette, par un handler, jamais par un `$effect` qui lit les ingrédients.
- **Champs fetchés** : `id`, `ref`, `country`, `currency`, `quality`, `pricePer`,
  `median`, `p10`, `p90`, `confidence`, `snapshotDate`, `updated`. Les compteurs
  `sampleCount`, `productCount` et `storeCount` ne sont ni fetchés, ni stockés,
  ni affichés.
- **Calcul côté client** : le **coût de la recette** se dérive des quantités de
  `recipes.ingredients` et des estimations de prix par ingrédient. La conversion
  quantité → kg/l/unité passe par
  [`UnitConverter`](../svelte-app/src/lib/utils/UnitConverter.ts), qui ne
  connaît pas encore toutes les conversions pièce → grammes (banane, pomme de
  terre, concombre, chou, patate douce…). Une conversion manquante doit produire
  « coût indisponible », jamais une valeur inventée.
- **UI de coût** : dans la section « Nutrition et coût » de la fiche recette,
  une carte par qualité, côte à côte, sans toggle. Chaque carte porte, dans
  cet ordre, le coût pour N couverts, le coût par couvert (invariant), puis en
  pied la fiabilité de sa propre qualité : confiance (« Confiance :
  haute/moyenne/basse »), couverture (« N sur M comptabilisés ») et
  ingrédients non comptabilisés, nommés. La fiabilité est un attribut de la
  qualité, jamais d'une métrique : elle n'apparaît qu'une fois, dans la carte
  concernée. Chaque montant affiche la médiane puis l'intervalle `p10 < p90`.
  Le bio porte un pictogramme de feuille. Une qualité sans ligne affiche
  « — », sans confiance. Le tableau détaille les deux qualités, sans mise en
  avant, avec le coût de la ligne au-dessus du prix unitaire, sans colonne de
  grade ni compteur de relevés, et rappelle en bas les non comptabilisés avec
  leur motif. La date du snapshot est visible, et l'attribution ODbL rappelée
  en § Licence et exposition.
- **Éditeur de recette** : même génération à la demande que la nutrition —
  couverts **figés au clic**, marqueur « À recalculer » dès qu'une entrée
  bouge. Le coût total reste celui des couverts du clic, jamais rescale par les
  couverts courants du formulaire : une estimation périmée ne doit pas
  ressembler à un calcul à jour.
- **Confiance affichée** : ni lettre de grade, ni nombre de relevés. L'UI agrège
  la `confidence` et la couverture de chaque qualité en « Confiance : haute »
  (aucune ligne `D`, couverture ≥ 90 %), « Confiance : moyenne » (aucune ligne
  `D`, couverture ≥ 70 %) ou « Confiance : basse » (au moins une ligne `D` ou
  couverture < 70 %). Une ligne `D` abaisse donc toujours le niveau à « basse ».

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

L'import **filtre le seed sur le catalogue** : une ligne dont la `ref` n'existe
pas dans `ingredients` est ignorée, et le prune ne supprime que ces lignes
mortes. Une ligne valide au catalogue mais absente du seed est conservée
(transfert de fusion). Ordre de replay : **seeds avant amendements** — voir la
phase E de [`doc_migrationPb.md`](../scripts_dev/doc_migrationPb.md).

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
