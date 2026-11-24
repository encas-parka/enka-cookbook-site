# Build prix — rapport de couverture

> Généré le 2026-11-24T23:25:14.610Z par `scripts_dev/prices/build.ts`.
> Protocole 1.2.0 · snapshot 2026-11-23 · fenêtre 2024-11-23 → 2026-11-23 · FR/EUR.

## Lecture du dump

| Étape | Prix |
|---|---:|
| Lus | 349259 |
| France | 223597 |
| Devise EUR | 223423 |
| Fenêtre et filtres (`duplicate_of=null`, non soldés) | 164695 |
| Matchés sur une catégorie curée | 49995 |

## Couverture

| Mesure | Valeur |
|---|---:|
| Refs du catalogue | 845 |
| Refs curées | 845 |
| dont `priced` | 649 |
| dont `unpriced` | 196 |
| Refs du catalogue sans curation | 0 |
| Refs orphelines (recettes hors catalogue) | 31 |
| Lignes du seed | 1059 |
| dont lignes indicatives (D) | 355 |

### Refs orphelines — `pending`, hors seed

Utilisées dans les recettes, absentes du catalogue : à traiter lors du nettoyage du catalogue.

| Ref | Nom | Occurrences |
|---|---|---:|
| `bwkn34` | Citron (jus) | 4 |
| `n2y6r7` | 5 épices | 3 |
| `0ue6i6` | oeufs | 2 |
| `bwi9zc` | thé vert | 2 |
| `en3qhi` | colombo | 2 |
| `0ej8h6` | confiture de groseille | 1 |
| `1btnhd` | pain sans gluten | 1 |
| `1h6upg` | graines de chia | 1 |
| `3c4d381268f4` | Sel de Kala Namak | 1 |
| `4m28od` | Perles de tapioca au pandan | 1 |
| `5nit7j` | cracotte sans gluten | 1 |
| `88k2fh` | confiture d'abricot | 1 |
| `9ay7sp` | millet | 1 |
| `bq423s` | patate | 1 |
| `c4d9e03d5721` | Confiture de groseille | 1 |
| `dq8r9z` | muesli | 1 |
| `dtvho0` | Brochette en bois | 1 |
| `epusil` | tomme | 1 |
| `gvi1bt` | Galettes wrap sans gluten | 1 |
| `h7putq` | Piment scotch bonnet | 1 |
| `jbk7b5` | thé noir | 1 |
| `ncnvtt` | choux fleur | 1 |
| `oz2hcf` | Barre de mars | 1 |
| `pvyqkq` | papier aluminium | 1 |
| `qmqncm` | trofies | 1 |
| `tzv9yk` | Galettes wrap (grandes) | 1 |
| `uad8kc` | Fromage à tartiner végétal (fauxmage) | 1 |
| `v2vkll` | galette wrap | 1 |
| `veq8ad` | halloumi | 1 |
| `y10a6a` | lentilles cuites | 1 |
| `zan3nn` | semoule couscous moyen | 1 |

## Résultats

| Ref | Ingrédient | Régime | Unité | Qualité | Médiane | p10 | p90 | n | Produits | Magasins | Confiance |
|---|---|---|---|---|---:|---:|---:|---:|---:|---:|:---:|
| `02a93f` | biscuit de Savoie | PRODUCT | kg | conventional | 9.67 €/kg | 5.63 | 12.49 | 95 | 23 | 57 | A |
| `02w66c` | Flocons d'avoine sans gluten | PRODUCT | kg | conventional | 2.40 €/kg | 1.69 | 4.27 | 26 | 10 | 22 | C |
| `02w66c` | Flocons d'avoine sans gluten | PRODUCT | kg | organic | 3.99 €/kg | 2.98 | 6.30 | 70 | 34 | 48 | A |
| `04loak` | Cerises Griottes | CATEGORY | kg | conventional | 11.44 €/kg | 9.07 | 15.14 | 8 | — | 8 | D |
| `04loak` | Cerises Griottes | CATEGORY | kg | organic | 18.99 €/kg | 13.77 | 19.11 | 7 | — | 6 | D |
| `09bywc` | Coulis de tomates | PRODUCT | kg | conventional | 2.17 €/kg | 1.32 | 4.83 | 72 | 39 | 31 | A |
| `09bywc` | Coulis de tomates | PRODUCT | kg | organic | 3.42 €/kg | 2.80 | 5.94 | 50 | 20 | 33 | A |
| `0d1fzw` | Gingembre | CATEGORY | kg | conventional | 6.50 €/kg | 4.64 | 9.99 | 34 | — | 28 | B |
| `0d1fzw` | Gingembre | CATEGORY | kg | organic | 9.97 €/kg | 7.70 | 12.85 | 22 | — | 17 | B |
| `0d5y4q` | Fromage frais | PRODUCT | kg | conventional | 12.86 €/kg | 5.99 | 16.38 | 68 | 26 | 38 | A |
| `0d5y4q` | Fromage frais | PRODUCT | kg | organic | 16.85 €/kg | 10.18 | 21.53 | 6 | 5 | 3 | D |
| `0fc41p` | Datte | PRODUCT | kg | conventional | 5.26 €/kg | 3.70 | 10.30 | 61 | 37 | 29 | A |
| `0fc41p` | Datte | PRODUCT | kg | organic | 12.56 €/kg | 8.24 | 17.52 | 10 | 6 | 6 | C |
| `0g08xt` | Poudre de noisettes | PRODUCT | kg | conventional | 25.68 €/kg | 23.40 | 35.30 | 11 | 6 | 9 | C |
| `0iywi5` | Jus de cerise | PRODUCT | l | conventional | 2.65 €/l | 2.52 | 2.78 | 2 | 2 | 2 | D |
| `0keyhv` | crêpes de sarrasin | PRODUCT | kg | conventional | 11.29 €/kg | 8.60 | 14.78 | 21 | 13 | 6 | B |
| `0keyhv` | crêpes de sarrasin | PRODUCT | kg | organic | 11.37 €/kg | 8.07 | 12.81 | 8 | 6 | 8 | D |
| `0lpad0` | Poivron | CATEGORY | kg | conventional | 5.78 €/kg | 4.33 | 7.58 | 15 | — | 15 | C |
| `0lpad0` | Poivron | CATEGORY | kg | organic | 4.47 €/kg | 4.03 | 5.69 | 3 | — | 2 | D |
| `0m7btx` | Sésame brun | PRODUCT | kg | conventional | 15.16 €/kg | 10.73 | 28.15 | 16 | 10 | 13 | C |
| `0m7btx` | Sésame brun | PRODUCT | kg | organic | 14.16 €/kg | 10.04 | 16.87 | 19 | 12 | 15 | C |
| `0o00h5` | Pâtes | PRODUCT | kg | conventional | 2.58 €/kg | 1.46 | 4.78 | 985 | 408 | 163 | A |
| `0o00h5` | Pâtes | PRODUCT | kg | organic | 3.80 €/kg | 2.18 | 5.80 | 211 | 114 | 77 | A |
| `0p7ynz` | Piment doux | PRODUCT | kg | conventional | 43.93 €/kg | 12.25 | 81.04 | 34 | 15 | 28 | B |
| `0p7ynz` | Piment doux | PRODUCT | kg | organic | 83.13 €/kg | 52.88 | 99.75 | 8 | 4 | 6 | D |
| `0tpvue` | Mascarpone | PRODUCT | kg | conventional | 7.80 €/kg | 6.15 | 10.93 | 40 | 16 | 21 | B |
| `0tpvue` | Mascarpone | PRODUCT | kg | organic | 13.76 €/kg | 12.92 | 20.86 | 6 | 4 | 4 | D |
| `0u1nxk` | fruit du dragon | CATEGORY | kg | conventional | 17.49 €/kg | 9.89 | 22.99 | 4 | — | 3 | D |
| `0uelc3` | Riz | PRODUCT | kg | conventional | 3.02 €/kg | 1.55 | 5.16 | 210 | 104 | 75 | A |
| `0uelc3` | Riz | PRODUCT | kg | organic | 5.70 €/kg | 3.99 | 7.98 | 101 | 55 | 42 | A |
| `0vyz4s` | Maroilles | PRODUCT | kg | conventional | 13.45 €/kg | 12.95 | 18.05 | 7 | 4 | 5 | D |
| `0zasob` | Pain Burger Végan | PRODUCT | kg | conventional | 5.80 €/kg | 2.76 | 9.20 | 178 | 59 | 47 | A |
| `0zasob` | Pain Burger Végan | PRODUCT | kg | organic | 7.40 €/kg | 5.17 | 14.73 | 21 | 9 | 9 | C |
| `0zglpj` | Poivron (rouge) | CATEGORY | kg | conventional | 4.99 €/kg | 3.81 | 5.99 | 43 | — | 32 | B |
| `0zglpj` | Poivron (rouge) | CATEGORY | kg | organic | 6.49 €/kg | 5.70 | 6.99 | 13 | — | 12 | C |
| `11b1e0` | Poulet (volaille et gibier) | PRODUCT | kg | conventional | 9.59 €/kg | 4.48 | 16.97 | 129 | 101 | 41 | A |
| `11b1e0` | Poulet (volaille et gibier) | PRODUCT | kg | organic | 17.88 €/kg | 17.88 | 17.88 | 2 | 1 | 1 | D |
| `15qnl9` | Moutarde à l'ancienne | PRODUCT | kg | conventional | 8.63 €/kg | 4.02 | 13.36 | 40 | 15 | 31 | B |
| `15qnl9` | Moutarde à l'ancienne | PRODUCT | kg | organic | 10.00 €/kg | 8.56 | 14.31 | 18 | 11 | 18 | C |
| `163u4z` | Olives Vertes Dénoyautées | PRODUCT | kg | conventional | 12.85 €/kg | 4.88 | 17.70 | 164 | 72 | 63 | A |
| `163u4z` | Olives Vertes Dénoyautées | PRODUCT | kg | organic | 10.37 €/kg | 6.17 | 18.89 | 8 | 5 | 7 | D |
| `18dy4e` | Pomme de terre | CATEGORY | kg | conventional | 1.99 €/kg | 1.30 | 3.79 | 53 | — | 44 | A |
| `18dy4e` | Pomme de terre | CATEGORY | kg | organic | 2.65 €/kg | 1.98 | 3.49 | 42 | — | 28 | B |
| `1akmaa` | Garam Masala | PRODUCT | kg | organic | 125.00 €/kg | 106.14 | 148.86 | 4 | 1 | 4 | D |
| `1c03zm` | Kaki | CATEGORY | kg | organic | 5.70 €/kg | 5.04 | 6.26 | 8 | — | 6 | D |
| `1e3zhq` | Chocolat noir patissier 70p100 | PRODUCT | kg | conventional | 12.20 €/kg | 8.64 | 18.60 | 110 | 36 | 49 | A |
| `1e3zhq` | Chocolat noir patissier 70p100 | PRODUCT | kg | organic | 22.80 €/kg | 14.89 | 30.39 | 37 | 13 | 25 | B |
| `1ej217` | huile de friture | PRODUCT | l | conventional | 2.50 €/l | 2.27 | 2.75 | 9 | 5 | 6 | D |
| `1ej217` | huile de friture | PRODUCT | l | organic | 7.12 €/l | 5.55 | 9.77 | 6 | 5 | 5 | D |
| `1fdvtx` | Pâtes Penne | PRODUCT | kg | conventional | 2.54 €/kg | 1.60 | 4.71 | 108 | 42 | 64 | A |
| `1fdvtx` | Pâtes Penne | PRODUCT | kg | organic | 3.06 €/kg | 2.26 | 3.98 | 23 | 13 | 21 | B |
| `1ijv6u` | Mayonnaise | PRODUCT | kg | conventional | 6.89 €/kg | 4.00 | 14.31 | 393 | 138 | 111 | A |
| `1ijv6u` | Mayonnaise | PRODUCT | kg | organic | 14.76 €/kg | 10.53 | 24.42 | 65 | 29 | 34 | A |
| `1koje1` | Citron vert | CATEGORY | kg | conventional | 4.99 €/kg | 3.22 | 7.77 | 23 | — | 21 | B |
| `1koje1` | Citron vert | CATEGORY | kg | organic | 8.49 €/kg | 6.99 | 11.79 | 12 | — | 10 | C |
| `1nb85u` | Farine de riz blanche | PRODUCT | kg | organic | 7.45 €/kg | 5.29 | 11.81 | 18 | 10 | 13 | C |
| `1ngabw` | Noix de pécan | PRODUCT | kg | conventional | 41.20 €/kg | 28.13 | 50.80 | 11 | 7 | 10 | C |
| `1ngabw` | Noix de pécan | PRODUCT | kg | organic | 46.50 €/kg | 43.70 | 49.30 | 2 | 2 | 2 | D |
| `1r89qf` | Protéines de soja (petites) | PRODUCT | kg | conventional | 12.93 €/kg | 9.80 | 13.25 | 4 | 3 | 1 | D |
| `1r89qf` | Protéines de soja (petites) | PRODUCT | kg | organic | 14.03 €/kg | 10.88 | 18.02 | 10 | 7 | 5 | C |
| `1uz8x5` | Sésame blanc | PRODUCT | kg | conventional | 15.16 €/kg | 10.73 | 28.15 | 16 | 10 | 13 | C |
| `1uz8x5` | Sésame blanc | PRODUCT | kg | organic | 14.16 €/kg | 10.04 | 16.87 | 19 | 12 | 15 | C |
| `1xyo35` | Pain Burger | PRODUCT | kg | conventional | 5.80 €/kg | 2.76 | 9.20 | 178 | 59 | 47 | A |
| `1xyo35` | Pain Burger | PRODUCT | kg | organic | 7.40 €/kg | 5.17 | 14.73 | 21 | 9 | 9 | C |
| `200qgv` | Poule (volaille et gibier) | PRODUCT | kg | conventional | 9.59 €/kg | 4.48 | 16.97 | 129 | 101 | 41 | A |
| `200qgv` | Poule (volaille et gibier) | PRODUCT | kg | organic | 17.88 €/kg | 17.88 | 17.88 | 2 | 1 | 1 | D |
| `210swc` | Farine de coco | PRODUCT | kg | organic | 9.96 €/kg | 7.73 | 12.19 | 2 | 2 | 2 | D |
| `2145vg` | Céleri rave | CATEGORY | kg | organic | 3.16 €/kg | 2.90 | 4.05 | 10 | — | 9 | C |
| `234nl4` | Feuilles de riz (galettes) | PRODUCT | kg | conventional | 9.95 €/kg | 8.29 | 17.91 | 3 | 3 | 3 | D |
| `234nl4` | Feuilles de riz (galettes) | PRODUCT | kg | organic | 18.53 €/kg | 18.53 | 18.53 | 2 | 1 | 1 | D |
| `23hi37` | Rosbif (boeuf) | PRODUCT | kg | conventional | 17.32 €/kg | 10.58 | 27.73 | 105 | 64 | 32 | A |
| `23hi37` | Rosbif (boeuf) | PRODUCT | kg | organic | 20.38 €/kg | 19.22 | 25.45 | 7 | 3 | 5 | D |
| `23wvxs` | Rillettes de canard (charcuterie) | PRODUCT | kg | conventional | 17.99 €/kg | 14.32 | 28.42 | 14 | 7 | 12 | C |
| `24z2y0` | Tomate (conserve) | PRODUCT | kg | conventional | 2.98 €/kg | 1.48 | 5.48 | 110 | 48 | 41 | A |
| `24z2y0` | Tomate (conserve) | PRODUCT | kg | organic | 5.73 €/kg | 3.43 | 8.98 | 105 | 39 | 59 | A |
| `2a0lnj` | gousse de vanille | PRODUCT | kg | conventional | 1486.67 €/kg | 628.75 | 2115.00 | 11 | 5 | 7 | C |
| `2av6w8` | Farine de blé | PRODUCT | kg | conventional | 1.30 €/kg | 0.64 | 1.83 | 38 | 14 | 32 | C |
| `2av6w8` | Farine de blé | PRODUCT | kg | organic | 1.99 €/kg | 1.10 | 3.08 | 66 | 42 | 41 | A |
| `2cnk7l` | Halva | PRODUCT | kg | conventional | 10.93 €/kg | 7.21 | 12.73 | 5 | 4 | 3 | D |
| `2cnk7l` | Halva | PRODUCT | kg | organic | 13.37 €/kg | 13.37 | 13.37 | 2 | 1 | 1 | D |
| `2dirai` | poivre en graine | PRODUCT | kg | conventional | 70.26 €/kg | 40.65 | 154.29 | 61 | 27 | 30 | B |
| `2dirai` | poivre en graine | PRODUCT | kg | organic | 151.00 €/kg | 79.87 | 165.25 | 6 | 3 | 4 | D |
| `2ej7fi` | Farine de blé noir (sarrasin) | PRODUCT | kg | conventional | 3.08 €/kg | 2.89 | 3.81 | 10 | 5 | 8 | C |
| `2ej7fi` | Farine de blé noir (sarrasin) | PRODUCT | kg | organic | 5.54 €/kg | 4.59 | 7.65 | 11 | 9 | 8 | C |
| `2f2o9o` | Cerise | CATEGORY | kg | conventional | 11.44 €/kg | 9.07 | 15.14 | 8 | — | 8 | D |
| `2f2o9o` | Cerise | CATEGORY | kg | organic | 18.99 €/kg | 13.77 | 19.11 | 7 | — | 6 | D |
| `2hh55e` | Chou frisé | CATEGORY | unit | conventional | 2.97 €/unit | 2.37 | 3.25 | 6 | — | 6 | D |
| `2hh55e` | Chou frisé | CATEGORY | unit | organic | 2.90 €/unit | 2.57 | 2.90 | 3 | — | 3 | D |
| `2iyyi9` | Paupiette (veau) | PRODUCT | kg | conventional | 12.30 €/kg | 9.75 | 18.13 | 13 | 5 | 13 | C |
| `2j9y2v` | Menthe | CATEGORY | unit | conventional | 0.99 €/unit | 0.76 | 1.23 | 3 | — | 3 | D |
| `2juq3x` | Sel | PRODUCT | kg | conventional | 0.98 €/kg | 0.75 | 1.24 | 22 | 9 | 19 | B |
| `2n9g9t` | Cardamone en poudre | PRODUCT | kg | conventional | 106.86 €/kg | 89.89 | 131.97 | 10 | 2 | 13 | C |
| `2n9g9t` | Cardamone en poudre | PRODUCT | kg | organic | 235.40 €/kg | 225.64 | 245.16 | 2 | 1 | 1 | D |
| `2ofoh1` | Jarret (osso bucco) (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `2pps90` | Poivre | PRODUCT | kg | conventional | 73.42 €/kg | 28.71 | 151.60 | 88 | 36 | 36 | A |
| `2pps90` | Poivre | PRODUCT | kg | organic | 87.48 €/kg | 61.93 | 156.47 | 12 | 6 | 10 | C |
| `2s1qoq` | Philadelphia ou autre marque moins cher | PRODUCT | kg | conventional | 11.20 €/kg | 5.02 | 15.98 | 155 | 67 | 50 | A |
| `2s1qoq` | Philadelphia ou autre marque moins cher | PRODUCT | kg | organic | 17.67 €/kg | 7.21 | 19.13 | 7 | 3 | 5 | D |
| `2soph2` | Camembert | PRODUCT | kg | conventional | 12.48 €/kg | 6.96 | 22.35 | 125 | 65 | 44 | A |
| `2soph2` | Camembert | PRODUCT | kg | organic | 14.48 €/kg | 10.86 | 25.36 | 12 | 7 | 10 | C |
| `2wbi6u` | Travers (porc) | PRODUCT | kg | conventional | 9.25 €/kg | 3.33 | 18.35 | 44 | 33 | 18 | B |
| `2xg37a` | Topinambour | CATEGORY | kg | conventional | 3.49 €/kg | 3.07 | 3.91 | 5 | — | 5 | D |
| `2xg37a` | Topinambour | CATEGORY | kg | organic | 3.99 €/kg | 3.35 | 3.99 | 5 | — | 5 | D |
| `2y941t` | Haricots plats | CATEGORY | kg | conventional | 4.79 €/kg | 2.51 | 10.69 | 16 | — | 13 | C |
| `2y941t` | Haricots plats | CATEGORY | kg | organic | 10.00 €/kg | 10.00 | 10.00 | 2 | — | 1 | D |
| `31bhpd` | Pralines roses de Lyon | PRODUCT | kg | conventional | 19.12 €/kg | 15.98 | 25.26 | 3 | 3 | 3 | D |
| `33djub` | Rillettes de porc (charcuterie) | PRODUCT | kg | conventional | 13.27 €/kg | 6.85 | 19.20 | 68 | 33 | 31 | A |
| `33djub` | Rillettes de porc (charcuterie) | PRODUCT | kg | organic | 18.46 €/kg | 13.80 | 22.01 | 4 | 3 | 4 | D |
| `36uk6j` | Feuilles de brick | PRODUCT | kg | conventional | 8.38 €/kg | 5.49 | 16.12 | 12 | 8 | 7 | C |
| `36vcgl` | Emmental | PRODUCT | kg | conventional | 9.45 €/kg | 7.30 | 15.22 | 286 | 133 | 80 | A |
| `36vcgl` | Emmental | PRODUCT | kg | organic | 15.28 €/kg | 12.02 | 19.00 | 30 | 21 | 18 | B |
| `37gzkn` | crème coco | PRODUCT | l | conventional | 6.94 €/l | 5.90 | 9.21 | 22 | 7 | 15 | B |
| `37gzkn` | crème coco | PRODUCT | l | organic | 8.25 €/l | 6.09 | 11.26 | 37 | 14 | 33 | B |
| `39ydlo` | Pépites de chocolat | PRODUCT | kg | conventional | 28.60 €/kg | 19.51 | 36.30 | 23 | 7 | 20 | B |
| `39ydlo` | Pépites de chocolat | PRODUCT | kg | organic | 28.40 €/kg | 28.08 | 30.32 | 5 | 1 | 5 | D |
| `3ahcls` | Tofu ferme | PRODUCT | kg | conventional | 9.14 €/kg | 4.01 | 11.38 | 6 | 4 | 6 | D |
| `3ahcls` | Tofu ferme | PRODUCT | kg | organic | 10.90 €/kg | 7.70 | 19.25 | 51 | 19 | 44 | A |
| `3eex0o` | Lait d'avoine | PRODUCT | l | conventional | 2.59 €/l | 1.64 | 3.45 | 68 | 16 | 52 | A |
| `3eex0o` | Lait d'avoine | PRODUCT | l | organic | 2.37 €/l | 1.49 | 3.35 | 146 | 50 | 87 | A |
| `3h1ucp` | Groseille | CATEGORY | kg | organic | 28.80 €/kg | 28.80 | 28.80 | 2 | — | 2 | D |
| `3ltjuq` | Asperge blanche | CATEGORY | kg | conventional | 8.14 €/kg | 3.45 | 12.82 | 2 | — | 2 | D |
| `3ltjuq` | Asperge blanche | CATEGORY | kg | organic | 12.99 €/kg | 4.69 | 14.84 | 5 | — | 5 | D |
| `3n8509` | Bouillon de légumes | PRODUCT | kg | conventional | 15.50 €/kg | 7.17 | 23.14 | 53 | 16 | 38 | A |
| `3n8509` | Bouillon de légumes | PRODUCT | kg | organic | 27.89 €/kg | 19.61 | 36.82 | 50 | 22 | 30 | A |
| `3shjj4` | Saucisse (charcuterie) | PRODUCT | kg | conventional | 11.38 €/kg | 5.55 | 17.36 | 235 | 124 | 57 | A |
| `3shjj4` | Saucisse (charcuterie) | PRODUCT | kg | organic | 17.05 €/kg | 13.51 | 18.21 | 5 | 5 | 5 | D |
| `3tifny` | Vermicelle de Riz | PRODUCT | kg | conventional | 6.60 €/kg | 4.05 | 10.72 | 20 | 12 | 15 | B |
| `3umx7k` | Paleron, macreuse (boeuf) | PRODUCT | kg | conventional | 16.67 €/kg | 16.45 | 16.90 | 2 | 2 | 2 | D |
| `3zdyyy` | Miso | PRODUCT | kg | conventional | 24.70 €/kg | 18.35 | 27.63 | 7 | 3 | 11 | D |
| `3zdyyy` | Miso | PRODUCT | kg | organic | 22.63 €/kg | 21.47 | 28.24 | 5 | 4 | 3 | D |
| `442u8i` | Boudin noir (charcuterie) | PRODUCT | kg | conventional | 10.08 €/kg | 7.19 | 14.14 | 25 | 18 | 10 | B |
| `44eutn` | échine (porc) | PRODUCT | kg | conventional | 6.15 €/kg | 3.82 | 9.56 | 13 | 12 | 5 | C |
| `4be4ic` | Levure de bière | PRODUCT | kg | conventional | 21.47 €/kg | 16.23 | 38.07 | 24 | 8 | 22 | B |
| `4il0xo` | Radis | CATEGORY | kg | conventional | 3.96 €/kg | 2.96 | 5.14 | 5 | — | 5 | D |
| `4il0xo` | Radis | CATEGORY | kg | organic | 3.40 €/kg | 3.01 | 3.95 | 12 | — | 9 | C |
| `4n95t5` | Harissa | PRODUCT | kg | conventional | 9.29 €/kg | 5.49 | 14.20 | 49 | 24 | 34 | B |
| `4totf1` | Epinard | CATEGORY | kg | conventional | 5.55 €/kg | 4.79 | 7.22 | 5 | — | 5 | D |
| `4totf1` | Epinard | CATEGORY | kg | organic | 5.28 €/kg | 2.83 | 6.60 | 12 | — | 8 | C |
| `4vxqlr` | Graine de tournesol | PRODUCT | kg | conventional | 11.56 €/kg | 4.80 | 18.40 | 11 | 9 | 9 | C |
| `4vxqlr` | Graine de tournesol | PRODUCT | kg | organic | 7.68 €/kg | 5.50 | 13.78 | 14 | 8 | 10 | C |
| `4wa1jr` | Pousses de soja | PRODUCT | kg | conventional | 6.17 €/kg | 3.92 | 8.44 | 23 | 13 | 13 | B |
| `4wa1jr` | Pousses de soja | PRODUCT | kg | organic | 8.94 €/kg | 7.82 | 13.65 | 3 | 3 | 3 | D |
| `4wi7ja` | Poivron (jaune) | CATEGORY | kg | conventional | 4.19 €/kg | 3.98 | 5.25 | 9 | — | 8 | D |
| `4wi7ja` | Poivron (jaune) | CATEGORY | kg | organic | 5.75 €/kg | 5.55 | 5.94 | 2 | — | 2 | D |
| `4yrb7z` | Orange sanguine | CATEGORY | kg | conventional | 2.99 €/kg | 1.68 | 3.75 | 65 | — | 48 | A |
| `4yrb7z` | Orange sanguine | CATEGORY | kg | organic | 2.95 €/kg | 1.99 | 3.76 | 44 | — | 30 | B |
| `53lsas` | Lardons (charcuterie) | PRODUCT | kg | conventional | 10.74 €/kg | 7.31 | 16.35 | 100 | 50 | 33 | A |
| `53lsas` | Lardons (charcuterie) | PRODUCT | kg | organic | 16.07 €/kg | 6.40 | 22.70 | 21 | 11 | 10 | B |
| `57f42g` | Fraise | CATEGORY | kg | conventional | 11.90 €/kg | 6.98 | 16.30 | 7 | — | 7 | D |
| `57f42g` | Fraise | CATEGORY | kg | organic | 19.47 €/kg | 19.08 | 19.86 | 2 | — | 2 | D |
| `57xo8g` | bouillon cube | PRODUCT | kg | conventional | 13.63 €/kg | 8.55 | 21.17 | 207 | 64 | 57 | A |
| `57xo8g` | bouillon cube | PRODUCT | kg | organic | 27.93 €/kg | 21.88 | 33.58 | 82 | 33 | 35 | A |
| `58bi18` | Panais | CATEGORY | kg | conventional | 3.59 €/kg | 2.67 | 4.30 | 5 | — | 5 | D |
| `58bi18` | Panais | CATEGORY | kg | organic | 3.97 €/kg | 3.77 | 4.74 | 8 | — | 8 | D |
| `5c1b20` | Moutarde | PRODUCT | kg | conventional | 7.54 €/kg | 3.20 | 13.70 | 394 | 150 | 94 | A |
| `5c1b20` | Moutarde | PRODUCT | kg | organic | 10.38 €/kg | 7.95 | 16.77 | 76 | 43 | 40 | A |
| `5cg0yu` | Citron jaune | CATEGORY | kg | conventional | 3.99 €/kg | 2.49 | 5.80 | 33 | — | 32 | B |
| `5cg0yu` | Citron jaune | CATEGORY | kg | organic | 3.95 €/kg | 2.68 | 4.99 | 33 | — | 24 | B |
| `5dcfzk` | Lait concentré sucré | PRODUCT | kg | conventional | 5.62 €/kg | 4.02 | 12.00 | 32 | 11 | 26 | B |
| `5dwrvm` | Gros sel | PRODUCT | kg | conventional | 1.28 €/kg | 0.53 | 2.28 | 33 | 18 | 18 | B |
| `5dwrvm` | Gros sel | PRODUCT | kg | organic | 2.68 €/kg | 2.62 | 2.74 | 2 | 1 | 2 | D |
| `5dztep` | Farine d'amande | PRODUCT | kg | conventional | 23.72 €/kg | 12.81 | 32.78 | 32 | 19 | 26 | C |
| `5dztep` | Farine d'amande | PRODUCT | kg | organic | 29.90 €/kg | 24.54 | 36.53 | 9 | 7 | 9 | D |
| `5e0pcl` | Chapelure sans gluten | PRODUCT | kg | conventional | 3.60 €/kg | 2.37 | 12.96 | 24 | 15 | 15 | C |
| `5e0pcl` | Chapelure sans gluten | PRODUCT | kg | organic | 10.72 €/kg | 7.39 | 14.06 | 2 | 2 | 2 | D |
| `5mdklh` | Lard (charcuterie) | PRODUCT | kg | conventional | 10.70 €/kg | 3.29 | 15.50 | 31 | 26 | 11 | C |
| `5qtg4a` | Pâte de Curry Rouge | PRODUCT | kg | conventional | 22.47 €/kg | 19.10 | 35.00 | 11 | 6 | 13 | C |
| `5qtg4a` | Pâte de Curry Rouge | PRODUCT | kg | organic | 41.43 €/kg | 36.90 | 46.83 | 8 | 3 | 10 | D |
| `5rkq49` | Noix de cajou | PRODUCT | kg | conventional | 19.98 €/kg | 12.00 | 32.10 | 162 | 71 | 56 | A |
| `5rkq49` | Noix de cajou | PRODUCT | kg | organic | 23.65 €/kg | 21.50 | 31.55 | 16 | 9 | 12 | C |
| `5ryt7y` | Farine de seigle | PRODUCT | kg | organic | 3.02 €/kg | 2.96 | 3.07 | 2 | 2 | 2 | D |
| `5xh7vq` | purée de pistache | PRODUCT | kg | conventional | 54.50 €/kg | 44.89 | 58.32 | 4 | 2 | 3 | D |
| `5xh7vq` | purée de pistache | PRODUCT | kg | organic | 105.90 €/kg | 99.20 | 115.70 | 6 | 3 | 6 | D |
| `5yclak` | Canard (volaille et gibier) | PRODUCT | kg | conventional | 14.80 €/kg | 10.88 | 25.88 | 57 | 31 | 34 | A |
| `5yety4` | Mozzarella | PRODUCT | kg | conventional | 9.25 €/kg | 5.89 | 18.57 | 146 | 68 | 66 | A |
| `5yety4` | Mozzarella | PRODUCT | kg | organic | 8.51 €/kg | 5.74 | 21.29 | 20 | 13 | 14 | B |
| `63dvqz` | Filet mignon (porc) | PRODUCT | kg | conventional | 10.37 €/kg | 9.87 | 15.81 | 6 | 2 | 9 | D |
| `65cee288c5d4` | Framboises surgelées | PRODUCT | kg | conventional | 11.18 €/kg | 7.46 | 13.86 | 14 | 10 | 8 | C |
| `65cee288c5d4` | Framboises surgelées | PRODUCT | kg | organic | 10.57 €/kg | 7.46 | 15.66 | 8 | 4 | 5 | D |
| `68uuc3` | Coppa (charcuterie) | PRODUCT | kg | conventional | 29.90 €/kg | 19.76 | 48.47 | 17 | 11 | 13 | C |
| `68uuc3` | Coppa (charcuterie) | PRODUCT | kg | organic | 29.10 €/kg | 29.02 | 29.10 | 3 | 1 | 2 | D |
| `6a8w8k` | Pois chiches | PRODUCT | kg | conventional | 3.18 €/kg | 2.37 | 3.93 | 32 | 14 | 18 | B |
| `6a8w8k` | Pois chiches | PRODUCT | kg | organic | 5.60 €/kg | 4.88 | 6.80 | 9 | 6 | 9 | D |
| `6azw4k` | Riz rond | PRODUCT | kg | conventional | 2.42 €/kg | 1.77 | 3.19 | 20 | 9 | 14 | B |
| `6azw4k` | Riz rond | PRODUCT | kg | organic | 4.97 €/kg | 4.09 | 7.37 | 16 | 10 | 8 | C |
| `6bm4lq` | huile de coco | PRODUCT | kg | conventional | 7.10 €/kg | 6.52 | 7.16 | 3 | 1 | 2 | D |
| `6bm4lq` | huile de coco | PRODUCT | kg | organic | 23.61 €/kg | 16.59 | 24.11 | 12 | 6 | 13 | C |
| `6ezq59` | Toastinette fromage burger | PRODUCT | kg | conventional | 8.45 €/kg | 6.49 | 9.98 | 9 | 3 | 7 | D |
| `6izdfu` | Sumac | PRODUCT | kg | conventional | 91.25 €/kg | 85.72 | 96.78 | 2 | 2 | 2 | D |
| `6izg8x` | Pâté de foie (charcuterie) | PRODUCT | kg | conventional | 9.87 €/kg | 8.56 | 10.87 | 15 | 6 | 9 | C |
| `6m90g7` | Protéines de soja | PRODUCT | kg | conventional | 12.93 €/kg | 9.80 | 13.25 | 4 | 3 | 1 | D |
| `6m90g7` | Protéines de soja | PRODUCT | kg | organic | 14.03 €/kg | 10.88 | 18.02 | 10 | 7 | 5 | C |
| `6tnb6h` | Crème fraiche liquide entière | PRODUCT | l | conventional | 5.82 €/l | 4.25 | 7.84 | 89 | 33 | 31 | A |
| `6tnb6h` | Crème fraiche liquide entière | PRODUCT | l | organic | 7.38 €/l | 6.71 | 8.94 | 16 | 9 | 14 | C |
| `6uewl7` | Quetsche | CATEGORY | kg | conventional | 4.99 €/kg | 3.08 | 7.19 | 15 | — | 15 | C |
| `6uewl7` | Quetsche | CATEGORY | kg | organic | 7.70 €/kg | 6.20 | 7.99 | 8 | — | 6 | D |
| `6ws6f5` | Spaguetti de Mais-Riz | PRODUCT | kg | conventional | 5.35 €/kg | 4.38 | 6.94 | 6 | 2 | 12 | D |
| `6ws6f5` | Spaguetti de Mais-Riz | PRODUCT | kg | organic | 13.90 €/kg | 13.18 | 14.62 | 2 | 2 | 1 | D |
| `6z655r` | Romarin | PRODUCT | kg | conventional | 89.17 €/kg | 20.63 | 155.80 | 20 | 8 | 17 | B |
| `70q6zb` | Boudin blanc (charcuterie) | PRODUCT | kg | conventional | 10.93 €/kg | 8.84 | 16.03 | 17 | 12 | 10 | C |
| `70v04n` | Bourguignon (boeuf) | PRODUCT | kg | conventional | 13.95 €/kg | 13.15 | 14.75 | 2 | 2 | 1 | D |
| `73ikep` | Cacahuète | PRODUCT | kg | conventional | 6.75 €/kg | 3.50 | 12.54 | 249 | 109 | 72 | A |
| `73ikep` | Cacahuète | PRODUCT | kg | organic | 21.21 €/kg | 8.86 | 27.17 | 12 | 8 | 7 | C |
| `75wo2d` | Olives | PRODUCT | kg | conventional | 12.12 €/kg | 4.79 | 19.06 | 458 | 223 | 96 | A |
| `75wo2d` | Olives | PRODUCT | kg | organic | 12.81 €/kg | 7.67 | 20.84 | 30 | 24 | 21 | B |
| `77kyi3` | Cornichon | PRODUCT | kg | conventional | 6.13 €/kg | 3.12 | 11.91 | 168 | 77 | 56 | A |
| `77kyi3` | Cornichon | PRODUCT | kg | organic | 11.99 €/kg | 8.18 | 14.71 | 18 | 11 | 14 | C |
| `78fo97` | Céleri branche | CATEGORY | kg | conventional | 2.99 €/kg | 2.49 | 4.07 | 18 | — | 18 | C |
| `78fo97` | Céleri branche | CATEGORY | kg | organic | 3.90 €/kg | 3.46 | 4.50 | 9 | — | 8 | D |
| `7aceyw` | Ananas | CATEGORY | unit | conventional | 3.22 €/unit | 2.64 | 3.80 | 2 | — | 2 | D |
| `7ahzm0` | Olives Noires Dénoyautées | PRODUCT | kg | conventional | 13.08 €/kg | 4.77 | 18.05 | 35 | 17 | 25 | B |
| `7b8r4n` | Champignon shiitake séché | CATEGORY | kg | organic | 17.44 €/kg | 14.15 | 18.90 | 6 | — | 6 | D |
| `7cflkx` | Sirop d'agave | PRODUCT | l | conventional | 21.08 €/l | 19.10 | 23.06 | 2 | 1 | 2 | D |
| `7cflkx` | Sirop d'agave | PRODUCT | l | organic | 10.07 €/l | 9.21 | 14.14 | 12 | 6 | 12 | C |
| `7dlfuw` | Purée d'amande | PRODUCT | kg | organic | 32.69 €/kg | 25.22 | 40.08 | 70 | 31 | 39 | A |
| `7fwepk` | pois chiche secs | PRODUCT | kg | conventional | 3.18 €/kg | 2.37 | 3.93 | 32 | 14 | 18 | B |
| `7fwepk` | pois chiche secs | PRODUCT | kg | organic | 5.60 €/kg | 4.88 | 6.80 | 9 | 6 | 9 | D |
| `7hmy3k` | Salsifis | PRODUCT | kg | conventional | 6.25 €/kg | 6.01 | 6.50 | 2 | 1 | 2 | D |
| `7jceco` | Curry | PRODUCT | kg | conventional | 20.74 €/kg | 10.10 | 53.15 | 56 | 27 | 39 | A |
| `7jceco` | Curry | PRODUCT | kg | organic | 59.03 €/kg | 38.83 | 59.03 | 3 | 2 | 3 | D |
| `7l4sfz` | Edam | PRODUCT | kg | conventional | 10.90 €/kg | 9.93 | 11.51 | 19 | 8 | 9 | C |
| `7lakpz` | poivre blanc moulue | PRODUCT | kg | conventional | 62.14 €/kg | 42.01 | 98.62 | 23 | 9 | 16 | B |
| `7qo3ht` | Vinaigre de cidre | PRODUCT | l | conventional | 3.16 €/l | 1.16 | 5.99 | 36 | 16 | 29 | B |
| `7qo3ht` | Vinaigre de cidre | PRODUCT | l | organic | 3.98 €/l | 2.97 | 6.79 | 35 | 15 | 26 | B |
| `7sc3uw` | Betterave rouge | CATEGORY | kg | conventional | 3.45 €/kg | 2.38 | 3.99 | 5 | — | 5 | D |
| `7sc3uw` | Betterave rouge | CATEGORY | kg | organic | 3.50 €/kg | 2.61 | 3.99 | 15 | — | 14 | C |
| `7sejg1` | églefin ou aiglefin (poisson) | PRODUCT | kg | conventional | 32.23 €/kg | 17.46 | 58.24 | 6 | 5 | 5 | D |
| `7sk3a5` | Aubergine | CATEGORY | kg | conventional | 3.99 €/kg | 2.11 | 5.97 | 35 | — | 25 | B |
| `7sk3a5` | Aubergine | CATEGORY | kg | organic | 4.80 €/kg | 3.98 | 6.42 | 24 | — | 16 | B |
| `7skune` | Pamplemousse | CATEGORY | unit | conventional | 1.75 €/unit | 0.89 | 3.55 | 6 | — | 5 | D |
| `7v72le` | Pois cassés | PRODUCT | kg | conventional | 2.33 €/kg | 1.84 | 3.50 | 46 | 21 | 24 | B |
| `7v72le` | Pois cassés | PRODUCT | kg | organic | 5.48 €/kg | 4.70 | 6.32 | 14 | 9 | 10 | C |
| `7y1kd8` | Oeuf de caille | PRODUCT | unit | conventional | 0.16 €/unit | 0.13 | 0.23 | 8 | 4 | 7 | D |
| `82a9ot` | Pignon de pin | PRODUCT | kg | conventional | 61.80 €/kg | 48.52 | 84.44 | 15 | 10 | 13 | C |
| `83ji4x` | Lait de soja à la vanille | PRODUCT | l | conventional | 1.72 €/l | 1.38 | 2.26 | 9 | 2 | 6 | D |
| `83ji4x` | Lait de soja à la vanille | PRODUCT | l | organic | 1.78 €/l | 1.47 | 3.20 | 40 | 12 | 40 | B |
| `84w3ha` | Fruit de la passion | CATEGORY | kg | conventional | 15.99 €/kg | 13.09 | 18.58 | 12 | — | 11 | C |
| `84w3ha` | Fruit de la passion | CATEGORY | kg | organic | 21.90 €/kg | 20.37 | 26.78 | 3 | — | 3 | D |
| `85cjaf` | décaféiné instantané | PRODUCT | kg | conventional | 41.53 €/kg | 13.98 | 63.62 | 26 | 12 | 17 | B |
| `85cjaf` | décaféiné instantané | PRODUCT | kg | organic | 24.20 €/kg | 16.59 | 84.60 | 5 | 4 | 5 | D |
| `861x4y` | Farine d'épeautre | PRODUCT | kg | organic | 4.54 €/kg | 2.91 | 7.55 | 7 | 5 | 4 | D |
| `86cony` | Pâte brisée sans gluten | PRODUCT | kg | conventional | 5.61 €/kg | 2.83 | 9.03 | 37 | 22 | 25 | B |
| `86cony` | Pâte brisée sans gluten | PRODUCT | kg | organic | 9.18 €/kg | 8.26 | 12.90 | 16 | 9 | 11 | C |
| `86m6ez` | Vinaigrette | PRODUCT | l | conventional | 6.46 €/l | 2.53 | 12.15 | 287 | 108 | 85 | A |
| `86m6ez` | Vinaigrette | PRODUCT | l | organic | 11.33 €/l | 10.08 | 12.48 | 13 | 5 | 8 | C |
| `86z19m` | Café moulu | PRODUCT | kg | conventional | 17.57 €/kg | 11.17 | 25.98 | 342 | 130 | 66 | A |
| `86z19m` | Café moulu | PRODUCT | kg | organic | 21.08 €/kg | 16.84 | 26.40 | 152 | 63 | 50 | A |
| `89945bda5f0b` | Véganaise | PRODUCT | kg | organic | 20.83 €/kg | 18.99 | 25.29 | 5 | 3 | 5 | D |
| `89m8hr` | Pâtes langues d'oiseaux sans gluten | PRODUCT | kg | conventional | 6.62 €/kg | 4.77 | 10.33 | 9 | 3 | 14 | D |
| `89m8hr` | Pâtes langues d'oiseaux sans gluten | PRODUCT | kg | organic | 12.39 €/kg | 10.55 | 17.86 | 6 | 6 | 5 | D |
| `8bssc5` | Collier (agneau) | PRODUCT | kg | conventional | 14.95 €/kg | 11.95 | 17.86 | 15 | 15 | 3 | C |
| `8ctt74` | Côtelette (porc) | PRODUCT | kg | conventional | 6.15 €/kg | 3.82 | 9.56 | 13 | 12 | 5 | C |
| `8d1cfa5bf2ae` | Huile d'arachide | PRODUCT | l | conventional | 4.10 €/l | 3.17 | 5.15 | 19 | 7 | 11 | C |
| `8doafu` | Petits pois | PRODUCT | kg | conventional | 1.91 €/kg | 1.64 | 4.59 | 11 | 7 | 5 | C |
| `8doafu` | Petits pois | PRODUCT | kg | organic | 4.72 €/kg | 4.14 | 5.33 | 10 | 4 | 11 | C |
| `8f86ou` | Riz pour risotto | PRODUCT | kg | conventional | 5.16 €/kg | 3.19 | 7.66 | 33 | 16 | 24 | B |
| `8f86ou` | Riz pour risotto | PRODUCT | kg | organic | 7.30 €/kg | 6.06 | 8.11 | 7 | 3 | 6 | D |
| `8h4kzl` | Poitrine (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `8j3hna` | Margarine végétale spécial cuisson | PRODUCT | kg | conventional | 8.16 €/kg | 3.97 | 11.45 | 207 | 77 | 38 | A |
| `8j3hna` | Margarine végétale spécial cuisson | PRODUCT | kg | organic | 10.08 €/kg | 9.07 | 11.60 | 22 | 8 | 7 | B |
| `8nbcjp` | Fécule de maïs (Maïzena) | PRODUCT | kg | conventional | 4.03 €/kg | 3.16 | 6.21 | 21 | 10 | 23 | B |
| `8og464` | Mâche (salade) | PRODUCT | kg | conventional | 13.92 €/kg | 7.63 | 19.17 | 32 | 19 | 18 | B |
| `8og464` | Mâche (salade) | PRODUCT | kg | organic | 21.20 €/kg | 19.36 | 22.64 | 3 | 3 | 3 | D |
| `8u0rev` | Sauce piment chipotle | PRODUCT | l | conventional | 9.32 €/l | 7.60 | 16.81 | 5 | 1 | 5 | D |
| `8uw1t6` | Poitrine (porc) | PRODUCT | kg | conventional | 5.95 €/kg | 3.29 | 15.45 | 22 | 22 | 6 | B |
| `8w93vx` | pain à burger sans gluten | PRODUCT | kg | conventional | 12.57 €/kg | 9.85 | 17.93 | 85 | 36 | 31 | A |
| `8w93vx` | pain à burger sans gluten | PRODUCT | kg | organic | 13.63 €/kg | 12.54 | 14.73 | 2 | 2 | 2 | D |
| `8y3ngp` | Petits pois surgelés | PRODUCT | kg | conventional | 1.91 €/kg | 1.64 | 4.59 | 11 | 7 | 5 | C |
| `8y3ngp` | Petits pois surgelés | PRODUCT | kg | organic | 4.72 €/kg | 4.14 | 5.33 | 10 | 4 | 11 | C |
| `92zzps` | Champignon de Paris | CATEGORY | kg | conventional | 5.99 €/kg | 4.81 | 10.95 | 13 | — | 9 | C |
| `92zzps` | Champignon de Paris | CATEGORY | kg | organic | 10.95 €/kg | 8.90 | 13.00 | 12 | — | 8 | C |
| `946ddw` | Gluten pur | PRODUCT | kg | organic | 15.90 €/kg | 15.90 | 15.90 | 2 | 1 | 2 | D |
| `95lffa` | Leerdammer | PRODUCT | kg | conventional | 13.84 €/kg | 11.84 | 16.05 | 4 | 1 | 3 | D |
| `9f35oz` | Sarrasin | PRODUCT | kg | organic | 10.04 €/kg | 5.96 | 11.10 | 10 | 8 | 6 | C |
| `9fa412` | Verveine | PRODUCT | kg | conventional | 34.59 €/kg | 27.87 | 62.91 | 7 | 5 | 6 | D |
| `9fa412` | Verveine | PRODUCT | kg | organic | 115.16 €/kg | 83.58 | 143.09 | 10 | 5 | 12 | C |
| `9j4s8v` | épaule (agneau) | PRODUCT | kg | conventional | 14.95 €/kg | 11.95 | 17.86 | 15 | 15 | 3 | C |
| `9nbd98` | Petit oignon blanc | CATEGORY | kg | conventional | 2.86 €/kg | 1.20 | 3.97 | 26 | — | 23 | B |
| `9nbd98` | Petit oignon blanc | CATEGORY | kg | organic | 3.10 €/kg | 2.38 | 4.98 | 22 | — | 14 | B |
| `9o3793` | Baies roses | PRODUCT | kg | conventional | 146.50 €/kg | 95.40 | 169.60 | 5 | 1 | 6 | D |
| `9p3n36` | Olives noires à la grecque | PRODUCT | kg | conventional | 8.43 €/kg | 5.67 | 17.73 | 35 | 15 | 30 | B |
| `9p3n36` | Olives noires à la grecque | PRODUCT | kg | organic | 11.45 €/kg | 9.34 | 16.97 | 7 | 6 | 7 | D |
| `9qrveq` | Piment oiseau | CATEGORY | kg | conventional | 10.49 €/kg | 3.65 | 21.06 | 8 | — | 8 | D |
| `9vpwp5` | Banane | CATEGORY | kg | conventional | 1.99 €/kg | 1.30 | 2.34 | 78 | — | 58 | A |
| `9vpwp5` | Banane | CATEGORY | kg | organic | 1.99 €/kg | 1.89 | 2.31 | 40 | — | 29 | B |
| `9xvfud` | Polenta fine | PRODUCT | kg | conventional | 3.00 €/kg | 2.37 | 4.14 | 33 | 12 | 19 | B |
| `9xvfud` | Polenta fine | PRODUCT | kg | organic | 4.56 €/kg | 3.70 | 5.44 | 13 | 6 | 12 | C |
| `9yf54l` | Raisin sec | PRODUCT | kg | conventional | 8.32 €/kg | 5.28 | 13.70 | 57 | 35 | 25 | A |
| `9yf54l` | Raisin sec | PRODUCT | kg | organic | 11.94 €/kg | 9.66 | 14.83 | 6 | 4 | 5 | D |
| `9zozfk` | Courgette | CATEGORY | kg | conventional | 2.60 €/kg | 1.76 | 3.96 | 58 | — | 42 | A |
| `9zozfk` | Courgette | CATEGORY | kg | organic | 3.20 €/kg | 2.50 | 4.59 | 39 | — | 26 | B |
| `a16yd7` | Thym | PRODUCT | kg | conventional | 59.74 €/kg | 31.77 | 172.67 | 54 | 23 | 29 | A |
| `a16yd7` | Thym | PRODUCT | kg | organic | 124.00 €/kg | 58.95 | 200.40 | 13 | 9 | 9 | C |
| `a3widy` | Emincés de poulet (volaille et gibier) | PRODUCT | kg | conventional | 12.65 €/kg | 9.53 | 17.24 | 24 | 18 | 15 | B |
| `a73fzw` | Yaourt brassé | PRODUCT | kg | conventional | 2.78 €/kg | 2.09 | 5.20 | 59 | 31 | 28 | A |
| `a73fzw` | Yaourt brassé | PRODUCT | kg | organic | 4.81 €/kg | 2.56 | 7.19 | 20 | 11 | 10 | B |
| `a8dxd8` | Herbes de Provence | PRODUCT | kg | conventional | 32.10 €/kg | 20.62 | 75.83 | 58 | 17 | 27 | A |
| `a8dxd8` | Herbes de Provence | PRODUCT | kg | organic | 59.65 €/kg | 56.43 | 63.74 | 8 | 5 | 8 | D |
| `a8y11s` | Figue | CATEGORY | kg | conventional | 8.69 €/kg | 7.39 | 17.59 | 5 | — | 5 | D |
| `a8y11s` | Figue | CATEGORY | kg | organic | 15.90 €/kg | 15.90 | 19.23 | 9 | — | 6 | D |
| `ab50bc` | Farine d'avoine | PRODUCT | kg | organic | 5.38 €/kg | 3.45 | 5.56 | 5 | 4 | 4 | D |
| `abl0tz` | Poudre d'amande | PRODUCT | kg | conventional | 23.72 €/kg | 12.81 | 32.78 | 32 | 19 | 26 | C |
| `abl0tz` | Poudre d'amande | PRODUCT | kg | organic | 29.90 €/kg | 24.54 | 36.53 | 9 | 7 | 9 | D |
| `ad1kwx` | Banane séchée | PRODUCT | kg | conventional | 14.53 €/kg | 10.46 | 18.18 | 11 | 6 | 10 | C |
| `ad1kwx` | Banane séchée | PRODUCT | kg | organic | 15.20 €/kg | 12.58 | 15.81 | 3 | 3 | 3 | D |
| `ade8hh` | Biscuit vegan et sans gluten | PRODUCT | kg | conventional | 18.86 €/kg | 13.50 | 27.28 | 40 | 19 | 20 | B |
| `ahby2f` | Myrtille | PRODUCT | kg | conventional | 16.32 €/kg | 10.37 | 23.92 | 18 | 13 | 17 | C |
| `ahby2f` | Myrtille | PRODUCT | kg | organic | 31.92 €/kg | 15.41 | 31.92 | 4 | 2 | 2 | D |
| `alwx6o` | Gingembre en poudre | PRODUCT | kg | conventional | 66.55 €/kg | 31.50 | 99.48 | 28 | 11 | 27 | C |
| `alwx6o` | Gingembre en poudre | PRODUCT | kg | organic | 93.89 €/kg | 78.75 | 111.25 | 9 | 4 | 7 | D |
| `aq6040` | Crème glacée | PRODUCT | kg | conventional | 11.64 €/kg | 5.32 | 17.86 | 312 | 118 | 75 | A |
| `aq6040` | Crème glacée | PRODUCT | kg | organic | 19.38 €/kg | 18.62 | 19.45 | 3 | 1 | 3 | D |
| `aq796v` | Crème Végétale | PRODUCT | l | conventional | 6.00 €/l | 3.89 | 8.71 | 116 | 45 | 58 | A |
| `aq796v` | Crème Végétale | PRODUCT | l | organic | 6.42 €/l | 3.74 | 9.45 | 230 | 86 | 87 | A |
| `aqc9d4` | épaule cuite dégraissée (porc) | PRODUCT | kg | conventional | 9.90 €/kg | 5.24 | 12.21 | 7 | 2 | 10 | D |
| `asdz59` | Chou de Bruxelles | CATEGORY | kg | conventional | 3.09 €/kg | 2.51 | 3.97 | 8 | — | 8 | D |
| `asdz59` | Chou de Bruxelles | CATEGORY | kg | organic | 8.90 €/kg | 8.90 | 9.76 | 3 | — | 3 | D |
| `aspkm2` | Gouda en tranche | PRODUCT | kg | conventional | 11.25 €/kg | 9.33 | 18.25 | 47 | 23 | 22 | B |
| `atccqu` | Huile végétale | PRODUCT | l | conventional | 4.17 €/l | 2.62 | 9.42 | 75 | 28 | 34 | A |
| `atccqu` | Huile végétale | PRODUCT | l | organic | 6.99 €/l | 5.67 | 8.64 | 11 | 6 | 9 | C |
| `atl14m` | mesclun | PRODUCT | kg | conventional | 9.75 €/kg | 4.84 | 17.10 | 81 | 51 | 21 | A |
| `atl14m` | mesclun | PRODUCT | kg | organic | 23.00 €/kg | 15.75 | 23.96 | 5 | 5 | 5 | D |
| `azpv5r` | Cardamome | PRODUCT | kg | conventional | 107.00 €/kg | 92.06 | 134.00 | 15 | 5 | 16 | C |
| `b2dxf8` | Fromage blanc | PRODUCT | kg | conventional | 2.58 €/kg | 1.79 | 5.17 | 145 | 75 | 74 | A |
| `b2dxf8` | Fromage blanc | PRODUCT | kg | organic | 5.90 €/kg | 4.43 | 7.31 | 28 | 17 | 15 | B |
| `b2ei4f` | Rôti (porc) | PRODUCT | kg | conventional | 6.15 €/kg | 3.82 | 9.56 | 13 | 12 | 5 | C |
| `b3wxxe` | Jarret pot au feu (boeuf) | PRODUCT | kg | conventional | 27.03 €/kg | 14.16 | 33.55 | 8 | 6 | 5 | D |
| `b77daa7e0067` | Bâtonnet de canelle | PRODUCT | kg | conventional | 240.00 €/kg | 184.93 | 291.86 | 13 | 4 | 12 | C |
| `b77daa7e0067` | Bâtonnet de canelle | PRODUCT | kg | organic | 196.67 €/kg | 191.97 | 238.67 | 3 | 2 | 3 | D |
| `b83ol6` | Poire | CATEGORY | kg | conventional | 3.99 €/kg | 2.45 | 4.99 | 31 | — | 29 | B |
| `b83ol6` | Poire | CATEGORY | kg | organic | 4.00 €/kg | 3.80 | 5.49 | 18 | — | 13 | C |
| `b8axth` | Côte première (porc) | PRODUCT | kg | conventional | 6.15 €/kg | 3.82 | 9.56 | 13 | 12 | 5 | C |
| `bbwo4n` | Tamari (sauce) | PRODUCT | l | organic | 25.21 €/l | 19.30 | 29.00 | 11 | 7 | 7 | C |
| `bdx3gq` | Piment d'espelette | PRODUCT | kg | conventional | 207.78 €/kg | 152.65 | 249.60 | 23 | 13 | 19 | B |
| `bewdsh` | Filet (veau) | PRODUCT | kg | conventional | 13.64 €/kg | 12.03 | 19.26 | 15 | 9 | 12 | C |
| `bf44pm` | Orange non traitée | CATEGORY | kg | conventional | 2.99 €/kg | 1.68 | 3.75 | 65 | — | 48 | A |
| `bf44pm` | Orange non traitée | CATEGORY | kg | organic | 2.95 €/kg | 1.99 | 3.76 | 44 | — | 30 | B |
| `bidsmu` | Paprika | PRODUCT | kg | conventional | 43.93 €/kg | 12.25 | 81.04 | 34 | 15 | 28 | B |
| `bidsmu` | Paprika | PRODUCT | kg | organic | 83.13 €/kg | 52.88 | 99.75 | 8 | 4 | 6 | D |
| `bjuxby` | Vinaigre de vin | PRODUCT | l | conventional | 4.30 €/l | 1.53 | 7.30 | 80 | 35 | 43 | A |
| `bjuxby` | Vinaigre de vin | PRODUCT | l | organic | 4.26 €/l | 3.58 | 5.66 | 13 | 6 | 10 | C |
| `bl8x51` | Avocat | CATEGORY | unit | conventional | 1.79 €/unit | 1.15 | 2.82 | 39 | — | 35 | B |
| `bl8x51` | Avocat | CATEGORY | unit | organic | 1.69 €/unit | 1.02 | 1.94 | 14 | — | 12 | C |
| `blwjma` | Escalope (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `bppied` | kiri ou autre du genre | PRODUCT | kg | conventional | 13.75 €/kg | 7.17 | 22.10 | 222 | 88 | 64 | A |
| `bppied` | kiri ou autre du genre | PRODUCT | kg | organic | 19.75 €/kg | 16.62 | 27.00 | 8 | 4 | 8 | D |
| `bucais` | Mortadelle (charcuterie) | PRODUCT | kg | conventional | 14.27 €/kg | 9.27 | 19.93 | 21 | 12 | 9 | B |
| `bwjxy3` | huile de pépins de raisin | PRODUCT | l | conventional | 6.23 €/l | 4.94 | 8.59 | 16 | 10 | 11 | C |
| `c45liy` | Chocolat au lait | PRODUCT | kg | conventional | 20.25 €/kg | 10.60 | 28.07 | 68 | 23 | 44 | A |
| `c45liy` | Chocolat au lait | PRODUCT | kg | organic | 37.30 €/kg | 35.06 | 39.06 | 3 | 3 | 3 | D |
| `c4z22l` | Epinards surgelés | PRODUCT | kg | conventional | 1.70 €/kg | 1.29 | 3.01 | 31 | 17 | 16 | B |
| `c4z22l` | Epinards surgelés | PRODUCT | kg | organic | 3.63 €/kg | 2.97 | 7.09 | 16 | 9 | 12 | C |
| `c70jxb` | huile de tournesol | PRODUCT | l | conventional | 2.10 €/l | 1.62 | 3.44 | 50 | 35 | 28 | A |
| `c70jxb` | huile de tournesol | PRODUCT | l | organic | 5.49 €/l | 4.54 | 7.53 | 24 | 14 | 19 | B |
| `c88lz8` | Câpres | PRODUCT | kg | conventional | 14.50 €/kg | 10.66 | 22.04 | 37 | 18 | 24 | B |
| `cabud5` | Chou-rave | CATEGORY | unit | organic | 1.90 €/unit | 1.80 | 1.92 | 7 | — | 5 | D |
| `cc8tfg` | Kumquat | CATEGORY | kg | conventional | 12.97 €/kg | 12.95 | 12.99 | 2 | — | 2 | D |
| `cc8tfg` | Kumquat | CATEGORY | kg | organic | 9.99 €/kg | 7.06 | 10.99 | 5 | — | 5 | D |
| `cg3wgm` | Salade verte (chêne) | CATEGORY | unit | conventional | 1.29 €/unit | 1.02 | 1.89 | 34 | — | 23 | B |
| `cg3wgm` | Salade verte (chêne) | CATEGORY | unit | organic | 1.60 €/unit | 1.49 | 1.78 | 16 | — | 11 | C |
| `cgk776` | Estragon séché | PRODUCT | kg | conventional | 212.50 €/kg | 169.60 | 353.40 | 15 | 5 | 14 | C |
| `chfwwq` | Crème soja | PRODUCT | l | conventional | 3.30 €/l | 3.21 | 5.61 | 5 | 3 | 4 | D |
| `chfwwq` | Crème soja | PRODUCT | l | organic | 4.99 €/l | 3.84 | 7.25 | 56 | 22 | 39 | A |
| `chmx44` | Cantal | PRODUCT | kg | conventional | 14.84 €/kg | 12.76 | 17.31 | 20 | 11 | 14 | B |
| `civ587` | Farine de riz gluant | PRODUCT | kg | organic | 7.45 €/kg | 5.29 | 11.81 | 18 | 10 | 13 | C |
| `cnhs2e` | Fromage de chèvre frais | PRODUCT | kg | conventional | 13.60 €/kg | 6.66 | 21.26 | 30 | 13 | 22 | B |
| `cnhs2e` | Fromage de chèvre frais | PRODUCT | kg | organic | 25.98 €/kg | 23.97 | 28.00 | 2 | 2 | 2 | D |
| `coa5dh` | Noix de coco râpée | PRODUCT | kg | conventional | 13.52 €/kg | 9.27 | 18.23 | 24 | 13 | 20 | B |
| `coa5dh` | Noix de coco râpée | PRODUCT | kg | organic | 17.64 €/kg | 13.96 | 21.52 | 6 | 5 | 6 | D |
| `cr4kiz` | Chocolat noir | PRODUCT | kg | conventional | 22.20 €/kg | 9.85 | 31.69 | 82 | 21 | 65 | B |
| `cr4kiz` | Chocolat noir | PRODUCT | kg | organic | 30.45 €/kg | 19.90 | 37.50 | 86 | 29 | 50 | A |
| `crkg3d` | graine de coriandre | PRODUCT | kg | conventional | 99.55 €/kg | 61.91 | 128.95 | 13 | 3 | 13 | C |
| `crkg3d` | graine de coriandre | PRODUCT | kg | organic | 78.33 €/kg | 72.33 | 90.47 | 5 | 1 | 7 | D |
| `csxbg6` | lait d’amande | PRODUCT | l | conventional | 1.98 €/l | 1.49 | 3.09 | 59 | 14 | 43 | A |
| `csxbg6` | lait d’amande | PRODUCT | l | organic | 2.79 €/l | 1.67 | 4.47 | 155 | 56 | 74 | A |
| `cuqv5x` | Rognon boeuf (abats) | PRODUCT | kg | conventional | 18.63 €/kg | 16.59 | 21.07 | 9 | 4 | 11 | D |
| `cvd8ul` | sucre de palme | PRODUCT | kg | organic | 15.16 €/kg | 12.60 | 22.65 | 9 | 7 | 7 | D |
| `cxldjv` | Calamar (fruits de mer) | PRODUCT | kg | conventional | 13.61 €/kg | 8.85 | 27.20 | 12 | 10 | 8 | C |
| `d0ba1k` | Dindonneau (volaille et gibier) | PRODUCT | kg | conventional | 6.49 €/kg | 4.96 | 18.59 | 33 | 29 | 8 | B |
| `d3kydo` | Pesto | PRODUCT | kg | conventional | 14.41 €/kg | 8.69 | 22.03 | 286 | 99 | 99 | A |
| `d3kydo` | Pesto | PRODUCT | kg | organic | 20.36 €/kg | 11.41 | 27.37 | 78 | 34 | 33 | A |
| `d5zbfl` | fenugrec moulu | PRODUCT | kg | organic | 58.00 €/kg | 58.00 | 58.00 | 2 | 1 | 1 | D |
| `d66ur8` | Pain au levain | PRODUCT | kg | conventional | 5.00 €/kg | 3.91 | 5.97 | 20 | 8 | 12 | B |
| `d66ur8` | Pain au levain | PRODUCT | kg | organic | 6.20 €/kg | 4.98 | 9.87 | 20 | 12 | 14 | B |
| `d73rvh` | Morue (poisson) | PRODUCT | kg | conventional | 19.65 €/kg | 14.44 | 26.90 | 59 | 27 | 21 | A |
| `da93ql` | Comté | PRODUCT | kg | conventional | 19.13 €/kg | 14.25 | 24.83 | 92 | 38 | 35 | A |
| `da93ql` | Comté | PRODUCT | kg | organic | 28.28 €/kg | 22.22 | 31.85 | 10 | 9 | 10 | C |
| `dar9kl` | Beaufort | PRODUCT | kg | conventional | 30.86 €/kg | 22.66 | 35.69 | 7 | 3 | 6 | D |
| `dau8y8` | Crème de marron | PRODUCT | kg | conventional | 8.20 €/kg | 4.84 | 14.74 | 121 | 46 | 73 | A |
| `dau8y8` | Crème de marron | PRODUCT | kg | organic | 15.48 €/kg | 10.59 | 22.54 | 34 | 17 | 27 | B |
| `dbbjuu` | Lait entier | PRODUCT | l | conventional | 1.46 €/l | 1.12 | 2.36 | 99 | 44 | 44 | A |
| `dbbjuu` | Lait entier | PRODUCT | l | organic | 1.92 €/l | 1.55 | 2.63 | 51 | 22 | 32 | A |
| `dc8855` | Cumin | PRODUCT | kg | conventional | 59.98 €/kg | 19.17 | 75.05 | 34 | 12 | 27 | C |
| `dex52s` | mélange 4 épices | PRODUCT | kg | conventional | 49.59 €/kg | 43.80 | 73.02 | 8 | 3 | 9 | D |
| `dgwl19` | Sucre vanillé | PRODUCT | kg | conventional | 27.07 €/kg | 7.77 | 48.69 | 17 | 7 | 16 | C |
| `dj9knx` | Rôti de dinde (volaille et gibier) | PRODUCT | kg | conventional | 6.49 €/kg | 4.96 | 18.59 | 33 | 29 | 8 | B |
| `dkdml5` | Bette (blette) | CATEGORY | kg | conventional | 3.63 €/kg | 2.87 | 4.08 | 8 | — | 8 | D |
| `dkdml5` | Bette (blette) | CATEGORY | kg | organic | 4.64 €/kg | 3.55 | 4.99 | 12 | — | 11 | C |
| `dmlfsq` | Colin (poisson) | PRODUCT | kg | conventional | 9.42 €/kg | 6.05 | 13.75 | 74 | 28 | 18 | A |
| `dmmv7e` | Prosciutto (charcuterie) | PRODUCT | kg | conventional | 37.38 €/kg | 36.13 | 57.45 | 6 | 4 | 4 | D |
| `doxujz` | Oignon rouge | CATEGORY | kg | conventional | 3.49 €/kg | 2.00 | 5.09 | 30 | — | 25 | B |
| `doxujz` | Oignon rouge | CATEGORY | kg | organic | 3.69 €/kg | 3.20 | 4.59 | 29 | — | 18 | B |
| `dr1bbg` | Piment vert | CATEGORY | kg | conventional | 10.49 €/kg | 3.65 | 21.06 | 8 | — | 8 | D |
| `dr1py6` | Haricots rouges | PRODUCT | kg | conventional | 3.83 €/kg | 3.50 | 5.35 | 23 | 11 | 15 | B |
| `dr1py6` | Haricots rouges | PRODUCT | kg | organic | 9.24 €/kg | 8.01 | 10.47 | 2 | 2 | 2 | D |
| `drjaa4` | Pain rassis sans gluten | PRODUCT | kg | conventional | 12.40 €/kg | 9.84 | 18.09 | 83 | 34 | 31 | A |
| `drjaa4` | Pain rassis sans gluten | PRODUCT | kg | organic | 13.63 €/kg | 12.54 | 14.73 | 2 | 2 | 2 | D |
| `dsiv59` | Chorizo (charcuterie) | PRODUCT | kg | conventional | 14.70 €/kg | 8.40 | 22.02 | 59 | 24 | 25 | A |
| `dx4nss` | Maïs en conserve égoutté | PRODUCT | kg | conventional | 4.17 €/kg | 3.00 | 5.45 | 101 | 37 | 36 | A |
| `dx4nss` | Maïs en conserve égoutté | PRODUCT | kg | organic | 4.83 €/kg | 3.97 | 5.78 | 32 | 16 | 23 | B |
| `dzqmba` | Yaourt grec de vache | PRODUCT | kg | conventional | 2.60 €/kg | 2.15 | 4.95 | 36 | 17 | 23 | B |
| `dzwb3b` | Cerise aux sirop | PRODUCT | kg | conventional | 6.57 €/kg | 3.58 | 7.89 | 6 | 5 | 6 | D |
| `e22a1q` | Escalope de dinde (volaille et gibier) | PRODUCT | kg | conventional | 6.49 €/kg | 4.96 | 18.59 | 33 | 29 | 8 | B |
| `e2lpcb` | Pate à lasagne sans gluten | PRODUCT | kg | conventional | 5.40 €/kg | 4.35 | 10.33 | 39 | 19 | 28 | B |
| `e2lpcb` | Pate à lasagne sans gluten | PRODUCT | kg | organic | 13.40 €/kg | 11.49 | 16.45 | 15 | 12 | 6 | C |
| `e4mjd1` | Jus de citron | PRODUCT | l | conventional | 4.77 €/l | 3.07 | 10.54 | 48 | 28 | 23 | B |
| `e4mjd1` | Jus de citron | PRODUCT | l | organic | 6.64 €/l | 4.33 | 9.31 | 47 | 20 | 29 | B |
| `e7953e50480d` | Pain baguette | PRODUCT | kg | conventional | 4.78 €/kg | 2.08 | 6.61 | 78 | 37 | 43 | A |
| `e7953e50480d` | Pain baguette | PRODUCT | kg | organic | 6.00 €/kg | 4.66 | 9.79 | 25 | 15 | 18 | B |
| `eaudjn` | Cornichons aigre-doux | PRODUCT | kg | conventional | 5.05 €/kg | 3.06 | 7.68 | 34 | 16 | 19 | B |
| `eaudjn` | Cornichons aigre-doux | PRODUCT | kg | organic | 11.33 €/kg | 10.35 | 12.04 | 4 | 2 | 3 | D |
| `ec0v6n` | Levure boulangère sans gluten | PRODUCT | kg | conventional | 28.33 €/kg | 15.91 | 45.60 | 43 | 18 | 31 | B |
| `ec0v6n` | Levure boulangère sans gluten | PRODUCT | kg | organic | 35.04 €/kg | 20.50 | 90.67 | 10 | 7 | 5 | C |
| `egkb0a` | Tomates cerises | CATEGORY | kg | conventional | 6.99 €/kg | 3.96 | 11.76 | 22 | — | 20 | B |
| `egkb0a` | Tomates cerises | CATEGORY | kg | organic | 8.97 €/kg | 5.05 | 14.47 | 12 | — | 11 | C |
| `eipcl2` | Margarine | PRODUCT | kg | conventional | 7.53 €/kg | 3.86 | 11.20 | 179 | 69 | 35 | A |
| `eipcl2` | Margarine | PRODUCT | kg | organic | 10.04 €/kg | 9.07 | 11.46 | 13 | 5 | 6 | C |
| `ekw33n` | Eau gazeuse | PRODUCT | l | conventional | 0.83 €/l | 0.42 | 1.72 | 276 | 72 | 69 | A |
| `ekw33n` | Eau gazeuse | PRODUCT | l | organic | 0.63 €/l | 0.61 | 0.87 | 5 | 1 | 4 | D |
| `enbx1o` | lait de cajou | PRODUCT | l | conventional | 2.70 €/l | 2.04 | 2.87 | 5 | 1 | 19 | D |
| `eouu0v` | Carotte | CATEGORY | kg | conventional | 1.99 €/kg | 1.49 | 2.72 | 72 | — | 53 | A |
| `eouu0v` | Carotte | CATEGORY | kg | organic | 2.68 €/kg | 1.99 | 3.49 | 48 | — | 34 | B |
| `esrux8` | steak végé | PRODUCT | kg | conventional | 16.75 €/kg | 10.23 | 23.11 | 91 | 36 | 50 | A |
| `esrux8` | steak végé | PRODUCT | kg | organic | 19.18 €/kg | 12.27 | 24.64 | 184 | 70 | 56 | A |
| `eu7lc6` | huile de colza | PRODUCT | l | conventional | 2.04 €/l | 1.46 | 8.11 | 35 | 17 | 24 | B |
| `eu7lc6` | huile de colza | PRODUCT | l | organic | 7.19 €/l | 5.20 | 12.42 | 25 | 13 | 15 | B |
| `ey6c9e` | Roquefort | PRODUCT | kg | conventional | 21.50 €/kg | 14.40 | 28.93 | 21 | 14 | 11 | B |
| `ey6c9e` | Roquefort | PRODUCT | kg | organic | 30.30 €/kg | 29.18 | 35.14 | 7 | 4 | 4 | D |
| `eyaozj` | Airelle | PRODUCT | kg | organic | 18.82 €/kg | 12.24 | 25.40 | 2 | 2 | 2 | D |
| `ezhrgx` | Munster | PRODUCT | kg | conventional | 16.64 €/kg | 14.85 | 25.98 | 27 | 13 | 14 | B |
| `f5fy8w` | Navet | CATEGORY | kg | conventional | 2.99 €/kg | 2.22 | 3.99 | 34 | — | 30 | B |
| `f5fy8w` | Navet | CATEGORY | kg | organic | 4.28 €/kg | 3.49 | 4.85 | 22 | — | 18 | B |
| `f7dxsh` | Andouillette (charcuterie) | PRODUCT | kg | conventional | 11.63 €/kg | 10.58 | 15.38 | 8 | 7 | 7 | D |
| `f7wbmo` | Rhubarbe | CATEGORY | kg | conventional | 6.40 €/kg | 6.40 | 6.40 | 2 | — | 2 | D |
| `fazth1` | huile de sésame | PRODUCT | l | conventional | 20.76 €/l | 14.64 | 27.96 | 23 | 12 | 17 | B |
| `fazth1` | huile de sésame | PRODUCT | l | organic | 15.60 €/l | 12.22 | 26.20 | 17 | 9 | 16 | C |
| `fetrpe` | Coriandre fraîche | CATEGORY | unit | conventional | 0.99 €/unit | 0.76 | 1.31 | 3 | — | 3 | D |
| `fetrpe` | Coriandre fraîche | CATEGORY | unit | organic | 1.95 €/unit | 1.92 | 2.06 | 4 | — | 4 | D |
| `fgawbx` | Moule (fruits de mer) | PRODUCT | kg | conventional | 9.67 €/kg | 5.53 | 12.48 | 6 | 6 | 5 | D |
| `fkftyb` | Origan | PRODUCT | kg | conventional | 139.13 €/kg | 54.98 | 170.58 | 24 | 12 | 18 | C |
| `fkftyb` | Origan | PRODUCT | kg | organic | 169.62 €/kg | 139.92 | 213.88 | 10 | 5 | 10 | C |
| `fmc1dm` | Piment en poudre | PRODUCT | kg | conventional | 51.38 €/kg | 10.97 | 69.03 | 10 | 4 | 13 | C |
| `fnnx13` | Bicarbonate de soude | PRODUCT | kg | conventional | 6.18 €/kg | 3.11 | 9.30 | 22 | 10 | 17 | B |
| `fnnx13` | Bicarbonate de soude | PRODUCT | kg | organic | 5.57 €/kg | 5.16 | 6.74 | 5 | 1 | 8 | D |
| `fqilxx` | Farine d'orge | PRODUCT | kg | organic | 4.63 €/kg | 4.35 | 4.91 | 2 | 1 | 2 | D |
| `fqoi4u` | Vinaigre de Xérès | PRODUCT | l | conventional | 5.32 €/l | 4.35 | 7.68 | 18 | 8 | 24 | C |
| `fsz13t` | Chocolat blanc | PRODUCT | kg | conventional | 14.10 €/kg | 11.81 | 25.96 | 29 | 10 | 13 | B |
| `fsz13t` | Chocolat blanc | PRODUCT | kg | organic | 26.10 €/kg | 20.64 | 28.34 | 4 | 1 | 4 | D |
| `ftj0mq` | Pulpe de tomate | PRODUCT | kg | conventional | 3.06 €/kg | 1.74 | 4.62 | 39 | 17 | 26 | B |
| `ftj0mq` | Pulpe de tomate | PRODUCT | kg | organic | 4.64 €/kg | 2.62 | 7.18 | 41 | 15 | 32 | B |
| `fuhtcw` | Amande | PRODUCT | kg | conventional | 20.96 €/kg | 13.92 | 30.36 | 145 | 74 | 62 | A |
| `fuhtcw` | Amande | PRODUCT | kg | organic | 25.60 €/kg | 21.48 | 32.43 | 23 | 12 | 15 | B |
| `g0lph5` | Miel | PRODUCT | kg | conventional | 16.71 €/kg | 9.33 | 24.26 | 306 | 177 | 83 | A |
| `g0lph5` | Miel | PRODUCT | kg | organic | 16.94 €/kg | 10.90 | 28.76 | 115 | 74 | 50 | A |
| `g56l9d` | Fécule de pomme de terre | PRODUCT | kg | conventional | 4.66 €/kg | 3.76 | 6.02 | 6 | 2 | 10 | D |
| `g56l9d` | Fécule de pomme de terre | PRODUCT | kg | organic | 7.34 €/kg | 7.34 | 7.66 | 3 | 2 | 2 | D |
| `g6ngse` | Haricots blancs en conserve | PRODUCT | kg | conventional | 2.25 €/kg | 1.80 | 4.06 | 55 | 21 | 31 | A |
| `g6ngse` | Haricots blancs en conserve | PRODUCT | kg | organic | 5.58 €/kg | 3.55 | 7.86 | 15 | 7 | 9 | C |
| `g7zmx1` | Pancetta (charcuterie) | PRODUCT | kg | conventional | 30.30 €/kg | 25.06 | 34.98 | 7 | 5 | 6 | D |
| `gfo28q` | Potimarron | CATEGORY | kg | conventional | 2.47 €/kg | 2.09 | 2.85 | 2 | — | 2 | D |
| `gfo28q` | Potimarron | CATEGORY | kg | organic | 2.87 €/kg | 2.71 | 3.52 | 10 | — | 8 | C |
| `gk7kod` | Cassonade | PRODUCT | kg | conventional | 3.36 €/kg | 2.63 | 4.40 | 31 | 11 | 19 | B |
| `gluv4i` | Semoule grosse (blé) | PRODUCT | kg | conventional | 2.92 €/kg | 1.54 | 4.19 | 125 | 55 | 53 | A |
| `gluv4i` | Semoule grosse (blé) | PRODUCT | kg | organic | 4.48 €/kg | 3.70 | 4.60 | 29 | 13 | 21 | B |
| `gnbf8z` | Viande hachée (boeuf) | PRODUCT | kg | conventional | 13.73 €/kg | 11.34 | 22.32 | 18 | 9 | 9 | C |
| `gnbf8z` | Viande hachée (boeuf) | PRODUCT | kg | organic | 21.26 €/kg | 17.94 | 24.57 | 2 | 1 | 2 | D |
| `go4nam` | Coing | CATEGORY | kg | conventional | 5.99 €/kg | 5.99 | 5.99 | 2 | — | 2 | D |
| `gpeob7` | Lait de soja | PRODUCT | l | conventional | 1.68 €/l | 1.26 | 1.93 | 15 | 3 | 16 | C |
| `gpeob7` | Lait de soja | PRODUCT | l | organic | 1.49 €/l | 0.88 | 2.12 | 63 | 21 | 66 | A |
| `gzi2ry` | Jus d'orange | PRODUCT | l | conventional | 2.68 €/l | 1.93 | 4.01 | 238 | 112 | 80 | A |
| `gzi2ry` | Jus d'orange | PRODUCT | l | organic | 3.09 €/l | 2.30 | 4.56 | 49 | 29 | 28 | B |
| `h138n7` | Sauce soja dark (foncé) | PRODUCT | l | conventional | 13.66 €/l | 6.97 | 18.80 | 152 | 66 | 65 | A |
| `h138n7` | Sauce soja dark (foncé) | PRODUCT | l | organic | 13.93 €/l | 5.98 | 18.68 | 27 | 13 | 14 | B |
| `h1levi` | Pate feuilletée | PRODUCT | kg | conventional | 6.00 €/kg | 3.43 | 8.45 | 67 | 41 | 29 | A |
| `h1levi` | Pate feuilletée | PRODUCT | kg | organic | 8.24 €/kg | 7.63 | 10.46 | 16 | 9 | 10 | C |
| `h32yhh` | Jambon de Bayonne (charcuterie) | PRODUCT | kg | conventional | 31.30 €/kg | 24.80 | 39.54 | 19 | 10 | 10 | C |
| `h3c8al` | huile d'olive | PRODUCT | l | conventional | 13.59 €/l | 9.16 | 19.84 | 259 | 109 | 98 | A |
| `h3c8al` | huile d'olive | PRODUCT | l | organic | 14.95 €/l | 10.22 | 21.58 | 165 | 79 | 76 | A |
| `h3g82r` | Sésame doré | PRODUCT | kg | conventional | 15.16 €/kg | 10.73 | 28.15 | 16 | 10 | 13 | C |
| `h3g82r` | Sésame doré | PRODUCT | kg | organic | 14.16 €/kg | 10.04 | 16.87 | 19 | 12 | 15 | C |
| `h4obe8` | Madère | PRODUCT | l | conventional | 9.51 €/l | 6.51 | 14.59 | 42 | 27 | 20 | B |
| `h58dek` | Chocolat praliné | PRODUCT | kg | conventional | 20.80 €/kg | 19.40 | 24.74 | 8 | 2 | 11 | D |
| `h6thsp` | Speculoos | PRODUCT | kg | conventional | 8.73 €/kg | 5.75 | 13.97 | 50 | 18 | 35 | A |
| `h6thsp` | Speculoos | PRODUCT | kg | organic | 20.56 €/kg | 18.74 | 21.65 | 3 | 2 | 3 | D |
| `he3u48` | Cumin moulu | PRODUCT | kg | conventional | 66.75 €/kg | 19.69 | 91.60 | 39 | 13 | 36 | C |
| `he3u48` | Cumin moulu | PRODUCT | kg | organic | 96.25 €/kg | 89.75 | 99.35 | 5 | 1 | 8 | D |
| `hgfa4e` | Persil frais | CATEGORY | unit | conventional | 1.10 €/unit | 0.99 | 1.69 | 9 | — | 9 | D |
| `hgfa4e` | Persil frais | CATEGORY | unit | organic | 1.99 €/unit | 1.73 | 2.71 | 5 | — | 5 | D |
| `hhdjkd` | Maïs | PRODUCT | kg | conventional | 2.79 €/kg | 2.14 | 4.11 | 19 | 10 | 11 | C |
| `hhkvfo` | haricots noir | PRODUCT | kg | conventional | 3.30 €/kg | 2.31 | 7.72 | 19 | 6 | 10 | C |
| `hhkvfo` | haricots noir | PRODUCT | kg | organic | 5.38 €/kg | 4.42 | 6.34 | 2 | 1 | 2 | D |
| `hk4zd0` | Petit salé (charcuterie) | PRODUCT | kg | conventional | 5.95 €/kg | 3.29 | 15.45 | 22 | 22 | 6 | B |
| `hlbwfd` | Yaourt de soja | PRODUCT | kg | conventional | 4.47 €/kg | 3.08 | 7.57 | 121 | 34 | 45 | A |
| `hlbwfd` | Yaourt de soja | PRODUCT | kg | organic | 7.17 €/kg | 3.58 | 8.42 | 54 | 20 | 14 | A |
| `hlx995` | Pâtes - langue d'oiseau | PRODUCT | kg | conventional | 2.76 €/kg | 1.50 | 5.40 | 1085 | 464 | 165 | A |
| `hlx995` | Pâtes - langue d'oiseau | PRODUCT | kg | organic | 3.86 €/kg | 2.18 | 6.40 | 220 | 120 | 78 | A |
| `hok8fa` | Jambonneau (charcuterie) | PRODUCT | kg | conventional | 11.98 €/kg | 10.87 | 17.05 | 11 | 5 | 7 | C |
| `hok8fa` | Jambonneau (charcuterie) | PRODUCT | kg | organic | 12.66 €/kg | 12.66 | 12.66 | 2 | 1 | 1 | D |
| `htp5ma` | Curcuma moulu | PRODUCT | kg | conventional | 39.33 €/kg | 17.95 | 53.11 | 43 | 16 | 36 | C |
| `htp5ma` | Curcuma moulu | PRODUCT | kg | organic | 56.86 €/kg | 45.53 | 82.80 | 16 | 7 | 11 | C |
| `hxqhsf` | Steak haché (boeuf) | PRODUCT | kg | conventional | 17.96 €/kg | 12.67 | 23.53 | 194 | 79 | 41 | A |
| `hxqhsf` | Steak haché (boeuf) | PRODUCT | kg | organic | 22.43 €/kg | 19.56 | 25.03 | 20 | 15 | 15 | B |
| `hyp3th` | Cornflakes (sans gluten) | PRODUCT | kg | conventional | 4.80 €/kg | 2.81 | 6.27 | 27 | 14 | 18 | B |
| `hyp3th` | Cornflakes (sans gluten) | PRODUCT | kg | organic | 7.78 €/kg | 7.11 | 9.48 | 8 | 6 | 7 | D |
| `hz46f4` | Chou chinois | CATEGORY | kg | conventional | 2.67 €/kg | 2.32 | 3.69 | 4 | — | 2 | D |
| `hz46f4` | Chou chinois | CATEGORY | kg | organic | 4.64 €/kg | 4.49 | 5.99 | 8 | — | 8 | D |
| `hzwesd` | Lait de riz | PRODUCT | l | conventional | 1.55 €/l | 1.10 | 1.61 | 3 | 2 | 3 | D |
| `hzwesd` | Lait de riz | PRODUCT | l | organic | 2.35 €/l | 1.70 | 3.42 | 101 | 41 | 49 | A |
| `i0x1yw` | Langue de boeuf (abats) | PRODUCT | kg | conventional | 19.60 €/kg | 12.99 | 22.83 | 13 | 8 | 9 | C |
| `i5hlq1` | Biscuit Petit Brun | PRODUCT | kg | conventional | 10.25 €/kg | 5.63 | 18.71 | 300 | 133 | 118 | A |
| `i5hlq1` | Biscuit Petit Brun | PRODUCT | kg | organic | 16.37 €/kg | 11.15 | 23.16 | 38 | 20 | 23 | B |
| `i6jlwm` | Pomme | CATEGORY | kg | conventional | 2.99 €/kg | 1.97 | 3.99 | 79 | — | 65 | A |
| `i6jlwm` | Pomme | CATEGORY | kg | organic | 3.25 €/kg | 1.99 | 3.98 | 51 | — | 34 | A |
| `i7dbn1` | Collier (blanquette) (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `i7psri` | Betterave cuite | PRODUCT | kg | conventional | 3.97 €/kg | 1.94 | 4.86 | 19 | 8 | 15 | C |
| `i7psri` | Betterave cuite | PRODUCT | kg | organic | 2.81 €/kg | 2.57 | 3.28 | 4 | 4 | 4 | D |
| `i8uddf` | Rosette (charcuterie) | PRODUCT | kg | conventional | 20.00 €/kg | 14.23 | 32.71 | 64 | 29 | 26 | A |
| `ibn1yk` | Viande hachée (porc) | PRODUCT | kg | conventional | 8.05 €/kg | 7.20 | 10.18 | 14 | 8 | 6 | C |
| `ibtbnq` | Tomate | CATEGORY | kg | conventional | 3.49 €/kg | 1.94 | 5.99 | 89 | — | 63 | A |
| `ibtbnq` | Tomate | CATEGORY | kg | organic | 4.95 €/kg | 3.12 | 6.99 | 32 | — | 23 | B |
| `ich6gs` | Jambon de dinde (charcuterie) | PRODUCT | kg | conventional | 14.53 €/kg | 11.59 | 18.28 | 42 | 23 | 13 | B |
| `ig2rla` | Poulet rôti (volaille et gibier) | PRODUCT | kg | conventional | 11.00 €/kg | 7.94 | 15.19 | 43 | 28 | 20 | B |
| `ihweq6` | Salade Iceberg | CATEGORY | unit | conventional | 1.29 €/unit | 1.02 | 1.89 | 34 | — | 23 | B |
| `ihweq6` | Salade Iceberg | CATEGORY | unit | organic | 1.60 €/unit | 1.49 | 1.78 | 16 | — | 11 | C |
| `ikdk3g` | Eau de fleur d'oranger | PRODUCT | l | conventional | 6.24 €/l | 2.90 | 10.19 | 24 | 9 | 18 | B |
| `ip42wi` | Côte échine (porc) | PRODUCT | kg | conventional | 6.15 €/kg | 3.82 | 9.56 | 13 | 12 | 5 | C |
| `ique18` | Paprika fumé | PRODUCT | kg | conventional | 45.75 €/kg | 12.25 | 86.23 | 36 | 15 | 30 | B |
| `ique18` | Paprika fumé | PRODUCT | kg | organic | 83.13 €/kg | 52.88 | 99.75 | 8 | 4 | 6 | D |
| `ir893w` | Champignons (conserve) | PRODUCT | kg | conventional | 5.75 €/kg | 3.11 | 10.22 | 200 | 80 | 48 | A |
| `ir893w` | Champignons (conserve) | PRODUCT | kg | organic | 11.26 €/kg | 6.40 | 12.29 | 19 | 7 | 10 | C |
| `iwdje3` | Haricots rouges cuits | PRODUCT | kg | conventional | 4.08 €/kg | 2.06 | 7.07 | 82 | 30 | 52 | B |
| `iwdje3` | Haricots rouges cuits | PRODUCT | kg | organic | 7.40 €/kg | 3.52 | 8.75 | 12 | 7 | 10 | C |
| `ix43bo` | Brocoli | CATEGORY | kg | conventional | 3.85 €/kg | 2.99 | 5.97 | 23 | — | 20 | B |
| `ix43bo` | Brocoli | CATEGORY | kg | organic | 5.95 €/kg | 4.44 | 6.99 | 19 | — | 16 | C |
| `izd01q` | Crème fraîche épaisse entière | PRODUCT | kg | conventional | 6.63 €/kg | 4.59 | 7.88 | 13 | 3 | 13 | C |
| `j18saz` | Noix (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `j1vp47` | Salade | CATEGORY | unit | conventional | 1.37 €/unit | 1.09 | 1.67 | 16 | — | 11 | C |
| `j1vp47` | Salade | CATEGORY | unit | organic | 1.65 €/unit | 1.43 | 1.67 | 7 | — | 6 | D |
| `j3mr9h` | Grenade | CATEGORY | unit | conventional | 1.89 €/unit | 0.99 | 2.90 | 8 | — | 8 | D |
| `j40pyf` | Ras el hanout | PRODUCT | kg | conventional | 59.46 €/kg | 13.50 | 76.64 | 26 | 11 | 17 | B |
| `j40pyf` | Ras el hanout | PRODUCT | kg | organic | 107.14 €/kg | 71.29 | 110.57 | 3 | 2 | 3 | D |
| `j6m21g` | Faux filet (boeuf) | PRODUCT | kg | conventional | 18.65 €/kg | 14.45 | 27.77 | 89 | 56 | 29 | A |
| `j6m21g` | Faux filet (boeuf) | PRODUCT | kg | organic | 20.38 €/kg | 19.22 | 25.45 | 7 | 3 | 5 | D |
| `j6ngb8` | Jambon blanc (charcuterie) | PRODUCT | kg | conventional | 17.64 €/kg | 11.19 | 26.14 | 352 | 176 | 89 | A |
| `j6ngb8` | Jambon blanc (charcuterie) | PRODUCT | kg | organic | 26.00 €/kg | 23.26 | 30.80 | 5 | 4 | 5 | D |
| `j6ze18` | Kiwi | CATEGORY | unit | conventional | 0.94 €/unit | 0.50 | 1.22 | 30 | — | 29 | B |
| `j6ze18` | Kiwi | CATEGORY | unit | organic | 0.79 €/unit | 0.65 | 1.03 | 5 | — | 5 | D |
| `j7as8d` | Cébette - Ciboule - Cive - Oignon vert | CATEGORY | unit | conventional | 2.09 €/unit | 1.37 | 2.81 | 2 | — | 2 | D |
| `j7as8d` | Cébette - Ciboule - Cive - Oignon vert | CATEGORY | unit | organic | 2.89 €/unit | 0.70 | 2.99 | 13 | — | 9 | C |
| `j84olg` | Feuille de laurier | PRODUCT | kg | conventional | 533.53 €/kg | 64.38 | 1102.50 | 6 | 3 | 5 | D |
| `j8bbik` | Asperge verte | CATEGORY | kg | conventional | 8.14 €/kg | 3.45 | 12.82 | 2 | — | 2 | D |
| `j8bbik` | Asperge verte | CATEGORY | kg | organic | 12.99 €/kg | 4.69 | 14.84 | 5 | — | 5 | D |
| `jf0jf7` | Confiture de fraises | PRODUCT | kg | conventional | 6.27 €/kg | 3.28 | 11.01 | 182 | 71 | 106 | A |
| `jf0jf7` | Confiture de fraises | PRODUCT | kg | organic | 9.27 €/kg | 5.53 | 13.10 | 54 | 28 | 46 | A |
| `jjrwlj` | Sauce soja | PRODUCT | l | conventional | 13.66 €/l | 6.97 | 18.80 | 152 | 66 | 65 | A |
| `jjrwlj` | Sauce soja | PRODUCT | l | organic | 13.93 €/l | 5.98 | 18.68 | 27 | 13 | 14 | B |
| `joq11n` | Noix de Saint-Jacques (fruits de mer) | PRODUCT | kg | conventional | 41.95 €/kg | 23.13 | 57.77 | 27 | 14 | 11 | B |
| `jrqk2q` | Chou vert | CATEGORY | unit | conventional | 3.99 €/unit | 3.19 | 3.99 | 3 | — | 3 | D |
| `jrqk2q` | Chou vert | CATEGORY | unit | organic | 2.89 €/unit | 2.13 | 3.07 | 4 | — | 4 | D |
| `jrxvb9` | Rillettes d'oie (charcuterie) | PRODUCT | kg | conventional | 17.91 €/kg | 16.79 | 22.41 | 5 | 3 | 4 | D |
| `judtle` | Vin Blanc | PRODUCT | l | conventional | 7.69 €/l | 3.73 | 16.82 | 42 | 31 | 26 | B |
| `judtle` | Vin Blanc | PRODUCT | l | organic | 9.60 €/l | 7.61 | 25.80 | 5 | 4 | 3 | D |
| `jyius1` | petit pois | PRODUCT | kg | conventional | 3.53 €/kg | 2.02 | 6.26 | 164 | 63 | 54 | A |
| `jyius1` | petit pois | PRODUCT | kg | organic | 5.60 €/kg | 3.90 | 7.53 | 25 | 12 | 16 | B |
| `k1dfh3` | Pâté de campagne (charcuterie) | PRODUCT | kg | conventional | 11.06 €/kg | 8.15 | 15.30 | 93 | 43 | 37 | A |
| `k1dfh3` | Pâté de campagne (charcuterie) | PRODUCT | kg | organic | 17.06 €/kg | 10.29 | 18.14 | 10 | 5 | 10 | C |
| `k2uthk` | Miso blanc | PRODUCT | kg | conventional | 26.00 €/kg | 18.64 | 30.12 | 9 | 4 | 11 | D |
| `k2uthk` | Miso blanc | PRODUCT | kg | organic | 22.56 €/kg | 20.30 | 29.44 | 8 | 7 | 5 | D |
| `k3bg0l` | Jus de poire | PRODUCT | l | conventional | 2.80 €/l | 2.29 | 3.14 | 5 | 3 | 4 | D |
| `k3hbhs` | Yaourt d'Amande | PRODUCT | kg | conventional | 5.02 €/kg | 3.39 | 8.42 | 185 | 59 | 50 | A |
| `k3hbhs` | Yaourt d'Amande | PRODUCT | kg | organic | 7.48 €/kg | 3.88 | 9.48 | 71 | 30 | 20 | A |
| `k6injl` | Vinaigre de riz | PRODUCT | l | conventional | 9.95 €/l | 6.96 | 12.25 | 10 | 7 | 5 | C |
| `k6zm70` | Crème florette | PRODUCT | l | conventional | 5.79 €/l | 4.41 | 6.68 | 30 | 9 | 11 | B |
| `k6zm70` | Crème florette | PRODUCT | l | organic | 10.10 €/l | 10.02 | 10.18 | 2 | 1 | 2 | D |
| `k8dala` | Pain rassis | PRODUCT | kg | conventional | 5.00 €/kg | 3.91 | 5.97 | 20 | 8 | 12 | B |
| `k8dala` | Pain rassis | PRODUCT | kg | organic | 6.20 €/kg | 4.98 | 9.87 | 20 | 12 | 14 | B |
| `kg0mr1` | Pain de mie | PRODUCT | kg | conventional | 3.48 €/kg | 2.16 | 5.96 | 514 | 181 | 120 | A |
| `kg0mr1` | Pain de mie | PRODUCT | kg | organic | 5.61 €/kg | 3.58 | 7.48 | 54 | 21 | 32 | A |
| `khdlkd` | Lentilles | PRODUCT | kg | conventional | 3.28 €/kg | 1.94 | 7.36 | 50 | 15 | 23 | A |
| `khdlkd` | Lentilles | PRODUCT | kg | organic | 8.34 €/kg | 5.38 | 9.18 | 8 | 6 | 8 | D |
| `km927d` | Graines de lin | PRODUCT | kg | conventional | 15.16 €/kg | 14.42 | 15.90 | 2 | 1 | 2 | D |
| `km927d` | Graines de lin | PRODUCT | kg | organic | 11.80 €/kg | 6.28 | 13.16 | 11 | 7 | 8 | C |
| `kmq1zb` | Beurre doux | PRODUCT | kg | conventional | 11.96 €/kg | 9.17 | 15.80 | 582 | 223 | 98 | A |
| `kmq1zb` | Beurre doux | PRODUCT | kg | organic | 13.36 €/kg | 11.93 | 16.84 | 104 | 51 | 38 | A |
| `kndzid` | Pruneau | PRODUCT | kg | conventional | 11.27 €/kg | 7.80 | 16.82 | 58 | 40 | 25 | A |
| `kndzid` | Pruneau | PRODUCT | kg | organic | 13.24 €/kg | 11.48 | 19.18 | 11 | 10 | 6 | C |
| `kp0srn` | corn flakes | PRODUCT | kg | conventional | 4.80 €/kg | 2.81 | 6.27 | 27 | 14 | 18 | B |
| `kp0srn` | corn flakes | PRODUCT | kg | organic | 7.78 €/kg | 7.11 | 9.48 | 8 | 6 | 7 | D |
| `kpwakb` | huile de chanvre | PRODUCT | l | organic | 48.28 €/l | 46.30 | 50.26 | 2 | 2 | 2 | D |
| `ks3ocl` | Beurre de cacahuètes (salé) | PRODUCT | kg | conventional | 10.03 €/kg | 7.69 | 15.01 | 204 | 68 | 147 | A |
| `ks3ocl` | Beurre de cacahuètes (salé) | PRODUCT | kg | organic | 16.26 €/kg | 11.56 | 19.95 | 151 | 52 | 82 | A |
| `kzomvp` | Sambal oelek | PRODUCT | l | conventional | 29.85 €/l | 25.77 | 33.93 | 2 | 1 | 2 | D |
| `l0yikk` | Laitue romaine | CATEGORY | unit | conventional | 1.29 €/unit | 1.02 | 1.89 | 34 | — | 23 | B |
| `l0yikk` | Laitue romaine | CATEGORY | unit | organic | 1.60 €/unit | 1.49 | 1.65 | 15 | — | 10 | C |
| `l1e82o` | Pavot | PRODUCT | kg | conventional | 23.64 €/kg | 14.98 | 29.54 | 5 | 4 | 5 | D |
| `l1e82o` | Pavot | PRODUCT | kg | organic | 17.00 €/kg | 14.42 | 33.22 | 5 | 3 | 5 | D |
| `l33ljf` | Nectar d'abricot | PRODUCT | l | conventional | 3.09 €/l | 2.53 | 3.64 | 14 | 13 | 11 | C |
| `l33ljf` | Nectar d'abricot | PRODUCT | l | organic | 2.79 €/l | 2.79 | 2.79 | 2 | 1 | 1 | D |
| `l3esgp` | Cumin (graines) | PRODUCT | kg | conventional | 66.97 €/kg | 40.27 | 77.42 | 8 | 4 | 6 | D |
| `l3esgp` | Cumin (graines) | PRODUCT | kg | organic | 75.50 €/kg | 74.75 | 78.53 | 4 | 2 | 3 | D |
| `l3fs10` | Poireau | CATEGORY | kg | conventional | 2.95 €/kg | 1.79 | 4.60 | 49 | — | 38 | B |
| `l3fs10` | Poireau | CATEGORY | kg | organic | 4.19 €/kg | 3.30 | 5.50 | 25 | — | 19 | B |
| `l5p1a5` | Concombre | CATEGORY | unit | conventional | 1.29 €/unit | 0.99 | 1.89 | 44 | — | 32 | B |
| `l5p1a5` | Concombre | CATEGORY | unit | organic | 1.95 €/unit | 1.49 | 2.29 | 34 | — | 22 | B |
| `l5w2jl` | Muscovado (sucre de canne complet) | PRODUCT | kg | conventional | 4.40 €/kg | 4.26 | 5.80 | 10 | 2 | 7 | C |
| `l5w2jl` | Muscovado (sucre de canne complet) | PRODUCT | kg | organic | 6.14 €/kg | 5.63 | 6.96 | 4 | 1 | 4 | D |
| `l5wy0o` | épaule (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `l8clfd` | creme | PRODUCT | l | conventional | 5.82 €/l | 4.25 | 7.84 | 89 | 33 | 31 | A |
| `l8clfd` | creme | PRODUCT | l | organic | 7.38 €/l | 6.71 | 8.94 | 16 | 9 | 14 | C |
| `l9h5zr` | Rôti (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `laq4wn` | Cheddar | PRODUCT | kg | conventional | 18.29 €/kg | 11.95 | 27.48 | 76 | 39 | 34 | A |
| `ldfjmr` | Jus de fruits | PRODUCT | l | conventional | 2.95 €/l | 1.79 | 4.29 | 271 | 133 | 68 | A |
| `ldfjmr` | Jus de fruits | PRODUCT | l | organic | 2.97 €/l | 1.89 | 4.52 | 48 | 31 | 29 | B |
| `lhdqvi` | Farine de châtaigne | PRODUCT | kg | organic | 17.31 €/kg | 13.04 | 22.08 | 9 | 5 | 7 | D |
| `lire4e` | Seiche (poisson) | PRODUCT | kg | conventional | 28.93 €/kg | 17.11 | 35.13 | 5 | 2 | 4 | D |
| `lk4tk0` | Crème Chantilly | PRODUCT | kg | conventional | 8.06 €/kg | 4.54 | 12.58 | 14 | 3 | 13 | C |
| `lkwgh4` | Merlu (poisson) | PRODUCT | kg | conventional | 14.72 €/kg | 13.37 | 18.95 | 16 | 10 | 12 | C |
| `lkwgh4` | Merlu (poisson) | PRODUCT | kg | organic | 8.95 €/kg | 8.75 | 9.78 | 3 | 1 | 3 | D |
| `lm7zqh` | Glucose | PRODUCT | kg | conventional | 9.25 €/kg | 2.40 | 19.48 | 4 | 3 | 4 | D |
| `lmav2h` | Foie gras (charcuterie) | PRODUCT | kg | conventional | 102.64 €/kg | 63.06 | 163.56 | 172 | 133 | 36 | A |
| `lmav2h` | Foie gras (charcuterie) | PRODUCT | kg | organic | 49.75 €/kg | 49.75 | 49.75 | 2 | 1 | 2 | D |
| `lny16c` | sucre blanc | PRODUCT | kg | conventional | 1.75 €/kg | 0.95 | 2.50 | 69 | 27 | 35 | A |
| `lu4rod` | Langue de veau (abats) | PRODUCT | kg | conventional | 19.57 €/kg | 13.00 | 22.83 | 14 | 9 | 10 | C |
| `ludsgj` | Clémentine | CATEGORY | kg | conventional | 3.75 €/kg | 2.00 | 5.09 | 39 | — | 26 | B |
| `ludsgj` | Clémentine | CATEGORY | kg | organic | 5.95 €/kg | 3.39 | 6.67 | 15 | — | 11 | C |
| `lwj6za` | Escalope de poulet (volaille et gibier) | PRODUCT | kg | conventional | 12.30 €/kg | 9.50 | 17.01 | 20 | 16 | 13 | B |
| `lz3awd` | Pesto Rosso végan | PRODUCT | kg | conventional | 12.85 €/kg | 8.89 | 19.68 | 101 | 35 | 70 | A |
| `lz3awd` | Pesto Rosso végan | PRODUCT | kg | organic | 20.31 €/kg | 12.04 | 23.29 | 19 | 9 | 14 | C |
| `m2z4tw` | Prune | CATEGORY | kg | conventional | 4.99 €/kg | 3.08 | 7.19 | 15 | — | 15 | C |
| `m2z4tw` | Prune | CATEGORY | kg | organic | 7.70 €/kg | 6.20 | 7.99 | 8 | — | 6 | D |
| `m5dxyo` | Feta | PRODUCT | kg | conventional | 15.56 €/kg | 11.33 | 21.45 | 45 | 21 | 30 | B |
| `m5dxyo` | Feta | PRODUCT | kg | organic | 20.83 €/kg | 16.34 | 24.96 | 18 | 11 | 13 | C |
| `m5zboz` | moutarde graine | PRODUCT | kg | conventional | 48.44 €/kg | 32.27 | 52.65 | 4 | 1 | 4 | D |
| `m8rseq` | Algue wakamé séchée | PRODUCT | kg | organic | 155.00 €/kg | 144.14 | 156.33 | 3 | 2 | 2 | D |
| `mck2wl` | Concentré de tomate | PRODUCT | kg | conventional | 6.80 €/kg | 3.28 | 10.99 | 73 | 30 | 31 | A |
| `mck2wl` | Concentré de tomate | PRODUCT | kg | organic | 8.36 €/kg | 7.19 | 8.87 | 8 | 4 | 8 | D |
| `mckmta` | Haricots verts | CATEGORY | kg | conventional | 4.79 €/kg | 2.51 | 10.69 | 16 | — | 13 | C |
| `mckmta` | Haricots verts | CATEGORY | kg | organic | 10.00 €/kg | 10.00 | 10.00 | 2 | — | 1 | D |
| `mdoij4` | Mangue | CATEGORY | unit | conventional | 2.27 €/unit | 1.31 | 2.98 | 22 | — | 18 | B |
| `mdoij4` | Mangue | CATEGORY | unit | organic | 2.04 €/unit | 1.31 | 2.91 | 12 | — | 11 | C |
| `mesg7t` | Nouilles de riz | PRODUCT | kg | conventional | 7.82 €/kg | 4.32 | 12.64 | 24 | 15 | 18 | B |
| `mfjyx5` | Saint-Paulin | PRODUCT | kg | conventional | 8.11 €/kg | 8.11 | 8.33 | 3 | 2 | 1 | D |
| `mhsals` | Fenouil | CATEGORY | kg | conventional | 3.99 €/kg | 2.89 | 4.99 | 21 | — | 21 | B |
| `mhsals` | Fenouil | CATEGORY | kg | organic | 4.95 €/kg | 3.99 | 6.17 | 19 | — | 16 | C |
| `mkttuh` | Tapioca perlée | PRODUCT | kg | conventional | 4.76 €/kg | 3.36 | 8.72 | 29 | 16 | 26 | B |
| `mkttuh` | Tapioca perlée | PRODUCT | kg | organic | 10.17 €/kg | 7.34 | 14.36 | 8 | 5 | 6 | D |
| `mltl42` | Semoule fine (blé) | PRODUCT | kg | conventional | 2.51 €/kg | 1.37 | 4.63 | 82 | 30 | 46 | A |
| `mltl42` | Semoule fine (blé) | PRODUCT | kg | organic | 4.50 €/kg | 3.63 | 4.99 | 5 | 3 | 4 | D |
| `mlukbi` | Chou blanc | CATEGORY | unit | conventional | 2.49 €/unit | 1.97 | 2.81 | 10 | — | 10 | C |
| `mlukbi` | Chou blanc | CATEGORY | unit | organic | 2.95 €/unit | 2.95 | 2.98 | 3 | — | 3 | D |
| `mmvfvp` | purée de noix de cajou | PRODUCT | kg | organic | 31.66 €/kg | 28.12 | 37.68 | 12 | 5 | 8 | C |
| `mo4efz` | Sésame | PRODUCT | kg | conventional | 13.56 €/kg | 10.43 | 23.33 | 14 | 9 | 11 | C |
| `mo4efz` | Sésame | PRODUCT | kg | organic | 14.16 €/kg | 10.04 | 16.87 | 19 | 12 | 15 | C |
| `mr7sd5` | Figues Sèches | PRODUCT | kg | conventional | 12.71 €/kg | 7.05 | 19.66 | 12 | 11 | 10 | C |
| `mr7sd5` | Figues Sèches | PRODUCT | kg | organic | 18.38 €/kg | 15.48 | 21.28 | 2 | 2 | 2 | D |
| `msyocm` | Muscade | PRODUCT | kg | conventional | 57.14 €/kg | 43.75 | 129.29 | 27 | 10 | 26 | B |
| `msyocm` | Muscade | PRODUCT | kg | organic | 95.43 €/kg | 74.67 | 121.43 | 5 | 4 | 5 | D |
| `mt0iyq` | Gigot (agneau) | PRODUCT | kg | conventional | 14.61 €/kg | 11.95 | 16.90 | 12 | 12 | 2 | C |
| `mt22ff` | Ciboulette | CATEGORY | unit | conventional | 1.27 €/unit | 1.25 | 1.30 | 2 | — | 2 | D |
| `mt22ff` | Ciboulette | CATEGORY | unit | organic | 1.92 €/unit | 1.90 | 1.94 | 2 | — | 2 | D |
| `mv18mg` | Bacon (charcuterie) | PRODUCT | kg | conventional | 16.20 €/kg | 9.40 | 21.67 | 68 | 26 | 31 | A |
| `mwavdx` | piment rouge frais | CATEGORY | kg | conventional | 10.49 €/kg | 3.65 | 21.06 | 8 | — | 8 | D |
| `mwrts8` | Mandarine | CATEGORY | kg | conventional | 3.79 €/kg | 2.99 | 4.79 | 23 | — | 15 | B |
| `mwrts8` | Mandarine | CATEGORY | kg | organic | 3.85 €/kg | 3.67 | 3.98 | 4 | — | 4 | D |
| `mxub21` | Beurre demi-sel | PRODUCT | kg | conventional | 11.96 €/kg | 9.56 | 15.30 | 272 | 107 | 68 | A |
| `mxub21` | Beurre demi-sel | PRODUCT | kg | organic | 13.16 €/kg | 12.10 | 16.88 | 41 | 21 | 20 | B |
| `mz93p4` | Agneau | PRODUCT | kg | conventional | 14.95 €/kg | 11.95 | 17.86 | 15 | 15 | 3 | C |
| `n1vs7d` | Pêche | CATEGORY | kg | conventional | 4.95 €/kg | 2.87 | 8.46 | 25 | — | 23 | B |
| `n1vs7d` | Pêche | CATEGORY | kg | organic | 7.97 €/kg | 6.58 | 8.99 | 12 | — | 12 | C |
| `n3rggt` | creme fouettee | PRODUCT | kg | conventional | 8.68 €/kg | 6.89 | 13.05 | 57 | 17 | 28 | A |
| `n818be` | vanille extrait concentré | PRODUCT | l | conventional | 64.50 €/l | 11.80 | 118.00 | 21 | 11 | 15 | B |
| `n818be` | vanille extrait concentré | PRODUCT | l | organic | 156.25 €/l | 39.54 | 281.25 | 3 | 3 | 3 | D |
| `n85gmi` | sucre de canne (blond) | PRODUCT | kg | conventional | 3.06 €/kg | 2.28 | 4.44 | 92 | 29 | 30 | A |
| `n85gmi` | sucre de canne (blond) | PRODUCT | kg | organic | 4.97 €/kg | 3.52 | 6.51 | 40 | 21 | 25 | B |
| `n8iflg` | Pastèque | CATEGORY | kg | conventional | 1.49 €/kg | 1.33 | 1.57 | 3 | — | 3 | D |
| `n8iflg` | Pastèque | CATEGORY | kg | organic | 2.90 €/kg | 1.99 | 3.38 | 7 | — | 7 | D |
| `n8zdhc` | Courge Butternut | CATEGORY | kg | conventional | 2.20 €/kg | 1.44 | 2.79 | 7 | — | 7 | D |
| `n8zdhc` | Courge Butternut | CATEGORY | kg | organic | 2.95 €/kg | 2.19 | 2.99 | 11 | — | 8 | C |
| `n99nt2` | Raisin | CATEGORY | kg | conventional | 4.99 €/kg | 2.97 | 8.99 | 30 | — | 29 | B |
| `n99nt2` | Raisin | CATEGORY | kg | organic | 9.98 €/kg | 5.47 | 10.90 | 6 | — | 6 | D |
| `ndu75n` | Patates douces | CATEGORY | kg | conventional | 2.97 €/kg | 2.30 | 4.94 | 32 | — | 30 | B |
| `ndu75n` | Patates douces | CATEGORY | kg | organic | 4.29 €/kg | 3.67 | 5.78 | 25 | — | 17 | B |
| `nev77b` | Orange confite | PRODUCT | kg | conventional | 23.60 €/kg | 14.81 | 34.18 | 29 | 13 | 22 | B |
| `nev77b` | Orange confite | PRODUCT | kg | organic | 21.38 €/kg | 16.64 | 22.86 | 4 | 3 | 4 | D |
| `nf05n7` | Coriandre en poudre | PRODUCT | kg | conventional | 51.56 €/kg | 14.50 | 81.64 | 21 | 8 | 27 | C |
| `nf05n7` | Coriandre en poudre | PRODUCT | kg | organic | 70.50 €/kg | 65.00 | 89.80 | 8 | 3 | 6 | D |
| `ngl32x` | Cabillaud (poisson) | PRODUCT | kg | conventional | 19.65 €/kg | 14.44 | 26.90 | 59 | 27 | 21 | A |
| `niic2i` | Crevette (fruits de mer) | PRODUCT | kg | conventional | 21.65 €/kg | 9.98 | 31.91 | 96 | 61 | 33 | A |
| `niic2i` | Crevette (fruits de mer) | PRODUCT | kg | organic | 25.33 €/kg | 21.49 | 32.64 | 5 | 5 | 4 | D |
| `nj4357` | Rôti cuit (porc) | PRODUCT | kg | conventional | 17.30 €/kg | 13.22 | 22.39 | 30 | 17 | 13 | B |
| `nj4357` | Rôti cuit (porc) | PRODUCT | kg | organic | 17.13 €/kg | 15.38 | 20.36 | 3 | 2 | 2 | D |
| `njgchn` | Sucre complet | PRODUCT | kg | conventional | 3.36 €/kg | 2.28 | 4.71 | 59 | 22 | 28 | B |
| `njgchn` | Sucre complet | PRODUCT | kg | organic | 5.44 €/kg | 2.90 | 6.40 | 18 | 7 | 15 | C |
| `nl2s2n` | Chou rouge | CATEGORY | unit | conventional | 2.45 €/unit | 1.99 | 3.29 | 14 | — | 13 | C |
| `nl2s2n` | Chou rouge | CATEGORY | unit | organic | 2.99 €/unit | 2.95 | 3.51 | 9 | — | 7 | D |
| `nlcs1b` | Entrecôte (boeuf) | PRODUCT | kg | conventional | 17.91 €/kg | 12.97 | 27.75 | 97 | 60 | 29 | A |
| `nlcs1b` | Entrecôte (boeuf) | PRODUCT | kg | organic | 20.38 €/kg | 19.22 | 25.45 | 7 | 3 | 5 | D |
| `nml8fs` | Chou-fleur | CATEGORY | unit | conventional | 2.99 €/unit | 2.05 | 4.84 | 24 | — | 20 | B |
| `nml8fs` | Chou-fleur | CATEGORY | unit | organic | 2.95 €/unit | 2.39 | 4.85 | 18 | — | 15 | C |
| `nnkg8f` | Aneth aromatique | PRODUCT | kg | conventional | 130.00 €/kg | 117.47 | 185.59 | 13 | 6 | 16 | C |
| `np0cbk` | Jambon cru (charcuterie) | PRODUCT | kg | conventional | 29.80 €/kg | 16.60 | 40.10 | 148 | 75 | 38 | A |
| `ntv7i3` | Noix de coco | CATEGORY | unit | conventional | 1.69 €/unit | 0.99 | 1.99 | 11 | — | 11 | C |
| `ntv7i3` | Noix de coco | CATEGORY | unit | organic | 4.40 €/unit | 2.07 | 4.47 | 3 | — | 3 | D |
| `nvzduo` | Crème liquide | PRODUCT | l | conventional | 5.82 €/l | 4.25 | 7.84 | 89 | 33 | 31 | A |
| `nvzduo` | Crème liquide | PRODUCT | l | organic | 7.38 €/l | 6.71 | 8.94 | 16 | 9 | 14 | C |
| `nxk1ar` | Farine de millet | PRODUCT | kg | organic | 6.11 €/kg | 5.96 | 6.26 | 2 | 1 | 2 | D |
| `nz839c` | Gingembre bio | CATEGORY | kg | conventional | 6.50 €/kg | 4.64 | 9.99 | 34 | — | 28 | B |
| `nz839c` | Gingembre bio | CATEGORY | kg | organic | 9.97 €/kg | 7.70 | 12.85 | 22 | — | 17 | B |
| `nz97kr` | boudoir | PRODUCT | kg | conventional | 9.77 €/kg | 7.94 | 17.12 | 41 | 21 | 20 | B |
| `nz97kr` | boudoir | PRODUCT | kg | organic | 12.10 €/kg | 11.08 | 19.88 | 4 | 3 | 3 | D |
| `o142ng` | tomate concassée | PRODUCT | kg | conventional | 3.06 €/kg | 1.74 | 4.62 | 39 | 17 | 26 | B |
| `o142ng` | tomate concassée | PRODUCT | kg | organic | 4.64 €/kg | 2.62 | 7.18 | 41 | 15 | 32 | B |
| `o2eixm` | Côte (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `o627mw` | Farine de pois chiche | PRODUCT | kg | organic | 7.98 €/kg | 5.74 | 10.48 | 11 | 6 | 7 | C |
| `o6snoi` | Pot au feu (boeuf) | PRODUCT | kg | conventional | 13.95 €/kg | 13.15 | 14.75 | 2 | 2 | 1 | D |
| `oa85mx` | Courge | CATEGORY | kg | conventional | 2.44 €/kg | 1.99 | 3.95 | 7 | — | 5 | D |
| `oa85mx` | Courge | CATEGORY | kg | organic | 3.69 €/kg | 2.68 | 4.21 | 15 | — | 12 | C |
| `ob3net` | Reblochon | PRODUCT | kg | conventional | 16.58 €/kg | 14.16 | 21.90 | 33 | 17 | 18 | B |
| `oe4cqe` | Bifteck (boeuf) | PRODUCT | kg | conventional | 27.12 €/kg | 21.54 | 30.81 | 4 | 2 | 4 | D |
| `ogtomg` | Lentilles vertes | PRODUCT | kg | conventional | 3.35 €/kg | 2.77 | 6.59 | 32 | 9 | 20 | B |
| `ogtomg` | Lentilles vertes | PRODUCT | kg | organic | 8.34 €/kg | 6.42 | 9.24 | 6 | 4 | 6 | D |
| `omf24t` | Boulgour | PRODUCT | kg | conventional | 5.12 €/kg | 3.79 | 6.08 | 15 | 8 | 14 | C |
| `omf24t` | Boulgour | PRODUCT | kg | organic | 4.97 €/kg | 3.67 | 7.93 | 34 | 14 | 25 | B |
| `on84nb` | Melon | CATEGORY | unit | conventional | 3.00 €/unit | 1.53 | 4.80 | 12 | — | 12 | C |
| `onfvly` | Fromage à raclette | PRODUCT | kg | conventional | 14.16 €/kg | 9.24 | 18.24 | 144 | 65 | 20 | A |
| `onfvly` | Fromage à raclette | PRODUCT | kg | organic | 14.96 €/kg | 14.96 | 20.97 | 3 | 2 | 2 | D |
| `opblzb` | Riz basmati | PRODUCT | kg | conventional | 4.38 €/kg | 2.69 | 6.09 | 104 | 51 | 44 | A |
| `opblzb` | Riz basmati | PRODUCT | kg | organic | 5.60 €/kg | 3.11 | 8.49 | 66 | 37 | 33 | A |
| `oskdzx` | Gingembre confit | PRODUCT | kg | conventional | 14.96 €/kg | 10.93 | 23.07 | 6 | 4 | 5 | D |
| `oskdzx` | Gingembre confit | PRODUCT | kg | organic | 20.00 €/kg | 16.32 | 22.84 | 5 | 4 | 5 | D |
| `ovewgk` | Flocons d'avoine | PRODUCT | kg | conventional | 2.40 €/kg | 1.69 | 4.27 | 26 | 10 | 22 | C |
| `ovewgk` | Flocons d'avoine | PRODUCT | kg | organic | 3.99 €/kg | 2.98 | 6.30 | 70 | 34 | 48 | A |
| `owsv5m` | échalote | CATEGORY | kg | conventional | 6.50 €/kg | 3.40 | 7.99 | 19 | — | 18 | C |
| `owsv5m` | échalote | CATEGORY | kg | organic | 5.95 €/kg | 4.27 | 9.99 | 25 | — | 20 | B |
| `oxiae3` | Sriracha | PRODUCT | l | conventional | 11.94 €/l | 7.43 | 17.44 | 19 | 10 | 22 | C |
| `oyfglz` | Genévrier | PRODUCT | kg | conventional | 63.33 €/kg | 62.20 | 95.36 | 5 | 2 | 5 | D |
| `oyfglz` | Genévrier | PRODUCT | kg | organic | 119.60 €/kg | 116.72 | 127.92 | 3 | 1 | 3 | D |
| `oygozr` | Farine de riz | PRODUCT | kg | organic | 7.45 €/kg | 5.29 | 11.81 | 18 | 10 | 13 | C |
| `oyjc63` | Nouilles de riz Phö | PRODUCT | kg | conventional | 7.82 €/kg | 4.32 | 12.64 | 24 | 15 | 18 | B |
| `p1kujv` | Persil sec | PRODUCT | kg | conventional | 106.82 €/kg | 22.34 | 198.89 | 40 | 18 | 27 | B |
| `p1kujv` | Persil sec | PRODUCT | kg | organic | 138.57 €/kg | 35.48 | 152.86 | 5 | 3 | 5 | D |
| `p1unld` | Rillettes de thon | PRODUCT | kg | conventional | 16.68 €/kg | 13.36 | 23.06 | 112 | 46 | 42 | A |
| `p1unld` | Rillettes de thon | PRODUCT | kg | organic | 34.44 €/kg | 28.88 | 36.08 | 7 | 3 | 8 | D |
| `p54w0z` | graines de citrouille | PRODUCT | kg | conventional | 9.54 €/kg | 9.54 | 25.91 | 3 | 2 | 2 | D |
| `p54w0z` | graines de citrouille | PRODUCT | kg | organic | 21.58 €/kg | 12.41 | 27.87 | 17 | 10 | 13 | C |
| `pbo6jk` | Mirabelle | CATEGORY | kg | conventional | 4.99 €/kg | 3.08 | 7.19 | 15 | — | 15 | C |
| `pbo6jk` | Mirabelle | CATEGORY | kg | organic | 7.70 €/kg | 6.20 | 7.99 | 8 | — | 6 | D |
| `pbydyr` | Chunks (protéine de soja) | PRODUCT | kg | conventional | 12.93 €/kg | 9.80 | 13.25 | 4 | 3 | 1 | D |
| `pbydyr` | Chunks (protéine de soja) | PRODUCT | kg | organic | 14.03 €/kg | 10.88 | 18.02 | 10 | 7 | 5 | C |
| `pdrpau` | Cacahuètes grilléées | PRODUCT | kg | conventional | 6.13 €/kg | 3.42 | 8.98 | 176 | 74 | 47 | A |
| `pdrpau` | Cacahuètes grilléées | PRODUCT | kg | organic | 10.20 €/kg | 8.35 | 12.18 | 4 | 3 | 3 | D |
| `pgb7lh` | Limande (poisson) | PRODUCT | kg | conventional | 17.12 €/kg | 11.98 | 22.97 | 8 | 5 | 4 | D |
| `phv1to` | Sucre glace | PRODUCT | kg | conventional | 3.56 €/kg | 2.65 | 4.06 | 21 | 8 | 15 | B |
| `pr1fiu` | Parmesan | PRODUCT | kg | conventional | 28.16 €/kg | 18.45 | 34.00 | 54 | 27 | 21 | A |
| `pr1fiu` | Parmesan | PRODUCT | kg | organic | 37.21 €/kg | 34.80 | 40.22 | 8 | 6 | 6 | D |
| `pss0bn` | chicorée soluble | PRODUCT | kg | conventional | 17.85 €/kg | 7.02 | 31.48 | 15 | 9 | 13 | C |
| `pss0bn` | chicorée soluble | PRODUCT | kg | organic | 48.00 €/kg | 39.87 | 54.50 | 25 | 10 | 13 | B |
| `psu3gg` | Chapelure | PRODUCT | kg | conventional | 3.60 €/kg | 2.37 | 12.96 | 24 | 15 | 15 | C |
| `psu3gg` | Chapelure | PRODUCT | kg | organic | 10.72 €/kg | 7.39 | 14.06 | 2 | 2 | 2 | D |
| `pvc3gi` | lait (chèvres) | PRODUCT | l | conventional | 2.67 €/l | 1.95 | 3.26 | 15 | 5 | 15 | C |
| `pvc3gi` | lait (chèvres) | PRODUCT | l | organic | 4.13 €/l | 3.55 | 4.71 | 2 | 1 | 2 | D |
| `pvia1r` | Gruyère | PRODUCT | kg | conventional | 15.80 €/kg | 15.60 | 16.36 | 8 | 3 | 4 | D |
| `pxtrie` | Jus de fraise | PRODUCT | l | conventional | 5.92 €/l | 3.99 | 6.30 | 6 | 2 | 6 | D |
| `q28bck` | Oignon en poudre | PRODUCT | kg | conventional | 32.83 €/kg | 28.33 | 40.14 | 6 | 2 | 6 | D |
| `q33x0k` | Confiture de chataigne (sans sucre) | PRODUCT | kg | conventional | 8.20 €/kg | 4.84 | 14.74 | 121 | 46 | 73 | A |
| `q33x0k` | Confiture de chataigne (sans sucre) | PRODUCT | kg | organic | 15.48 €/kg | 10.59 | 22.54 | 34 | 17 | 27 | B |
| `q3efpw` | Salami (charcuterie) | PRODUCT | kg | conventional | 27.17 €/kg | 9.88 | 33.31 | 18 | 11 | 11 | C |
| `q6h1hp` | Cuisse de dinde (volaille et gibier) | PRODUCT | kg | conventional | 5.39 €/kg | 5.06 | 5.71 | 10 | 10 | 1 | C |
| `q6t705` | Ricotta | PRODUCT | kg | conventional | 7.52 €/kg | 5.46 | 11.22 | 33 | 12 | 15 | B |
| `q6t705` | Ricotta | PRODUCT | kg | organic | 10.20 €/kg | 8.59 | 11.82 | 5 | 3 | 4 | D |
| `q7adw3` | Pistache émmondée | PRODUCT | kg | conventional | 16.91 €/kg | 13.97 | 22.26 | 28 | 12 | 15 | B |
| `q7adw3` | Pistache émmondée | PRODUCT | kg | organic | 33.52 €/kg | 33.39 | 33.90 | 3 | 1 | 3 | D |
| `q890ia` | Côtelette (agneau) | PRODUCT | kg | conventional | 14.95 €/kg | 11.95 | 17.86 | 15 | 15 | 3 | C |
| `q936bv` | Levure boulangère | PRODUCT | kg | conventional | 28.33 €/kg | 15.91 | 45.60 | 43 | 18 | 31 | B |
| `q936bv` | Levure boulangère | PRODUCT | kg | organic | 35.04 €/kg | 20.50 | 90.67 | 10 | 7 | 5 | C |
| `qemlqs` | Vinaigre balsamique | PRODUCT | l | conventional | 7.70 €/l | 3.89 | 15.34 | 93 | 36 | 45 | A |
| `qemlqs` | Vinaigre balsamique | PRODUCT | l | organic | 9.54 €/l | 4.18 | 13.75 | 35 | 15 | 28 | B |
| `qiji6w` | Yaourt Végétal | PRODUCT | kg | conventional | 5.02 €/kg | 3.39 | 8.42 | 185 | 59 | 50 | A |
| `qiji6w` | Yaourt Végétal | PRODUCT | kg | organic | 7.48 €/kg | 3.88 | 9.48 | 71 | 30 | 20 | A |
| `qikzlk` | Gouda | PRODUCT | kg | conventional | 11.25 €/kg | 9.33 | 18.25 | 47 | 23 | 22 | B |
| `qqc6u0` | Pistaches | PRODUCT | kg | conventional | 20.72 €/kg | 13.97 | 29.15 | 97 | 42 | 41 | A |
| `qqc6u0` | Pistaches | PRODUCT | kg | organic | 27.40 €/kg | 25.90 | 33.50 | 12 | 4 | 7 | C |
| `qr5k9j` | Magret de canard fumé (charcuterie) | PRODUCT | kg | conventional | 54.27 €/kg | 44.54 | 64.00 | 2 | 2 | 2 | D |
| `r6792n` | Cacao | PRODUCT | kg | conventional | 10.92 €/kg | 7.67 | 17.68 | 34 | 13 | 22 | C |
| `r6792n` | Cacao | PRODUCT | kg | organic | 20.08 €/kg | 12.82 | 30.55 | 15 | 8 | 12 | C |
| `r6q0pt` | Jus de pomme | PRODUCT | l | conventional | 2.44 €/l | 1.15 | 3.54 | 142 | 76 | 67 | A |
| `r6q0pt` | Jus de pomme | PRODUCT | l | organic | 2.77 €/l | 1.69 | 3.69 | 73 | 43 | 44 | A |
| `r7zz4s` | Fêves | PRODUCT | kg | conventional | 4.22 €/kg | 3.64 | 4.80 | 2 | 2 | 2 | D |
| `rcbo9g` | Lieu (poisson) | PRODUCT | kg | conventional | 8.95 €/kg | 5.98 | 13.75 | 70 | 25 | 15 | A |
| `rdw6xn` | Jus de citron vert | PRODUCT | l | conventional | 8.84 €/l | 4.65 | 10.95 | 11 | 6 | 10 | C |
| `rdw6xn` | Jus de citron vert | PRODUCT | l | organic | 9.56 €/l | 8.80 | 10.20 | 7 | 3 | 8 | D |
| `rfa985` | huile de noix | PRODUCT | l | conventional | 13.18 €/l | 9.64 | 32.63 | 35 | 14 | 24 | B |
| `rfa985` | huile de noix | PRODUCT | l | organic | 33.77 €/l | 28.87 | 36.95 | 4 | 4 | 4 | D |
| `rgt7s4` | Poivre noir moulu | PRODUCT | kg | conventional | 51.71 €/kg | 22.21 | 96.34 | 32 | 14 | 20 | C |
| `rgt7s4` | Poivre noir moulu | PRODUCT | kg | organic | 65.43 €/kg | 52.37 | 79.14 | 8 | 4 | 7 | D |
| `rjm0v6` | jus de goyage | PRODUCT | l | conventional | 3.04 €/l | 1.97 | 3.45 | 18 | 11 | 17 | C |
| `rk54ar` | Clou de girofle | PRODUCT | kg | conventional | 93.17 €/kg | 59.65 | 133.68 | 32 | 9 | 32 | B |
| `rk54ar` | Clou de girofle | PRODUCT | kg | organic | 123.33 €/kg | 114.00 | 133.00 | 5 | 1 | 5 | D |
| `rl1e9p` | Poivron (vert) | CATEGORY | kg | conventional | 4.25 €/kg | 2.99 | 5.99 | 21 | — | 19 | B |
| `rl1e9p` | Poivron (vert) | CATEGORY | kg | organic | 5.70 €/kg | 4.94 | 6.09 | 10 | — | 8 | C |
| `rmgr7l` | Poudre d'amandes | PRODUCT | kg | conventional | 23.72 €/kg | 12.81 | 32.78 | 32 | 19 | 26 | C |
| `rmgr7l` | Poudre d'amandes | PRODUCT | kg | organic | 29.90 €/kg | 24.54 | 36.53 | 9 | 7 | 9 | D |
| `rn44lx` | Cranberries séchées | PRODUCT | kg | conventional | 17.95 €/kg | 14.28 | 21.95 | 6 | 4 | 5 | D |
| `rniow3` | Poivron long vert (corne de boeuf) | CATEGORY | kg | conventional | 4.25 €/kg | 2.99 | 5.99 | 21 | — | 19 | B |
| `rniow3` | Poivron long vert (corne de boeuf) | CATEGORY | kg | organic | 5.70 €/kg | 4.94 | 6.09 | 10 | — | 8 | C |
| `rqmasf` | Fruits rouges | PRODUCT | kg | conventional | 9.98 €/kg | 4.66 | 19.28 | 85 | 45 | 51 | A |
| `rqmasf` | Fruits rouges | PRODUCT | kg | organic | 10.60 €/kg | 8.21 | 17.32 | 7 | 6 | 5 | D |
| `rtavky` | Oignon | CATEGORY | kg | conventional | 2.86 €/kg | 1.20 | 3.97 | 26 | — | 23 | B |
| `rtavky` | Oignon | CATEGORY | kg | organic | 3.10 €/kg | 2.38 | 4.98 | 22 | — | 14 | B |
| `ruvnjp` | Vin Rouge | PRODUCT | l | conventional | 8.35 €/l | 4.17 | 14.51 | 42 | 34 | 21 | B |
| `ruvnjp` | Vin Rouge | PRODUCT | l | organic | 10.50 €/l | 8.77 | 28.58 | 12 | 9 | 6 | C |
| `rv1rfv` | Gochujang | PRODUCT | kg | conventional | 17.06 €/kg | 16.85 | 17.27 | 2 | 1 | 1 | D |
| `ryxwf0` | Marron | CATEGORY | kg | conventional | 8.45 €/kg | 4.69 | 9.29 | 8 | — | 8 | D |
| `ryxwf0` | Marron | CATEGORY | kg | organic | 11.99 €/kg | 10.08 | 12.79 | 3 | — | 3 | D |
| `s0hv5y` | Boulgour fin | PRODUCT | kg | conventional | 5.12 €/kg | 3.79 | 6.08 | 15 | 8 | 14 | C |
| `s0hv5y` | Boulgour fin | PRODUCT | kg | organic | 4.97 €/kg | 3.67 | 7.93 | 34 | 14 | 25 | B |
| `s0sjb1` | Crème de riz | PRODUCT | l | organic | 6.13 €/l | 4.95 | 9.00 | 21 | 8 | 16 | B |
| `s2mgp0` | Polenta (semoule de maïs) | PRODUCT | kg | conventional | 3.00 €/kg | 2.37 | 4.14 | 33 | 12 | 19 | B |
| `s2mgp0` | Polenta (semoule de maïs) | PRODUCT | kg | organic | 4.56 €/kg | 3.70 | 5.44 | 13 | 6 | 12 | C |
| `s4vjqq` | Protéines de soja (grosses) | PRODUCT | kg | conventional | 12.93 €/kg | 9.80 | 13.25 | 4 | 3 | 1 | D |
| `s4vjqq` | Protéines de soja (grosses) | PRODUCT | kg | organic | 14.03 €/kg | 10.88 | 18.02 | 10 | 7 | 5 | C |
| `s60hol` | Tomate séchée | PRODUCT | kg | conventional | 15.21 €/kg | 9.14 | 31.39 | 51 | 29 | 36 | A |
| `s60hol` | Tomate séchée | PRODUCT | kg | organic | 29.95 €/kg | 19.37 | 39.93 | 25 | 11 | 13 | B |
| `s80bet` | Soda au Gingembre - Ginger Beer | PRODUCT | l | conventional | 2.14 €/l | 1.60 | 7.70 | 12 | 7 | 10 | C |
| `s80bet` | Soda au Gingembre - Ginger Beer | PRODUCT | l | organic | 6.78 €/l | 5.36 | 9.08 | 25 | 13 | 14 | B |
| `s8j4ff` | Basilic | CATEGORY | unit | organic | 1.95 €/unit | 1.91 | 1.99 | 3 | — | 3 | D |
| `s8kuh9` | Framboise | PRODUCT | kg | conventional | 16.76 €/kg | 5.30 | 30.32 | 32 | 15 | 26 | B |
| `s8kuh9` | Framboise | PRODUCT | kg | organic | 13.83 €/kg | 10.71 | 16.28 | 3 | 2 | 3 | D |
| `sapd2n` | Citrouille | CATEGORY | kg | conventional | 2.44 €/kg | 1.99 | 3.95 | 7 | — | 5 | D |
| `sapd2n` | Citrouille | CATEGORY | kg | organic | 3.69 €/kg | 2.68 | 4.21 | 15 | — | 12 | C |
| `sb5cr6` | Viande hachée (veau) | PRODUCT | kg | conventional | 13.20 €/kg | 9.80 | 18.72 | 18 | 9 | 14 | C |
| `sfcy1d` | Pâte de poivron | PRODUCT | kg | organic | 20.29 €/kg | 19.01 | 21.36 | 4 | 1 | 3 | D |
| `sg5bm9` | Guacamole | PRODUCT | kg | conventional | 14.10 €/kg | 5.97 | 21.43 | 67 | 26 | 43 | A |
| `sg5bm9` | Guacamole | PRODUCT | kg | organic | 9.98 €/kg | 9.98 | 21.40 | 3 | 2 | 3 | D |
| `sip7kr` | Côte (agneau) | PRODUCT | kg | conventional | 14.95 €/kg | 11.95 | 17.86 | 15 | 15 | 3 | C |
| `sk1gbb` | Cannelle | PRODUCT | kg | conventional | 42.16 €/kg | 22.56 | 85.78 | 44 | 19 | 33 | C |
| `sk1gbb` | Cannelle | PRODUCT | kg | organic | 85.91 €/kg | 66.67 | 92.93 | 10 | 4 | 9 | C |
| `smh61n` | Piment oiseau frais  | CATEGORY | kg | conventional | 10.49 €/kg | 3.65 | 21.06 | 8 | — | 8 | D |
| `sq90lv` | Poudre de graine de lin | PRODUCT | kg | conventional | 15.16 €/kg | 14.42 | 15.90 | 2 | 1 | 2 | D |
| `sq90lv` | Poudre de graine de lin | PRODUCT | kg | organic | 11.80 €/kg | 6.28 | 13.16 | 11 | 7 | 8 | C |
| `staxxt` | Quinoa | PRODUCT | kg | conventional | 6.60 €/kg | 5.12 | 9.74 | 29 | 15 | 22 | B |
| `staxxt` | Quinoa | PRODUCT | kg | organic | 9.68 €/kg | 6.62 | 13.56 | 33 | 20 | 23 | B |
| `swnonq` | Livarot | PRODUCT | kg | conventional | 17.32 €/kg | 11.58 | 27.25 | 74 | 39 | 31 | A |
| `szk5sw` | Purée de cacahuète | PRODUCT | kg | conventional | 10.00 €/kg | 7.69 | 14.94 | 203 | 67 | 146 | A |
| `szk5sw` | Purée de cacahuète | PRODUCT | kg | organic | 15.93 €/kg | 11.48 | 19.22 | 146 | 50 | 81 | A |
| `t2e14k` | Citronnelle (bâton) | PRODUCT | kg | conventional | 162.56 €/kg | 80.14 | 261.33 | 8 | 2 | 7 | D |
| `t34cw9` | Langouste (fruits de mer) | PRODUCT | kg | conventional | 62.46 €/kg | 51.40 | 79.62 | 4 | 3 | 2 | D |
| `t3szad` | Anis vert en poudre | PRODUCT | kg | conventional | 48.33 €/kg | 30.32 | 83.60 | 12 | 3 | 11 | C |
| `t5cuz3` | Sweet Chili Sauce | PRODUCT | l | conventional | 15.86 €/l | 11.77 | 19.49 | 9 | 3 | 7 | D |
| `t74e8y` | Abricot sec | PRODUCT | kg | conventional | 15.40 €/kg | 11.31 | 19.46 | 15 | 10 | 13 | C |
| `t74e8y` | Abricot sec | PRODUCT | kg | organic | 22.45 €/kg | 16.42 | 32.81 | 5 | 4 | 5 | D |
| `ta6o8n` | Fourme d'Ambert | PRODUCT | kg | conventional | 15.95 €/kg | 9.30 | 20.92 | 57 | 34 | 30 | A |
| `tgj6gy` | Tête d'ail | CATEGORY | kg | conventional | 12.24 €/kg | 6.89 | 16.31 | 20 | — | 19 | B |
| `tgj6gy` | Tête d'ail | CATEGORY | kg | organic | 13.90 €/kg | 9.99 | 19.75 | 23 | — | 17 | B |
| `titfjt` | Hampe grillée (boeuf) | PRODUCT | kg | conventional | 30.34 €/kg | 26.68 | 36.76 | 5 | 3 | 3 | D |
| `tjrhvg` | Fleur de sel | PRODUCT | kg | conventional | 8.96 €/kg | 1.39 | 34.36 | 181 | 72 | 50 | A |
| `tjrhvg` | Fleur de sel | PRODUCT | kg | organic | 14.56 €/kg | 2.95 | 30.00 | 35 | 17 | 20 | B |
| `tkuufn` | Jus de raisin | PRODUCT | l | conventional | 2.38 €/l | 1.62 | 3.62 | 25 | 12 | 17 | B |
| `tkuufn` | Jus de raisin | PRODUCT | l | organic | 2.89 €/l | 2.61 | 4.40 | 11 | 8 | 10 | C |
| `tlytgh` | Cranberries | PRODUCT | kg | conventional | 15.97 €/kg | 14.97 | 19.17 | 3 | 2 | 3 | D |
| `tmk6ya` | Bouillon de légume (sans gluten) | PRODUCT | kg | conventional | 15.50 €/kg | 7.17 | 23.14 | 53 | 16 | 38 | A |
| `tmk6ya` | Bouillon de légume (sans gluten) | PRODUCT | kg | organic | 27.89 €/kg | 19.61 | 36.82 | 50 | 22 | 30 | A |
| `tnbcf6` | Potiron | CATEGORY | kg | conventional | 2.44 €/kg | 1.99 | 3.95 | 7 | — | 5 | D |
| `tnbcf6` | Potiron | CATEGORY | kg | organic | 3.69 €/kg | 2.68 | 4.21 | 15 | — | 12 | C |
| `tnlr3b` | Homard (fruits de mer) | PRODUCT | kg | conventional | 51.40 €/kg | 38.08 | 78.75 | 5 | 4 | 3 | D |
| `tobtbt` | Citron non traité | CATEGORY | kg | conventional | 3.99 €/kg | 2.49 | 5.80 | 33 | — | 32 | B |
| `tobtbt` | Citron non traité | CATEGORY | kg | organic | 3.95 €/kg | 2.68 | 4.99 | 33 | — | 24 | B |
| `toc8a7` | Lentilles corail | PRODUCT | kg | conventional | 4.86 €/kg | 3.42 | 7.06 | 29 | 16 | 23 | B |
| `toc8a7` | Lentilles corail | PRODUCT | kg | organic | 5.46 €/kg | 4.65 | 8.46 | 25 | 12 | 20 | B |
| `u1ctdb` | Feuille de gélatine | PRODUCT | kg | conventional | 77.06 €/kg | 67.22 | 132.94 | 13 | 8 | 13 | C |
| `u1ctdb` | Feuille de gélatine | PRODUCT | kg | organic | 151.00 €/kg | 129.00 | 171.82 | 5 | 3 | 4 | D |
| `u1fypr` | Fromage râpé | PRODUCT | kg | conventional | 10.90 €/kg | 7.98 | 19.75 | 247 | 106 | 73 | A |
| `u1fypr` | Fromage râpé | PRODUCT | kg | organic | 15.28 €/kg | 11.90 | 19.25 | 26 | 19 | 18 | B |
| `u21jed` | Endive | CATEGORY | kg | conventional | 3.90 €/kg | 2.63 | 6.80 | 5 | — | 5 | D |
| `u2m28w` | Ail | CATEGORY | kg | conventional | 12.24 €/kg | 6.89 | 16.31 | 20 | — | 19 | B |
| `u2m28w` | Ail | CATEGORY | kg | organic | 13.90 €/kg | 9.99 | 19.75 | 23 | — | 17 | B |
| `u33083` | Tahin | PRODUCT | kg | conventional | 11.89 €/kg | 9.73 | 13.57 | 7 | 6 | 7 | D |
| `u33083` | Tahin | PRODUCT | kg | organic | 19.02 €/kg | 15.32 | 23.46 | 60 | 23 | 36 | A |
| `u9z2he` | Sucre en poudre | PRODUCT | kg | conventional | 1.75 €/kg | 0.95 | 2.50 | 69 | 27 | 35 | A |
| `uak5z9` | Cerfeuil | PRODUCT | kg | conventional | 172.59 €/kg | 129.38 | 253.84 | 6 | 2 | 5 | D |
| `ucayk1` | Flétan (poisson) | PRODUCT | kg | conventional | 21.32 €/kg | 21.18 | 21.45 | 2 | 1 | 2 | D |
| `ue125d` | Lait écrémé | PRODUCT | l | conventional | 1.19 €/l | 0.99 | 2.16 | 61 | 24 | 29 | A |
| `ue125d` | Lait écrémé | PRODUCT | l | organic | 1.30 €/l | 1.10 | 1.97 | 36 | 16 | 24 | B |
| `ufj8fy` | Haricots beurre | CATEGORY | kg | conventional | 4.79 €/kg | 2.51 | 10.69 | 16 | — | 13 | C |
| `ufj8fy` | Haricots beurre | CATEGORY | kg | organic | 10.00 €/kg | 10.00 | 10.00 | 2 | — | 1 | D |
| `ufwzvi` | Cervelas (charcuterie) | PRODUCT | kg | conventional | 9.57 €/kg | 5.31 | 15.27 | 128 | 53 | 40 | A |
| `uid60d` | Menthe séchée | PRODUCT | kg | conventional | 429.31 €/kg | 207.33 | 591.00 | 4 | 2 | 4 | D |
| `uja9ip` | Canneberge | PRODUCT | kg | organic | 18.82 €/kg | 12.24 | 25.40 | 2 | 2 | 2 | D |
| `ujh8v5` | Noix de macadamia | PRODUCT | kg | conventional | 25.80 €/kg | 24.62 | 33.42 | 7 | 4 | 6 | D |
| `ujh8v5` | Noix de macadamia | PRODUCT | kg | organic | 41.19 €/kg | 31.70 | 48.05 | 4 | 2 | 4 | D |
| `ul46ke` | Nouilles de blé ondulées Ramen | PRODUCT | kg | conventional | 2.36 €/kg | 1.54 | 8.79 | 15 | 10 | 10 | C |
| `ul46ke` | Nouilles de blé ondulées Ramen | PRODUCT | kg | organic | 5.00 €/kg | 3.85 | 6.15 | 2 | 2 | 2 | D |
| `ulxpdt` | Nectarine | CATEGORY | kg | conventional | 4.14 €/kg | 2.99 | 6.09 | 30 | — | 25 | B |
| `ulxpdt` | Nectarine | CATEGORY | kg | organic | 8.90 €/kg | 6.76 | 9.39 | 13 | — | 12 | C |
| `un3m8y` | Papaye | CATEGORY | unit | conventional | 3.99 €/unit | 3.59 | 4.39 | 2 | — | 2 | D |
| `un3m8y` | Papaye | CATEGORY | unit | organic | 2.99 €/unit | 2.99 | 2.99 | 2 | — | 2 | D |
| `usibcf` | Noix | PRODUCT | kg | conventional | 28.16 €/kg | 9.98 | 39.27 | 31 | 17 | 21 | B |
| `usibcf` | Noix | PRODUCT | kg | organic | 27.28 €/kg | 21.40 | 29.48 | 11 | 6 | 6 | C |
| `ut0l0k` | Noisette | PRODUCT | kg | conventional | 22.97 €/kg | 16.94 | 29.85 | 23 | 18 | 19 | B |
| `ut0l0k` | Noisette | PRODUCT | kg | organic | 28.10 €/kg | 24.79 | 33.95 | 5 | 4 | 5 | D |
| `uwpe3a` | Artichaut | CATEGORY | unit | conventional | 1.80 €/unit | 1.49 | 2.06 | 10 | — | 9 | C |
| `ux53yb` | Ananas (conserve) | PRODUCT | kg | conventional | 5.62 €/kg | 4.04 | 7.32 | 23 | 11 | 15 | B |
| `ux53yb` | Ananas (conserve) | PRODUCT | kg | organic | 9.52 €/kg | 5.43 | 11.18 | 12 | 8 | 8 | C |
| `uz0zbw` | Radis noir | CATEGORY | kg | conventional | 3.49 €/kg | 3.09 | 3.89 | 2 | — | 2 | D |
| `uz0zbw` | Radis noir | CATEGORY | kg | organic | 3.30 €/kg | 2.79 | 3.99 | 7 | — | 6 | D |
| `v08e8s` | lait d'épeautre | PRODUCT | l | organic | 2.42 €/l | 1.90 | 2.97 | 32 | 11 | 31 | B |
| `v1kli8` | Gousse d'ail | CATEGORY | kg | conventional | 12.24 €/kg | 6.89 | 16.31 | 20 | — | 19 | B |
| `v1kli8` | Gousse d'ail | CATEGORY | kg | organic | 13.90 €/kg | 9.99 | 19.75 | 23 | — | 17 | B |
| `v212im` | Farine de tapioca | PRODUCT | kg | conventional | 4.76 €/kg | 3.36 | 8.72 | 29 | 16 | 26 | B |
| `v212im` | Farine de tapioca | PRODUCT | kg | organic | 10.17 €/kg | 7.34 | 14.36 | 8 | 5 | 6 | D |
| `v9qhs9` | Champignons | CATEGORY | kg | conventional | 7.16 €/kg | 4.95 | 12.16 | 33 | — | 28 | B |
| `v9qhs9` | Champignons | CATEGORY | kg | organic | 12.99 €/kg | 11.79 | 15.19 | 19 | — | 18 | C |
| `va2wu4` | Curcuma | PRODUCT | kg | conventional | 39.33 €/kg | 17.95 | 53.11 | 43 | 16 | 36 | C |
| `va2wu4` | Curcuma | PRODUCT | kg | organic | 56.86 €/kg | 45.53 | 82.80 | 16 | 7 | 11 | C |
| `vf8140` | Bicarbonate alimentaire | PRODUCT | kg | conventional | 6.18 €/kg | 3.11 | 9.30 | 22 | 10 | 17 | B |
| `vf8140` | Bicarbonate alimentaire | PRODUCT | kg | organic | 5.57 €/kg | 5.16 | 6.74 | 5 | 1 | 8 | D |
| `vgec6e` | Levure chimique | PRODUCT | kg | conventional | 13.63 €/kg | 3.94 | 60.79 | 18 | 9 | 18 | C |
| `vk09o5` | lait de vache | PRODUCT | l | conventional | 1.32 €/l | 0.99 | 2.42 | 424 | 166 | 98 | A |
| `vk09o5` | lait de vache | PRODUCT | l | organic | 1.70 €/l | 1.10 | 2.41 | 194 | 75 | 69 | A |
| `vs2dfm` | Ail en poudre | PRODUCT | kg | conventional | 22.92 €/kg | 12.64 | 41.36 | 49 | 19 | 30 | B |
| `vs2dfm` | Ail en poudre | PRODUCT | kg | organic | 45.37 €/kg | 35.27 | 57.31 | 6 | 4 | 6 | D |
| `vt8q9x` | Saucisson (charcuterie) | PRODUCT | kg | conventional | 22.90 €/kg | 15.67 | 31.96 | 269 | 138 | 55 | A |
| `vt8q9x` | Saucisson (charcuterie) | PRODUCT | kg | organic | 27.45 €/kg | 23.25 | 35.41 | 6 | 5 | 6 | D |
| `vu8y8c` | Nouilles chinoises | PRODUCT | kg | conventional | 6.52 €/kg | 4.75 | 9.40 | 31 | 18 | 21 | B |
| `vw9d1a` | Lait végétal (au choix) | PRODUCT | l | conventional | 2.19 €/l | 1.45 | 3.11 | 260 | 69 | 75 | A |
| `vw9d1a` | Lait végétal (au choix) | PRODUCT | l | organic | 2.43 €/l | 1.49 | 3.61 | 680 | 247 | 156 | A |
| `vwdomu` | Echalote | CATEGORY | kg | conventional | 6.50 €/kg | 3.40 | 7.99 | 19 | — | 18 | C |
| `vwdomu` | Echalote | CATEGORY | kg | organic | 5.95 €/kg | 4.27 | 9.99 | 25 | — | 20 | B |
| `w3axo9` | Penne sans gluten | PRODUCT | kg | conventional | 5.40 €/kg | 4.35 | 10.33 | 39 | 19 | 28 | B |
| `w3axo9` | Penne sans gluten | PRODUCT | kg | organic | 13.40 €/kg | 11.49 | 16.45 | 15 | 12 | 6 | C |
| `w78ctq` | Protéines de soja (moyennes) | PRODUCT | kg | conventional | 12.93 €/kg | 9.80 | 13.25 | 4 | 3 | 1 | D |
| `w78ctq` | Protéines de soja (moyennes) | PRODUCT | kg | organic | 14.03 €/kg | 10.88 | 18.02 | 10 | 7 | 5 | C |
| `wb086z` | Babybel | PRODUCT | kg | conventional | 13.75 €/kg | 7.21 | 22.10 | 224 | 88 | 65 | A |
| `wb086z` | Babybel | PRODUCT | kg | organic | 19.75 €/kg | 16.62 | 27.00 | 8 | 4 | 8 | D |
| `wby30p` | Lasagnes | PRODUCT | kg | conventional | 3.11 €/kg | 2.58 | 4.90 | 26 | 10 | 24 | B |
| `wby30p` | Lasagnes | PRODUCT | kg | organic | 7.24 €/kg | 5.74 | 7.40 | 5 | 2 | 3 | D |
| `wcvin0` | Champignons séchés | PRODUCT | kg | conventional | 99.63 €/kg | 60.58 | 222.15 | 22 | 10 | 13 | B |
| `whpsd8` | champignons de paris surgelés | PRODUCT | kg | conventional | 5.69 €/kg | 2.23 | 9.51 | 9 | 7 | 6 | D |
| `wqwn2f` | Pain pita | PRODUCT | kg | conventional | 7.14 €/kg | 5.73 | 9.80 | 20 | 10 | 15 | B |
| `wqwn2f` | Pain pita | PRODUCT | kg | organic | 7.63 €/kg | 6.72 | 7.91 | 4 | 2 | 4 | D |
| `wsjxq7` | Blé | PRODUCT | kg | conventional | 3.40 €/kg | 3.06 | 5.82 | 48 | 17 | 36 | B |
| `wsjxq7` | Blé | PRODUCT | kg | organic | 6.00 €/kg | 4.58 | 7.63 | 19 | 12 | 16 | C |
| `wwl5vn` | Pois chiche cuit | PRODUCT | kg | conventional | 2.83 €/kg | 1.82 | 7.08 | 97 | 37 | 44 | A |
| `wwl5vn` | Pois chiche cuit | PRODUCT | kg | organic | 5.86 €/kg | 3.57 | 7.14 | 22 | 12 | 19 | B |
| `wxocup` | Zaatar (zathar) | PRODUCT | kg | conventional | 102.30 €/kg | 100.89 | 103.70 | 2 | 1 | 2 | D |
| `wz2fkg` | compote de pomme | PRODUCT | kg | conventional | 3.12 €/kg | 1.82 | 5.76 | 120 | 51 | 58 | A |
| `wz2fkg` | compote de pomme | PRODUCT | kg | organic | 5.02 €/kg | 3.70 | 8.26 | 40 | 22 | 24 | B |
| `x0ewxp` | Bouquet garni | PRODUCT | kg | conventional | 72.78 €/kg | 16.71 | 113.78 | 13 | 3 | 15 | C |
| `x0ewxp` | Bouquet garni | PRODUCT | kg | organic | 167.06 €/kg | 149.59 | 180.82 | 4 | 1 | 4 | D |
| `x286pc` | Lait demi-écrémé | PRODUCT | l | conventional | 1.32 €/l | 0.99 | 2.48 | 422 | 163 | 98 | A |
| `x286pc` | Lait demi-écrémé | PRODUCT | l | organic | 1.70 €/l | 1.10 | 2.44 | 195 | 75 | 70 | A |
| `x7e30y` | fenouil graine | PRODUCT | kg | conventional | 82.50 €/kg | 47.10 | 95.74 | 13 | 4 | 12 | C |
| `x7wu93` | Merlan (poisson) | PRODUCT | kg | conventional | 16.73 €/kg | 16.61 | 16.85 | 2 | 1 | 2 | D |
| `x8bakh` | Eau de coco | PRODUCT | l | conventional | 3.98 €/l | 2.80 | 5.91 | 9 | 8 | 7 | D |
| `x8bakh` | Eau de coco | PRODUCT | l | organic | 4.07 €/l | 3.46 | 7.19 | 8 | 5 | 7 | D |
| `xahmrh` | Yaourt de vache | PRODUCT | kg | conventional | 2.64 €/kg | 1.34 | 6.04 | 228 | 118 | 83 | A |
| `xahmrh` | Yaourt de vache | PRODUCT | kg | organic | 3.84 €/kg | 2.33 | 7.47 | 81 | 49 | 34 | A |
| `xavxvy` | Cuisse de poulet (volaille et gibier) | PRODUCT | kg | conventional | 6.77 €/kg | 4.05 | 15.06 | 23 | 16 | 15 | C |
| `xdkeh3` | Sauce tomate mutti | PRODUCT | kg | conventional | 2.17 €/kg | 1.32 | 4.83 | 72 | 39 | 31 | A |
| `xdkeh3` | Sauce tomate mutti | PRODUCT | kg | organic | 3.42 €/kg | 2.80 | 5.94 | 50 | 20 | 33 | A |
| `xdl5a1` | Chou Romanesco | CATEGORY | unit | conventional | 2.99 €/unit | 2.05 | 4.84 | 24 | — | 20 | B |
| `xdl5a1` | Chou Romanesco | CATEGORY | unit | organic | 2.95 €/unit | 2.39 | 4.85 | 18 | — | 15 | C |
| `xdy736` | lait de coco | PRODUCT | l | conventional | 4.93 €/l | 2.66 | 7.59 | 22 | 12 | 14 | B |
| `xdy736` | lait de coco | PRODUCT | l | organic | 5.75 €/l | 4.76 | 6.69 | 8 | 4 | 7 | D |
| `xfon4f` | Farine de quinoa | PRODUCT | kg | organic | 12.01 €/kg | 10.18 | 13.84 | 2 | 2 | 2 | D |
| `xfx455` | Jus de canneberge | PRODUCT | l | organic | 13.40 €/l | 9.24 | 13.86 | 3 | 3 | 3 | D |
| `xi7biw` | Rumsteak (boeuf) | PRODUCT | kg | conventional | 19.57 €/kg | 11.09 | 29.17 | 136 | 80 | 34 | A |
| `xi7biw` | Rumsteak (boeuf) | PRODUCT | kg | organic | 20.38 €/kg | 19.22 | 25.45 | 7 | 3 | 5 | D |
| `xjwtly` | Crabe (fruits de mer) | PRODUCT | kg | conventional | 27.03 €/kg | 18.66 | 43.38 | 16 | 5 | 16 | C |
| `xkijt9` | Amandes effilées | PRODUCT | kg | conventional | 20.96 €/kg | 13.92 | 30.36 | 145 | 74 | 62 | A |
| `xkijt9` | Amandes effilées | PRODUCT | kg | organic | 25.60 €/kg | 21.48 | 32.43 | 23 | 12 | 15 | B |
| `xm058a` | Cerises griottes (abats) | CATEGORY | kg | conventional | 11.44 €/kg | 9.07 | 15.14 | 8 | — | 8 | D |
| `xm058a` | Cerises griottes (abats) | CATEGORY | kg | organic | 18.99 €/kg | 13.77 | 19.11 | 7 | — | 6 | D |
| `xm77fg` | Purée chataîgne sans sucre | PRODUCT | kg | organic | 28.67 €/kg | 25.71 | 29.33 | 3 | 1 | 3 | D |
| `xo0ibs` | Abricot | CATEGORY | kg | conventional | 4.14 €/kg | 2.71 | 5.35 | 14 | — | 12 | C |
| `xo0ibs` | Abricot | CATEGORY | kg | organic | 7.80 €/kg | 6.35 | 8.99 | 19 | — | 12 | C |
| `xpw7ri` | Chair à saucisse (charcuterie) | PRODUCT | kg | conventional | 8.05 €/kg | 7.20 | 10.18 | 14 | 8 | 6 | C |
| `xqb8f5` | Tofu soyeux | PRODUCT | kg | conventional | 3.12 €/kg | 3.10 | 4.90 | 3 | 1 | 3 | D |
| `xqb8f5` | Tofu soyeux | PRODUCT | kg | organic | 7.73 €/kg | 7.40 | 9.88 | 13 | 4 | 17 | C |
| `xssjj3` | Crème glacée vanille | PRODUCT | kg | conventional | 10.16 €/kg | 3.32 | 13.92 | 60 | 20 | 37 | A |
| `xssjj3` | Crème glacée vanille | PRODUCT | kg | organic | 7.00 €/kg | 5.78 | 19.06 | 9 | 5 | 7 | D |
| `xtu4hf` | Litchi | CATEGORY | kg | conventional | 4.99 €/kg | 4.59 | 11.78 | 7 | — | 3 | D |
| `y0en3x` | lait de noisette | PRODUCT | l | conventional | 2.14 €/l | 1.78 | 2.65 | 29 | 8 | 27 | B |
| `y0en3x` | lait de noisette | PRODUCT | l | organic | 2.83 €/l | 2.19 | 4.43 | 33 | 12 | 32 | B |
| `y16lzq` | Menthe fraîche | CATEGORY | unit | conventional | 0.99 €/unit | 0.76 | 1.23 | 3 | — | 3 | D |
| `y8g316` | Saucisse végane | PRODUCT | kg | conventional | 24.38 €/kg | 19.68 | 25.59 | 12 | 3 | 17 | C |
| `y8g316` | Saucisse végane | PRODUCT | kg | organic | 13.70 €/kg | 12.69 | 17.46 | 3 | 2 | 2 | D |
| `yat3fu` | Coriandre | CATEGORY | unit | conventional | 0.99 €/unit | 0.76 | 1.31 | 3 | — | 3 | D |
| `yat3fu` | Coriandre | CATEGORY | unit | organic | 1.95 €/unit | 1.92 | 2.06 | 4 | — | 4 | D |
| `yc2ncb` | Boeuf | PRODUCT | kg | conventional | 16.19 €/kg | 8.97 | 23.13 | 444 | 197 | 59 | A |
| `yc2ncb` | Boeuf | PRODUCT | kg | organic | 22.43 €/kg | 18.06 | 26.60 | 32 | 21 | 21 | B |
| `ydouo9` | Crème glacée chocolat | PRODUCT | kg | conventional | 8.61 €/kg | 3.30 | 16.67 | 27 | 8 | 34 | B |
| `ydouo9` | Crème glacée chocolat | PRODUCT | kg | organic | 5.71 €/kg | 4.14 | 15.58 | 4 | 3 | 3 | D |
| `yeske5` | Olives noires entières | PRODUCT | kg | conventional | 8.43 €/kg | 5.67 | 17.73 | 35 | 15 | 30 | B |
| `yeske5` | Olives noires entières | PRODUCT | kg | organic | 11.45 €/kg | 9.34 | 16.97 | 7 | 6 | 7 | D |
| `yff0vs` | huile de noisette | PRODUCT | l | conventional | 15.74 €/l | 13.44 | 38.50 | 4 | 3 | 4 | D |
| `yff0vs` | huile de noisette | PRODUCT | l | organic | 21.60 €/l | 21.26 | 38.71 | 4 | 2 | 4 | D |
| `yh2uod` | Orange | CATEGORY | kg | conventional | 2.99 €/kg | 1.68 | 3.75 | 65 | — | 48 | A |
| `yh2uod` | Orange | CATEGORY | kg | organic | 2.95 €/kg | 1.99 | 3.76 | 44 | — | 30 | B |
| `yi3hj9` | Jus de tomate | PRODUCT | l | conventional | 2.40 €/l | 2.05 | 3.04 | 35 | 12 | 25 | B |
| `yi3hj9` | Jus de tomate | PRODUCT | l | organic | 3.41 €/l | 2.93 | 4.43 | 12 | 6 | 11 | C |
| `yjxnau` | Bûche de chèvre | PRODUCT | kg | conventional | 11.45 €/kg | 10.22 | 16.52 | 45 | 17 | 29 | B |
| `yjxnau` | Bûche de chèvre | PRODUCT | kg | organic | 21.06 €/kg | 15.68 | 27.32 | 7 | 6 | 7 | D |
| `ykw1im` | pate a tarte sans gluten | PRODUCT | kg | conventional | 5.61 €/kg | 2.83 | 9.03 | 37 | 22 | 25 | B |
| `ykw1im` | pate a tarte sans gluten | PRODUCT | kg | organic | 9.18 €/kg | 8.26 | 12.90 | 16 | 9 | 11 | C |
| `ypd41e` | huile de lin | PRODUCT | l | organic | 19.80 €/l | 17.88 | 43.83 | 9 | 6 | 7 | D |
| `yq993x` | Saumon (poisson) | PRODUCT | kg | conventional | 22.68 €/kg | 19.40 | 26.25 | 24 | 14 | 15 | B |
| `yq993x` | Saumon (poisson) | PRODUCT | kg | organic | 36.82 €/kg | 36.13 | 37.51 | 2 | 2 | 2 | D |
| `yqj5le` | Semoule de riz | PRODUCT | kg | conventional | 5.87 €/kg | 5.87 | 6.94 | 5 | 1 | 3 | D |
| `yr392x` | Pain | PRODUCT | kg | conventional | 5.00 €/kg | 3.91 | 5.97 | 20 | 8 | 12 | B |
| `yr392x` | Pain | PRODUCT | kg | organic | 6.20 €/kg | 4.98 | 9.87 | 20 | 12 | 14 | B |
| `ytlacu` | Ketchup | PRODUCT | kg | conventional | 3.82 €/kg | 2.28 | 8.44 | 157 | 62 | 53 | A |
| `ytlacu` | Ketchup | PRODUCT | kg | organic | 4.98 €/kg | 2.23 | 6.45 | 28 | 11 | 21 | B |
| `yuhu9b` | lentilles blondes | PRODUCT | kg | conventional | 3.62 €/kg | 1.94 | 7.25 | 44 | 17 | 28 | B |
| `yuhu9b` | lentilles blondes | PRODUCT | kg | organic | 9.19 €/kg | 6.94 | 11.44 | 2 | 2 | 2 | D |
| `ywjjiv` | confiture de myrtille | PRODUCT | kg | conventional | 8.30 €/kg | 6.06 | 13.45 | 79 | 35 | 65 | A |
| `ywjjiv` | confiture de myrtille | PRODUCT | kg | organic | 12.12 €/kg | 6.53 | 20.69 | 41 | 22 | 38 | B |
| `ywsa1s` | Blanc de poulet (volaille et gibier) | PRODUCT | kg | conventional | 12.30 €/kg | 9.50 | 17.01 | 20 | 16 | 13 | B |
| `yx78ae` | Semoule moyenne (blé) | PRODUCT | kg | conventional | 2.90 €/kg | 1.53 | 4.20 | 119 | 53 | 54 | A |
| `yx78ae` | Semoule moyenne (blé) | PRODUCT | kg | organic | 4.48 €/kg | 3.70 | 4.60 | 30 | 14 | 22 | B |
| `yynfo5` | clou de girofle poudre | PRODUCT | kg | conventional | 93.17 €/kg | 59.65 | 133.68 | 32 | 9 | 32 | B |
| `yynfo5` | clou de girofle poudre | PRODUCT | kg | organic | 123.33 €/kg | 114.00 | 133.00 | 5 | 1 | 5 | D |
| `yyo2yt` | Crème glacée fraise | PRODUCT | kg | conventional | 6.69 €/kg | 5.83 | 9.53 | 6 | 2 | 6 | D |
| `yyw6b1` | Radis long | CATEGORY | kg | conventional | 3.96 €/kg | 2.96 | 5.14 | 5 | — | 5 | D |
| `yyw6b1` | Radis long | CATEGORY | kg | organic | 3.40 €/kg | 3.01 | 3.95 | 12 | — | 9 | C |
| `z6747e` | Basilic sec | PRODUCT | kg | conventional | 82.50 €/kg | 40.83 | 214.47 | 17 | 5 | 17 | C |
| `z8jaad` | Miso d'orge | PRODUCT | kg | conventional | 26.00 €/kg | 18.64 | 30.12 | 9 | 4 | 11 | D |
| `z8jaad` | Miso d'orge | PRODUCT | kg | organic | 22.56 €/kg | 20.30 | 29.44 | 8 | 7 | 5 | D |
| `z8uiyd` | Farine de maïs | PRODUCT | kg | conventional | 3.53 €/kg | 1.80 | 3.88 | 9 | 5 | 6 | D |
| `z8uiyd` | Farine de maïs | PRODUCT | kg | organic | 4.90 €/kg | 3.99 | 5.80 | 7 | 5 | 6 | D |
| `z9plfy` | Graines de sésame blanc | PRODUCT | kg | conventional | 14.24 €/kg | 10.58 | 24.92 | 15 | 9 | 12 | C |
| `z9plfy` | Graines de sésame blanc | PRODUCT | kg | organic | 14.16 €/kg | 10.04 | 16.87 | 19 | 12 | 15 | C |
| `zat1zc` | Lait concentré (non sucré) | PRODUCT | kg | conventional | 4.59 €/kg | 3.19 | 6.42 | 15 | 5 | 13 | C |
| `zb9tj8` | Levure chimique sans gluten | PRODUCT | kg | conventional | 9.55 €/kg | 3.94 | 29.68 | 13 | 7 | 15 | C |
| `zf3zf8` | Oeuf | PRODUCT | unit | conventional | 0.32 €/unit | 0.22 | 0.46 | 610 | 218 | 110 | A |
| `zf3zf8` | Oeuf | PRODUCT | unit | organic | 0.51 €/unit | 0.36 | 0.68 | 283 | 90 | 110 | A |
| `zgfqat` | Andouille (charcuterie) | PRODUCT | kg | conventional | 44.90 €/kg | 44.90 | 46.34 | 3 | 2 | 3 | D |
| `zin8ws` | Bleu | PRODUCT | kg | conventional | 16.10 €/kg | 11.24 | 21.46 | 76 | 46 | 38 | A |
| `zin8ws` | Bleu | PRODUCT | kg | organic | 27.43 €/kg | 27.03 | 27.82 | 2 | 2 | 2 | D |
| `zkmmgt` | Sirop d'érable | PRODUCT | l | organic | 26.36 €/l | 22.60 | 34.60 | 11 | 4 | 9 | C |
| `zl7cx2` | Safran | PRODUCT | kg | conventional | 13125.00 €/kg | 9866.67 | 42740.00 | 15 | 8 | 12 | C |
| `znjs35` | Sucre brun Vergeoise | PRODUCT | kg | conventional | 3.36 €/kg | 2.28 | 4.71 | 59 | 22 | 28 | B |
| `znjs35` | Sucre brun Vergeoise | PRODUCT | kg | organic | 5.44 €/kg | 2.90 | 6.40 | 18 | 7 | 15 | C |
| `znpoor` | Haricots blancs | PRODUCT | kg | conventional | 3.89 €/kg | 3.28 | 6.53 | 6 | 5 | 6 | D |
| `zo92gu` | Menthe glaciale | CATEGORY | unit | conventional | 0.99 €/unit | 0.76 | 1.23 | 3 | — | 3 | D |
| `zoxy2t` | Fenugrec | PRODUCT | kg | organic | 58.00 €/kg | 28.08 | 58.00 | 3 | 2 | 2 | D |
| `zrixbv` | Flanchet (boeuf) | PRODUCT | kg | conventional | 30.34 €/kg | 26.68 | 36.76 | 5 | 3 | 3 | D |
| `zuu48m` | Lapin (volaille et gibier) | PRODUCT | kg | conventional | 7.64 €/kg | 7.51 | 12.96 | 5 | 3 | 4 | D |
| `zuwedv` | Bavette (boeuf) | PRODUCT | kg | conventional | 30.34 €/kg | 26.68 | 36.76 | 5 | 3 | 3 | D |

## Sensibilité de l'agrégation

`Tous` = médiane avant cap (après déduplication) ; `Cap` = médiane du protocole ; `1 obs.` = médiane des médianes par groupe (produit ou magasin).

| Ref | Qualité | Tous les prix | Cap | 1 obs./groupe | Écart | Stable | Groupe dominant |
|---|---|---|---|---|---:|:---:|---:|
| `02a93f` | conventional | 9.83 · n=154 | 9.67 · n=95 | 9.57 | 1.0 % | oui | 20 % |
| `02w66c` | conventional | 2.80 · n=29 | 2.40 · n=26 | 1.93 | 24.4 % | non | 24 % |
| `02w66c` | organic | 4.00 · n=77 | 3.99 · n=70 | 4.02 | 0.7 % | oui | 13 % |
| `04loak` | conventional | 11.44 · n=8 | 11.44 · n=8 | 11.44 | 0.0 % | oui | 13 % |
| `04loak` | organic | 18.99 · n=7 | 18.99 · n=7 | 17.32 | 9.6 % | oui | 29 % |
| `09bywc` | conventional | 2.13 · n=77 | 2.17 · n=72 | 2.41 | 10.0 % | oui | 13 % |
| `09bywc` | organic | 3.56 · n=56 | 3.42 · n=50 | 3.31 | 3.3 % | oui | 18 % |
| `0d1fzw` | conventional | 6.50 · n=34 | 6.50 · n=34 | 6.99 | 7.0 % | oui | 9 % |
| `0d1fzw` | organic | 9.97 · n=22 | 9.97 · n=22 | 9.99 | 0.2 % | oui | 23 % |
| `0d5y4q` | conventional | 13.44 · n=91 | 12.86 · n=68 | 11.63 | 10.6 % | oui | 13 % |
| `0d5y4q` | organic | 16.85 · n=6 | 16.85 · n=6 | 18.40 | 8.4 % | oui | 33 % |
| `0fc41p` | conventional | 4.80 · n=70 | 5.26 · n=61 | 5.56 | 5.4 % | oui | 17 % |
| `0fc41p` | organic | 12.56 · n=10 | 12.56 · n=10 | 12.13 | 3.5 % | oui | 50 % |
| `0g08xt` | conventional | 25.68 · n=11 | 25.68 · n=11 | 25.40 | 1.1 % | oui | 27 % |
| `0iywi5` | conventional | 2.65 · n=2 | 2.65 · n=2 | 2.65 | 0.0 % | oui | 50 % |
| `0keyhv` | conventional | 11.29 · n=21 | 11.29 · n=21 | 11.29 | 0.0 % | oui | 14 % |
| `0keyhv` | organic | 11.37 · n=8 | 11.37 · n=8 | 11.09 | 2.5 % | oui | 25 % |
| `0lpad0` | conventional | 5.78 · n=15 | 5.78 · n=15 | 5.78 | 0.0 % | oui | 7 % |
| `0lpad0` | organic | 4.47 · n=3 | 4.47 · n=3 | 5.09 | 12.2 % | oui | 67 % |
| `0m7btx` | conventional | 15.16 · n=16 | 15.16 · n=16 | 14.53 | 4.3 % | oui | 19 % |
| `0m7btx` | organic | 14.16 · n=19 | 14.16 · n=19 | 14.18 | 0.1 % | oui | 16 % |
| `0o00h5` | conventional | 2.48 · n=1357 | 2.58 · n=985 | 2.51 | 2.8 % | oui | 3 % |
| `0o00h5` | organic | 3.78 · n=235 | 3.80 · n=211 | 3.82 | 0.5 % | oui | 7 % |
| `0p7ynz` | conventional | 46.25 · n=40 | 43.93 · n=34 | 40.40 | 8.7 % | oui | 25 % |
| `0p7ynz` | organic | 83.13 · n=8 | 83.13 · n=8 | 72.49 | 14.7 % | oui | 38 % |
| `0tpvue` | conventional | 7.80 · n=40 | 7.80 · n=40 | 7.21 | 8.2 % | oui | 13 % |
| `0tpvue` | organic | 13.76 · n=6 | 13.76 · n=6 | 14.65 | 6.1 % | oui | 33 % |
| `0u1nxk` | conventional | 17.49 · n=4 | 17.49 · n=4 | 22.99 | 23.9 % | non | 50 % |
| `0uelc3` | conventional | 2.64 · n=302 | 3.02 · n=210 | 2.95 | 2.4 % | oui | 22 % |
| `0uelc3` | organic | 5.70 · n=102 | 5.70 · n=101 | 5.75 | 0.9 % | oui | 6 % |
| `0vyz4s` | conventional | 13.45 · n=7 | 13.45 · n=7 | 13.20 | 1.9 % | oui | 57 % |
| `0zasob` | conventional | 5.80 · n=269 | 5.80 · n=178 | 5.50 | 5.5 % | oui | 8 % |
| `0zasob` | organic | 7.40 · n=21 | 7.40 · n=21 | 11.10 | 33.3 % | non | 24 % |
| `0zglpj` | conventional | 4.99 · n=43 | 4.99 · n=43 | 4.99 | 0.0 % | oui | 9 % |
| `0zglpj` | organic | 6.49 · n=13 | 6.49 · n=13 | 6.50 | 0.2 % | oui | 15 % |
| `11b1e0` | conventional | 9.86 · n=134 | 9.59 · n=129 | 8.25 | 16.2 % | oui | 6 % |
| `11b1e0` | organic | 17.88 · n=2 | 17.88 · n=2 | 17.88 | 0.0 % | oui | 100 % |
| `15qnl9` | conventional | 8.72 · n=55 | 8.63 · n=40 | 8.72 | 1.0 % | oui | 31 % |
| `15qnl9` | organic | 10.00 · n=18 | 10.00 · n=18 | 10.00 | 0.0 % | oui | 17 % |
| `163u4z` | conventional | 12.50 · n=187 | 12.85 · n=164 | 12.94 | 0.7 % | oui | 6 % |
| `163u4z` | organic | 10.37 · n=8 | 10.37 · n=8 | 11.61 | 10.7 % | oui | 38 % |
| `18dy4e` | conventional | 1.99 · n=53 | 1.99 · n=53 | 2.09 | 4.8 % | oui | 9 % |
| `18dy4e` | organic | 2.65 · n=42 | 2.65 · n=42 | 2.65 | 0.0 % | oui | 10 % |
| `1akmaa` | organic | 125.00 · n=4 | 125.00 · n=4 | 125.00 | 0.0 % | oui | 100 % |
| `1c03zm` | organic | 5.70 · n=8 | 5.70 · n=8 | 5.85 | 2.6 % | oui | 38 % |
| `1e3zhq` | conventional | 10.94 · n=198 | 12.20 · n=110 | 11.66 | 4.6 % | oui | 13 % |
| `1e3zhq` | organic | 22.95 · n=38 | 22.80 · n=37 | 22.80 | 0.0 % | oui | 16 % |
| `1ej217` | conventional | 2.50 · n=9 | 2.50 · n=9 | 2.50 | 0.0 % | oui | 44 % |
| `1ej217` | organic | 7.12 · n=6 | 7.12 · n=6 | 7.99 | 10.9 % | oui | 33 % |
| `1fdvtx` | conventional | 2.30 · n=161 | 2.54 · n=108 | 2.45 | 3.7 % | oui | 12 % |
| `1fdvtx` | organic | 3.06 · n=23 | 3.06 · n=23 | 3.58 | 14.5 % | oui | 22 % |
| `1ijv6u` | conventional | 7.43 · n=628 | 6.89 · n=393 | 6.38 | 8.0 % | oui | 4 % |
| `1ijv6u` | organic | 14.76 · n=65 | 14.76 · n=65 | 15.10 | 2.3 % | oui | 8 % |
| `1koje1` | conventional | 4.99 · n=23 | 4.99 · n=23 | 4.99 | 0.0 % | oui | 9 % |
| `1koje1` | organic | 8.49 · n=12 | 8.49 · n=12 | 8.41 | 1.0 % | oui | 17 % |
| `1nb85u` | organic | 7.45 · n=18 | 7.45 · n=18 | 7.43 | 0.3 % | oui | 17 % |
| `1ngabw` | conventional | 41.20 · n=11 | 41.20 · n=11 | 41.60 | 1.0 % | oui | 36 % |
| `1ngabw` | organic | 46.50 · n=2 | 46.50 · n=2 | 46.50 | 0.0 % | oui | 50 % |
| `1r89qf` | conventional | 12.93 · n=4 | 12.93 · n=4 | 12.60 | 2.6 % | oui | 50 % |
| `1r89qf` | organic | 14.03 · n=10 | 14.03 · n=10 | 14.11 | 0.6 % | oui | 30 % |
| `1uz8x5` | conventional | 15.16 · n=16 | 15.16 · n=16 | 14.53 | 4.3 % | oui | 19 % |
| `1uz8x5` | organic | 14.16 · n=19 | 14.16 · n=19 | 14.18 | 0.1 % | oui | 16 % |
| `1xyo35` | conventional | 5.80 · n=269 | 5.80 · n=178 | 5.50 | 5.5 % | oui | 8 % |
| `1xyo35` | organic | 7.40 · n=21 | 7.40 · n=21 | 11.10 | 33.3 % | non | 24 % |
| `200qgv` | conventional | 9.86 · n=134 | 9.59 · n=129 | 8.25 | 16.2 % | oui | 6 % |
| `200qgv` | organic | 17.88 · n=2 | 17.88 · n=2 | 17.88 | 0.0 % | oui | 100 % |
| `210swc` | organic | 9.96 · n=2 | 9.96 · n=2 | 9.96 | 0.0 % | oui | 50 % |
| `2145vg` | organic | 3.16 · n=10 | 3.16 · n=10 | 3.40 | 7.1 % | oui | 20 % |
| `234nl4` | conventional | 9.95 · n=3 | 9.95 · n=3 | 9.95 | 0.0 % | oui | 33 % |
| `234nl4` | organic | 18.53 · n=2 | 18.53 · n=2 | 18.53 | 0.0 % | oui | 100 % |
| `23hi37` | conventional | 17.14 · n=114 | 17.32 · n=105 | 16.64 | 4.1 % | oui | 9 % |
| `23hi37` | organic | 20.38 · n=10 | 20.38 · n=7 | 24.83 | 17.9 % | oui | 80 % |
| `23wvxs` | conventional | 17.24 · n=16 | 17.99 · n=14 | 17.55 | 2.5 % | oui | 44 % |
| `24z2y0` | conventional | 2.42 · n=161 | 2.98 · n=110 | 3.07 | 2.9 % | oui | 24 % |
| `24z2y0` | organic | 5.63 · n=123 | 5.73 · n=105 | 5.73 | 0.0 % | oui | 8 % |
| `2a0lnj` | conventional | 1486.67 · n=11 | 1486.67 · n=11 | 1500.00 | 0.9 % | oui | 27 % |
| `2av6w8` | conventional | 0.74 · n=63 | 1.30 · n=38 | 1.08 | 20.4 % | non | 41 % |
| `2av6w8` | organic | 1.99 · n=66 | 1.99 · n=66 | 2.22 | 10.4 % | oui | 8 % |
| `2cnk7l` | conventional | 10.93 · n=5 | 10.93 · n=5 | 10.29 | 6.2 % | oui | 40 % |
| `2cnk7l` | organic | 13.37 · n=2 | 13.37 · n=2 | 13.37 | 0.0 % | oui | 100 % |
| `2dirai` | conventional | 82.06 · n=70 | 70.26 · n=61 | 58.50 | 20.1 % | non | 14 % |
| `2dirai` | organic | 151.00 · n=6 | 151.00 · n=6 | 144.67 | 4.4 % | oui | 50 % |
| `2ej7fi` | conventional | 3.26 · n=12 | 3.08 · n=10 | 3.17 | 2.8 % | oui | 58 % |
| `2ej7fi` | organic | 5.54 · n=11 | 5.54 · n=11 | 6.30 | 12.1 % | oui | 18 % |
| `2f2o9o` | conventional | 11.44 · n=8 | 11.44 · n=8 | 11.44 | 0.0 % | oui | 13 % |
| `2f2o9o` | organic | 18.99 · n=7 | 18.99 · n=7 | 17.32 | 9.6 % | oui | 29 % |
| `2hh55e` | conventional | 2.97 · n=6 | 2.97 · n=6 | 2.97 | 0.0 % | oui | 17 % |
| `2hh55e` | organic | 2.90 · n=3 | 2.90 · n=3 | 2.90 | 0.0 % | oui | 33 % |
| `2iyyi9` | conventional | 12.65 · n=18 | 12.30 · n=13 | 12.83 | 4.1 % | oui | 56 % |
| `2j9y2v` | conventional | 0.99 · n=3 | 0.99 · n=3 | 0.99 | 0.0 % | oui | 33 % |
| `2juq3x` | conventional | 0.99 · n=23 | 0.98 · n=22 | 0.84 | 16.7 % | oui | 26 % |
| `2n9g9t` | conventional | 105.43 · n=13 | 106.86 · n=10 | 109.95 | 2.8 % | oui | 54 % |
| `2n9g9t` | organic | 235.40 · n=2 | 235.40 · n=2 | 235.40 | 0.0 % | oui | 100 % |
| `2ofoh1` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `2pps90` | conventional | 73.95 · n=98 | 73.42 · n=88 | 67.84 | 8.2 % | oui | 8 % |
| `2pps90` | organic | 87.48 · n=12 | 87.48 · n=12 | 87.48 | 0.0 % | oui | 25 % |
| `2s1qoq` | conventional | 11.53 · n=211 | 11.20 · n=155 | 9.70 | 15.5 % | oui | 10 % |
| `2s1qoq` | organic | 17.67 · n=7 | 17.67 · n=7 | 16.93 | 4.4 % | oui | 43 % |
| `2soph2` | conventional | 11.52 · n=144 | 12.48 · n=125 | 13.04 | 4.3 % | oui | 10 % |
| `2soph2` | organic | 14.48 · n=12 | 14.48 · n=12 | 13.00 | 11.4 % | oui | 17 % |
| `2wbi6u` | conventional | 9.25 · n=44 | 9.25 · n=44 | 8.48 | 9.1 % | oui | 11 % |
| `2xg37a` | conventional | 3.49 · n=5 | 3.49 · n=5 | 3.49 | 0.0 % | oui | 20 % |
| `2xg37a` | organic | 3.99 · n=5 | 3.99 · n=5 | 3.99 | 0.0 % | oui | 20 % |
| `2y941t` | conventional | 4.79 · n=16 | 4.79 · n=16 | 4.99 | 4.0 % | oui | 13 % |
| `2y941t` | organic | 10.00 · n=2 | 10.00 · n=2 | 10.00 | 0.0 % | oui | 100 % |
| `31bhpd` | conventional | 19.12 · n=3 | 19.12 · n=3 | 19.12 | 0.0 % | oui | 33 % |
| `33djub` | conventional | 13.02 · n=76 | 13.27 · n=68 | 13.00 | 2.1 % | oui | 14 % |
| `33djub` | organic | 18.46 · n=4 | 18.46 · n=4 | 18.33 | 0.7 % | oui | 50 % |
| `36uk6j` | conventional | 8.38 · n=12 | 8.38 · n=12 | 7.09 | 18.2 % | oui | 25 % |
| `36vcgl` | conventional | 9.00 · n=400 | 9.45 · n=286 | 9.11 | 3.7 % | oui | 9 % |
| `36vcgl` | organic | 15.28 · n=30 | 15.28 · n=30 | 14.95 | 2.2 % | oui | 10 % |
| `37gzkn` | conventional | 7.24 · n=30 | 6.94 · n=22 | 6.25 | 11.0 % | oui | 40 % |
| `37gzkn` | organic | 8.40 · n=44 | 8.25 · n=37 | 8.32 | 0.8 % | oui | 20 % |
| `39ydlo` | conventional | 27.90 · n=27 | 28.60 · n=23 | 27.50 | 4.0 % | oui | 33 % |
| `39ydlo` | organic | 28.40 · n=5 | 28.40 · n=5 | 28.40 | 0.0 % | oui | 100 % |
| `3ahcls` | conventional | 9.14 · n=6 | 9.14 · n=6 | 6.43 | 42.1 % | non | 50 % |
| `3ahcls` | organic | 10.56 · n=69 | 10.90 · n=51 | 10.90 | 0.0 % | oui | 20 % |
| `3eex0o` | conventional | 2.62 · n=137 | 2.59 · n=68 | 2.56 | 1.2 % | oui | 20 % |
| `3eex0o` | organic | 2.29 · n=229 | 2.37 · n=146 | 2.22 | 6.8 % | oui | 10 % |
| `3h1ucp` | organic | 28.80 · n=2 | 28.80 · n=2 | 28.80 | 0.0 % | oui | 50 % |
| `3ltjuq` | conventional | 8.14 · n=2 | 8.14 · n=2 | 8.14 | 0.0 % | oui | 50 % |
| `3ltjuq` | organic | 12.99 · n=5 | 12.99 · n=5 | 12.99 | 0.0 % | oui | 20 % |
| `3n8509` | conventional | 15.94 · n=73 | 15.50 · n=53 | 15.29 | 1.4 % | oui | 15 % |
| `3n8509` | organic | 27.89 · n=63 | 27.89 · n=50 | 27.93 | 0.1 % | oui | 21 % |
| `3shjj4` | conventional | 10.90 · n=269 | 11.38 · n=235 | 12.02 | 5.3 % | oui | 6 % |
| `3shjj4` | organic | 17.05 · n=5 | 17.05 · n=5 | 17.05 | 0.0 % | oui | 20 % |
| `3tifny` | conventional | 6.60 · n=20 | 6.60 · n=20 | 6.05 | 9.1 % | oui | 20 % |
| `3umx7k` | conventional | 16.67 · n=2 | 16.67 · n=2 | 16.67 | 0.0 % | oui | 50 % |
| `3zdyyy` | conventional | 24.70 · n=11 | 24.70 · n=7 | 18.93 | 30.5 % | non | 82 % |
| `3zdyyy` | organic | 22.63 · n=5 | 22.63 · n=5 | 24.25 | 6.7 % | oui | 40 % |
| `442u8i` | conventional | 10.08 · n=25 | 10.08 · n=25 | 10.29 | 2.0 % | oui | 12 % |
| `44eutn` | conventional | 6.15 · n=13 | 6.15 · n=13 | 6.05 | 1.7 % | oui | 15 % |
| `4be4ic` | conventional | 20.67 · n=36 | 21.47 · n=24 | 19.75 | 8.7 % | oui | 39 % |
| `4il0xo` | conventional | 3.96 · n=5 | 3.96 · n=5 | 3.96 | 0.0 % | oui | 20 % |
| `4il0xo` | organic | 3.40 · n=12 | 3.40 · n=12 | 3.30 | 3.0 % | oui | 25 % |
| `4n95t5` | conventional | 8.21 · n=63 | 9.29 · n=49 | 10.04 | 7.5 % | oui | 27 % |
| `4totf1` | conventional | 5.55 · n=5 | 5.55 · n=5 | 5.55 | 0.0 % | oui | 20 % |
| `4totf1` | organic | 5.28 · n=12 | 5.28 · n=12 | 5.28 | 0.0 % | oui | 25 % |
| `4vxqlr` | conventional | 11.56 · n=11 | 11.56 · n=11 | 9.95 | 16.2 % | oui | 27 % |
| `4vxqlr` | organic | 7.68 · n=14 | 7.68 · n=14 | 7.68 | 0.0 % | oui | 29 % |
| `4wa1jr` | conventional | 6.17 · n=23 | 6.17 · n=23 | 6.17 | 0.0 % | oui | 17 % |
| `4wa1jr` | organic | 8.94 · n=3 | 8.94 · n=3 | 8.94 | 0.0 % | oui | 33 % |
| `4wi7ja` | conventional | 4.19 · n=9 | 4.19 · n=9 | 4.30 | 2.6 % | oui | 22 % |
| `4wi7ja` | organic | 5.75 · n=2 | 5.75 · n=2 | 5.75 | 0.0 % | oui | 50 % |
| `4yrb7z` | conventional | 2.95 · n=75 | 2.99 · n=65 | 2.99 | 0.0 % | oui | 20 % |
| `4yrb7z` | organic | 2.99 · n=45 | 2.95 · n=44 | 2.95 | 0.0 % | oui | 13 % |
| `53lsas` | conventional | 9.88 · n=148 | 10.74 · n=100 | 10.35 | 3.8 % | oui | 16 % |
| `53lsas` | organic | 7.40 · n=38 | 16.07 · n=21 | 18.73 | 14.2 % | oui | 58 % |
| `57f42g` | conventional | 11.90 · n=7 | 11.90 · n=7 | 11.90 | 0.0 % | oui | 14 % |
| `57f42g` | organic | 19.47 · n=2 | 19.47 · n=2 | 19.47 | 0.0 % | oui | 50 % |
| `57xo8g` | conventional | 14.52 · n=294 | 13.63 · n=207 | 13.02 | 4.7 % | oui | 5 % |
| `57xo8g` | organic | 27.93 · n=102 | 27.93 · n=82 | 27.98 | 0.2 % | oui | 13 % |
| `58bi18` | conventional | 3.59 · n=5 | 3.59 · n=5 | 3.59 | 0.0 % | oui | 20 % |
| `58bi18` | organic | 3.97 · n=8 | 3.97 · n=8 | 3.97 | 0.0 % | oui | 13 % |
| `5c1b20` | conventional | 7.82 · n=572 | 7.54 · n=394 | 7.68 | 1.8 % | oui | 5 % |
| `5c1b20` | organic | 10.20 · n=83 | 10.38 · n=76 | 10.60 | 2.1 % | oui | 10 % |
| `5cg0yu` | conventional | 3.99 · n=33 | 3.99 · n=33 | 3.99 | 0.0 % | oui | 6 % |
| `5cg0yu` | organic | 3.95 · n=36 | 3.95 · n=33 | 3.97 | 0.5 % | oui | 19 % |
| `5dcfzk` | conventional | 6.30 · n=47 | 5.62 · n=32 | 5.54 | 1.4 % | oui | 36 % |
| `5dwrvm` | conventional | 1.28 · n=35 | 1.28 · n=33 | 1.21 | 5.8 % | oui | 20 % |
| `5dwrvm` | organic | 2.68 · n=2 | 2.68 · n=2 | 2.68 | 0.0 % | oui | 100 % |
| `5dztep` | conventional | 25.16 · n=34 | 23.72 · n=32 | 19.30 | 22.9 % | non | 21 % |
| `5dztep` | organic | 29.90 · n=9 | 29.90 · n=9 | 33.27 | 10.1 % | oui | 33 % |
| `5e0pcl` | conventional | 3.60 · n=28 | 3.60 · n=24 | 5.90 | 39.0 % | non | 29 % |
| `5e0pcl` | organic | 10.72 · n=2 | 10.72 · n=2 | 10.72 | 0.0 % | oui | 50 % |
| `5mdklh` | conventional | 10.70 · n=31 | 10.70 · n=31 | 7.25 | 47.6 % | non | 16 % |
| `5qtg4a` | conventional | 22.38 · n=14 | 22.47 · n=11 | 22.46 | 0.0 % | oui | 57 % |
| `5qtg4a` | organic | 44.76 · n=12 | 41.43 · n=8 | 43.88 | 5.6 % | oui | 75 % |
| `5rkq49` | conventional | 19.98 · n=178 | 19.98 · n=162 | 20.27 | 1.4 % | oui | 6 % |
| `5rkq49` | organic | 23.65 · n=16 | 23.65 · n=16 | 25.98 | 9.0 % | oui | 19 % |
| `5ryt7y` | organic | 3.02 · n=2 | 3.02 · n=2 | 3.02 | 0.0 % | oui | 50 % |
| `5xh7vq` | conventional | 54.50 · n=4 | 54.50 · n=4 | 47.64 | 14.4 % | oui | 75 % |
| `5xh7vq` | organic | 105.90 · n=6 | 105.90 · n=6 | 106.70 | 0.7 % | oui | 50 % |
| `5yclak` | conventional | 15.30 · n=69 | 14.80 · n=57 | 14.47 | 2.3 % | oui | 25 % |
| `5yety4` | conventional | 8.32 · n=200 | 9.25 · n=146 | 9.10 | 1.6 % | oui | 15 % |
| `5yety4` | organic | 8.09 · n=21 | 8.51 · n=20 | 9.84 | 13.5 % | oui | 29 % |
| `63dvqz` | conventional | 9.97 · n=11 | 10.37 · n=6 | 13.46 | 23.0 % | non | 91 % |
| `65cee288c5d4` | conventional | 11.18 · n=14 | 11.18 · n=14 | 11.18 | 0.0 % | oui | 14 % |
| `65cee288c5d4` | organic | 10.57 · n=8 | 10.57 · n=8 | 11.00 | 3.9 % | oui | 38 % |
| `68uuc3` | conventional | 29.90 · n=17 | 29.90 · n=17 | 26.90 | 11.2 % | oui | 18 % |
| `68uuc3` | organic | 29.10 · n=3 | 29.10 · n=3 | 29.10 | 0.0 % | oui | 100 % |
| `6a8w8k` | conventional | 3.15 · n=36 | 3.18 · n=32 | 3.19 | 0.3 % | oui | 25 % |
| `6a8w8k` | organic | 5.60 · n=9 | 5.60 · n=9 | 6.24 | 10.3 % | oui | 44 % |
| `6azw4k` | conventional | 1.87 · n=30 | 2.42 · n=20 | 2.60 | 6.9 % | oui | 50 % |
| `6azw4k` | organic | 4.97 · n=16 | 4.97 · n=16 | 6.04 | 17.7 % | oui | 25 % |
| `6bm4lq` | conventional | 7.10 · n=3 | 7.10 · n=3 | 7.10 | 0.0 % | oui | 100 % |
| `6bm4lq` | organic | 23.86 · n=19 | 23.61 · n=12 | 22.11 | 6.8 % | oui | 63 % |
| `6ezq59` | conventional | 8.52 · n=10 | 8.45 · n=9 | 7.85 | 7.6 % | oui | 60 % |
| `6izdfu` | conventional | 91.25 · n=2 | 91.25 · n=2 | 91.25 | 0.0 % | oui | 50 % |
| `6izg8x` | conventional | 9.87 · n=17 | 9.87 · n=15 | 9.78 | 0.9 % | oui | 35 % |
| `6m90g7` | conventional | 12.93 · n=4 | 12.93 · n=4 | 12.60 | 2.6 % | oui | 50 % |
| `6m90g7` | organic | 14.03 · n=10 | 14.03 · n=10 | 14.11 | 0.6 % | oui | 30 % |
| `6tnb6h` | conventional | 5.91 · n=113 | 5.82 · n=89 | 5.82 | 0.0 % | oui | 13 % |
| `6tnb6h` | organic | 7.38 · n=16 | 7.38 · n=16 | 7.30 | 1.1 % | oui | 25 % |
| `6uewl7` | conventional | 4.99 · n=15 | 4.99 · n=15 | 4.99 | 0.0 % | oui | 7 % |
| `6uewl7` | organic | 7.70 · n=8 | 7.70 · n=8 | 7.24 | 6.4 % | oui | 25 % |
| `6ws6f5` | conventional | 5.37 · n=14 | 5.35 · n=6 | 4.68 | 14.3 % | oui | 93 % |
| `6ws6f5` | organic | 13.90 · n=2 | 13.90 · n=2 | 13.90 | 0.0 % | oui | 50 % |
| `6z655r` | conventional | 89.17 · n=21 | 89.17 · n=20 | 78.58 | 13.5 % | oui | 29 % |
| `70q6zb` | conventional | 10.93 · n=17 | 10.93 · n=17 | 11.34 | 3.6 % | oui | 18 % |
| `70v04n` | conventional | 13.95 · n=2 | 13.95 · n=2 | 13.95 | 0.0 % | oui | 50 % |
| `73ikep` | conventional | 6.71 · n=298 | 6.75 · n=249 | 6.90 | 2.2 % | oui | 7 % |
| `73ikep` | organic | 21.21 · n=12 | 21.21 · n=12 | 17.60 | 20.5 % | non | 25 % |
| `75wo2d` | conventional | 12.27 · n=500 | 12.12 · n=458 | 12.17 | 0.4 % | oui | 2 % |
| `75wo2d` | organic | 12.81 · n=30 | 12.81 · n=30 | 15.53 | 17.5 % | oui | 10 % |
| `77kyi3` | conventional | 6.32 · n=175 | 6.13 · n=168 | 5.81 | 5.5 % | oui | 6 % |
| `77kyi3` | organic | 11.99 · n=18 | 11.99 · n=18 | 11.33 | 5.8 % | oui | 17 % |
| `78fo97` | conventional | 2.99 · n=18 | 2.99 · n=18 | 2.99 | 0.0 % | oui | 6 % |
| `78fo97` | organic | 3.90 · n=9 | 3.90 · n=9 | 3.93 | 0.8 % | oui | 22 % |
| `7aceyw` | conventional | 3.22 · n=2 | 3.22 · n=2 | 3.22 | 0.0 % | oui | 50 % |
| `7ahzm0` | conventional | 13.27 · n=43 | 13.08 · n=35 | 13.73 | 4.7 % | oui | 23 % |
| `7b8r4n` | organic | 17.44 · n=6 | 17.44 · n=6 | 17.44 | 0.0 % | oui | 17 % |
| `7cflkx` | conventional | 21.08 · n=2 | 21.08 · n=2 | 21.08 | 0.0 % | oui | 100 % |
| `7cflkx` | organic | 10.07 · n=12 | 10.07 · n=12 | 10.07 | 0.0 % | oui | 33 % |
| `7dlfuw` | organic | 32.45 · n=77 | 32.69 · n=70 | 32.69 | 0.0 % | oui | 13 % |
| `7fwepk` | conventional | 3.15 · n=36 | 3.18 · n=32 | 3.19 | 0.3 % | oui | 25 % |
| `7fwepk` | organic | 5.60 · n=9 | 5.60 · n=9 | 6.24 | 10.3 % | oui | 44 % |
| `7hmy3k` | conventional | 6.25 · n=2 | 6.25 · n=2 | 6.25 | 0.0 % | oui | 100 % |
| `7jceco` | conventional | 20.60 · n=58 | 20.74 · n=56 | 21.52 | 3.6 % | oui | 12 % |
| `7jceco` | organic | 59.03 · n=3 | 59.03 · n=3 | 46.41 | 27.2 % | non | 67 % |
| `7l4sfz` | conventional | 10.90 · n=19 | 10.90 · n=19 | 10.93 | 0.3 % | oui | 26 % |
| `7lakpz` | conventional | 62.14 · n=23 | 62.14 · n=23 | 54.75 | 13.5 % | oui | 22 % |
| `7qo3ht` | conventional | 3.58 · n=46 | 3.16 · n=36 | 3.55 | 11.0 % | oui | 30 % |
| `7qo3ht` | organic | 3.98 · n=38 | 3.98 · n=35 | 3.98 | 0.0 % | oui | 16 % |
| `7sc3uw` | conventional | 3.45 · n=5 | 3.45 · n=5 | 3.45 | 0.0 % | oui | 20 % |
| `7sc3uw` | organic | 3.50 · n=15 | 3.50 · n=15 | 3.40 | 2.9 % | oui | 13 % |
| `7sejg1` | conventional | 32.23 · n=6 | 32.23 · n=6 | 34.50 | 6.6 % | oui | 33 % |
| `7sk3a5` | conventional | 3.99 · n=35 | 3.99 · n=35 | 4.19 | 4.8 % | oui | 11 % |
| `7sk3a5` | organic | 4.80 · n=24 | 4.80 · n=24 | 5.24 | 8.4 % | oui | 21 % |
| `7skune` | conventional | 1.75 · n=6 | 1.75 · n=6 | 0.99 | 76.8 % | non | 33 % |
| `7v72le` | conventional | 2.10 · n=70 | 2.33 · n=46 | 2.44 | 4.5 % | oui | 37 % |
| `7v72le` | organic | 5.48 · n=14 | 5.48 · n=14 | 5.58 | 1.8 % | oui | 21 % |
| `7y1kd8` | conventional | 0.16 · n=8 | 0.16 · n=8 | 0.17 | 5.9 % | oui | 50 % |
| `82a9ot` | conventional | 61.80 · n=15 | 61.80 · n=15 | 60.90 | 1.5 % | oui | 27 % |
| `83ji4x` | conventional | 1.72 · n=9 | 1.72 · n=9 | 1.76 | 2.3 % | oui | 56 % |
| `83ji4x` | organic | 1.80 · n=56 | 1.78 · n=40 | 2.16 | 17.6 % | oui | 23 % |
| `84w3ha` | conventional | 15.99 · n=12 | 15.99 · n=12 | 15.99 | 0.0 % | oui | 17 % |
| `84w3ha` | organic | 21.90 · n=3 | 21.90 · n=3 | 21.90 | 0.0 % | oui | 33 % |
| `85cjaf` | conventional | 41.53 · n=26 | 41.53 · n=26 | 37.65 | 10.3 % | oui | 19 % |
| `85cjaf` | organic | 24.20 · n=5 | 24.20 · n=5 | 28.60 | 15.4 % | oui | 40 % |
| `861x4y` | organic | 4.54 · n=7 | 4.54 · n=7 | 4.54 | 0.0 % | oui | 29 % |
| `86cony` | conventional | 5.61 · n=39 | 5.61 · n=37 | 5.35 | 4.9 % | oui | 18 % |
| `86cony` | organic | 9.18 · n=16 | 9.18 · n=16 | 9.09 | 1.0 % | oui | 31 % |
| `86m6ez` | conventional | 6.86 · n=399 | 6.46 · n=287 | 6.14 | 5.2 % | oui | 8 % |
| `86m6ez` | organic | 11.33 · n=13 | 11.33 · n=13 | 11.33 | 0.0 % | oui | 31 % |
| `86z19m` | conventional | 17.61 · n=392 | 17.57 · n=342 | 17.66 | 0.5 % | oui | 4 % |
| `86z19m` | organic | 20.96 · n=165 | 21.08 · n=152 | 21.36 | 1.3 % | oui | 5 % |
| `89945bda5f0b` | organic | 20.83 · n=5 | 20.83 · n=5 | 20.83 | 0.0 % | oui | 60 % |
| `89m8hr` | conventional | 5.37 · n=17 | 6.62 · n=9 | 5.37 | 23.3 % | non | 76 % |
| `89m8hr` | organic | 12.39 · n=6 | 12.39 · n=6 | 12.39 | 0.0 % | oui | 17 % |
| `8bssc5` | conventional | 14.95 · n=15 | 14.95 · n=15 | 14.95 | 0.0 % | oui | 7 % |
| `8ctt74` | conventional | 6.15 · n=13 | 6.15 · n=13 | 6.05 | 1.7 % | oui | 15 % |
| `8d1cfa5bf2ae` | conventional | 3.19 · n=41 | 4.10 · n=19 | 4.23 | 3.1 % | oui | 63 % |
| `8doafu` | conventional | 1.91 · n=11 | 1.91 · n=11 | 2.82 | 32.3 % | non | 36 % |
| `8doafu` | organic | 4.73 · n=11 | 4.72 · n=10 | 4.72 | 0.0 % | oui | 55 % |
| `8f86ou` | conventional | 4.99 · n=36 | 5.16 · n=33 | 4.50 | 14.7 % | oui | 19 % |
| `8f86ou` | organic | 7.30 · n=7 | 7.30 · n=7 | 7.30 | 0.0 % | oui | 43 % |
| `8h4kzl` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `8j3hna` | conventional | 8.18 · n=241 | 8.16 · n=207 | 7.22 | 13.0 % | oui | 5 % |
| `8j3hna` | organic | 10.17 · n=25 | 10.08 · n=22 | 9.92 | 1.6 % | oui | 28 % |
| `8nbcjp` | conventional | 3.88 · n=31 | 4.03 · n=21 | 3.80 | 6.1 % | oui | 32 % |
| `8og464` | conventional | 13.92 · n=32 | 13.92 · n=32 | 13.76 | 1.2 % | oui | 13 % |
| `8og464` | organic | 21.20 · n=3 | 21.20 · n=3 | 21.20 | 0.0 % | oui | 33 % |
| `8u0rev` | conventional | 9.32 · n=5 | 9.32 · n=5 | 9.32 | 0.0 % | oui | 100 % |
| `8uw1t6` | conventional | 5.95 · n=22 | 5.95 · n=22 | 5.95 | 0.0 % | oui | 5 % |
| `8w93vx` | conventional | 12.31 · n=94 | 12.57 · n=85 | 11.85 | 6.1 % | oui | 9 % |
| `8w93vx` | organic | 13.63 · n=2 | 13.63 · n=2 | 13.63 | 0.0 % | oui | 50 % |
| `8y3ngp` | conventional | 1.91 · n=11 | 1.91 · n=11 | 2.82 | 32.3 % | non | 36 % |
| `8y3ngp` | organic | 4.73 · n=11 | 4.72 · n=10 | 4.72 | 0.0 % | oui | 55 % |
| `92zzps` | conventional | 5.99 · n=13 | 5.99 · n=13 | 5.99 | 0.0 % | oui | 23 % |
| `92zzps` | organic | 10.95 · n=12 | 10.95 · n=12 | 11.93 | 8.2 % | oui | 42 % |
| `946ddw` | organic | 15.90 · n=2 | 15.90 · n=2 | 15.90 | 0.0 % | oui | 100 % |
| `95lffa` | conventional | 13.84 · n=4 | 13.84 · n=4 | 13.84 | 0.0 % | oui | 100 % |
| `9f35oz` | organic | 10.04 · n=10 | 10.04 · n=10 | 10.16 | 1.2 % | oui | 20 % |
| `9fa412` | conventional | 34.59 · n=7 | 34.59 · n=7 | 34.59 | 0.0 % | oui | 43 % |
| `9fa412` | organic | 126.96 · n=13 | 115.16 · n=10 | 103.04 | 11.8 % | oui | 62 % |
| `9j4s8v` | conventional | 14.95 · n=15 | 14.95 · n=15 | 14.95 | 0.0 % | oui | 7 % |
| `9nbd98` | conventional | 2.86 · n=26 | 2.86 · n=26 | 2.89 | 1.0 % | oui | 12 % |
| `9nbd98` | organic | 3.10 · n=22 | 3.10 · n=22 | 3.35 | 7.5 % | oui | 23 % |
| `9o3793` | conventional | 152.50 · n=6 | 146.50 · n=5 | 152.50 | 3.9 % | oui | 100 % |
| `9p3n36` | conventional | 8.38 · n=38 | 8.43 · n=35 | 8.43 | 0.0 % | oui | 18 % |
| `9p3n36` | organic | 11.45 · n=7 | 11.45 · n=7 | 12.56 | 8.8 % | oui | 29 % |
| `9qrveq` | conventional | 10.49 · n=8 | 10.49 · n=8 | 10.49 | 0.0 % | oui | 13 % |
| `9vpwp5` | conventional | 1.99 · n=110 | 1.99 · n=78 | 1.99 | 0.0 % | oui | 27 % |
| `9vpwp5` | organic | 1.99 · n=41 | 1.99 · n=40 | 1.99 | 0.0 % | oui | 15 % |
| `9xvfud` | conventional | 3.12 · n=42 | 3.00 · n=33 | 3.09 | 2.9 % | oui | 29 % |
| `9xvfud` | organic | 4.69 · n=14 | 4.56 · n=13 | 4.46 | 2.2 % | oui | 43 % |
| `9yf54l` | conventional | 8.31 · n=58 | 8.32 · n=57 | 8.32 | 0.0 % | oui | 10 % |
| `9yf54l` | organic | 11.94 · n=6 | 11.94 · n=6 | 11.94 | 0.0 % | oui | 50 % |
| `9zozfk` | conventional | 2.75 · n=64 | 2.60 · n=58 | 2.67 | 2.6 % | oui | 17 % |
| `9zozfk` | organic | 3.20 · n=39 | 3.20 · n=39 | 3.36 | 4.8 % | oui | 13 % |
| `a16yd7` | conventional | 59.18 · n=61 | 59.74 · n=54 | 66.86 | 10.6 % | oui | 13 % |
| `a16yd7` | organic | 124.00 · n=13 | 124.00 · n=13 | 98.00 | 26.5 % | non | 23 % |
| `a3widy` | conventional | 12.40 · n=26 | 12.65 · n=24 | 13.04 | 3.0 % | oui | 27 % |
| `a73fzw` | conventional | 2.66 · n=86 | 2.78 · n=59 | 2.70 | 3.0 % | oui | 37 % |
| `a73fzw` | organic | 4.81 · n=20 | 4.81 · n=20 | 4.98 | 3.4 % | oui | 25 % |
| `a8dxd8` | conventional | 31.77 · n=85 | 32.10 · n=58 | 29.72 | 8.0 % | oui | 14 % |
| `a8dxd8` | organic | 59.65 · n=8 | 59.65 · n=8 | 59.80 | 0.3 % | oui | 25 % |
| `a8y11s` | conventional | 8.69 · n=5 | 8.69 · n=5 | 8.69 | 0.0 % | oui | 20 % |
| `a8y11s` | organic | 15.90 · n=9 | 15.90 · n=9 | 16.99 | 6.4 % | oui | 33 % |
| `ab50bc` | organic | 5.38 · n=5 | 5.38 · n=5 | 5.20 | 3.5 % | oui | 40 % |
| `abl0tz` | conventional | 25.16 · n=34 | 23.72 · n=32 | 19.30 | 22.9 % | non | 21 % |
| `abl0tz` | organic | 29.90 · n=9 | 29.90 · n=9 | 33.27 | 10.1 % | oui | 33 % |
| `ad1kwx` | conventional | 14.53 · n=11 | 14.53 · n=11 | 12.72 | 14.2 % | oui | 27 % |
| `ad1kwx` | organic | 15.20 · n=3 | 15.20 · n=3 | 15.20 | 0.0 % | oui | 33 % |
| `ade8hh` | conventional | 18.86 · n=40 | 18.86 · n=40 | 19.08 | 1.2 % | oui | 13 % |
| `ahby2f` | conventional | 16.32 · n=18 | 16.32 · n=18 | 16.63 | 1.9 % | oui | 11 % |
| `ahby2f` | organic | 31.92 · n=4 | 31.92 · n=4 | 20.13 | 58.6 % | non | 75 % |
| `alwx6o` | conventional | 68.97 · n=32 | 66.55 · n=28 | 47.00 | 41.6 % | non | 25 % |
| `alwx6o` | organic | 93.89 · n=9 | 93.89 · n=9 | 92.96 | 1.0 % | oui | 44 % |
| `aq6040` | conventional | 13.01 · n=578 | 11.64 · n=312 | 10.22 | 13.9 % | oui | 6 % |
| `aq6040` | organic | 19.38 · n=3 | 19.38 · n=3 | 19.38 | 0.0 % | oui | 100 % |
| `aq796v` | conventional | 6.25 · n=148 | 6.00 · n=116 | 5.45 | 10.1 % | oui | 8 % |
| `aq796v` | organic | 6.37 · n=285 | 6.42 · n=230 | 6.19 | 3.7 % | oui | 5 % |
| `aqc9d4` | conventional | 9.88 · n=12 | 9.90 · n=7 | 7.58 | 30.6 % | non | 83 % |
| `asdz59` | conventional | 3.09 · n=8 | 3.09 · n=8 | 3.09 | 0.0 % | oui | 13 % |
| `asdz59` | organic | 8.90 · n=3 | 8.90 · n=3 | 8.90 | 0.0 % | oui | 33 % |
| `aspkm2` | conventional | 11.25 · n=47 | 11.25 · n=47 | 12.25 | 8.2 % | oui | 11 % |
| `atccqu` | conventional | 4.25 · n=88 | 4.17 · n=75 | 3.87 | 7.8 % | oui | 15 % |
| `atccqu` | organic | 6.99 · n=11 | 6.99 · n=11 | 6.45 | 8.4 % | oui | 27 % |
| `atl14m` | conventional | 9.75 · n=81 | 9.75 · n=81 | 9.70 | 0.5 % | oui | 6 % |
| `atl14m` | organic | 23.00 · n=5 | 23.00 · n=5 | 23.00 | 0.0 % | oui | 20 % |
| `azpv5r` | conventional | 106.21 · n=18 | 107.00 · n=15 | 114.86 | 6.8 % | oui | 39 % |
| `b2dxf8` | conventional | 2.25 · n=175 | 2.58 · n=145 | 2.86 | 9.8 % | oui | 7 % |
| `b2dxf8` | organic | 5.92 · n=31 | 5.90 · n=28 | 5.82 | 1.4 % | oui | 26 % |
| `b2ei4f` | conventional | 6.15 · n=13 | 6.15 · n=13 | 6.05 | 1.7 % | oui | 15 % |
| `b3wxxe` | conventional | 27.03 · n=8 | 27.03 · n=8 | 21.13 | 27.9 % | non | 38 % |
| `b77daa7e0067` | conventional | 240.00 · n=13 | 240.00 · n=13 | 238.75 | 0.5 % | oui | 31 % |
| `b77daa7e0067` | organic | 196.67 · n=3 | 196.67 · n=3 | 206.86 | 4.9 % | oui | 67 % |
| `b83ol6` | conventional | 3.99 · n=31 | 3.99 · n=31 | 3.99 | 0.0 % | oui | 6 % |
| `b83ol6` | organic | 3.95 · n=24 | 4.00 · n=18 | 4.00 | 0.0 % | oui | 46 % |
| `b8axth` | conventional | 6.15 · n=13 | 6.15 · n=13 | 6.05 | 1.7 % | oui | 15 % |
| `bbwo4n` | organic | 25.21 · n=11 | 25.21 · n=11 | 19.90 | 26.7 % | non | 27 % |
| `bdx3gq` | conventional | 207.78 · n=23 | 207.78 · n=23 | 205.00 | 1.4 % | oui | 22 % |
| `bewdsh` | conventional | 13.61 · n=20 | 13.64 · n=15 | 13.64 | 0.0 % | oui | 50 % |
| `bf44pm` | conventional | 2.95 · n=75 | 2.99 · n=65 | 2.99 | 0.0 % | oui | 20 % |
| `bf44pm` | organic | 2.99 · n=45 | 2.95 · n=44 | 2.95 | 0.0 % | oui | 13 % |
| `bidsmu` | conventional | 46.25 · n=40 | 43.93 · n=34 | 40.40 | 8.7 % | oui | 25 % |
| `bidsmu` | organic | 83.13 · n=8 | 83.13 · n=8 | 72.49 | 14.7 % | oui | 38 % |
| `bjuxby` | conventional | 4.77 · n=104 | 4.30 · n=80 | 3.96 | 8.6 % | oui | 15 % |
| `bjuxby` | organic | 4.26 · n=13 | 4.26 · n=13 | 4.98 | 14.5 % | oui | 38 % |
| `bl8x51` | conventional | 1.79 · n=39 | 1.79 · n=39 | 1.79 | 0.0 % | oui | 8 % |
| `bl8x51` | organic | 1.69 · n=14 | 1.69 · n=14 | 1.69 | 0.0 % | oui | 14 % |
| `blwjma` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `bppied` | conventional | 11.83 · n=281 | 13.75 · n=222 | 13.15 | 4.6 % | oui | 7 % |
| `bppied` | organic | 19.75 · n=8 | 19.75 · n=8 | 20.90 | 5.5 % | oui | 50 % |
| `bucais` | conventional | 14.27 · n=21 | 14.27 · n=21 | 15.77 | 9.5 % | oui | 14 % |
| `bwjxy3` | conventional | 6.23 · n=16 | 6.23 · n=16 | 6.33 | 1.6 % | oui | 31 % |
| `c45liy` | conventional | 19.13 · n=116 | 20.25 · n=68 | 21.67 | 6.6 % | oui | 16 % |
| `c45liy` | organic | 37.30 · n=3 | 37.30 · n=3 | 37.30 | 0.0 % | oui | 33 % |
| `c4z22l` | conventional | 1.70 · n=31 | 1.70 · n=31 | 1.95 | 12.8 % | oui | 16 % |
| `c4z22l` | organic | 3.63 · n=16 | 3.63 · n=16 | 3.60 | 0.8 % | oui | 19 % |
| `c70jxb` | conventional | 1.79 · n=77 | 2.10 · n=50 | 2.20 | 4.5 % | oui | 42 % |
| `c70jxb` | organic | 5.49 · n=24 | 5.49 · n=24 | 5.92 | 7.3 % | oui | 21 % |
| `c88lz8` | conventional | 14.50 · n=37 | 14.50 · n=37 | 15.19 | 4.5 % | oui | 14 % |
| `cabud5` | organic | 1.90 · n=7 | 1.90 · n=7 | 1.90 | 0.0 % | oui | 29 % |
| `cc8tfg` | conventional | 12.97 · n=2 | 12.97 · n=2 | 12.97 | 0.0 % | oui | 50 % |
| `cc8tfg` | organic | 9.99 · n=5 | 9.99 · n=5 | 9.99 | 0.0 % | oui | 20 % |
| `cg3wgm` | conventional | 1.29 · n=58 | 1.29 · n=34 | 1.29 | 0.0 % | oui | 45 % |
| `cg3wgm` | organic | 1.60 · n=16 | 1.60 · n=16 | 1.50 | 6.7 % | oui | 31 % |
| `cgk776` | conventional | 208.75 · n=16 | 212.50 · n=15 | 212.50 | 0.0 % | oui | 38 % |
| `chfwwq` | conventional | 3.30 · n=5 | 3.30 · n=5 | 5.03 | 34.4 % | non | 60 % |
| `chfwwq` | organic | 4.85 · n=69 | 4.99 · n=56 | 5.14 | 2.9 % | oui | 13 % |
| `chmx44` | conventional | 14.33 · n=26 | 14.84 · n=20 | 15.45 | 3.9 % | oui | 42 % |
| `civ587` | organic | 7.45 · n=18 | 7.45 · n=18 | 7.43 | 0.3 % | oui | 17 % |
| `cnhs2e` | conventional | 10.50 · n=38 | 13.60 · n=30 | 13.23 | 2.8 % | oui | 32 % |
| `cnhs2e` | organic | 25.98 · n=2 | 25.98 · n=2 | 25.98 | 0.0 % | oui | 50 % |
| `coa5dh` | conventional | 14.00 · n=27 | 13.52 · n=24 | 12.90 | 4.8 % | oui | 30 % |
| `coa5dh` | organic | 17.64 · n=6 | 17.64 · n=6 | 18.32 | 3.7 % | oui | 33 % |
| `cr4kiz` | conventional | 23.30 · n=243 | 22.20 · n=82 | 18.10 | 22.7 % | non | 15 % |
| `cr4kiz` | organic | 31.05 · n=124 | 30.45 · n=86 | 30.60 | 0.5 % | oui | 11 % |
| `crkg3d` | conventional | 99.65 · n=14 | 99.55 · n=13 | 99.55 | 0.0 % | oui | 43 % |
| `crkg3d` | organic | 81.67 · n=7 | 78.33 · n=5 | 81.67 | 4.1 % | oui | 100 % |
| `csxbg6` | conventional | 2.24 · n=109 | 1.98 · n=59 | 1.98 | 0.0 % | oui | 18 % |
| `csxbg6` | organic | 2.85 · n=255 | 2.79 · n=155 | 2.78 | 0.4 % | oui | 9 % |
| `cuqv5x` | conventional | 19.73 · n=14 | 18.63 · n=9 | 17.38 | 7.2 % | oui | 71 % |
| `cvd8ul` | organic | 15.16 · n=9 | 15.16 · n=9 | 15.16 | 0.0 % | oui | 22 % |
| `cxldjv` | conventional | 13.61 · n=12 | 13.61 · n=12 | 13.61 | 0.0 % | oui | 17 % |
| `d0ba1k` | conventional | 6.49 · n=33 | 6.49 · n=33 | 5.99 | 8.3 % | oui | 12 % |
| `d3kydo` | conventional | 13.58 · n=469 | 14.41 · n=286 | 13.42 | 7.4 % | oui | 8 % |
| `d3kydo` | organic | 20.36 · n=81 | 20.36 · n=78 | 21.06 | 3.3 % | oui | 7 % |
| `d5zbfl` | organic | 58.00 · n=2 | 58.00 · n=2 | 58.00 | 0.0 % | oui | 100 % |
| `d66ur8` | conventional | 4.40 · n=27 | 5.00 · n=20 | 5.14 | 2.7 % | oui | 44 % |
| `d66ur8` | organic | 9.09 · n=26 | 6.20 · n=20 | 5.72 | 8.4 % | oui | 42 % |
| `d73rvh` | conventional | 18.85 · n=68 | 19.65 · n=59 | 18.67 | 5.2 % | oui | 12 % |
| `da93ql` | conventional | 15.80 · n=148 | 19.13 · n=92 | 19.22 | 0.5 % | oui | 20 % |
| `da93ql` | organic | 28.28 · n=10 | 28.28 · n=10 | 29.05 | 2.7 % | oui | 20 % |
| `dar9kl` | conventional | 30.86 · n=7 | 30.86 · n=7 | 28.27 | 9.2 % | oui | 57 % |
| `dau8y8` | conventional | 7.28 · n=189 | 8.20 · n=121 | 8.13 | 0.9 % | oui | 19 % |
| `dau8y8` | organic | 15.22 · n=35 | 15.48 · n=34 | 15.75 | 1.7 % | oui | 17 % |
| `dbbjuu` | conventional | 1.72 · n=124 | 1.46 · n=99 | 1.40 | 4.3 % | oui | 10 % |
| `dbbjuu` | organic | 1.99 · n=62 | 1.92 · n=51 | 1.90 | 1.1 % | oui | 18 % |
| `dc8855` | conventional | 60.50 · n=35 | 59.98 · n=34 | 47.12 | 27.3 % | non | 17 % |
| `dex52s` | conventional | 51.62 · n=10 | 49.59 · n=8 | 51.89 | 4.4 % | oui | 70 % |
| `dgwl19` | conventional | 28.80 · n=18 | 27.07 · n=17 | 13.20 | 105.1 % | non | 33 % |
| `dj9knx` | conventional | 6.49 · n=33 | 6.49 · n=33 | 5.99 | 8.3 % | oui | 12 % |
| `dkdml5` | conventional | 3.63 · n=8 | 3.63 · n=8 | 3.63 | 0.0 % | oui | 13 % |
| `dkdml5` | organic | 4.64 · n=12 | 4.64 · n=12 | 4.50 | 3.1 % | oui | 17 % |
| `dmlfsq` | conventional | 10.08 · n=77 | 9.42 · n=74 | 9.72 | 3.1 % | oui | 9 % |
| `dmmv7e` | conventional | 37.38 · n=6 | 37.38 · n=6 | 46.76 | 20.1 % | non | 50 % |
| `doxujz` | conventional | 3.49 · n=30 | 3.49 · n=30 | 3.49 | 0.0 % | oui | 17 % |
| `doxujz` | organic | 3.69 · n=29 | 3.69 · n=29 | 3.99 | 7.5 % | oui | 14 % |
| `dr1bbg` | conventional | 10.49 · n=8 | 10.49 · n=8 | 10.49 | 0.0 % | oui | 13 % |
| `dr1py6` | conventional | 3.56 · n=29 | 3.83 · n=23 | 3.99 | 4.0 % | oui | 38 % |
| `dr1py6` | organic | 9.24 · n=2 | 9.24 · n=2 | 9.24 | 0.0 % | oui | 50 % |
| `drjaa4` | conventional | 12.26 · n=92 | 12.40 · n=83 | 11.76 | 5.4 % | oui | 9 % |
| `drjaa4` | organic | 13.63 · n=2 | 13.63 · n=2 | 13.63 | 0.0 % | oui | 50 % |
| `dsiv59` | conventional | 8.40 · n=121 | 14.70 · n=59 | 16.19 | 9.2 % | oui | 25 % |
| `dx4nss` | conventional | 4.02 · n=146 | 4.17 · n=101 | 3.91 | 6.6 % | oui | 16 % |
| `dx4nss` | organic | 4.83 · n=32 | 4.83 · n=32 | 4.96 | 2.6 % | oui | 13 % |
| `dzqmba` | conventional | 2.57 · n=64 | 2.60 · n=36 | 3.00 | 13.3 % | oui | 50 % |
| `dzwb3b` | conventional | 6.57 · n=6 | 6.57 · n=6 | 6.58 | 0.2 % | oui | 33 % |
| `e22a1q` | conventional | 6.49 · n=33 | 6.49 · n=33 | 5.99 | 8.3 % | oui | 12 % |
| `e2lpcb` | conventional | 5.37 · n=52 | 5.40 · n=39 | 5.22 | 3.4 % | oui | 25 % |
| `e2lpcb` | organic | 13.40 · n=15 | 13.40 · n=15 | 14.05 | 4.6 % | oui | 13 % |
| `e4mjd1` | conventional | 4.77 · n=48 | 4.77 · n=48 | 4.90 | 2.7 % | oui | 10 % |
| `e4mjd1` | organic | 6.62 · n=62 | 6.64 · n=47 | 6.74 | 1.5 % | oui | 26 % |
| `e7953e50480d` | conventional | 2.90 · n=159 | 4.78 · n=78 | 4.56 | 4.8 % | oui | 45 % |
| `e7953e50480d` | organic | 7.60 · n=31 | 6.00 · n=25 | 5.88 | 2.0 % | oui | 35 % |
| `eaudjn` | conventional | 5.05 · n=34 | 5.05 · n=34 | 5.10 | 1.0 % | oui | 15 % |
| `eaudjn` | organic | 11.33 · n=4 | 11.33 · n=4 | 10.63 | 6.6 % | oui | 75 % |
| `ec0v6n` | conventional | 27.20 · n=53 | 28.33 · n=43 | 29.00 | 2.3 % | oui | 21 % |
| `ec0v6n` | organic | 35.04 · n=10 | 35.04 · n=10 | 44.12 | 20.6 % | non | 30 % |
| `egkb0a` | conventional | 6.99 · n=22 | 6.99 · n=22 | 7.20 | 2.9 % | oui | 9 % |
| `egkb0a` | organic | 8.97 · n=12 | 8.97 · n=12 | 8.95 | 0.2 % | oui | 17 % |
| `eipcl2` | conventional | 7.65 · n=206 | 7.53 · n=179 | 6.94 | 8.5 % | oui | 6 % |
| `eipcl2` | organic | 10.08 · n=14 | 10.04 · n=13 | 9.76 | 2.9 % | oui | 43 % |
| `ekw33n` | conventional | 0.92 · n=711 | 0.83 · n=276 | 0.82 | 1.2 % | oui | 9 % |
| `ekw33n` | organic | 0.63 · n=5 | 0.63 · n=5 | 0.63 | 0.0 % | oui | 100 % |
| `enbx1o` | conventional | 2.34 · n=20 | 2.70 · n=5 | 2.34 | 15.4 % | oui | 100 % |
| `eouu0v` | conventional | 1.98 · n=73 | 1.99 · n=72 | 1.99 | 0.0 % | oui | 8 % |
| `eouu0v` | organic | 2.80 · n=53 | 2.68 · n=48 | 2.55 | 5.1 % | oui | 19 % |
| `esrux8` | conventional | 17.03 · n=131 | 16.75 · n=91 | 15.09 | 11.0 % | oui | 14 % |
| `esrux8` | organic | 17.75 · n=226 | 19.18 · n=184 | 19.92 | 3.7 % | oui | 7 % |
| `eu7lc6` | conventional | 1.51 · n=56 | 2.04 · n=35 | 2.04 | 0.0 % | oui | 46 % |
| `eu7lc6` | organic | 7.19 · n=25 | 7.19 · n=25 | 7.19 | 0.0 % | oui | 16 % |
| `ey6c9e` | conventional | 21.22 · n=22 | 21.50 · n=21 | 22.55 | 4.7 % | oui | 27 % |
| `ey6c9e` | organic | 30.30 · n=7 | 30.30 · n=7 | 29.90 | 1.3 % | oui | 43 % |
| `eyaozj` | organic | 18.82 · n=2 | 18.82 · n=2 | 18.82 | 0.0 % | oui | 50 % |
| `ezhrgx` | conventional | 16.64 · n=35 | 16.64 · n=27 | 16.59 | 0.3 % | oui | 26 % |
| `f5fy8w` | conventional | 2.99 · n=34 | 2.99 · n=34 | 2.97 | 0.7 % | oui | 9 % |
| `f5fy8w` | organic | 4.28 · n=22 | 4.28 · n=22 | 4.40 | 2.7 % | oui | 14 % |
| `f7dxsh` | conventional | 11.63 · n=8 | 11.63 · n=8 | 11.63 | 0.0 % | oui | 25 % |
| `f7wbmo` | conventional | 6.40 · n=2 | 6.40 · n=2 | 6.40 | 0.0 % | oui | 50 % |
| `fazth1` | conventional | 20.36 · n=25 | 20.76 · n=23 | 20.49 | 1.3 % | oui | 28 % |
| `fazth1` | organic | 15.60 · n=21 | 15.60 · n=17 | 19.80 | 21.2 % | non | 43 % |
| `fetrpe` | conventional | 0.99 · n=3 | 0.99 · n=3 | 0.99 | 0.0 % | oui | 33 % |
| `fetrpe` | organic | 1.95 · n=4 | 1.95 · n=4 | 1.95 | 0.0 % | oui | 25 % |
| `fgawbx` | conventional | 9.67 · n=6 | 9.67 · n=6 | 9.67 | 0.0 % | oui | 17 % |
| `fkftyb` | conventional | 142.69 · n=26 | 139.13 · n=24 | 91.06 | 52.8 % | non | 27 % |
| `fkftyb` | organic | 169.62 · n=10 | 169.62 · n=10 | 146.67 | 15.6 % | oui | 40 % |
| `fmc1dm` | conventional | 56.20 · n=13 | 51.38 · n=10 | 31.95 | 60.8 % | non | 62 % |
| `fnnx13` | conventional | 5.48 · n=31 | 6.18 · n=22 | 6.81 | 9.3 % | oui | 35 % |
| `fnnx13` | organic | 5.85 · n=9 | 5.57 · n=5 | 5.85 | 4.8 % | oui | 100 % |
| `fqilxx` | organic | 4.63 · n=2 | 4.63 · n=2 | 4.63 | 0.0 % | oui | 100 % |
| `fqoi4u` | conventional | 5.80 · n=31 | 5.32 · n=18 | 4.90 | 8.6 % | oui | 52 % |
| `fsz13t` | conventional | 14.10 · n=29 | 14.10 · n=29 | 15.93 | 11.5 % | oui | 17 % |
| `fsz13t` | organic | 26.10 · n=4 | 26.10 · n=4 | 26.10 | 0.0 % | oui | 100 % |
| `ftj0mq` | conventional | 2.95 · n=45 | 3.06 · n=39 | 3.26 | 6.1 % | oui | 18 % |
| `ftj0mq` | organic | 4.91 · n=52 | 4.64 · n=41 | 5.23 | 11.3 % | oui | 17 % |
| `fuhtcw` | conventional | 20.72 · n=146 | 20.96 · n=145 | 20.29 | 3.3 % | oui | 4 % |
| `fuhtcw` | organic | 25.60 · n=30 | 25.60 · n=23 | 27.17 | 5.8 % | oui | 40 % |
| `g0lph5` | conventional | 16.67 · n=319 | 16.71 · n=306 | 17.92 | 6.8 % | oui | 3 % |
| `g0lph5` | organic | 16.94 · n=115 | 16.94 · n=115 | 19.15 | 11.5 % | oui | 4 % |
| `g56l9d` | conventional | 4.36 · n=11 | 4.66 · n=6 | 5.72 | 18.5 % | oui | 91 % |
| `g56l9d` | organic | 7.34 · n=3 | 7.34 · n=3 | 7.54 | 2.7 % | oui | 67 % |
| `g6ngse` | conventional | 2.41 · n=83 | 2.25 · n=55 | 2.54 | 11.4 % | oui | 24 % |
| `g6ngse` | organic | 5.58 · n=15 | 5.58 · n=15 | 5.58 | 0.0 % | oui | 20 % |
| `g7zmx1` | conventional | 30.30 · n=7 | 30.30 · n=7 | 30.90 | 1.9 % | oui | 43 % |
| `gfo28q` | conventional | 2.47 · n=2 | 2.47 · n=2 | 2.47 | 0.0 % | oui | 50 % |
| `gfo28q` | organic | 2.87 · n=10 | 2.87 · n=10 | 2.79 | 2.9 % | oui | 30 % |
| `gk7kod` | conventional | 3.36 · n=33 | 3.36 · n=31 | 2.89 | 16.3 % | oui | 21 % |
| `gluv4i` | conventional | 3.01 · n=160 | 2.92 · n=125 | 2.80 | 4.3 % | oui | 9 % |
| `gluv4i` | organic | 4.38 · n=34 | 4.48 · n=29 | 4.38 | 2.3 % | oui | 29 % |
| `gnbf8z` | conventional | 12.50 · n=47 | 13.73 · n=18 | 16.27 | 15.6 % | oui | 60 % |
| `gnbf8z` | organic | 21.26 · n=2 | 21.26 · n=2 | 21.26 | 0.0 % | oui | 100 % |
| `go4nam` | conventional | 5.99 · n=2 | 5.99 · n=2 | 5.99 | 0.0 % | oui | 50 % |
| `gpeob7` | conventional | 1.68 · n=24 | 1.68 · n=15 | 1.68 | 0.0 % | oui | 46 % |
| `gpeob7` | organic | 1.16 · n=156 | 1.49 · n=63 | 1.65 | 9.7 % | oui | 23 % |
| `gzi2ry` | conventional | 2.86 · n=300 | 2.68 · n=238 | 2.56 | 4.7 % | oui | 8 % |
| `gzi2ry` | organic | 3.09 · n=49 | 3.09 · n=49 | 2.99 | 3.3 % | oui | 10 % |
| `h138n7` | conventional | 14.70 · n=206 | 13.66 · n=152 | 12.06 | 13.3 % | oui | 8 % |
| `h138n7` | organic | 13.93 · n=27 | 13.93 · n=27 | 14.32 | 2.7 % | oui | 19 % |
| `h1levi` | conventional | 6.00 · n=69 | 6.00 · n=67 | 6.48 | 7.4 % | oui | 10 % |
| `h1levi` | organic | 8.24 · n=16 | 8.24 · n=16 | 8.22 | 0.2 % | oui | 31 % |
| `h32yhh` | conventional | 31.30 · n=19 | 31.30 · n=19 | 35.75 | 12.4 % | oui | 21 % |
| `h3c8al` | conventional | 13.01 · n=340 | 13.59 · n=259 | 13.90 | 2.2 % | oui | 7 % |
| `h3c8al` | organic | 14.78 · n=176 | 14.95 · n=165 | 15.74 | 5.0 % | oui | 6 % |
| `h3g82r` | conventional | 15.16 · n=16 | 15.16 · n=16 | 14.53 | 4.3 % | oui | 19 % |
| `h3g82r` | organic | 14.16 · n=19 | 14.16 · n=19 | 14.18 | 0.1 % | oui | 16 % |
| `h4obe8` | conventional | 9.51 · n=42 | 9.51 · n=42 | 9.03 | 5.3 % | oui | 12 % |
| `h58dek` | conventional | 21.75 · n=13 | 20.80 · n=8 | 21.53 | 3.4 % | oui | 77 % |
| `h6thsp` | conventional | 9.44 · n=78 | 8.73 · n=50 | 8.23 | 6.1 % | oui | 21 % |
| `h6thsp` | organic | 20.56 · n=3 | 20.56 · n=3 | 19.76 | 4.0 % | oui | 67 % |
| `he3u48` | conventional | 69.88 · n=48 | 66.75 · n=39 | 47.65 | 40.1 % | non | 27 % |
| `he3u48` | organic | 97.50 · n=8 | 96.25 · n=5 | 97.50 | 1.3 % | oui | 100 % |
| `hgfa4e` | conventional | 1.10 · n=9 | 1.10 · n=9 | 1.10 | 0.0 % | oui | 11 % |
| `hgfa4e` | organic | 1.99 · n=5 | 1.99 · n=5 | 1.99 | 0.0 % | oui | 20 % |
| `hhdjkd` | conventional | 2.89 · n=22 | 2.79 · n=19 | 2.62 | 6.5 % | oui | 36 % |
| `hhkvfo` | conventional | 3.30 · n=21 | 3.30 · n=19 | 3.05 | 8.2 % | oui | 29 % |
| `hhkvfo` | organic | 5.38 · n=2 | 5.38 · n=2 | 5.38 | 0.0 % | oui | 100 % |
| `hk4zd0` | conventional | 5.95 · n=22 | 5.95 · n=22 | 5.95 | 0.0 % | oui | 5 % |
| `hlbwfd` | conventional | 4.55 · n=199 | 4.47 · n=121 | 4.46 | 0.2 % | oui | 10 % |
| `hlbwfd` | organic | 7.18 · n=57 | 7.17 · n=54 | 7.17 | 0.0 % | oui | 12 % |
| `hlx995` | conventional | 2.58 · n=1468 | 2.76 · n=1085 | 2.70 | 2.2 % | oui | 3 % |
| `hlx995` | organic | 3.81 · n=244 | 3.86 · n=220 | 3.90 | 1.0 % | oui | 7 % |
| `hok8fa` | conventional | 11.98 · n=11 | 11.98 · n=11 | 15.16 | 21.0 % | non | 45 % |
| `hok8fa` | organic | 12.66 · n=2 | 12.66 · n=2 | 12.66 | 0.0 % | oui | 100 % |
| `htp5ma` | conventional | 39.73 · n=46 | 39.33 · n=43 | 25.79 | 52.5 % | non | 17 % |
| `htp5ma` | organic | 56.86 · n=16 | 56.86 · n=16 | 56.75 | 0.2 % | oui | 31 % |
| `hxqhsf` | conventional | 17.52 · n=226 | 17.96 · n=194 | 18.37 | 2.2 % | oui | 6 % |
| `hxqhsf` | organic | 22.43 · n=20 | 22.43 · n=20 | 22.60 | 0.8 % | oui | 15 % |
| `hyp3th` | conventional | 4.85 · n=28 | 4.80 · n=27 | 4.79 | 0.2 % | oui | 21 % |
| `hyp3th` | organic | 7.78 · n=8 | 7.78 · n=8 | 7.80 | 0.3 % | oui | 25 % |
| `hz46f4` | conventional | 2.67 · n=4 | 2.67 · n=4 | 3.17 | 15.8 % | oui | 75 % |
| `hz46f4` | organic | 4.64 · n=8 | 4.64 · n=8 | 4.64 | 0.0 % | oui | 13 % |
| `hzwesd` | conventional | 1.55 · n=3 | 1.55 · n=3 | 1.29 | 20.2 % | non | 67 % |
| `hzwesd` | organic | 2.32 · n=114 | 2.35 · n=101 | 2.52 | 6.7 % | oui | 11 % |
| `i0x1yw` | conventional | 19.60 · n=13 | 19.60 · n=13 | 16.73 | 17.2 % | oui | 31 % |
| `i5hlq1` | conventional | 9.40 · n=417 | 10.25 · n=300 | 10.58 | 3.1 % | oui | 7 % |
| `i5hlq1` | organic | 16.37 · n=42 | 16.37 · n=38 | 15.57 | 5.1 % | oui | 19 % |
| `i6jlwm` | conventional | 2.99 · n=80 | 2.99 · n=79 | 2.99 | 0.0 % | oui | 8 % |
| `i6jlwm` | organic | 3.25 · n=56 | 3.25 · n=51 | 3.30 | 1.5 % | oui | 16 % |
| `i7dbn1` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `i7psri` | conventional | 3.97 · n=21 | 3.97 · n=19 | 2.89 | 37.4 % | non | 33 % |
| `i7psri` | organic | 2.81 · n=4 | 2.81 · n=4 | 2.81 | 0.0 % | oui | 25 % |
| `i8uddf` | conventional | 20.00 · n=89 | 20.00 · n=64 | 20.00 | 0.0 % | oui | 13 % |
| `ibn1yk` | conventional | 8.05 · n=14 | 8.05 · n=14 | 8.73 | 7.8 % | oui | 21 % |
| `ibtbnq` | conventional | 3.39 · n=101 | 3.49 · n=89 | 3.50 | 0.3 % | oui | 12 % |
| `ibtbnq` | organic | 4.95 · n=32 | 4.95 · n=32 | 4.99 | 0.8 % | oui | 16 % |
| `ich6gs` | conventional | 14.74 · n=44 | 14.53 · n=42 | 14.37 | 1.1 % | oui | 16 % |
| `ig2rla` | conventional | 11.00 · n=43 | 11.00 · n=43 | 10.52 | 4.6 % | oui | 12 % |
| `ihweq6` | conventional | 1.29 · n=58 | 1.29 · n=34 | 1.29 | 0.0 % | oui | 45 % |
| `ihweq6` | organic | 1.60 · n=16 | 1.60 · n=16 | 1.50 | 6.7 % | oui | 31 % |
| `ikdk3g` | conventional | 6.24 · n=24 | 6.24 · n=24 | 5.75 | 8.5 % | oui | 21 % |
| `ip42wi` | conventional | 6.15 · n=13 | 6.15 · n=13 | 6.05 | 1.7 % | oui | 15 % |
| `ique18` | conventional | 46.75 · n=42 | 45.75 · n=36 | 40.40 | 13.2 % | oui | 24 % |
| `ique18` | organic | 83.13 · n=8 | 83.13 · n=8 | 72.49 | 14.7 % | oui | 38 % |
| `ir893w` | conventional | 4.90 · n=268 | 5.75 · n=200 | 5.77 | 0.3 % | oui | 9 % |
| `ir893w` | organic | 11.26 · n=19 | 11.26 · n=19 | 11.26 | 0.0 % | oui | 26 % |
| `iwdje3` | conventional | 5.16 · n=141 | 4.08 · n=82 | 3.34 | 22.2 % | non | 21 % |
| `iwdje3` | organic | 7.40 · n=12 | 7.40 · n=12 | 7.69 | 3.8 % | oui | 25 % |
| `ix43bo` | conventional | 3.85 · n=23 | 3.85 · n=23 | 3.82 | 0.8 % | oui | 13 % |
| `ix43bo` | organic | 5.95 · n=19 | 5.95 · n=19 | 5.97 | 0.3 % | oui | 16 % |
| `izd01q` | conventional | 7.42 · n=16 | 6.63 · n=13 | 6.30 | 5.2 % | oui | 50 % |
| `j18saz` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `j1vp47` | conventional | 1.29 · n=33 | 1.37 · n=16 | 1.39 | 1.4 % | oui | 67 % |
| `j1vp47` | organic | 1.65 · n=7 | 1.65 · n=7 | 1.63 | 1.2 % | oui | 29 % |
| `j3mr9h` | conventional | 1.89 · n=8 | 1.89 · n=8 | 1.89 | 0.0 % | oui | 13 % |
| `j40pyf` | conventional | 59.46 · n=26 | 59.46 · n=26 | 52.37 | 13.5 % | oui | 19 % |
| `j40pyf` | organic | 107.14 · n=3 | 107.14 · n=3 | 85.81 | 24.9 % | non | 67 % |
| `j6m21g` | conventional | 19.09 · n=94 | 18.65 · n=89 | 16.94 | 10.1 % | oui | 11 % |
| `j6m21g` | organic | 20.38 · n=10 | 20.38 · n=7 | 24.83 | 17.9 % | oui | 80 % |
| `j6ngb8` | conventional | 16.65 · n=450 | 17.64 · n=352 | 17.11 | 3.1 % | oui | 6 % |
| `j6ngb8` | organic | 26.00 · n=5 | 26.00 · n=5 | 26.92 | 3.4 % | oui | 40 % |
| `j6ze18` | conventional | 0.94 · n=30 | 0.94 · n=30 | 0.99 | 5.1 % | oui | 7 % |
| `j6ze18` | organic | 0.79 · n=5 | 0.79 · n=5 | 0.79 | 0.0 % | oui | 20 % |
| `j7as8d` | conventional | 2.09 · n=2 | 2.09 · n=2 | 2.09 | 0.0 % | oui | 50 % |
| `j7as8d` | organic | 2.89 · n=13 | 2.89 · n=13 | 2.89 | 0.0 % | oui | 23 % |
| `j84olg` | conventional | 533.53 · n=6 | 533.53 · n=6 | 117.06 | 355.8 % | non | 50 % |
| `j8bbik` | conventional | 8.14 · n=2 | 8.14 · n=2 | 8.14 | 0.0 % | oui | 50 % |
| `j8bbik` | organic | 12.99 · n=5 | 12.99 · n=5 | 12.99 | 0.0 % | oui | 20 % |
| `jf0jf7` | conventional | 6.59 · n=252 | 6.27 · n=182 | 6.16 | 1.8 % | oui | 8 % |
| `jf0jf7` | organic | 9.16 · n=60 | 9.27 · n=54 | 9.48 | 2.2 % | oui | 15 % |
| `jjrwlj` | conventional | 14.70 · n=206 | 13.66 · n=152 | 12.06 | 13.3 % | oui | 8 % |
| `jjrwlj` | organic | 13.93 · n=27 | 13.93 · n=27 | 14.32 | 2.7 % | oui | 19 % |
| `joq11n` | conventional | 41.95 · n=27 | 41.95 · n=27 | 38.49 | 9.0 % | oui | 15 % |
| `jrqk2q` | conventional | 3.99 · n=3 | 3.99 · n=3 | 3.99 | 0.0 % | oui | 33 % |
| `jrqk2q` | organic | 2.89 · n=4 | 2.89 · n=4 | 2.89 | 0.0 % | oui | 25 % |
| `jrxvb9` | conventional | 17.91 · n=5 | 17.91 · n=5 | 17.91 | 0.0 % | oui | 60 % |
| `judtle` | conventional | 7.69 · n=42 | 7.69 · n=42 | 7.71 | 0.3 % | oui | 12 % |
| `judtle` | organic | 9.60 · n=5 | 9.60 · n=5 | 9.57 | 0.3 % | oui | 40 % |
| `jyius1` | conventional | 3.96 · n=230 | 3.53 · n=164 | 3.08 | 14.6 % | oui | 13 % |
| `jyius1` | organic | 5.60 · n=25 | 5.60 · n=25 | 5.41 | 3.5 % | oui | 16 % |
| `k1dfh3` | conventional | 11.06 · n=95 | 11.06 · n=93 | 11.06 | 0.0 % | oui | 6 % |
| `k1dfh3` | organic | 17.06 · n=10 | 17.06 · n=10 | 16.67 | 2.3 % | oui | 40 % |
| `k2uthk` | conventional | 25.20 · n=13 | 26.00 · n=9 | 22.07 | 17.8 % | oui | 69 % |
| `k2uthk` | organic | 22.56 · n=8 | 22.56 · n=8 | 22.63 | 0.3 % | oui | 25 % |
| `k3bg0l` | conventional | 2.80 · n=5 | 2.80 · n=5 | 2.89 | 3.1 % | oui | 40 % |
| `k3hbhs` | conventional | 4.86 · n=283 | 5.02 · n=185 | 4.77 | 5.2 % | oui | 7 % |
| `k3hbhs` | organic | 7.48 · n=74 | 7.48 · n=71 | 7.57 | 1.2 % | oui | 9 % |
| `k6injl` | conventional | 9.95 · n=10 | 9.95 · n=10 | 9.50 | 4.7 % | oui | 30 % |
| `k6zm70` | conventional | 5.95 · n=31 | 5.79 · n=30 | 5.21 | 11.1 % | oui | 19 % |
| `k6zm70` | organic | 10.10 · n=2 | 10.10 · n=2 | 10.10 | 0.0 % | oui | 100 % |
| `k8dala` | conventional | 4.40 · n=27 | 5.00 · n=20 | 5.14 | 2.7 % | oui | 44 % |
| `k8dala` | organic | 9.09 · n=26 | 6.20 · n=20 | 5.72 | 8.4 % | oui | 42 % |
| `kg0mr1` | conventional | 3.54 · n=808 | 3.48 · n=514 | 3.16 | 10.1 % | oui | 3 % |
| `kg0mr1` | organic | 5.47 · n=88 | 5.61 · n=54 | 5.64 | 0.5 % | oui | 23 % |
| `khdlkd` | conventional | 2.76 · n=121 | 3.28 · n=50 | 3.30 | 0.6 % | oui | 38 % |
| `khdlkd` | organic | 8.34 · n=8 | 8.34 · n=8 | 7.82 | 6.6 % | oui | 38 % |
| `km927d` | conventional | 15.16 · n=2 | 15.16 · n=2 | 15.16 | 0.0 % | oui | 100 % |
| `km927d` | organic | 11.80 · n=11 | 11.80 · n=11 | 11.80 | 0.0 % | oui | 27 % |
| `kmq1zb` | conventional | 11.36 · n=890 | 11.96 · n=582 | 11.66 | 2.6 % | oui | 5 % |
| `kmq1zb` | organic | 13.36 · n=106 | 13.36 · n=104 | 13.40 | 0.3 % | oui | 6 % |
| `kndzid` | conventional | 11.27 · n=58 | 11.27 · n=58 | 11.27 | 0.0 % | oui | 5 % |
| `kndzid` | organic | 13.24 · n=11 | 13.24 · n=11 | 13.60 | 2.6 % | oui | 18 % |
| `kp0srn` | conventional | 4.85 · n=28 | 4.80 · n=27 | 4.79 | 0.2 % | oui | 21 % |
| `kp0srn` | organic | 7.78 · n=8 | 7.78 · n=8 | 7.80 | 0.3 % | oui | 25 % |
| `kpwakb` | organic | 48.28 · n=2 | 48.28 · n=2 | 48.28 | 0.0 % | oui | 50 % |
| `ks3ocl` | conventional | 10.48 · n=606 | 10.03 · n=204 | 9.68 | 3.6 % | oui | 11 % |
| `ks3ocl` | organic | 15.57 · n=219 | 16.26 · n=151 | 16.23 | 0.2 % | oui | 11 % |
| `kzomvp` | conventional | 29.85 · n=2 | 29.85 · n=2 | 29.85 | 0.0 % | oui | 100 % |
| `l0yikk` | conventional | 1.29 · n=57 | 1.29 · n=34 | 1.29 | 0.0 % | oui | 46 % |
| `l0yikk` | organic | 1.60 · n=15 | 1.60 · n=15 | 1.50 | 6.7 % | oui | 33 % |
| `l1e82o` | conventional | 23.64 · n=5 | 23.64 · n=5 | 26.32 | 10.2 % | oui | 40 % |
| `l1e82o` | organic | 17.00 · n=5 | 17.00 · n=5 | 15.70 | 8.3 % | oui | 40 % |
| `l33ljf` | conventional | 3.09 · n=14 | 3.09 · n=14 | 3.09 | 0.0 % | oui | 14 % |
| `l33ljf` | organic | 2.79 · n=2 | 2.79 · n=2 | 2.79 | 0.0 % | oui | 100 % |
| `l3esgp` | conventional | 66.97 · n=8 | 66.97 · n=8 | 63.77 | 5.0 % | oui | 50 % |
| `l3esgp` | organic | 75.50 · n=4 | 75.50 · n=4 | 77.13 | 2.1 % | oui | 75 % |
| `l3fs10` | conventional | 2.95 · n=49 | 2.95 · n=49 | 2.95 | 0.0 % | oui | 10 % |
| `l3fs10` | organic | 3.95 · n=30 | 4.19 · n=25 | 4.49 | 6.7 % | oui | 33 % |
| `l5p1a5` | conventional | 1.29 · n=44 | 1.29 · n=44 | 1.40 | 7.9 % | oui | 9 % |
| `l5p1a5` | organic | 1.95 · n=34 | 1.95 · n=34 | 1.97 | 1.0 % | oui | 15 % |
| `l5w2jl` | conventional | 4.40 · n=10 | 4.40 · n=10 | 4.61 | 4.6 % | oui | 50 % |
| `l5w2jl` | organic | 6.14 · n=4 | 6.14 · n=4 | 6.14 | 0.0 % | oui | 100 % |
| `l5wy0o` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `l8clfd` | conventional | 5.91 · n=113 | 5.82 · n=89 | 5.82 | 0.0 % | oui | 13 % |
| `l8clfd` | organic | 7.38 · n=16 | 7.38 · n=16 | 7.30 | 1.1 % | oui | 25 % |
| `l9h5zr` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `laq4wn` | conventional | 17.55 · n=90 | 18.29 · n=76 | 18.45 | 0.9 % | oui | 21 % |
| `ldfjmr` | conventional | 3.00 · n=297 | 2.95 · n=271 | 2.69 | 9.7 % | oui | 3 % |
| `ldfjmr` | organic | 2.97 · n=48 | 2.97 · n=48 | 3.15 | 5.7 % | oui | 8 % |
| `lhdqvi` | organic | 17.31 · n=9 | 17.31 · n=9 | 19.11 | 9.4 % | oui | 33 % |
| `lire4e` | conventional | 28.93 · n=5 | 28.93 · n=5 | 19.86 | 45.7 % | non | 80 % |
| `lk4tk0` | conventional | 7.76 · n=17 | 8.06 · n=14 | 8.06 | 0.0 % | oui | 47 % |
| `lkwgh4` | conventional | 14.72 · n=16 | 14.72 · n=16 | 15.48 | 4.9 % | oui | 19 % |
| `lkwgh4` | organic | 8.95 · n=3 | 8.95 · n=3 | 8.95 | 0.0 % | oui | 100 % |
| `lm7zqh` | conventional | 9.25 · n=4 | 9.25 · n=4 | 2.59 | 257.1 % | non | 50 % |
| `lmav2h` | conventional | 102.50 · n=173 | 102.64 · n=172 | 103.27 | 0.6 % | oui | 3 % |
| `lmav2h` | organic | 49.75 · n=2 | 49.75 · n=2 | 49.75 | 0.0 % | oui | 100 % |
| `lny16c` | conventional | 1.40 · n=120 | 1.75 · n=69 | 1.85 | 5.4 % | oui | 33 % |
| `lu4rod` | conventional | 19.57 · n=14 | 19.57 · n=14 | 16.83 | 16.3 % | oui | 29 % |
| `ludsgj` | conventional | 3.87 · n=42 | 3.75 · n=39 | 3.99 | 6.0 % | oui | 19 % |
| `ludsgj` | organic | 5.95 · n=15 | 5.95 · n=15 | 5.95 | 0.0 % | oui | 33 % |
| `lwj6za` | conventional | 12.30 · n=22 | 12.30 · n=20 | 12.40 | 0.8 % | oui | 32 % |
| `lz3awd` | conventional | 12.85 · n=179 | 12.85 · n=101 | 12.37 | 3.9 % | oui | 22 % |
| `lz3awd` | organic | 20.15 · n=20 | 20.31 · n=19 | 20.31 | 0.0 % | oui | 30 % |
| `m2z4tw` | conventional | 4.99 · n=15 | 4.99 · n=15 | 4.99 | 0.0 % | oui | 7 % |
| `m2z4tw` | organic | 7.70 · n=8 | 7.70 · n=8 | 7.24 | 6.4 % | oui | 25 % |
| `m5dxyo` | conventional | 13.45 · n=52 | 15.56 · n=45 | 15.56 | 0.0 % | oui | 23 % |
| `m5dxyo` | organic | 20.83 · n=18 | 20.83 · n=18 | 20.83 | 0.0 % | oui | 22 % |
| `m5zboz` | conventional | 48.44 · n=4 | 48.44 · n=4 | 48.44 | 0.0 % | oui | 100 % |
| `m8rseq` | organic | 155.00 · n=3 | 155.00 · n=3 | 148.63 | 4.3 % | oui | 67 % |
| `mck2wl` | conventional | 6.75 · n=115 | 6.80 · n=73 | 7.44 | 8.6 % | oui | 20 % |
| `mck2wl` | organic | 8.46 · n=12 | 8.36 · n=8 | 8.46 | 1.2 % | oui | 75 % |
| `mckmta` | conventional | 4.79 · n=16 | 4.79 · n=16 | 4.99 | 4.0 % | oui | 13 % |
| `mckmta` | organic | 10.00 · n=2 | 10.00 · n=2 | 10.00 | 0.0 % | oui | 100 % |
| `mdoij4` | conventional | 1.99 · n=25 | 2.27 · n=22 | 2.39 | 5.0 % | oui | 32 % |
| `mdoij4` | organic | 2.04 · n=12 | 2.04 · n=12 | 1.99 | 2.5 % | oui | 17 % |
| `mesg7t` | conventional | 7.82 · n=24 | 7.82 · n=24 | 7.84 | 0.3 % | oui | 17 % |
| `mfjyx5` | conventional | 8.11 · n=3 | 8.11 · n=3 | 8.25 | 1.7 % | oui | 67 % |
| `mhsals` | conventional | 3.99 · n=21 | 3.99 · n=21 | 3.99 | 0.0 % | oui | 5 % |
| `mhsals` | organic | 4.95 · n=19 | 4.95 · n=19 | 4.99 | 0.8 % | oui | 11 % |
| `mkttuh` | conventional | 4.36 · n=39 | 4.76 · n=29 | 5.40 | 11.9 % | oui | 26 % |
| `mkttuh` | organic | 10.17 · n=8 | 10.17 · n=8 | 7.90 | 28.7 % | non | 38 % |
| `mltl42` | conventional | 2.46 · n=157 | 2.51 · n=82 | 2.51 | 0.0 % | oui | 22 % |
| `mltl42` | organic | 4.50 · n=5 | 4.50 · n=5 | 4.98 | 9.6 % | oui | 60 % |
| `mlukbi` | conventional | 2.49 · n=10 | 2.49 · n=10 | 2.49 | 0.0 % | oui | 10 % |
| `mlukbi` | organic | 2.95 · n=3 | 2.95 · n=3 | 2.95 | 0.0 % | oui | 33 % |
| `mmvfvp` | organic | 31.66 · n=12 | 31.66 · n=12 | 31.66 | 0.0 % | oui | 33 % |
| `mo4efz` | conventional | 13.56 · n=14 | 13.56 · n=14 | 13.90 | 2.4 % | oui | 14 % |
| `mo4efz` | organic | 14.16 · n=19 | 14.16 · n=19 | 14.18 | 0.1 % | oui | 16 % |
| `mr7sd5` | conventional | 12.71 · n=12 | 12.71 · n=12 | 13.00 | 2.2 % | oui | 17 % |
| `mr7sd5` | organic | 18.38 · n=2 | 18.38 · n=2 | 18.38 | 0.0 % | oui | 50 % |
| `msyocm` | conventional | 62.22 · n=34 | 57.14 · n=27 | 64.78 | 11.8 % | oui | 29 % |
| `msyocm` | organic | 95.43 · n=5 | 95.43 · n=5 | 107.00 | 10.8 % | oui | 40 % |
| `mt0iyq` | conventional | 14.61 · n=12 | 14.61 · n=12 | 14.61 | 0.0 % | oui | 8 % |
| `mt22ff` | conventional | 1.27 · n=2 | 1.27 · n=2 | 1.27 | 0.0 % | oui | 50 % |
| `mt22ff` | organic | 1.92 · n=2 | 1.92 · n=2 | 1.92 | 0.0 % | oui | 50 % |
| `mv18mg` | conventional | 12.90 · n=98 | 16.20 · n=68 | 16.20 | 0.0 % | oui | 26 % |
| `mwavdx` | conventional | 10.49 · n=8 | 10.49 · n=8 | 10.49 | 0.0 % | oui | 13 % |
| `mwrts8` | conventional | 3.89 · n=26 | 3.79 · n=23 | 3.69 | 2.7 % | oui | 31 % |
| `mwrts8` | organic | 3.85 · n=4 | 3.85 · n=4 | 3.85 | 0.0 % | oui | 25 % |
| `mxub21` | conventional | 11.12 · n=435 | 11.96 · n=272 | 11.78 | 1.5 % | oui | 11 % |
| `mxub21` | organic | 13.16 · n=43 | 13.16 · n=41 | 13.40 | 1.8 % | oui | 14 % |
| `mz93p4` | conventional | 14.95 · n=15 | 14.95 · n=15 | 14.95 | 0.0 % | oui | 7 % |
| `n1vs7d` | conventional | 4.95 · n=25 | 4.95 · n=25 | 4.95 | 0.0 % | oui | 8 % |
| `n1vs7d` | organic | 7.97 · n=12 | 7.97 · n=12 | 7.97 | 0.0 % | oui | 8 % |
| `n3rggt` | conventional | 9.84 · n=75 | 8.68 · n=57 | 9.72 | 10.7 % | oui | 13 % |
| `n818be` | conventional | 64.50 · n=21 | 64.50 · n=21 | 65.00 | 0.8 % | oui | 19 % |
| `n818be` | organic | 156.25 · n=3 | 156.25 · n=3 | 156.25 | 0.0 % | oui | 33 % |
| `n85gmi` | conventional | 3.06 · n=106 | 3.06 · n=92 | 2.89 | 5.9 % | oui | 12 % |
| `n85gmi` | organic | 5.02 · n=42 | 4.97 · n=40 | 4.99 | 0.4 % | oui | 14 % |
| `n8iflg` | conventional | 1.49 · n=3 | 1.49 · n=3 | 1.49 | 0.0 % | oui | 33 % |
| `n8iflg` | organic | 2.90 · n=7 | 2.90 · n=7 | 2.90 | 0.0 % | oui | 14 % |
| `n8zdhc` | conventional | 2.20 · n=7 | 2.20 · n=7 | 2.20 | 0.0 % | oui | 14 % |
| `n8zdhc` | organic | 2.95 · n=11 | 2.95 · n=11 | 2.92 | 1.0 % | oui | 18 % |
| `n99nt2` | conventional | 4.99 · n=30 | 4.99 · n=30 | 4.99 | 0.0 % | oui | 7 % |
| `n99nt2` | organic | 9.98 · n=6 | 9.98 · n=6 | 9.98 | 0.0 % | oui | 17 % |
| `ndu75n` | conventional | 2.97 · n=32 | 2.97 · n=32 | 2.94 | 1.0 % | oui | 6 % |
| `ndu75n` | organic | 4.29 · n=25 | 4.29 · n=25 | 4.35 | 1.4 % | oui | 16 % |
| `nev77b` | conventional | 23.83 · n=32 | 23.60 · n=29 | 23.57 | 0.1 % | oui | 22 % |
| `nev77b` | organic | 21.38 · n=4 | 21.38 · n=4 | 20.00 | 6.9 % | oui | 50 % |
| `nf05n7` | conventional | 58.09 · n=30 | 51.56 · n=21 | 38.90 | 32.5 % | non | 43 % |
| `nf05n7` | organic | 70.50 · n=8 | 70.50 · n=8 | 75.83 | 7.0 % | oui | 50 % |
| `ngl32x` | conventional | 18.85 · n=68 | 19.65 · n=59 | 18.67 | 5.2 % | oui | 12 % |
| `niic2i` | conventional | 21.65 · n=96 | 21.65 · n=96 | 21.45 | 0.9 % | oui | 5 % |
| `niic2i` | organic | 25.33 · n=5 | 25.33 · n=5 | 25.33 | 0.0 % | oui | 20 % |
| `nj4357` | conventional | 17.30 · n=30 | 17.30 · n=30 | 18.06 | 4.2 % | oui | 17 % |
| `nj4357` | organic | 17.13 · n=3 | 17.13 · n=3 | 18.60 | 7.9 % | oui | 67 % |
| `njgchn` | conventional | 3.39 · n=64 | 3.36 · n=59 | 2.79 | 20.4 % | non | 13 % |
| `njgchn` | organic | 5.40 · n=19 | 5.44 · n=18 | 5.50 | 1.1 % | oui | 32 % |
| `nl2s2n` | conventional | 2.45 · n=14 | 2.45 · n=14 | 2.49 | 1.6 % | oui | 14 % |
| `nl2s2n` | organic | 2.99 · n=9 | 2.99 · n=9 | 2.99 | 0.0 % | oui | 33 % |
| `nlcs1b` | conventional | 18.17 · n=103 | 17.91 · n=97 | 16.75 | 6.9 % | oui | 10 % |
| `nlcs1b` | organic | 20.38 · n=10 | 20.38 · n=7 | 24.83 | 17.9 % | oui | 80 % |
| `nml8fs` | conventional | 2.99 · n=24 | 2.99 · n=24 | 2.99 | 0.0 % | oui | 8 % |
| `nml8fs` | organic | 2.95 · n=18 | 2.95 · n=18 | 2.95 | 0.0 % | oui | 22 % |
| `nnkg8f` | conventional | 155.38 · n=19 | 130.00 · n=13 | 160.03 | 18.8 % | oui | 58 % |
| `np0cbk` | conventional | 29.65 · n=156 | 29.80 · n=148 | 27.00 | 10.4 % | oui | 6 % |
| `ntv7i3` | conventional | 1.69 · n=11 | 1.69 · n=11 | 1.69 | 0.0 % | oui | 9 % |
| `ntv7i3` | organic | 4.40 · n=3 | 4.40 · n=3 | 4.40 | 0.0 % | oui | 33 % |
| `nvzduo` | conventional | 5.91 · n=113 | 5.82 · n=89 | 5.82 | 0.0 % | oui | 13 % |
| `nvzduo` | organic | 7.38 · n=16 | 7.38 · n=16 | 7.30 | 1.1 % | oui | 25 % |
| `nxk1ar` | organic | 6.11 · n=2 | 6.11 · n=2 | 6.11 | 0.0 % | oui | 100 % |
| `nz839c` | conventional | 6.50 · n=34 | 6.50 · n=34 | 6.99 | 7.0 % | oui | 9 % |
| `nz839c` | organic | 9.97 · n=22 | 9.97 · n=22 | 9.99 | 0.2 % | oui | 23 % |
| `nz97kr` | conventional | 10.03 · n=42 | 9.77 · n=41 | 10.30 | 5.1 % | oui | 14 % |
| `nz97kr` | organic | 12.10 · n=4 | 12.10 · n=4 | 12.10 | 0.0 % | oui | 50 % |
| `o142ng` | conventional | 2.95 · n=45 | 3.06 · n=39 | 3.26 | 6.1 % | oui | 18 % |
| `o142ng` | organic | 4.91 · n=52 | 4.64 · n=41 | 5.23 | 11.3 % | oui | 17 % |
| `o2eixm` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `o627mw` | organic | 7.98 · n=11 | 7.98 · n=11 | 7.87 | 1.4 % | oui | 27 % |
| `o6snoi` | conventional | 13.95 · n=2 | 13.95 · n=2 | 13.95 | 0.0 % | oui | 50 % |
| `oa85mx` | conventional | 2.44 · n=7 | 2.44 · n=7 | 2.44 | 0.0 % | oui | 29 % |
| `oa85mx` | organic | 3.69 · n=15 | 3.69 · n=15 | 3.60 | 2.5 % | oui | 20 % |
| `ob3net` | conventional | 16.42 · n=36 | 16.58 · n=33 | 18.64 | 11.1 % | oui | 19 % |
| `oe4cqe` | conventional | 27.12 · n=4 | 27.12 · n=4 | 25.20 | 7.6 % | oui | 75 % |
| `ogtomg` | conventional | 3.28 · n=62 | 3.35 · n=32 | 3.38 | 0.9 % | oui | 39 % |
| `ogtomg` | organic | 8.34 · n=6 | 8.34 · n=6 | 7.82 | 6.6 % | oui | 50 % |
| `omf24t` | conventional | 5.17 · n=19 | 5.12 · n=15 | 5.12 | 0.0 % | oui | 47 % |
| `omf24t` | organic | 4.97 · n=35 | 4.97 · n=34 | 4.60 | 8.0 % | oui | 17 % |
| `on84nb` | conventional | 3.00 · n=12 | 3.00 · n=12 | 3.00 | 0.0 % | oui | 8 % |
| `onfvly` | conventional | 12.50 · n=201 | 14.16 · n=144 | 14.56 | 2.7 % | oui | 19 % |
| `onfvly` | organic | 14.96 · n=3 | 14.96 · n=3 | 18.72 | 20.1 % | non | 67 % |
| `opblzb` | conventional | 4.36 · n=109 | 4.38 · n=104 | 4.39 | 0.2 % | oui | 6 % |
| `opblzb` | organic | 5.29 · n=68 | 5.60 · n=66 | 5.88 | 4.8 % | oui | 9 % |
| `oskdzx` | conventional | 14.96 · n=6 | 14.96 · n=6 | 14.96 | 0.0 % | oui | 33 % |
| `oskdzx` | organic | 20.00 · n=5 | 20.00 · n=5 | 19.49 | 2.6 % | oui | 40 % |
| `ovewgk` | conventional | 2.80 · n=29 | 2.40 · n=26 | 1.93 | 24.4 % | non | 24 % |
| `ovewgk` | organic | 4.00 · n=77 | 3.99 · n=70 | 4.02 | 0.7 % | oui | 13 % |
| `owsv5m` | conventional | 6.50 · n=19 | 6.50 · n=19 | 5.75 | 13.0 % | oui | 11 % |
| `owsv5m` | organic | 5.95 · n=25 | 5.95 · n=25 | 6.55 | 9.2 % | oui | 12 % |
| `oxiae3` | conventional | 13.92 · n=30 | 11.94 · n=19 | 12.38 | 3.6 % | oui | 53 % |
| `oyfglz` | conventional | 63.33 · n=5 | 63.33 · n=5 | 78.90 | 19.7 % | oui | 60 % |
| `oyfglz` | organic | 119.60 · n=3 | 119.60 · n=3 | 119.60 | 0.0 % | oui | 100 % |
| `oygozr` | organic | 7.45 · n=18 | 7.45 · n=18 | 7.43 | 0.3 % | oui | 17 % |
| `oyjc63` | conventional | 7.82 · n=24 | 7.82 · n=24 | 7.84 | 0.3 % | oui | 17 % |
| `p1kujv` | conventional | 106.82 · n=40 | 106.82 · n=40 | 105.37 | 1.4 % | oui | 13 % |
| `p1kujv` | organic | 138.57 · n=5 | 138.57 · n=5 | 144.29 | 4.0 % | oui | 40 % |
| `p1unld` | conventional | 17.00 · n=163 | 16.68 · n=112 | 17.13 | 2.6 % | oui | 12 % |
| `p1unld` | organic | 31.67 · n=9 | 34.44 · n=7 | 34.44 | 0.0 % | oui | 78 % |
| `p54w0z` | conventional | 9.54 · n=3 | 9.54 · n=3 | 19.77 | 51.7 % | non | 67 % |
| `p54w0z` | organic | 21.58 · n=17 | 21.58 · n=17 | 21.45 | 0.6 % | oui | 24 % |
| `pbo6jk` | conventional | 4.99 · n=15 | 4.99 · n=15 | 4.99 | 0.0 % | oui | 7 % |
| `pbo6jk` | organic | 7.70 · n=8 | 7.70 · n=8 | 7.24 | 6.4 % | oui | 25 % |
| `pbydyr` | conventional | 12.93 · n=4 | 12.93 · n=4 | 12.60 | 2.6 % | oui | 50 % |
| `pbydyr` | organic | 14.03 · n=10 | 14.03 · n=10 | 14.11 | 0.6 % | oui | 30 % |
| `pdrpau` | conventional | 6.13 · n=220 | 6.13 · n=176 | 6.13 | 0.0 % | oui | 10 % |
| `pdrpau` | organic | 10.20 · n=4 | 10.20 · n=4 | 10.20 | 0.0 % | oui | 50 % |
| `pgb7lh` | conventional | 17.12 · n=8 | 17.12 · n=8 | 17.12 | 0.0 % | oui | 38 % |
| `phv1to` | conventional | 3.74 · n=23 | 3.56 · n=21 | 3.41 | 4.4 % | oui | 30 % |
| `pr1fiu` | conventional | 28.53 · n=56 | 28.16 · n=54 | 28.25 | 0.3 % | oui | 13 % |
| `pr1fiu` | organic | 37.21 · n=8 | 37.21 · n=8 | 37.53 | 0.9 % | oui | 25 % |
| `pss0bn` | conventional | 17.85 · n=15 | 17.85 · n=15 | 17.75 | 0.6 % | oui | 27 % |
| `pss0bn` | organic | 47.88 · n=26 | 48.00 · n=25 | 48.18 | 0.4 % | oui | 23 % |
| `psu3gg` | conventional | 3.60 · n=28 | 3.60 · n=24 | 5.90 | 39.0 % | non | 29 % |
| `psu3gg` | organic | 10.72 · n=2 | 10.72 · n=2 | 10.72 | 0.0 % | oui | 50 % |
| `pvc3gi` | conventional | 2.71 · n=24 | 2.67 · n=15 | 2.73 | 2.2 % | oui | 58 % |
| `pvc3gi` | organic | 4.13 · n=2 | 4.13 · n=2 | 4.13 | 0.0 % | oui | 100 % |
| `pvia1r` | conventional | 15.80 · n=8 | 15.80 · n=8 | 16.25 | 2.8 % | oui | 63 % |
| `pxtrie` | conventional | 5.92 · n=6 | 5.92 · n=6 | 4.58 | 29.3 % | non | 83 % |
| `q28bck` | conventional | 32.83 · n=6 | 32.83 · n=6 | 34.90 | 5.9 % | oui | 67 % |
| `q33x0k` | conventional | 7.28 · n=189 | 8.20 · n=121 | 8.13 | 0.9 % | oui | 19 % |
| `q33x0k` | organic | 15.22 · n=35 | 15.48 · n=34 | 15.75 | 1.7 % | oui | 17 % |
| `q3efpw` | conventional | 27.17 · n=18 | 27.17 · n=18 | 23.75 | 14.4 % | oui | 17 % |
| `q6h1hp` | conventional | 5.39 · n=10 | 5.39 · n=10 | 5.39 | 0.0 % | oui | 10 % |
| `q6t705` | conventional | 7.46 · n=36 | 7.52 · n=33 | 6.72 | 11.9 % | oui | 19 % |
| `q6t705` | organic | 10.20 · n=5 | 10.20 · n=5 | 10.20 | 0.0 % | oui | 40 % |
| `q7adw3` | conventional | 17.02 · n=42 | 16.91 · n=28 | 16.91 | 0.0 % | oui | 31 % |
| `q7adw3` | organic | 33.52 · n=3 | 33.52 · n=3 | 33.52 | 0.0 % | oui | 100 % |
| `q890ia` | conventional | 14.95 · n=15 | 14.95 · n=15 | 14.95 | 0.0 % | oui | 7 % |
| `q936bv` | conventional | 27.20 · n=53 | 28.33 · n=43 | 29.00 | 2.3 % | oui | 21 % |
| `q936bv` | organic | 35.04 · n=10 | 35.04 · n=10 | 44.12 | 20.6 % | non | 30 % |
| `qemlqs` | conventional | 7.92 · n=109 | 7.70 · n=93 | 7.18 | 7.2 % | oui | 12 % |
| `qemlqs` | organic | 9.50 · n=39 | 9.54 · n=35 | 9.78 | 2.5 % | oui | 21 % |
| `qiji6w` | conventional | 4.86 · n=283 | 5.02 · n=185 | 4.77 | 5.2 % | oui | 7 % |
| `qiji6w` | organic | 7.48 · n=74 | 7.48 · n=71 | 7.57 | 1.2 % | oui | 9 % |
| `qikzlk` | conventional | 11.25 · n=47 | 11.25 · n=47 | 12.25 | 8.2 % | oui | 11 % |
| `qqc6u0` | conventional | 20.26 · n=116 | 20.72 · n=97 | 22.30 | 7.1 % | oui | 11 % |
| `qqc6u0` | organic | 27.40 · n=12 | 27.40 · n=12 | 27.50 | 0.4 % | oui | 33 % |
| `qr5k9j` | conventional | 54.27 · n=2 | 54.27 · n=2 | 54.27 | 0.0 % | oui | 50 % |
| `r6792n` | conventional | 8.00 · n=55 | 10.92 · n=34 | 13.80 | 20.9 % | non | 29 % |
| `r6792n` | organic | 20.08 · n=15 | 20.08 · n=15 | 20.72 | 3.1 % | oui | 27 % |
| `r6q0pt` | conventional | 2.49 · n=154 | 2.44 · n=142 | 2.30 | 6.1 % | oui | 7 % |
| `r6q0pt` | organic | 2.75 · n=75 | 2.77 · n=73 | 2.73 | 1.5 % | oui | 9 % |
| `r7zz4s` | conventional | 4.22 · n=2 | 4.22 · n=2 | 4.22 | 0.0 % | oui | 50 % |
| `rcbo9g` | conventional | 9.42 · n=73 | 8.95 · n=70 | 8.85 | 1.1 % | oui | 10 % |
| `rdw6xn` | conventional | 8.84 · n=11 | 8.84 · n=11 | 5.43 | 62.8 % | non | 45 % |
| `rdw6xn` | organic | 9.56 · n=8 | 9.56 · n=7 | 9.56 | 0.0 % | oui | 75 % |
| `rfa985` | conventional | 13.18 · n=35 | 13.18 · n=35 | 14.60 | 9.7 % | oui | 14 % |
| `rfa985` | organic | 33.77 · n=4 | 33.77 · n=4 | 33.77 | 0.0 % | oui | 25 % |
| `rgt7s4` | conventional | 51.84 · n=33 | 51.71 · n=32 | 35.39 | 46.1 % | non | 18 % |
| `rgt7s4` | organic | 65.43 · n=8 | 65.43 · n=8 | 63.08 | 3.7 % | oui | 38 % |
| `rjm0v6` | conventional | 3.04 · n=18 | 3.04 · n=18 | 3.09 | 1.6 % | oui | 11 % |
| `rk54ar` | conventional | 95.17 · n=46 | 93.17 · n=32 | 91.50 | 1.8 % | oui | 39 % |
| `rk54ar` | organic | 123.33 · n=5 | 123.33 · n=5 | 123.33 | 0.0 % | oui | 100 % |
| `rl1e9p` | conventional | 4.25 · n=21 | 4.25 · n=21 | 4.49 | 5.3 % | oui | 10 % |
| `rl1e9p` | organic | 5.70 · n=10 | 5.70 · n=10 | 5.25 | 8.6 % | oui | 20 % |
| `rmgr7l` | conventional | 25.16 · n=34 | 23.72 · n=32 | 19.30 | 22.9 % | non | 21 % |
| `rmgr7l` | organic | 29.90 · n=9 | 29.90 · n=9 | 33.27 | 10.1 % | oui | 33 % |
| `rn44lx` | conventional | 17.95 · n=6 | 17.95 · n=6 | 16.66 | 7.7 % | oui | 33 % |
| `rniow3` | conventional | 4.25 · n=21 | 4.25 · n=21 | 4.49 | 5.3 % | oui | 10 % |
| `rniow3` | organic | 5.70 · n=10 | 5.70 · n=10 | 5.25 | 8.6 % | oui | 20 % |
| `rqmasf` | conventional | 9.86 · n=101 | 9.98 · n=85 | 11.03 | 9.5 % | oui | 11 % |
| `rqmasf` | organic | 10.60 · n=7 | 10.60 · n=7 | 11.24 | 5.7 % | oui | 29 % |
| `rtavky` | conventional | 2.86 · n=26 | 2.86 · n=26 | 2.89 | 1.0 % | oui | 12 % |
| `rtavky` | organic | 3.10 · n=22 | 3.10 · n=22 | 3.35 | 7.5 % | oui | 23 % |
| `ruvnjp` | conventional | 8.35 · n=42 | 8.35 · n=42 | 9.45 | 11.6 % | oui | 7 % |
| `ruvnjp` | organic | 10.50 · n=12 | 10.50 · n=12 | 10.25 | 2.4 % | oui | 17 % |
| `rv1rfv` | conventional | 17.06 · n=2 | 17.06 · n=2 | 17.06 | 0.0 % | oui | 100 % |
| `ryxwf0` | conventional | 8.45 · n=8 | 8.45 · n=8 | 8.45 | 0.0 % | oui | 13 % |
| `ryxwf0` | organic | 11.99 · n=3 | 11.99 · n=3 | 11.99 | 0.0 % | oui | 33 % |
| `s0hv5y` | conventional | 5.17 · n=19 | 5.12 · n=15 | 5.12 | 0.0 % | oui | 47 % |
| `s0hv5y` | organic | 4.97 · n=35 | 4.97 · n=34 | 4.60 | 8.0 % | oui | 17 % |
| `s0sjb1` | organic | 6.79 · n=22 | 6.13 · n=21 | 7.35 | 16.6 % | oui | 27 % |
| `s2mgp0` | conventional | 3.12 · n=42 | 3.00 · n=33 | 3.09 | 2.9 % | oui | 29 % |
| `s2mgp0` | organic | 4.69 · n=14 | 4.56 · n=13 | 4.46 | 2.2 % | oui | 43 % |
| `s4vjqq` | conventional | 12.93 · n=4 | 12.93 · n=4 | 12.60 | 2.6 % | oui | 50 % |
| `s4vjqq` | organic | 14.03 · n=10 | 14.03 · n=10 | 14.11 | 0.6 % | oui | 30 % |
| `s60hol` | conventional | 15.21 · n=51 | 15.21 · n=51 | 17.61 | 13.6 % | oui | 8 % |
| `s60hol` | organic | 29.95 · n=25 | 29.95 · n=25 | 29.05 | 3.1 % | oui | 16 % |
| `s80bet` | conventional | 2.14 · n=13 | 2.14 · n=12 | 5.35 | 60.0 % | non | 46 % |
| `s80bet` | organic | 6.78 · n=25 | 6.78 · n=25 | 6.78 | 0.0 % | oui | 16 % |
| `s8j4ff` | organic | 1.95 · n=3 | 1.95 · n=3 | 1.95 | 0.0 % | oui | 33 % |
| `s8kuh9` | conventional | 11.77 · n=40 | 16.76 · n=32 | 19.92 | 15.9 % | oui | 28 % |
| `s8kuh9` | organic | 13.83 · n=3 | 13.83 · n=3 | 14.39 | 3.9 % | oui | 67 % |
| `sapd2n` | conventional | 2.44 · n=7 | 2.44 · n=7 | 2.44 | 0.0 % | oui | 29 % |
| `sapd2n` | organic | 3.69 · n=15 | 3.69 · n=15 | 3.60 | 2.5 % | oui | 20 % |
| `sb5cr6` | conventional | 12.83 · n=23 | 13.20 · n=18 | 13.64 | 3.2 % | oui | 43 % |
| `sfcy1d` | organic | 20.29 · n=4 | 20.29 · n=4 | 20.29 | 0.0 % | oui | 100 % |
| `sg5bm9` | conventional | 10.79 · n=100 | 14.10 · n=67 | 14.83 | 4.9 % | oui | 19 % |
| `sg5bm9` | organic | 9.98 · n=3 | 9.98 · n=3 | 17.12 | 41.7 % | non | 67 % |
| `sip7kr` | conventional | 14.95 · n=15 | 14.95 · n=15 | 14.95 | 0.0 % | oui | 7 % |
| `sk1gbb` | conventional | 43.33 · n=53 | 42.16 · n=44 | 34.44 | 22.4 % | non | 26 % |
| `sk1gbb` | organic | 85.91 · n=10 | 85.91 · n=10 | 86.44 | 0.6 % | oui | 50 % |
| `smh61n` | conventional | 10.49 · n=8 | 10.49 · n=8 | 10.49 | 0.0 % | oui | 13 % |
| `sq90lv` | conventional | 15.16 · n=2 | 15.16 · n=2 | 15.16 | 0.0 % | oui | 100 % |
| `sq90lv` | organic | 11.80 · n=11 | 11.80 · n=11 | 11.80 | 0.0 % | oui | 27 % |
| `staxxt` | conventional | 7.43 · n=39 | 6.60 · n=29 | 6.60 | 0.0 % | oui | 38 % |
| `staxxt` | organic | 9.68 · n=33 | 9.68 · n=33 | 9.90 | 2.2 % | oui | 9 % |
| `swnonq` | conventional | 16.65 · n=79 | 17.32 · n=74 | 17.65 | 1.9 % | oui | 10 % |
| `szk5sw` | conventional | 10.47 · n=605 | 10.00 · n=203 | 9.58 | 4.4 % | oui | 11 % |
| `szk5sw` | organic | 15.43 · n=214 | 15.93 · n=146 | 15.89 | 0.3 % | oui | 12 % |
| `t2e14k` | conventional | 162.56 · n=8 | 162.56 · n=8 | 158.98 | 2.3 % | oui | 50 % |
| `t34cw9` | conventional | 62.46 · n=4 | 62.46 · n=4 | 73.53 | 15.1 % | oui | 50 % |
| `t3szad` | conventional | 48.33 · n=12 | 48.33 · n=12 | 42.03 | 15.0 % | oui | 42 % |
| `t5cuz3` | conventional | 15.86 · n=9 | 15.86 · n=9 | 14.01 | 13.2 % | oui | 56 % |
| `t74e8y` | conventional | 15.40 · n=15 | 15.40 · n=15 | 15.46 | 0.4 % | oui | 20 % |
| `t74e8y` | organic | 22.45 · n=5 | 22.45 · n=5 | 22.03 | 1.9 % | oui | 40 % |
| `ta6o8n` | conventional | 13.40 · n=75 | 15.95 · n=57 | 16.04 | 0.6 % | oui | 31 % |
| `tgj6gy` | conventional | 12.24 · n=20 | 12.24 · n=20 | 11.99 | 2.1 % | oui | 10 % |
| `tgj6gy` | organic | 13.90 · n=23 | 13.90 · n=23 | 13.90 | 0.0 % | oui | 17 % |
| `titfjt` | conventional | 30.34 · n=5 | 30.34 · n=5 | 28.75 | 5.5 % | oui | 60 % |
| `tjrhvg` | conventional | 8.96 · n=207 | 8.96 · n=181 | 8.28 | 8.2 % | oui | 6 % |
| `tjrhvg` | organic | 14.56 · n=35 | 14.56 · n=35 | 14.54 | 0.1 % | oui | 14 % |
| `tkuufn` | conventional | 2.38 · n=25 | 2.38 · n=25 | 2.37 | 0.4 % | oui | 20 % |
| `tkuufn` | organic | 2.89 · n=11 | 2.89 · n=11 | 3.08 | 6.2 % | oui | 18 % |
| `tlytgh` | conventional | 15.97 · n=3 | 15.97 · n=3 | 16.66 | 4.1 % | oui | 67 % |
| `tmk6ya` | conventional | 15.94 · n=73 | 15.50 · n=53 | 15.29 | 1.4 % | oui | 15 % |
| `tmk6ya` | organic | 27.89 · n=63 | 27.89 · n=50 | 27.93 | 0.1 % | oui | 21 % |
| `tnbcf6` | conventional | 2.44 · n=7 | 2.44 · n=7 | 2.44 | 0.0 % | oui | 29 % |
| `tnbcf6` | organic | 3.69 · n=15 | 3.69 · n=15 | 3.60 | 2.5 % | oui | 20 % |
| `tnlr3b` | conventional | 51.40 · n=5 | 51.40 · n=5 | 62.46 | 17.7 % | oui | 40 % |
| `tobtbt` | conventional | 3.99 · n=33 | 3.99 · n=33 | 3.99 | 0.0 % | oui | 6 % |
| `tobtbt` | organic | 3.95 · n=36 | 3.95 · n=33 | 3.97 | 0.5 % | oui | 19 % |
| `toc8a7` | conventional | 4.86 · n=29 | 4.86 · n=29 | 4.59 | 5.9 % | oui | 14 % |
| `toc8a7` | organic | 5.46 · n=25 | 5.46 · n=25 | 5.24 | 4.2 % | oui | 16 % |
| `u1ctdb` | conventional | 77.35 · n=14 | 77.06 · n=13 | 75.88 | 1.6 % | oui | 43 % |
| `u1ctdb` | organic | 151.00 · n=5 | 151.00 · n=5 | 148.00 | 2.0 % | oui | 40 % |
| `u1fypr` | conventional | 9.00 · n=347 | 10.90 · n=247 | 11.90 | 8.4 % | oui | 11 % |
| `u1fypr` | organic | 15.28 · n=26 | 15.28 · n=26 | 15.60 | 2.1 % | oui | 12 % |
| `u21jed` | conventional | 3.90 · n=5 | 3.90 · n=5 | 3.90 | 0.0 % | oui | 20 % |
| `u2m28w` | conventional | 12.24 · n=20 | 12.24 · n=20 | 11.99 | 2.1 % | oui | 10 % |
| `u2m28w` | organic | 13.90 · n=23 | 13.90 · n=23 | 13.90 | 0.0 % | oui | 17 % |
| `u33083` | conventional | 11.89 · n=7 | 11.89 · n=7 | 12.01 | 1.0 % | oui | 29 % |
| `u33083` | organic | 19.28 · n=68 | 19.02 · n=60 | 19.44 | 2.2 % | oui | 13 % |
| `u9z2he` | conventional | 1.40 · n=120 | 1.75 · n=69 | 1.85 | 5.4 % | oui | 33 % |
| `uak5z9` | conventional | 172.59 · n=6 | 172.59 · n=6 | 172.59 | 0.0 % | oui | 50 % |
| `ucayk1` | conventional | 21.32 · n=2 | 21.32 · n=2 | 21.32 | 0.0 % | oui | 100 % |
| `ue125d` | conventional | 1.49 · n=79 | 1.19 · n=61 | 1.18 | 0.8 % | oui | 19 % |
| `ue125d` | organic | 1.30 · n=36 | 1.30 · n=36 | 1.24 | 4.8 % | oui | 14 % |
| `ufj8fy` | conventional | 4.79 · n=16 | 4.79 · n=16 | 4.99 | 4.0 % | oui | 13 % |
| `ufj8fy` | organic | 10.00 · n=2 | 10.00 · n=2 | 10.00 | 0.0 % | oui | 100 % |
| `ufwzvi` | conventional | 9.54 · n=159 | 9.57 · n=128 | 9.68 | 1.1 % | oui | 10 % |
| `uid60d` | conventional | 429.31 · n=4 | 429.31 · n=4 | 407.78 | 5.3 % | oui | 50 % |
| `uja9ip` | organic | 18.82 · n=2 | 18.82 · n=2 | 18.82 | 0.0 % | oui | 50 % |
| `ujh8v5` | conventional | 25.80 · n=7 | 25.80 · n=7 | 27.20 | 5.1 % | oui | 43 % |
| `ujh8v5` | organic | 41.19 · n=4 | 41.19 · n=4 | 40.25 | 2.3 % | oui | 50 % |
| `ul46ke` | conventional | 2.36 · n=15 | 2.36 · n=15 | 1.92 | 22.9 % | non | 20 % |
| `ul46ke` | organic | 5.00 · n=2 | 5.00 · n=2 | 5.00 | 0.0 % | oui | 50 % |
| `ulxpdt` | conventional | 4.14 · n=30 | 4.14 · n=30 | 4.49 | 7.8 % | oui | 13 % |
| `ulxpdt` | organic | 8.90 · n=13 | 8.90 · n=13 | 8.93 | 0.3 % | oui | 15 % |
| `un3m8y` | conventional | 3.99 · n=2 | 3.99 · n=2 | 3.99 | 0.0 % | oui | 50 % |
| `un3m8y` | organic | 2.99 · n=2 | 2.99 · n=2 | 2.99 | 0.0 % | oui | 50 % |
| `usibcf` | conventional | 28.16 · n=31 | 28.16 · n=31 | 27.73 | 1.6 % | oui | 13 % |
| `usibcf` | organic | 27.28 · n=15 | 27.28 · n=11 | 26.64 | 2.4 % | oui | 60 % |
| `ut0l0k` | conventional | 22.97 · n=23 | 22.97 · n=23 | 21.97 | 4.6 % | oui | 13 % |
| `ut0l0k` | organic | 28.10 · n=5 | 28.10 · n=5 | 27.61 | 1.8 % | oui | 40 % |
| `uwpe3a` | conventional | 1.80 · n=10 | 1.80 · n=10 | 1.80 | 0.0 % | oui | 20 % |
| `ux53yb` | conventional | 5.59 · n=24 | 5.62 · n=23 | 5.74 | 2.1 % | oui | 25 % |
| `ux53yb` | organic | 9.52 · n=12 | 9.52 · n=12 | 8.95 | 6.4 % | oui | 25 % |
| `uz0zbw` | conventional | 3.49 · n=2 | 3.49 · n=2 | 3.49 | 0.0 % | oui | 50 % |
| `uz0zbw` | organic | 3.30 · n=7 | 3.30 · n=7 | 3.30 | 0.0 % | oui | 29 % |
| `v08e8s` | organic | 2.49 · n=41 | 2.42 · n=32 | 2.17 | 11.5 % | oui | 32 % |
| `v1kli8` | conventional | 12.24 · n=20 | 12.24 · n=20 | 11.99 | 2.1 % | oui | 10 % |
| `v1kli8` | organic | 13.90 · n=23 | 13.90 · n=23 | 13.90 | 0.0 % | oui | 17 % |
| `v212im` | conventional | 4.36 · n=39 | 4.76 · n=29 | 5.40 | 11.9 % | oui | 26 % |
| `v212im` | organic | 10.17 · n=8 | 10.17 · n=8 | 7.90 | 28.7 % | non | 38 % |
| `v9qhs9` | conventional | 7.16 · n=33 | 7.16 · n=33 | 7.44 | 3.8 % | oui | 6 % |
| `v9qhs9` | organic | 12.99 · n=19 | 12.99 · n=19 | 12.97 | 0.2 % | oui | 11 % |
| `va2wu4` | conventional | 39.73 · n=46 | 39.33 · n=43 | 25.79 | 52.5 % | non | 17 % |
| `va2wu4` | organic | 56.86 · n=16 | 56.86 · n=16 | 56.75 | 0.2 % | oui | 31 % |
| `vf8140` | conventional | 5.48 · n=31 | 6.18 · n=22 | 6.81 | 9.3 % | oui | 35 % |
| `vf8140` | organic | 5.85 · n=9 | 5.57 · n=5 | 5.85 | 4.8 % | oui | 100 % |
| `vgec6e` | conventional | 13.00 · n=20 | 13.63 · n=18 | 13.40 | 1.7 % | oui | 35 % |
| `vk09o5` | conventional | 1.34 · n=579 | 1.32 · n=424 | 1.27 | 3.9 % | oui | 5 % |
| `vk09o5` | organic | 1.84 · n=241 | 1.70 · n=194 | 1.65 | 3.0 % | oui | 7 % |
| `vs2dfm` | conventional | 22.92 · n=59 | 22.92 · n=49 | 22.92 | 0.0 % | oui | 14 % |
| `vs2dfm` | organic | 45.37 · n=6 | 45.37 · n=6 | 37.24 | 21.8 % | non | 50 % |
| `vt8q9x` | conventional | 23.17 · n=305 | 22.90 · n=269 | 23.90 | 4.2 % | oui | 6 % |
| `vt8q9x` | organic | 27.45 · n=6 | 27.45 · n=6 | 29.95 | 8.3 % | oui | 33 % |
| `vu8y8c` | conventional | 6.52 · n=31 | 6.52 · n=31 | 6.46 | 0.9 % | oui | 10 % |
| `vw9d1a` | conventional | 2.26 · n=453 | 2.19 · n=260 | 2.19 | 0.0 % | oui | 6 % |
| `vw9d1a` | organic | 2.40 · n=1048 | 2.43 · n=680 | 2.50 | 2.8 % | oui | 3 % |
| `vwdomu` | conventional | 6.50 · n=19 | 6.50 · n=19 | 5.75 | 13.0 % | oui | 11 % |
| `vwdomu` | organic | 5.95 · n=25 | 5.95 · n=25 | 6.55 | 9.2 % | oui | 12 % |
| `w3axo9` | conventional | 5.37 · n=52 | 5.40 · n=39 | 5.22 | 3.4 % | oui | 25 % |
| `w3axo9` | organic | 13.40 · n=15 | 13.40 · n=15 | 14.05 | 4.6 % | oui | 13 % |
| `w78ctq` | conventional | 12.93 · n=4 | 12.93 · n=4 | 12.60 | 2.6 % | oui | 50 % |
| `w78ctq` | organic | 14.03 · n=10 | 14.03 · n=10 | 14.11 | 0.6 % | oui | 30 % |
| `wb086z` | conventional | 11.92 · n=283 | 13.75 · n=224 | 13.15 | 4.6 % | oui | 7 % |
| `wb086z` | organic | 19.75 · n=8 | 19.75 · n=8 | 20.90 | 5.5 % | oui | 50 % |
| `wby30p` | conventional | 3.06 · n=55 | 3.11 · n=26 | 3.05 | 2.0 % | oui | 38 % |
| `wby30p` | organic | 7.24 · n=5 | 7.24 · n=5 | 6.06 | 19.5 % | oui | 80 % |
| `wcvin0` | conventional | 99.63 · n=22 | 99.63 · n=22 | 97.49 | 2.2 % | oui | 23 % |
| `whpsd8` | conventional | 5.69 · n=9 | 5.69 · n=9 | 3.09 | 84.1 % | non | 33 % |
| `wqwn2f` | conventional | 7.14 · n=22 | 7.14 · n=20 | 6.80 | 5.0 % | oui | 32 % |
| `wqwn2f` | organic | 7.63 · n=4 | 7.63 · n=4 | 7.09 | 7.6 % | oui | 75 % |
| `wsjxq7` | conventional | 4.36 · n=82 | 3.40 · n=48 | 3.40 | 0.0 % | oui | 29 % |
| `wsjxq7` | organic | 6.00 · n=19 | 6.00 · n=19 | 6.45 | 7.0 % | oui | 16 % |
| `wwl5vn` | conventional | 3.00 · n=121 | 2.83 · n=97 | 2.61 | 8.4 % | oui | 12 % |
| `wwl5vn` | organic | 5.86 · n=22 | 5.86 · n=22 | 6.52 | 10.1 % | oui | 23 % |
| `wxocup` | conventional | 102.30 · n=2 | 102.30 · n=2 | 102.30 | 0.0 % | oui | 100 % |
| `wz2fkg` | conventional | 2.91 · n=153 | 3.12 · n=120 | 3.08 | 1.3 % | oui | 11 % |
| `wz2fkg` | organic | 5.02 · n=40 | 5.02 · n=40 | 4.99 | 0.6 % | oui | 10 % |
| `x0ewxp` | conventional | 21.11 · n=21 | 72.78 · n=13 | 101.39 | 28.2 % | non | 57 % |
| `x0ewxp` | organic | 167.06 · n=4 | 167.06 · n=4 | 167.06 | 0.0 % | oui | 100 % |
| `x286pc` | conventional | 1.35 · n=589 | 1.32 · n=422 | 1.27 | 3.9 % | oui | 5 % |
| `x286pc` | organic | 1.84 · n=242 | 1.70 · n=195 | 1.69 | 0.6 % | oui | 7 % |
| `x7e30y` | conventional | 82.50 · n=13 | 82.50 · n=13 | 83.04 | 0.7 % | oui | 38 % |
| `x7wu93` | conventional | 16.73 · n=2 | 16.73 · n=2 | 16.73 | 0.0 % | oui | 100 % |
| `x8bakh` | conventional | 3.98 · n=9 | 3.98 · n=9 | 3.96 | 0.5 % | oui | 22 % |
| `x8bakh` | organic | 4.07 · n=8 | 4.07 · n=8 | 3.55 | 14.6 % | oui | 38 % |
| `xahmrh` | conventional | 2.60 · n=264 | 2.64 · n=228 | 2.66 | 0.8 % | oui | 12 % |
| `xahmrh` | organic | 3.84 · n=81 | 3.84 · n=81 | 4.65 | 17.4 % | oui | 6 % |
| `xavxvy` | conventional | 6.77 · n=23 | 6.77 · n=23 | 5.59 | 21.1 % | non | 17 % |
| `xdkeh3` | conventional | 2.13 · n=77 | 2.17 · n=72 | 2.41 | 10.0 % | oui | 13 % |
| `xdkeh3` | organic | 3.56 · n=56 | 3.42 · n=50 | 3.31 | 3.3 % | oui | 18 % |
| `xdl5a1` | conventional | 2.99 · n=24 | 2.99 · n=24 | 2.99 | 0.0 % | oui | 8 % |
| `xdl5a1` | organic | 2.95 · n=18 | 2.95 · n=18 | 2.95 | 0.0 % | oui | 22 % |
| `xdy736` | conventional | 4.95 · n=23 | 4.93 · n=22 | 4.93 | 0.0 % | oui | 26 % |
| `xdy736` | organic | 5.75 · n=8 | 5.75 · n=8 | 5.75 | 0.0 % | oui | 38 % |
| `xfon4f` | organic | 12.01 · n=2 | 12.01 · n=2 | 12.01 | 0.0 % | oui | 50 % |
| `xfx455` | organic | 13.40 · n=3 | 13.40 · n=3 | 13.40 | 0.0 % | oui | 33 % |
| `xi7biw` | conventional | 19.57 · n=146 | 19.57 · n=136 | 18.13 | 7.9 % | oui | 7 % |
| `xi7biw` | organic | 20.38 · n=10 | 20.38 · n=7 | 24.83 | 17.9 % | oui | 80 % |
| `xjwtly` | conventional | 27.03 · n=20 | 27.03 · n=16 | 24.48 | 10.4 % | oui | 35 % |
| `xkijt9` | conventional | 20.72 · n=146 | 20.96 · n=145 | 20.29 | 3.3 % | oui | 4 % |
| `xkijt9` | organic | 25.60 · n=30 | 25.60 · n=23 | 27.17 | 5.8 % | oui | 40 % |
| `xm058a` | conventional | 11.44 · n=8 | 11.44 · n=8 | 11.44 | 0.0 % | oui | 13 % |
| `xm058a` | organic | 18.99 · n=7 | 18.99 · n=7 | 17.32 | 9.6 % | oui | 29 % |
| `xm77fg` | organic | 28.67 · n=3 | 28.67 · n=3 | 28.67 | 0.0 % | oui | 100 % |
| `xo0ibs` | conventional | 4.14 · n=14 | 4.14 · n=14 | 4.24 | 2.4 % | oui | 21 % |
| `xo0ibs` | organic | 7.80 · n=19 | 7.80 · n=19 | 7.88 | 1.0 % | oui | 26 % |
| `xpw7ri` | conventional | 8.05 · n=14 | 8.05 · n=14 | 8.73 | 7.8 % | oui | 21 % |
| `xqb8f5` | conventional | 3.12 · n=3 | 3.12 · n=3 | 3.12 | 0.0 % | oui | 100 % |
| `xqb8f5` | organic | 7.67 · n=24 | 7.73 · n=13 | 8.21 | 5.8 % | oui | 67 % |
| `xssjj3` | conventional | 11.45 · n=99 | 10.16 · n=60 | 10.35 | 1.8 % | oui | 29 % |
| `xssjj3` | organic | 7.00 · n=9 | 7.00 · n=9 | 8.44 | 17.1 % | oui | 33 % |
| `xtu4hf` | conventional | 4.99 · n=8 | 4.99 · n=7 | 4.99 | 0.0 % | oui | 75 % |
| `y0en3x` | conventional | 2.14 · n=35 | 2.14 · n=29 | 2.14 | 0.0 % | oui | 26 % |
| `y0en3x` | organic | 3.10 · n=45 | 2.83 · n=33 | 2.84 | 0.4 % | oui | 29 % |
| `y16lzq` | conventional | 0.99 · n=3 | 0.99 · n=3 | 0.99 | 0.0 % | oui | 33 % |
| `y8g316` | conventional | 23.44 · n=30 | 24.38 · n=12 | 24.72 | 1.4 % | oui | 47 % |
| `y8g316` | organic | 13.70 · n=3 | 13.70 · n=3 | 15.73 | 12.9 % | oui | 67 % |
| `yat3fu` | conventional | 0.99 · n=3 | 0.99 · n=3 | 0.99 | 0.0 % | oui | 33 % |
| `yat3fu` | organic | 1.95 · n=4 | 1.95 · n=4 | 1.95 | 0.0 % | oui | 25 % |
| `yc2ncb` | conventional | 14.95 · n=556 | 16.19 · n=444 | 16.46 | 1.6 % | oui | 5 % |
| `yc2ncb` | organic | 21.50 · n=35 | 22.43 · n=32 | 22.74 | 1.4 % | oui | 23 % |
| `ydouo9` | conventional | 9.53 · n=63 | 8.61 · n=27 | 7.62 | 13.0 % | oui | 60 % |
| `ydouo9` | organic | 5.71 · n=4 | 5.71 · n=4 | 7.09 | 19.5 % | oui | 50 % |
| `yeske5` | conventional | 8.38 · n=38 | 8.43 · n=35 | 8.43 | 0.0 % | oui | 18 % |
| `yeske5` | organic | 11.45 · n=7 | 11.45 · n=7 | 12.56 | 8.8 % | oui | 29 % |
| `yff0vs` | conventional | 15.74 · n=4 | 15.74 · n=4 | 17.28 | 8.9 % | oui | 50 % |
| `yff0vs` | organic | 21.60 · n=4 | 21.60 · n=4 | 33.68 | 35.9 % | non | 75 % |
| `yh2uod` | conventional | 2.95 · n=75 | 2.99 · n=65 | 2.99 | 0.0 % | oui | 20 % |
| `yh2uod` | organic | 2.99 · n=45 | 2.95 · n=44 | 2.95 | 0.0 % | oui | 13 % |
| `yi3hj9` | conventional | 2.15 · n=51 | 2.40 · n=35 | 2.57 | 6.6 % | oui | 31 % |
| `yi3hj9` | organic | 3.41 · n=12 | 3.41 · n=12 | 3.67 | 7.1 % | oui | 33 % |
| `yjxnau` | conventional | 11.50 · n=55 | 11.45 · n=45 | 11.33 | 1.1 % | oui | 16 % |
| `yjxnau` | organic | 21.06 · n=7 | 21.06 · n=7 | 19.03 | 10.7 % | oui | 29 % |
| `ykw1im` | conventional | 5.61 · n=39 | 5.61 · n=37 | 5.35 | 4.9 % | oui | 18 % |
| `ykw1im` | organic | 9.18 · n=16 | 9.18 · n=16 | 9.09 | 1.0 % | oui | 31 % |
| `ypd41e` | organic | 19.80 · n=9 | 19.80 · n=9 | 20.36 | 2.8 % | oui | 33 % |
| `yq993x` | conventional | 22.68 · n=25 | 22.68 · n=24 | 23.66 | 4.1 % | oui | 24 % |
| `yq993x` | organic | 36.82 · n=2 | 36.82 · n=2 | 36.82 | 0.0 % | oui | 50 % |
| `yqj5le` | conventional | 5.87 · n=5 | 5.87 · n=5 | 5.87 | 0.0 % | oui | 100 % |
| `yr392x` | conventional | 4.40 · n=27 | 5.00 · n=20 | 5.14 | 2.7 % | oui | 44 % |
| `yr392x` | organic | 9.09 · n=26 | 6.20 · n=20 | 5.72 | 8.4 % | oui | 42 % |
| `ytlacu` | conventional | 4.53 · n=216 | 3.82 · n=157 | 3.60 | 6.1 % | oui | 9 % |
| `ytlacu` | organic | 4.89 · n=31 | 4.98 · n=28 | 5.34 | 6.7 % | oui | 19 % |
| `yuhu9b` | conventional | 2.10 · n=85 | 3.62 · n=44 | 3.62 | 0.0 % | oui | 54 % |
| `yuhu9b` | organic | 9.19 · n=2 | 9.19 · n=2 | 9.19 | 0.0 % | oui | 50 % |
| `ywjjiv` | conventional | 8.72 · n=115 | 8.30 · n=79 | 8.70 | 4.6 % | oui | 22 % |
| `ywjjiv` | organic | 12.12 · n=41 | 12.12 · n=41 | 12.96 | 6.5 % | oui | 12 % |
| `ywsa1s` | conventional | 12.30 · n=22 | 12.30 · n=20 | 12.40 | 0.8 % | oui | 32 % |
| `yx78ae` | conventional | 3.02 · n=159 | 2.90 · n=119 | 2.80 | 3.6 % | oui | 9 % |
| `yx78ae` | organic | 4.38 · n=35 | 4.48 · n=30 | 4.43 | 1.1 % | oui | 29 % |
| `yynfo5` | conventional | 95.17 · n=46 | 93.17 · n=32 | 91.50 | 1.8 % | oui | 39 % |
| `yynfo5` | organic | 123.33 · n=5 | 123.33 · n=5 | 123.33 | 0.0 % | oui | 100 % |
| `yyo2yt` | conventional | 6.69 · n=6 | 6.69 · n=6 | 7.70 | 13.1 % | oui | 67 % |
| `yyw6b1` | conventional | 3.96 · n=5 | 3.96 · n=5 | 3.96 | 0.0 % | oui | 20 % |
| `yyw6b1` | organic | 3.40 · n=12 | 3.40 · n=12 | 3.30 | 3.0 % | oui | 25 % |
| `z6747e` | conventional | 82.50 · n=19 | 82.50 · n=17 | 45.83 | 80.0 % | non | 37 % |
| `z8jaad` | conventional | 25.20 · n=13 | 26.00 · n=9 | 22.07 | 17.8 % | oui | 69 % |
| `z8jaad` | organic | 22.56 · n=8 | 22.56 · n=8 | 22.63 | 0.3 % | oui | 25 % |
| `z8uiyd` | conventional | 3.53 · n=9 | 3.53 · n=9 | 3.38 | 4.4 % | oui | 44 % |
| `z8uiyd` | organic | 4.90 · n=7 | 4.90 · n=7 | 4.40 | 11.4 % | oui | 29 % |
| `z9plfy` | conventional | 14.24 · n=15 | 14.24 · n=15 | 13.90 | 2.4 % | oui | 20 % |
| `z9plfy` | organic | 14.16 · n=19 | 14.16 · n=19 | 14.18 | 0.1 % | oui | 16 % |
| `zat1zc` | conventional | 4.59 · n=17 | 4.59 · n=15 | 3.90 | 17.7 % | oui | 41 % |
| `zb9tj8` | conventional | 9.32 · n=15 | 9.55 · n=13 | 9.32 | 2.5 % | oui | 47 % |
| `zf3zf8` | conventional | 0.31 · n=795 | 0.32 · n=610 | 0.31 | 3.2 % | oui | 4 % |
| `zf3zf8` | organic | 0.51 · n=362 | 0.51 · n=283 | 0.51 | 0.0 % | oui | 5 % |
| `zgfqat` | conventional | 44.90 · n=3 | 44.90 · n=3 | 45.35 | 1.0 % | oui | 67 % |
| `zin8ws` | conventional | 15.68 · n=100 | 16.10 · n=76 | 16.58 | 2.9 % | oui | 23 % |
| `zin8ws` | organic | 27.43 · n=2 | 27.43 · n=2 | 27.43 | 0.0 % | oui | 50 % |
| `zkmmgt` | organic | 26.36 · n=11 | 26.36 · n=11 | 23.60 | 11.7 % | oui | 45 % |
| `zl7cx2` | conventional | 13125.00 · n=15 | 13125.00 · n=15 | 13777.08 | 4.7 % | oui | 27 % |
| `znjs35` | conventional | 3.39 · n=64 | 3.36 · n=59 | 2.79 | 20.4 % | non | 13 % |
| `znjs35` | organic | 5.40 · n=19 | 5.44 · n=18 | 5.50 | 1.1 % | oui | 32 % |
| `znpoor` | conventional | 3.89 · n=6 | 3.89 · n=6 | 3.79 | 2.6 % | oui | 33 % |
| `zo92gu` | conventional | 0.99 · n=3 | 0.99 · n=3 | 0.99 | 0.0 % | oui | 33 % |
| `zoxy2t` | organic | 58.00 · n=3 | 58.00 · n=3 | 39.30 | 47.6 % | non | 67 % |
| `zrixbv` | conventional | 30.34 · n=5 | 30.34 · n=5 | 28.75 | 5.5 % | oui | 60 % |
| `zuu48m` | conventional | 7.64 · n=5 | 7.64 · n=5 | 9.17 | 16.7 % | oui | 60 % |
| `zuwedv` | conventional | 30.34 · n=5 | 30.34 · n=5 | 28.75 | 5.5 % | oui | 60 % |

## Exclusions

| Ref | Prix matchés | Retenus | Exclus tag | Exclus quantité | Exclus unité | Exclus plausibilité |
|---|---:|---:|---:|---:|---:|---:|
| `02a93f` | 157 | 156 | 0 | 0 | 0 | 1 |
| `02w66c` | 115 | 106 | 0 | 4 | 0 | 5 |
| `04loak` | 17 | 16 | 0 | 0 | 0 | 1 |
| `09bywc` | 155 | 135 | 0 | 20 | 0 | 0 |
| `0d1fzw` | 58 | 57 | 0 | 0 | 1 | 0 |
| `0d5y4q` | 102 | 97 | 0 | 2 | 0 | 3 |
| `0fc41p` | 91 | 83 | 0 | 5 | 0 | 3 |
| `0g08xt` | 16 | 11 | 0 | 1 | 0 | 4 |
| `0iywi5` | 3 | 2 | 0 | 1 | 0 | 0 |
| `0keyhv` | 73 | 29 | 31 | 4 | 0 | 9 |
| `0lpad0` | 26 | 21 | 0 | 0 | 5 | 0 |
| `0m7btx` | 71 | 36 | 10 | 5 | 0 | 20 |
| `0o00h5` | 1837 | 1604 | 0 | 203 | 0 | 30 |
| `0p7ynz` | 55 | 48 | 0 | 5 | 0 | 2 |
| `0tpvue` | 53 | 46 | 0 | 6 | 0 | 1 |
| `0u1nxk` | 5 | 4 | 0 | 0 | 1 | 0 |
| `0uelc3` | 711 | 416 | 239 | 55 | 0 | 1 |
| `0vyz4s` | 10 | 9 | 0 | 1 | 0 | 0 |
| `0zasob` | 345 | 291 | 0 | 46 | 0 | 8 |
| `0zglpj` | 59 | 59 | 0 | 0 | 0 | 0 |
| `11b1e0` | 622 | 138 | 341 | 143 | 0 | 0 |
| `15qnl9` | 90 | 73 | 0 | 8 | 0 | 9 |
| `163u4z` | 221 | 195 | 0 | 7 | 0 | 19 |
| `18dy4e` | 163 | 159 | 0 | 0 | 4 | 0 |
| `1akmaa` | 4 | 4 | 0 | 0 | 0 | 0 |
| `1c03zm` | 22 | 11 | 0 | 0 | 11 | 0 |
| `1e3zhq` | 246 | 244 | 0 | 2 | 0 | 0 |
| `1ej217` | 16 | 16 | 0 | 0 | 0 | 0 |
| `1fdvtx` | 196 | 187 | 0 | 9 | 0 | 0 |
| `1ijv6u` | 768 | 698 | 0 | 63 | 0 | 7 |
| `1koje1` | 52 | 35 | 0 | 0 | 17 | 0 |
| `1nb85u` | 21 | 18 | 0 | 3 | 0 | 0 |
| `1ngabw` | 17 | 13 | 0 | 2 | 0 | 2 |
| `1r89qf` | 14 | 14 | 0 | 0 | 0 | 0 |
| `1uz8x5` | 71 | 36 | 10 | 5 | 0 | 20 |
| `1xyo35` | 345 | 291 | 0 | 46 | 0 | 8 |
| `200qgv` | 622 | 138 | 341 | 143 | 0 | 0 |
| `210swc` | 7 | 2 | 0 | 5 | 0 | 0 |
| `2145vg` | 25 | 11 | 0 | 0 | 14 | 0 |
| `234nl4` | 16 | 5 | 0 | 1 | 0 | 10 |
| `23hi37` | 799 | 131 | 524 | 130 | 0 | 14 |
| `23wvxs` | 20 | 16 | 0 | 4 | 0 | 0 |
| `24z2y0` | 324 | 285 | 0 | 29 | 0 | 10 |
| `2a0lnj` | 19 | 13 | 0 | 6 | 0 | 0 |
| `2av6w8` | 135 | 130 | 0 | 4 | 0 | 1 |
| `2cnk7l` | 9 | 7 | 0 | 2 | 0 | 0 |
| `2dirai` | 84 | 76 | 0 | 8 | 0 | 0 |
| `2ej7fi` | 25 | 23 | 0 | 2 | 0 | 0 |
| `2f2o9o` | 17 | 16 | 0 | 0 | 0 | 1 |
| `2hh55e` | 16 | 10 | 0 | 0 | 6 | 0 |
| `2iyyi9` | 18 | 18 | 0 | 0 | 0 | 0 |
| `2j9y2v` | 4 | 4 | 0 | 0 | 0 | 0 |
| `2juq3x` | 67 | 23 | 0 | 44 | 0 | 0 |
| `2n9g9t` | 16 | 15 | 0 | 1 | 0 | 0 |
| `2ofoh1` | 34 | 23 | 0 | 10 | 0 | 1 |
| `2pps90` | 174 | 110 | 56 | 8 | 0 | 0 |
| `2s1qoq` | 341 | 218 | 84 | 23 | 0 | 16 |
| `2soph2` | 162 | 156 | 0 | 4 | 0 | 2 |
| `2wbi6u` | 84 | 44 | 0 | 38 | 0 | 2 |
| `2xg37a` | 10 | 10 | 0 | 0 | 0 | 0 |
| `2y941t` | 26 | 19 | 0 | 0 | 2 | 5 |
| `31bhpd` | 9 | 3 | 0 | 6 | 0 | 0 |
| `33djub` | 102 | 80 | 0 | 8 | 0 | 14 |
| `36uk6j` | 13 | 12 | 0 | 1 | 0 | 0 |
| `36vcgl` | 450 | 440 | 0 | 7 | 0 | 3 |
| `37gzkn` | 103 | 74 | 0 | 22 | 0 | 7 |
| `39ydlo` | 34 | 33 | 0 | 0 | 0 | 1 |
| `3ahcls` | 77 | 75 | 0 | 0 | 0 | 2 |
| `3eex0o` | 404 | 378 | 0 | 16 | 0 | 10 |
| `3h1ucp` | 3 | 2 | 0 | 0 | 1 | 0 |
| `3ltjuq` | 14 | 9 | 0 | 0 | 5 | 0 |
| `3n8509` | 146 | 136 | 0 | 10 | 0 | 0 |
| `3shjj4` | 412 | 274 | 0 | 138 | 0 | 0 |
| `3tifny` | 41 | 21 | 0 | 7 | 0 | 13 |
| `3umx7k` | 2 | 2 | 0 | 0 | 0 | 0 |
| `3zdyyy` | 25 | 16 | 0 | 9 | 0 | 0 |
| `442u8i` | 36 | 26 | 10 | 0 | 0 | 0 |
| `44eutn` | 14 | 13 | 0 | 1 | 0 | 0 |
| `4be4ic` | 38 | 37 | 1 | 0 | 0 | 0 |
| `4il0xo` | 43 | 26 | 0 | 0 | 17 | 0 |
| `4n95t5` | 91 | 66 | 0 | 15 | 0 | 10 |
| `4totf1` | 22 | 17 | 0 | 0 | 3 | 2 |
| `4vxqlr` | 31 | 25 | 0 | 5 | 0 | 1 |
| `4wa1jr` | 28 | 26 | 0 | 2 | 0 | 0 |
| `4wi7ja` | 11 | 11 | 0 | 0 | 0 | 0 |
| `4yrb7z` | 156 | 152 | 0 | 0 | 4 | 0 |
| `53lsas` | 205 | 188 | 7 | 5 | 0 | 5 |
| `57f42g` | 16 | 10 | 0 | 0 | 2 | 4 |
| `57xo8g` | 413 | 396 | 0 | 14 | 0 | 3 |
| `58bi18` | 13 | 13 | 0 | 0 | 0 | 0 |
| `5c1b20` | 762 | 663 | 0 | 69 | 0 | 30 |
| `5cg0yu` | 105 | 84 | 0 | 0 | 21 | 0 |
| `5dcfzk` | 52 | 50 | 0 | 2 | 0 | 0 |
| `5dwrvm` | 41 | 37 | 0 | 4 | 0 | 0 |
| `5dztep` | 47 | 43 | 0 | 0 | 0 | 4 |
| `5e0pcl` | 40 | 30 | 0 | 4 | 0 | 6 |
| `5mdklh` | 84 | 31 | 16 | 31 | 0 | 6 |
| `5qtg4a` | 33 | 26 | 0 | 7 | 0 | 0 |
| `5rkq49` | 244 | 196 | 5 | 22 | 0 | 21 |
| `5ryt7y` | 4 | 2 | 0 | 2 | 0 | 0 |
| `5xh7vq` | 13 | 10 | 0 | 3 | 0 | 0 |
| `5yclak` | 126 | 72 | 11 | 38 | 0 | 5 |
| `5yety4` | 241 | 221 | 0 | 12 | 0 | 8 |
| `63dvqz` | 15 | 11 | 0 | 4 | 0 | 0 |
| `65cee288c5d4` | 24 | 22 | 0 | 2 | 0 | 0 |
| `68uuc3` | 36 | 21 | 0 | 13 | 0 | 2 |
| `6a8w8k` | 48 | 45 | 0 | 0 | 0 | 3 |
| `6azw4k` | 74 | 48 | 25 | 1 | 0 | 0 |
| `6bm4lq` | 47 | 22 | 0 | 25 | 0 | 0 |
| `6ezq59` | 10 | 10 | 0 | 0 | 0 | 0 |
| `6izdfu` | 2 | 2 | 0 | 0 | 0 | 0 |
| `6izg8x` | 17 | 17 | 0 | 0 | 0 | 0 |
| `6m90g7` | 14 | 14 | 0 | 0 | 0 | 0 |
| `6tnb6h` | 365 | 130 | 148 | 50 | 0 | 37 |
| `6uewl7` | 30 | 30 | 0 | 0 | 0 | 0 |
| `6ws6f5` | 18 | 17 | 0 | 0 | 0 | 1 |
| `6z655r` | 26 | 23 | 0 | 3 | 0 | 0 |
| `70q6zb` | 18 | 17 | 0 | 1 | 0 | 0 |
| `70v04n` | 3 | 2 | 0 | 1 | 0 | 0 |
| `73ikep` | 420 | 311 | 39 | 11 | 0 | 59 |
| `75wo2d` | 597 | 530 | 0 | 45 | 0 | 22 |
| `77kyi3` | 223 | 195 | 0 | 13 | 0 | 15 |
| `78fo97` | 35 | 31 | 0 | 0 | 4 | 0 |
| `7aceyw` | 2 | 2 | 0 | 0 | 0 | 0 |
| `7ahzm0` | 51 | 44 | 0 | 3 | 0 | 4 |
| `7b8r4n` | 8 | 8 | 0 | 0 | 0 | 0 |
| `7cflkx` | 56 | 15 | 0 | 41 | 0 | 0 |
| `7dlfuw` | 83 | 77 | 0 | 1 | 0 | 5 |
| `7fwepk` | 48 | 45 | 0 | 0 | 0 | 3 |
| `7hmy3k` | 2 | 2 | 0 | 0 | 0 | 0 |
| `7jceco` | 98 | 61 | 0 | 6 | 0 | 31 |
| `7l4sfz` | 20 | 20 | 0 | 0 | 0 | 0 |
| `7lakpz` | 24 | 23 | 0 | 1 | 0 | 0 |
| `7qo3ht` | 95 | 85 | 0 | 6 | 0 | 4 |
| `7sc3uw` | 24 | 21 | 0 | 0 | 3 | 0 |
| `7sejg1` | 7 | 6 | 0 | 1 | 0 | 0 |
| `7sk3a5` | 66 | 65 | 0 | 0 | 0 | 1 |
| `7skune` | 11 | 7 | 0 | 0 | 4 | 0 |
| `7v72le` | 91 | 87 | 0 | 2 | 0 | 2 |
| `7y1kd8` | 27 | 9 | 0 | 18 | 0 | 0 |
| `82a9ot` | 23 | 16 | 0 | 1 | 0 | 6 |
| `83ji4x` | 65 | 65 | 0 | 0 | 0 | 0 |
| `84w3ha` | 23 | 15 | 0 | 0 | 8 | 0 |
| `85cjaf` | 31 | 31 | 0 | 0 | 0 | 0 |
| `861x4y` | 8 | 8 | 0 | 0 | 0 | 0 |
| `86cony` | 62 | 55 | 0 | 7 | 0 | 0 |
| `86m6ez` | 426 | 412 | 0 | 13 | 0 | 1 |
| `86z19m` | 617 | 573 | 0 | 44 | 0 | 0 |
| `89945bda5f0b` | 6 | 5 | 0 | 1 | 0 | 0 |
| `89m8hr` | 25 | 24 | 0 | 0 | 0 | 1 |
| `8bssc5` | 17 | 15 | 2 | 0 | 0 | 0 |
| `8ctt74` | 14 | 13 | 0 | 1 | 0 | 0 |
| `8d1cfa5bf2ae` | 42 | 41 | 0 | 1 | 0 | 0 |
| `8doafu` | 24 | 22 | 0 | 2 | 0 | 0 |
| `8f86ou` | 50 | 43 | 0 | 5 | 0 | 2 |
| `8h4kzl` | 34 | 23 | 0 | 10 | 0 | 1 |
| `8j3hna` | 294 | 268 | 0 | 17 | 0 | 9 |
| `8nbcjp` | 37 | 33 | 0 | 0 | 0 | 4 |
| `8og464` | 43 | 35 | 0 | 6 | 0 | 2 |
| `8u0rev` | 5 | 5 | 0 | 0 | 0 | 0 |
| `8uw1t6` | 84 | 22 | 0 | 60 | 0 | 2 |
| `8w93vx` | 96 | 96 | 0 | 0 | 0 | 0 |
| `8y3ngp` | 24 | 22 | 0 | 2 | 0 | 0 |
| `92zzps` | 27 | 27 | 0 | 0 | 0 | 0 |
| `946ddw` | 2 | 2 | 0 | 0 | 0 | 0 |
| `95lffa` | 4 | 4 | 0 | 0 | 0 | 0 |
| `9f35oz` | 12 | 11 | 0 | 0 | 0 | 1 |
| `9fa412` | 22 | 20 | 0 | 1 | 0 | 1 |
| `9j4s8v` | 17 | 15 | 2 | 0 | 0 | 0 |
| `9nbd98` | 66 | 61 | 0 | 0 | 4 | 1 |
| `9o3793` | 6 | 6 | 0 | 0 | 0 | 0 |
| `9p3n36` | 48 | 45 | 0 | 2 | 0 | 1 |
| `9qrveq` | 9 | 9 | 0 | 0 | 0 | 0 |
| `9vpwp5` | 183 | 158 | 0 | 0 | 24 | 1 |
| `9xvfud` | 58 | 57 | 0 | 0 | 0 | 1 |
| `9yf54l` | 74 | 65 | 0 | 4 | 0 | 5 |
| `9zozfk` | 122 | 117 | 0 | 0 | 5 | 0 |
| `a16yd7` | 78 | 76 | 0 | 1 | 0 | 1 |
| `a3widy` | 41 | 26 | 0 | 13 | 0 | 2 |
| `a73fzw` | 108 | 107 | 0 | 0 | 0 | 1 |
| `a8dxd8` | 127 | 96 | 0 | 12 | 0 | 19 |
| `a8y11s` | 16 | 14 | 0 | 0 | 1 | 1 |
| `ab50bc` | 5 | 5 | 0 | 0 | 0 | 0 |
| `abl0tz` | 47 | 43 | 0 | 0 | 0 | 4 |
| `ad1kwx` | 19 | 14 | 0 | 5 | 0 | 0 |
| `ade8hh` | 44 | 41 | 0 | 2 | 0 | 1 |
| `ahby2f` | 23 | 22 | 0 | 1 | 0 | 0 |
| `alwx6o` | 49 | 42 | 0 | 7 | 0 | 0 |
| `aq6040` | 1297 | 586 | 244 | 398 | 0 | 69 |
| `aq796v` | 545 | 437 | 0 | 64 | 0 | 44 |
| `aqc9d4` | 21 | 12 | 0 | 9 | 0 | 0 |
| `asdz59` | 19 | 13 | 0 | 0 | 0 | 6 |
| `aspkm2` | 52 | 48 | 0 | 3 | 0 | 1 |
| `atccqu` | 114 | 99 | 9 | 2 | 0 | 4 |
| `atl14m` | 103 | 86 | 0 | 15 | 0 | 2 |
| `azpv5r` | 33 | 19 | 0 | 1 | 0 | 13 |
| `b2dxf8` | 211 | 209 | 0 | 2 | 0 | 0 |
| `b2ei4f` | 14 | 13 | 0 | 1 | 0 | 0 |
| `b3wxxe` | 12 | 8 | 0 | 4 | 0 | 0 |
| `b77daa7e0067` | 16 | 16 | 0 | 0 | 0 | 0 |
| `b83ol6` | 71 | 68 | 0 | 0 | 3 | 0 |
| `b8axth` | 14 | 13 | 0 | 1 | 0 | 0 |
| `bbwo4n` | 13 | 11 | 0 | 2 | 0 | 0 |
| `bdx3gq` | 25 | 24 | 0 | 1 | 0 | 0 |
| `bewdsh` | 34 | 20 | 0 | 10 | 0 | 4 |
| `bf44pm` | 156 | 152 | 0 | 0 | 4 | 0 |
| `bidsmu` | 55 | 48 | 0 | 5 | 0 | 2 |
| `bjuxby` | 146 | 119 | 0 | 7 | 0 | 20 |
| `bl8x51` | 86 | 58 | 0 | 0 | 25 | 3 |
| `blwjma` | 34 | 23 | 0 | 10 | 0 | 1 |
| `bppied` | 324 | 297 | 0 | 24 | 0 | 3 |
| `bucais` | 40 | 21 | 1 | 9 | 0 | 9 |
| `bwjxy3` | 18 | 16 | 0 | 1 | 0 | 1 |
| `c45liy` | 155 | 124 | 0 | 27 | 0 | 4 |
| `c4z22l` | 50 | 47 | 0 | 3 | 0 | 0 |
| `c70jxb` | 123 | 103 | 0 | 18 | 0 | 2 |
| `c88lz8` | 67 | 38 | 0 | 6 | 0 | 23 |
| `cabud5` | 12 | 9 | 0 | 0 | 3 | 0 |
| `cc8tfg` | 7 | 7 | 0 | 0 | 0 | 0 |
| `cg3wgm` | 95 | 86 | 0 | 0 | 9 | 0 |
| `cgk776` | 18 | 16 | 0 | 2 | 0 | 0 |
| `chfwwq` | 84 | 74 | 0 | 4 | 0 | 6 |
| `chmx44` | 28 | 26 | 0 | 2 | 0 | 0 |
| `civ587` | 21 | 18 | 0 | 3 | 0 | 0 |
| `cnhs2e` | 42 | 40 | 0 | 2 | 0 | 0 |
| `coa5dh` | 39 | 33 | 0 | 6 | 0 | 0 |
| `cr4kiz` | 446 | 387 | 0 | 44 | 0 | 15 |
| `crkg3d` | 22 | 22 | 0 | 0 | 0 | 0 |
| `csxbg6` | 392 | 366 | 0 | 25 | 0 | 1 |
| `cuqv5x` | 14 | 14 | 0 | 0 | 0 | 0 |
| `cvd8ul` | 10 | 9 | 0 | 1 | 0 | 0 |
| `cxldjv` | 28 | 12 | 6 | 10 | 0 | 0 |
| `d0ba1k` | 135 | 33 | 47 | 54 | 0 | 1 |
| `d3kydo` | 597 | 551 | 0 | 30 | 0 | 16 |
| `d5zbfl` | 2 | 2 | 0 | 0 | 0 | 0 |
| `d66ur8` | 58 | 53 | 0 | 5 | 0 | 0 |
| `d73rvh` | 150 | 69 | 0 | 78 | 0 | 3 |
| `da93ql` | 163 | 161 | 0 | 2 | 0 | 0 |
| `dar9kl` | 7 | 7 | 0 | 0 | 0 | 0 |
| `dau8y8` | 254 | 229 | 0 | 24 | 0 | 1 |
| `dbbjuu` | 249 | 187 | 0 | 20 | 0 | 42 |
| `dc8855` | 61 | 35 | 0 | 3 | 0 | 23 |
| `dex52s` | 11 | 10 | 0 | 0 | 0 | 1 |
| `dgwl19` | 57 | 18 | 3 | 32 | 0 | 4 |
| `dj9knx` | 135 | 33 | 47 | 54 | 0 | 1 |
| `dkdml5` | 22 | 22 | 0 | 0 | 0 | 0 |
| `dmlfsq` | 87 | 77 | 0 | 10 | 0 | 0 |
| `dmmv7e` | 10 | 6 | 0 | 1 | 0 | 3 |
| `doxujz` | 62 | 61 | 0 | 0 | 1 | 0 |
| `dr1bbg` | 9 | 9 | 0 | 0 | 0 | 0 |
| `dr1py6` | 32 | 31 | 0 | 1 | 0 | 0 |
| `drjaa4` | 96 | 94 | 0 | 2 | 0 | 0 |
| `dsiv59` | 133 | 121 | 0 | 12 | 0 | 0 |
| `dx4nss` | 288 | 179 | 0 | 40 | 0 | 69 |
| `dzqmba` | 69 | 66 | 1 | 1 | 0 | 1 |
| `dzwb3b` | 10 | 6 | 0 | 3 | 0 | 1 |
| `e22a1q` | 135 | 33 | 47 | 54 | 0 | 1 |
| `e2lpcb` | 75 | 68 | 0 | 5 | 0 | 2 |
| `e4mjd1` | 126 | 111 | 0 | 15 | 0 | 0 |
| `e7953e50480d` | 209 | 192 | 0 | 17 | 0 | 0 |
| `eaudjn` | 42 | 38 | 0 | 2 | 0 | 2 |
| `ec0v6n` | 66 | 63 | 0 | 2 | 0 | 1 |
| `egkb0a` | 54 | 48 | 0 | 0 | 5 | 1 |
| `eipcl2` | 294 | 222 | 0 | 68 | 0 | 4 |
| `ekw33n` | 724 | 721 | 0 | 2 | 0 | 1 |
| `enbx1o` | 21 | 21 | 0 | 0 | 0 | 0 |
| `eouu0v` | 163 | 155 | 0 | 0 | 8 | 0 |
| `esrux8` | 369 | 357 | 0 | 12 | 0 | 0 |
| `eu7lc6` | 89 | 81 | 0 | 7 | 0 | 1 |
| `ey6c9e` | 32 | 29 | 0 | 3 | 0 | 0 |
| `eyaozj` | 2 | 2 | 0 | 0 | 0 | 0 |
| `ezhrgx` | 43 | 36 | 0 | 7 | 0 | 0 |
| `f5fy8w` | 74 | 70 | 0 | 0 | 4 | 0 |
| `f7dxsh` | 10 | 8 | 0 | 2 | 0 | 0 |
| `f7wbmo` | 3 | 3 | 0 | 0 | 0 | 0 |
| `fazth1` | 76 | 46 | 0 | 30 | 0 | 0 |
| `fetrpe` | 8 | 7 | 0 | 0 | 1 | 0 |
| `fgawbx` | 6 | 6 | 0 | 0 | 0 | 0 |
| `fkftyb` | 40 | 36 | 0 | 4 | 0 | 0 |
| `fmc1dm` | 38 | 13 | 0 | 2 | 0 | 23 |
| `fnnx13` | 50 | 40 | 0 | 10 | 0 | 0 |
| `fqilxx` | 2 | 2 | 0 | 0 | 0 | 0 |
| `fqoi4u` | 32 | 32 | 0 | 0 | 0 | 0 |
| `fsz13t` | 36 | 36 | 0 | 0 | 0 | 0 |
| `ftj0mq` | 109 | 98 | 0 | 10 | 0 | 1 |
| `fuhtcw` | 270 | 178 | 55 | 21 | 0 | 16 |
| `g0lph5` | 477 | 435 | 0 | 42 | 0 | 0 |
| `g56l9d` | 16 | 15 | 0 | 1 | 0 | 0 |
| `g6ngse` | 108 | 100 | 0 | 4 | 0 | 4 |
| `g7zmx1` | 11 | 8 | 0 | 3 | 0 | 0 |
| `gfo28q` | 26 | 13 | 0 | 0 | 13 | 0 |
| `gk7kod` | 35 | 34 | 0 | 1 | 0 | 0 |
| `gluv4i` | 301 | 199 | 0 | 16 | 0 | 86 |
| `gnbf8z` | 54 | 53 | 0 | 1 | 0 | 0 |
| `go4nam` | 3 | 3 | 0 | 0 | 0 | 0 |
| `gpeob7` | 242 | 242 | 0 | 0 | 0 | 0 |
| `gzi2ry` | 392 | 357 | 0 | 30 | 0 | 5 |
| `h138n7` | 417 | 235 | 13 | 36 | 0 | 133 |
| `h1levi` | 98 | 88 | 0 | 9 | 0 | 1 |
| `h32yhh` | 20 | 19 | 0 | 1 | 0 | 0 |
| `h3c8al` | 573 | 520 | 0 | 48 | 0 | 5 |
| `h3g82r` | 71 | 36 | 10 | 5 | 0 | 20 |
| `h4obe8` | 47 | 42 | 0 | 4 | 0 | 1 |
| `h58dek` | 14 | 13 | 0 | 1 | 0 | 0 |
| `h6thsp` | 96 | 81 | 0 | 1 | 0 | 14 |
| `he3u48` | 61 | 57 | 0 | 3 | 0 | 1 |
| `hgfa4e` | 16 | 16 | 0 | 0 | 0 | 0 |
| `hhdjkd` | 26 | 22 | 0 | 4 | 0 | 0 |
| `hhkvfo` | 30 | 23 | 0 | 7 | 0 | 0 |
| `hk4zd0` | 84 | 22 | 0 | 60 | 0 | 2 |
| `hlbwfd` | 298 | 256 | 0 | 6 | 0 | 36 |
| `hlx995` | 1837 | 1724 | 0 | 37 | 0 | 76 |
| `hok8fa` | 16 | 13 | 0 | 3 | 0 | 0 |
| `htp5ma` | 69 | 62 | 0 | 4 | 0 | 3 |
| `hxqhsf` | 297 | 248 | 0 | 46 | 0 | 3 |
| `hyp3th` | 39 | 37 | 0 | 2 | 0 | 0 |
| `hz46f4` | 17 | 12 | 0 | 0 | 5 | 0 |
| `hzwesd` | 133 | 119 | 0 | 14 | 0 | 0 |
| `i0x1yw` | 14 | 13 | 0 | 1 | 0 | 0 |
| `i5hlq1` | 500 | 461 | 0 | 17 | 0 | 22 |
| `i6jlwm` | 212 | 195 | 0 | 0 | 15 | 2 |
| `i7dbn1` | 34 | 23 | 0 | 10 | 0 | 1 |
| `i7psri` | 25 | 25 | 0 | 0 | 0 | 0 |
| `i8uddf` | 95 | 89 | 0 | 2 | 0 | 4 |
| `ibn1yk` | 16 | 15 | 0 | 1 | 0 | 0 |
| `ibtbnq` | 172 | 168 | 0 | 0 | 4 | 0 |
| `ich6gs` | 50 | 44 | 0 | 6 | 0 | 0 |
| `ig2rla` | 183 | 44 | 123 | 16 | 0 | 0 |
| `ihweq6` | 95 | 86 | 0 | 0 | 9 | 0 |
| `ikdk3g` | 26 | 24 | 0 | 0 | 0 | 2 |
| `ip42wi` | 14 | 13 | 0 | 1 | 0 | 0 |
| `ique18` | 55 | 50 | 0 | 5 | 0 | 0 |
| `ir893w` | 325 | 290 | 0 | 15 | 0 | 20 |
| `iwdje3` | 194 | 163 | 0 | 21 | 0 | 10 |
| `ix43bo` | 60 | 46 | 0 | 0 | 13 | 1 |
| `izd01q` | 64 | 16 | 0 | 48 | 0 | 0 |
| `j18saz` | 34 | 23 | 0 | 10 | 0 | 1 |
| `j1vp47` | 47 | 40 | 0 | 0 | 7 | 0 |
| `j3mr9h` | 17 | 9 | 0 | 0 | 8 | 0 |
| `j40pyf` | 33 | 29 | 0 | 2 | 0 | 2 |
| `j6m21g` | 799 | 106 | 524 | 130 | 0 | 39 |
| `j6ngb8` | 613 | 461 | 0 | 139 | 0 | 13 |
| `j6ze18` | 66 | 39 | 0 | 0 | 25 | 2 |
| `j7as8d` | 15 | 15 | 0 | 0 | 0 | 0 |
| `j84olg` | 11 | 6 | 0 | 5 | 0 | 0 |
| `j8bbik` | 14 | 9 | 0 | 0 | 5 | 0 |
| `jf0jf7` | 357 | 317 | 0 | 25 | 0 | 15 |
| `jjrwlj` | 417 | 235 | 13 | 36 | 0 | 133 |
| `joq11n` | 50 | 27 | 20 | 1 | 0 | 2 |
| `jrqk2q` | 9 | 8 | 0 | 0 | 1 | 0 |
| `jrxvb9` | 5 | 5 | 0 | 0 | 0 | 0 |
| `judtle` | 56 | 47 | 0 | 9 | 0 | 0 |
| `jyius1` | 474 | 259 | 153 | 59 | 0 | 3 |
| `k1dfh3` | 118 | 105 | 0 | 8 | 0 | 5 |
| `k2uthk` | 25 | 21 | 0 | 4 | 0 | 0 |
| `k3bg0l` | 9 | 6 | 0 | 3 | 0 | 0 |
| `k3hbhs` | 380 | 357 | 0 | 10 | 0 | 13 |
| `k6injl` | 43 | 10 | 0 | 30 | 0 | 3 |
| `k6zm70` | 39 | 33 | 0 | 6 | 0 | 0 |
| `k8dala` | 58 | 53 | 0 | 5 | 0 | 0 |
| `kg0mr1` | 1037 | 911 | 0 | 39 | 0 | 87 |
| `khdlkd` | 135 | 133 | 0 | 0 | 0 | 2 |
| `km927d` | 13 | 13 | 0 | 0 | 0 | 0 |
| `kmq1zb` | 1048 | 1012 | 0 | 29 | 0 | 7 |
| `kndzid` | 76 | 70 | 0 | 6 | 0 | 0 |
| `kp0srn` | 39 | 37 | 0 | 2 | 0 | 0 |
| `kpwakb` | 2 | 2 | 0 | 0 | 0 | 0 |
| `ks3ocl` | 866 | 845 | 0 | 20 | 0 | 1 |
| `kzomvp` | 2 | 2 | 0 | 0 | 0 | 0 |
| `l0yikk` | 95 | 84 | 0 | 0 | 9 | 2 |
| `l1e82o` | 17 | 10 | 0 | 1 | 0 | 6 |
| `l33ljf` | 20 | 16 | 0 | 4 | 0 | 0 |
| `l3esgp` | 20 | 12 | 0 | 0 | 0 | 8 |
| `l3fs10` | 92 | 90 | 0 | 0 | 2 | 0 |
| `l5p1a5` | 97 | 85 | 0 | 0 | 12 | 0 |
| `l5w2jl` | 15 | 15 | 0 | 0 | 0 | 0 |
| `l5wy0o` | 34 | 23 | 0 | 10 | 0 | 1 |
| `l8clfd` | 365 | 130 | 148 | 50 | 0 | 37 |
| `l9h5zr` | 34 | 23 | 0 | 10 | 0 | 1 |
| `laq4wn` | 98 | 92 | 0 | 5 | 0 | 1 |
| `ldfjmr` | 390 | 353 | 0 | 30 | 0 | 7 |
| `lhdqvi` | 9 | 9 | 0 | 0 | 0 | 0 |
| `lire4e` | 6 | 5 | 0 | 1 | 0 | 0 |
| `lk4tk0` | 19 | 17 | 0 | 0 | 0 | 2 |
| `lkwgh4` | 23 | 19 | 0 | 4 | 0 | 0 |
| `lm7zqh` | 4 | 4 | 0 | 0 | 0 | 0 |
| `lmav2h` | 267 | 178 | 64 | 24 | 0 | 1 |
| `lny16c` | 130 | 121 | 0 | 5 | 0 | 4 |
| `lu4rod` | 16 | 14 | 0 | 2 | 0 | 0 |
| `ludsgj` | 73 | 71 | 0 | 0 | 2 | 0 |
| `lwj6za` | 41 | 22 | 0 | 19 | 0 | 0 |
| `lz3awd` | 202 | 199 | 0 | 3 | 0 | 0 |
| `m2z4tw` | 30 | 30 | 0 | 0 | 0 | 0 |
| `m5dxyo` | 78 | 70 | 0 | 8 | 0 | 0 |
| `m5zboz` | 4 | 4 | 0 | 0 | 0 | 0 |
| `m8rseq` | 3 | 3 | 0 | 0 | 0 | 0 |
| `mck2wl` | 146 | 129 | 0 | 11 | 0 | 6 |
| `mckmta` | 26 | 19 | 0 | 0 | 2 | 5 |
| `mdoij4` | 48 | 42 | 0 | 0 | 6 | 0 |
| `mesg7t` | 41 | 25 | 0 | 7 | 0 | 9 |
| `mfjyx5` | 3 | 3 | 0 | 0 | 0 | 0 |
| `mhsals` | 43 | 41 | 0 | 0 | 2 | 0 |
| `mkttuh` | 52 | 48 | 0 | 4 | 0 | 0 |
| `mltl42` | 520 | 164 | 301 | 27 | 0 | 28 |
| `mlukbi` | 23 | 15 | 0 | 0 | 8 | 0 |
| `mmvfvp` | 18 | 13 | 0 | 5 | 0 | 0 |
| `mo4efz` | 71 | 34 | 9 | 5 | 0 | 23 |
| `mr7sd5` | 15 | 14 | 0 | 1 | 0 | 0 |
| `msyocm` | 77 | 40 | 0 | 10 | 0 | 27 |
| `mt0iyq` | 12 | 12 | 0 | 0 | 0 | 0 |
| `mt22ff` | 4 | 4 | 0 | 0 | 0 | 0 |
| `mv18mg` | 106 | 100 | 0 | 5 | 0 | 1 |
| `mwavdx` | 9 | 9 | 0 | 0 | 0 | 0 |
| `mwrts8` | 40 | 37 | 0 | 0 | 3 | 0 |
| `mxub21` | 505 | 489 | 0 | 12 | 0 | 4 |
| `mz93p4` | 17 | 15 | 2 | 0 | 0 | 0 |
| `n1vs7d` | 48 | 47 | 0 | 0 | 1 | 0 |
| `n3rggt` | 90 | 77 | 0 | 9 | 0 | 4 |
| `n818be` | 30 | 24 | 0 | 6 | 0 | 0 |
| `n85gmi` | 158 | 152 | 0 | 5 | 0 | 1 |
| `n8iflg` | 23 | 10 | 0 | 0 | 12 | 1 |
| `n8zdhc` | 25 | 18 | 0 | 0 | 7 | 0 |
| `n99nt2` | 52 | 50 | 0 | 0 | 1 | 1 |
| `ndu75n` | 61 | 61 | 0 | 0 | 0 | 0 |
| `nev77b` | 45 | 36 | 0 | 7 | 0 | 2 |
| `nf05n7` | 42 | 38 | 0 | 1 | 0 | 3 |
| `ngl32x` | 150 | 69 | 0 | 78 | 0 | 3 |
| `niic2i` | 193 | 104 | 0 | 85 | 0 | 4 |
| `nj4357` | 39 | 33 | 0 | 1 | 0 | 5 |
| `njgchn` | 88 | 86 | 0 | 2 | 0 | 0 |
| `nl2s2n` | 29 | 23 | 0 | 0 | 6 | 0 |
| `nlcs1b` | 799 | 119 | 524 | 130 | 0 | 26 |
| `nml8fs` | 58 | 52 | 0 | 0 | 6 | 0 |
| `nnkg8f` | 32 | 19 | 0 | 8 | 0 | 5 |
| `np0cbk` | 246 | 156 | 20 | 66 | 0 | 4 |
| `ntv7i3` | 15 | 14 | 0 | 0 | 1 | 0 |
| `nvzduo` | 365 | 130 | 148 | 50 | 0 | 37 |
| `nxk1ar` | 2 | 2 | 0 | 0 | 0 | 0 |
| `nz839c` | 58 | 57 | 0 | 0 | 1 | 0 |
| `nz97kr` | 50 | 46 | 0 | 0 | 0 | 4 |
| `o142ng` | 109 | 98 | 0 | 10 | 0 | 1 |
| `o2eixm` | 34 | 23 | 0 | 10 | 0 | 1 |
| `o627mw` | 12 | 12 | 0 | 0 | 0 | 0 |
| `o6snoi` | 3 | 2 | 0 | 1 | 0 | 0 |
| `oa85mx` | 44 | 36 | 0 | 0 | 8 | 0 |
| `ob3net` | 42 | 39 | 0 | 3 | 0 | 0 |
| `oe4cqe` | 4 | 4 | 0 | 0 | 0 | 0 |
| `ogtomg` | 71 | 69 | 0 | 0 | 0 | 2 |
| `omf24t` | 73 | 55 | 0 | 12 | 0 | 6 |
| `on84nb` | 24 | 16 | 0 | 0 | 7 | 1 |
| `onfvly` | 238 | 209 | 0 | 29 | 0 | 0 |
| `opblzb` | 239 | 178 | 0 | 61 | 0 | 0 |
| `oskdzx` | 12 | 11 | 0 | 1 | 0 | 0 |
| `ovewgk` | 115 | 106 | 0 | 4 | 0 | 5 |
| `owsv5m` | 53 | 49 | 0 | 0 | 4 | 0 |
| `oxiae3` | 43 | 31 | 0 | 10 | 0 | 2 |
| `oyfglz` | 10 | 8 | 0 | 2 | 0 | 0 |
| `oygozr` | 21 | 18 | 0 | 3 | 0 | 0 |
| `oyjc63` | 41 | 25 | 0 | 7 | 0 | 9 |
| `p1kujv` | 65 | 47 | 0 | 5 | 0 | 13 |
| `p1unld` | 184 | 173 | 0 | 8 | 0 | 3 |
| `p54w0z` | 28 | 20 | 0 | 4 | 0 | 4 |
| `pbo6jk` | 30 | 30 | 0 | 0 | 0 | 0 |
| `pbydyr` | 14 | 14 | 0 | 0 | 0 | 0 |
| `pdrpau` | 284 | 225 | 0 | 2 | 0 | 57 |
| `pgb7lh` | 9 | 8 | 0 | 1 | 0 | 0 |
| `phv1to` | 24 | 23 | 0 | 0 | 0 | 1 |
| `pr1fiu` | 73 | 64 | 0 | 8 | 0 | 1 |
| `pss0bn` | 78 | 41 | 28 | 3 | 0 | 6 |
| `psu3gg` | 40 | 30 | 0 | 4 | 0 | 6 |
| `pvc3gi` | 44 | 27 | 0 | 13 | 0 | 4 |
| `pvia1r` | 9 | 9 | 0 | 0 | 0 | 0 |
| `pxtrie` | 6 | 6 | 0 | 0 | 0 | 0 |
| `q28bck` | 16 | 6 | 0 | 0 | 0 | 10 |
| `q33x0k` | 254 | 229 | 0 | 24 | 0 | 1 |
| `q3efpw` | 40 | 18 | 5 | 5 | 0 | 12 |
| `q6h1hp` | 10 | 10 | 0 | 0 | 0 | 0 |
| `q6t705` | 43 | 41 | 0 | 2 | 0 | 0 |
| `q7adw3` | 57 | 45 | 0 | 2 | 0 | 10 |
| `q890ia` | 17 | 15 | 2 | 0 | 0 | 0 |
| `q936bv` | 66 | 63 | 0 | 2 | 0 | 1 |
| `qemlqs` | 177 | 151 | 0 | 13 | 0 | 13 |
| `qiji6w` | 380 | 357 | 0 | 10 | 0 | 13 |
| `qikzlk` | 52 | 48 | 0 | 3 | 0 | 1 |
| `qqc6u0` | 151 | 128 | 0 | 11 | 0 | 12 |
| `qr5k9j` | 4 | 2 | 0 | 2 | 0 | 0 |
| `r6792n` | 144 | 70 | 72 | 2 | 0 | 0 |
| `r6q0pt` | 284 | 232 | 0 | 32 | 0 | 20 |
| `r7zz4s` | 9 | 3 | 0 | 6 | 0 | 0 |
| `rcbo9g` | 87 | 73 | 0 | 14 | 0 | 0 |
| `rdw6xn` | 22 | 19 | 0 | 3 | 0 | 0 |
| `rfa985` | 52 | 39 | 0 | 3 | 0 | 10 |
| `rgt7s4` | 56 | 41 | 0 | 15 | 0 | 0 |
| `rjm0v6` | 20 | 19 | 0 | 1 | 0 | 0 |
| `rk54ar` | 57 | 51 | 0 | 6 | 0 | 0 |
| `rl1e9p` | 32 | 32 | 0 | 0 | 0 | 0 |
| `rmgr7l` | 47 | 43 | 0 | 0 | 0 | 4 |
| `rn44lx` | 12 | 7 | 0 | 1 | 0 | 4 |
| `rniow3` | 32 | 32 | 0 | 0 | 0 | 0 |
| `rqmasf` | 170 | 108 | 0 | 22 | 0 | 40 |
| `rtavky` | 66 | 61 | 0 | 0 | 4 | 1 |
| `ruvnjp` | 71 | 54 | 0 | 15 | 0 | 2 |
| `rv1rfv` | 2 | 2 | 0 | 0 | 0 | 0 |
| `ryxwf0` | 15 | 14 | 0 | 0 | 0 | 1 |
| `s0hv5y` | 73 | 55 | 0 | 12 | 0 | 6 |
| `s0sjb1` | 24 | 23 | 0 | 1 | 0 | 0 |
| `s2mgp0` | 58 | 57 | 0 | 0 | 0 | 1 |
| `s4vjqq` | 14 | 14 | 0 | 0 | 0 | 0 |
| `s60hol` | 85 | 76 | 0 | 3 | 0 | 6 |
| `s80bet` | 44 | 38 | 0 | 6 | 0 | 0 |
| `s8j4ff` | 3 | 3 | 0 | 0 | 0 | 0 |
| `s8kuh9` | 46 | 43 | 0 | 2 | 0 | 1 |
| `sapd2n` | 44 | 36 | 0 | 0 | 8 | 0 |
| `sb5cr6` | 34 | 23 | 0 | 10 | 0 | 1 |
| `sfcy1d` | 4 | 4 | 0 | 0 | 0 | 0 |
| `sg5bm9` | 118 | 104 | 0 | 8 | 0 | 6 |
| `sip7kr` | 17 | 15 | 2 | 0 | 0 | 0 |
| `sk1gbb` | 65 | 63 | 0 | 2 | 0 | 0 |
| `smh61n` | 9 | 9 | 0 | 0 | 0 | 0 |
| `sq90lv` | 13 | 13 | 0 | 0 | 0 | 0 |
| `staxxt` | 121 | 72 | 20 | 29 | 0 | 0 |
| `swnonq` | 171 | 81 | 49 | 16 | 0 | 25 |
| `szk5sw` | 866 | 839 | 0 | 18 | 0 | 9 |
| `t2e14k` | 11 | 9 | 0 | 2 | 0 | 0 |
| `t34cw9` | 5 | 4 | 0 | 1 | 0 | 0 |
| `t3szad` | 19 | 12 | 0 | 7 | 0 | 0 |
| `t5cuz3` | 11 | 9 | 0 | 1 | 0 | 1 |
| `t74e8y` | 24 | 20 | 0 | 4 | 0 | 0 |
| `ta6o8n` | 112 | 77 | 32 | 3 | 0 | 0 |
| `tgj6gy` | 52 | 45 | 0 | 0 | 6 | 1 |
| `titfjt` | 9 | 5 | 0 | 4 | 0 | 0 |
| `tjrhvg` | 281 | 249 | 0 | 13 | 0 | 19 |
| `tkuufn` | 47 | 40 | 0 | 6 | 0 | 1 |
| `tlytgh` | 12 | 3 | 0 | 9 | 0 | 0 |
| `tmk6ya` | 146 | 136 | 0 | 10 | 0 | 0 |
| `tnbcf6` | 44 | 36 | 0 | 0 | 8 | 0 |
| `tnlr3b` | 8 | 5 | 0 | 3 | 0 | 0 |
| `tobtbt` | 105 | 84 | 0 | 0 | 21 | 0 |
| `toc8a7` | 59 | 54 | 0 | 4 | 0 | 1 |
| `u1ctdb` | 21 | 19 | 0 | 2 | 0 | 0 |
| `u1fypr` | 421 | 379 | 0 | 37 | 0 | 5 |
| `u21jed` | 22 | 6 | 0 | 0 | 5 | 11 |
| `u2m28w` | 52 | 45 | 0 | 0 | 6 | 1 |
| `u33083` | 93 | 80 | 0 | 11 | 0 | 2 |
| `u9z2he` | 130 | 121 | 0 | 5 | 0 | 4 |
| `uak5z9` | 6 | 6 | 0 | 0 | 0 | 0 |
| `ucayk1` | 2 | 2 | 0 | 0 | 0 | 0 |
| `ue125d` | 181 | 118 | 0 | 59 | 0 | 4 |
| `ufj8fy` | 26 | 19 | 0 | 0 | 2 | 5 |
| `ufwzvi` | 229 | 159 | 0 | 64 | 0 | 6 |
| `uid60d` | 4 | 4 | 0 | 0 | 0 | 0 |
| `uja9ip` | 2 | 2 | 0 | 0 | 0 | 0 |
| `ujh8v5` | 15 | 11 | 0 | 1 | 0 | 3 |
| `ul46ke` | 25 | 17 | 0 | 5 | 0 | 3 |
| `ulxpdt` | 51 | 50 | 0 | 0 | 1 | 0 |
| `un3m8y` | 6 | 4 | 0 | 0 | 2 | 0 |
| `usibcf` | 83 | 48 | 0 | 26 | 0 | 9 |
| `ut0l0k` | 75 | 28 | 31 | 8 | 0 | 8 |
| `uwpe3a` | 20 | 12 | 0 | 0 | 8 | 0 |
| `ux53yb` | 40 | 36 | 0 | 1 | 0 | 3 |
| `uz0zbw` | 14 | 11 | 0 | 0 | 3 | 0 |
| `v08e8s` | 41 | 41 | 0 | 0 | 0 | 0 |
| `v1kli8` | 52 | 45 | 0 | 0 | 6 | 1 |
| `v212im` | 52 | 48 | 0 | 4 | 0 | 0 |
| `v9qhs9` | 81 | 77 | 0 | 0 | 3 | 1 |
| `va2wu4` | 69 | 62 | 0 | 4 | 0 | 3 |
| `vf8140` | 50 | 40 | 0 | 10 | 0 | 0 |
| `vgec6e` | 25 | 21 | 0 | 1 | 0 | 3 |
| `vk09o5` | 1016 | 849 | 0 | 86 | 0 | 81 |
| `vs2dfm` | 81 | 65 | 0 | 4 | 0 | 12 |
| `vt8q9x` | 474 | 315 | 0 | 150 | 0 | 9 |
| `vu8y8c` | 143 | 33 | 83 | 2 | 0 | 25 |
| `vw9d1a` | 2008 | 1581 | 283 | 119 | 0 | 25 |
| `vwdomu` | 53 | 49 | 0 | 0 | 4 | 0 |
| `w3axo9` | 75 | 68 | 0 | 5 | 0 | 2 |
| `w78ctq` | 14 | 14 | 0 | 0 | 0 | 0 |
| `wb086z` | 324 | 299 | 0 | 25 | 0 | 0 |
| `wby30p` | 63 | 60 | 0 | 0 | 0 | 3 |
| `wcvin0` | 40 | 23 | 0 | 3 | 0 | 14 |
| `whpsd8` | 19 | 9 | 0 | 0 | 0 | 10 |
| `wqwn2f` | 26 | 26 | 0 | 0 | 0 | 0 |
| `wsjxq7` | 113 | 102 | 0 | 6 | 0 | 5 |
| `wwl5vn` | 208 | 153 | 0 | 20 | 0 | 35 |
| `wxocup` | 2 | 2 | 0 | 0 | 0 | 0 |
| `wz2fkg` | 209 | 199 | 0 | 6 | 0 | 4 |
| `x0ewxp` | 26 | 25 | 0 | 1 | 0 | 0 |
| `x286pc` | 1016 | 860 | 0 | 115 | 0 | 41 |
| `x7e30y` | 23 | 13 | 0 | 10 | 0 | 0 |
| `x7wu93` | 2 | 2 | 0 | 0 | 0 | 0 |
| `x8bakh` | 17 | 17 | 0 | 0 | 0 | 0 |
| `xahmrh` | 373 | 347 | 0 | 14 | 0 | 12 |
| `xavxvy` | 32 | 24 | 0 | 7 | 0 | 1 |
| `xdkeh3` | 155 | 135 | 0 | 20 | 0 | 0 |
| `xdl5a1` | 58 | 52 | 0 | 0 | 6 | 0 |
| `xdy736` | 36 | 31 | 0 | 5 | 0 | 0 |
| `xfon4f` | 2 | 2 | 0 | 0 | 0 | 0 |
| `xfx455` | 4 | 3 | 0 | 1 | 0 | 0 |
| `xi7biw` | 799 | 164 | 524 | 97 | 0 | 14 |
| `xjwtly` | 31 | 20 | 6 | 3 | 0 | 2 |
| `xkijt9` | 270 | 178 | 55 | 21 | 0 | 16 |
| `xm058a` | 17 | 16 | 0 | 0 | 0 | 1 |
| `xm77fg` | 3 | 3 | 0 | 0 | 0 | 0 |
| `xo0ibs` | 37 | 37 | 0 | 0 | 0 | 0 |
| `xpw7ri` | 16 | 15 | 0 | 1 | 0 | 0 |
| `xqb8f5` | 27 | 27 | 0 | 0 | 0 | 0 |
| `xssjj3` | 136 | 111 | 0 | 25 | 0 | 0 |
| `xtu4hf` | 9 | 9 | 0 | 0 | 0 | 0 |
| `y0en3x` | 84 | 80 | 0 | 4 | 0 | 0 |
| `y16lzq` | 4 | 4 | 0 | 0 | 0 | 0 |
| `y8g316` | 33 | 33 | 0 | 0 | 0 | 0 |
| `yat3fu` | 8 | 7 | 0 | 0 | 1 | 0 |
| `yc2ncb` | 799 | 612 | 0 | 184 | 0 | 3 |
| `ydouo9` | 98 | 68 | 0 | 28 | 0 | 2 |
| `yeske5` | 48 | 45 | 0 | 2 | 0 | 1 |
| `yff0vs` | 14 | 8 | 0 | 4 | 0 | 2 |
| `yh2uod` | 156 | 152 | 0 | 0 | 4 | 0 |
| `yi3hj9` | 71 | 65 | 0 | 4 | 0 | 2 |
| `yjxnau` | 67 | 64 | 0 | 1 | 0 | 2 |
| `ykw1im` | 62 | 55 | 0 | 7 | 0 | 0 |
| `ypd41e` | 9 | 9 | 0 | 0 | 0 | 0 |
| `yq993x` | 36 | 27 | 0 | 1 | 0 | 8 |
| `yqj5le` | 5 | 5 | 0 | 0 | 0 | 0 |
| `yr392x` | 58 | 53 | 0 | 5 | 0 | 0 |
| `ytlacu` | 301 | 247 | 0 | 30 | 0 | 24 |
| `yuhu9b` | 93 | 90 | 0 | 2 | 0 | 1 |
| `ywjjiv` | 168 | 160 | 0 | 8 | 0 | 0 |
| `ywsa1s` | 41 | 22 | 0 | 19 | 0 | 0 |
| `yx78ae` | 301 | 199 | 66 | 16 | 0 | 20 |
| `yynfo5` | 57 | 51 | 0 | 6 | 0 | 0 |
| `yyo2yt` | 10 | 6 | 0 | 4 | 0 | 0 |
| `yyw6b1` | 43 | 26 | 0 | 0 | 17 | 0 |
| `z6747e` | 23 | 19 | 0 | 0 | 0 | 4 |
| `z8jaad` | 25 | 21 | 0 | 4 | 0 | 0 |
| `z8uiyd` | 20 | 16 | 0 | 1 | 0 | 3 |
| `z9plfy` | 71 | 35 | 7 | 28 | 0 | 1 |
| `zat1zc` | 22 | 17 | 0 | 5 | 0 | 0 |
| `zb9tj8` | 25 | 15 | 3 | 1 | 0 | 6 |
| `zf3zf8` | 1271 | 1188 | 0 | 83 | 0 | 0 |
| `zgfqat` | 3 | 3 | 0 | 0 | 0 | 0 |
| `zin8ws` | 142 | 103 | 32 | 7 | 0 | 0 |
| `zkmmgt` | 43 | 11 | 0 | 32 | 0 | 0 |
| `zl7cx2` | 25 | 15 | 0 | 10 | 0 | 0 |
| `znjs35` | 88 | 86 | 0 | 2 | 0 | 0 |
| `znpoor` | 6 | 6 | 0 | 0 | 0 | 0 |
| `zo92gu` | 4 | 4 | 0 | 0 | 0 | 0 |
| `zoxy2t` | 3 | 3 | 0 | 0 | 0 | 0 |
| `zrixbv` | 9 | 5 | 0 | 4 | 0 | 0 |
| `zuu48m` | 19 | 5 | 14 | 0 | 0 | 0 |
| `zuwedv` | 9 | 5 | 0 | 4 | 0 | 0 |

## Prix non renseignés

| Ref | Ingrédient | Conventionnel | Bio | Motif |
|---|---|---|---|---|
| `0cng0w` | dessert ya | — | — | `no-category` : Libellé tronqué (« dessert ya… »), produit non identifiable : aucun tag OFF ne peut être rattaché sans inventer ; les desserts lactés génériques (en:dairy-desserts, 5 236 prix) sont trop larges. |
| `0d5qub` | yahourt de soja | — | — | `duplicate` : Doublon de hlbwfd « Yaourt de soja » (en:soy-milk-yogurts, 298 prix au kg), simple variante orthographique. |
| `0qfm7z` | Farine d’amarante | — | — | `insufficient-data` : Aucun tag farine d'amarante ; en:amaranth ne couvre que la graine (1 prix, 1 produit) ; sous le seuil. |
| `0tlmi4` | Écorce d'orange séchée  | — | — | `no-category` : Écorce d'orange séchée ; aucun tag dédié ; en:candied-orange-zest (8 prix) est de l'écorce confite au sucre, autre produit ; usage en petite quantité. |
| `110zbn` | Carrelet (poisson) | — | — | `no-category` : Aucun tag OFF pour le carrelet/plie ; en:breams ne couvre que la dorade (1 prix) ; en:fishes est trop large. |
| `1e8unz` | Crème épaisse | — | — | `duplicate` : Doublon de izd01q « Crème fraîche épaisse entière » (même CIQUAL 19410, en:refrigerated-30-fat-thick-cream 64 prix) ; la recette de cake utilise 1 c. à soupe (15 ml), conversion depuis le prix au kg de la ref parente. |
| `1f2yje` | huile de pépins de courge | — | — | `insufficient-data` : en:pumpkin-seed-oils 3 prix (3 produits) ; sous le seuil. |
| `1g26bd` | Anguille (poisson) | — | — | `no-category` : Aucun tag espèce pour l'anguille (en:eel absent) ; en:fishes 2 968 prix est dominé par le thon en conserve, proxy inexploitable. |
| `1jfxgt` | Huile d'argan | — | — | `insufficient-data` : Huile d'argan ; en:argan-oils n'a qu'un prix (25 cl), sous le seuil ; en:oils serait trop large. |
| `1yqgar` | Shizo vert | — | — | `no-category` : Shiso (périlla) vert frais ; aucun tag OFF, ni shiso ni perilla ; les recettes emploient 2 bottes ; aucune catégorie fraîche exploitable. |
| `1z66lc` | Levure fraîche | — | — | `duplicate` : Doublon de 7qqcwc « Levure fraîche de boulanger », non tarifée : en:baker-s-yeast ne contient que 2 produits frais, le reste est de la levure sèche. |
| `22uzom` | Sariette | — | — | `insufficient-data` : en:savory 2 prix (1 produit, bio) ; en:savory-semolina-dishes est du couscous, homonyme sans rapport. |
| `279ad0` | Caille (volaille et gibier) | — | — | `no-category` : Aucun tag caille (viande) ; en:quail-eggs 27 prix concerne les œufs et les terrines de caille, pas la volaille. |
| `28jpdi` | Gochujang sans gluten | — | — | `no-category` : Gochujang ; fr:Gochujang, en:Chili paste et en:Korean chili paste totalisent 4 prix au plus (1–2 produits), sous le seuil ; aucune variante sans gluten isolable. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `2g1ps2` | Pigeon (volaille et gibier) | — | — | `no-category` : Aucun tag pigeon/squab dans l'index ; les tags volaille génériques mélangent poulet et dinde et ne sont pas exploitables. |
| `2ik9h7` | Pandan | — | — | `no-category` : Feuilles de pandan ; aucun tag OFF (recherches pandan / pandanus vides), comme pour krizq0 « Pandan (extrait de) ». |
| `2l6t56` | Langoustine (fruits de mer) | — | — | `no-category` : Langoustine ; aucun tag : en:jumbo-shrimps 2 prix ne contient que des langoustines mal taguées (2 produits) ; en:langoustines, en:scampi et en:norway-lobster absents de l'index, aucune catégorie vrac. |
| `2mcu30` | cube de glace | — | — | `no-category` : Cube de glace (eau congelée) ; pas de catégorie OFF ; en:waters ne contient que des eaux minérales en bouteille ; coût négligeable. |
| `3bg9f8` | poivre moulue | — | — | `duplicate` : Doublon de rgt7s4 (Poivre noir moulu, en:ground-black-peppers, 56 prix / 24 produits). |
| `3siurf` | Colorants alimentaires en poudre | — | — | `duplicate` : Doublon de dukizx « Colorants alimentaires » (même ingrédient, seul le format en poudre diffère) : en:food-colorings reste à 9 prix au kg (7 au litre) pour 14 produits, sous le seuil. |
| `3wausb` | levain | — | — | `no-category` : Levain (starter farine + eau) ; aucun tag OFF ; en:sourdough-breads ne couvre que le pain fini (1 prix, 1 produit) ; la recette utilise 250 g, coût porté par la farine. |
| `40wkon` | Pate feuilleté sans gluten et vegan | — | — | `no-category` : Pâte feuilletée sans gluten et végétale ; OFF n'a aucun tag sans gluten de pâte feuilletée ; en:puff-pastry-with-vegetable-fat (14 prix) est végétale mais au gluten, écart trop grand pour un proxy. |
| `49iwdp` | tabasco | — | — | `no-category` : Aucun tag Tabasco ; en:hot-sauces 320 prix mélange harissa, sriracha et sauces piment, trop large et non spécifique. |
| `4gcm9q` | Oeuf de cane | — | — | `insufficient-data` : en:duck-eggs 1 prix (1 produit, œufs salés) ; sous le seuil. |
| `4iwfdm` | chili en poudre | — | — | `duplicate` : Doublon de fmc1dm « Piment en poudre » : même tag en:chili-powders déjà curé ; en:paprika reste un tag distinct. |
| `4q9l1e` | Semoule de manioc | — | — | `insufficient-data` : en:cassava-flour 2 prix, 2 produits (dont des perles du Japon), sous le seuil ; en:tapioca (10 prix) est la fécule ou les perles, pas la semoule de manioc. |
| `4qtoii` | éperlan (poisson) | — | — | `insufficient-data` : en:big-scale-sand-smelt-to-fry 1 prix (1 produit, friture de joels) ; aucun autre tag éperlan ; sous le seuil. |
| `4stcxn` | Fruits divers | — | — | `no-category` : « Fruits divers » sans composition définie ; pas de tag générique fiable (les catégories OFF sont par fruit) ; un prix mélangé serait arbitraire. |
| `51luzk` | Petits flocons d'avoine | — | — | `duplicate` : Doublon de ovewgk (Flocons d'avoine, en:rolled-oats) : OFF n'isole pas les petits flocons et les deux refs donneraient les mêmes prix. |
| `5jguvn` | Brochet (poisson) | — | — | `no-category` : Aucun tag brochet frais ; en:pike-quenelles (32 prix, 15 produits) ne couvre que les quenelles, produit transformé. |
| `5jsoge` | Sardine (poisson) | — | — | `no-category` : Sardine fraîche ; en:sardines 410 prix mais 406 sont des conserves (en:canned-sardines 406) ; aucun tag de sardine fraîche au-dessus du seuil ; le prix conserve ne représente pas le poisson frais. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `5k7zz4` | Piment en flocons | — | — | `no-category` : Aucun tag OFF pour les flocons de piment : en:chili-peppers mélange poudres, piments entiers et harissa (pâte), en:chili-powders est de la poudre ; aucun tag spécifique de flocons dans l'index. |
| `5le7rm` | Gomme de xanthane | — | — | `insufficient-data` : fr:gomme xanthane n'a qu'1 prix (1 produit) ; aucune catégorie OFF stable, et la quantité d'usage est négligeable (c. à café). |
| `5muly5` | Graines de nigelle | — | — | `insufficient-data` : fr:Nigelles 2 prix pour 1 produit ; aucun tag en:nigella-seeds dans le dump ; sous le seuil. |
| `61pj6v` | perles du Japon | — | — | `duplicate` : Doublon de mkttuh « Tapioca perlée » : mêmes perles de tapioca ; en:starches (52 prix, 24 produits au kg) contient explicitement « Perles du Japon » et est déjà tarifé. |
| `6778796eb8d8` | Pâte d'arachide | — | — | `duplicate` : Doublon de szk5sw « Purée de cacahuète » : même produit (arachide broyée 100 %) ; en:peanut-butters déjà tarifé au kg (866 prix, 135 produits). |
| `69caiq` | yaourt à la grecque | — | — | `duplicate` : Doublon de dzqmba « Yaourt grec de vache » (en:greek-style-yogurts-plain, 69 prix / 21 produits, kg), dont la note couvre exactement le yaourt à la grecque nature. |
| `6k62ci` | Pois mange-tout | — | — | `insufficient-data` : en:snow-peas PRODUCT : 1 prix, 1 produit ; aucun tag mange-tout / sugar-snap / pois gourmand dans l'index. |
| `6kg18g` | sucre poudre | — | — | `duplicate` : Doublon de lny16c « sucre blanc » : même entrée CIQUAL 31016, même sucre granulé (une recette en emploie 1 kg). |
| `70y1z0` | Cervelle (abats) | — | — | `no-category` : Aucun tag OFF pour la cervelle ; en:offals (113 prix) mélange foies, langues, boudins et tripes, trop hétérogène pour un prix au kg ; espèce non précisée (agneau, porc ou veau). |
| `77ypth` | tamarin pâte | — | — | `insufficient-data` : fr:Sauce tamarin 1 prix ; même constat que tamarin liquide (7la29q), aucune catégorie pour la pâte ou le concentré. |
| `7buymk` | Baudroie (poisson) | — | — | `no-category` : Aucun tag lotte/anglerfish dans l'index ; fr:foies-de-lotte 1 prix ; en:fishes dominé par le thon en conserve. |
| `7la29q` | tamarin liquide | — | — | `insufficient-data` : Tamarin liquide (concentré) ; fr:Sauce tamarin (1 prix), fr:Jus de tamarin (1) et fr:Nectars de tamarin (2) restent sous le seuil ; aucune catégorie pour la pâte ou le concentré. |
| `7q9ad3` | Sanglier (volaille et gibier) | — | — | `no-category` : en:game 6 prix, 2 produits (terrine de sanglier, gigue de chevreuil) : sous le seuil ; en:boar-terrines 18 prix ne couvre que des terrines préparées, pas la viande. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `7qqcwc` | Levure fraîche de boulanger | — | — | `no-category` : Levure fraîche ; en:baker-s-yeast ne contient que 2 produits frais (4 prix, 12–26 €/kg), le reste est de la levure sèche, qui surestime fortement la fraîche ; sous le seuil pour un prix frais isolé. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `7tvtlu` | Pâte filo | — | — | `insufficient-data` : en:phyllo-dough n'a qu'1 prix (1 produit) ; en:brick-sheets (13 prix, 9 produits) est de la feuille de brick, produit différent (cuisson et texture) ; aucun tag pâte filo exploitable. |
| `7wpsj2` | Beurre de cacahuètes (sucré) | — | — | `duplicate` : Doublon de ks3ocl « Beurre de cacahuètes (salé) » : le salé/sucré n'est pas un tag OFF ; en:peanut-butters couvre crunchy et smooth, sucré comme salé. |
| `82dmku` | Cébette | — | — | `duplicate` : Doublon de j7as8d « Cébette - Ciboule - Cive - Oignon vert » (CATEGORY en:scallions, 15 prix UNIT / 11 magasins) ; le finding doublons/composites cite aussi j2l8hj, déjà marqué doublon. |
| `82f9hx` | creme fleurette | — | — | `duplicate` : Doublon de k6zm70 « Crème florette » (même CIQUAL 19417, fr:cremes-fleurettes 39 prix au litre) ; recette en grammes (75 g), conversion depuis le prix au litre de la ref parente. |
| `8a5efa` | carottes | — | — | `duplicate` : Doublon de eouu0v « Carotte » (CATEGORY en:carrots, 1,99 €/kg conventionnel) ; simple variante orthographique au pluriel, avec un pF divergent. |
| `8jb1js` | Tripes (abats) | — | — | `no-category` : Tripes ; en:tripe 18 prix mais uniquement des tripes cuisinées (à la mode de Caen, catalane), idem en:caen-style-tripes (18) et en:specialty-made-with-tripe (29) ; aucune tripe crue au-dessus du seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `8kw83v` | Chocolat amer en poudre | — | — | `duplicate` : Doublon de r6792n « Cacao » : chocolat amer en poudre = cacao non sucré, même produit et même tag en:cocoa-powders (144 prix, 47 produits). |
| `91je3t` | Bulot (fruits de mer) | — | — | `no-category` : Aucun tag bulot/whelk ; en:snails (46 prix) désigne les escargots de Bourgogne, pas les bulots. |
| `93rauy` | Poivre de Sichuan | — | — | `insufficient-data` : en:sichuan-pepper n'a qu'un prix (1 produit) ; aucune autre catégorie plausible (en:peppers est le poivron) : sous le seuil de 10. |
| `9bdo2l` | Sésame noir | — | — | `duplicate` : Doublon de atlkei « Graines de sésame noir » (même ingrédient) : en:black-sesame 1 prix, en:sesame dominé par le blanc et le doré. |
| `9d8hxn` | Purée de sésame noir | — | — | `no-category` : Pas de tag pour la purée de sésame noir ; en:tahini (93 prix) est dominé par le tahin blanc et ne porte que 2 produits noirs (6 prix, cap 5 → sous le seuil) ; en:black-sesame n'est que la graine (1 prix). |
| `9eepba` | Poivre de Jamaïque | — | — | `no-category` : Poivre de Jamaïque (allspice) ; aucun tag OFF (allspice / jamaica absents de l'index) ; en:peppers désigne les poivrons. |
| `9ip91h` | feuille a samoussa | — | — | `duplicate` : Doublon de 36uk6j « Feuilles de brick » (même CIQUAL 51550) ; feuille à samoussa = feuille de brick préemballée. |
| `9rz4sa` | poivre noir en grain | — | — | `duplicate` : Doublon de 2pps90 (Poivre, en:black-peppers en grains, 174 prix / 71 produits) ; le poivre moulu a sa propre ref (rgt7s4). |
| `9tn9mn` | Gomme de guar | — | — | `no-category` : Épaississant ; aucun tag OFF (en:guar-gum absent, seule fr:gomme-xanthane existe avec 1 prix) ; usage 2 c. à soupe (30 ml), quantité négligeable. |
| `9uc01w` | lait de soja | — | — | `duplicate` : Doublon de gpeob7 « Lait de soja » (même CIQUAL 18900, en:unsweetened-plain-soy-based-drinks 242 prix au litre) ; la recette en utilise 16 l. |
| `9x2uyr` | Mélasse | — | — | `insufficient-data` : en:molasses n'a qu'1 prix pour 1 produit (mélasse noire de canne), sous le seuil ; en:simple-syrups mélange agave et érable, aucun proxy mélasse plausible. |
| `aau6r8` | Farine de lentilles | — | — | `insufficient-data` : en:lentil-flours 1 prix (1 produit) ; en:legume-flours (12 prix) est dominé par la farine de pois chiche et servirait mal la lentille ; sous le seuil. |
| `abcrsf` | Pate feuilletée sans gluten | — | — | `duplicate` : Doublon de 40wkon « Pate feuilleté sans gluten et vegan », elle-même unpriced no-category : aucun tag sans gluten de pâte feuilletée ; en:puff-pastry-sheets est au gluten. |
| `abzedk` | Levure de boulanger | — | — | `duplicate` : Doublon de q936bv « Levure boulangère » : même produit, même tag en:baker-s-yeast, déjà tarifé au kg. |
| `an841a` | combawa | — | — | `no-category` : Combava ; aucun tag OFF (ni feuille ni zeste) ; en:limes est un citron vert, proxy trop éloigné en prix et en arôme. |
| `atlkei` | Graines de sésame noir | — | — | `insufficient-data` : Sésame noir ; en:black-sesame n'a qu'un prix ; en:sesame (71 prix) est dominé par le blanc et le doré — z9plfy exclut explicitement en:black-sesame — et sous-estimerait le noir. |
| `aujuzx` | Chantifix | — | — | `composite` : Chantifix (stabilisant de crème en sachet) ; préparation composite sans catégorie OFF stable ; quantité d'usage négligeable. |
| `aw3xhp` | Pintade (volaille et gibier) | — | — | `insufficient-data` : en:guinea-fowl 1 prix, 1 produit (pintade fermière prête à cuire) ; fr:pintades-fermieres 1 prix : sous le seuil ; aucun autre tag pintade. |
| `az6k3k` | Queue bouillie (boeuf) | — | — | `no-category` : Aucun tag queue de bœuf/oxtail dans l'index ; en:beef générique est dominé par le haché, proxy inexploitable pour un morceau à bouillir. |
| `b42j4r` | Turbot (poisson) | — | — | `no-category` : Aucun tag turbot dans l'index ; en:fishes est trop large (thon en conserve et plats préparés). |
| `b624uv` | Aquafaba - jus de pois chiche | — | — | `no-category` : Aquafaba (jus de cuisson de pois chiches) ; aucun tag OFF ; produit de substitution, quantité d'usage faible. |
| `b7eftl` | Bar (poisson) | — | — | `no-category` : Aucun tag bar/loup de mer exploitable : en:bass 1 prix, en:farmed-mediterranean-bass 1, en:wild-bass-rillettes 3 (produits préparés) ; en:fishes dominé par le thon. |
| `bnmw1o` | creme de coco | — | — | `duplicate` : Doublon de 37gzkn « crème coco », tarifée en:coconut-creams au litre ; cette ref est employée 6,5 l dans le blanc-manger. |
| `bvzdfn` | coriandre graine | — | — | `duplicate` : Doublon de crkg3d « graine de coriandre » (en:coriander-seeds, 22 prix / 4 produits, kg). |
| `c2awx6` | Espadon (poisson) | — | — | `no-category` : Aucun tag OFF pour l'espadon ; en:fishes est trop large (thon, plats préparés) ; aucune sous-catégorie exploitable. |
| `c5sgrf` | farine de sarrasin | — | — | `duplicate` : Doublon de 2ej7fi « Farine de blé noir (sarrasin) » (même CIQUAL 9540, en:buckwheat-flours 25 prix) ; même farine sous un autre libellé. |
| `cd0g12` | Algue kombu séchée | — | — | `insufficient-data` : en:kombu-seaweeds n'a qu'1 prix sans unité ; en:dried-seaweeds (17 prix) mélange nori, wakame et salade d'algues, pas le kombu spécifiquement. |
| `cl88ye` | Mélasse de grenade | — | — | `no-category` : Aucun tag OFF pour la mélasse de grenade ; en:molasses n'a qu'1 prix (mélasse de canne) et en:pomegranates couvre le fruit, pas le sirop. |
| `cq437o` | yaourt de brebis | — | — | `no-category` : Aucun tag yaourt au lait de brebis ; en:plain-yogurts (373 prix) est dominé par le lait de vache, et fr:fromages-blancs-au-lait-de-brebis (18 prix) est du fromage blanc, pas du yaourt. |
| `cr4ai3` | Parmigiano | — | — | `duplicate` : Doublon de pr1fiu (Parmesan, en:parmigiano-reggiano, 73 prix / 41 produits) : même fromage AOP sous un autre libellé du catalogue. |
| `crbm3g` | Sauge | — | — | `insufficient-data` : en:sage 2 prix (2 produits, une unité inconnue) ; pas de catégorie fraîche et le séché n'atteint pas le seuil. |
| `csxn1a` | Quinoa blanc | — | — | `duplicate` : Doublon de staxxt (Quinoa) : OFF n'isole pas le quinoa blanc (en:white-quinoa absent, en:red-quinoa 2 prix) et en:quinoa est déjà dominé par le blanc. |
| `cx8yxn` | Vinaigre de riz noir | — | — | `duplicate` : Doublon de k6injl « Vinaigre de riz », dont la note couvre explicitement blanc et noir (en:rice-vinegars). |
| `cydiwr` | Feuille de citron combava | — | — | `no-category` : Feuille de citron combava ; aucun tag OFF (ni feuille de combava, ni kaffir lime) ; usage de 50 feuilles ou 8 g, quantité négligeable. |
| `d1kcpc` | essence d’oranges | — | — | `no-category` : Extrait d'orange ; aucun tag OFF (en:orange-extracts absent) ; usage au goût, quantité négligeable. |
| `dd3zbj` | Chou-chinois | — | — | `duplicate` : Doublon de hz46f4 « Chou chinois » (même CIQUAL 20167, trait d'union près) ; hz46f4 est déjà curée en:chinese-cabbage et porte 4 usages recette. |
| `do20ro` | orties | — | — | `no-category` : Ortie fraîche ; aucun tag alimentaire d'ortie ; fr:soupes-a-l-ortie (3 prix) est une soupe préparée, pas la feuille ; usage 1 gr, quantité négligeable. |
| `dugplg` | Marsala ou extrait d'amandes | — | — | `no-category` : Ingrédient ambigu (Marsala ou extrait d'amandes) ; en:marsala absent, en:fortified-wines ne tranche pas l'alternative extrait ; usage 90 ml dans le tiramisu, non tarifé pour ne pas fabriquer un prix. |
| `dukizx` | Colorants alimentaires | — | — | `insufficient-data` : Colorants alimentaires en sachets de 4 à 35 g ; en:food-colorings totalise 18 prix (9 au kg, 7 au litre, 2 sans unité dérivable), à 44–900 €/kg et 69–108 €/l : aucun format n'atteint 10 prix exploitables. Usage « au goût ». |
| `dx771g` | Shiro miso | — | — | `duplicate` : Doublon de k2uthk « Miso blanc » (shiro = blanc) : en:misos plafonné à 9 prix conventionnels après cap, sous le seuil. |
| `effe0c` | Liquid smoke | — | — | `no-category` : Arôme de fumée liquide ; aucun tag OFF (recherches smoke / liquid smoke / fumée vides, seuls les produits fumés ressortent) ; usage anecdotique (1 c. à café). |
| `egpiw1` | Thon (poisson) | — | — | `no-category` : Thon ; en:tunas (966 prix) est dominé par les conserves : en:tunas-in-brine 330, en:tunas-in-oil 224, et en:tuna-fillets (44) comme en:whole-tunas (81) sont aussi des boîtes ; aucun thon frais taggé au-dessus du seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `ep9gif` | Concombre sans traitement | — | — | `duplicate` : Doublon de l5p1a5 « Concombre » : même légume, la mention « sans traitement » relève de la qualité et non d'une catégorie OFF distincte ; en:cucumbers CATEGORY n'a que 12 prix kg, répartis 7 conventionnels et 5 bio, aucun palier n'atteint 10. |
| `equ6wc` | Galanga | — | — | `no-category` : Galanga ; aucun tag OFF ; en:ginger (gingembre) est un proxy trop éloigné en prix et en arôme. |
| `esnwzi` | Anis étoilé | — | — | `insufficient-data` : en:star-anise : 1 prix sur 1 produit, très en dessous du seuil. |
| `f1xrxx` | Chorizo végan | — | — | `insufficient-data` : en:plant-based-chorizos 14 prix mais 1 seul produit (cap 5 → sous le seuil) ; en:vegan-sausages ne contient pas de chorizo ; en:chorizos est du porc. |
| `f3qcec` | Roussette (poisson) | — | — | `no-category` : Aucun tag roussette/dogfish/nursehound dans l'index ; en:fishes est trop large (thon en conserve et plats préparés). |
| `f9hmrv` | Couscous de Mais-Riz | — | — | `composite` : Couscous de maïs et riz (mélange de deux céréales) ; les tags couscous (en:durum-wheat-semolinas-for-couscous, en:prepared-couscous) sont au blé dur et fausseraient le prix ; aucun tag maïs-riz. |
| `f9y4lu` | Rascasse (poisson) | — | — | `no-category` : Aucun tag rascasse/scorpionfish/rockfish dans l'index ; en:fishes est trop large (thon en conserve et plats préparés). |
| `fe69a72c47c3` | Mayonnaise maison | — | — | `duplicate` : Doublon de 1ijv6u « Mayonnaise » : même condiment, « maison » décrit la préparation, pas un produit distinct ; en:mayonnaises est déjà porté par 1ijv6u. |
| `ffafjo` | Algue nori feuille séchée | — | — | `duplicate` : Doublon de rtj08p « Algue Nori » : même produit en feuilles séchées ; en:nori-seaweeds ne dépasse pas 8 prix. |
| `fimllx` | Lotte (poisson) | — | — | `no-category` : Lotte (baudroie) ; aucun tag de chair : seuls fr:foies-de-lotte (1 prix, du foie) et des plats préparés ; en:monkfish et en:anglerfish absents de l'index, aucune catégorie vrac. |
| `fv4y9f` | Faisan (volaille et gibier) | — | — | `no-category` : en:game 6 prix (2 produits, dont une terrine), en:pheasant-terrines 1 prix : sous le seuil ; pas de tag faisan. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `fxv31x` | crème de soja | — | — | `duplicate` : Doublon de chfwwq « Crème soja » (en:soy-based-creams-for-cooking, 84 prix / 30 produits, litre). |
| `g7qh6e` | Rouget (poisson) | — | — | `insufficient-data` : en:surmullet 2 prix, 2 produits (filets de rouget barbet) ; sous le seuil ; aucun autre tag rouget. |
| `geh6n8` | Crème d'amande | — | — | `no-category` : Crème d'amande liquide (0,2 l en gâteau, 1 c. à soupe en dattes farcies) ; aucun tag dédié ; en:plant-based-creams-for-cooking est dominé par la coco et en:almond-butters est une purée épaisse, proxies trop éloignés. |
| `giui8l` | Thé Matcha | — | — | `insufficient-data` : Thé matcha en poudre ; en:matcha-powders 1 prix (1 produit), fr:matcha 4 prix (1 produit), fr:Thes-matcha 4 prix (1 produit) — sous le seuil ; en:green-teas serait trop large. |
| `gjww01` | Brie-Beaufort | — | — | `composite` : Entrée composite Brie + Beaufort (finding doublons/composites du catalogue) ; Beaufort dar9kl est déjà unpriced/insufficient-data et le libellé ne correspond à aucun produit unique ; à supprimer au nettoyage, avec ajout d'une ref Brie distincte. |
| `h6bpv4` | Pâte feuilletée | — | — | `duplicate` : Doublon de h1levi « Pate feuilletée » : même tag en:puff-pastry-sheets (98 prix, 56 produits, 93 au kg), déjà tarifé. |
| `hieeea` | Maquereau (poisson) | — | — | `no-category` : Maquereau ; en:mackerels 242 prix mais 199 sont des conserves (en:tinned-mackerels) et le reste des filets fumés ou aromatisés ; aucun maquereau frais taggé (en:plain-mackerel-fillets 19 prix = filets au naturel en conserve) : le prix de la conserve majore largement le frais. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `hlihcc` | Champignon noir | — | — | `no-category` : Champignon noir (oreille de bois) séché ; aucun tag dédié (en:black-fungus absent) ; en:dried-mushrooms (40 prix) ne contient que cèpes, morilles et porcini. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `i5h52h` | vermicelles de soja | — | — | `insufficient-data` : en:soy-vermicelli 3 prix (2 produits) et en:dried-soy-vermicelli 2 prix ; en:rice-vermicelli (41 prix) est du riz, mauvais proxy. |
| `i62a51` | Tête d 'ail | — | — | `duplicate` : Doublon de tgj6gy « Tête d'ail » (CATEGORY en:garlic, déjà curée) ; simple faute de frappe (espace avant l'apostrophe) avec un type divergent (epices vs legumes) ; aucune recette ne l'utilise. |
| `ia5a5o` | Melasse de grenade | — | — | `no-category` : Mélasse de grenade ; OFF ne connaît que les grenades fraîches et les jus de grenade, aucun sirop ni mélasse (en:molasses ne porte qu'une mélasse de canne) ; usage 2 c. à soupe. |
| `im46yu` | Sandre (poisson) | — | — | `no-category` : Aucun tag sandre/pike-perch/zander dans l'index ; en:pollocks couvre le colin, autre espèce ; en:fishes est trop large. |
| `ipfqx8` | Filet d'autruche (volaille et gibier) | — | — | `no-category` : Filet d'autruche ; aucun tag de viande : fr:Rillettes d'autruche (3 prix, 3 produits) ne couvre que la rillette préparée ; en:ostrich et en:ostrich-meat absents de l'index, aucune catégorie vrac. |
| `iu5sb3` | Origan frais | — | — | `no-category` : Origan frais ; aucune CATEGORY fraîche (en:oregano est séché en sachets de 10–58 g) ; en:potted-oregano (11 prix, 4 produits) ne mesure que des plants en pot de 13–17 g, pas des bottes : aucun prix au kg exploitable. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `j02oky` | Galanga séché | — | — | `no-category` : Galanga séché ; aucun tag OFF, comme pour equ6wc « Galanga » ; en:ginger est un proxy trop éloigné en prix et en arôme. |
| `j2l8hj` | Cébettes | — | — | `duplicate` : Doublon de j7as8d « Cébette - Ciboule - Cive - Oignon vert » (CATEGORY en:scallions, 15 prix UNIT / 11 magasins). |
| `ja17ja` | Huile de coco désodorisée | — | — | `duplicate` : Doublon de 6bm4lq « huile de coco », dont la note couvre explicitement vierge et désodorisée (même tag en:coconut-oils). |
| `je0ign` | Oignon Vert | — | — | `duplicate` : Doublon de j7as8d « Cébette - Ciboule - Cive - Oignon vert » : même ingrédient, déjà tarifé CATEGORY en:scallions (15 prix UNIT, 11 magasins). |
| `juv4ip` | amandes | — | — | `duplicate` : Doublon de fuhtcw « Amande » (PRODUCT en:almonds) ; le finding doublons/composites du catalogue propose de garder fuhtcw et de supprimer juv4ip ; type legumes divergent. |
| `k2rneh` | Sirop de sureau | — | — | `no-category` : Sirop de sureau ; aucun tag dédié ; fr:Confitures de sureau (1 prix) et la boisson gazeuse à la fleur de sureau (1 prix) sont d'autres produits ; recettes en l/ml. |
| `kjh2pu` | cumin, piment, sel, poivre | — | — | `composite` : Mélange de quatre ingrédients distincts saisis sur une seule ligne ; aucun produit OFF ne correspond ; les refs Cumin, Paprika, Sel et Poivre couvrent déjà chaque composant. |
| `kmwg8w` | Foie (abats) | — | — | `no-category` : Foie sans espèce ; aucun tag générique (en:livers absent), seulement des foies par espèce : en:pork-liver 10 prix mais 8 produits (juste au seuil, trop fragile), en:chicken-liver 20 prix (19 produits) et fr:foie-de-poulet-cru 13 prix supposent une volaille non précisée ; en:offals 113 prix mélange tripes, rognons, cœurs et langues, trop hétérogène. |
| `krizq0` | Pandan (extrait de) | — | — | `no-category` : Extrait de pandan ; aucun tag OFF (recherches pandan / pandanus vides) ; usage 1 c. à soupe. |
| `kt0wyw` | Estragon | — | — | `no-category` : Estragon frais (2 bottes en recette) ; en:tarragon CATEGORY n'a qu'un prix pour un magasin ; le tag PRODUCT (28 prix, 11 produits) est du séché en sachets de 4 à 15 g, qui surestime fortement la botte fraîche. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `ktlybm` | Eau de rose | — | — | `insufficient-data` : Eau de rose ; en:rose-waters ne porte qu'un seul prix, sous le seuil ; aucun autre tag spécifique. |
| `lgcsqd` | Huïtre (fruits de mer) | — | — | `no-category` : Huître ; aucun tag du coquillage : en:oyster-sauces (29 prix) est la sauce d'huître et en:oyster-mushrooms les pleurotes ; en:oysters absent, aucune catégorie vrac/frais dans l'index. |
| `ljin96` | garam  massala | — | — | `duplicate` : Doublon de 1akmaa « Garam Masala » (double espace et casse près) ; le tag en:garam-masalas ne porte que 4 prix sur 1 produit, aucun des deux n'est tarifable. |
| `ljzb7j` | Eau | — | — | `no-category` : Eau du robinet par défaut, coût négligeable : en:waters est dominé par les eaux minérales en bouteille (Badoit, Salvetat), proxy trompeur pour une recette. |
| `lw52ml` | essence amandes amères | — | — | `no-category` : Extrait concentré d'amande amère ; aucun tag OFF (en:almond-extracts absent) ; en:vanilla-extract ne convient pas ; usage 1 c. à café (5 ml), quantité négligeable. |
| `m1hioo` | Fraise des bois | — | — | `no-category` : Aucun tag fraise des bois ; en:strawberries ne convient pas, c'est un produit distinct dont le prix au kg est plusieurs fois supérieur. |
| `m42cma` | Pâte à pain | — | — | `no-category` : Pâte à pain crue ; aucun tag OFF de pâte à pain ; en:raw-doughs (129 prix) est dominé par la pâte à pizza, la pâte feuilletée et la pâte brisée, pas le pain. |
| `m62ark` | Biche (volaille et gibier) | — | — | `no-category` : en:venison 1 prix, en:deer-fresh-meat 1, en:roe-deer-meat 1, en:game 6 prix (2 produits, dont terrines) : tous sous le seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `m6gmgq` | Citron confit | — | — | `insufficient-data` : Pas de tag pour le citron confit au sel (beldi) : fr:Citrons en saumure et fr:Citrons marinés n'ont qu'un prix chacun, fr:Purée de citrons confits 6 prix ; en:candied-fruits (45 prix) est du citron confit au sucre, autre produit. |
| `ml02ss` | Ris (abats) | — | — | `insufficient-data` : en:calf-sweetbread 1 prix, 1 produit (ris de veau, 250 g) ; sous le seuil ; aucun autre tag ris. |
| `n2l0fi` | Pâte feuilletée végane sans gluten | — | — | `duplicate` : Doublon de 40wkon (Pate feuilleté sans gluten et vegan), non tarifable : OFF n'a aucun tag sans gluten de pâte feuilletée, et en:puff-pastry-sheets est déjà porté par la ref Pate feuilletée (h1levi). |
| `n5xlof` | Rôti Orloff (veau) | — | — | `composite` : Plat cuisiné (rôti de veau, béchamel, fromage) ; aucun tag produit pertinent, en:veal-meat ne couvre que la viande seule. |
| `nxdt78` | Piment (autre) | — | — | `no-category` : « Piment (autre) » est une ref fourre-tout sans produit identifiable ; en:chili-peppers (197 prix) mélange poudres, piments frais, harissa et sauces ; les formes précises ont déjà leurs refs (poudre fmc1dm, paprika 0p7ynz, flocons 5k7zz4). |
| `o483rs` | Hareng (poisson) | — | — | `no-category` : Hareng ; en:herring 50 prix (31 produits, 49 au kg) mais essentiellement des filets fumés ou marinés (en:smoked-herrings 23 produits co-taggés) ; aucun hareng frais taggé : le prix du fumé majore nettement le frais, proxy écarté. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `o5vfrd` | Semoule couscous sans gluten | — | — | `no-category` : Aucun tag OFF de couscous ou semoule sans gluten ; en:gluten-free-flours n'a qu'1 prix et couvre la farine, pas la semoule ; les tags couscous (en:durum-wheat-semolinas-for-couscous) sont au blé dur et fausseraient le prix. |
| `o78frv` | Oeuf d'autruche | — | — | `no-category` : Œuf d'autruche ; aucun tag OFF (en:chicken-eggs ne couvre que l'œuf de poule, aucune catégorie autruche) ; usage anecdotique (1 œuf, ~1,5 kg). |
| `oafcb5` | Algue Kombu | — | — | `duplicate` : Doublon de la ref cd0g12 « Algue kombu séchée » : même ingrédient, mêmes recettes (ramen, soupe miso) ; le kombu n'a de toute façon aucun tag spécifique. |
| `obd7fb` | graine de nigelle | — | — | `insufficient-data` : fr:Nigelles 2 prix (1 produit) ; en:whole-cumin-seeds (20 prix) est du cumin malgré un exemple nigelle ; sous le seuil. |
| `og3g25` | Citronelle | — | — | `duplicate` : Doublon de t2e14k « Citronnelle (bâton) », non tarifée : en:lemon-grass n'a que 9 prix dérivables au kg (< 10), dominés par la citronnelle moulue ou séchée. |
| `p200bb` | Cornichons | — | — | `duplicate` : Doublon de 77kyi3 « Cornichon » (en:pickled-gherkins, 223 prix, 104 produits) : simple variante plurielle du catalogue. |
| `p4tg0v` | Farine de soja | — | — | `no-category` : Aucun tag farine de soja dans l'index (en:soy-flours et en:soya-flours absents) ; en:soy-beans couvre la graine. |
| `pi7nqu` | Catalonia | — | — | `no-category` : Catalonia (chicorée italienne) : aucun tag OFF dédié ; en:chicory PRODUCT n'a que 2 prix (endives) et en:leaf-salads CATEGORY est une catégorie de salades, pas cette variété ; la nutrition utilise CIQUAL 20163 « Chicorée verte, crue » en approximation. |
| `pny4sg` | Coeur (abats) | — | — | `no-category` : Aucun tag OFF pour le cœur ; en:offals (113 prix) mélange foies, langues, boudins et tripes, trop hétérogène ; espèce non précisée au catalogue (bœuf par défaut CIQUAL). |
| `ppk4ed` | Bigorneaux (fruits de mer) | — | — | `no-category` : Aucun tag bigorneau/whelk/periwinkle ; en:snails (46 prix) désigne les escargots de Bourgogne, pas les fruits de mer. |
| `q44d8f` | Palourde (fruits de mer) | — | — | `no-category` : Palourde ; aucun tag palourde/clams dans l'index ; en:shellfish 6 prix est un fourre-tout (cassoulet, bourguignon, noix Saint-Jacques) inexploitable ; aucun prix vrac. |
| `qagkr3` | Céleri | — | — | `duplicate` : Terme générique : le catalogue porte déjà Céleri branche (78fo97, CATEGORY en:celery-stalk, déjà curée) et Céleri rave (2145vg) ; aucun usage recette ne permet de trancher, pas de donnée propre. |
| `qf36yq` | Sept épices libanais | — | — | `composite` : Mélange libanais de sept épices ; aucun tag dédié (seven / libanais vides) ; en:spice-mix (61 prix) mélange tous les mélanges et ne permet pas d'isoler la recette ; les composants (cannelle, muscade, girofle, cumin, coriandre…) sont déjà tarifés séparément. |
| `qf8h6r` | Dorade (poisson) | — | — | `insufficient-data` : en:breams n'a qu'1 prix CATEGORY (1 magasin) et aucun tag PRODUCT ; aucune base au-dessus du seuil pour la dorade. |
| `qgsomm` | Truite (poisson) | — | — | `no-category` : Truite ; en:trouts 91 prix dont 48 co-taggés en:smoked-trouts, en:farmed-trouts 19 dont 11 fumés ; la truite fraîche n'est pas isolable au-dessus du seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `qr0xwp` | Sole (poisson) | — | — | `no-category` : Aucun tag OFF pour la sole ; les correspondances sur « sole » sont des mots français sans rapport (pommes rissolees, veloutés) ; en:fishes est trop large (thon en conserve et plats préparés). |
| `qzrsoa` | Graines de courge | — | — | `duplicate` : Doublon de p54w0z « graines de citrouille » (même CIQUAL 15064, citrouille = courge) ; même tag en:pumpkin-seeds. |
| `rtj08p` | Algue Nori | — | — | `insufficient-data` : en:nori-seaweeds et en:dried-nori-seaweeds n'ont que 8 prix / 6 produits ; en:dried-seaweeds (17 prix) mélange nori, wakame et salades d'algues, même limite que pour le kombu (cd0g12) : pas de tag spécifique au-dessus du seuil. |
| `ruhtax` | Agar-agar | — | — | `composite` : Pas de catégorie OFF stable ; quantité d'usage négligeable. |
| `rvgyy5` | sirop de rose | — | — | `no-category` : Sirop de rose ; aucun tag dédié ; en:rose-waters (1 prix) est de l'eau de rose et fr:Arômes de rose (2 prix) un arôme, pas le sirop ; recettes en ml. |
| `rxvf6y` | Noix de coco rapée | — | — | `duplicate` : Doublon de coa5dh « Noix de coco râpée » (même ingrédient, accent manquant) : même tag en:grated-coconut déjà curé, aucune variante produit à isoler. |
| `svrouu` | Tête de veau (abats) | — | — | `no-category` : Tête de veau ; aucun tag spécifique ; en:head-cheese (7 prix, 4 produits) est du fromage de tête de porc et reste sous le seuil ; en:offals (113 prix) mélange foies, tripes et langues, trop hétérogène. |
| `turz3b` | crème fouettée | — | — | `duplicate` : Doublon de n3rggt « creme fouettee » (PRODUCT en:whipped-creams, 90 prix, 20 produits) ; le finding doublons/composites du catalogue propose de garder n3rggt et de supprimer turz3b. |
| `uitxe2` | Oie (volaille et gibier) | — | — | `no-category` : Oie ; aucun tag de viande : en:foies-gras-from-gooses (2 prix), en:goose-rillettes (5) et en:sauteed-potato-with-goose-fat (11) ne couvrent que le foie, la rillette et la graisse ; en:geese absent. |
| `un0thk` | Cassis | — | — | `insufficient-data` : Cassis frais : CATEGORY en:blackcurrants n'a qu'1 prix (1 magasin) et aucun tag PRODUCT pour le fruit ; les tags disponibles (confitures, gelées, sirops, liqueurs) sont d'autres produits. |
| `unob4x` | pate de datte | — | — | `insufficient-data` : Pâte de dattes ; en:date-pastes n'a que 2 prix (2 produits) ; en:dates (91 prix) est la datte entière, proxy trop éloigné pour une pâte. |
| `up1ydm` | feuille de pâte à  samoussa | — | — | `duplicate` : Doublon de 36uk6j « Feuilles de brick » (même CIQUAL 51550, nom à double espace) ; également doublon de 9ip91h. |
| `upmilx` | Chevreuil (volaille et gibier) | — | — | `no-category` : en:venison 1 prix, en:venison-haunch 1, en:roe-deer-meat 1, en:game 6 prix (2 produits, dont une terrine) : tous sous 10 prix ; le chevreuil cru n'est pas isolable. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `veh1lf` | Purée d'ail noir | — | — | `insufficient-data` : Purée d'ail noir ; en:black-garlic n'a qu'1 prix (1 produit, sans unité dérivable) ; usage 1 gr, quantité négligeable. |
| `vet0jj` | Doenjang | — | — | `no-category` : Pâte de soja fermentée coréenne ; aucun tag OFF dédié ; en:misos (25 prix, 14 produits) reste du miso japonais, proxy trop éloigné pour un ingrédient utilisé à 1 kg dans le bibimbap. |
| `vfk7w4` | Coque (fruits de mer) | — | — | `no-category` : Aucun tag OFF pour la coque (mollusque) ; en:shellfish (6 prix, 5 produits) est trop générique et sous le seuil ; en:mollusc mélange moules, huîtres et céphalopodes. |
| `vglv14` | Philadelphia | — | — | `duplicate` : Doublon de 2s1qoq « Philadelphia ou autre marque moins cher » (PRODUCT en:cream-cheeses, 341 prix, 128 produits), qui couvre explicitement la marque. |
| `vn8xan` | Lièvre (volaille et gibier) | — | — | `no-category` : Lièvre ; aucun tag de viande : en:meals-with-rabbit-or-hare 14 prix ne contient que des plats préparés (lapin chasseur), en:venison 1 prix et en:roe-deer-meat 1 prix concernent le chevreuil ; pas de catégorie vrac. |
| `vu6frz` | Moutarde douce en flacon  | — | — | `duplicate` : Doublon de 5c1b20 « Moutarde » (en:mustards, 762 prix) : la moutarde douce est la moutarde standard ; « en flacon » n'est qu'un format. |
| `w9cfv1` | Farine de kamut | — | — | `no-category` : Aucun tag kamut/khorasan dans l'index (en:kamut-flours et en:khorasan-wheat-flours absents) ; en:common-wheat-flours couvrirait à tort une autre espèce. |
| `w9kkd2` | Zestes de citron séchés | — | — | `no-category` : Zestes de citron séchés ; aucun tag dédié (en:candied-lemon est du citron confit, en:candied-orange-zest ne couvre que l'orange) ; usage en cuillère, quantité négligeable. |
| `wdq9sd` | Pepperoni (charcuterie) | — | — | `no-category` : en:pepperoni absent de l'index ; en:pepperoni-pizzas 9 prix (2 produits) sous le seuil et ne couvre que des pizzas, pas le pepperoni seul. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation). |
| `wkp8a0` | papier cuisson | — | — | `non-food` : Papier cuisson : consommable non alimentaire, hors périmètre de la collection des prix d'ingrédients. |
| `wr5x7u` | asa foetida | — | — | `no-category` : Asa foetida (hing) ; aucun tag OFF ; épice utilisée en pincée. |
| `wrvr6h` | Rognons de porc (abats) | — | — | `no-category` : Aucun tag rognon de porc ; en:beef-kidney 14 prix ne couvre que le rognon de bœuf cuisiné, autre espèce et produit transformé. |
| `x6je0g` | Pate filo (1 feuille) | — | — | `duplicate` : Doublon de 7tvtlu « Pâte filo » : même ingrédient vendu à la feuille ; la ref parente est elle-même unpriced (en:phyllo-dough 1 prix, 1 produit). |
| `xc0m2b` | Crème d'orge | — | — | `no-category` : Aucun tag dédié à la crème d'orge ; en:barley couvre le grain/perlé (15 prix dont un plat cuisiné), en:barley-flours 2 prix, en:barley-based-drinks 1 prix : proxies trop éloignés ou sous le seuil. |
| `xhd36o` | Oeuf d'oie | — | — | `no-category` : Aucun tag œuf d'oie dans l'index (en:goose-eggs absent) ; en:eggs ne couvre que l'œuf de poule. |
| `xqmcoe` | curry feuilles | — | — | `no-category` : Feuilles de curry fraîches (karipatta) ; OFF n'a ni en:curry-leaves ni équivalent ; en:curry-powders et en:curry-pastes sont des préparations, pas la feuille. |
| `y41a1c` | Perche (poisson) | — | — | `no-category` : Aucun tag perche/perch dans l'index ; en:fishes est trop large (thon en conserve et plats préparés). |
| `yb5s26` | Carpe (poisson) | — | — | `no-category` : Aucun tag OFF pour la carpe ; pas de tag de poisson d'eau douce dans l'index ; en:fishes est trop large (poissons marins et plats préparés). |
| `ybc4p4` | Praslin en poudre | — | — | `composite` : Praslin = poudre de pralines (amandes ou noisettes + sucre), préparation ; aucun tag poudre de praline dans l'index ; en:french-pralines 9 prix (pralines entières) sous le seuil et en:ground-almonds ne couvre que l'amande en poudre. |
| `yi8qce` | Raifort en poudre | — | — | `no-category` : Raifort en poudre ; aucun tag de raifort déshydraté ; en:fresh-horseradish (14 prix) et en:grated-horseradish (13 prix) sont du raifort râpé frais en bocal, condiment humide, pas la poudre. |
| `yl86w7` | Yaourt nature | — | — | `duplicate` : Doublon de xahmrh « Yaourt de vache » (en:plain-yogurts, 373 prix / 184 produits), dont la note couvre explicitement le yaourt nature au lait de vache. |
| `yonror` | Mulet (poisson) | — | — | `no-category` : Mulet ; aucun tag : en:surmullet 2 prix est du rouget-barbet (autre espèce) ; en:mullets absent, aucune catégorie vrac de mulet dans l'index. |
| `z6hnb8` | Zestes d'orange | — | — | `no-category` : Aucun tag de zeste d'orange frais ; en:candied-orange-zest (8 prix, 2 produits) est du zeste confit, produit différent ; en:oranges est le fruit ; usage à l'unité (3 lignes), quantité négligeable. |
| `z7il6a` | Cima di Rapa | — | — | `no-category` : Aucun tag cima di rapa / broccoli raab ; en:broccoli (Brassica oleracea) et en:turnip (navet) sont d'autres légumes, proxy écarté. |
| `zq1y8c` | Fécule de tapioca | — | — | `duplicate` : Doublon de v212im « Farine de tapioca » (même CIQUAL 4000, en:starches en proxy) ; en:tapioca est trop maigre (10 prix dont 7 au kg) pour être tarifé directement. |
| `zuoe9n` | Raie (poisson) | — | — | `no-category` : Aucun tag raie/skate/ray dans l'index ; en:fishes est trop large (thon en conserve et plats préparés). |
| `02a93f` | biscuit de Savoie | oui (n=95) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `0g08xt` | Poudre de noisettes | oui (n=11) | non | bio aucun prix |
| `0iywi5` | Jus de cerise | oui (n=2) | non | bio aucun prix |
| `0u1nxk` | fruit du dragon | oui (n=4) | non | bio aucun prix |
| `0vyz4s` | Maroilles | oui (n=7) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `1akmaa` | Garam Masala | non | oui (n=4) | conv. aucun prix |
| `1c03zm` | Kaki | non | oui (n=8) | conv. 1 prix retenus, sous 2 après dédup + cap |
| `1nb85u` | Farine de riz blanche | non | oui (n=18) | conv. aucun prix |
| `210swc` | Farine de coco | non | oui (n=2) | conv. aucun prix |
| `2145vg` | Céleri rave | non | oui (n=10) | conv. aucun prix |
| `23wvxs` | Rillettes de canard (charcuterie) | oui (n=14) | non | bio aucun prix |
| `2a0lnj` | gousse de vanille | oui (n=11) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `2iyyi9` | Paupiette (veau) | oui (n=13) | non | bio aucun prix |
| `2j9y2v` | Menthe | oui (n=3) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `2juq3x` | Sel | oui (n=22) | non | bio aucun prix |
| `2ofoh1` | Jarret (osso bucco) (veau) | oui (n=18) | non | bio aucun prix |
| `2wbi6u` | Travers (porc) | oui (n=44) | non | bio aucun prix |
| `31bhpd` | Pralines roses de Lyon | oui (n=3) | non | bio aucun prix |
| `36uk6j` | Feuilles de brick | oui (n=12) | non | bio aucun prix |
| `3h1ucp` | Groseille | non | oui (n=2) | conv. aucun prix |
| `3tifny` | Vermicelle de Riz | oui (n=20) | non | bio aucun prix |
| `3umx7k` | Paleron, macreuse (boeuf) | oui (n=2) | non | bio aucun prix |
| `442u8i` | Boudin noir (charcuterie) | oui (n=25) | non | bio aucun prix |
| `44eutn` | échine (porc) | oui (n=13) | non | bio aucun prix |
| `4be4ic` | Levure de bière | oui (n=24) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `4n95t5` | Harissa | oui (n=49) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `5dcfzk` | Lait concentré sucré | oui (n=32) | non | bio aucun prix |
| `5mdklh` | Lard (charcuterie) | oui (n=31) | non | bio aucun prix |
| `5ryt7y` | Farine de seigle | non | oui (n=2) | conv. aucun prix |
| `5yclak` | Canard (volaille et gibier) | oui (n=57) | non | bio aucun prix |
| `63dvqz` | Filet mignon (porc) | oui (n=6) | non | bio aucun prix |
| `6ezq59` | Toastinette fromage burger | oui (n=9) | non | bio aucun prix |
| `6izdfu` | Sumac | oui (n=2) | non | bio aucun prix |
| `6izg8x` | Pâté de foie (charcuterie) | oui (n=15) | non | bio aucun prix |
| `6z655r` | Romarin | oui (n=20) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `70q6zb` | Boudin blanc (charcuterie) | oui (n=17) | non | bio aucun prix |
| `70v04n` | Bourguignon (boeuf) | oui (n=2) | non | bio aucun prix |
| `7aceyw` | Ananas | oui (n=2) | non | bio aucun prix |
| `7ahzm0` | Olives Noires Dénoyautées | oui (n=35) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `7b8r4n` | Champignon shiitake séché | non | oui (n=6) | conv. 1 prix retenus, sous 2 après dédup + cap |
| `7dlfuw` | Purée d'amande | non | oui (n=70) | conv. aucun prix |
| `7hmy3k` | Salsifis | oui (n=2) | non | bio aucun prix |
| `7l4sfz` | Edam | oui (n=19) | non | bio aucun prix |
| `7lakpz` | poivre blanc moulue | oui (n=23) | non | bio aucun prix |
| `7sejg1` | églefin ou aiglefin (poisson) | oui (n=6) | non | bio aucun prix |
| `7skune` | Pamplemousse | oui (n=6) | non | bio aucun prix |
| `7y1kd8` | Oeuf de caille | oui (n=8) | non | bio aucun prix |
| `82a9ot` | Pignon de pin | oui (n=15) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `861x4y` | Farine d'épeautre | non | oui (n=7) | conv. 1 prix retenus, sous 2 après dédup + cap |
| `89945bda5f0b` | Véganaise | non | oui (n=5) | conv. aucun prix |
| `8bssc5` | Collier (agneau) | oui (n=15) | non | bio aucun prix |
| `8ctt74` | Côtelette (porc) | oui (n=13) | non | bio aucun prix |
| `8d1cfa5bf2ae` | Huile d'arachide | oui (n=19) | non | bio aucun prix |
| `8h4kzl` | Poitrine (veau) | oui (n=18) | non | bio aucun prix |
| `8nbcjp` | Fécule de maïs (Maïzena) | oui (n=21) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `8u0rev` | Sauce piment chipotle | oui (n=5) | non | bio aucun prix |
| `8uw1t6` | Poitrine (porc) | oui (n=22) | non | bio aucun prix |
| `946ddw` | Gluten pur | non | oui (n=2) | conv. aucun prix |
| `95lffa` | Leerdammer | oui (n=4) | non | bio aucun prix |
| `9f35oz` | Sarrasin | non | oui (n=10) | conv. 1 prix retenus, sous 2 après dédup + cap |
| `9j4s8v` | épaule (agneau) | oui (n=15) | non | bio aucun prix |
| `9o3793` | Baies roses | oui (n=5) | non | bio aucun prix |
| `9qrveq` | Piment oiseau | oui (n=8) | non | bio aucun prix |
| `a3widy` | Emincés de poulet (volaille et gibier) | oui (n=24) | non | bio aucun prix |
| `ab50bc` | Farine d'avoine | non | oui (n=5) | conv. aucun prix |
| `ade8hh` | Biscuit vegan et sans gluten | oui (n=40) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `aqc9d4` | épaule cuite dégraissée (porc) | oui (n=7) | non | bio aucun prix |
| `aspkm2` | Gouda en tranche | oui (n=47) | non | bio aucun prix |
| `azpv5r` | Cardamome | oui (n=15) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `b2ei4f` | Rôti (porc) | oui (n=13) | non | bio aucun prix |
| `b3wxxe` | Jarret pot au feu (boeuf) | oui (n=8) | non | bio aucun prix |
| `b8axth` | Côte première (porc) | oui (n=13) | non | bio aucun prix |
| `bbwo4n` | Tamari (sauce) | non | oui (n=11) | conv. aucun prix |
| `bdx3gq` | Piment d'espelette | oui (n=23) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `bewdsh` | Filet (veau) | oui (n=15) | non | bio aucun prix |
| `blwjma` | Escalope (veau) | oui (n=18) | non | bio aucun prix |
| `bucais` | Mortadelle (charcuterie) | oui (n=21) | non | bio aucun prix |
| `bwjxy3` | huile de pépins de raisin | oui (n=16) | non | bio aucun prix |
| `c88lz8` | Câpres | oui (n=37) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `cabud5` | Chou-rave | non | oui (n=7) | conv. 1 prix retenus, sous 2 après dédup + cap |
| `cgk776` | Estragon séché | oui (n=15) | non | bio aucun prix |
| `chmx44` | Cantal | oui (n=20) | non | bio aucun prix |
| `civ587` | Farine de riz gluant | non | oui (n=18) | conv. aucun prix |
| `cuqv5x` | Rognon boeuf (abats) | oui (n=9) | non | bio aucun prix |
| `cvd8ul` | sucre de palme | non | oui (n=9) | conv. aucun prix |
| `cxldjv` | Calamar (fruits de mer) | oui (n=12) | non | bio aucun prix |
| `d0ba1k` | Dindonneau (volaille et gibier) | oui (n=33) | non | bio aucun prix |
| `d5zbfl` | fenugrec moulu | non | oui (n=2) | conv. aucun prix |
| `d73rvh` | Morue (poisson) | oui (n=59) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `dar9kl` | Beaufort | oui (n=7) | non | bio aucun prix |
| `dc8855` | Cumin | oui (n=34) | non | bio aucun prix |
| `dex52s` | mélange 4 épices | oui (n=8) | non | bio aucun prix |
| `dgwl19` | Sucre vanillé | oui (n=17) | non | bio aucun prix |
| `dj9knx` | Rôti de dinde (volaille et gibier) | oui (n=33) | non | bio aucun prix |
| `dmlfsq` | Colin (poisson) | oui (n=74) | non | bio aucun prix |
| `dmmv7e` | Prosciutto (charcuterie) | oui (n=6) | non | bio aucun prix |
| `dr1bbg` | Piment vert | oui (n=8) | non | bio aucun prix |
| `dsiv59` | Chorizo (charcuterie) | oui (n=59) | non | bio aucun prix |
| `dzqmba` | Yaourt grec de vache | oui (n=36) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `dzwb3b` | Cerise aux sirop | oui (n=6) | non | bio aucun prix |
| `e22a1q` | Escalope de dinde (volaille et gibier) | oui (n=33) | non | bio aucun prix |
| `enbx1o` | lait de cajou | oui (n=5) | non | bio aucun prix |
| `eyaozj` | Airelle | non | oui (n=2) | conv. aucun prix |
| `ezhrgx` | Munster | oui (n=27) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `f7dxsh` | Andouillette (charcuterie) | oui (n=8) | non | bio aucun prix |
| `f7wbmo` | Rhubarbe | oui (n=2) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `fgawbx` | Moule (fruits de mer) | oui (n=6) | non | bio aucun prix |
| `fmc1dm` | Piment en poudre | oui (n=10) | non | bio aucun prix |
| `fqilxx` | Farine d'orge | non | oui (n=2) | conv. aucun prix |
| `fqoi4u` | Vinaigre de Xérès | oui (n=18) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `g7zmx1` | Pancetta (charcuterie) | oui (n=7) | non | bio aucun prix |
| `gk7kod` | Cassonade | oui (n=31) | non | bio aucun prix |
| `go4nam` | Coing | oui (n=2) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `h32yhh` | Jambon de Bayonne (charcuterie) | oui (n=19) | non | bio aucun prix |
| `h4obe8` | Madère | oui (n=42) | non | bio aucun prix |
| `h58dek` | Chocolat praliné | oui (n=8) | non | bio aucun prix |
| `hhdjkd` | Maïs | oui (n=19) | non | bio aucun prix |
| `hk4zd0` | Petit salé (charcuterie) | oui (n=22) | non | bio aucun prix |
| `i0x1yw` | Langue de boeuf (abats) | oui (n=13) | non | bio aucun prix |
| `i7dbn1` | Collier (blanquette) (veau) | oui (n=18) | non | bio aucun prix |
| `i8uddf` | Rosette (charcuterie) | oui (n=64) | non | bio aucun prix |
| `ibn1yk` | Viande hachée (porc) | oui (n=14) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `ich6gs` | Jambon de dinde (charcuterie) | oui (n=42) | non | bio aucun prix |
| `ig2rla` | Poulet rôti (volaille et gibier) | oui (n=43) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `ikdk3g` | Eau de fleur d'oranger | oui (n=24) | non | bio aucun prix |
| `ip42wi` | Côte échine (porc) | oui (n=13) | non | bio aucun prix |
| `izd01q` | Crème fraîche épaisse entière | oui (n=13) | non | bio aucun prix |
| `j18saz` | Noix (veau) | oui (n=18) | non | bio aucun prix |
| `j3mr9h` | Grenade | oui (n=8) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `j84olg` | Feuille de laurier | oui (n=6) | non | bio aucun prix |
| `joq11n` | Noix de Saint-Jacques (fruits de mer) | oui (n=27) | non | bio aucun prix |
| `jrxvb9` | Rillettes d'oie (charcuterie) | oui (n=5) | non | bio aucun prix |
| `k3bg0l` | Jus de poire | oui (n=5) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `k6injl` | Vinaigre de riz | oui (n=10) | non | bio aucun prix |
| `kpwakb` | huile de chanvre | non | oui (n=2) | conv. aucun prix |
| `kzomvp` | Sambal oelek | oui (n=2) | non | bio aucun prix |
| `l5wy0o` | épaule (veau) | oui (n=18) | non | bio aucun prix |
| `l9h5zr` | Rôti (veau) | oui (n=18) | non | bio aucun prix |
| `laq4wn` | Cheddar | oui (n=76) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `lhdqvi` | Farine de châtaigne | non | oui (n=9) | conv. aucun prix |
| `lire4e` | Seiche (poisson) | oui (n=5) | non | bio aucun prix |
| `lk4tk0` | Crème Chantilly | oui (n=14) | non | bio aucun prix |
| `lm7zqh` | Glucose | oui (n=4) | non | bio aucun prix |
| `lny16c` | sucre blanc | oui (n=69) | non | bio aucun prix |
| `lu4rod` | Langue de veau (abats) | oui (n=14) | non | bio aucun prix |
| `lwj6za` | Escalope de poulet (volaille et gibier) | oui (n=20) | non | bio aucun prix |
| `m5zboz` | moutarde graine | oui (n=4) | non | bio aucun prix |
| `m8rseq` | Algue wakamé séchée | non | oui (n=3) | conv. aucun prix |
| `mesg7t` | Nouilles de riz | oui (n=24) | non | bio aucun prix |
| `mfjyx5` | Saint-Paulin | oui (n=3) | non | bio aucun prix |
| `mmvfvp` | purée de noix de cajou | non | oui (n=12) | conv. 1 prix retenus, sous 2 après dédup + cap |
| `mt0iyq` | Gigot (agneau) | oui (n=12) | non | bio aucun prix |
| `mv18mg` | Bacon (charcuterie) | oui (n=68) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `mwavdx` | piment rouge frais | oui (n=8) | non | bio aucun prix |
| `mz93p4` | Agneau | oui (n=15) | non | bio aucun prix |
| `n3rggt` | creme fouettee | oui (n=57) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `ngl32x` | Cabillaud (poisson) | oui (n=59) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `nnkg8f` | Aneth aromatique | oui (n=13) | non | bio aucun prix |
| `np0cbk` | Jambon cru (charcuterie) | oui (n=148) | non | bio aucun prix |
| `nxk1ar` | Farine de millet | non | oui (n=2) | conv. aucun prix |
| `o2eixm` | Côte (veau) | oui (n=18) | non | bio aucun prix |
| `o627mw` | Farine de pois chiche | non | oui (n=11) | conv. 1 prix retenus, sous 2 après dédup + cap |
| `o6snoi` | Pot au feu (boeuf) | oui (n=2) | non | bio aucun prix |
| `ob3net` | Reblochon | oui (n=33) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `oe4cqe` | Bifteck (boeuf) | oui (n=4) | non | bio aucun prix |
| `on84nb` | Melon | oui (n=12) | non | bio aucun prix |
| `oxiae3` | Sriracha | oui (n=19) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `oygozr` | Farine de riz | non | oui (n=18) | conv. aucun prix |
| `oyjc63` | Nouilles de riz Phö | oui (n=24) | non | bio aucun prix |
| `pgb7lh` | Limande (poisson) | oui (n=8) | non | bio aucun prix |
| `phv1to` | Sucre glace | oui (n=21) | non | bio aucun prix |
| `pvia1r` | Gruyère | oui (n=8) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `pxtrie` | Jus de fraise | oui (n=6) | non | bio aucun prix |
| `q28bck` | Oignon en poudre | oui (n=6) | non | bio aucun prix |
| `q3efpw` | Salami (charcuterie) | oui (n=18) | non | bio aucun prix |
| `q6h1hp` | Cuisse de dinde (volaille et gibier) | oui (n=10) | non | bio aucun prix |
| `q890ia` | Côtelette (agneau) | oui (n=15) | non | bio aucun prix |
| `qikzlk` | Gouda | oui (n=47) | non | bio aucun prix |
| `qr5k9j` | Magret de canard fumé (charcuterie) | oui (n=2) | non | bio aucun prix |
| `r7zz4s` | Fêves | oui (n=2) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `rcbo9g` | Lieu (poisson) | oui (n=70) | non | bio aucun prix |
| `rjm0v6` | jus de goyage | oui (n=18) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `rn44lx` | Cranberries séchées | oui (n=6) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `rv1rfv` | Gochujang | oui (n=2) | non | bio aucun prix |
| `s0sjb1` | Crème de riz | non | oui (n=21) | conv. aucun prix |
| `s8j4ff` | Basilic | non | oui (n=3) | conv. aucun prix |
| `sb5cr6` | Viande hachée (veau) | oui (n=18) | non | bio aucun prix |
| `sfcy1d` | Pâte de poivron | non | oui (n=4) | conv. aucun prix |
| `sip7kr` | Côte (agneau) | oui (n=15) | non | bio aucun prix |
| `smh61n` | Piment oiseau frais  | oui (n=8) | non | bio aucun prix |
| `swnonq` | Livarot | oui (n=74) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `t2e14k` | Citronnelle (bâton) | oui (n=8) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `t34cw9` | Langouste (fruits de mer) | oui (n=4) | non | bio aucun prix |
| `t3szad` | Anis vert en poudre | oui (n=12) | non | bio aucun prix |
| `t5cuz3` | Sweet Chili Sauce | oui (n=9) | non | bio aucun prix |
| `ta6o8n` | Fourme d'Ambert | oui (n=57) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `titfjt` | Hampe grillée (boeuf) | oui (n=5) | non | bio aucun prix |
| `tlytgh` | Cranberries | oui (n=3) | non | bio aucun prix |
| `tnlr3b` | Homard (fruits de mer) | oui (n=5) | non | bio aucun prix |
| `u21jed` | Endive | oui (n=5) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `u9z2he` | Sucre en poudre | oui (n=69) | non | bio aucun prix |
| `uak5z9` | Cerfeuil | oui (n=6) | non | bio aucun prix |
| `ucayk1` | Flétan (poisson) | oui (n=2) | non | bio aucun prix |
| `ufwzvi` | Cervelas (charcuterie) | oui (n=128) | non | bio aucun prix |
| `uid60d` | Menthe séchée | oui (n=4) | non | bio aucun prix |
| `uja9ip` | Canneberge | non | oui (n=2) | conv. aucun prix |
| `uwpe3a` | Artichaut | oui (n=10) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `v08e8s` | lait d'épeautre | non | oui (n=32) | conv. aucun prix |
| `vgec6e` | Levure chimique | oui (n=18) | non | bio aucun prix |
| `vu8y8c` | Nouilles chinoises | oui (n=31) | non | bio aucun prix |
| `wcvin0` | Champignons séchés | oui (n=22) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `whpsd8` | champignons de paris surgelés | oui (n=9) | non | bio aucun prix |
| `wxocup` | Zaatar (zathar) | oui (n=2) | non | bio aucun prix |
| `x7e30y` | fenouil graine | oui (n=13) | non | bio aucun prix |
| `x7wu93` | Merlan (poisson) | oui (n=2) | non | bio aucun prix |
| `xavxvy` | Cuisse de poulet (volaille et gibier) | oui (n=23) | non | bio aucun prix |
| `xfon4f` | Farine de quinoa | non | oui (n=2) | conv. aucun prix |
| `xfx455` | Jus de canneberge | non | oui (n=3) | conv. aucun prix |
| `xjwtly` | Crabe (fruits de mer) | oui (n=16) | non | bio aucun prix |
| `xm77fg` | Purée chataîgne sans sucre | non | oui (n=3) | conv. aucun prix |
| `xpw7ri` | Chair à saucisse (charcuterie) | oui (n=14) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `xtu4hf` | Litchi | oui (n=7) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `y16lzq` | Menthe fraîche | oui (n=3) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `ypd41e` | huile de lin | non | oui (n=9) | conv. aucun prix |
| `yqj5le` | Semoule de riz | oui (n=5) | non | bio aucun prix |
| `ywsa1s` | Blanc de poulet (volaille et gibier) | oui (n=20) | non | bio aucun prix |
| `yyo2yt` | Crème glacée fraise | oui (n=6) | non | bio aucun prix |
| `z6747e` | Basilic sec | oui (n=17) | non | bio aucun prix |
| `zat1zc` | Lait concentré (non sucré) | oui (n=15) | non | bio aucun prix |
| `zb9tj8` | Levure chimique sans gluten | oui (n=13) | non | bio aucun prix |
| `zgfqat` | Andouille (charcuterie) | oui (n=3) | non | bio aucun prix |
| `zkmmgt` | Sirop d'érable | non | oui (n=11) | conv. aucun prix |
| `zl7cx2` | Safran | oui (n=15) | non | bio aucun prix |
| `znpoor` | Haricots blancs | oui (n=6) | non | bio aucun prix |
| `zo92gu` | Menthe glaciale | oui (n=3) | non | bio 1 prix retenus, sous 2 après dédup + cap |
| `zoxy2t` | Fenugrec | non | oui (n=3) | conv. aucun prix |
| `zrixbv` | Flanchet (boeuf) | oui (n=5) | non | bio aucun prix |
| `zuu48m` | Lapin (volaille et gibier) | oui (n=5) | non | bio aucun prix |
| `zuwedv` | Bavette (boeuf) | oui (n=5) | non | bio aucun prix |

## Notes de curation

- `02a93f` biscuit de Savoie : Biscuit de Savoie (génoise) ; aucun tag dédié ; en:sponge-cakes 157 prix, 24 produits, 157 au kg (génoises, madeleines) sert de proxy industriel ; plancher 0,1 kg.
- `02w66c` Flocons d'avoine sans gluten : Flocons d'avoine ; aucun tag « sans gluten » spécifique au-dessus du seuil, en:rolled-oats (115 prix, 50 produits) sert de proxy ; l'avoine est naturellement sans gluten, seule la certification n'est pas isolée.
- `04loak` Cerises Griottes : Ref canonique de la griotte (xm058a est le doublon mal typé en animaux) ; en:cherries CATEGORY 17 prix au kg, 15 magasins.
- `09bywc` Coulis de tomates : Coulis/purée de tomates nature ; en:tomato-sauces serait trop large (sauces préparées).
- `0cng0w` dessert ya : Libellé tronqué (« dessert ya… »), produit non identifiable : aucun tag OFF ne peut être rattaché sans inventer ; les desserts lactés génériques (en:dairy-desserts, 5 236 prix) sont trop larges.
- `0d1fzw` Gingembre : Vrac/frais ; 57 prix au kg ; le tag PRODUCT en:ginger est dominé par le gingembre moulu.
- `0d5qub` yahourt de soja : Doublon de hlbwfd « Yaourt de soja » (en:soy-milk-yogurts, 298 prix au kg), simple variante orthographique.
- `0d5y4q` Fromage frais : Fromages frais nature (faisselle, brousse, cottage) ; 102 prix, 33 produits au kg ; le fromage blanc a sa propre ref (fr:fromages-blancs-natures) ; quelques produits assaisonnés mal taggés (Rondelé).
- `0fc41p` Datte : Dattes, fruit sec donc PRODUCT ; 91 prix, 51 produits au kg ; recettes à l'unité : conversion pièce→g à prévoir.
- `0g08xt` Poudre de noisettes : Noisettes en poudre ; en:hazelnut-powders 16 prix, 9 produits au kg ; plancher 0,1 kg pour les sachets de 100–125 g.
- `0iywi5` Jus de cerise : Aucun tag en:cherry-juices dans l'index ; en:cherry-nectars 3 prix, 3 produits, sous le seuil ; en:fruit-juices générique trop large pour un jus de cerise. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `0keyhv` crêpes de sarrasin : Galettes de blé noir nature préemballées (CIQUAL 23801) ; en:plain-buckwheat-crepes 73 prix, 36 produits au kg ; exclure les galettes garnies ; 1 galette ≈ 70 g (6 galettes pour 420 g), conversion pièce→g à prévoir.
- `0lpad0` Poivron : Vrac/frais ; poivrons mélangés (couleurs) ; en:red-bell-peppers et en:green-sweet-peppers couvrent les variantes mono-couleur.
- `0m7btx` Sésame brun : Sésame brun ; aucune variante brune isolée dans OFF ; en:sesame (71 prix, 37 produits) est dominé par le blanc et le doré, proxy retenu (écart de prix faible entre variétés claires) ; sésame noir, gomasio et barres exclus ; plancher 0,05 kg.
- `0o00h5` Pâtes : Pâtes sèches génériques ; exclure le sans gluten.
- `0p7ynz` Piment doux : Piment doux = paprika ; 55 prix, 23 produits au kg, exemples « paprika doux » ; partage le tag avec Paprika et Paprika fumé.
- `0qfm7z` Farine d’amarante : Aucun tag farine d'amarante ; en:amaranth ne couvre que la graine (1 prix, 1 produit) ; sous le seuil.
- `0tlmi4` Écorce d'orange séchée  : Écorce d'orange séchée ; aucun tag dédié ; en:candied-orange-zest (8 prix) est de l'écorce confite au sucre, autre produit ; usage en petite quantité.
- `0tpvue` Mascarpone : Mascarpone nature, toutes marques ; pots de 250 g conservés (plancher 0,1 kg).
- `0u1nxk` fruit du dragon : en:pitayas CATEGORY : 5 prix, 4 magasins ; aucun autre tag exploitable. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `0uelc3` Riz : Riz long générique ; le riz basmati a sa propre ref.
- `0vyz4s` Maroilles : en:maroilles a 10 prix mais seulement 9 dérivables au kg (1 quantité inconnue) : sous minSample 10 après filtre d'unité, le build ne produira pas de ligne ; bio 1 prix. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `0zasob` Pain Burger Végan : Pain burger végan ; « végan » n'est pas un tag OFF, en:hamburger-buns (345 prix, 87 produits, 299 au kg) inclut les pains burger végétaux ; même tag que Pain Burger (1xyo35), refs distinctes ; conversion pain→g à prévoir.
- `0zglpj` Poivron (rouge) : Vrac/frais ; en:red-bell-peppers est à 100 % KILOGRAM (59 prix, 44 magasins).
- `110zbn` Carrelet (poisson) : Aucun tag OFF pour le carrelet/plie ; en:breams ne couvre que la dorade (1 prix) ; en:fishes est trop large.
- `11b1e0` Poulet (volaille et gibier) : Poulet (volaille) ; en:chickens 622 prix, 321 produits au kg, mais le tag inclut rôtis, nuggets et plats préparés : exclure les préparations pour ne garder que la viande crue ; recettes à l'unité : conversion pièce→g à prévoir ; plancher 0,25 kg.
- `15qnl9` Moutarde à l'ancienne : Moutarde à l'ancienne (à grains) ; en:old-style-mustards (82 prix kg, 34 produits) ; pas de minQuantity (épice).
- `163u4z` Olives Vertes Dénoyautées : Olives vertes dénoyautées nature ; plancher 0,1 kg pour les bocaux de 160–330 g ; farcies et noires hors tag.
- `18dy4e` Pomme de terre : Vrac/frais ; tag en:potatoes.
- `1akmaa` Garam Masala : Garam masala ; en:garam-masalas (et en:masalas) n'a que 4 prix sur 1 produit, sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `1c03zm` Kaki : Vrac/frais ; en:kakis CATEGORY 22 prix, 16 magasins, 11 au kg (11 UNIT exclus).
- `1e3zhq` Chocolat noir patissier 70p100 : Chocolat noir pâtissier (70 % et plus) ; tablettes de 100 g conservées.
- `1e8unz` Crème épaisse : Doublon de izd01q « Crème fraîche épaisse entière » (même CIQUAL 19410, en:refrigerated-30-fat-thick-cream 64 prix) ; la recette de cake utilise 1 c. à soupe (15 ml), conversion depuis le prix au kg de la ref parente.
- `1ej217` huile de friture : Huile de friture dédiée ; 16 prix au litre, 10 produits (confiance C).
- `1f2yje` huile de pépins de courge : en:pumpkin-seed-oils 3 prix (3 produits) ; sous le seuil.
- `1fdvtx` Pâtes Penne : Penne sèches.
- `1g26bd` Anguille (poisson) : Aucun tag espèce pour l'anguille (en:eel absent) ; en:fishes 2 968 prix est dominé par le thon en conserve, proxy inexploitable.
- `1ijv6u` Mayonnaise : Mayonnaise ; en:mayonnaises 768 prix, 210 produits, 713 au kg ; inclut la mayonnaise à l'œuf (la véganaise a sa propre ref, non tarifée) ; plancher 0,1 kg.
- `1jfxgt` Huile d'argan : Huile d'argan ; en:argan-oils n'a qu'un prix (25 cl), sous le seuil ; en:oils serait trop large.
- `1koje1` Citron vert : Vrac/frais ; en:limes ; kg dominant (35 prix kg vs 17 UNIT) ; recettes à l'unité : conversion pièce→g à prévoir côté UnitConverter.
- `1nb85u` Farine de riz blanche : Farine de riz blanc ; en:rice-flours couvre aussi complet et demi-complet ; même tag que Farine de riz (oygozr), refs distinctes du catalogue.
- `1ngabw` Noix de pécan : en:pecan-nuts 17 prix, 12 produits, 15 au kg ; plancher 0,05 kg pour les sachets de 50–160 g.
- `1r89qf` Protéines de soja (petites) : Protéines de soja texturées, petits morceaux ; en:textured-soy-protein 14 prix, 10 produits (10/14 bio) ; même tag que 6m90g7 et pbydyr, ligne conventionnelle fragile.
- `1uz8x5` Sésame blanc : Graines de sésame blanc ; en:sesame (71 prix, 37 produits, kg dominant) ; sésame noir, gomasio et barres de sésame exclus ; plancher 50 g pour les sachets. Même tag que z9plfy « Graines de sésame blanc », refs distinctes du catalogue comme mo4efz.
- `1xyo35` Pain Burger : Pains à hamburger ; en:hamburger-buns 345 prix, 87 produits au kg, sans les burgers garnis (en:hamburgers) ; recettes à l'unité : conversion pain→g à prévoir ; plancher 0,1 kg pour les packs de 2.
- `1yqgar` Shizo vert : Shiso (périlla) vert frais ; aucun tag OFF, ni shiso ni perilla ; les recettes emploient 2 bottes ; aucune catégorie fraîche exploitable.
- `1z66lc` Levure fraîche : Doublon de 7qqcwc « Levure fraîche de boulanger », non tarifée : en:baker-s-yeast ne contient que 2 produits frais, le reste est de la levure sèche.
- `200qgv` Poule (volaille et gibier) : Poule (poule adulte) ; fr:poules 2 prix, 2 produits sous le seuil ; en:chickens 622 prix, 321 produits sert de proxy espèce, dominé par le poulet, écart de prix limité ; exclusions des préparations pour ne garder que la volaille crue ; plancher 0,25 kg.
- `210swc` Farine de coco : Aucun tag farine de coco ; les rares « farine de coco » sont dans en:dried-coconuts (7 prix, 5 produits) ; sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `2145vg` Céleri rave : Vrac/frais ; en:celeriac CATEGORY 25 prix, 21 magasins, 11 au KILOGRAM (14 UNIT exclus) ; kg retenu pour les usages en g.
- `22uzom` Sariette : en:savory 2 prix (1 produit, bio) ; en:savory-semolina-dishes est du couscous, homonyme sans rapport.
- `234nl4` Feuilles de riz (galettes) : Feuilles de riz pour nems (banh trang) ; en:rice-paper 16 prix, 9 produits, 15 au kg ; 3 produits (4 prix) sont des galettes de riz soufflé mal taggées, non exclues pour rester au-dessus du seuil après dédup ; 0,05 kg pour les paquets de 100 à 250 g.
- `23hi37` Rosbif (boeuf) : Aucun tag rosbif/roast beef ; en:beef 799 prix, 330 produits sert de proxy après exclusion du haché, des steaks hachés, des boulettes, des plats mijotés et du bouillon ; sanity élargi ; plancher 0,25 kg.
- `23wvxs` Rillettes de canard (charcuterie) : Rillettes de canard ; en:duck-rillettes 20 prix, 10 produits, 16 au kg (4 sans quantité) ; plancher 0,05 kg pour les pots de 90–220 g.
- `24z2y0` Tomate (conserve) : Conserves de tomate, tous découpages.
- `279ad0` Caille (volaille et gibier) : Aucun tag caille (viande) ; en:quail-eggs 27 prix concerne les œufs et les terrines de caille, pas la volaille.
- `28jpdi` Gochujang sans gluten : Gochujang ; fr:Gochujang, en:Chili paste et en:Korean chili paste totalisent 4 prix au plus (1–2 produits), sous le seuil ; aucune variante sans gluten isolable. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `2a0lnj` gousse de vanille : Gousses de vanille ; 19 prix dont 13 au kg, 11 produits ; en:vanilla mélange extraits et sucres, et le sanity haut écarte les poudres sucrées ; recettes à l'unité : conversion gousse→g à prévoir.
- `2av6w8` Farine de blé : Farine de blé commune ; exclure les farines spéciales.
- `2cnk7l` Halva : Halva ; en:halva 9 prix (7 produits), juste sous le seuil ; en:sesame-halva 2 prix et en:sunflower-halva 1. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `2dirai` poivre en graine : Grains de poivre (noir et mélanges) ; en:peppercorns 84 prix, 35 produits au kg ; distinct des refs poivre noir (2pps90) et poivre noir moulu (rgt7s4) ; pas de plancher (épice).
- `2ej7fi` Farine de blé noir (sarrasin) : Farine de sarrasin / blé noir ; en:buckwheat-flours (23 prix kg, 16 produits) ; plancher 0,25 kg.
- `2f2o9o` Cerise : Vrac/frais ; en:cherries CATEGORY 17 prix au kg dans 15 magasins ; le tag PRODUCT est dominé par les griottes en bocal.
- `2g1ps2` Pigeon (volaille et gibier) : Aucun tag pigeon/squab dans l'index ; les tags volaille génériques mélangent poulet et dinde et ne sont pas exploitables.
- `2hh55e` Chou frisé : Vrac/frais ; en:curly-kale 16 prix, 12 magasins, mais 10 UNIT seulement (6 KILOGRAM sous le seuil) ; prix à la botte.
- `2ik9h7` Pandan : Feuilles de pandan ; aucun tag OFF (recherches pandan / pandanus vides), comme pour krizq0 « Pandan (extrait de) ».
- `2iyyi9` Paupiette (veau) : Paupiettes de veau ; en:olive-veal 18 prix, 5 produits, 18 au kg ; le tag contient aussi des paupiettes avec accompagnement (plats préparés), proxy haut, sanity élargi ; plancher 0,2 kg.
- `2j9y2v` Menthe : Pas de tag pour la menthe fraîche : en:mint CATEGORY 4 prix UNIT, en:fresh-mint 2 prix ; en:mint PRODUCT mélange infusions, pastilles et sirops. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `2juq3x` Sel : Sel de table ; les petits formats et la fleur de sel sont exclus par format et plausibilité.
- `2l6t56` Langoustine (fruits de mer) : Langoustine ; aucun tag : en:jumbo-shrimps 2 prix ne contient que des langoustines mal taguées (2 produits) ; en:langoustines, en:scampi et en:norway-lobster absents de l'index, aucune catégorie vrac.
- `2mcu30` cube de glace : Cube de glace (eau congelée) ; pas de catégorie OFF ; en:waters ne contient que des eaux minérales en bouteille ; coût négligeable.
- `2n9g9t` Cardamone en poudre : Cardamome moulue ; en:cardamom-powder (16 prix, 4 produits) isole la poudre des gousses, que en:cardamom mélange.
- `2ofoh1` Jarret (osso bucco) (veau) : Jarret de veau (osso bucco) ; aucun tag de jarret de veau exploitable (en:veal-knuckle 1 prix CATEGORY) : en:veal-meat 34 prix, 18 produits, 31 au kg sert de proxy générique ; le tag est dominé par les paupiettes et le ris, il peut majorer le jarret ; sanity élargi.
- `2pps90` Poivre : Poivre noir (grains et moulu) ; le poivre noir moulu a sa propre ref (rgt7s4).
- `2s1qoq` Philadelphia ou autre marque moins cher : Fromage frais à tartiner type Philadelphia ; en:cream-cheeses 341 prix, 128 produits au kg ; exclure mascarpone et faisselle, qui ont leurs propres refs et portent aussi le tag ; plancher 0,1 kg.
- `2soph2` Camembert : Camembert toutes marques, lait cru ou pasteurisé ; en:camemberts 162 prix, 77 produits, 158 au kg, bio 12 prix ; plancher 0,1 kg pour les boîtes de 250 g.
- `2wbi6u` Travers (porc) : Travers de porc = poitrine avec os ; en:pork-belly 84 prix, 43 produits, 84 au kg ; en:pork-ribs n'a que 8 prix (< seuil) ; plancher 0,2 kg.
- `2xg37a` Topinambour : Vrac/frais ; en:jerusalem-artichoke CATEGORY 10 prix, 10 magasins, KILOGRAM (tag singulier) ; exactement au seuil ; ne pas confondre avec en:artichokes (artichaut globe).
- `2y941t` Haricots plats : Haricots plats frais ; en:flat-beans CATEGORY n'a que 4 prix pour 4 magasins ; en:green-beans CATEGORY (26 prix, 19 magasins, 24 au kg) couvre les variétés vertes plates, même tag que Haricots verts (mckmta) ; bio sous le seuil.
- `31bhpd` Pralines roses de Lyon : en:french-pralines ne totalise que 9 prix (8 produits), sous le seuil de 10 ; aucun tag spécifique aux pralines roses de Lyon. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `33djub` Rillettes de porc (charcuterie) : Rillettes de porc ; en:pork-rillettes 102 prix, 42 produits, 94 au kg ; équivalent à fr:rillettes-de-viande-rouge ; plancher 0,1 kg.
- `36uk6j` Feuilles de brick : Feuilles de brick ; en:brick-sheets 13 prix dont 12 au kg ; 0,05 kg conserve les rouleaux de 90 g et les paquets de 136 à 170 g ; recettes à l'unité (10 feuilles ≈ 170 g) : conversion feuille→g à prévoir.
- `36vcgl` Emmental : Emmental bloc, tranches ou râpé ; en:emmentaler 450 prix, 162 produits, 445 au kg, bio 34 prix ; plancher 0,1 kg pour les sachets de 70 à 200 g.
- `37gzkn` crème coco : Crème de coco cuisine ; en:coconut-creams 103 prix dont 90 au litre ; distincte du lait de coco (xdy736) ; 0,2 l pour les boîtes de 200 ml.
- `39ydlo` Pépites de chocolat : Pépites de chocolat ; en:chocolate-drops 34 prix, 8 produits, tous au kg, exemples « Pépites de chocolat au lait », « Pépites chocolat noir » ; plancher 0,1 kg pour les sachets de 100 g.
- `3ahcls` Tofu ferme : Tofu nature (dont exemples « tofu ferme ») ; en:plain-tofu exclut fumé, soyeux, mariné et galettes. Formats 200 g conservés.
- `3bg9f8` poivre moulue : Doublon de rgt7s4 (Poivre noir moulu, en:ground-black-peppers, 56 prix / 24 produits).
- `3eex0o` Lait d'avoine : Boisson à l'avoine nature ; en:oat-based-drinks 404 prix dont 389 au litre ; plancher 0,25 l.
- `3h1ucp` Groseille : en:redcurrants CATEGORY : 3 prix, 3 magasins ; les tags PRODUCT de groseille sont des gelées et confitures, autre produit. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `3ltjuq` Asperge blanche : Asperge blanche fraîche : en:white-asparagus CATEGORY n'a que 2 prix (2 magasins) et en:asparagus 14 prix répartis 9 au kg et 5 à l'unité, aucun palier n'atteint 10 ; les tags PRODUCT (en:white-asparagus 102 prix) sont dominés par les conserves, pas le frais. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `3n8509` Bouillon de légumes : Bouillons de légumes déshydratés (cubes, tablettes, poudre) : prix au kg de préparation sèche ; recettes en unités (6) : conversion cube→g à prévoir ; même tag que Bouillon de légume sans gluten (tmk6ya).
- `3shjj4` Saucisse (charcuterie) : Saucisse fraîche française (Toulouse, chipolata, Montbéliard) ; en:french-sausages 412 prix, 183 produits, 383 au kg ; en:sausages (678 prix) inclut les saucissons secs et les knackis, écarté ; plancher 0,2 kg.
- `3siurf` Colorants alimentaires en poudre : Doublon de dukizx « Colorants alimentaires » (même ingrédient, seul le format en poudre diffère) : en:food-colorings reste à 9 prix au kg (7 au litre) pour 14 produits, sous le seuil.
- `3tifny` Vermicelle de Riz : Vermicelles de riz secs ; en:rice-vermicelli 41 prix, 24 produits ; plancher 0,1 kg pour les paquets de 100–400 g.
- `3umx7k` Paleron, macreuse (boeuf) : Paleron/macreuse de bœuf ; en:beef-chuck 2 prix (2 produits) et en:beef-front-quarter 12 prix mais 8 au kg : sous le seuil exploitable ; en:beef générique dominé par le haché, proxy trop bas pour une viande à braiser (cf. Bourguignon, 70v04n). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `3wausb` levain : Levain (starter farine + eau) ; aucun tag OFF ; en:sourdough-breads ne couvre que le pain fini (1 prix, 1 produit) ; la recette utilise 250 g, coût porté par la farine.
- `3zdyyy` Miso : en:misos 25 prix bruts (14 produits, 21 au kg), mais seulement ~3 produits exploitables au kg ; après cap 5, 9 prix conventionnels et 8 bio, sous le seuil — même mesure que Miso blanc (k2uthk) et Miso d'orge (z8jaad). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `40wkon` Pate feuilleté sans gluten et vegan : Pâte feuilletée sans gluten et végétale ; OFF n'a aucun tag sans gluten de pâte feuilletée ; en:puff-pastry-with-vegetable-fat (14 prix) est végétale mais au gluten, écart trop grand pour un proxy.
- `442u8i` Boudin noir (charcuterie) : en:black-pudding 36 prix, 25 produits, tous au kg ; exclusion de fr:boudins-blancs, dont 7 produits portent aussi le tag noir par erreur.
- `44eutn` échine (porc) : Échine de porc ; fr:echine-de-porc 14 prix, 13 produits au kg (correspondance exacte) ; en:pork-shoulders 5 prix sous le seuil ; plancher 0,25 kg.
- `49iwdp` tabasco : Aucun tag Tabasco ; en:hot-sauces 320 prix mélange harissa, sriracha et sauces piment, trop large et non spécifique.
- `4be4ic` Levure de bière : Levure de bière/maltée en paillettes ; en:nutritional-yeast n'a que 2 prix. Le tag en:yeast contient encore de la levure fraîche, même ordre de prix au kg.
- `4gcm9q` Oeuf de cane : en:duck-eggs 1 prix (1 produit, œufs salés) ; sous le seuil.
- `4il0xo` Radis : Vrac/frais ; en:radishes CATEGORY 43 prix, 24 magasins, KILOGRAM dominant (26 vs 17 UNIT) ; les recettes sont au kg.
- `4iwfdm` chili en poudre : Doublon de fmc1dm « Piment en poudre » : même tag en:chili-powders déjà curé ; en:paprika reste un tag distinct.
- `4n95t5` Harissa : Harissa (pâte) ; en:harissa-sauces 91 prix, 40 produits au kg ; 0,05 kg pour les tubes et pots de 70 à 140 g.
- `4q9l1e` Semoule de manioc : en:cassava-flour 2 prix, 2 produits (dont des perles du Japon), sous le seuil ; en:tapioca (10 prix) est la fécule ou les perles, pas la semoule de manioc.
- `4qtoii` éperlan (poisson) : en:big-scale-sand-smelt-to-fry 1 prix (1 produit, friture de joels) ; aucun autre tag éperlan ; sous le seuil.
- `4stcxn` Fruits divers : « Fruits divers » sans composition définie ; pas de tag générique fiable (les catégories OFF sont par fruit) ; un prix mélangé serait arbitraire.
- `4totf1` Epinard : Vrac/frais ; les conserves et surgelés ont leurs propres tags. Le tag OFF s'écrit bien en:spinachs.
- `4vxqlr` Graine de tournesol : Graines de tournesol décortiquées ; plancher 0,1 kg pour les sachets de 100 g.
- `4wa1jr` Pousses de soja : Pousses de soja (haricots mungo) ; en:sprouted-mung-beans 28 prix, 17 produits, 26 au kg, dominé par les conserves ; aucune catégorie fraîche au-dessus du seuil (en:fresh-sprouts 5 prix) ; plancher 0,1 kg.
- `4wi7ja` Poivron (jaune) : Vrac/frais ; en:yellow-sweet-peppers CATEGORY 11 prix, 10 magasins, 100 % KILOGRAM ; recettes à l'unité : conversion pièce→g à prévoir.
- `4yrb7z` Orange sanguine : Proxy : en:blood-oranges n'a qu'1 prix ; en:oranges CATEGORY 156 prix, 72 magasins, 152 au kg — même fruit, variété sanguine.
- `51luzk` Petits flocons d'avoine : Doublon de ovewgk (Flocons d'avoine, en:rolled-oats) : OFF n'isole pas les petits flocons et les deux refs donneraient les mêmes prix.
- `53lsas` Lardons (charcuterie) : Lardons de porc ; en:lardons 205 prix, 72 produits, 200 au kg ; exclure les lardons de volaille (en:poultry-lardons, fr:lardons-de-dinde) et les substituts végétaux ; formats 100–200 g, plancher 0,1 kg ; en:plain-lardons (50 prix) serait plus étroit mais perd le fumé (en:smoked-lardons, 113 prix).
- `57f42g` Fraise : Vrac/frais ; en:strawberries CATEGORY 16 prix, 13 magasins, 14 au kg (2 UNIT exclus).
- `57xo8g` bouillon cube : Cubes et tablettes, tous parfums ; le prix au kg reflète le concentré ; pas de minQuantity (épice).
- `58bi18` Panais : Vrac/frais ; en:parsnip (singulier) 13 prix, 13 magasins, 13 au kg.
- `5c1b20` Moutarde : Toutes moutardes (Dijon, à l'ancienne).
- `5cg0yu` Citron jaune : Vrac/frais ; kg dominant ; recettes souvent à l'unité : conversion pièce→g à prévoir côté UnitConverter.
- `5dcfzk` Lait concentré sucré : Lait concentré sucré ; en:whole-condensed-milk-with-sugar 52 prix, 12 produits au kg (en:condensed-milks n'a que 4 prix) ; 0,05 kg pour les tubes de 60 g.
- `5dwrvm` Gros sel : Gros sel de mer, surtout Guérande ; la fleur de sel et le sel fin ont leurs propres tags.
- `5dztep` Farine d'amande : Farine d'amande = poudre d'amande ; en:ground-almonds 47 prix, 27 produits, 47 au kg ; plancher 0,1 kg pour les sachets de 100–125 g ; même tag que Poudre d'amande (abl0tz) et Poudre d'amandes (rmgr7l), refs distinctes.
- `5e0pcl` Chapelure sans gluten : Chapelure ; aucun tag « sans gluten » dédié : en:bread-crumbs (40 prix, 22 produits, kg) sert de proxy, comme pour les flocons d'avoine (02w66c) ; plancher 0,1 kg.
- `5jguvn` Brochet (poisson) : Aucun tag brochet frais ; en:pike-quenelles (32 prix, 15 produits) ne couvre que les quenelles, produit transformé.
- `5jsoge` Sardine (poisson) : Sardine fraîche ; en:sardines 410 prix mais 406 sont des conserves (en:canned-sardines 406) ; aucun tag de sardine fraîche au-dessus du seuil ; le prix conserve ne représente pas le poisson frais. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `5k7zz4` Piment en flocons : Aucun tag OFF pour les flocons de piment : en:chili-peppers mélange poudres, piments entiers et harissa (pâte), en:chili-powders est de la poudre ; aucun tag spécifique de flocons dans l'index.
- `5le7rm` Gomme de xanthane : fr:gomme xanthane n'a qu'1 prix (1 produit) ; aucune catégorie OFF stable, et la quantité d'usage est négligeable (c. à café).
- `5mdklh` Lard (charcuterie) : Lard (charcuterie) = poitrine/lard gras de porc ; en:pork-belly 84 prix, 43 produits, 84 au kg (poitrine entière, fumée, cubes) ; exclure en:lardons (10 produits co-taggés) car la ref Lardons (53lsas) existe ; en:lards 26 prix ne porte que du saindoux (2 produits), produit transformé différent.
- `5muly5` Graines de nigelle : fr:Nigelles 2 prix pour 1 produit ; aucun tag en:nigella-seeds dans le dump ; sous le seuil.
- `5qtg4a` Pâte de Curry Rouge : Pâte de curry rouge thaï ; en:red-curry-pastes 33 prix, 12 produits au kg ; pas de plancher (pots de 50–210 g).
- `5rkq49` Noix de cajou : Noix de cajou entières (crues, grillées ou salées) ; en:cashew-nuts 244 prix, 105 produits au kg ; exclure en:cashew-butters, qui a sa propre ref (mmvfvp) ; plancher 0,1 kg.
- `5ryt7y` Farine de seigle : en:rye-flours 4 prix (3 produits) ; sous le seuil ; en:cereal-flours serait trop large (dominé par le blé). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `5xh7vq` purée de pistache : Purée de pistaches ; en:pistachio-butters 13 prix, 7 produits au kg, juste au-dessus du seuil ; le tag contient aussi des crèmes pistache sucrées (Crema al pistacchio), qui tirent le prix vers le bas ; plancher 0,05 kg pour les pots de 100 g.
- `5yclak` Canard (volaille et gibier) : Canard (viande, cuisse, magret) ; en:ducks 126 prix, 69 produits au kg ; exclure le foie gras, qui tire la médiane vers le haut ; confit, gésiers et rillettes restent, leurs prix sont proches de la viande ; découpes dédiées trop maigres (en:duck-legs 10 prix, tous confits).
- `5yety4` Mozzarella : en:mozzarella 241 prix, 98 produits, kg dominant ; variantes vache et buffle incluses ; recettes en pièce (2) : conversion pièce→g à prévoir ; plancher 0,1 kg pour les boules de 125 g.
- `61pj6v` perles du Japon : Doublon de mkttuh « Tapioca perlée » : mêmes perles de tapioca ; en:starches (52 prix, 24 produits au kg) contient explicitement « Perles du Japon » et est déjà tarifé.
- `63dvqz` Filet mignon (porc) : Filet mignon de porc ; en:pork-filet-mignon 15 prix, 5 produits, 13 au kg ; le tag est dominé par des préparations (aux 2 moutardes, écrasé de pommes de terre) faute de filet cru taggé : proxy approximatif, sanity élargi ; en:pork-tenderloin (1 prix) et fr:filets-mignons-de-porc (5 prix) sous le seuil ; plancher 0,2 kg pour écarter la tranche de 75 g.
- `65cee288c5d4` Framboises surgelées : Framboises surgelées ; pas de tag framboises surgelées ; en:frozen-berries (24 prix, 22 au kg) contient des framboises surgelées et des mélanges de baies, proxy de même forme produit ; 0,1 kg.
- `6778796eb8d8` Pâte d'arachide : Doublon de szk5sw « Purée de cacahuète » : même produit (arachide broyée 100 %) ; en:peanut-butters déjà tarifé au kg (866 prix, 135 produits).
- `68uuc3` Coppa (charcuterie) : Coppa (charcuterie) ; en:coppa 36 prix, 20 produits au kg, médiane proche de 32 €/kg ; plancher 0,1 kg (tranches de 100 g) ; it:coppa-di-parma 1 prix sous le seuil.
- `69caiq` yaourt à la grecque : Doublon de dzqmba « Yaourt grec de vache » (en:greek-style-yogurts-plain, 69 prix / 21 produits, kg), dont la note couvre exactement le yaourt à la grecque nature.
- `6a8w8k` Pois chiches : Pois chiches secs à cuire ; le tag en:chickpeas est dominé par les conserves, d'où en:dried-chickpeas.
- `6azw4k` Riz rond : Riz rond (dessert, riz au lait) ; en:short-grain-rices 74 prix, 31 produits au kg ; exclure en:rices-for-risotto, qui a sa propre ref (8f86ou) et porte aussi le tag ; plancher 0,25 kg.
- `6bm4lq` huile de coco : Huile de coco (vierge ou désodorisée) ; kg et l quasi à égalité dans le tag, kg retenu car les recettes emploient la masse. Bocaux de 160–200 g conservés.
- `6ezq59` Toastinette fromage burger : Fromage fondu en tranches pour burger ; fr:Fromages fondus au cheddar 10 prix, 3 produits, 10 au kg, contient exactement les tranches burger (Toastinette cheddar, fromage fondu pour hamburger) ; couverture juste au seuil, à surveiller ; plancher 0,1 kg.
- `6izdfu` Sumac : en:sumac n'a que 2 prix (2 produits), très loin du seuil ; aucune autre catégorie plausible pour cette épice. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `6izg8x` Pâté de foie (charcuterie) : Pâté de foie de porc ; en:pork-liver-pates 17 prix, 6 produits, 17 au kg ; plus précis que en:liver-pates (50 prix) qui mêle aussi le foie de volaille ; plancher 0,1 kg.
- `6k62ci` Pois mange-tout : en:snow-peas PRODUCT : 1 prix, 1 produit ; aucun tag mange-tout / sugar-snap / pois gourmand dans l'index.
- `6kg18g` sucre poudre : Doublon de lny16c « sucre blanc » : même entrée CIQUAL 31016, même sucre granulé (une recette en emploie 1 kg).
- `6m90g7` Protéines de soja : Protéines de soja texturées ; en:textured-soy-protein (14 prix, 10 produits) ; même tag que Chunks (pbydyr), refs distinctes ; 10/14 prix bio, ligne conventionnelle fragile.
- `6tnb6h` Crème fraiche liquide entière : Crème liquide, entière privilégiée en excluant les crèmes légères ; plancher 0,2 l pour les briques de 20 cl.
- `6uewl7` Quetsche : Quetsche = variété de prune ; en:greengage-plums CATEGORY n'a qu'1 prix, en:plums CATEGORY (30 prix, 20 magasins, KG) sert de proxy ; même tag que Prune (m2z4tw), refs distinctes du catalogue.
- `6ws6f5` Spaguetti de Mais-Riz : Spaghetti sans gluten maïs-riz ; en:gluten-free-spaghetti 18 prix, 5 produits, 18 au kg, exemples « Spaghetti senza glutine mais riso » et « Spaghetti de riz brun » ; le tag contient aussi sarrasin et konjac, p10–p90 les absorbe ; parent en:gluten-free-dry-pasta (25 prix).
- `6z655r` Romarin : Romarin séché/conditionné au kg ; CATEGORY en:rosemary n'a qu'un magasin. Recettes en branches : conversion pièce→g à prévoir.
- `70q6zb` Boudin blanc (charcuterie) : fr:boudins-blancs 18 prix, 13 produits, 17 au kg ; plancher 0,2 kg pour les boudins de 200 à 500 g (les mini-boudins de 340 g passent).
- `70v04n` Bourguignon (boeuf) : en:beef-stew-meat 3 prix (3 produits) et en:beef-chuck 2 prix, sous le seuil ; en:beef-stews est du bœuf bourguignon préparé, pas la viande crue ; en:beef générique est dominé par le haché, proxy trop bas pour une viande à braiser. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `70y1z0` Cervelle (abats) : Aucun tag OFF pour la cervelle ; en:offals (113 prix) mélange foies, langues, boudins et tripes, trop hétérogène pour un prix au kg ; espèce non précisée (agneau, porc ou veau).
- `73ikep` Cacahuète : Cacahuètes nature, grillées ou salées (même ordre de prix) ; snacks enrobés, caramélisés, chocolatés et barres exclus ; plancher 0,1 kg pour les sachets de 100 g.
- `75wo2d` Olives : Olives génériques (vertes, noires, farcies) ; en:olives 597 prix, 290 produits au kg ; aucune catégorie vrac pour l'olive ; les refs olives vertes/noires dénoyautées et noires entières restent distinctes ; plancher 0,1 kg pour les bocaux de 120–150 g.
- `77kyi3` Cornichon : Cornichons au vinaigre ; en:pickled-gherkins 223 prix, 104 produits ; plancher 0,1 kg pour les bocaux de 185–440 g.
- `77ypth` tamarin pâte : fr:Sauce tamarin 1 prix ; même constat que tamarin liquide (7la29q), aucune catégorie pour la pâte ou le concentré.
- `78fo97` Céleri branche : Vrac/frais ; en:celery-stalk, distinct du céleri-rave (en:celeriac).
- `7aceyw` Ananas : Ananas frais ; CATEGORY en:pineapples n'a que 2 magasins (UNIT) et le PRODUCT en:pineapples (55 prix) est dominé par les conserves et jus, pas le fruit frais. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `7ahzm0` Olives Noires Dénoyautées : Olives noires dénoyautées en bocal ; 51 prix, 22 produits au kg ; en:black-olives inclurait les olives entières.
- `7b8r4n` Champignon shiitake séché : en:shiitake-mushrooms : 8 prix CATEGORY et 2 PRODUCT, sous le seuil ; en:dried-mushrooms mélange cèpes et morilles, trop hétérogène. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `7buymk` Baudroie (poisson) : Aucun tag lotte/anglerfish dans l'index ; fr:foies-de-lotte 1 prix ; en:fishes dominé par le thon en conserve.
- `7cflkx` Sirop d'agave : Sirop d'agave ; vendu au volume et recettes en ml/l, donc litre (15 prix au litre sur 56 tous formats) ; plancher 0,25 l.
- `7dlfuw` Purée d'amande : Purée d'amande complète (100 % amande) ; en:whole-almond-purees 83 prix, 33 produits, 81/83 bio : ligne conventionnelle quasi absente ; en:almond-butters mélange purées sucrées et coco, écarté ; plancher 0,1 kg.
- `7fwepk` pois chiche secs : Pois chiches secs ; en:dried-chickpeas 48 prix, 21 produits au kg ; distinct d'en:chickpeas, dominé par les conserves (75 produits sur 122) ; plancher 0,25 kg.
- `7hmy3k` Salsifis : Seul tag disponible en:cooked-salsify (2 prix, 1 produit, salsifis cuit en conserve) ; aucune catégorie fraîche, sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `7jceco` Curry : Poudre de curry ; exclut de fait les pâtes et sauces de curry, qui ont leurs propres tags.
- `7l4sfz` Edam : Edam bloc ou tranches ; en:edam 20 prix, 8 produits, 20 au kg ; bio absent et couverture modeste, confiance C attendue ; plancher 0,1 kg.
- `7la29q` tamarin liquide : Tamarin liquide (concentré) ; fr:Sauce tamarin (1 prix), fr:Jus de tamarin (1) et fr:Nectars de tamarin (2) restent sous le seuil ; aucune catégorie pour la pâte ou le concentré.
- `7lakpz` poivre blanc moulue : Poivre blanc moulu ; en:ground-white-peppers 24 prix, 10 produits au kg ; p10–p90 couvre moulins et sachets ; pas de plancher (épice).
- `7q9ad3` Sanglier (volaille et gibier) : en:game 6 prix, 2 produits (terrine de sanglier, gigue de chevreuil) : sous le seuil ; en:boar-terrines 18 prix ne couvre que des terrines préparées, pas la viande. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `7qo3ht` Vinaigre de cidre : Vinaigre de cidre.
- `7qqcwc` Levure fraîche de boulanger : Levure fraîche ; en:baker-s-yeast ne contient que 2 produits frais (4 prix, 12–26 €/kg), le reste est de la levure sèche, qui surestime fortement la fraîche ; sous le seuil pour un prix frais isolé. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `7sc3uw` Betterave rouge : Vrac/frais ; betterave crue au kg (21 prix KILOGRAM, 19 bio) ; en:raw-beetroot n'a que 2 prix ; la ligne conventionnelle sera probablement absente (5 prix).
- `7sejg1` églefin ou aiglefin (poisson) : en:haddock 7 prix (6 produits) au kg, en:smoked-haddock 3 : sous 10 prix ; l'églefin frais non fumé n'est pas isolable au-dessus du seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `7sk3a5` Aubergine : Vrac/frais ; 66 prix au kg ; le tag PRODUCT en:aubergines est dominé par les aubergines cuisinées.
- `7skune` Pamplemousse : Pamplemousse ; en:grapefruits CATEGORY 11 prix sur 7 magasins, mais répartis 7 UNIT et 4 KILOGRAM : aucun palier n'atteint 10 ; en:grapefruits PRODUCT n'a que 4 prix. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `7tvtlu` Pâte filo : en:phyllo-dough n'a qu'1 prix (1 produit) ; en:brick-sheets (13 prix, 9 produits) est de la feuille de brick, produit différent (cuisson et texture) ; aucun tag pâte filo exploitable.
- `7v72le` Pois cassés : en:dried-split-peas 91 prix, 33 produits au kg ; plancher 0,25 kg.
- `7wpsj2` Beurre de cacahuètes (sucré) : Doublon de ks3ocl « Beurre de cacahuètes (salé) » : le salé/sucré n'est pas un tag OFF ; en:peanut-butters couvre crunchy et smooth, sucré comme salé.
- `7y1kd8` Oeuf de caille : Prix à l'œuf ; en:quail-eggs 27 prix (11 produits), 14 avec unité dérivable, 13 sans quantité exploitable ; boîtes observées de 6 à 18, plage 4–30.
- `82a9ot` Pignon de pin : en:pine-nuts 23 prix, 14 produits au kg ; plancher 0,04 kg pour conserver les sachets de 45–50 g.
- `82dmku` Cébette : Doublon de j7as8d « Cébette - Ciboule - Cive - Oignon vert » (CATEGORY en:scallions, 15 prix UNIT / 11 magasins) ; le finding doublons/composites cite aussi j2l8hj, déjà marqué doublon.
- `82f9hx` creme fleurette : Doublon de k6zm70 « Crème florette » (même CIQUAL 19417, fr:cremes-fleurettes 39 prix au litre) ; recette en grammes (75 g), conversion depuis le prix au litre de la ref parente.
- `83ji4x` Lait de soja à la vanille : en:vanilla-soy-based-drinks 65 prix, 14 produits, 100 % au litre ; plus spécifique qu'en:soy-based-drinks (480 prix).
- `84w3ha` Fruit de la passion : Vrac/frais ; en:passion-fruits CATEGORY 23 prix, 22 magasins, 15 au kg (8 UNIT exclus) ; le tag PRODUCT est quasi vide (1 prix).
- `85cjaf` décaféiné instantané : Café instantané décaféiné ; 31 prix, 16 produits au kg ; plancher 0,02 kg pour les flacons de 50–100 g.
- `861x4y` Farine d'épeautre : en:spelt-flours 8 prix (6 produits) sous le seuil de 10 ; en:wheat-flours serait trop large et sous-estimerait l'épeautre ; aucun tag plus spécifique au-dessus du seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `86cony` Pâte brisée sans gluten : Pâte brisée sans gluten ; aucun tag sans gluten dédié : en:shortcrust-pastry (62 prix, 35 produits au kg) contient des pâtes brisées sans gluten mêlées aux conventionnelles, proxy qui minore le prix sans gluten ; recettes à l'unité : conversion rouleau→g à prévoir ; plancher 0,2 kg.
- `86m6ez` Vinaigrette : en:vinaigrettes 426 prix, 126 produits, 414 au litre ; inclut les vinaigrettes allégées, majoritaires sur le marché ; usage « au goût » donc impact coût marginal.
- `86z19m` Café moulu : Café moulu ; 617 prix, 212 produits au kg ; formats 250 g conservés ; le décaféiné instantané a sa propre ref.
- `89945bda5f0b` Véganaise : en:egg-free-mayonnaises 6 prix (4 produits) et en:plant-based-mayonnaises 3 prix, sous le seuil ; en:mayonnaises 768 prix est dominé par la mayonnaise à l'œuf. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `89m8hr` Pâtes langues d'oiseaux sans gluten : Pâtes langues d'oiseaux sans gluten ; aucun tag de forme sans gluten ; en:gluten-free-dry-pasta 25 prix, 10 produits, 25 au kg, sert de proxy des pâtes sèches sans gluten ; plancher 0,1 kg.
- `8a5efa` carottes : Doublon de eouu0v « Carotte » (CATEGORY en:carrots, 1,99 €/kg conventionnel) ; simple variante orthographique au pluriel, avec un pF divergent.
- `8bssc5` Collier (agneau) : Collier d'agneau cru ; aucun tag de découpe (en:lamb-cutlet 2 prix) : en:lamb-meat 17 prix, 17 produits au kg sert de proxy, comme pour Agneau (mz93p4) et Côte (sip7kr) ; le tag est dominé par le gigot, plus cher que le collier ; merguez exclues.
- `8ctt74` Côtelette (porc) : Côtelette de porc ; la côte de porc française est majoritairement de l'échine ; fr:echine-de-porc 14 prix, 13 produits au kg ; en:pork-ribs 8 prix sous le seuil.
- `8d1cfa5bf2ae` Huile d'arachide : Huile d'arachide ; en:peanut-oils 42 prix, 8 produits, 41 au litre ; 0,25 l.
- `8doafu` Petits pois : Petits pois ; CATEGORY en:peas sous le seuil (5 prix kg, 5 magasins) et en:peas / en:green-peas PRODUCT mélangent conserves, surgelés et pois-carottes : proxy surgelé en:frozen-green-peas (24 prix, 12 produits au kg), qui minore le frais ; plancher 0,25 kg.
- `8f86ou` Riz pour risotto : Riz à risotto (arborio, carnaroli) ; en:rices-for-risotto 50 prix, 23 produits au kg ; plancher 0,25 kg.
- `8h4kzl` Poitrine (veau) : Aucun tag poitrine de veau ; en:veal-meat 34 prix, 18 produits sert de proxy espèce, dominé par les paupiettes et escalopes plus chères que la poitrine ; sanity élargi ; plancher 0,25 kg.
- `8j3hna` Margarine végétale spécial cuisson : Toutes margarines, tartine et cuisson ; OFF ne distingue pas « spécial cuisson ».
- `8jb1js` Tripes (abats) : Tripes ; en:tripe 18 prix mais uniquement des tripes cuisinées (à la mode de Caen, catalane), idem en:caen-style-tripes (18) et en:specialty-made-with-tripe (29) ; aucune tripe crue au-dessus du seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `8kw83v` Chocolat amer en poudre : Doublon de r6792n « Cacao » : chocolat amer en poudre = cacao non sucré, même produit et même tag en:cocoa-powders (144 prix, 47 produits).
- `8nbcjp` Fécule de maïs (Maïzena) : Fécule de maïs ; 37 prix au kg, formats de 250 à 700 g.
- `8og464` Mâche (salade) : Mâche fraîche en sachet ; le tag CATEGORY en:corn-salad (13 prix dont 9 bio) ne laisse aucune qualité au seuil de 10 ; le tag PRODUCT (43 prix, 27 produits, 40 au kg) sert de proxy au kg ; 0,05 kg pour les sachets de 60 à 125 g.
- `8u0rev` Sauce piment chipotle : de:Chipotle-Sauce 5 prix (1 produit) ; en:american-style-sauces 40 prix mais sauces burger, pas le chipotle ; aucune catégorie spécifique. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `8uw1t6` Poitrine (porc) : Poitrine de porc ; en:pork-belly 84 prix, 43 produits, 84 au kg ; le tag inclut aussi poitrine fumée et cubes, prix proches ; plancher 0,25 kg.
- `8w93vx` pain à burger sans gluten : Pain à burger sans gluten ; aucun tag sans gluten de pain burger ; en:gluten-free-breads (96 prix, 38 produits, 96 au kg) sert de proxy, comme pour Pain rassis sans gluten (drjaa4) ; recettes à l'unité : conversion pain→g à prévoir.
- `8y3ngp` Petits pois surgelés : Surgelés ; en:frozen-green-peas 24 prix, 12 produits au kg (bio 13) ; les conserves (en:canned-peas) sont un autre produit ; plancher 0,25 kg.
- `91je3t` Bulot (fruits de mer) : Aucun tag bulot/whelk ; en:snails (46 prix) désigne les escargots de Bourgogne, pas les bulots.
- `92zzps` Champignon de Paris : Vrac/frais ; champignon de Paris frais ; conserves et surgelés sont d'autres produits.
- `93rauy` Poivre de Sichuan : en:sichuan-pepper n'a qu'un prix (1 produit) ; aucune autre catégorie plausible (en:peppers est le poivron) : sous le seuil de 10.
- `946ddw` Gluten pur : Gluten pur (gluten de blé) ; en:gluten-flours n'a que 2 prix sur 1 produit ; en:seitan est du seitan prêt à consommer, proxy trop cher. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `95lffa` Leerdammer : Marque Leerdammer : fr:Fromage leerdammer 4 prix (1 produit) et en:leerdammer 1 prix (1 produit), tous deux sous le seuil ; fr:Fromage à pâte presse cuite 10 prix mais 3 produits et mélange d'autres fromages, pas un proxy fiable. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `9bdo2l` Sésame noir : Doublon de atlkei « Graines de sésame noir » (même ingrédient) : en:black-sesame 1 prix, en:sesame dominé par le blanc et le doré.
- `9d8hxn` Purée de sésame noir : Pas de tag pour la purée de sésame noir ; en:tahini (93 prix) est dominé par le tahin blanc et ne porte que 2 produits noirs (6 prix, cap 5 → sous le seuil) ; en:black-sesame n'est que la graine (1 prix).
- `9eepba` Poivre de Jamaïque : Poivre de Jamaïque (allspice) ; aucun tag OFF (allspice / jamaica absents de l'index) ; en:peppers désigne les poivrons.
- `9f35oz` Sarrasin : Sarrasin décortiqué (kasha) ; en:buckwheat (12 prix kg, 9 produits) ; en:buckwheat-groats CATEGORY n'a qu'un magasin.
- `9fa412` Verveine : Verveine séchée (infusion, sachets de 30 à 46 g) ; en:vervains 22 prix, 11 produits au kg ; pas de tag « verveine fraîche », les recettes emploient des grammes de feuilles séchées.
- `9ip91h` feuille a samoussa : Doublon de 36uk6j « Feuilles de brick » (même CIQUAL 51550) ; feuille à samoussa = feuille de brick préemballée.
- `9j4s8v` épaule (agneau) : Épaule d'agneau ; pas de tag d'épaule (en:lamb-leg 12 prix = gigot) : en:lamb-meat 17 prix, 17 produits sert de proxy, dominé par le gigot ; merguez exclues ; l'épaule est proche du gigot en prix.
- `9nbd98` Petit oignon blanc : Vrac/frais ; en:white-onions n'a que 5 prix KILOGRAM (10 magasins au total), sous le seuil ; repli sur en:onions (62 prix kg, 35 magasins), tag de l'oignon générique.
- `9o3793` Baies roses : fr:Baies roses 6 prix portés par 1 seul produit (cap 5 → sous le seuil) ; en:condiment-variety-packs est un mélange ; aucun tag en: dédié. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `9p3n36` Olives noires à la grecque : Olives noires entières à la grecque ; en:whole-black-olives (46 prix kg, 23 produits) ; les olives noires dénoyautées ont leur propre tag ; bocaux de 150–250 g conservés.
- `9qrveq` Piment oiseau : Piment oiseau (séché) ; fr:piment-oiseau n'a qu'1 prix (1 produit) ; en:chili-peppers CATEGORY 9 prix kg (<10) et PRODUCT (197 prix) est dominé par les poudres, harissa et sauces ; aucun tag de piment entier séché exploitable. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `9rz4sa` poivre noir en grain : Doublon de 2pps90 (Poivre, en:black-peppers en grains, 174 prix / 71 produits) ; le poivre moulu a sa propre ref (rgt7s4).
- `9tn9mn` Gomme de guar : Épaississant ; aucun tag OFF (en:guar-gum absent, seule fr:gomme-xanthane existe avec 1 prix) ; usage 2 c. à soupe (30 ml), quantité négligeable.
- `9uc01w` lait de soja : Doublon de gpeob7 « Lait de soja » (même CIQUAL 18900, en:unsweetened-plain-soy-based-drinks 242 prix au litre) ; la recette en utilise 16 l.
- `9vpwp5` Banane : Vrac/frais ; kg dominant ; recettes souvent à l'unité : conversion pièce→g à prévoir côté UnitConverter. Bio à surveiller (extrêmes 0,79–12,99).
- `9x2uyr` Mélasse : en:molasses n'a qu'1 prix pour 1 produit (mélasse noire de canne), sous le seuil ; en:simple-syrups mélange agave et érable, aucun proxy mélasse plausible.
- `9xvfud` Polenta fine : Polenta fine ; en:corn-semolinas-for-polenta 58 prix, 19 produits au kg, plus spécifique qu'en:cornmeal (20 prix) retenu pour la Farine de maïs (z8uiyd) ; plancher 0,25 kg.
- `9yf54l` Raisin sec : Raisins secs (fruits secs → PRODUCT) ; sachets de 125 g conservés.
- `9zozfk` Courgette : Vrac/frais ; en:zucchinis est vide, le tag utile est en:zucchini.
- `a16yd7` Thym : Thym séché ; la catégorie en:thyme n'a que 4 prix à l'unité.
- `a3widy` Emincés de poulet (volaille et gibier) : Émincés = filet de poulet sans peau (CIQUAL 36017, alias) ; en:chicken-breasts 41 prix, 27 produits au kg ; pas de tag émincés ; la recette de yassa préfère limiter le blanc, l'estimation reste celle du filet ; plancher 0,2 kg pour les barquettes de 300 à 720 g.
- `a73fzw` Yaourt brassé : Yaourt brassé nature ; en:plain-stirred-yogurts 108 prix, 42 produits au kg (le tag inclut grec et bifidus nature) ; recettes en litre (2) : conversion l→kg à prévoir, densité ~1 ; plancher 0,1 kg.
- `a8dxd8` Herbes de Provence : Mélange provençal standard, tag OFF dédié ; pas de minQuantity (épice).
- `a8y11s` Figue : Vrac/frais ; en:figs CATEGORY 16 prix, 12 magasins, 15 au kg ; 10 prix bio sur 16, le conventionnel peut passer sous le seuil après dédup ; le tag PRODUCT (15 prix) est de la figue séchée.
- `aau6r8` Farine de lentilles : en:lentil-flours 1 prix (1 produit) ; en:legume-flours (12 prix) est dominé par la farine de pois chiche et servirait mal la lentille ; sous le seuil.
- `ab50bc` Farine d'avoine : en:oat-flours 5 prix (4 produits, kg) ; sous le seuil ; en:oat ne couvre que le grain et les flocons. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `abcrsf` Pate feuilletée sans gluten : Doublon de 40wkon « Pate feuilleté sans gluten et vegan », elle-même unpriced no-category : aucun tag sans gluten de pâte feuilletée ; en:puff-pastry-sheets est au gluten.
- `abl0tz` Poudre d'amande : Amandes en poudre ; plancher 0,1 kg pour garder les sachets de 100–125 g.
- `abzedk` Levure de boulanger : Doublon de q936bv « Levure boulangère » : même produit, même tag en:baker-s-yeast, déjà tarifé au kg.
- `ad1kwx` Banane séchée : Bananes séchées ; en:dried-bananas 19 prix, 13 produits, 17 au kg ; le tag mêle bananes séchées et chips de banane plantain, faute de tag chips distinct ; plancher 0,1 kg.
- `ade8hh` Biscuit vegan et sans gluten : Biscuits sans gluten comme proxy du « vegan et sans gluten » : aucun tag vegan dédié au-dessus du seuil ; en:gluten-free-biscuits 44 prix, 23 produits ; plancher 0,1 kg.
- `ahby2f` Myrtille : Barquettes fraîches ; en:blueberries PRODUCT 23 prix, 16 produits, 22 au kg ; CATEGORY a 12 prix mais répartis 9 kg + 3 UNIT, aucun palier à 10 ; pas de plancher (pF).
- `alwx6o` Gingembre en poudre : Gingembre moulu ; p10–p90 couvre les sachets de 25–100 g ; pas de minQuantity (épice).
- `an841a` combawa : Combava ; aucun tag OFF (ni feuille ni zeste) ; en:limes est un citron vert, proxy trop éloigné en prix et en arôme.
- `aq6040` Crème glacée : Crème glacée en bac, tous parfums ; en:ice-cream-tubs 1297 prix, 256 produits, 947 au kg ; exclure vanille, chocolat et fraise qui ont leurs propres refs dans ce lot ; plancher 0,25 kg pour les bacs de 500 ml à 1 l.
- `aq796v` Crème Végétale : Crème végétale cuisine (soja, avoine, coco…) ; en:plant-based-creams-for-cooking 490 prix au litre ; tag dominé par la coco, la crème de soja a son tag spécifique (chfwwq).
- `aqc9d4` épaule cuite dégraissée (porc) : Épaule de porc cuite, découennée dégraissée ; en:cooked-pork-meat 21 prix, 7 produits au kg et contient précisément « Épaule cuite découennée dégraissée (0,27 kg) » ; en:cooked-pork-shoulder 2 prix sous le seuil ; plancher 0,15 kg.
- `asdz59` Chou de Bruxelles : Vrac/frais ; en:brussels-sprouts CATEGORY 19 prix au kg dans 17 magasins.
- `aspkm2` Gouda en tranche : Gouda en tranches (CIQUAL 12736) ; en:gouda 52 prix, 26 produits, 49 au kg ; recettes à l'unité (1 tranche ≈ 20 g), conversion pièce→g à prévoir ; plancher 0,1 kg pour les paquets de 150 à 200 g.
- `atccqu` Huile végétale : Huile végétale neutre = mélanges (4 huiles) ; en:vegetable-oils est dominé par l'huile d'olive ; huile de friture exclue (ref dédiée).
- `atl14m` mesclun : Mesclun emballé ; en:mesclun n'a que 2 prix (2 produits) et en:mix-of-salad-leaves 1 prix ; proxy en:leaf-salads PRODUCT (103 prix, 67 produits, 94 au kg) ; usage en pincées, quantité négligeable.
- `atlkei` Graines de sésame noir : Sésame noir ; en:black-sesame n'a qu'un prix ; en:sesame (71 prix) est dominé par le blanc et le doré — z9plfy exclut explicitement en:black-sesame — et sous-estimerait le noir.
- `aujuzx` Chantifix : Chantifix (stabilisant de crème en sachet) ; préparation composite sans catégorie OFF stable ; quantité d'usage négligeable.
- `aw3xhp` Pintade (volaille et gibier) : en:guinea-fowl 1 prix, 1 produit (pintade fermière prête à cuire) ; fr:pintades-fermieres 1 prix : sous le seuil ; aucun autre tag pintade.
- `az6k3k` Queue bouillie (boeuf) : Aucun tag queue de bœuf/oxtail dans l'index ; en:beef générique est dominé par le haché, proxy inexploitable pour un morceau à bouillir.
- `azpv5r` Cardamome : Cardamome moulue et gousses entières ; le tag couvre les deux formes ; pas de minQuantity (épice).
- `b2dxf8` Fromage blanc : Fromages blancs nature (211 prix, 94 produits) ; en:fromages-blancs-petit-suisses-and-skyr mélange petits suisses et skyr.
- `b2ei4f` Rôti (porc) : Aucun tag rôti de porc cru au-dessus du seuil (en:pork-loin 6 prix, en:pork-shoulders 5) ; fr:echine-de-porc 14 prix, 13 produits sert de proxy (le rôti de porc est le plus souvent de l'échine) ; en:pork-roasts 30 prix est des tranches cuites, réservé à Rôti cuit ; plancher 0,25 kg.
- `b3wxxe` Jarret pot au feu (boeuf) : Jarret de bœuf pour pot-au-feu ; en:beef-front-quarter 12 prix mais 8 au kg (mélange paleron, bavette, plat de côte) et en:beef-stew-meat 3 prix (3 produits) : sous le seuil exploitable ; en:beef générique dominé par le haché, proxy trop bas (cf. Bourguignon, 70v04n). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `b42j4r` Turbot (poisson) : Aucun tag turbot dans l'index ; en:fishes est trop large (thon en conserve et plats préparés).
- `b624uv` Aquafaba - jus de pois chiche : Aquafaba (jus de cuisson de pois chiches) ; aucun tag OFF ; produit de substitution, quantité d'usage faible.
- `b77daa7e0067` Bâtonnet de canelle : Cannelle en bâtons (Ceylan/cassia) ; 16 prix utiles, 6 produits, sachets de 12-25 g, d'où ~239 €/kg médian ; recettes à l'unité : conversion bâton→g à prévoir côté UnitConverter.
- `b7eftl` Bar (poisson) : Aucun tag bar/loup de mer exploitable : en:bass 1 prix, en:farmed-mediterranean-bass 1, en:wild-bass-rillettes 3 (produits préparés) ; en:fishes dominé par le thon.
- `b83ol6` Poire : Vrac/frais ; en:pears CATEGORY 71 prix, 42 magasins, 68 au kg ; recettes au kg.
- `b8axth` Côte première (porc) : Côte première de porc ; aucun tag de découpe au-dessus du seuil (en:pork-ribs 8 prix, en:pork-loin 6 prix) : fr:echine-de-porc 14 prix, 13 produits sert de proxy, les deux morceaux sont des côtes de porc de prix voisin ; à revoir si les découpes se densifient.
- `bbwo4n` Tamari (sauce) : Tamari ; 13 prix, 9 produits (confiance C), exclu des sauces soja génériques.
- `bdx3gq` Piment d'espelette : Piment d'Espelette AOP en poudre ; 25 prix, 15 produits au kg ; tag fr: dédié, en:chili-powders mélangeant les piments.
- `bewdsh` Filet (veau) : Filet de veau ; aucun tag de découpe ; en:veal-meat 34 prix, 18 produits au kg sert de proxy espèce, médiane proche de 15 €/kg nettement inférieure au filet ; plancher 0,25 kg.
- `bf44pm` Orange non traitée : Vrac/frais ; en:oranges CATEGORY 156 prix, 72 magasins, 152 au kg ; partage le tag avec Orange (yh2uod), comme Citron non traité avec Citron jaune ; « non traitée » n'est pas un label OFF ; recettes à l'unité : conversion pièce→g à prévoir.
- `bidsmu` Paprika : Paprika doux ; petits formats conservés pour une épice.
- `bjuxby` Vinaigre de vin : Vinaigre de vin.
- `bl8x51` Avocat : Vrac/frais ; en:avocados CATEGORY 86 prix, 62 magasins, UNIT dominant (61) ; recettes à l'unité ; KILOGRAM (25) exclu par l'unité.
- `blwjma` Escalope (veau) : Escalope de veau crue ; pas de tag escalope (fr:saute-de-veau 3 prix) ; en:veal-meat 34 prix, 18 produits au kg sert de proxy espèce, médiane proche de 15 €/kg inférieure au prix réel de l'escalope ; plancher 0,25 kg.
- `bnmw1o` creme de coco : Doublon de 37gzkn « crème coco », tarifée en:coconut-creams au litre ; cette ref est employée 6,5 l dans le blanc-manger.
- `bppied` kiri ou autre du genre : Fromage fondu en portion type Kiri (CIQUAL 12303) ; en:processed-cheeses 324 prix, 103 produits, 301 au kg ; recettes à l'unité (1 portion ≈ 17 g), conversion pièce→g à prévoir ; plancher 0,05 kg pour les boîtes de 8 portions.
- `bucais` Mortadelle (charcuterie) : Mortadelle ; en:mortadella 40 prix, 26 produits, 31 au kg ; formats 120–140 g, plancher 0,05 kg ; exclure la mortadelle de volaille (en:poultry-mortadella) ; un « luncheon meat chicken » mal taggé reste isolé, absorbé par p10–p90.
- `bvzdfn` coriandre graine : Doublon de crkg3d « graine de coriandre » (en:coriander-seeds, 22 prix / 4 produits, kg).
- `bwjxy3` huile de pépins de raisin : en:grape-seed-oils 18 prix, 12 produits, 17 au litre ; plancher 0,1 l pour le flacon de 100 ml ; quelques « huile pour fondue » mal taguées restent dans l'échantillon.
- `c2awx6` Espadon (poisson) : Aucun tag OFF pour l'espadon ; en:fishes est trop large (thon, plats préparés) ; aucune sous-catégorie exploitable.
- `c45liy` Chocolat au lait : Tablettes de chocolat au lait ; en:milk-chocolate-bars 155 prix, 35 produits au kg ; plancher 0,1 kg pour les tablettes de 100 g.
- `c4z22l` Epinards surgelés : Épinards surgelés en branches ou hachés ; 50 prix, 29 produits au kg ; les épinards frais sont une ref CATEGORY distincte.
- `c5sgrf` farine de sarrasin : Doublon de 2ej7fi « Farine de blé noir (sarrasin) » (même CIQUAL 9540, en:buckwheat-flours 25 prix) ; même farine sous un autre libellé.
- `c70jxb` huile de tournesol : Huile de tournesol.
- `c88lz8` Câpres : Câpres au vinaigre (boutons et fleurs) ; en:pickled-capers (61 prix kg, 34 produits) ; bocaux de 60 g conservés (pas de plancher, épice).
- `cabud5` Chou-rave : CATEGORY en:kohlrabi : 12 prix au total mais 9 UNIT et 3 KILOGRAM ; aucune unité n'atteint 10 prix exploitables. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `cc8tfg` Kumquat : en:kumquats CATEGORY : 7 prix, 7 magasins ; proxy orange écarté, prix au kg sans rapport. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `cd0g12` Algue kombu séchée : en:kombu-seaweeds n'a qu'1 prix sans unité ; en:dried-seaweeds (17 prix) mélange nori, wakame et salade d'algues, pas le kombu spécifiquement.
- `cg3wgm` Salade verte (chêne) : Vrac/frais ; laitues à l'unité (86 UNIT vs 9 kg) ; la ref Salade générique reste sur en:leaf-salads.
- `cgk776` Estragon séché : Estragon séché ; en:dried-tarragon 18 prix, 6 produits, 16 au kg ; pas de plancher (épice, sachets de 4 à 15 g) ; la ref Estragon frais (kt0wyw) reste non tarifée.
- `chfwwq` Crème soja : Crème de soja cuisine (briques de 20 à 25 cl) ; 80 prix au litre.
- `chmx44` Cantal : Cantal jeune et entre-deux AOP ; en:cantal 28 prix, 12 produits, 26 au kg ; pas de bio dans l'échantillon ; plancher 0,1 kg pour les portions de 180 à 250 g.
- `civ587` Farine de riz gluant : Farine de riz gluant ; aucun tag dédié (en:glutinous-rices ne couvre que le grain, 4 prix) ; en:rice-flours (21 prix, 18 au kg, majoritairement bio) sert de proxy de la famille farine de riz ; 0,25 kg.
- `cl88ye` Mélasse de grenade : Aucun tag OFF pour la mélasse de grenade ; en:molasses n'a qu'1 prix (mélasse de canne) et en:pomegranates couvre le fruit, pas le sirop.
- `cnhs2e` Fromage de chèvre frais : Fromage de chèvre frais (bûche, crottin frais, faisselle) ; en:fresh-goat-cheese 42 prix, 17 produits, 40 au kg ; quelques produits allemands dans le tag, p10–p90 l'absorbe ; plancher 0,1 kg.
- `coa5dh` Noix de coco râpée : Noix de coco râpée déshydratée ; en:grated-coconut (33 prix kg, 23 produits) ; sachets de 100 g conservés.
- `cq437o` yaourt de brebis : Aucun tag yaourt au lait de brebis ; en:plain-yogurts (373 prix) est dominé par le lait de vache, et fr:fromages-blancs-au-lait-de-brebis (18 prix) est du fromage blanc, pas du yaourt.
- `cr4ai3` Parmigiano : Doublon de pr1fiu (Parmesan, en:parmigiano-reggiano, 73 prix / 41 produits) : même fromage AOP sous un autre libellé du catalogue.
- `cr4kiz` Chocolat noir : Tablettes de chocolat noir (tous pourcentages), hors fourrées et salées ; le chocolat pâtissier dédié est une sous-catégorie proche, non incluse ici. Plancher 0,1 kg pour les tablettes de 100 g.
- `crbm3g` Sauge : en:sage 2 prix (2 produits, une unité inconnue) ; pas de catégorie fraîche et le séché n'atteint pas le seuil.
- `crkg3d` graine de coriandre : Graines de coriandre entières ; en:coriander-seeds (21 prix utiles, 4 produits) ; vendues en sachets de 22-30 g, d'où un prix au kg élevé (médiane ~96 €/kg) ; la poudre est en:ground-coriander-leaves ; pas de minQuantity (épice).
- `csxbg6` lait d’amande : Boissons à l'amande, sucrées et non sucrées ; briques de 1 l.
- `csxn1a` Quinoa blanc : Doublon de staxxt (Quinoa) : OFF n'isole pas le quinoa blanc (en:white-quinoa absent, en:red-quinoa 2 prix) et en:quinoa est déjà dominé par le blanc.
- `cuqv5x` Rognon boeuf (abats) : Rognon de bœuf ; en:beef-kidney 14 prix, 4 produits, 14 au kg, mais tous cuisinés (vigneronne, sauce madère) faute de rognon cru taggé : proxy haut, sanity élargi ; plancher 0,25 kg.
- `cvd8ul` sucre de palme : Sucre de palme ; OFF n'a pas de tag « palm sugar » : en:coconut-sugar (10 prix, 8 produits, kg) est le sucre de fleur de coco, même produit ; plancher 0,1 kg pour les paquets de 200 g. Les 10 prix sont bio, la ligne conventionnelle restera sous le seuil.
- `cx8yxn` Vinaigre de riz noir : Doublon de k6injl « Vinaigre de riz », dont la note couvre explicitement blanc et noir (en:rice-vinegars).
- `cxldjv` Calamar (fruits de mer) : Calmar/encornet cru ; en:squid 28 prix, 21 produits au kg, 18 produits et 22 prix après exclusions ; exclure les beignets à la romaine et la tielle ; en:calamari (38 prix) chevauche en:squid et ajoute des plats préparés.
- `cydiwr` Feuille de citron combava : Feuille de citron combava ; aucun tag OFF (ni feuille de combava, ni kaffir lime) ; usage de 50 feuilles ou 8 g, quantité négligeable.
- `d0ba1k` Dindonneau (volaille et gibier) : Dindonneau = jeune dinde ; en:turkeys 135 prix, 84 produits au kg ; exclure préparations, cordons-bleus, nuggets, panés et tranches cuites (73 prix, 51 produits restants) ; l'âge n'est pas distingué.
- `d1kcpc` essence d’oranges : Extrait d'orange ; aucun tag OFF (en:orange-extracts absent) ; usage au goût, quantité négligeable.
- `d3kydo` Pesto : Pesto ; en:pestos 597 prix, 152 produits, 576 au kg, inclut le pesto rouge (lz3awd a sa propre ref) ; plancher 0,1 kg pour les pots de 140 à 200 g.
- `d5zbfl` fenugrec moulu : Fenugrec moulu ; en:fenugreek-products n'a que 9 prix (4 produits, dont 5 au litre), sous le seuil ; en:ground-fenugreek-seeds 2 prix et en:fenugreek-seeds 3. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `d66ur8` Pain au levain : Pain au levain ; en:sourdough-breads ne porte qu'un prix ; fr:pains-de-tradition-francaise (58 prix, 22 produits au kg, pains de tradition et baguettes) sert de proxy ; plancher 0,2 kg.
- `d73rvh` Morue (poisson) : Morue/cabillaud ; en:cods 150 prix, 66 produits, 140 au kg ; le tag mêle cabillaud frais, morue salée, foie et brandade, p10–p90 l'absorbe ; aucun tag de morue salée dans l'index.
- `da93ql` Comté : Comté (fromage AOP) ; en:comte 163 prix, 49 produits ; plancher 0,1 kg pour les portions de 200–250 g.
- `dar9kl` Beaufort : en:beaufort : 7 prix sur 3 produits, sous le seuil ; aucune catégorie CATEGORY pour ce fromage. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `dau8y8` Crème de marron : Crème de marron ; en:chestnut-spreads 254 prix, 82 produits au kg ; même tag que q33x0k (confiture de châtaigne), refs distinctes ; 0,2 kg pour les pots de 280 à 500 g.
- `dbbjuu` Lait entier : Lait de vache entier ; en:whole-milks 249 prix dont 230 au litre ; plancher 0,5 l.
- `dc8855` Cumin : Cumin moulu ; le cumin en graines a sa propre ref (l3esgp).
- `dd3zbj` Chou-chinois : Doublon de hz46f4 « Chou chinois » (même CIQUAL 20167, trait d'union près) ; hz46f4 est déjà curée en:chinese-cabbage et porte 4 usages recette.
- `dex52s` mélange 4 épices : Mélange quatre-épices ; en:mix-of-4-spices (11 prix, 4 produits) ; un échantillon « 4 baies » figure dans le tag ; pas de minQuantity (épice).
- `dgwl19` Sucre vanillé : en:vanilla-sugars 57 prix, 27 produits, 52 au kg ; plancher 0,05 kg pour les boîtes de 52 à 200 g (les sachets de 7,5 g fausseraient le prix au kg) ; exclusion du mélange levure + sucre vanillé.
- `dj9knx` Rôti de dinde (volaille et gibier) : Rôti de dinde cru ; en:turkeys 135 prix, 84 produits sert de proxy espèce ; exclusions des préparations, panés, cordons-bleus, nuggets, tranches cuites et plats ; plancher 0,25 kg.
- `dkdml5` Bette (blette) : Vrac/frais ; en:chards 22 prix au kg, 19 magasins (bio 13) ; la blette est le chard.
- `dmlfsq` Colin (poisson) : Colin = lieu/colin d'Alaska en usage courant (CIQUAL 26006/26129) ; en:pollocks 87 prix, 34 produits au kg, dominé par le colin d'Alaska ; en:saithe (lieu noir) 5 prix sous le seuil et en:hake (merlu) est une autre espèce.
- `dmmv7e` Prosciutto (charcuterie) : Prosciutto = jambon cru italien ; en:parma-ham 10 prix, 8 produits, 9 au kg (1 sans quantité) ; en:cured-hams 246 prix serait trop large et inclut le jambon de Bayonne ; plancher 0,05 kg pour les 70–100 g.
- `do20ro` orties : Ortie fraîche ; aucun tag alimentaire d'ortie ; fr:soupes-a-l-ortie (3 prix) est une soupe préparée, pas la feuille ; usage 1 gr, quantité négligeable.
- `doxujz` Oignon rouge : Vrac/frais ; en:red-onions, distinct d'en:onions (ref pilote), 61 prix au kg.
- `dr1bbg` Piment vert : Piment frais à l'unité (chutney, korma) ; en:chili-peppers CATEGORY n'a que 9 prix KILOGRAM (<10) ; en:chili-peppers PRODUCT est de la poudre et fr:piments-verts PRODUCT (12 prix) est surtout bocaux/pickles, sa CATEGORY n'ayant que 4 prix. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `dr1py6` Haricots rouges : Haricots rouges secs ; en:dried-red-kidney-beans (31 prix kg, 14 produits) ; les conserves sont dans en:red-beans ; plancher 0,25 kg.
- `drjaa4` Pain rassis sans gluten : Pain sans gluten (frais ou à dorer) ; en:gluten-free-breads 96 prix, 38 produits au kg ; plancher 0,2 kg pour les pains de 210–350 g.
- `dsiv59` Chorizo (charcuterie) : Chorizo ; en:chorizos 133 prix, 32 produits au kg (en:chorizo, tag jumeau, 77 prix) ; les pizzas au chorizo et les alternatives végétales ne co-occurrent pas avec le tag ; plancher 0,1 kg (tranches de 100 à 250 g).
- `dugplg` Marsala ou extrait d'amandes : Ingrédient ambigu (Marsala ou extrait d'amandes) ; en:marsala absent, en:fortified-wines ne tranche pas l'alternative extrait ; usage 90 ml dans le tiramisu, non tarifé pour ne pas fabriquer un prix.
- `dukizx` Colorants alimentaires : Colorants alimentaires en sachets de 4 à 35 g ; en:food-colorings totalise 18 prix (9 au kg, 7 au litre, 2 sans unité dérivable), à 44–900 €/kg et 69–108 €/l : aucun format n'atteint 10 prix exploitables. Usage « au goût ».
- `dx4nss` Maïs en conserve égoutté : Maïs doux en conserve ; en:canned-sweet-corn 288 prix, 82 produits, kg dominant ; le prix est calculé sur le poids net (saumure incluse), donc sous-estimé d'environ un tiers par rapport au poids égoutté de la ref ; plancher 0,2 kg pour les boîtes de 150–230 g.
- `dx771g` Shiro miso : Doublon de k2uthk « Miso blanc » (shiro = blanc) : en:misos plafonné à 9 prix conventionnels après cap, sous le seuil.
- `dzqmba` Yaourt grec de vache : Yaourt à la grecque nature ; exclure brebis et végétal pour rester sur le lait de vache, les arômes étant déjà hors du tag plain.
- `dzwb3b` Cerise aux sirop : Cerises au sirop ; en:cherries-in-syrup 10 prix, 8 produits, 8 au kg : juste au seuil ; bocaux de 250 à 680 g conservés.
- `e22a1q` Escalope de dinde (volaille et gibier) : Escalope de dinde crue ; en:turkey-cutlets 8 prix (7 produits) sous le seuil : en:turkeys 135 prix, 84 produits sert de proxy ; exclure préparations, panés, cordons-bleus, nuggets et tranches cuites ; plancher 0,25 kg.
- `e2lpcb` Pate à lasagne sans gluten : Feuilles de lasagne sans gluten ; aucun tag de feuille de lasagne sans gluten ; en:gluten-free-pasta (75 prix, 37 produits, 71 au kg) sert de proxy famille ; recettes à l'unité : conversion feuille→g à prévoir ; plancher 0,2 kg.
- `e4mjd1` Jus de citron : Jus de citron embouteillé ; 114 prix au litre, bio bien couvert.
- `e7953e50480d` Pain baguette : Baguette ; en:baguettes 209 prix, 64 produits, 195 au kg ; recettes à l'unité : conversion baguette→g à prévoir ; plancher 0,2 kg pour les baguettes de 120–250 g.
- `eaudjn` Cornichons aigre-doux : Cornichons aigres-doux ; en:sweet-and-sour-gherkins 42 prix, 21 produits au kg ; plus précis qu'en:pickled-gherkins, déjà utilisé par 77kyi3 ; 0,1 kg pour les bocaux de 185 à 360 g.
- `ec0v6n` Levure boulangère sans gluten : Levure déshydratée (CIQUAL 11045, sachet de 14 g) ; aucun tag sans gluten ; en:baker-s-yeast 66 prix, 28 produits, majoritairement de la levure sèche, même tag que q936bv (levure fraîche non tarifée 7qqcwc) ; pas de plancher pour les sachets de 5 g.
- `effe0c` Liquid smoke : Arôme de fumée liquide ; aucun tag OFF (recherches smoke / liquid smoke / fumée vides, seuls les produits fumés ressortent) ; usage anecdotique (1 c. à café).
- `egkb0a` Tomates cerises : Vrac/frais ; en:cherry-tomatoes CATEGORY 54 prix, 31 magasins, KILOGRAM dominant (49) ; recettes en gr/kg.
- `egpiw1` Thon (poisson) : Thon ; en:tunas (966 prix) est dominé par les conserves : en:tunas-in-brine 330, en:tunas-in-oil 224, et en:tuna-fillets (44) comme en:whole-tunas (81) sont aussi des boîtes ; aucun thon frais taggé au-dessus du seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `eipcl2` Margarine : Margarines toutes recettes, tartine et cuisson.
- `ekw33n` Eau gazeuse : Eau minérale gazeuse en bouteille (beignets, boissons) ; 724 prix, 75 produits au litre ; distincte de la ref Eau, non tarifée, et des sodas aromatisés.
- `enbx1o` lait de cajou : en:cashewdrink 21 prix mais un seul produit, le cap 5 plafonne à 5 prix < 10 ; aucun autre tag cajou. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `eouu0v` Carotte : Vrac/frais ; tag en:carrots.
- `ep9gif` Concombre sans traitement : Doublon de l5p1a5 « Concombre » : même légume, la mention « sans traitement » relève de la qualité et non d'une catégorie OFF distincte ; en:cucumbers CATEGORY n'a que 12 prix kg, répartis 7 conventionnels et 5 bio, aucun palier n'atteint 10.
- `equ6wc` Galanga : Galanga ; aucun tag OFF ; en:ginger (gingembre) est un proxy trop éloigné en prix et en arôme.
- `esnwzi` Anis étoilé : en:star-anise : 1 prix sur 1 produit, très en dessous du seuil.
- `esrux8` steak végé : Steak végétal ; en:vegetarian-patties 369 prix, 110 produits, 367 au kg, contient les steaks et galettes végétales ; recette à l'unité : conversion pièce→g à prévoir côté coût.
- `eu7lc6` huile de colza : Huile de colza, vierge et raffinée.
- `ey6c9e` Roquefort : Roquefort AOP au lait de brebis ; en:roquefort-cheeses 32 prix, 20 produits, 29 au kg, bio 8 prix ; plancher 0,1 kg pour les portions de 150 g.
- `eyaozj` Airelle : Interprétée comme canneberge (CIQUAL 13113, cohérent avec la curation nutrition) : en:cranberries n'a que 2 prix PRODUCT (2 produits) et 1 prix CATEGORY (1 magasin) ; en:blueberries 23 prix ne conviendrait que si airelle = myrtille, hypothèse écartée. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `ezhrgx` Munster : Munster AOP, lait cru ou pasteurisé ; en:munster 43 prix, 19 produits, 36 au kg ; plancher 0,1 kg pour les portions de 200 à 250 g.
- `f1xrxx` Chorizo végan : en:plant-based-chorizos 14 prix mais 1 seul produit (cap 5 → sous le seuil) ; en:vegan-sausages ne contient pas de chorizo ; en:chorizos est du porc.
- `f3qcec` Roussette (poisson) : Aucun tag roussette/dogfish/nursehound dans l'index ; en:fishes est trop large (thon en conserve et plats préparés).
- `f5fy8w` Navet : Vrac/frais ; en:turnip (70 prix KILOGRAM, 52 magasins).
- `f7dxsh` Andouillette (charcuterie) : fr:andouillettes 10 prix bruts mais 8 seulement au kg (2 unités inconnues) pour 9 produits ; en:offals (113 prix) mélange foies et langues, trop large. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `f7wbmo` Rhubarbe : en:rhubarb CATEGORY n'a que 3 prix (3 magasins) et en:rhubarb PRODUCT 1 prix ; le reste du tag est de la confiture et de la compote de rhubarbe, pas le légume frais. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `f9hmrv` Couscous de Mais-Riz : Couscous de maïs et riz (mélange de deux céréales) ; les tags couscous (en:durum-wheat-semolinas-for-couscous, en:prepared-couscous) sont au blé dur et fausseraient le prix ; aucun tag maïs-riz.
- `f9y4lu` Rascasse (poisson) : Aucun tag rascasse/scorpionfish/rockfish dans l'index ; en:fishes est trop large (thon en conserve et plats préparés).
- `fazth1` huile de sésame : Huiles de sésame vierges et grillées ; plancher 0,25 l pour les bouteilles de 25 cl.
- `fe69a72c47c3` Mayonnaise maison : Doublon de 1ijv6u « Mayonnaise » : même condiment, « maison » décrit la préparation, pas un produit distinct ; en:mayonnaises est déjà porté par 1ijv6u.
- `fetrpe` Coriandre fraîche : en:coriander-leaves CATEGORY n'a que 8 prix UNIT (7 magasins) ; le tag PRODUCT éponyme est porté par de la coriandre moulue séchée, pas des bottes fraîches. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `ffafjo` Algue nori feuille séchée : Doublon de rtj08p « Algue Nori » : même produit en feuilles séchées ; en:nori-seaweeds ne dépasse pas 8 prix.
- `fgawbx` Moule (fruits de mer) : Moule ; en:mussels 64 prix, 40 produits, 54 au kg, mais dominé par des moules cuites, en conserve ou cuisinées (en:canned-mussels 12 produits, en:mussels-with-escabeche 8, marinières, farcies) ; aucune moule fraîche taggée (fr:moules-de-bouchot 6 prix, déjà préparées) : le prix cuit/conserve majore la moule fraîche. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `fimllx` Lotte (poisson) : Lotte (baudroie) ; aucun tag de chair : seuls fr:foies-de-lotte (1 prix, du foie) et des plats préparés ; en:monkfish et en:anglerfish absents de l'index, aucune catégorie vrac.
- `fkftyb` Origan : Origan séché ; aucune catégorie fraîche exploitable.
- `fmc1dm` Piment en poudre : Piment en poudre (piment doux, Cayenne, Espelette) ; en:chili-powders ; en:paprika est un tag distinct ; pas de minQuantity (épice).
- `fnnx13` Bicarbonate de soude : Bicarbonate alimentaire ; le tag ne couvre que les additifs alimentaires, pas les usages ménagers.
- `fqilxx` Farine d'orge : en:barley-flours 2 prix (1 produit) ; sous le seuil ; en:barley couvre le grain. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `fqoi4u` Vinaigre de Xérès : en:xeres-vinegars 32 prix, 9 produits au litre ; plancher 0,25 l pour les bouteilles de 25–50 cl.
- `fsz13t` Chocolat blanc : Tablettes de chocolat blanc ; 36 prix, 11 produits ; en:white-chocolates (258 prix) inclut fourrages et pépites, les tablettes sont l'analogue de en:dark-chocolate-bars pour le noir.
- `ftj0mq` Pulpe de tomate : Pulpe de tomate nature ; en:tomato-pulps (109 prix, 38 produits) ; distincte du coulis/purée (09bywc) et des tomates entières (24z2y0) ; 0,2 kg pour les boîtes de 400 g.
- `fuhtcw` Amande : Amandes entières/décortiquées ; exclure poudre, purée, pâte, boisson et huile d'amande, qui portent aussi en:almonds.
- `fv4y9f` Faisan (volaille et gibier) : en:game 6 prix (2 produits, dont une terrine), en:pheasant-terrines 1 prix : sous le seuil ; pas de tag faisan. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `fxv31x` crème de soja : Doublon de chfwwq « Crème soja » (en:soy-based-creams-for-cooking, 84 prix / 30 produits, litre).
- `g0lph5` Miel : Tous miels ; p10-p90 capte fleurs, acacia et châtaignier.
- `g56l9d` Fécule de pomme de terre : Fécule de pomme de terre ; en:potato-starches 16 prix, 5 produits, 15 au kg ; plancher 0,1 kg pour les sachets de 250 à 500 g.
- `g6ngse` Haricots blancs en conserve : Haricots blancs en conserve ; en:canned-white-common-beans 108 prix, 35 produits ; plancher 0,1 kg pour les boîtes de 250–400 g ; les haricots à la tomate ont un tag distinct.
- `g7qh6e` Rouget (poisson) : en:surmullet 2 prix, 2 produits (filets de rouget barbet) ; sous le seuil ; aucun autre tag rouget.
- `g7zmx1` Pancetta (charcuterie) : Pancetta de porc ; en:pancetta 11 prix, 8 produits, 8 au kg (3 sans quantité) ; juste au-dessus du seuil ; plancher 0,05 kg pour les paquets de 100 g.
- `geh6n8` Crème d'amande : Crème d'amande liquide (0,2 l en gâteau, 1 c. à soupe en dattes farcies) ; aucun tag dédié ; en:plant-based-creams-for-cooking est dominé par la coco et en:almond-butters est une purée épaisse, proxies trop éloignés.
- `gfo28q` Potimarron : Vrac/frais ; en:red-kuri-squash 26 prix, 21 magasins, 13 au kg (13 UNIT exclus) — tag spécifique du potimarron.
- `giui8l` Thé Matcha : Thé matcha en poudre ; en:matcha-powders 1 prix (1 produit), fr:matcha 4 prix (1 produit), fr:Thes-matcha 4 prix (1 produit) — sous le seuil ; en:green-teas serait trop large.
- `gjww01` Brie-Beaufort : Entrée composite Brie + Beaufort (finding doublons/composites du catalogue) ; Beaufort dar9kl est déjà unpriced/insufficient-data et le libellé ne correspond à aucun produit unique ; à supprimer au nettoyage, avec ajout d'une ref Brie distincte.
- `gk7kod` Cassonade : Cassonade de canne ; fr:cassonades 35 prix, 12 produits, 34 au kg, plus spécifique qu'en:brown-sugars (88 prix, 31 produits) — sucre de canne blond (n85gmi) couvre déjà ces bruns au sens large.
- `gluv4i` Semoule grosse (blé) : Semoule grosse de blé dur (grains moyens à gros, couscous) ; en:durum-wheat-semolinas-for-couscous 301 prix, 97 produits au kg ; complément de Semoule fine (mltl42), qui exclut ce tag ; plancher 0,25 kg.
- `gnbf8z` Viande hachée (boeuf) : Bœuf haché frais ; en:ground-beef-meats 54 prix, 11 produits au kg ; en:ground-beef-preparations (boulettes, steaks préparés) écarté ; plancher 0,25 kg.
- `go4nam` Coing : en:quinces CATEGORY : 3 prix, 3 magasins ; aucun tag PRODUCT exploitable. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `gpeob7` Lait de soja : Boisson soja nature non sucrée ; les versions aromatisées et protéinées sont écartées.
- `gzi2ry` Jus d'orange : Jus d'orange, avec ou sans pulpe, concentré inclus ; p10–p90 capte l'écart.
- `h138n7` Sauce soja dark (foncé) : Pas de tag « sauce soja foncée » : en:soy-sauces (417 prix, 130 produits, 383 au litre) sert de proxy, dominé par les sauces soja claires et sucrées ; tamari exclu (ref dédiée).
- `h1levi` Pate feuilletée : Pâtes feuilletées à dérouler (beurre ou margarine) ; 98 prix, 56 produits au kg ; recettes aussi à l'unité : conversion rouleau→g à prévoir.
- `h32yhh` Jambon de Bayonne (charcuterie) : Jambon de Bayonne ; en:bayonne-ham 20 prix, 11 produits, 19 au kg ; sous-tag spécifique d'en:cured-hams, que la ref générique exclut ; formats 80–160 g, plancher 0,05 kg.
- `h3c8al` huile d'olive : Toutes huiles d'olive ; p10–p90 capte vierge extra vs raffinée.
- `h3g82r` Sésame doré : Sésame doré (blond) ; en:sesame contient explicitement des produits « Sésame doré » ; sésame noir, gomasio et barres exclus ; plancher 50 g.
- `h4obe8` Madère : Madère ; en:madeira-wine n'a que 3 prix pour 1 produit, sous le seuil ; en:fortified-wines (47 prix, 30 produits, 43 au litre) couvre porto, muscat et vins mutés — proxy de la famille ; recette en 150 ml, plancher 0,2 l pour les demi-bouteilles.
- `h58dek` Chocolat praliné : Chocolat praliné (tablette fourrée praliné) ; en:chocolates-with-praline 14 prix, 3 produits, 13 au kg — couverture mince mais au-dessus du seuil ; en:chocolate-filled-with-praline (157 prix) est bien plus large et mêlerait tous les fourrages.
- `h6bpv4` Pâte feuilletée : Doublon de h1levi « Pate feuilletée » : même tag en:puff-pastry-sheets (98 prix, 56 produits, 93 au kg), déjà tarifé.
- `h6thsp` Speculoos : Spéculoos (biscuits) ; en:speculoos 96 prix, 29 produits ; plancher 0,1 kg pour les paquets de 125–250 g.
- `he3u48` Cumin moulu : Cumin moulu ; petits formats conservés pour une épice.
- `hgfa4e` Persil frais : Vrac/frais ; en:parsley CATEGORY = bottes à l'unité (16 prix, 14 magasins) ; recettes en bottes.
- `hhdjkd` Maïs : Maïs sec en grain ; en:corn-grain 26 prix, 14 produits, 100 % au kg (maïs à éclater) ; en:corn (308 prix) est dominé par le maïs doux en conserve déjà couvert par dx4nss.
- `hhkvfo` haricots noir : Haricots noirs secs ; en:black-beans 30 prix, 10 produits au kg ; les conserves ont leur tag (en:canned-black-beans) ; 0,25 kg.
- `hieeea` Maquereau (poisson) : Maquereau ; en:mackerels 242 prix mais 199 sont des conserves (en:tinned-mackerels) et le reste des filets fumés ou aromatisés ; aucun maquereau frais taggé (en:plain-mackerel-fillets 19 prix = filets au naturel en conserve) : le prix de la conserve majore largement le frais. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `hk4zd0` Petit salé (charcuterie) : Petit salé ; aucun tag de petit salé cru (en:salt-cured-pork-belly-with-lentils 57 prix est un plat aux lentilles) : en:pork-belly 84 prix, 43 produits, 84 au kg sert de proxy (poitrine de porc salée, même morceau) ; plancher 0,25 kg.
- `hlbwfd` Yaourt de soja : Yaourts et desserts fermentés au soja ; 292 prix au kg.
- `hlihcc` Champignon noir : Champignon noir (oreille de bois) séché ; aucun tag dédié (en:black-fungus absent) ; en:dried-mushrooms (40 prix) ne contient que cèpes, morilles et porcini. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `hlx995` Pâtes - langue d'oiseau : Aucun tag de forme pour la langue d'oiseau ; proxy en:dry-pastas (1837 prix, 641 produits), même tag que la ref Pâtes (0o00h5) ; pâtes sèches, plancher 0,25 kg.
- `hok8fa` Jambonneau (charcuterie) : Jambonneau cuit ; en:braised-hams 16 prix, 8 produits, 15 au kg, majoritairement des jambonneaux (torchon, gelée, supérieur) ; en:knuckle-of-ham-cooked 9 prix (6 produits, 8 au kg) passe sous le seuil.
- `htp5ma` Curcuma moulu : Curcuma en poudre ; sous-catégorie dédiée, évite en:turmeric (rhizome).
- `hxqhsf` Steak haché (boeuf) : Steaks hachés de bœuf ; en:ground-beef-steaks 297 prix, 128 produits, 280 au kg ; distinct de la viande hachée en vrac (gnbf8z, en:ground-beef-meats) ; plancher 0,25 kg.
- `hyp3th` Cornflakes (sans gluten) : Corn flakes ; aucun tag « sans gluten » dédié : en:corn-flakes (39 prix, 22 produits, kg) sert de proxy ; le maïs est naturellement sans gluten, la certification n'est pas isolée.
- `hz46f4` Chou chinois : Vrac/frais ; 17 prix, 15 magasins, KILOGRAM dominant (12) ; les 5 prix UNIT sont exclus par unité.
- `hzwesd` Lait de riz : Boisson végétale au riz ; en:rice-milks n'existe pas dans l'index, en:rice-based-drinks est le tag réel.
- `i0x1yw` Langue de boeuf (abats) : Langue de bœuf ; en:beef-tongues 14 prix, 9 produits, 13 au kg ; le tag inclut de la langue cuisinée en sauce (en:beef-tongues-in-sauce 9 prix) faute de frais suffisant, la médiane peut majorer le frais ; plancher 0,2 kg.
- `i5h52h` vermicelles de soja : en:soy-vermicelli 3 prix (2 produits) et en:dried-soy-vermicelli 2 prix ; en:rice-vermicelli (41 prix) est du riz, mauvais proxy.
- `i5hlq1` Biscuit Petit Brun : Biscuit sec écrasé pour fonds de tarte et salami au chocolat ; la marque Petit Brun n'existe pas dans OFF, en:dry-biscuits (500 prix, 165 produits) est la sous-catégorie sèche non fourrée.
- `i62a51` Tête d 'ail : Doublon de tgj6gy « Tête d'ail » (CATEGORY en:garlic, déjà curée) ; simple faute de frappe (espace avant l'apostrophe) avec un type divergent (epices vs legumes) ; aucune recette ne l'utilise.
- `i6jlwm` Pomme : Vrac/frais ; tag en:apples ; un prix brut à 29,90 €/kg exclu par plausibilité.
- `i7dbn1` Collier (blanquette) (veau) : Collier de veau cru (blanquette) ; aucun tag de découpe ; en:veal-meat 34 prix, 18 produits au kg, dominé par les paupiettes et le haché de veau, le ris de veau tire la borne haute ; proxy espèce, probablement au-dessus du collier.
- `i7psri` Betterave cuite : Betteraves rouges cuites (sous vide ou vapeur) ; la betterave crue a sa propre ref.
- `i8uddf` Rosette (charcuterie) : Rosette ; en:rosette-dry-sausage 95 prix, 31 produits, 93 au kg, correspondance exacte ; plancher 0,05 kg pour les 70–125 g.
- `ia5a5o` Melasse de grenade : Mélasse de grenade ; OFF ne connaît que les grenades fraîches et les jus de grenade, aucun sirop ni mélasse (en:molasses ne porte qu'une mélasse de canne) ; usage 2 c. à soupe.
- `ibn1yk` Viande hachée (porc) : Porc haché ; aucun tag en:ground-pork ; en:sausage-meat (chair à saucisse, porc haché assaisonné) 16 prix, 10 produits, proxy retenu ; même tag que xpw7ri, refs distinctes ; plancher 0,25 kg.
- `ibtbnq` Tomate : Vrac/frais ; tag en:tomatoes ; 4 prix UNIT exclus.
- `ich6gs` Jambon de dinde (charcuterie) : Jambon de dinde = blanc de dinde cuit en tranches ; en:cooked-turkey-breast-slices 50 prix, 27 produits, 45 au kg ; plus précis que en:poultry-hams (243 prix, 119 produits) qui mêle poulet et rôtis ; formats 120–160 g, plancher 0,1 kg.
- `ig2rla` Poulet rôti (volaille et gibier) : Poulet rôti ; en:cooked-chicken 183 prix, 87 produits, 168 au kg ; exclure nuggets, panés, cordons-bleus, préparations et plats pour ne garder que le poulet rôti ; plancher 0,25 kg.
- `ihweq6` Salade Iceberg : Vrac/frais ; en:iceberg-lettuce ne porte que 4 prix (4 magasins), sous le seuil ; en:lettuces CATEGORY 95 prix, 40 magasins, dont 86 à l'unité, couvre laitues et iceberg.
- `ikdk3g` Eau de fleur d'oranger : Arôme/eau de fleur d'oranger vendu en flacons de 50 ml à 50 cl ; en:orange-flower-water n'existe pas dans l'index, ce tag fr est le seul pertinent.
- `im46yu` Sandre (poisson) : Aucun tag sandre/pike-perch/zander dans l'index ; en:pollocks couvre le colin, autre espèce ; en:fishes est trop large.
- `ip42wi` Côte échine (porc) : Côte échine de porc ; fr:echine-de-porc 14 prix, 13 produits au kg inclut explicitement « côtes de porc échine » ; en:pork-ribs 8 prix et en:pork-loin 6 prix sous le seuil ; plancher 0,25 kg.
- `ipfqx8` Filet d'autruche (volaille et gibier) : Filet d'autruche ; aucun tag de viande : fr:Rillettes d'autruche (3 prix, 3 produits) ne couvre que la rillette préparée ; en:ostrich et en:ostrich-meat absents de l'index, aucune catégorie vrac.
- `ique18` Paprika fumé : Aucun tag fumé dans le dump : en:paprika (doux) sert de proxy, le fumé est probablement sous-estimé.
- `ir893w` Champignons (conserve) : Champignons de Paris en conserve ; en:canned-mushrooms 325 prix, 109 produits, 312 au kg ; boîtes de 225 à 800 g conservées.
- `iu5sb3` Origan frais : Origan frais ; aucune CATEGORY fraîche (en:oregano est séché en sachets de 10–58 g) ; en:potted-oregano (11 prix, 4 produits) ne mesure que des plants en pot de 13–17 g, pas des bottes : aucun prix au kg exploitable. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `iwdje3` Haricots rouges cuits : Haricots rouges cuits en conserve ; 194 prix, 48 produits au kg ; les haricots secs sont une autre ref.
- `ix43bo` Brocoli : Vrac/frais ; en:broccoli 60 prix (47 KILOGRAM, 13 UNIT, 43 magasins) ; kg dominant, conversion pièce→g à prévoir pour l'usage à l'unité.
- `izd01q` Crème fraîche épaisse entière : Crème fraîche épaisse entière 30 % ; en:refrigerated-30-fat-thick-cream 64 prix (16 kg, 48 l) ; kg retenu, recettes majoritairement en masse et pots étiquetés au poids ; 0,1 kg pour les pots de 190 g.
- `j02oky` Galanga séché : Galanga séché ; aucun tag OFF, comme pour equ6wc « Galanga » ; en:ginger est un proxy trop éloigné en prix et en arôme.
- `j18saz` Noix (veau) : Noix de veau ; aucun tag de noix (en:veal-tenderloins 1 prix CATEGORY) : en:veal-meat 34 prix, 18 produits, 31 au kg sert de proxy générique ; dominé par les paupiettes et le ris, écart de découpe absorbé par p10–p90 et un sanity élargi.
- `j1vp47` Salade : Vrac/frais ; en:leaf-salads est à l'unité (40 UNIT vs 7 KILOGRAM) ; bio sous le seuil.
- `j2l8hj` Cébettes : Doublon de j7as8d « Cébette - Ciboule - Cive - Oignon vert » (CATEGORY en:scallions, 15 prix UNIT / 11 magasins).
- `j3mr9h` Grenade : en:pomegranates CATEGORY 17 prix mais répartis 9 à l'unité et 8 au kg, aucun palier n'atteint 10 ; le tag PRODUCT n'a que 3 prix. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `j40pyf` Ras el hanout : Mélange ras el hanout ; petits formats conservés pour une épice.
- `j6m21g` Faux filet (boeuf) : Faux-filet ; en:beef-sirloin-steak 2 prix sous le seuil : en:beef 799 prix, 330 produits sert de proxy ; la famille ground-beef et les plats sont exclus (221 prix, 120 produits restants, médiane proche de 23 €/kg) ; plancher 0,25 kg.
- `j6ngb8` Jambon blanc (charcuterie) : Jambon blanc cuit ; en:white-hams 613 prix, 241 produits, 588 au kg ; formats 70–240 g, plancher 0,1 kg ; en:hams (1015 prix) inclut le jambon cru et les préparations, trop large.
- `j6ze18` Kiwi : Vrac/frais ; en:kiwis CATEGORY 66 prix, 44 magasins ; UNIT dominant (41 contre 25 kg) ; prix à la pièce, adapté aux recettes en unités.
- `j7as8d` Cébette - Ciboule - Cive - Oignon vert : Vrac/frais ; en:scallions est à l'unité (15 prix UNIT, 11 magasins) alors que les recettes emploient aussi kg/gr : conversion botte→g à prévoir.
- `j84olg` Feuille de laurier : en:bay-laurel totalise 11 prix mais seuls 6 sont dérivables au kg (7 produits) ; en:dried-bay-laurel 3 prix, CATEGORY en:bay-laurel 1 magasin. Sous le seuil de 10 prix exploitables. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `j8bbik` Asperge verte : Même constat que l'asperge blanche : CATEGORY en:asparagus 9 prix au kg et 5 à l'unité, aucun palier ≥10 ; en:green-asparagus PRODUCT (46 prix, 20 produits) est dominé par les conserves, pas l'asperge fraîche. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `ja17ja` Huile de coco désodorisée : Doublon de 6bm4lq « huile de coco », dont la note couvre explicitement vierge et désodorisée (même tag en:coconut-oils).
- `je0ign` Oignon Vert : Doublon de j7as8d « Cébette - Ciboule - Cive - Oignon vert » : même ingrédient, déjà tarifé CATEGORY en:scallions (15 prix UNIT, 11 magasins).
- `jf0jf7` Confiture de fraises : Confiture de fraises ; en:strawberry-jams 357 prix, 119 produits au kg ; 0,1 kg pour les pots de 250 à 370 g.
- `jjrwlj` Sauce soja : Sauces soja salées et sucrées ; tamari exclu (ref dédiée).
- `joq11n` Noix de Saint-Jacques (fruits de mer) : Noix de Saint-Jacques ; en:scallop 50 prix, 23 produits, 49 au kg, majoritairement des noix crues ou surgelées ; exclure les coquilles préparées à la crème et les snacks apéritifs (en:dishes-with-scallops, en:snacks) ; plancher 0,2 kg (sachets de 200–300 g).
- `jrqk2q` Chou vert : CATEGORY en:green-cabbage : 9 prix au total, 8 UNIT et 1 KILOGRAM, sous le seuil de 10 ; en:cabbages (37 prix) mélangerait les choux blanc, rouge et vert, déjà curés séparément. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `jrxvb9` Rillettes d'oie (charcuterie) : en:goose-rillettes 5 prix, 3 produits : sous le seuil ; en:poultry-rillettes 88 prix est dominé par le poulet et le canard et sous-estimerait nettement l'oie. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `judtle` Vin Blanc : Vin blanc de cuisson embouteillé ; 56 prix, 42 produits, litre dominant (47) ; recettes en l/ml, formats 75 cl et plus.
- `juv4ip` amandes : Doublon de fuhtcw « Amande » (PRODUCT en:almonds) ; le finding doublons/composites du catalogue propose de garder fuhtcw et de supprimer juv4ip ; type legumes divergent.
- `jyius1` petit pois : pF false : conserve ; en:canned-peas 474 prix, 105 produits, 467 au kg ; les mélanges pois-carottes sont exclus par tag.
- `k1dfh3` Pâté de campagne (charcuterie) : Pâté de campagne ; en:country-style-pates 118 prix, 59 produits, 113 au kg, sous-tag exact de en:pork-pates ; plancher 0,1 kg pour les 180 g.
- `k2rneh` Sirop de sureau : Sirop de sureau ; aucun tag dédié ; fr:Confitures de sureau (1 prix) et la boisson gazeuse à la fleur de sureau (1 prix) sont d'autres produits ; recettes en l/ml.
- `k2uthk` Miso blanc : en:misos : 25 prix bruts mais seulement 3 produits exploitables au kg ; cap 5 → 9 prix conventionnels et 8 bio, sous le seuil ; fr:Pâte miso ne donne que 7 prix après cap. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `k3bg0l` Jus de poire : en:pear-juices 9 prix, 5 produits (6 au litre, 3 unités inconnues), juste sous le seuil ; en:pear-nectars (14 prix) est un nectar sucré, produit distinct. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `k3hbhs` Yaourt d'Amande : Aucun tag de yaourt à l'amande dans l'index ; en:non-dairy-yogurts 380 prix, 99 produits, 370 au kg sert de proxy (même tag que qiji6w « Yaourt Végétal », qui inclut les laits végétaux) ; le yaourt d'amande peut être plus cher, p10–p90 l'absorbe ; plancher 0,1 kg.
- `k6injl` Vinaigre de riz : Vinaigre de riz (blanc ou noir) ; sous-catégorie d'en:vinegars.
- `k6zm70` Crème florette : « Crème florette » = crème fleurette ; fr:cremes-fleurettes 39 prix, 13 produits, 33 au litre ; 0,2 l pour les briques de 20 à 40 cl.
- `k8dala` Pain rassis : Pain rassis ; proxy fr:pains-de-tradition-francaise (58 prix, 22 produits, 55 au kg), pains de tradition et baguettes, même tag que Pain au levain (d66ur8) ; plancher 0,2 kg.
- `kg0mr1` Pain de mie : Pain de mie tranché, complet ou nature ; en:sliced-breads 1 037 prix, 243 produits au kg ; plancher 0,25 kg.
- `khdlkd` Lentilles : Lentilles sèches (vertes, blondes, corail) ; 135 prix, 22 produits au kg ; en:lentils inclurait les lentilles préparées.
- `kjh2pu` cumin, piment, sel, poivre : Mélange de quatre ingrédients distincts saisis sur une seule ligne ; aucun produit OFF ne correspond ; les refs Cumin, Paprika, Sel et Poivre couvrent déjà chaque composant.
- `km927d` Graines de lin : Graines de lin brun/doré ; en:flax-seeds 13 prix, 8 produits ; le tag contient quelques produits dérivés mal étiquetés, p10–p90 les absorbe ; plancher 0,1 kg.
- `kmq1zb` Beurre doux : Beurre laitier ; exclure les beurres de fruits secs.
- `kmwg8w` Foie (abats) : Foie sans espèce ; aucun tag générique (en:livers absent), seulement des foies par espèce : en:pork-liver 10 prix mais 8 produits (juste au seuil, trop fragile), en:chicken-liver 20 prix (19 produits) et fr:foie-de-poulet-cru 13 prix supposent une volaille non précisée ; en:offals 113 prix mélange tripes, rognons, cœurs et langues, trop hétérogène.
- `kndzid` Pruneau : Fruit sec ; en:dried-prunes 76 prix, 56 produits au kg ; plancher 0,1 kg pour les sachets de 200 g.
- `kp0srn` corn flakes : Corn flakes nature ; 39 prix, 22 produits au kg ; en:plain-corn-flakes (7 prix) est sous le seuil et les pétales sucrés ont leur propre tag.
- `kpwakb` huile de chanvre : en:hemp-oils 2 prix (2 produits) ; sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `krizq0` Pandan (extrait de) : Extrait de pandan ; aucun tag OFF (recherches pandan / pandanus vides) ; usage 1 c. à soupe.
- `ks3ocl` Beurre de cacahuètes (salé) : Beurre de cacahuète crunchy et smooth ; le « salé » n'est pas un tag OFF ; pots de 300–500 g.
- `kt0wyw` Estragon : Estragon frais (2 bottes en recette) ; en:tarragon CATEGORY n'a qu'un prix pour un magasin ; le tag PRODUCT (28 prix, 11 produits) est du séché en sachets de 4 à 15 g, qui surestime fortement la botte fraîche. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `ktlybm` Eau de rose : Eau de rose ; en:rose-waters ne porte qu'un seul prix, sous le seuil ; aucun autre tag spécifique.
- `kzomvp` Sambal oelek : en:sambal-oelek 2 prix (1 produit) et en:sambal 2 prix (le même produit) ; aucun repli spécifique au piment indonésien. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `l0yikk` Laitue romaine : Vrac/frais ; en:romaine-lettuce n'a qu'un magasin ; en:lettuces CATEGORY 95 prix, 40 magasins, 86 à l'unité ; recettes à la pièce, conversion pièce→g à prévoir.
- `l1e82o` Pavot : Graines de pavot ; le tag OFF est en:papaver-seeds (17 prix, 10 produits, 16 au kg) ; pas de plancher pour les sachets de 46–250 g.
- `l33ljf` Nectar d'abricot : Nectar d'abricot ; en:apricot-nectars 20 prix, 17 produits, 16 au litre (4 unités inconnues) ; plancher 0,25 l.
- `l3esgp` Cumin (graines) : Cumin en graines ; 20 prix, 6 produits. Le cumin moulu a sa propre ref (dc8855).
- `l3fs10` Poireau : Vrac/frais ; tag en:leeks ; 2 prix UNIT exclus.
- `l5p1a5` Concombre : Vrac/frais ; unité dominante (85 prix UNIT contre 12 au kg) ; recettes souvent au kg : conversion pièce→g à prévoir.
- `l5w2jl` Muscovado (sucre de canne complet) : Sucre de canne complet muscovado ; 15 prix, 3 produits au kg ; en:cane-sugars couvre les autres sucres de canne, dont la ref sucre blond.
- `l5wy0o` épaule (veau) : Épaule de veau crue ; aucun tag de découpe ; en:veal-meat 34 prix, 18 produits au kg (paupiettes, haché, ris) sert de proxy espèce ; le ris de veau est plafonné par sanity.
- `l8clfd` creme : Libellé générique « creme », recette en litre : en:uht-creams (365 prix, 116 produits, litre dominant) pour la crème liquide ; crèmes légères exclues ; plancher 0,2 l pour les briques de 20 cl. La crème épaisse a sa propre ref (izd01q).
- `l9h5zr` Rôti (veau) : Aucun tag rôti de veau ; en:veal-meat 34 prix, 18 produits sert de proxy espèce ; sanity élargi ; plancher 0,25 kg.
- `laq4wn` Cheddar : Cheddar bloc, tranches ou râpé ; en:cheddar-cheese 98 prix, 45 produits, 93 au kg ; quelques fromages fondus burger mal taggés, p10–p90 l'absorbe ; bio quasi absent (1 prix) ; plancher 0,1 kg.
- `ldfjmr` Jus de fruits : Jus de fruits générique = assemblage multifruits ; en:multifruit-juices 390 prix, 186 produits, 369 au litre, plus spécifique qu'en:fruit-juices (1833 prix) qui recouvre tous les jus déjà curés séparément (pomme, raisin, tomate…).
- `lgcsqd` Huïtre (fruits de mer) : Huître ; aucun tag du coquillage : en:oyster-sauces (29 prix) est la sauce d'huître et en:oyster-mushrooms les pleurotes ; en:oysters absent, aucune catégorie vrac/frais dans l'index.
- `lhdqvi` Farine de châtaigne : en:chestnut-flours 9 prix (5 produits, 9 au kg) ; juste sous le seuil de 10 ; à surveiller au prochain snapshot. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `lire4e` Seiche (poisson) : Seiche ; en:cuttlefish n'a que 6 prix (3 produits, 5 au kg), sous le seuil de 10 ; en:squid (28 prix) ne contient que calamars et encornets, proxy d'espèce écarté. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `ljin96` garam  massala : Doublon de 1akmaa « Garam Masala » (double espace et casse près) ; le tag en:garam-masalas ne porte que 4 prix sur 1 produit, aucun des deux n'est tarifable.
- `ljzb7j` Eau : Eau du robinet par défaut, coût négligeable : en:waters est dominé par les eaux minérales en bouteille (Badoit, Salvetat), proxy trompeur pour une recette.
- `lk4tk0` Crème Chantilly : Crème chantilly sucrée ; fr:cremes-chantilly 19 prix, 3 produits, 19 au kg ; couverture fragile (3 produits, un dessert lacté au café mal taggé) ; le tag parent en:whipped-creams est déjà porté par n3rggt (crème fouettée) ; plancher 0,1 kg.
- `lkwgh4` Merlu (poisson) : Merlu ; en:hake-fillet 23 prix, 12 produits, 19 au kg ; quelques filets panés ou « façon fish & chips » dans le tag, p10–p90 les absorbe ; en:hake (25 prix) inclut des plats préparés (nems) et des recettes, moins propre ; plancher 0,2 kg.
- `lm7zqh` Glucose : Glucose (sirop) ; fr:Sirops de glucose n'a que 4 prix (3 produits), sous le seuil ; en:syrups est trop large (sirops parfumés, érable, agave). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `lmav2h` Foie gras (charcuterie) : Foie gras de canard ; en:foies-gras 267 prix, 173 produits, 250 au kg (bloc, entier, cru) ; exclure les faux gras végétaux (20 produits co-taggés en:plant-based-foods, en:foie-gras-substitutes) ; formats 150–450 g, plancher 0,1 kg.
- `lny16c` sucre blanc : Sucre blanc granulé ; exclure glace, vanillé et roux.
- `lu4rod` Langue de veau (abats) : Langue de veau ; aucun tag de veau : en:tongues 16 prix, 11 produits, 15 au kg sert de proxy, majoritairement de la langue de bœuf fraîche (bovin proche, co-tags en:beef-tongues) avec un peu de porc ; en:veal-meat ne porte pas la langue ; plancher 0,2 kg.
- `ludsgj` Clémentine : Vrac/frais ; en:clementines CATEGORY 73 prix, 39 magasins, 71 au kg (2 UNIT exclus).
- `lw52ml` essence amandes amères : Extrait concentré d'amande amère ; aucun tag OFF (en:almond-extracts absent) ; en:vanilla-extract ne convient pas ; usage 1 c. à café (5 ml), quantité négligeable.
- `lwj6za` Escalope de poulet (volaille et gibier) : Escalope = filet de poulet sans peau (CIQUAL 36017) ; en:chicken-breasts 41 prix, 27 produits au kg ; pas de tag escalope distinct.
- `lz3awd` Pesto Rosso végan : Pesto rosso ; en:red-pestos 202 prix, 47 produits, 199 au kg ; « végan » n'est pas un tag OFF, le tag inclut les pestos au fromage, p10–p90 l'absorbe ; plancher 0,1 kg pour les pots de 140–200 g.
- `m1hioo` Fraise des bois : Aucun tag fraise des bois ; en:strawberries ne convient pas, c'est un produit distinct dont le prix au kg est plusieurs fois supérieur.
- `m2z4tw` Prune : Vrac/frais ; en:plums CATEGORY 30 prix, 20 magasins, 100 % KILOGRAM. Le tag PRODUCT en:plums (18 prix) est dominé par les pruneaux et les confitures : écarté.
- `m42cma` Pâte à pain : Pâte à pain crue ; aucun tag OFF de pâte à pain ; en:raw-doughs (129 prix) est dominé par la pâte à pizza, la pâte feuilletée et la pâte brisée, pas le pain.
- `m5dxyo` Feta : Feta AOP/brebis, emballée ; exclure les substituts végétaux. Formats 150–200 g : plancher abaissé à 0,1 kg.
- `m5zboz` moutarde graine : en:mustard-seeds n'a que 4 prix (1 produit) ; en:mustards est la moutarde préparée, pas la graine. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `m62ark` Biche (volaille et gibier) : en:venison 1 prix, en:deer-fresh-meat 1, en:roe-deer-meat 1, en:game 6 prix (2 produits, dont terrines) : tous sous le seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `m6gmgq` Citron confit : Pas de tag pour le citron confit au sel (beldi) : fr:Citrons en saumure et fr:Citrons marinés n'ont qu'un prix chacun, fr:Purée de citrons confits 6 prix ; en:candied-fruits (45 prix) est du citron confit au sucre, autre produit.
- `m8rseq` Algue wakamé séchée : Wakamé séché ; en:wakame-seaweeds 3 prix (2 produits) et en:dried-wakame-seaweeds 2 (1 produit) ; en:dried-seaweeds 17 prix mélange nori, kombu et wakamé, écarté comme pour cd0g12 et rtj08p. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `mck2wl` Concentré de tomate : Double concentré de tomate ; tubes de 70 g conservés.
- `mckmta` Haricots verts : Vrac/frais ; en:green-beans CATEGORY 26 prix, 19 magasins, 24 au kg ; 16 prix conventionnels seulement (bio sous le seuil) ; conserves et surgelés sont dans le tag PRODUCT.
- `mdoij4` Mangue : Vrac/frais ; en:mangoes CATEGORY 48 prix, 33 magasins, dominé par l'unité (42 UNIT vs 6 KILOGRAM) ; recettes moitié kg, moitié pièce : conversion pièce→g à prévoir.
- `mesg7t` Nouilles de riz : Vermicelles/nouilles de riz sèches ; en:rice-vermicelli est plus propre que en:dried-rice-noodles (qui inclut des kits bo bun) ; plancher 0,1 kg pour les paquets de 200 g.
- `mfjyx5` Saint-Paulin : en:saint-paulin-cheese n'a que 3 prix (2 produits) ; en:soft-cheeses-with-washed-rind ne cible pas spécifiquement le Saint-Paulin (aucun exemple dans l'échantillon) et en:uncooked-pressed-cheeses est trop large (Gouda, Edam, Cantal, raclette) — aucun proxy fiable. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `mhsals` Fenouil : Vrac/frais ; en:fennel-bulbs 43 prix, 37 magasins, 41 au kg ; recettes au kg, conversion pièce→g à prévoir (2 prix UNIT exclus).
- `mkttuh` Tapioca perlée : en:tapioca trop maigre (10 prix dont 7 au kg) ; en:starches contient les « Perles du Japon » et couvre fécule/tapioca (48 prix kg, 24 produits) — même proxy que la ref Farine de tapioca.
- `ml02ss` Ris (abats) : en:calf-sweetbread 1 prix, 1 produit (ris de veau, 250 g) ; sous le seuil ; aucun autre tag ris.
- `mltl42` Semoule fine (blé) : Semoule fine de blé dur ; en:durum-wheat-semolinas (520 prix, 142 produits) ; exclure la semoule pour couscous (grains moyens), qui a son propre tag.
- `mlukbi` Chou blanc : Vrac/frais ; en:white-cabbage est à l'unité (15 prix UNIT, 20 magasins) alors que les recettes sont au kg : conversion pièce→g à prévoir ; KILOGRAM sous le seuil (8 prix).
- `mmvfvp` purée de noix de cajou : Purée de noix de cajou (beurre de cajou) ; en:cashew-butters 18 prix, 9 produits ; plancher 0,1 kg pour les pots de 250–350 g.
- `mo4efz` Sésame : Sésame en graines (blanc/blond majoritaire) ; même tag que Graines de sésame blanc (z9plfy), refs distinctes du catalogue ; gomasio (condiment salé) et barres de sésame exclus.
- `mr7sd5` Figues Sèches : Figues séchées ; en:dried-figs 15 prix, 14 produits ; plancher 0,1 kg.
- `msyocm` Muscade : Noix entière et moulue ; p10–p90 couvre les deux formes ; pas de minQuantity (épice).
- `mt0iyq` Gigot (agneau) : Gigot d'agneau ; en:lamb-leg 12 prix, 12 produits au kg (gigots entiers, avec os, en tranches, surgelés) ; plus spécifique que en:lamb-meat (17 prix) qui sert déjà à Agneau (mz93p4) et Côte (sip7kr) ; ce tag ne contient pas les merguez.
- `mt22ff` Ciboulette : en:chives (56 prix kg) est dominé par des sachets séchés ou lyophilisés, qui surestiment l'herbe fraîche ; CATEGORY en:chives sous le seuil (4 prix UNIT). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `mv18mg` Bacon (charcuterie) : en:bacon 106 prix, 33 produits, 105 au kg ; plancher 0,1 kg pour les barquettes de 100 à 150 g.
- `mwavdx` piment rouge frais : Piment rouge frais ; en:chili-peppers CATEGORY n'a que 9 prix KILOGRAM (8 magasins), sous le seuil de 10 ; le tag PRODUCT est dominé par les poudres, harissa et sauces ; recettes à l'unité. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `mwrts8` Mandarine : Vrac/frais ; en:mandarins CATEGORY 40 prix, 22 magasins, 37 au kg ; clémentines et mandarines mêlées ; 3 prix à l'unité exclus.
- `mxub21` Beurre demi-sel : Beurre demi-sel laitier ; plancher 0,1 kg pour les plaquettes de 125 g.
- `mz93p4` Agneau : Viande d'agneau (gigot, épaule) ; 17 prix, 17 produits au kg ; exclure les merguez mis-taggées, qui ne sont pas des morceaux d'agneau.
- `n1vs7d` Pêche : Vrac/frais ; pêche fraîche au kg ; en:peaches PRODUCT est surtout de la conserve.
- `n2l0fi` Pâte feuilletée végane sans gluten : Doublon de 40wkon (Pate feuilleté sans gluten et vegan), non tarifable : OFF n'a aucun tag sans gluten de pâte feuilletée, et en:puff-pastry-sheets est déjà porté par la ref Pate feuilletée (h1levi).
- `n3rggt` creme fouettee : Crème fouettée ; en:whipped-creams 90 prix, 20 produits, 81 au kg ; le tag mêle crème fouettée nature et quelques crèmes sucrées ou aromatisées, p10–p90 l'absorbe ; 0,1 kg pour les pots de 250 g.
- `n5xlof` Rôti Orloff (veau) : Plat cuisiné (rôti de veau, béchamel, fromage) ; aucun tag produit pertinent, en:veal-meat ne couvre que la viande seule.
- `n818be` vanille extrait concentré : Extrait/arôme de vanille liquide ; plancher 0,02 l pour les flacons de 20 ml. Quelques sirops de vanille dans le tag, écartés par le plancher de plausibilité.
- `n85gmi` sucre de canne (blond) : Sucre de canne blond à complet ; inclut cassonade et roux.
- `n8iflg` Pastèque : Vrac/frais ; en:watermelons 23 prix dont 11 KILOGRAM, 18 magasins (bio 8) ; recettes au kg, unité kg retenue (12 prix UNIT écartés).
- `n8zdhc` Courge Butternut : Vrac/frais ; en:butternut-squashes (pluriel) 25 prix, 20 magasins, 18 au kg (7 UNIT exclus).
- `n99nt2` Raisin : Vrac/frais ; en:grapes CATEGORY 52 prix, 35 magasins, 51 au kg ; le raisin sec a sa propre ref (9yf54l, en:raisins).
- `ndu75n` Patates douces : Vrac/frais ; patate douce au kg (61 prix KILOGRAM).
- `nev77b` Orange confite : Fruits confits ; en:candied-fruits 45 prix, 23 produits, 39 au kg ; les tags spécifiques (candied-orange-zest, candied-peel) n'ont que 8 prix et 2 produits ; écorces de 100 g conservées.
- `nf05n7` Coriandre en poudre : Coriandre moulue : en:ground-coriander-leaves est le bon tag malgré son nom OFF trompeur (échantillons « Coriandre moulue », « Coriandre poudre ») ; en:coriander-seeds (22 prix) = graines entières. Pas de minQuantity (épice).
- `ngl32x` Cabillaud (poisson) : en:cods 150 prix, 66 produits, 140 au kg ; même tag que la morue (d73rvh), le cabillaud frais domine ; le tag mêle morue salée et brandade, p10-p90 l'absorbe.
- `niic2i` Crevette (fruits de mer) : Crevette ; en:shrimps 193 prix, 128 produits au kg (crues, cuites, surgelées, décortiquées) ; les beignets et plats préparés portent leurs propres tags et ne sont pas comptés ici ; plancher 0,2 kg.
- `nj4357` Rôti cuit (porc) : Rôti de porc cuit en tranches ; en:cooked-pork-roast-slices 39 prix, 21 produits, 38 au kg, correspondance exacte ; plancher 0,05 kg pour les barquettes de 90–180 g.
- `njgchn` Sucre complet : Sucre complet de canne ; fr:sucres-complets 12 prix mais 3 produits tous bio (aucun conventionnel), repli sur en:brown-sugars (88 prix, 31 produits, 86 au kg, ex. sucre complet de canne).
- `nl2s2n` Chou rouge : Vrac/frais ; en:red-cabbage est à l'unité (23 prix UNIT, 26 magasins) alors que les recettes sont au kg : conversion pièce→g à prévoir ; KILOGRAM sous le seuil (6 prix).
- `nlcs1b` Entrecôte (boeuf) : Entrecôte ; les tags de découpe sont trop maigres (en:beef-rib-steak 1 prix) : en:beef 799 prix, 330 produits sert de proxy ; le tag est dominé par le steak haché, la famille ground-beef et les plats sont exclus (221 prix, 120 produits restants, médiane proche de 23 €/kg) ; plancher 0,25 kg.
- `nml8fs` Chou-fleur : Vrac/frais ; en:cauliflowers CATEGORY 58 prix, 41 magasins, UNIT dominant (52) ; recettes au kg : conversion pièce→g à prévoir ; KILOGRAM sous le seuil (6).
- `nnkg8f` Aneth aromatique : Aneth séché/conditionné au kg ; CATEGORY en:dill n'a qu'un magasin repéré, donc PRODUCT. Recettes en bottes : conversion pièce→g à prévoir.
- `np0cbk` Jambon cru (charcuterie) : Jambon cru/sec générique ; en:cured-hams 246 prix, 134 produits, 221 au kg ; exclure en:bayonne-ham (20 prix, 11 produits, tous co-taggés) car la ref Jambon de Bayonne (h32yhh) existe ; tranches 80–200 g, plancher 0,1 kg.
- `ntv7i3` Noix de coco : Noix de coco fraîche à la pièce ; en:coconuts CATEGORY 15 prix, 15 magasins, 14 UNIT ; la noix de coco râpée a sa propre ref (coa5dh, en:grated-coconut).
- `nvzduo` Crème liquide : Crème liquide UHT ; même tag que 6tnb6h (crème liquide entière), crèmes légères exclues ; 312 prix au litre ; plancher 0,2 l.
- `nxdt78` Piment (autre) : « Piment (autre) » est une ref fourre-tout sans produit identifiable ; en:chili-peppers (197 prix) mélange poudres, piments frais, harissa et sauces ; les formes précises ont déjà leurs refs (poudre fmc1dm, paprika 0p7ynz, flocons 5k7zz4).
- `nxk1ar` Farine de millet : en:millet-flours 2 prix pour 1 produit ; en:millet ne couvre que le grain (8 prix) ; sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `nz839c` Gingembre bio : Vrac/frais ; KILOGRAM dominant (57 prix, 45 magasins). Le bio est porté par les labels de qualité, pas par le tag.
- `nz97kr` boudoir : Boudoirs / biscuits à la cuillère ; en:sponge-fingers-biscuit 50 prix, 25 produits au kg ; plancher 0,05 kg pour les paquets de 100–120 g.
- `o142ng` tomate concassée : Pulpe de tomates concassée ; en:tomato-pulps 109 prix, 38 produits au kg ; quelques tomates pelées entières dans le tag, p10–p90 les absorbe ; plancher 0,2 kg pour les boîtes de 240–400 g.
- `o2eixm` Côte (veau) : Côte de veau crue ; aucun tag de découpe ; en:veal-meat 34 prix, 18 produits au kg (paupiettes, haché, ris) sert de proxy espèce ; borne haute plafonnée.
- `o483rs` Hareng (poisson) : Hareng ; en:herring 50 prix (31 produits, 49 au kg) mais essentiellement des filets fumés ou marinés (en:smoked-herrings 23 produits co-taggés) ; aucun hareng frais taggé : le prix du fumé majore nettement le frais, proxy écarté. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `o5vfrd` Semoule couscous sans gluten : Aucun tag OFF de couscous ou semoule sans gluten ; en:gluten-free-flours n'a qu'1 prix et couvre la farine, pas la semoule ; les tags couscous (en:durum-wheat-semolinas-for-couscous) sont au blé dur et fausseraient le prix.
- `o627mw` Farine de pois chiche : Le tag spécifique en:chickpea-flours n'a que 9 prix (< seuil) ; en:legume-flours (12 prix, pois chiche majoritaire) est retenu, avec farines de lentille/lupin résiduelles.
- `o6snoi` Pot au feu (boeuf) : Morceau à pot-au-feu ; en:beef-stew-meat 3 prix, 3 produits (dont « Collier de bœuf à pot-au-feu ») ; en:beef-stews 56 prix est du pot-au-feu préparé ; en:beef générique dominé par le haché, proxy trop bas. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `o78frv` Oeuf d'autruche : Œuf d'autruche ; aucun tag OFF (en:chicken-eggs ne couvre que l'œuf de poule, aucune catégorie autruche) ; usage anecdotique (1 œuf, ~1,5 kg).
- `oa85mx` Courge : Vrac/frais ; en:pumpkins 44 prix (36 KILOGRAM, 8 UNIT, 21 magasins) ; couvre potiron, potimarron et butternut, le nom ne précisant pas la variété.
- `oafcb5` Algue Kombu : Doublon de la ref cd0g12 « Algue kombu séchée » : même ingrédient, mêmes recettes (ramen, soupe miso) ; le kombu n'a de toute façon aucun tag spécifique.
- `ob3net` Reblochon : Reblochon de Savoie, lait cru ou pasteurisé ; en:reblochon 42 prix, 21 produits, 39 au kg ; plancher 0,1 kg pour les portions de 230 à 450 g.
- `obd7fb` graine de nigelle : fr:Nigelles 2 prix (1 produit) ; en:whole-cumin-seeds (20 prix) est du cumin malgré un exemple nigelle ; sous le seuil.
- `oe4cqe` Bifteck (boeuf) : en:grilled-beef-steaks 4 prix (2 produits) ; en:beef-steaks 301 prix mais 128 des 130 produits sont des steaks hachés, proxy trop bas pour un bifteck, comme pour le bourguignon (70v04n). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `og3g25` Citronelle : Doublon de t2e14k « Citronnelle (bâton) », non tarifée : en:lemon-grass n'a que 9 prix dérivables au kg (< 10), dominés par la citronnelle moulue ou séchée.
- `ogtomg` Lentilles vertes : Lentilles vertes sèches ; en:dried-green-lentils (71 prix kg, 14 produits) ; en:green-lentils mélange les lentilles préparées ; plancher 0,25 kg.
- `omf24t` Boulgour : Boulgour de blé dur ; en:bulgur (72 prix kg, 27 produits) ; plancher 0,25 kg.
- `on84nb` Melon : Vrac/frais ; en:melons CATEGORY 24 prix dont 17 UNIT, 17 magasins (bio 2, ligne bio probablement absente) ; recettes en pièce (2) et kg (1) : conversion pièce→g à prévoir.
- `onfvly` Fromage à raclette : Fromage à raclette emballé ; en:raclette 238 prix, 83 produits, 221 au kg ; plancher 0,2 kg pour les paquets de 200 à 400 g.
- `opblzb` Riz basmati : Riz basmati.
- `oskdzx` Gingembre confit : Gingembre confit ; en:crystallized-ginger 12 prix, 9 produits ; plancher 0,05 kg pour les paquets de 125 g.
- `ovewgk` Flocons d'avoine : Flocons d'avoine ; en:rolled-oats (111 prix kg, 50 produits) ; plancher 0,25 kg.
- `owsv5m` échalote : Vrac/frais ; en:shallots est dominé par le KILOGRAM (49 prix, 38 magasins) ; recettes parfois à l'unité : conversion pièce→g à prévoir.
- `oxiae3` Sriracha : en:sriracha-sauces 43 prix, 19 produits, 33 au litre ; bio minoritaire (3 prix).
- `oyfglz` Genévrier : Baies de genièvre ; en:juniper-berries 10 prix bruts mais 8 au kg (4 produits) : sous le seuil après filtre d'unité, même situation que f7dxsh. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `oygozr` Farine de riz : Farine de riz blanche, complète ou demi-complète.
- `oyjc63` Nouilles de riz Phö : Nouilles de riz plates pour phö ; en:rice-vermicelli 41 prix, 24 produits, 34 au kg, exemples « Vermicelles de riz pho » ; même tag que Nouilles de riz (mesg7t) et Vermicelle de Riz (3tifny), refs distinctes.
- `p1kujv` Persil sec : Persil séché/lyophilisé ; en:parsley PRODUCT 65 prix, 27 produits, 60 au kg, dominé par les sachets de 3 à 30 g ; le tag CATEGORY (16 prix UNIT) est la botte fraîche de hgfa4e ; pas de plancher (épice).
- `p1unld` Rillettes de thon : Rillettes de thon ; en:tuna-rillettes 184 prix, 58 produits, 176 au kg ; plancher 0,05 kg pour les 115–125 g.
- `p200bb` Cornichons : Doublon de 77kyi3 « Cornichon » (en:pickled-gherkins, 223 prix, 104 produits) : simple variante plurielle du catalogue.
- `p4tg0v` Farine de soja : Aucun tag farine de soja dans l'index (en:soy-flours et en:soya-flours absents) ; en:soy-beans couvre la graine.
- `p54w0z` graines de citrouille : Graines de courge/citrouille décortiquées ; en:pumpkin-seeds 28 prix, 18 produits, 25 au kg ; 23 prix bio sur 28, la ligne conventionnelle peut rester sous le seuil ; plancher 0,1 kg pour les sachets de 200 à 250 g.
- `pbo6jk` Mirabelle : Proxy : fr:mirabelles-fraiches n'a que 2 prix ; en:plums CATEGORY 30 prix, 20 magasins, 30 au kg — même fruit, variété proche.
- `pbydyr` Chunks (protéine de soja) : Protéines de soja texturées (gros morceaux) ; 10/14 prix bio : ligne conventionnelle probablement absente ; couverture juste.
- `pdrpau` Cacahuètes grilléées : Cacahuètes grillées ; en:roasted-peanuts 284 prix, 83 produits ; le tag inclut les salées, p10–p90 absorbe l'écart ; plancher 0,1 kg.
- `pgb7lh` Limande (poisson) : Limande ; en:common-dab 9 prix (6 produits, 8 au kg) et fr:limande-du-nord 6 prix (5 produits) : sous le seuil de 10 ; en:tonguesole 2 prix est une boisson mal taggée. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `phv1to` Sucre glace : Sucre glace ; 24 prix sur 9 produits.
- `pi7nqu` Catalonia : Catalonia (chicorée italienne) : aucun tag OFF dédié ; en:chicory PRODUCT n'a que 2 prix (endives) et en:leaf-salads CATEGORY est une catégorie de salades, pas cette variété ; la nutrition utilise CIQUAL 20163 « Chicorée verte, crue » en approximation.
- `pny4sg` Coeur (abats) : Aucun tag OFF pour le cœur ; en:offals (113 prix) mélange foies, langues, boudins et tripes, trop hétérogène ; espèce non précisée au catalogue (bœuf par défaut CIQUAL).
- `ppk4ed` Bigorneaux (fruits de mer) : Aucun tag bigorneau/whelk/periwinkle ; en:snails (46 prix) désigne les escargots de Bourgogne, pas les fruits de mer.
- `pr1fiu` Parmesan : Parmesan au sens Parmigiano Reggiano AOP ; en:grated-cheese est dominé par l'emmental et en:italian-cheeses est trop large ; copeaux et râpé inclus ; plancher 0,05 kg pour les sachets de 60 g.
- `pss0bn` chicorée soluble : Chicorée soluble nature ; en:instant-chicory 78 prix, 38 produits au kg ; les mélanges chicorée-café sont exclus ; plancher 0,1 kg pour les boîtes de 100 g.
- `psu3gg` Chapelure : Chapelure fine et panko ; 40 prix, 22 produits au kg ; formats 150 g conservés.
- `pvc3gi` lait (chèvres) : en:goat-milks 44 prix, 8 produits, litre dominant (31 vs 13 kg) ; les 13 prix au kg sont écartés par l'unité.
- `pvia1r` Gruyère : Gruyère ; en:french-gruyeres 9 prix (4 produits) et en:gruyere-cheeses 8, sous le seuil ; en:cheeses serait trop large. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `pxtrie` Jus de fraise : en:strawberry-juice 6 prix pour 2 produits au litre, en:strawberry-nectars 9 prix pour 7 produits : aucun n'atteint 10 ; pas de proxy jus de fruits générique. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `q28bck` Oignon en poudre : Oignon semoule/poudre déshydraté ; en:onion-powders 16 prix, 5 produits (le singulier en:onion-powder n'a que 3 prix) ; pas de plancher (sachets de 9–40 g).
- `q33x0k` Confiture de chataigne (sans sucre) : Crème/confiture de châtaigne ; OFF ne distingue pas la version sans sucre ; en:chestnut-spreads (254 prix, 82 produits) couvre les crèmes de marrons.
- `q3efpw` Salami (charcuterie) : Salami ; en:salami 40 prix, 25 produits, 35 au kg ; exclure le salami de dinde et les substituts végétaux ; plancher 0,05 kg pour les 70–200 g.
- `q44d8f` Palourde (fruits de mer) : Palourde ; aucun tag palourde/clams dans l'index ; en:shellfish 6 prix est un fourre-tout (cassoulet, bourguignon, noix Saint-Jacques) inexploitable ; aucun prix vrac.
- `q6h1hp` Cuisse de dinde (volaille et gibier) : Cuisse de dinde ; en:turkey-thighs 10 prix, 10 produits au kg, pile au seuil ; les escalopes ont un tag distinct (en:turkey-cutlets, 8 prix sous le seuil) ; plancher 0,25 kg.
- `q6t705` Ricotta : Ricotta emballée ; 43 prix, 17 produits, kg dominant (41) ; formats 250 g conservés, recettes en kg.
- `q7adw3` Pistache émmondée : Pistaches décortiquées ; en:pistachio-kernels 57 prix, 17 produits au kg ; plancher 0,04 kg pour les sachets de 45–50 g.
- `q890ia` Côtelette (agneau) : Côtelette d'agneau ; en:lamb-cutlet 2 prix sous le seuil : en:lamb-meat 17 prix, 17 produits sert de proxy (dominé par le gigot) ; merguez exclues ; la côtelette est probablement au-dessus de la médiane du tag.
- `q936bv` Levure boulangère : Levure boulangère sèche ; en:baker-s-yeast 66 prix, 28 produits ; le tag mêle quelques levures fraîches, la ref fraîche (7qqcwc) reste non tarifée ; pas de plancher (sachets de 5 g).
- `qagkr3` Céleri : Terme générique : le catalogue porte déjà Céleri branche (78fo97, CATEGORY en:celery-stalk, déjà curée) et Céleri rave (2145vg) ; aucun usage recette ne permet de trancher, pas de donnée propre.
- `qemlqs` Vinaigre balsamique : Vinaigres balsamiques, Modène et condiments blancs ; p10–p90.
- `qf36yq` Sept épices libanais : Mélange libanais de sept épices ; aucun tag dédié (seven / libanais vides) ; en:spice-mix (61 prix) mélange tous les mélanges et ne permet pas d'isoler la recette ; les composants (cannelle, muscade, girofle, cumin, coriandre…) sont déjà tarifés séparément.
- `qf8h6r` Dorade (poisson) : en:breams n'a qu'1 prix CATEGORY (1 magasin) et aucun tag PRODUCT ; aucune base au-dessus du seuil pour la dorade.
- `qgsomm` Truite (poisson) : Truite ; en:trouts 91 prix dont 48 co-taggés en:smoked-trouts, en:farmed-trouts 19 dont 11 fumés ; la truite fraîche n'est pas isolable au-dessus du seuil. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `qiji6w` Yaourt Végétal : Yaourt végétal générique ; en:non-dairy-yogurts 380 prix, 99 produits, 370 au kg, inclut les yaourts au soja (ref dédiée hlbwfd) et les autres laits végétaux.
- `qikzlk` Gouda : Gouda générique (bloc, dés, tranches) ; en:gouda 52 prix, 26 produits, 49 au kg ; même tag que aspkm2 « Gouda en tranche », refs distinctes assumées ; plancher 0,1 kg.
- `qqc6u0` Pistaches : Pistaches (en coque ou décortiquées) ; en:pistachios 151 prix, 59 produits, 140 au kg, majoritairement grillées/salées, p10–p90 l'absorbe ; les décortiquées ont leur tag (en:pistachio-kernels, ref q7adw3) ; plancher 0,05 kg.
- `qr0xwp` Sole (poisson) : Aucun tag OFF pour la sole ; les correspondances sur « sole » sont des mots français sans rapport (pommes rissolees, veloutés) ; en:fishes est trop large (thon en conserve et plats préparés).
- `qr5k9j` Magret de canard fumé (charcuterie) : Magret de canard fumé ; en:duck-breasts 11 prix mais seulement 7 au kg (4 produits sans quantité), en:smoked-duck-breasts 4 prix et 2 au kg : sous le seuil exploitable ; en:duck-confit et en:duck-terrines sont d'autres préparations. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `qzrsoa` Graines de courge : Doublon de p54w0z « graines de citrouille » (même CIQUAL 15064, citrouille = courge) ; même tag en:pumpkin-seeds.
- `r6792n` Cacao : Cacao en poudre pour pâtisserie ; exclure les poudres chocolatées sucrées (Nesquik, Banania).
- `r6q0pt` Jus de pomme : Jus de pomme ; en:apple-juices 284 prix, 157 produits, 261 au litre ; 0,25 l.
- `r7zz4s` Fêves : en:broad-beans PRODUCT 9 prix (6 produits, 7 au kg) et CATEGORY 3 prix (3 magasins) ; sous le seuil dans les deux régimes. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `rcbo9g` Lieu (poisson) : Lieu (colin) ; en:pollocks 87 prix, 34 produits, 83 au kg (filets et dos de colin, surtout surgelés) ; c'est le tag le plus couvert pour le lieu/colin ; en:saithe (lieu noir) 5 prix et 2 au kg, sous le seuil ; en:pollock-fillets (47 prix) en est un sous-ensemble.
- `rdw6xn` Jus de citron vert : Jus de citron vert embouteillé ; 22 prix, 11 produits au litre ; en:squeezed-lime-juices (10 prix) en est un sous-ensemble.
- `rfa985` huile de noix : en:walnut-oils 52 prix, 26 produits, 49 au litre ; 1 prix au kg écarté ; flacons de 25 cl conservés par le plancher 0,25 l par défaut.
- `rgt7s4` Poivre noir moulu : Poivre noir moulu ; forme moulue spécifique, distincte de la ref poivre (2pps90).
- `rjm0v6` jus de goyage : Jus de goyave (coquille « goyage ») ; aucun tag de jus de goyave dans l'index ; en:guava-nectars 20 prix, 13 produits, 19 au litre — nectar (sucre ajouté), proxy retenu ; plancher 0,25 l.
- `rk54ar` Clou de girofle : Clous de girofle entiers ; en:cloves 57 prix, 14 produits, 51 au kg ; même tag que yynfo5 (girofle moulu), refs distinctes ; pas de plancher (épice).
- `rl1e9p` Poivron (vert) : Vrac/frais ; en:green-sweet-peppers est à 100 % KILOGRAM (32 prix, 27 magasins) ; en:mixed-bell-peppers couvre le poivron générique (ref 0lpad0).
- `rmgr7l` Poudre d'amandes : Amandes en poudre ; sous-catégorie dédiée, plus pure qu'en:almonds.
- `rn44lx` Cranberries séchées : Cranberries séchées ; en:dried-cranberries 12 prix, 10 produits, juste au-dessus du seuil (confiance C) ; plancher 0,1 kg.
- `rniow3` Poivron long vert (corne de boeuf) : Vrac/frais ; poivron long vert (corne de bœuf) ; en:green-sweet-peppers CATEGORY 32 prix, 27 magasins, 100 % KILOGRAM ; même tag que Poivron (vert) rl1e9p, refs distinctes.
- `rqmasf` Fruits rouges : Fruits rouges frais (mélange) ; en:berries 170 prix, 77 produits au kg ; le coulis peut employer du surgelé, p10–p90 l'absorbe ; 0,1 kg.
- `rtavky` Oignon : Vrac/frais ; couverture plus faible (66 prix bruts avant dédup).
- `rtj08p` Algue Nori : en:nori-seaweeds et en:dried-nori-seaweeds n'ont que 8 prix / 6 produits ; en:dried-seaweeds (17 prix) mélange nori, wakame et salades d'algues, même limite que pour le kombu (cd0g12) : pas de tag spécifique au-dessus du seuil.
- `ruhtax` Agar-agar : Pas de catégorie OFF stable ; quantité d'usage négligeable.
- `ruvnjp` Vin Rouge : Vin rouge de cuisson ; en:red-wines 71 prix, 58 produits, litre dominant (56) ; quelques blancs mal taggés, médiane robuste ; formats 75 cl, plancher 0,25 l.
- `rv1rfv` Gochujang : Gochujang ; fr:Gochujang n'a qu'un prix ; en:Chili paste et en:Korean chili paste 2 prix chacun (1 produit), soit 4 au plus ; même conclusion que 28jpdi. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `rvgyy5` sirop de rose : Sirop de rose ; aucun tag dédié ; en:rose-waters (1 prix) est de l'eau de rose et fr:Arômes de rose (2 prix) un arôme, pas le sirop ; recettes en ml.
- `rxvf6y` Noix de coco rapée : Doublon de coa5dh « Noix de coco râpée » (même ingrédient, accent manquant) : même tag en:grated-coconut déjà curé, aucune variante produit à isoler.
- `ryxwf0` Marron : Châtaignes fraîches ; en:chestnuts CATEGORY 15 prix, 12 magasins, 15 au kg ; le tag PRODUCT est dominé par les châtaignes cuites ou pelées en bocal.
- `s0hv5y` Boulgour fin : en:bulgur 73 prix, 27 produits, 72 au kg ; aucune distinction fin/gros dans OFF ; même tag que Boulgour (omf24t), refs distinctes du catalogue.
- `s0sjb1` Crème de riz : Crème de riz / riz cuisine ; en:rice-based-creams-for-cooking 24 prix, 9 produits, 23 au litre et tous bio (ligne conventionnelle absente) ; la crème de riz précuite vendue au kg est écartée par l'unité ; 500 g ≈ 0,5 l.
- `s2mgp0` Polenta (semoule de maïs) : Polenta = semoule de maïs ; en:corn-semolinas-for-polenta 58 prix, 19 produits, tous au kg ; même tag que Polenta fine (9xvfud), refs distinctes du catalogue.
- `s4vjqq` Protéines de soja (grosses) : Protéines de soja texturées, gros morceaux ; en:textured-soy-protein 14 prix, 10 produits, 14 au kg ; 10/14 bio, ligne conventionnelle fragile ; même tag que 1r89qf, 6m90g7 et pbydyr, refs distinctes.
- `s60hol` Tomate séchée : Tomates séchées ; en:dried-tomatoes 85 prix, 44 produits, 84 au kg ; plancher 0,1 kg pour les sachets de 100–290 g ; quelques produits à l'huile ou en sauce restent mêlés.
- `s80bet` Soda au Gingembre - Ginger Beer : Ginger beer (soda au gingembre) ; en:ginger-beer 44 prix, 23 produits, litre dominant (42) ; bouteilles de 20 à 37,5 cl, plancher 0,25 l.
- `s8j4ff` Basilic : en:basils (71 prix kg) est dominé par des sachets séchés ou lyophilisés de 3 à 12 g, qui surestiment fortement l'herbe fraîche ; CATEGORY en:basils vide ou sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `s8kuh9` Framboise : Barquettes fraîches ; en:raspberries PRODUCT 46 prix, 19 produits, 44 au kg ; CATEGORY n'a que 5 kg et 5 UNIT, sous le seuil ; pas de plancher (pF) pour garder les 125 g.
- `sapd2n` Citrouille : Vrac/frais ; en:pumpkins 44 prix, 21 magasins, 36 au kg ; le tag couvre citrouille, potiron et butternut.
- `sb5cr6` Viande hachée (veau) : Veau haché ; en:veal-minced-steak-with-15-fat n'a que 2 prix ; repli sur en:veal-meat (34 prix, 18 produits), déjà utilisé pour les découpes de veau, avec sanity resserré ; plancher 0,25 kg.
- `sfcy1d` Pâte de poivron : Pâte de poivron ; fr:Purées de poivrons 2 prix, fr:cremes-de-poivron 4 prix et fr:Tartinade poivrons piquants 7 prix (1 produit) : aucun palier n'atteint 10 ; usage en c. à soupe, quantité négligeable. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `sg5bm9` Guacamole : Guacamole ; en:guacamoles 118 prix, 34 produits, 114 au kg ; plancher 0,1 kg pour les pots de 150 à 500 g.
- `sip7kr` Côte (agneau) : Côte d'agneau ; les tags de découpe sont sous le seuil (en:lamb-chop 1 prix CATEGORY, en:lamb-cutlet 2 prix) : en:lamb-meat (17 prix, 17 produits, kg) sert de proxy, comme pour la ref Agneau (mz93p4) ; merguez exclues.
- `sk1gbb` Cannelle : Cannelle moulue ; les bâtons (en:cinnamon-sticks) restent hors du tag.
- `smh61n` Piment oiseau frais  : Piment oiseau frais ; fr:piment-oiseau n'a qu'1 prix kg (1 magasin) ; en:chili-peppers CATEGORY n'a que 9 prix kg, sans palier UNIT ; PRODUCT est dominé par les poudres et préparations. Recettes à l'unité. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `sq90lv` Poudre de graine de lin : Lin moulu ; en:flax-seeds 13 prix, 8 produits (dont « Farine de lin brun ») ; en:flax-seed-flours n'a qu'1 prix ; même tag que Graines de lin (km927d), la mouture ne change pas l'ordre de prix ; plancher 0,1 kg.
- `staxxt` Quinoa : Quinoa en grains ; en:quinoa 121 prix, 51 produits au kg ; exclure les plats préparés et la farine de quinoa, qui portent aussi le tag ; plancher 0,25 kg.
- `svrouu` Tête de veau (abats) : Tête de veau ; aucun tag spécifique ; en:head-cheese (7 prix, 4 produits) est du fromage de tête de porc et reste sous le seuil ; en:offals (113 prix) mélange foies, tripes et langues, trop hétérogène.
- `swnonq` Livarot : Tag spécifique en:livarot trop maigre (4 prix, 3 produits) ; proxy en:soft-cheeses-with-washed-rind 171 prix, 80 produits, 148 au kg (103 au kg après exclusion de Munster et Maroilles, refs dédiées) ; plancher 0,1 kg.
- `szk5sw` Purée de cacahuète : Beurre/purée de cacahuète 100 % (smooth ou crunchy) ; en:peanut-butters 866 prix, 135 produits au kg ; plancher 0,1 kg pour les pots de 200–350 g.
- `t2e14k` Citronnelle (bâton) : en:lemon-grass : 11 prix bruts mais 9 seulement dérivables au kg (< 10), et dominés par la citronnelle moulue ou séchée en sachets ; pas de catégorie fraîche ; recettes en bâtons. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `t34cw9` Langouste (fruits de mer) : Langouste ; en:spiny-lobsters 5 prix (4 produits, 4 au kg) et en:small-spiny-lobsters 6 prix (5 produits) ; en:lobsters 8 prix mêle homard et langouste : tous sous le seuil de 10. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `t3szad` Anis vert en poudre : Anis vert (graines moulues) ; en:anise 19 prix dont 12 kg de graines d'anis vert et 6 l de pastis, exclus par l'unité ; pas de tag dédié à la poudre.
- `t5cuz3` Sweet Chili Sauce : en:sweet-chili-sauces 11 prix, 4 produits, 10 au litre ; un produit est aussi tagué sriracha, non exclu pour rester au seuil : couverture fragile.
- `t74e8y` Abricot sec : Abricots secs ; en:dried-apricots 24 prix, 17 produits au kg ; recettes à l'unité : conversion pièce→g à prévoir ; plancher 0,1 kg pour les sachets de 200–250 g.
- `ta6o8n` Fourme d'Ambert : Tag spécifique en:fourme-d-ambert-cheese-from-cow-s-milk trop maigre (6 prix, 6 produits) ; proxy en:french-blue-veined-cheeses 112 prix, 58 produits, 106 au kg, 77 prix au kg après exclusion du Roquefort ; plancher 0,1 kg.
- `tgj6gy` Tête d'ail : Vrac/frais ; en:garlic ; une tête pèse 40–60 g, les recettes comptent 5 têtes et 2 unités : conversion tête→g à prévoir (même tag que Ail u2m28w).
- `titfjt` Hampe grillée (boeuf) : Hampe (onglet) de bœuf ; en:beef-thin-flank 1 prix (« HAMPE X2 ») et aucun tag PRODUCT en:beef-hanger-steak (seulement 1 prix CATEGORY) ; en:beef-flank-steak 9 prix concerne la bavette, découpe voisine mais distincte ; sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `tjrhvg` Fleur de sel : Pas de tag fleur de sel exploitable (fr:fleur-de-sel-de-camargue : 1 produit) ; en:sea-salts (281 prix, 108 produits) contient la fleur de sel et les sels marins, en évitant en:table-salts et en:coarse-grained-salts déjà pris par Sel et Gros sel.
- `tkuufn` Jus de raisin : Jus de raisin ; en:grape-juices 47 prix, 26 produits, 42 au litre ; 0,25 l.
- `tlytgh` Cranberries : Cranberries employées séchées en recette (trempage, parsemer) ; en:dried-cranberries a 12 prix bruts dont 1 sans quantité et 1 hors sujet à 85 €/kg, soit 6 conventionnels et 4 bio : aucun palier n'atteint 10 ; rn44lx porte déjà ce tag. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `tmk6ya` Bouillon de légume (sans gluten) : Bouillons de légumes déshydratés (cubes, poudre) : prix au kg de préparation sèche. Le sans gluten n'est pas un tag OFF exploitable.
- `tnbcf6` Potiron : Vrac/frais ; en:pumpkins 44 prix, 21 magasins, 36 au kg ; même tag que Citrouille et Courge, OFF ne distingue pas les variétés.
- `tnlr3b` Homard (fruits de mer) : Homard ; en:lobsters 8 prix (7 produits, 5 au kg) et en:boiled-lobster 1 prix : sous le seuil de 10 ; en:lobster-bisque (18 prix) est un plat préparé, pas le crustacé. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `tobtbt` Citron non traité : Vrac/frais ; partage en:lemons avec Citron jaune ; « non traité » n'est pas un label OFF (le bio est splitté).
- `toc8a7` Lentilles corail : Lentilles corail ; en:red-lentils 59 prix, 32 produits ; plancher 0,25 kg.
- `turz3b` crème fouettée : Doublon de n3rggt « creme fouettee » (PRODUCT en:whipped-creams, 90 prix, 20 produits) ; le finding doublons/composites du catalogue propose de garder n3rggt et de supprimer turz3b.
- `u1ctdb` Feuille de gélatine : Feuilles de gélatine ; en:gelatin 21 prix, 13 produits, 19 au kg (feuilles et poudre, sachets de 11 à 17 g) ; pas de plancher de format (sachets) ; sanity resserré car le prix au kg d'un sachet est élevé.
- `u1fypr` Fromage râpé : Fromage râpé emballé ; en:grated-cheese 421 prix, 150 produits au kg ; mêle emmental, comté et parmesan râpés, p10–p90 l'absorbe ; 0,1 kg pour les sachets de 60 à 200 g.
- `u21jed` Endive : Chicon = endive belge ; en:belgian-endives 22 prix, 17 magasins, 17 au kg ; en:endives (parent) en a 23 mais inclut les frisées.
- `u2m28w` Ail : Vrac/frais ; 46 prix au kg ; recettes en têtes et gousses : conversion pièce→g à prévoir côté UnitConverter.
- `u33083` Tahin : Purée de sésame (tahin) ; 86 prix au kg, bio majoritaire.
- `u9z2he` Sucre en poudre : Sucre blanc granulé ; même tag que lny16c (sucre blanc), refs distinctes du catalogue, pas de doublon.
- `uak5z9` Cerfeuil : Cerfeuil ; en:fresh-chervil 6 prix (2 produits) et en:garden-chervil-leaves 3 (1 produit) ; aucun tag de cerfeuil séché ; sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `ucayk1` Flétan (poisson) : Flétan ; en:greenland-halibut 2 prix (1 produit, 2 au kg) seulement ; aucun tag de flétan commun au-dessus du seuil (en:halibut absent). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `ue125d` Lait écrémé : Lait de vache écrémé ; en:skimmed-milks 181 prix dont 135 au litre ; le lait en poudre (44 prix au kg) est écarté par l'unité litre ; plancher 0,5 l.
- `ufj8fy` Haricots beurre : Proxy : aucun tag haricot beurre / wax bean ; en:green-beans CATEGORY 26 prix, 19 magasins, 24 au kg — même espèce, seul le coloris du pod diffère.
- `ufwzvi` Cervelas (charcuterie) : Cervelas = gros saucisson cuit, famille des saucisses de Strasbourg ; aucun tag cervelas exploitable (en:saveloy-from-obernai-alsace 5 prix, 3 produits) ; en:strasbourg-sausages 229 prix, 70 produits au kg, dominé par les knacks industrielles ; plancher 0,15 kg.
- `uid60d` Menthe séchée : Menthe séchée ; en:dried-mint 4 prix (2 produits) et en:ground-dried-mint 2 prix (1 produit), sous le seuil ; en:mint PRODUCT mélange infusions, pastilles et sirops, pas une mesure d'épice. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `uitxe2` Oie (volaille et gibier) : Oie ; aucun tag de viande : en:foies-gras-from-gooses (2 prix), en:goose-rillettes (5) et en:sauteed-potato-with-goose-fat (11) ne couvrent que le foie, la rillette et la graisse ; en:geese absent.
- `uja9ip` Canneberge : Canneberge fraîche (pF, recettes en grammes) ; en:cranberries 2 prix (CATEGORY 1 magasin), sous le seuil ; en:dried-cranberries est le fruit séché, déjà curé sous rn44lx, produit différent. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `ujh8v5` Noix de macadamia : en:macadamia-nuts 15 prix, 10 produits, 14 au kg ; plancher 0,05 kg pour les sachets de 100–125 g ; un biscuit mal tagué reste dans l'échantillon.
- `ul46ke` Nouilles de blé ondulées Ramen : Nouilles de blé sèches ; aucun tag ramen au-dessus du seuil (en:Ramen 2 prix, fr:Nouilles ramen 1 prix) ; en:durum-wheat-noodles 25 prix, 14 produits, dont « Ramen noodles », sert de proxy ; plancher 0,1 kg pour les paquets de 85–250 g.
- `ulxpdt` Nectarine : Vrac/frais ; en:nectarines CATEGORY 51 prix, 36 magasins, 50 au kg.
- `un0thk` Cassis : Cassis frais : CATEGORY en:blackcurrants n'a qu'1 prix (1 magasin) et aucun tag PRODUCT pour le fruit ; les tags disponibles (confitures, gelées, sirops, liqueurs) sont d'autres produits.
- `un3m8y` Papaye : en:papayas CATEGORY : 6 prix, 6 magasins ; le tag PRODUCT ne contient que de la papaye séchée (1 prix). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `unob4x` pate de datte : Pâte de dattes ; en:date-pastes n'a que 2 prix (2 produits) ; en:dates (91 prix) est la datte entière, proxy trop éloigné pour une pâte.
- `up1ydm` feuille de pâte à  samoussa : Doublon de 36uk6j « Feuilles de brick » (même CIQUAL 51550, nom à double espace) ; également doublon de 9ip91h.
- `upmilx` Chevreuil (volaille et gibier) : en:venison 1 prix, en:venison-haunch 1, en:roe-deer-meat 1, en:game 6 prix (2 produits, dont une terrine) : tous sous 10 prix ; le chevreuil cru n'est pas isolable. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `usibcf` Noix : Cerneaux de noix ; formats 100–500 g.
- `ut0l0k` Noisette : Noisettes entières/décortiquées ; en:hazelnuts 75 prix, 41 produits au kg ; exclure poudre, purée, huile et boisson, qui portent aussi le tag ; plancher 0,1 kg pour les sachets de 100–125 g.
- `uwpe3a` Artichaut : Vrac/frais ; en:artichokes CATEGORY 20 prix, 16 magasins, 12 à l'unité contre 8 au kg : unité dominante retenue, tout juste au seuil ; conversion artichaut→g à prévoir côté UnitConverter ; bio 9 prix.
- `ux53yb` Ananas (conserve) : Ananas en conserve, au jus ou au sirop ; en:canned-pineapples 40 prix, 23 produits, 39 au kg ; le frais reste non tarifé (ref 7aceyw) ; plancher 0,1 kg pour les boîtes de 200 à 500 g.
- `uz0zbw` Radis noir : Vrac/frais ; en:black-radishes CATEGORY 14 prix, 11 magasins, 11 au kg ; le tag PRODUCT (1 prix) et en:radishes mélangent radis roses et noirs.
- `v08e8s` lait d'épeautre : Lait d'épeautre ; en:spelt-based-drinks 41 prix, 11 produits, 100 % au litre et tous bio (ligne conventionnelle absente).
- `v1kli8` Gousse d'ail : Ail frais ; en:garlic ; une gousse pèse 4–6 g, les recettes comptent 5 gousses : conversion gousse→g à prévoir (même tag que Ail u2m28w).
- `v212im` Farine de tapioca : en:tapioca trop maigre (7 prix kg, 10 au total) ; en:starches en proxy (fécule de maïs/pomme de terre + tapioca, même usage liant).
- `v9qhs9` Champignons : Vrac/frais ; tous champignons frais ; le champignon de Paris a sa propre ref (en:champignon-mushrooms).
- `va2wu4` Curcuma : Curcuma en poudre ; 69 prix, 27 produits au kg ; partage le tag avec la ref Curcuma moulu (même ingrédient, refs distinctes).
- `veh1lf` Purée d'ail noir : Purée d'ail noir ; en:black-garlic n'a qu'1 prix (1 produit, sans unité dérivable) ; usage 1 gr, quantité négligeable.
- `vet0jj` Doenjang : Pâte de soja fermentée coréenne ; aucun tag OFF dédié ; en:misos (25 prix, 14 produits) reste du miso japonais, proxy trop éloigné pour un ingrédient utilisé à 1 kg dans le bibimbap.
- `vf8140` Bicarbonate alimentaire : Bicarbonate alimentaire ; même tag que Bicarbonate de soude (fnnx13), refs distinctes du catalogue ; le tag ne couvre que les additifs alimentaires, pas les usages ménagers.
- `vfk7w4` Coque (fruits de mer) : Aucun tag OFF pour la coque (mollusque) ; en:shellfish (6 prix, 5 produits) est trop générique et sous le seuil ; en:mollusc mélange moules, huîtres et céphalopodes.
- `vgec6e` Levure chimique : Levure chimique ; sachets de 11 g conservés (usage à la cuillère).
- `vglv14` Philadelphia : Doublon de 2s1qoq « Philadelphia ou autre marque moins cher » (PRODUCT en:cream-cheeses, 341 prix, 128 produits), qui couvre explicitement la marque.
- `vk09o5` lait de vache : Lait de vache demi-écrémé, le standard français ; en:semi-skimmed-milks (946 prix l, 282 produits) ; briques de 1 l.
- `vn8xan` Lièvre (volaille et gibier) : Lièvre ; aucun tag de viande : en:meals-with-rabbit-or-hare 14 prix ne contient que des plats préparés (lapin chasseur), en:venison 1 prix et en:roe-deer-meat 1 prix concernent le chevreuil ; pas de catégorie vrac.
- `vs2dfm` Ail en poudre : Ail semoule/poudre déshydraté ; sous-catégorie d'en:garlics, qui mélange ail frais et préparations.
- `vt8q9x` Saucisson (charcuterie) : Saucisson sec ; en:dry-sausages 474 prix, 201 produits, 436 au kg ; en:dry-sausage-pure-pork (156 prix) est le sous-ensemble pur porc ; plancher 0,1 kg pour les mini-saucissons.
- `vu6frz` Moutarde douce en flacon  : Doublon de 5c1b20 « Moutarde » (en:mustards, 762 prix) : la moutarde douce est la moutarde standard ; « en flacon » n'est qu'un format.
- `vu8y8c` Nouilles chinoises : Nouilles chinoises sèches ; en:chinese-noodles 143 prix, 56 produits, 133 au kg ; exclure les nouilles instantanées et aromatisées (soupes) ; plancher 0,1 kg pour les paquets de 100–250 g.
- `vw9d1a` Lait végétal (au choix) : Boissons végétales toutes bases (soja, avoine, amande, riz) ; le lait de coco a sa propre ref (xdy736), donc exclu ici.
- `vwdomu` Echalote : Vrac/frais ; KILOGRAM dominant (49 prix, 38 magasins), 4 prix UNIT exclus par unité.
- `w3axo9` Penne sans gluten : Penne sans gluten ; en:gluten-free-penne n'a qu'1 prix ; en:gluten-free-pasta (75 prix, 37 produits, 71 au kg) contient explicitement « Penne Rigate Senza Glutine » ; plancher 0,2 kg.
- `w78ctq` Protéines de soja (moyennes) : Protéines de soja texturées, morceaux moyens ; en:textured-soy-protein 14 prix, 10 produits, 14 au kg ; 10/14 bio, ligne conventionnelle fragile ; même tag que 1r89qf, 6m90g7 et pbydyr, refs distinctes.
- `w9cfv1` Farine de kamut : Aucun tag kamut/khorasan dans l'index (en:kamut-flours et en:khorasan-wheat-flours absents) ; en:common-wheat-flours couvrirait à tort une autre espèce.
- `w9kkd2` Zestes de citron séchés : Zestes de citron séchés ; aucun tag dédié (en:candied-lemon est du citron confit, en:candied-orange-zest ne couvre que l'orange) ; usage en cuillère, quantité négligeable.
- `wb086z` Babybel : Aucun tag Babybel dans l'index FR ni prix de la marque ; fromage fondu en portion, en:processed-cheeses 324 prix, 103 produits, 301 au kg sert de proxy (même tag que bppied « kiri ou autre du genre ») ; plancher 0,1 kg pour les filets de 100 à 200 g.
- `wby30p` Lasagnes : Feuilles de lasagne sèches à cuire ; 63 prix, 14 produits au kg ; en:prepared-lasagne est le plat préparé.
- `wcvin0` Champignons séchés : Champignons séchés (cèpes, morilles, porcini) ; en:dried-mushrooms 40 prix, 17 produits au kg ; pas de plancher de format pour les sachets de 25–40 g ; le shiitake et le champignon noir ne sont pas dans ce tag.
- `wdq9sd` Pepperoni (charcuterie) : en:pepperoni absent de l'index ; en:pepperoni-pizzas 9 prix (2 produits) sous le seuil et ne couvre que des pizzas, pas le pepperoni seul. Reclassé `no-category` : aucun tag OFF ne décrit ce produit (les tags voisins portent sur une autre espèce, une autre forme ou une préparation).
- `whpsd8` champignons de paris surgelés : Surgelés ; en:frozen-mushrooms 19 prix, 13 produits, tous au kg ; pas de plancher de format, les sachets font 450 g à 1 kg.
- `wkp8a0` papier cuisson : Papier cuisson : consommable non alimentaire, hors périmètre de la collection des prix d'ingrédients.
- `wqwn2f` Pain pita : Pain pita ; en:pitas 26 prix, 12 produits, 26 au kg ; plancher 0,1 kg (packs de 4 à 6 pains).
- `wr5x7u` asa foetida : Asa foetida (hing) ; aucun tag OFF ; épice utilisée en pincée.
- `wrvr6h` Rognons de porc (abats) : Aucun tag rognon de porc ; en:beef-kidney 14 prix ne couvre que le rognon de bœuf cuisiné, autre espèce et produit transformé.
- `wsjxq7` Blé : Blé en grain ; en:wheats 113 prix, 32 produits, 100 % au kg ; le tag mêle blé tendre/dur, épeautre et précuit — aucun tag « blé générique » plus précis dans l'index.
- `wwl5vn` Pois chiche cuit : Pois chiches cuits en conserve ; le sec à cuire a sa propre ref (6a8w8k).
- `wxocup` Zaatar (zathar) : fr:Zaatar 2 prix (1 produit) ; aucun tag en:za-atar au-dessus du seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `wz2fkg` compote de pomme : Compote de pomme ; en:applesauces 209 prix, 80 produits au kg ; 0,1 kg conserve les gourdes et pots de 90 à 100 g.
- `x0ewxp` Bouquet garni : Bouquet garni séché (sachets de 15 à 18 g) ; en:bouquet-garni 26 prix, 5 produits au kg ; un produit est un bouillon cube Knorr mais la médiane reste portée par les herbes ; recettes en bottes : conversion botte→g à prévoir.
- `x286pc` Lait demi-écrémé : Lait de vache demi-écrémé.
- `x6je0g` Pate filo (1 feuille) : Doublon de 7tvtlu « Pâte filo » : même ingrédient vendu à la feuille ; la ref parente est elle-même unpriced (en:phyllo-dough 1 prix, 1 produit).
- `x7e30y` fenouil graine : Fenouil en graines ; en:fennel-seeds n'a que 8 prix kg (3 au litre) ; en:fennel, tag parent, en compte 13 au kg (graines ; le moulu est au litre) ; pas de plancher pour les sachets de 28 à 50 g.
- `x7wu93` Merlan (poisson) : Merlan ; en:whiting-fillets 2 prix (1 produit) et en:breaded-whiting 4 prix (1 produit pané) : très en dessous du seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `x8bakh` Eau de coco : Eau de coco bouteille/brique ; en:coconut-waters 17 prix, 13 produits, tous au litre ; plancher 0,25 l.
- `xahmrh` Yaourt de vache : Yaourt nature de lait de vache, toutes teneurs en MG ; en:plain-yogurts exclut de fait les arômes ; pots de 125 g conservés (plancher 0,1 kg).
- `xavxvy` Cuisse de poulet (volaille et gibier) : Cuisse de poulet ; en:chicken-thighs 32 prix, 20 produits au kg ; pilons, hauts de cuisse, frais et surgelés ; quelques poulets entiers mal taggés, p10–p90 l'absorbe ; plancher 0,25 kg.
- `xc0m2b` Crème d'orge : Aucun tag dédié à la crème d'orge ; en:barley couvre le grain/perlé (15 prix dont un plat cuisiné), en:barley-flours 2 prix, en:barley-based-drinks 1 prix : proxies trop éloignés ou sous le seuil.
- `xdkeh3` Sauce tomate mutti : Sauce/pulpe de tomate nature (Mutti = passata/polpa) ; en:tomato-sauces serait trop large (ketchup, ragù, sauces préparées) ; même tag que Coulis de tomates (09bywc), refs distinctes.
- `xdl5a1` Chou Romanesco : Proxy : en:romanesco n'a que 6 prix (6 magasins), sous le seuil ; en:cauliflowers 58 prix, 41 magasins, 52 UNIT (6 KILOGRAM exclus) — même espèce et même usage culinaire.
- `xdy736` lait de coco : Lait de coco cuisine (pas la crème) ; 0,2 l pour conserver les boîtes de 200 ml.
- `xfon4f` Farine de quinoa : en:quinoa-flours 2 prix (2 produits, kg) ; sous le seuil. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `xfx455` Jus de canneberge : en:cranberry-juices 4 prix, 4 produits, sous le seuil ; en:beverages-with-cranberry (15 prix) contient des boissons sucrées et light à base de jus concentré, pas du pur jus. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `xhd36o` Oeuf d'oie : Aucun tag œuf d'oie dans l'index (en:goose-eggs absent) ; en:eggs ne couvre que l'œuf de poule.
- `xi7biw` Rumsteak (boeuf) : Aucun tag rumsteak exploitable (en:beef-rump-steak 5 prix / 2 produits, fr:pave-de-rumsteck 1) ; en:beef 799 prix sert de proxy après exclusion du haché et des plats préparés ; plancher 0,2 kg pour les pavés de 240 g.
- `xjwtly` Crabe (fruits de mer) : Crabe ; en:crab 31 prix, 15 produits au kg (chair, pattes, crabe entier) ; exclure rillettes et préparations ; plancher 0,1 kg (boîtes de 145 à 200 g).
- `xkijt9` Amandes effilées : OFF ne distingue pas les amandes effilées des entières : même tag que la ref Amande (fuhtcw), écart de prix faible. Poudre, purée, pâte et boisson exclues.
- `xm058a` Cerises griottes (abats) : Entrée mal typée au catalogue (type animaux, groupe « abats ») : ce sont des cerises griottes, fruit frais (CIQUAL 13110) ; en:cherries CATEGORY 17 prix au kg dans 15 magasins ; le tag PRODUCT (16 prix) est dominé par les griottes dénoyautées en bocal ; à corriger au catalogue.
- `xm77fg` Purée chataîgne sans sucre : Purée de châtaigne sans sucre ; en:Raw-chestnut n'a que 3 prix (1 produit) ; en:chestnut-spreads (254 prix) est de la crème de marrons sucrée, autre produit ; en:chestnuts ne contient que des châtaignes entières. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `xo0ibs` Abricot : Vrac/frais ; abricot frais au kg ; l'abricot sec et au sirop sont d'autres produits.
- `xpw7ri` Chair à saucisse (charcuterie) : Chair à saucisse crue ; en:sausage-meat 16 prix, 10 produits au kg, dont « Chair à saucisse pur porc » ; juste au seuil, couverture limitée ; plancher 0,25 kg.
- `xqb8f5` Tofu soyeux : en:silken-tofu 27 prix, 5 produits (24/27 bio) : ligne conventionnelle fragile ; plancher 0,1 kg pour les blocs de 200–400 g.
- `xqmcoe` curry feuilles : Feuilles de curry fraîches (karipatta) ; OFF n'a ni en:curry-leaves ni équivalent ; en:curry-powders et en:curry-pastes sont des préparations, pas la feuille.
- `xssjj3` Crème glacée vanille : Crème glacée vanille en bac ; en:vanilla-ice-cream-tubs 136 prix, 40 produits, 112 au kg, bio 17 prix ; plancher 0,25 kg.
- `xtu4hf` Litchi : en:lychees CATEGORY : 9 prix, 4 magasins, sous le seuil ; le tag PRODUCT mêle frais, sirop et jus (10 kg, 6 l, 3 quantités inconnues). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `y0en3x` lait de noisette : en:hazelnut-based-drinks 84 prix, 23 produits, 81 au litre ; le tag inclut quelques boissons chocolatées noisette.
- `y16lzq` Menthe fraîche : CATEGORY en:mint n'a que 4 prix (4 magasins) et en:fresh-mint 1 magasin ; PRODUCT en:mint (24 prix) mélange sirops, thés et pastilles, donc pas une mesure de menthe fraîche. Bottes : conversion pièce→g à prévoir. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `y41a1c` Perche (poisson) : Aucun tag perche/perch dans l'index ; en:fishes est trop large (thon en conserve et plats préparés).
- `y8g316` Saucisse végane : Saucisses végétales ; en:vegan-sausages 33 prix mais 5 produits et cap 5 : 12 prix retenus seulement ; tag bruité (jambon végétal, tofu fumé) ; en:vegetarian-sausages (128 prix) inclut les végétariens non véganes, écarté ; pas de plancher (formats 120–300 g).
- `yat3fu` Coriandre : CATEGORY en:coriander-leaves : 8 prix UNIT (< 10) ; PRODUCT : 68 prix mais 42 sont de la coriandre moulue, il ne reste que 5 prix de feuilles fraîches après exclusion. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `yb5s26` Carpe (poisson) : Aucun tag OFF pour la carpe ; pas de tag de poisson d'eau douce dans l'index ; en:fishes est trop large (poissons marins et plats préparés).
- `ybc4p4` Praslin en poudre : Praslin = poudre de pralines (amandes ou noisettes + sucre), préparation ; aucun tag poudre de praline dans l'index ; en:french-pralines 9 prix (pralines entières) sous le seuil et en:ground-almonds ne couvre que l'amande en poudre.
- `yc2ncb` Boeuf : Bœuf générique ; en:beef 799 prix, 330 produits au kg ; CATEGORY en:beef inexploitable (2 prix, 1 magasin) ; inclut steaks et haché, les refs viande hachée et bourguignon restent distinctes.
- `ydouo9` Crème glacée chocolat : Crème glacée au chocolat en bac ; en:chocolate-ice-cream-tubs 98 prix, 19 produits, 70 au kg (26 prix au litre écartés par l'unité) ; plancher 0,25 kg.
- `yeske5` Olives noires entières : Olives noires entières nature ; en:whole-black-olives 48 prix, 23 produits, 46 au kg ; même tag que 9p3n36 « Olives noires à la grecque », refs distinctes (nature vs préparation) ; plancher 0,1 kg pour les bocaux de 150–250 g.
- `yff0vs` huile de noisette : en:hazelnut-oils 14 prix (9 produits), 10 au litre ; les 3 quantités non dérivables et le prix au kg sont écartés par l'unité.
- `yh2uod` Orange : Vrac/frais ; orange au kg ; les jus ont leur propre ref.
- `yi3hj9` Jus de tomate : Jus de tomate (souvent salé) ; en:tomato-juices 71 prix, 22 produits, 67 au litre (2 prix au kg écartés par l'unité) ; plancher 0,25 l.
- `yi8qce` Raifort en poudre : Raifort en poudre ; aucun tag de raifort déshydraté ; en:fresh-horseradish (14 prix) et en:grated-horseradish (13 prix) sont du raifort râpé frais en bocal, condiment humide, pas la poudre.
- `yjxnau` Bûche de chèvre : Bûches de chèvre (Sainte-Maure, bûches pasteurisées) ; en:goat-cheese-logs (66 prix kg, 26 produits) ; formats 150–200 g conservés (plancher 0,1 kg).
- `ykw1im` pate a tarte sans gluten : Pâte à tarte sans gluten ; aucun tag sans gluten dédié ; en:shortcrust-pastry (62 prix, 35 produits, 55 au kg) contient des pâtes brisées sans gluten et sert de proxy, comme pour 86cony « Pâte brisée sans gluten » ; recettes à l'unité : conversion rouleau→g à prévoir.
- `yl86w7` Yaourt nature : Doublon de xahmrh « Yaourt de vache » (en:plain-yogurts, 373 prix / 184 produits), dont la note couvre explicitement le yaourt nature au lait de vache.
- `yonror` Mulet (poisson) : Mulet ; aucun tag : en:surmullet 2 prix est du rouget-barbet (autre espèce) ; en:mullets absent, aucune catégorie vrac de mulet dans l'index.
- `ypd41e` huile de lin : en:linseed-oils 9 prix (6 produits, litre) ; juste sous le seuil de 10 ; à surveiller au prochain snapshot. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `yq993x` Saumon (poisson) : Saumon frais (pavés, darnes) ; en:salmon-steaks 36 prix, 24 produits, 35 au kg ; en:salmons (337 prix) mélange le fumé (101 produits co-taggés en:smoked-fishes) et les plats préparés, écarté ; plancher 0,2 kg.
- `yqj5le` Semoule de riz : en:rice-semolinas 5 prix, 1 produit, sous le seuil ; en:rice-flours (21 prix, 13 produits) est de la farine de riz, mouture plus fine, proxy non retenu. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `yr392x` Pain : Pain courant ; proxy fr:pains-de-tradition-francaise (58 prix, 22 produits, 55 au kg), déjà utilisé pour Pain au levain (d66ur8) et Pain rassis (k8dala) ; en:breads (3 364 prix) trop large ; plancher 0,2 kg.
- `ytlacu` Ketchup : Ketchup ; en:ketchup 301 prix, 94 produits au kg ; 0,1 kg pour les flacons de 250 à 570 g.
- `yuhu9b` lentilles blondes : en:blonde-lentils 93 prix, 20 produits, 91 au kg ; en:dried-blond-lentils (59 prix) n'est porté que par 4 produits, donc plus fragile au cap 5.
- `ywjjiv` confiture de myrtille : Confiture de myrtilles ; en:blueberry-jams 168 prix, 62 produits au kg ; plancher 0,2 kg pour les pots de 280 g.
- `ywsa1s` Blanc de poulet (volaille et gibier) : Blanc = filet de poulet sans peau (CIQUAL 36017), comme les refs escalope (lwj6za) et émincés (a3widy) ; en:chicken-breasts 41 prix, 27 produits, 38 au kg.
- `yx78ae` Semoule moyenne (blé) : Semoule moyenne = grains moyens pour couscous ; en:durum-wheat-semolinas-for-couscous 301 prix, 97 produits ; exclure les plats préparés mal tagués ; complément de la semoule fine (mltl42), qui exclut ce tag.
- `yynfo5` clou de girofle poudre : Clou de girofle moulu ; en:ground-cloves 8 prix (2 produits) sous le seuil, repli sur en:cloves (57 prix, 14 produits, entiers et moulus) ; pas de plancher (épice).
- `yyo2yt` Crème glacée fraise : en:strawberry-ice-cream-tubs totalise 10 prix mais répartis 6 au kg et 4 au litre : aucun palier n'atteint minSample 10 après filtre d'unité ; les autres tags fraise (sorbets, confitures) sont d'autres produits. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `yyw6b1` Radis long : Vrac/frais ; en:radishes CATEGORY 43 prix, 24 magasins, KILOGRAM dominant (26 vs 17 UNIT) ; aucune distinction radis long/rose dans OFF ; en:daikon-radishes (9 prix, 6 magasins) est sous le seuil.
- `z6747e` Basilic sec : Basilic séché ; en:dried-basils 23 prix, 7 produits ; pas de plancher (sachets de 4–20 g) ; le basilic frais a sa propre ref (s8j4ff, non tarifée).
- `z6hnb8` Zestes d'orange : Aucun tag de zeste d'orange frais ; en:candied-orange-zest (8 prix, 2 produits) est du zeste confit, produit différent ; en:oranges est le fruit ; usage à l'unité (3 lignes), quantité négligeable.
- `z7il6a` Cima di Rapa : Aucun tag cima di rapa / broccoli raab ; en:broccoli (Brassica oleracea) et en:turnip (navet) sont d'autres légumes, proxy écarté.
- `z8jaad` Miso d'orge : en:misos 25 prix bruts mais seulement 3 produits exploitables au kg ; cap 5 → 9 prix conventionnels et 8 bio, sous le seuil (même mesure que le miso blanc k2uthk) ; aucun tag d'orge dédié. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `z8uiyd` Farine de maïs : Farine de maïs / polenta fine ; ne pas confondre avec la fécule de maïs (en:corn-starch).
- `z9plfy` Graines de sésame blanc : Sésame blanc/blond ; sésame noir et gomasio exclus (autre produit) ; plancher 0,1 kg.
- `zat1zc` Lait concentré (non sucré) : Lait concentré non sucré ; en:whole-condensed-milk-without-sugar 22 prix, 6 produits, 17 au kg (en:evaporated-milks-without-sugar est pollué par des laits sucrés) ; recette en litres (4 l), le tag n'a que 7 prix au litre, conversion l→kg (densité ≈ 1,07) à prévoir.
- `zb9tj8` Levure chimique sans gluten : Poudres à lever ; exclut le mélange levure + sucre vanillé ; minQuantity 0 pour les sachets de 11 g.
- `zf3zf8` Oeuf : Prix par œuf ; le nombre d'œufs est extrait du conditionnement ou du nom.
- `zgfqat` Andouille (charcuterie) : en:chitterling-sausage 3 prix (2 produits) et en:chitterling-sausage-from-guemene 3 prix ; pas de tag andouille générique. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `zin8ws` Bleu : Bleus génériques (Auvergne, Bresse, Causses) ; en:blue-veined-cheeses 142 prix, 75 produits, 132 au kg, 110 prix et 55 produits après exclusion du Roquefort qui a sa propre ref ; plancher 0,1 kg.
- `zkmmgt` Sirop d'érable : Sirop d'érable pur ; recettes en ml et produit vendu au volume : unité litre (16 prix) plutôt que kg ; densité 1,33 g/ml pour les rares recettes au poids.
- `zl7cx2` Safran : Safran en pistils ou moulu ; en:saffron 25 prix, 15 produits, 15 au kg ; doses de 0,1 à 0,4 g, d'où un prix au kg très élevé : sanity explicite, le défaut épices plafonne à 5 000 €/kg ; pas de plancher.
- `znjs35` Sucre brun Vergeoise : Vergeoise = sucre roux de betterave ; fr:vergeoises 5 prix (1 produit) sous le seuil, repli sur en:brown-sugars (88 prix, 31 produits, dominé par la cassonade de canne) ; plancher 0,25 kg.
- `znpoor` Haricots blancs : Pas de tag sec fiable : en:dried-haricot-beans n'a que 6 prix (< 10) ; en:white-beans (239 prix) et en:white-kidney-beans (31) sont dominés par les conserves et mogettes cuites (poids cuit), proxy biaisé pour le sec. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `zo92gu` Menthe glaciale : Menthe fraîche en bottes ; en:mint CATEGORY 4 prix UNIT (4 magasins), en:fresh-mint 2 prix et en:spearmint 4 prix (2 produits) : aucun palier n'atteint 10 ; en:mint PRODUCT (24 prix) mélange infusions, pastilles et sirops. Variété distincte de la ref Menthe fraîche, même impasse. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `zoxy2t` Fenugrec : Fenugrec en graines ; en:fenugreek-seeds 3 prix et en:fenugreek-products 9 prix (dont 5 au litre), sous le seuil ; la ref fenugrec moulu (d5zbfl) est déjà non tarifée. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `zq1y8c` Fécule de tapioca : Doublon de v212im « Farine de tapioca » (même CIQUAL 4000, en:starches en proxy) ; en:tapioca est trop maigre (10 prix dont 7 au kg) pour être tarifé directement.
- `zrixbv` Flanchet (boeuf) : Flanchet de bœuf ; en:beef-flank-steak 9 prix (4 produits, 5 au kg) et en:beef-front-quarter 12 prix mais 8 au kg (mélange paleron, bavette, plat de côte) : sous le seuil de 10 prix exploitables ; en:beef générique est dominé par le haché, proxy trop bas pour une viande à braiser (cf. Bourguignon, 70v04n). Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `zuoe9n` Raie (poisson) : Aucun tag raie/skate/ray dans l'index ; en:fishes est trop large (thon en conserve et plats préparés).
- `zuu48m` Lapin (volaille et gibier) : Lapin ; en:rabbit-meat 19 prix mais 9 produits, dont 5 sont des terrines et pâtés mal taggés (co-tags en:terrines et en:pork-and-its-products) ; après exclusion des terrines il reste moins de 10 prix exploitables ; en:rabbit-terrines et en:meals-with-rabbit-or-hare sont des préparations. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.
- `zuwedv` Bavette (boeuf) : en:beef-flank-steak 9 prix dont 5 au kg (4 unités inconnues) et en:beef-front-quarter 12 prix dont 8 au kg (mélange paleron, plat de côte) : sous le seuil exploitable ; en:beef dominé par le haché. Converti en `priced` au barème 1.2.0 : publication dès 2 prix, grade D tant que l'échantillon reste sous 10.

## Limites

- Snapshot figé du 2026-11-23 ; les prix plus récents ne sont pas inclus.
- `p10`/`p90` sont des bornes robustes indicatives, pas des garanties de marché.
- Le bio est détecté par les labels OFF (seuil 10 prix) ; l'échantillon est souvent faible.
- Cap de 5 prix par produit (ou par magasin en CATEGORY) : un ingrédient porté par un seul produit n'atteint pas `minSample` et reste non renseigné.
- Couverture partielle assumée : `null` + badge côté UI, jamais de valeur inventée.

## Rejouer

```bash
bun run scripts_dev/prices/fetch-dumps.ts --snapshot 2026-11-23
bun run scripts_dev/prices/build.ts
bun run scripts_dev/prices/validate.ts
```
