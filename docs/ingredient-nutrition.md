# Nutrition des ingrédients — valeurs pour 100 g

Scope: contrat de données de `ingredient_nutrition`, sémantique des valeurs, des
états et des grades, consommation côté app, licences et couverture. Lire avant
d'afficher ou de calculer un apport nutritionnel.
Maintenance: mettre à jour à chaque migration de la collection, changement
d'édition de source ou de licence. La **production** (curation, build, contrôle)
vit dans [`scripts_dev/nutrition/`](../scripts_dev/nutrition/) — ce document n'en
duplique pas les paramètres.

## Objet

Donner un **ordre de grandeur** nutritionnel par ingrédient : huit valeurs pour
100 g, avec un indicateur de confiance par ligne. Ce ne sont pas des valeurs de
laboratoire pour le produit exact de l'utilisateur — la variété, la marque, la
saison et le mode de cuisson font varier les teneurs.

La donnée est un **invariant**, pas une donnée de marché : pas de période, pas de
médiane, pas d'historique. Sa fraîcheur se lit dans l'édition de sa source
(CIQUAL 2025), pas dans une date de relevé.

Comme pour les prix, elle est **séparée des recettes** : aucune valeur n'est
copiée dans une recette, l'apport se joint à l'exécution par `ref`.

## Contrat de données

Collection `ingredient_nutrition`, une ligne par **`ref`** (index unique
`idx_ingredient_nutrition_ref`).

| Champ | Type | Sens |
|---|---|---|
| `ref` | text | identifiant d'ingrédient, jointure avec `ingredients.u` |
| `values` | json | les 8 nutriments pour 100 g, `null` si non mesuré |
| `source` | text | `ciqual`, `off`, `label` ou `manual` |
| `confidence` | text | `A`, `B` ou `C` |
| `created` / `updated` | autodate | horodatage PocketBase |

**`null` = non mesuré, jamais `0`.** D'où le JSON : un champ number PocketBase
stockerait `0` pour une valeur absente, et `0 g de lipides` n'est pas
`lipides inconnus`. Le client doit propager le `null` (afficher « non renseigné »),
jamais le remplacer par zéro dans un total.

Le dataset est **maigre** ; la curation est **riche**. `state` (cru, sec, cuit,
appertisé), `method` (exact, alias, approx), `sourceId` et la note de décision
restent dans `curation.tsv`, jamais en base : ce sont des traces d'atelier, pas
des données d'affichage.

Schéma : collection `ingredient_nutrition` du snapshot `pb_migrations/`.

## Sémantique des valeurs

Clés de `values`, dans l'ordre du contrat :

| Clé | Unité | Sens |
|---|---|---|
| `energyKcal` | kcal / 100 g | énergie (CIQUAL fournit kcal et kJ ; seul kcal est conservé) |
| `proteinG` | g / 100 g | protéines |
| `carbohydrateG` | g / 100 g | glucides |
| `sugarsG` | g / 100 g | dont sucres |
| `fatG` | g / 100 g | lipides |
| `saturatedFatG` | g / 100 g | dont acides gras saturés |
| `fiberG` | g / 100 g | fibres |
| `saltG` | g / 100 g | **sel**, pas sodium |

- La base est **100 g**, jamais 100 ml. Les liquides sont convertis à la densité
  de leur catégorie au moment de la curation.
- `traces` vaut `0` : c'est une teneur mesurée sous le seuil, pas une absence de
  mesure. Seule l'absence d'analyse produit `null`.
- **Le sel ajouté en cuisson n'est pas inclus.** Une recette qui sale doit
  compter son sel séparément ; c'est pourquoi les entrées CIQUAL « cuites avec
  sel ajouté » ne sont jamais utilisées.
- L'**état de mesure** est figé dans la valeur : un fruit `pF: true` porte des
  valeurs crues, une tomate en conserve des valeurs appertisées. Le client ne
  corrige jamais par un facteur de cuisson.

## Sémantique des grades

| Grade | Sens | Ce que la valeur est |
|---|---|---|
| `A` | même aliment, même état (correspondance exacte) | valeur de table directe |
| `B` | même aliment, libellé ou variante commerciale différente | valeur de table avec un défaut connu (T55, crème 30 %) |
| `C` | proxy assumé, écart connu | estimation utilisable, pas une mesure du produit |

Il n'y a **pas de grade `D`** : une ligne existe ou n'existe pas. Une ref sans
ligne n'est pas « zéro » ; l'UI affiche « non renseigné » et exclut l'ingrédient
du calcul, en signalant le taux de couverture.

## Sources et licences

Ordre de préférence : source qui documente **directement** l'ingrédient dans sa
forme mesurée. CIQUAL d'abord pour les aliments génériques ; Open Food Facts ou
étiquette pour un produit de marque ou une forme absente de CIQUAL ; saisie
manuelle en dernier recours, toujours en confiance `C`.

| `source` | Origine | Licence |
|---|---|---|
| `ciqual` | CIQUAL 2025, ANSES, édition 2025-11-03 | **CC-BY-4.0** : attribution obligatoire, pas de partage à l'identique |
| `off` | Open Food Facts | **ODbL 1.0** : attribution, partage à l'identique sur une extraction substantielle |
| `label` | étiquette du produit, relevée à la main | aucune obligation propre |
| `manual` | saisie documentée (USDA, fiche fabricant) | selon la source citée dans la curation |

Le dépôt est public et le seed est publié : l'attribution CIQUAL doit être
visible dans l'UI (« Valeurs issues de la table CIQUAL (ANSES, CC-BY-4.0) »).
L'usage d'OFF reste **ponctuel** (23 refs au snapshot) : le volume est trop
faible pour déclencher le partage à l'identique de l'ODbL sur le seed entier,
mais un élargissement d'OFF devra être réévalué à ce moment-là.

Écriture serveur uniquement : `create` / `update` / `delete` sont réservés au
superuser et aux migrations.

## Consommation côté app

- **Lecture publique** : `listRule` et `viewRule` vides ; aucun compte requis.
- **Hors moteur de sync, cache Dexie public** (comme `ingredient_prices`,
  `recipe_reviews`, `recipe_stats`) : ni tombstone, ni inscription au registre
  de synchronisation. Les lignes vont dans la table locale `ingredientNutrition`
  (clé `ref`) : lecture cache-first, conservation hors ligne, aucune purge aux
  transitions d'identité.
- **Chargement paresseux** : pas de fetch global au boot, pas de SSE. Il est
  déclenché à l'ouverture d'une fiche recette, par un handler, jamais par un
  `$effect` qui lit les ingrédients. La lecture est **cache-first**, puis le
  rafraîchissement réseau se fait en arrière-plan ; un échec réseau conserve le
  cache.
- **Champs fetchés** : `id`, `ref`, `values`, `source`, `confidence`, `updated`.
- **Calcul par couvert** : somme des `quantité × valeur / 100` sur les
  ingrédients inclus, divisée par `plate`. Changer le nombre de couverts met à
  l'échelle quantités et diviseur de la même façon : la valeur par couvert est
  invariante. Les ingrédients non résolus sont comptés à part, jamais à zéro.
  Les lignes de type `non-alimentaire` (consommables de recette) sont
  exclues du calcul et du dénominateur — aucune donnée n'est attendue pour
  elles (voir [ingredient-catalogue.md](ingredient-catalogue.md)). En prix,
  elles sont traitées comme toute ligne : manquantes tant qu'aucune source
  ne les couvre, valorisées dès qu'une ligne de prix existe.
- **UI** : la section « Nutrition et coût » de la fiche recette affiche les
  huit valeurs **par couvert** directement, sans repli — l'énergie en tête,
  les sept autres en grille. Un nutriment `null` s'affiche « non renseigné » ;
  un total auquel il manque une valeur est précédé de `≥`. La couverture
  (« X ingrédients sur Y pris en compte »), le sel non compté et les
  ingrédients non comptés sont visibles d'emblée. Les lignes `au goût` sont
  signalées comme **non chiffrées** et sortent du dénominateur.
- **Éditeur de recette** : les estimations y sont **générées à la demande**
  (« Générer l'estimation », puis « Recalculer »), sur l'état du formulaire et
  non sur la version enregistrée. Le calcul part de quantités normalisées
  **recalculées sur une copie** : les champs persistés ne sont à jour qu'à la
  sauvegarde, donc les relire tels quels donnerait des lignes à quantité nulle.
  Les couverts du calcul sont **figés au clic** ; modifier une quantité, une
  unité, la liste des ingrédients ou les couverts marque l'estimation « À
  recalculer » sans effacer les chiffres affichés. La génération est impossible
  sans couverts valides ni ingrédient chiffré, et le motif est annoncé en clair.
  Le cache étant celui de la fiche, une recette déjà ouverte reste estimable
  hors ligne.
- **Dépendance aux unités** : la conversion pièce, botte, gousse, tête, pincée →
  grammes passe par [`UnitConverter`](../svelte-app/src/lib/utils/UnitConverter.ts).
  Une conversion manquante produit « non calculable », jamais une valeur
  inventée. Les conversions ajoutées doivent être versionnées et testées.

## Couverture (snapshot 2026-11-24)

| Mesure | Valeur |
|---|---:|
| Ingrédients du catalogue | 845 |
| Refs dans le seed | 821 (97,2 %) |
| Refs exclues (`unmapped`, motivées) | 24 |
| Sources du seed | ciqual 793 · off 23 · manual 5 |
| Confiance du seed | A 462 · B 236 · C 123 |

| Nutriment | Refs renseignées | Refs `null` |
|---|---:|---:|
| `energyKcal` | 817 | 4 |
| `proteinG` | 819 | 2 |
| `carbohydrateG` | 815 | 6 |
| `sugarsG` | 768 | 53 |
| `fatG` | 751 | 70 |
| `saturatedFatG` | 737 | 84 |
| `fiberG` | 773 | 48 |
| `saltG` | 735 | 86 |

## Limites connues

- **24 refs sans données** : mélanges d'épices sans proportions (ras el hanout,
  garam masala, zaatar), additifs (colorants, liquid smoke), matériaux
  reclassés depuis en `non-alimentaire` et exclus par construction (papier
  cuisson, voir ci-dessous), formes absentes de CIQUAL (aquafaba, ortie,
  shiso, verveine, férule). Elles sont listées avec leur raison dans le
  rapport de build.
- **Consommables `non-alimentaire`** : les entrées de ce type (papiers de
  cuisson, brochettes, serviettes, film alimentaire…) n'ont pas de ligne
  nutrition et ne dégradent plus la couverture — elles sont hors
  dénominateur par construction.
- **4 refs sans énergie**, laissées `null` plutôt que d'inventer : agar-agar,
  champignon noir séché, gousse de vanille, estragon.
- **16 énergies dérivées par Atwater** (`4 P + 4 G + 9 L + 2 fibres`), confiance
  `C` : l'énergie manque dans CIQUAL, la dérivation est documentée ligne par
  ligne. Atwater ignore l'alcool et les acides organiques, d'où des exceptions
  explicites (vin, madère, vinaigre de cidre).
- **Sel vs sodium** : le sel déclaré CIQUAL fait foi ; le sodium sert de repli
  quand le sel manque et de contrôle croisé. 17 écarts supérieurs à 20 % sont
  documentés et acceptés ; deux valeurs ont été corrigées après vérification
  externe (persil, vinaigre de cidre).
- **Approximations assumées** : farines mappées sur le grain correspondant
  (amarante, avoine, quinoa, lentilles), zestes d'agrumes, écorce d'orange
  séchée rapprochée de l'écorce confite — faute d'entrée CIQUAL plus proche.
- **Les 32 refs orphelines** utilisées en recette mais absentes du catalogue
  n'ont pas de valeur : elles plafonnent la couverture réelle à ~99 % des lignes
  de recettes tant que le catalogue n'est pas complété.

## Rejouer

```bash
bun run scripts_dev/nutrition/build.ts      # régénère curation.tsv, le seed et le rapport
bun run scripts_dev/nutrition/validate.ts   # gate : doit répondre « Dataset valide. »
```

Le build relit les curations (`.scratch/analysis/`), le catalogue et CIQUAL,
puis réécrit les trois artefacts ensemble. Le seed est reconstructible ; il est
versionné pour que l'app puisse le consommer sans rejouer la chaîne.

**Import** : [`scripts_dev/nutrition/import.ts`](../scripts_dev/nutrition/import.ts)
pousse le seed dans PocketBase, sur le modèle de
[`scripts_dev/prices/import.ts`](../scripts_dev/prices/import.ts). Il est
idempotent, en dry-run par défaut (`--dry-run`), avec `--no-prune` et
`--allow-remote` ; la cible est locale sauf `--allow-remote`.

Le seed est **filtré sur le catalogue** : une ligne dont la `ref` n'existe pas
dans `ingredients` est ignorée, et le prune ne supprime que ces lignes mortes.
Une ligne valide au catalogue mais absente du seed est conservée : elle peut
provenir d'un transfert de fusion (voir la phase E de
[`doc_migrationPb.md`](../scripts_dev/doc_migrationPb.md)).

Ordre de replay : **seeds avant amendements** — les fusions transfèrent ou
suppriment les lignes des refs absorbées.

```bash
bun run scripts_dev/nutrition/import.ts --dry-run
bun run scripts_dev/nutrition/import.ts
```

```mermaid
flowchart LR
  A["Curation<br/>curation.tsv"] --> B["build.ts"]
  C["CIQUAL 2025<br/>(XML)"] --> B
  B --> D["ingredient-nutrition.json"]
  B --> E["build-report.md"]
  D --> F["nutrition/import.ts"]
  F --> G[("ingredient_nutrition")]
```

## Voir aussi

- [`scripts_dev/nutrition/`](../scripts_dev/nutrition/) — `lib.ts` (règles),
  `build.ts`, `validate.ts`, `build-report.md`.
- [`pocketbase_collections.md`](pocketbase_collections.md) — règles API et index.
- [`ingredient-prices.md`](ingredient-prices.md) — chantier frère, même contrat
  de séparation et de lecture à la demande.
