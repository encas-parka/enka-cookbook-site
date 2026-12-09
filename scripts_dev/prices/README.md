# Prix des ingrédients — protocole et build

Estimer le **coût d'une recette** en France, en EUR : une borne basse, une
borne haute et une estimation « bio », par ingrédient. Ce ne sont pas des prix
exacts — marque, magasin, saison et format varient — mais des ordres de
grandeur datés et sourcés.

La donnée est **séparée des recettes** : la collection `ingredient_prices`
porte une ligne par `ref` × `quality`, jointe à l'exécution. Le coût de la
recette est calculé côté client et affiché dans la fiche recette ; le contrat
de consommation est dans [`docs/ingredient-prices.md`](../../docs/ingredient-prices.md).

## Référence

- Protocole **v1.2.0** — les paramètres ci-dessous font foi.
- Snapshot de référence : **2026-11-23** (`dumps.json`), fenêtre de 24 mois
  glissants (`2024-11-23 → 2026-11-23`).

Ce document décrit le protocole, la source et l'outillage — pas l'avancement du
chantier. Les chiffres du dernier build sont dans `build-report.md` ; l'état,
les décisions ouvertes et les points de curation à arbitrer vivent dans le
handoff de session (`.scratch/`).

### Formes canoniques en frais/vrac

Tags OFF **singuliers** pour le régime `CATEGORY` : `en:tomatoes`,
`en:apples`, `en:bananas`, `en:carrots`, `en:potatoes`, `en:onions`, `en:lemons`,
`en:leeks`, `en:zucchini`, `en:leaf-salads` (les variantes plurielles sont vides).
Les fruits et légumes sortent à l'unité `kg` ; la salade est à l'unité `unit`
(40 prix `UNIT` contre 7 `KILOGRAM`). Les valeurs du tableau ci-dessous
proviennent du snapshot de référence : elles illustrent le choix de tag, elles
ne sont pas contractuelles.

| Ref | Ingrédient | Tag | Conventionnel | Bio |
|---|---|---|---|---|
| `ibtbnq` | Tomate | `en:tomatoes` | 3,49 €/kg (1,94–5,99) n=89 A | 4,95 €/kg n=32 B |
| `i6jlwm` | Pomme | `en:apples` | 2,99 €/kg (1,97–3,99) n=79 A | 3,25 €/kg n=51 A |
| `9vpwp5` | Banane | `en:bananas` | 1,99 €/kg (1,30–2,34) n=78 A | 1,99 €/kg n=40 B |
| `eouu0v` | Carotte | `en:carrots` | 1,99 €/kg (1,49–2,72) n=72 A | 2,68 €/kg n=48 B |
| `18dy4e` | Pomme de terre | `en:potatoes` | 1,99 €/kg (1,30–3,79) n=53 A | 2,65 €/kg n=42 B |
| `rtavky` | Oignon | `en:onions` | 2,86 €/kg (1,20–3,97) n=26 B | 3,10 €/kg n=22 B |
| `5cg0yu` | Citron jaune | `en:lemons` | 3,99 €/kg (2,49–5,80) n=33 B | 3,95 €/kg n=33 B |
| `l3fs10` | Poireau | `en:leeks` | 2,95 €/kg (1,79–4,60) n=49 B | 4,19 €/kg n=25 B |
| `9zozfk` | Courgette | `en:zucchini` | 2,60 €/kg (1,76–3,96) n=58 A | 3,20 €/kg n=39 B |
| `j1vp47` | Salade | `en:leaf-salads` | 1,37 €/unité (1,09–1,67) n=16 C | `null` (7 prix) |

Enseignements durables : la déduplication retire beaucoup de doublons
jour/magasin (tomates 172 → 132, pommes 212 → 136, pommes de terre 163 → 93) ;
les prix de l'unité minoritaire sont exclus (`excludedUnit`) ; la salade est le
point faible (n=16, un magasin porte 67 % des prix, bio sous le seuil). Le bio
banane est égal au conventionnel avec des quantiles serrés (1,89–2,31) : un
signal de tag trop large, à recontrôler à chaque snapshot. Les recettes
utilisent souvent la pièce pour la banane (9 fois sur 10) et parfois la pomme
de terre : `UnitConverter` connaît déjà tomate, oignon, poireau, courgette,
citron et carotte, mais **pas la banane ni la pomme de terre** dans ce tableau
de référence ; le calcul nutrition/coût complète les conversions pièce.

## Source et licence

Source primaire : [Open Prices](https://prices.openfoodfacts.org) — données
**ODbL 1.0**, code AGPL-3.0. Le build lit les **dumps JSONL quotidiens**
(`prices`, `products`, `locations`) : l'API live a été instable (timeouts/504)
et ne doit servir qu'aux sondes. Les dumps ne sont jamais commités ; leur URL,
date et sha256 sont figés dans [`dumps.json`](./dumps.json).

Le seed et le rapport sont diffusés avec la même attribution : voir
[`LICENSE-DATA.md`](./LICENSE-DATA.md). Les scripts suivent la licence du
dépôt (`readme.md`, GPL-3.0).

## Protocole v1.2

| Paramètre | Valeur |
|---|---|
| Périmètre | France (`FR`), EUR ; champ `country` en base pour un élargissement ultérieur |
| Fenêtre | **24 mois glissants** se terminant au `snapshotDate` ; pas de correction d'inflation |
| Filtres | lieu FR, devise EUR, `duplicate_of=null`, `price_is_discounted=false`, date dans la fenêtre |
| Régimes | `PRODUCT` (emballé, prix au kg/l calculé) et `CATEGORY` (vrac/frais, `price` déjà par `price_per`) |
| Déduplication | `(produit ou catégorie, magasin, date)` ; l'id de prix le plus faible est conservé |
| Anti-domination | **cap 5** prix par produit (`PRODUCT`) ou par magasin (`CATEGORY`), échantillonnés régulièrement par date |
| Statistiques | `median`, `p10`, `p90` uniquement ; pas de `min`/`max`/`avg` en base |
| Stabilité | médiane cap 5 vs médiane « 1 observation par produit/magasin » ; écart > 20 % → rétrogradation d'un niveau |
| Bio | labels `en:organic`, `en:eu-organic`, `en:organic-eggs`, `fr:ab-*` |
| `minPublishSample` | 2 prix : plancher de publication ; en dessous, aucune ligne |
| `minSample` | 10 prix : seuil des grades A/B/C ; entre 2 et 9, la ligne est en **D** (indicatif) |
| Confiance | `A` : n ≥ 50, ≥ 10 produits (`PRODUCT`), ≥ 10 magasins ; `B` : n ≥ 20, ≥ 5 produits (`PRODUCT`), ≥ 5 magasins ; `C` : n ≥ 10 ; `D` : 2 ≤ n < 10 ; instabilité → −1 niveau (jamais sous C) |
| Œufs | prix **à l'unité** ; nombre extrait de `quantity` (`12 pcs`, `6 x 60 g`, `x6`) ou du nom, sinon poids / 55 g ; boîtes de 4 à 30 |
| Conversion | la collection ne stocke que `pricePer` (`kg`/`l`/`unit`) ; `UnitConverter` côté app convertit la quantité de recette |

### Compteurs

- `sampleCount` : prix effectivement utilisés par les quantiles, **après** cap.
- `productCount` / `storeCount` : couverture **avant** cap (après dédup et
  filtres), pour l'audit et la confiance ; `productCount` vaut `null` en
  `CATEGORY`.
- `periodFrom` / `periodTo` : dates observées de l'échantillon capé.

Conséquence du cap : une ref portée par un seul produit (ou un seul magasin
en `CATEGORY`) plafonne à 5 prix ; avec un plancher de publication à 2, elle
produit une ligne en **D**, pas une estimation de marché.

### Barème de qualité (protocole 1.2.0)

Le seuil n'est plus une exclusion mais un **grade**. Une ligne est publiée par
qualité (`conventional` / `organic`) dès **2 prix** :

| Prix par qualité | Ligne | Bornes | Grade |
|---|---|---|---|
| 0 ou 1 | non | — | — |
| 2 à 9 | oui | `p10`/`p90` = fourchette **observée** | **D — indicatif** |
| ≥ 10 | oui | `p10`/`p90` | A / B / C |

Une valeur de grade D n'est pas un percentile de marché : avec si peu de
points, `p10`/`p90` se rapprochent des valeurs observées extrêmes. L'UI
n'affiche ni la lettre de grade ni le nombre de relevés : une ligne `D` incluse
fait passer « Confiance : basse ». `sampleCount`, `productCount` et `storeCount`
restent des champs d'audit du build ; ils ne sont ni fetchés, ni stockés dans
le cache app, ni affichés. Voir [`docs/ingredient-prices.md`](../../docs/ingredient-prices.md)
§ Sémantique des grades.

Les `unpriced` de curation (composite, non-food, doublon, aucune catégorie)
restent hors seed : ce sont des absences de donnée pertinente, pas un seuil.

### Seed

`ingredient-prices.json` : tableau trié par `ref` puis `quality`, une ligne
par `ref` × `quality` (`conventional`/`organic`). Champs : `ref`, `country`,
`currency`, `quality`, `pricePer`, `median`, `p10`, `p90`, `sampleCount`,
`productCount`, `storeCount`, `periodFrom`, `periodTo`, `confidence`, `source`,
`sourceRef`, `snapshotDate`, `computedAt`, `protocolVersion`.

`null` = non mesuré, jamais `0`. Une qualité sous `minPublishSample` (2) n'a
pas de ligne ; entre 2 et 9 prix, la ligne est en confiance `D`. Le nom n'est
pas dupliqué : jointure avec `ingredients` par `ref`.

## Stockage PocketBase

La collection `ingredient_prices` porte le seed tel quel : une ligne par
`ref` × `country` × `quality`, index unique. Lecture publique (`listRule` et
`viewRule` vides), écriture réservée au serveur (migration et import). Elle est
**hors moteur de sync** : ni tombstone ni canal de synchronisation. L'app la
met dans un **cache Dexie public**, lue en cache-first puis rafraîchie en
arrière-plan, conservée hors ligne et jamais purgée aux transitions
d'identité.

- Schéma : la collection `ingredient_prices` du snapshot `pocketbase/pb_migrations/`.
- Import : [`import.ts`](./import.ts), idempotent (comparaison ligne à ligne,
  aucune écriture si rien ne change) ; à lancer depuis la racine du dépôt.

PocketBase ne stocke pas `null` dans un champ number : en `CATEGORY`,
`productCount` vaut `null` dans le seed et **0** en base. L'import traite
`null ↔ 0` comme égal — sinon chaque passe produirait des mises à jour
infinies. Le compte reste un champ d'audit du build ; le client ne le lit pas.

## Curation

`curation.json` : une entrée par ref du catalogue, `priced` ou `unpriced`
motivé (`composite`, `no-category`, `non-food`, `duplicate`,
`insufficient-data`).

Entrée `priced` : `categoryTag` OFF, `excludeTags`, `unit`, `sanity`,
`minQuantity`, et pour les œufs `eggPack`, `minUnitCount`, `maxUnitCount`.
Défauts : `sanity` par type et par unité, plancher de format `0.25` kg/l sauf
épices, vrac (`pF`) et unités ; un `sanity` ou `minQuantity` explicite gagne.

Les refs utilisées dans les recettes mais absentes du catalogue restent
`pending` dans le rapport, hors seed, jusqu'au nettoyage du catalogue.

### Volume ou identité

Deux causes de non-publication n'ont pas le même statut, et les confondre est
l'erreur à éviter :

- **Volume insuffisant** — le tag décrit le bon produit, mais l'échantillon
  passe sous le plancher de publication. C'est un fait mesuré, révisable à
  chaque snapshot : `triage-insufficient.ts` rejoue la mesure et signale les
  refs devenues publiables.
- **Identité refusée** — le tag décrit un autre produit (espèce voisine,
  conserve, plat préparé, mélange) ou aucun tag ne le décrit. Le volume n'y
  change rien : la ref reste `unpriced`, quel que soit le nombre de prix.

Une conversion en `priced` ne se déduit donc jamais du seul compteur : elle
exige que la note de curation atteste l'identité du tag. Les notes qui
disqualifient un tag (« conserves », « plat préparé », « trop large ») sont des
verdicts d'identité, pas des seuils à réévaluer.

### Curation par lots

La curation se fait par lots de 40, dans `.scratch/analysis/price-curation/`
(transient). Deux outils :

- [`tag-search.ts`](./tag-search.ts) — construit ou lit l'index
  `.scratch/analysis/price-tag-index.json` depuis les dumps : prix FR/EUR sur
  24 mois, produits/magasins, bio, unités dérivées, exemples de produits et
  co-tags. Chercher en **anglais** (`butter`, `flour`, `tomato`), vérifier un
  tag exact avec `--tag`.
- [`validate-lot.ts`](./validate-lot.ts) — vérifie qu'un lot couvre exactement
  sa worklist, que les descripteurs sont valides, et que chaque tag `priced` a
  au moins 10 prix et 2 produits/magasins. Refuse `en:spices` et
  `en:herbs-and-spices`, signale les tags larges.

Un lot est un tableau JSON de descripteurs, même forme que
`curation.json.items`. Le merge dans `curation.json` est centralisé après
validation ; le build et `validate.ts` tranchent la couverture réelle.

```bash
bun run scripts_dev/prices/tag-search.ts --rebuild
bun run scripts_dev/prices/tag-search.ts "flour" --product
bun run scripts_dev/prices/validate-lot.ts \
  --lot .scratch/analysis/price-curation/lot-01.curation.json \
  --worklist .scratch/analysis/price-curation/lot-01.worklist.tsv
```

## Rejouer

```bash
# 1. Figer les dumps (les télécharge si absents ; --verify-only pour un snapshot déjà présent)
bun run scripts_dev/prices/fetch-dumps.ts --snapshot 2026-11-23

# 2. Build : seed + rapport
bun run scripts_dev/prices/build.ts

# 3. Contrôle
bun run scripts_dev/prices/validate.ts
# gate de couverture : chaque ref du catalogue doit avoir une entrée de curation
bun run scripts_dev/prices/validate.ts --strict-coverage

# 4. Tests de la zone
bun test scripts_dev/prices
```

`build.ts` vérifie par défaut les sha256 des dumps ; `--no-verify` est réservé
au diagnostic. `--through <date>` termine la fenêtre à une autre date (même
usage).

### Mettre à jour dans un à deux ans

1. Choisir la date du nouveau dump et lancer `fetch-dumps.ts --snapshot
   <date>` (sans `--verify-only`).
2. Vérifier que `dumps.json` a bien changé (date, sha256) et relancer
   `build.ts` puis `validate.ts`.
3. Lire `build-report.md` : couverture, stabilité, exclusions, non renseignés.
4. Relancer `triage-insufficient.ts` : il re-mesure les refs restées `unpriced /
   insufficient-data` contre le barème courant (le volume change d'un snapshot à
   l'autre, l'identité produit non) et écrit son rapport dans
   `.scratch/analysis/price-triage/`.
5. Versionner le nouveau seed et le rapport avec la curation ajustée ; le
   protocole reste reconstructible depuis `dumps.json` et `curation.json`.

### Dumps du snapshot 2026-11-23

Open Prices ne conserve pas d'archive : le label `snapshotDate` est la date de
récupération du dump publié ce jour-là. Le **sha256** de `dumps.json` est la
seule garantie d'identité du contenu ; re-télécharger plus tard le même label
peut produire un autre fichier, que `build.ts` refusera sans `--no-verify`.

| Dump | Fichier local | Taille | sha256 |
|---|---|---:|---|
| prices | `open-prices-2026-11-23.jsonl.gz` | 23 266 364 o | `329576c8b3fa2e9dffa537fbfaaacf123de0530c460a6857d9eb19c05137ca77` |
| products | `open-prices-2026-11-23-products.jsonl.gz` | 20 729 358 o | `0753c747d9008d0aa680408f8cd0dbc9769c8fdb69572a6cd7d6887bfa5f7af4` |
| locations | `open-prices-2026-11-23-locations.jsonl.gz` | 1 272 508 o | `e0fd535ac93a3137a1a048d8827255f71aba7a9840357060bcc440cc5d360eed` |

URLs : `https://prices.openfoodfacts.org/data/{prices,products,locations}.jsonl.gz`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `lib.ts` | types, parsing, normalisation, dédup, cap, quantiles, confiance, validations |
| `build.ts` | lit les dumps et la curation, produit le seed et le rapport |
| `validate.ts` | contrôle la curation, le seed, le snapshot et la fenêtre |
| [`tag-search.ts`](./tag-search.ts) | index des tags OFF : couverture, unités, exemples, co-tags |
| [`validate-lot.ts`](./validate-lot.ts) | contrôle d'un lot de curation contre sa worklist |
| [`triage-insufficient.ts`](./triage-insufficient.ts) | re-mesure les refs `insufficient-data` au barème courant ; rapport dans `.scratch/` |
| `fetch-dumps.ts` | télécharge les dumps, calcule les sha256, écrit `dumps.json` |
| [`import.ts`](./import.ts) | import idempotent du seed dans PocketBase |
| `curation.json` | descripteurs `priced`/`unpriced` |
| `dumps.json` | snapshot figé : date et sha256 des trois dumps |
| `ingredient-prices.json` | seed commité, une ligne par `ref` × `quality` |
| `build-report.md` | couverture, sensibilité, exclusions, non renseignés, limites |
| `lib.test.ts`, `build.test.ts` | tests unitaires et build d'intégration sur dump synthétique |
| `LICENSE-DATA.md` | licence ODbL du seed et attribution Open Prices |

## Pièges

- **Dump = IDs** : joindre `prices.product` → `products` et `prices.location`
  → `locations` ; les prix sont des chaînes décimales.
- **`price_per` null sur `PRODUCT`** : calculer depuis `product.quantity` /
  `product_quantity` ; exclure si la quantité n'est pas exploitable.
- **`CATEGORY`** : `price` est déjà par `price_per` ; `receipt_quantity` est
  la quantité achetée, pas un diviseur. Filtrer l'unité curée : une catégorie
  peut mélanger `KILOGRAM` et `UNIT` (citron : 84 kg vs 21 unités).
- **Déduplication `CATEGORY`** : un même magasin peut saisir plusieurs prix
  le même jour ; la clé `(catégorie, magasin, date)` en retire jusqu'à 40 %.
  Le cap 5 par magasin fait le reste.
- **Salade** : `en:leaf-salads` est à l'unité, pas au kg ; ne pas forcer `kg`.
- **Conversion pièce → g** : les prix sont au kg pour la plupart des frais,
  mais les recettes utilisent parfois la pièce. Le tableau de référence
  `UnitConverter` couvre déjà tomate, oignon, poireau, courgette, citron et
  carotte ; banane et pomme de terre y manquent encore, mais le calcul
  nutrition/coût a ajouté ses propres règles pièce. Le seed reste inchangé.
- **`product_quantity=0`** sur les œufs : le compte est dans `quantity` ou le
  nom.
- **Multi-attribution** : un produit peut porter plusieurs tags curés
  (basmati et riz long, penne et pâtes sèches) ; les exclusions explicites
  évitent les doubles comptages non voulus.
- **Catégories trop larges** : `en:sugars`, `en:salts`, `en:vinegars`,
  `en:rices`, `en:pastas` ; descendre à la sous-catégorie.
- **Sans plancher de format**, le sel monte à 4,40 €/kg et la farine à
  1,41 €/kg au lieu de 0,99 et 0,74.
- **« Tous les prix » est produit-dominé** : le cap 5 est obligatoire ; le
  rapport affiche l'écart avec la médiane non capée.
- **API live instable** : ne pas bâtir un build dessus.
- **`uuid: ''`** dans deux recettes : le scan des orphelines ignore les refs
  vides.
