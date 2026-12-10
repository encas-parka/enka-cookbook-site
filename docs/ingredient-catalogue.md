# Catalogue des ingrédients — conventions d'édition

> Référence des règles de nommage et de typage des entrées de la collection
> `ingredients`. La source de vérité est `static/data/ingredients.json` du repo
> Hugo (`enka-cookbook-site`), importée en PocketBase par la phase C de la
> migration.
>
> Les corrections ne s'écrivent pas en base à la main : elles s'expriment comme
> opérations dans `scripts_dev/nutrition/catalogue-amendments.json`, rejouées en
> phase E (voir `scripts_dev/doc_migrationPb.md` § Phase E). Ce document décrit
> les **règles** ; il ne duplique pas la liste des opérations.

## Deux axes indépendants : le rayon et le froid

Une entrée porte deux informations distinctes, souvent confondues.

- **`t` (type)** — le rayon / la catégorie d'achat, utilisé pour grouper
  l'affichage et les filtres.
- **`pF` / `pS`** — la contrainte de froid, **indépendante** du rayon.

Ne jamais déduire `pF` du type : un produit `lof` peut être `pF` (crème
fleurette) ou non (brique UHT), et l'inverse existe aussi.

Valeurs de `t` (libellé d'affichage entre parenthèses) : `legumes` (Fruits et
Légumes), `sec` (Produits Sec), `frais` (Produits Frais), `lof` (L.O.F —
laitiers, œufs, fromages), `animaux` (Viandes et Poissons), `epices`
(Assaisonnements), `sucres` (Sucrées), `autres`, `non-alimentaire`
(Non-alimentaire — consommables de recette, voir la règle dédiée plus bas).

Le rayonnage n'est **pas une règle absolue** : `t` regroupe l'affichage, il ne
décrit pas l'implantation d'un magasin. Une `(conserve)` peut donc rester dans
la famille de son produit. Décision du 27-11 : Maïs, Petit pois et Haricots
verts restent `legumes` ; Haricots blancs, Haricots rouges et Pois chiches
restent `sec` (famille du socle sec). Cet écart assumé ne se « corrige » pas.

## Règle `pF` — produit frais

`pF = true` quand le produit doit être conservé au froid **dès l'achat et avant
ouverture** (rayon frais) : fruits et légumes frais, crème fleurette, beurre,
fromages frais, viandes et poissons frais.

`pF = false` pour tout produit stable à température ambiante **avant**
ouverture, même s'il exige le froid **après** ouverture (brique UHT, conserve,
produit sec, surgelé).

Exemple de bascule : deux crèmes liquides — la fleurette est `pF = true` (au
froid dès l'achat), la brique UHT est `pF = false` (au froid seulement après
ouverture).

## Règle `pS` — produit surgelé

`pS = true` quand le produit est vendu et conservé **surgelé**. Un surgelé n'est
pas un « frais » : `(surgelé)` implique `pS = true` **et** `pF = false`.

## Règle `non-alimentaire` — consommables de recette

`t = non-alimentaire` pour les entrées de recette qui ne sont **jamais des
aliments** mais des consommables achetés pour la recette : papier aluminium,
papier cuisson, brochettes en bois, serviettes en papier, film alimentaire,
pailles et autres consommables courants créés comme entrées du même type.
Ces lignes portent une quantité en
unités — souvent proportionnelle aux couverts (8 brochettes, 4 feuilles) —
et entrent dans les listes de courses comme les autres lignes.

- **Pas de nutrition attendue** : aucune ligne `ingredient_nutrition` ;
  l'app les exclut du calcul nutritionnel et de son dénominateur de
  couverture (il n'y a aucune donnée à manquer). En prix, aucun traitement
  spécial : valorisées si une ligne `ingredient_prices` existe un jour,
  manquantes génériques sinon.
- **Pas `autres`** : `autres` reste le fourre-tout alimentaire (eau, pain,
  agar-agar…) ; un consommable rangé là devient indiscernable d'un aliment
  dans les listes groupées.
- **Pas le champ `materiel`** : on garde la ligne d'ingrédient consommable
  (quantité achetable et déclinable par couverts) plutôt que de la décrire
  en équipement de recette.

## Grammaire des libellés

Forme : `<Base> (<qualificatif>)`. Le qualificatif décrit la **forme
commerciale** du produit, pas la recette.

| Qualificatif | `pF` | `pS` | Sens |
|---|---|---|---|
| `(frais)` | true | false | produit frais, rayon frais |
| `(sec)` | false | false | séché / sec |
| `(conserve)` | false | false | appertisé, stable à température ambiante |
| `(surgelé)` | false | true | vendu et conservé surgelé |
| `(conserve, égoutté)` | false | false | conserve dont les quantités sont un **poids net égoutté** |
| `(cuite)` | selon produit | false | produit **réellement cuit** vendu comme tel (forme, pas conservation) |
| `(au sirop, égoutté)` | false | false | fruit au sirop, quantités exprimées en **poids net égoutté** |

Règles de forme :

- **Invariante** : `(surgelé)` et `(conserve)` s'écrivent au **masculin
  singulier**, sans accord avec la base — « Épinards (surgelé) », pas
  « (surgelés) ». Ça normalise la recherche.
- **`égoutté` n'est pas un détail de préparation.** Il indique que le poids ou
  la quantité de la recette est le **poids net égoutté**, pas le poids brut de
  la conserve. On le conserve quand il est précisé.
- **Pas de synonyme pour une conserve** : on n'écrit ni « en boîte », ni
  « en conserve », ni « cuit/cuite(s) ». Un produit appertisé se qualifie par
  `(conserve)` : « lentilles cuites » → « Lentilles (conserve) », « pois chiche
  cuit » → « Pois chiches (conserve) », « haricots rouges cuits » → « Haricots
  rouges (conserve) ». `(cuite)` n'est **pas** un synonyme de conserve : il est
  réservé au produit réellement cuit vendu comme tel (forme, pas
  conservation), ex. « Betterave (cuite) ».
- **Fruits au sirop** : qualificatif `(au sirop, égoutté)` — jamais
  `(conserve)` seul ; `pF=false`, `pS=false`. Le `égoutté` lève l'ambiguïté
  poids brut / poids net. Ex. « Abricot (au sirop, égoutté) », « Cerise
  (au sirop, égoutté) ».
- **Socle frais qualifié** : par défaut le socle reste nu. Exception : quand
  les formes conserve/surgelé sont l'attente dominante, le socle frais s'écrit
  explicitement `(frais)` — ex. « Petit pois (frais) » face à « Petit pois
  (conserve) » et « Petit pois (surgelé) ».
- **Socle sec qualifié** : quand un socle sec coexiste avec une `(conserve)`,
  le socle porte `(sec)` pour lever l'ambiguïté — « Lentilles (sec) »,
  « Haricots blancs (sec) », « Haricots rouges (sec) », « Pois chiche (sec) ».
- **Famille « Petit pois »** : au singulier dans les trois formes —
  « Petit pois (frais) », « Petit pois (conserve) », « Petit pois (surgelé) ».
- **Base nue** : hors ces cas, le socle reste nu ; les requalifications non
  tranchées sont suivies en `data-findings` (voir son `README.md`).

## Classer une ligne de recette (légumineuses)

Pour décider si une ligne de recette d'une légumineuse vise le socle **sec**
ou une **conserve**, croiser deux sources : le champ `comment` de la ligne et
la `preparation`. Indices décisifs : « poids sec », « secs », trempage de
pois secs → **sec** ; « en boite », « en conserve », « rincer », « égoutter »
→ **conserve**. À défaut d'indice décisif, retenir **conserve**.

## Commentaires de ligne de recette

Un `comment` de ligne de recette qui ne fait que répéter la **forme commerciale**
déjà portée par la ref/le nom (« en boite », « cuits-en boite », « cuits ou en
boite », « boites ») est un résidu : on l'efface (`comment: ""`, clé
conservée) après le repoint vers la variante. Les consignes de **préparation**
restent (« trempes 24h », « poids sec », « cuite al dente », « 300 gr de riz
cuit par personne », « Le poids triple avec la réhydratation »).

## Où vivent les corrections

- **Correction factuelle** (nom, `t`, `pF`, `pS`, allergènes) → une opération
  `fix` / `rename` / `add` / `merge` dans
  `scripts_dev/nutrition/catalogue-amendments.json`, avec sa `reason` et son
  `evidence`. Le `propagate: true` répercute les champs dérivés sur les lignes
  de recette.
- **Décision différée** (faut-il requalifier le socle quand une variante
  existe ?) → une entrée dans `.scratch/tracker/data-findings/` (voir son
  `README.md`).
- **Nutrition / prix** → `docs/ingredient-nutrition.md`,
  `docs/ingredient-prices.md`. Ces lignes sont jointes au catalogue par `ref`.
- **Gate de revue avant d'écrire** : chaque run de
  `scripts_dev/catalogue/execute-amendments.ts` produit
  `scripts_dev/runs/amendments-<mode>.md` — cible nommée, avant → après par
  champ, rayon (recettes, tombstones, nutrition, prix) et `reason` complète. À
  relire avant tout `--apply` : la console ne porte que les comptes et les
  points de décision. Enchaînement complet de la maintenance :
  `scripts_dev/phase-e.ts` (voir `scripts_dev/doc_migrationPb.md` § Phase E).

## Hors périmètre (lot 2)

Les variantes de **forme** non encore arbitrées — `(graine)`, `(moulue)`,
`(entier)`, `(concassé)`, `(pelé)` — feront l'objet d'une passe distincte. Ne
pas les mélanger au lot conservation. `(cuite)` et `(au sirop, égoutté)` font
exception : déjà arbitrées, elles entrent dans le lot courant.
