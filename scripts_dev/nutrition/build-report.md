# Build nutrition — rapport de contrôle

Généré le 2026-11-24 par `scripts_dev/nutrition/build.ts`.

## Compteurs

- Lignes de curation : **845**
- Refs dans le seed : **821**
- Refs exclues : **24** (24 unmapped, 0 sans valeur)
- Méthodes : alias=222 · exact=483 · approx=116 · unmapped=24
- Sources : ciqual=793 · —=24 · manual=5 · off=23
- Confiance : B=239 · A=472 · C=110 · —=24
- Confiance du seed : B=236 · A=462 · C=123
- Énergie dérivée par Atwater : **16**
- Compositions CIQUAL absentes : **0**

## Couverture des champs

| Champ | Null | Renseigné |
|---|---:|---:|
| `energyKcal` | 4 | 817 |
| `proteinG` | 2 | 819 |
| `carbohydrateG` | 6 | 815 |
| `sugarsG` | 53 | 768 |
| `fatG` | 70 | 751 |
| `saturatedFatG` | 84 | 737 |
| `fiberG` | 48 | 773 |
| `saltG` | 86 | 735 |

## Valeurs corrigées

Corrections ponctuelles appliquées après l'extraction CIQUAL ; la source primaire de la ligne est conservée.

| ref | nom | champ | avant | après | raison |
|---|---|---|---:|---:|---|
| `hgfa4e` | Persil frais | `saltG` | 0.59 | 0.13 | sel CIQUAL 0,59 g incohérent avec le sodium de la même entrée (51,5 mg → 0,13 g) et avec USDA « Parsley, fresh » (56 mg → 0,14 g) ; valeur dérivée du sodium CIQUAL |
| `7qo3ht` | Vinaigre de cidre | `energyKcal` | 3.7 | 21 | énergie absente de CIQUAL ; USDA SR Legacy 173469 « Vinegar, cider » : 21 kcal/100 g |

## Valeurs particulières

- `carbohydrateG:trace` : 33
- `energyKcal:atwater` : 16
- `fiberG:trace` : 10
- `saltG:incoherent` : 17
- `saltG:sodium` : 10
- `sugarsG:trace` : 80

## Refs sans énergie

Énergie absente de CIQUAL ; décision de laisser `null` plutôt que d'inventer une valeur.

| ref | nom | source | champs null | raison |
|---|---|---|---|---|
| `ruhtax` | Agar-agar | ciqual | energyKcal, carbohydrateG, fiberG | énergie, glucides et fibres absents de CIQUAL ; épaississant utilisé en faible quantité |
| `hlihcc` | Champignon noir | ciqual | energyKcal, carbohydrateG, fiberG | énergie, glucides et fibres absents ; pesé sec puis réhydraté, impact limité |
| `2a0lnj` | gousse de vanille | ciqual | energyKcal, proteinG, carbohydrateG, sugarsG, fatG, saturatedFatG, fiberG | aucune macro ni énergie ; arôme utilisé en très faible quantité |
| `kt0wyw` | Estragon | ciqual | energyKcal, fatG | énergie et lipides absents ; herbe utilisée en petite quantité |

## Énergies dérivées par Atwater

Énergie absente de CIQUAL, dérivée par `4 P + 4 G + 9 L + 2 fibres` ; la confiance de la ligne est passée à C.

| ref | nom | code CIQUAL | champs null |
|---|---|---|---|
| `c88lz8` | Câpres | 11040 | — |
| `q6t705` | Ricotta | 19585 | — |
| `7cflkx` | Sirop d'agave | 31089 | saturatedFatG |
| `w9kkd2` | Zestes de citron séchés | 13125 | — |
| `z6hnb8` | Zestes d'orange | 13125 | — |
| `uja9ip` | Canneberge | 13113 | — |
| `cydiwr` | Feuille de citron combava | 13125 | — |
| `65cee288c5d4` | Framboises surgelées | 13136 | — |
| `rqmasf` | Fruits rouges | 13997 | — |
| `7la29q` | tamarin liquide | 13080 | — |
| `77ypth` | tamarin pâte | 13080 | — |
| `eyaozj` | Airelle | 13113 | — |
| `04loak` | Cerises Griottes | 13110 | — |
| `xm058a` | Cerises griottes (abats) | 13110 | — |
| `cc8tfg` | Kumquat | 13549 | — |
| `s60hol` | Tomate séchée | 20189 | — |

## Écarts Atwater attendus

Ces lignes ne déclenchent pas d'avertissement Atwater : l'écart est documenté.

| ref | nom | raison |
|---|---|---|
| `7qo3ht` | Vinaigre de cidre | vinaigre de cidre : l'acide acétique (~3 kcal/g) n'est pas dans Atwater ; 21 kcal issues d'USDA |
| `n818be` | vanille extrait concentré | extrait de vanille alcoolisé : l'alcool (7 kcal/g) n'est pas dans Atwater |
| `judtle` | Vin Blanc | vin blanc : l'alcool (7 kcal/g) n'est pas dans Atwater |
| `5le7rm` | Gomme de xanthane | gomme xanthane : glucides principalement non digestibles, Atwater surestime |
| `h4obe8` | Madère | madère : l'alcool (7 kcal/g) n'est pas dans Atwater |
| `dugplg` | Marsala ou extrait d'amandes | marsala : l'alcool (7 kcal/g) n'est pas dans Atwater |

## Sel/sodium — écarts acceptés

Le sel CIQUAL est conservé ; l'écart avec le sel dérivé du sodium (`sodium × 2,5 / 1000`) est documenté et accepté.

| ref | nom | code | sel CIQUAL | sel via sodium | raison |
|---|---|---|---:|---:|---|
| `nnkg8f` | Aneth aromatique | 11093 | 0.15 | 0.0675 | écart 0,08 g/100 g ; herbe utilisée en petite quantité, impact négligeable |
| `0tpvue` | Mascarpone | 19584 | 0.13 | 0.0805 | écart 0,05 g/100 g ; impact négligeable sur une portion |
| `q6t705` | Ricotta | 19585 | 0.27 | 0.205 | écart 0,065 g/100 g ; impact négligeable sur une portion |
| `ekw33n` | Eau gazeuse | 18046 | 0.0097 | 0.0355 | écart 0,026 g/100 g ; boisson, les deux valeurs restent faibles |
| `8y3ngp` | Petits pois surgelés | 20084 | 0.18 | 0.0875 | écart 0,09 g/100 g ; légume, impact négligeable |
| `0tlmi4` | Écorce d'orange séchée  | 31021 | 0.1 | 0.0675 | écart 0,03 g/100 g ; écorce séchée utilisée en petite quantité |
| `r6q0pt` | Jus de pomme | 2074 | 0.022 | 0.0333 | écart 0,01 g/100 g ; boisson, impact négligeable |
| `q28bck` | Oignon en poudre | 20180 | 0.053 | 0.425 | écart 0,37 g/100 g mais ~0,02 g sur une cuillère ; les deux valeurs sont plausibles, vérification étiquette indisponible |
| `s80bet` | Soda au Gingembre - Ginger Beer | 18026 | 0.0067 | 0.091 | écart 0,084 g/100 ml ; les deux valeurs restent faibles, pas d'erreur d'unité identifiable |
| `2y941t` | Haricots plats | 20269 | 0.035 | 0.005 | écart 0,03 g/100 g ; légume, impact négligeable |
| `m42cma` | Pâte à pain | 37001 | 1.31 | 1.575 | écart 0,27 g/100 g ; les deux valeurs sont dans la plage d'une pâte salée |
| `t5cuz3` | Sweet Chili Sauce | 11163 | 3.4 | 1.015 | sauce réellement salée, 3,4 g/100 g plausible ; proxy sweet chili assumé |
| `cq437o` | yaourt de brebis | 19882 | 0.13 | 0.1 | écart 0,03 g/100 g ; impact négligeable sur une portion |
| `ngl32x` | Cabillaud (poisson) | 26043 | 0.23 | 0.163 | écart 0,07 g/100 g ; poisson, impact négligeable |
| `sg5bm9` | Guacamole | 25620 | 1.08 | 1.3575 | écart 0,28 g/100 g ; les deux valeurs sont dans la plage d'un guacamole préemballé, sel CIQUAL conservé |
| `nev77b` | Orange confite | 31021 | 0.1 | 0.0675 | écart 0,03 g/100 g ; fruit confit utilisé en petite quantité, impact négligeable |
| `yq993x` | Saumon (poisson) | 26036 | 0.16 | 0.1135 | écart 0,05 g/100 g ; poisson, impact négligeable sur une portion |

## Sel/sodium — écarts non tranchés

Aucun.

## Refs exclues du seed

| ref | nom | méthode | raison |
|---|---|---|---|
| `j40pyf` | Ras el hanout | unmapped | mélange d'épices absent de CIQUAL |
| `q33x0k` | Confiture de chataigne (sans sucre) | unmapped | version sans sucre absente ; 15013 sucrée = écart fort |
| `kjh2pu` | cumin, piment, sel, poivre | unmapped | mélange libre cumin/piment/sel/poivre, proportions inconnues ; sel ajouté |
| `xqmcoe` | curry feuilles | unmapped | feuilles de curry fraîches absentes de CIQUAL ; la poudre de curry est un autre aliment |
| `dukizx` | Colorants alimentaires | unmapped | additifs colorants ; apport nutritionnel non mesuré |
| `ljin96` | garam  massala | unmapped | mélange d'épices absent de CIQUAL ; doublon de 1akmaa |
| `1akmaa` | Garam Masala | unmapped | mélange d'épices absent de CIQUAL ; doublon de ljin96 |
| `effe0c` | Liquid smoke | unmapped | arôme de fumée ; composition nutritionnelle non documentée |
| `wkp8a0` | papier cuisson | unmapped | matériau non alimentaire ; aucun apport nutritionnel |
| `1yqgar` | Shizo vert | unmapped | shiso (perpilla) absent de CIQUAL ; herbe fraîche en bottes |
| `9fa412` | Verveine | unmapped | verveine absente de CIQUAL ; infusion, apport négligeable |
| `b624uv` | Aquafaba - jus de pois chiche | unmapped | aquafaba (liquide de cuisson de pois chiches) absent de CIQUAL |
| `wr5x7u` | asa foetida | unmapped | asa foetida (résine-épice) absente de CIQUAL ; usage en pincée |
| `x0ewxp` | Bouquet garni | unmapped | bouquet garni : mélange d'herbes sans proportions, retiré du plat |
| `9tn9mn` | Gomme de guar | unmapped | gomme de guar absente de CIQUAL ; épaississant, quantité négligeable |
| `5muly5` | Graines de nigelle | unmapped | nigelle absente de CIQUAL ; espèce sans équivalent proche |
| `do20ro` | orties | unmapped | ortie absente de CIQUAL ; légume-feuille sans entrée |
| `wxocup` | Zaatar (zathar) | unmapped | mélange thym/sésame/sumac absent de CIQUAL ; aucun proxy acceptable |
| `gjww01` | Brie-Beaufort | unmapped | entrée composite Brie-Beaufort ; deux fromages distincts, aucun mapping unique ; Beaufort existe en dar9kl |
| `3siurf` | Colorants alimentaires en poudre | unmapped | additif sans apport nutritionnel documenté ; absent de CIQUAL |
| `vfk7w4` | Coque (fruits de mer) | unmapped | seule entrée CIQUAL cuite (10034, sel 0,96 g/100 g) ; règle « entrée cuite avec sel ajouté jamais utilisée » ; aucune entrée crue |
| `oyfglz` | Genévrier | unmapped | baies de genièvre absentes de CIQUAL ; aucun proxy acceptable |
| `2ik9h7` | Pandan | unmapped | pandan (feuilles ou poudre) absent de CIQUAL ; l'extrait de pandan krizq0 est un autre produit |
| `qf36yq` | Sept épices libanais | unmapped | mélange d'épices libanais absent de CIQUAL ; aucun proxy unique |

## Avertissements (0)

Aucun.

## Erreurs (0)

Aucune.
