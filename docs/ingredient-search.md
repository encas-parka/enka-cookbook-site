# Recherche d'ingrédients — prévention des doublons

La recherche du catalogue `ingredients` ne compare plus les noms bruts avec
fuzzysort. Elle utilise un moteur par tokens, dans
`svelte-app/src/lib/utils/ingredient-search.ts`, branché sur les trois méthodes
de `RecipeDataStore` :

- `searchIngredientsFuzzy` — liste de l'éditeur de recette
  (`RecipeIngredientsEditor`) ;
- `findSimilarIngredients` — garde anti-doublon de la modale de création
  (`CreateIngredientModal`) ;
- `searchIngredients` — recherche sans surlignage, même moteur.

fuzzysort reste utilisé pour les recettes, le matériel, l'autocomplétion
générique et les produits ; il n'est plus utilisé pour les ingrédients.

## Objectif

L'utilisateur pense en mots, en pluriels et en produits. Une comparaison de
caractères rate « choux fleur » (tiret + pluriel), « semoules » (pluriel),
« œufs » (ligature) ou « citron jus » (ordre des mots), et le laisse créer un
doublon. Le moteur normalise les deux côtés de la comparaison, puis apparie
token par token.

## Pipeline

1. **fold** — ligatures développées (`œ` → `oe`), accents retirés, casse
   neutralisée, ponctuation (tirets, apostrophes, parenthèses) remplacée par
   des espaces. La forme normalisée n'est jamais affichée.
2. **tokens** — découpage, retrait des mots vides (`de`, `du`, `d`, `la`,
   `le`, `les`, `à`, `au`, `aux`, `en`, `et`, `ou`), stem naïf du pluriel
   `s`/`x` final au-delà de 4 lettres (`choux` → `chou`, `semoules` →
   `semoule`). Une requête réduite à un mot vide reste cherchable.
3. **appariement** — égalité de stem (1,0) > préfixe (0,85) > requête plus
   longue d'un caractère (0,7) > faute de frappe simple (0,55 : Levenshtein 1,
   même initiale, tokens d'au moins 4 lettres).
4. **union** — dès qu'un token de la requête est reconnu, le nom est candidat.
   Un token non couvert fait baisser la couverture, mais n'élimine pas le
   résultat. C'est le compromis « trop afficher plutôt que ne rien trouver ».
5. **score** — couverture (55 %) + position du mot dans le nom (20 %) +
   exactitude de l'ensemble (20 %) + ordre (5 %). La couverture est la somme
   des qualités d'appariement divisée par le nombre de tokens de la requête.
6. **tri** — score décroissant, puis concision (moins le nom a de tokens,
   mieux c'est), puis ordre alphabétique.
7. **surlignage** — les mots du nom original couverts par la requête sont
   entourés de `<mark>` ; les séparateurs restent visibles et le texte est
   échappé avant l'injection HTML.

## Exemples mesurés sur le catalogue réel

| Requête | Premier résultat | Comportement |
|---|---|---|
| `choux fleur` | Chou-fleur | tiret + pluriel |
| `semoules` | Semoule de riz | les sept semoules remontent |
| `oeufs` | Oeuf | pluriel |
| `pommes de terre` | Pomme de terre | pluriel + mot vide |
| `citron jus` | Jus de citron | ordre des mots |
| `levure boulangere` | Levure boulangère | puis Levure de boulanger, Levure fraîche de boulanger ; Levure fraîche et Levure chimique plus bas |
| `huile d'olive vierge` | huile d'olive | « vierge » absent du catalogue ; les autres huiles suivent |
| `tomate pelé` | Tomate | « pelé » absent ; toutes les entrées tomate suivent |
| `chou fler` | Chou-fleur | faute de frappe simple |
| `ognons` | Oignon | ne propose pas Rognon (initiale différente) |

## Limites assumées

- Pas de fallback fuzzysort : un fragment interne (`itron` → Citron) ou une
  faute de plus d'un caractère ne sont plus couverts. Les cas réels de doublon
  (pluriel, tiret, ligature, ordre) le sont.
- Pluriels irréguliers non traités (`chevaux` → `chevau`) : aucun ingrédient
  du catalogue n'est concerné.
- L'union affiche plus de résultats sur les requêtes larges (`choux fleur`
  remonte les autres choux et les entrées contenant « fleur »). Le tri et la
  limite (50 dans l'éditeur, 5 dans la modale) bornent l'affichage.
- Coût mesuré : environ 4 ms par recherche sur 845 entrées. Si le catalogue
  grossit beaucoup, précalculer les tokens des noms au chargement.

## Tests

- `svelte-app/src/lib/utils/__tests__/ingredient-search.test.ts` — moteur pur :
  normalisation, pluriels, ordre, fautes, union, tri, surlignage échappé.
- `svelte-app/src/lib/components/recipeEdit/__tests__/RecipeIngredientsEditor.test.ts`
  — variante saisie puis sélection.
- `svelte-app/src/lib/components/recipeEdit/__tests__/CreateIngredientModal.test.ts`
  — garde anti-doublon sur variante plurielle.
