# ADR 0019 — Prix des ingrédients : une estimation graduée plutôt qu'une exclusion

> Statut : accepté (25-11-2026). La règle opérante — plancher de publication,
> definition des grades A/B/C/D, distinction volume / identité — est dans
> [`scripts_dev/prices/README.md`](../scripts_dev/prices/README.md) §§ Barème de
> qualité et Volume ou identité ; sa conséquence d'affichage est dans
> [`ingredient-prices.md`](ingredient-prices.md) § Sémantique des grades. Cet ADR
> n'enregistre que l'arbitrage et le coût des options écartées.

## Contexte

Le besoin est un **ordre de grandeur** du coût d'une recette, pas un prix exact.
Or Open Prices couvre très inégalement les ingrédients : les fruits et légumes
courants ont des centaines de relevés, une épice rare en a deux ou trois.

La première curation appliquait un seuil de 10 prix **par qualité** comme une
exclusion : en dessous, aucune ligne. Mesure au 24-11-2026 : 158 des 527 refs
utilisées en recette n'avaient aucune estimation, alors que la donnée existait
souvent — l'exclusion ne distinguait pas « je n'ai rien » de « j'ai peu ».

Deux propriétés ont été mesurées avant de trancher :

- l'échantillon est le plus souvent **petit mais réel** : 135 des 152 refs
  exclues documentaient un tag avec ≥ 2 prix ;
- il est aussi parfois **faux** : les tags larges sont dominés par des formes
  transformées (`en:tunas` = conserves, `en:tripe` = tripes cuisiniées,
  `en:sardines` = conserves), qui donneraient un prix plausible mais erroné.

## Décision

Deux arbitrages, appliqués ensemble.

1. **Le volume est un grade, pas un seuil.** Une ligne est publiée dès 2 prix
   par qualité ; entre 2 et 9, elle porte le grade `D`, explicitement indicatif.
   À partir de 10, les grades A/B/C gardent leur sens.
2. **L'identité n'est jamais négociée par le volume.** Un tag qui décrit un
   autre produit reste hors seed quel que soit son nombre de prix. Une ref
   convertie en `priced` ne l'est que si sa note de curation atteste que le tag
   décrit le bon produit ; le triage re-mesure le volume, pas l'identité.

Conséquence de méthode : le triage (`triage-insufficient.ts`) est rejoué à
chaque snapshot — le volume change, les verdicts d'identité non.

## Alternatives rejetées

**Exclure sous 10 prix** (règle historique). Coût mesuré : 108 lignes de seed et
95 refs tarifées en moins, 69 refs utilisées en recette affichant « pas
d'estimation » alors que la donnée existe. Couverture 80 % → 70 %. Rejetée
parce qu'elle traite l'incertitude comme une absence, alors que l'objectif est
une fourchette assumée.

**Combler par un proxy systématique.** Prendre le tag voisin faute de mieux
(conserve pour du frais, espèce voisine, plat préparé). Rejetée : c'est le pire
des deux mondes — un chiffre précis en apparence, faux en pratique, et
indétectable par l'utilisateur. C'est cette option qui motive le second
arbitrage.

**Stocker `min` / `max` au lieu de `p10` / `p90`.** Rejetée : les extrêmes
d'un échantillon de trois relevés sont des artefacts (un sachet de 5 g de
laurier à 1 100 €/kg). `p10`/`p90` bornent sans prétendre à l'exhaustivité ; le
protocole ne stocke ni moyenne ni extrêmes.

## Conséquences

- Le seed mêle des estimations de qualité très inégale : **355 lignes `D` sur
  1 059**. Un consommateur qui ignore `confidence` traite une fourchette
  observée comme un percentile de marché.
- L'affichage doit distinguer D des autres grades, phrase à l'appui
  (« estimation indicative sur N relevés »). Si l'UI ne peut pas le faire, la
  décision ne tient pas.
- Le libellé `insufficient-data` reste ambigu : il ne couvre plus que les tags
  qui décrivent bien le produit mais dont l'échantillon est inexploitable ; les
  refus d'identité sont passés en `no-category` (16 refs au 25-11).
- Le coût de la révision est un one-shot de curation (101 conversions, +114
  lignes de seed, ré-import idempotent), pas une dette d'implémentation.

## Conditions de réouverture

- L'UI de coût ne peut pas exposer le grade : le `D` devient alors un faux
  prix et doit quitter le seed, ce qui rouvre le barème.
- Une re-mesure montre qu'un `D` s'écarte d'un facteur ≥ 2 de la médiane A/B/C
  de la même ref : le grade ne suffit plus à porter l'incertitude.
- La part `D` dépasse la moitié du seed : le barème décrit alors l'échantillon,
  pas le marché.
- Open Prices comble les trous d'identité (`no-category`) : la question du
  proxy ne se pose plus dans les mêmes termes.
