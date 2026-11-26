/**
 * Recherche d'ingrédients du catalogue — prévention des doublons.
 *
 * Principe : on ne compare pas les noms bruts. On normalise la requête et les
 * noms (ligatures, accents, casse, ponctuation), on découpe en tokens, on
 * neutralise le pluriel s/x, puis on apparie token par token.
 *
 * La recherche est une UNION : dès qu'un token de la requête est reconnu dans
 * un nom, le nom est candidat. Les tokens non couverts font baisser la
 * couverture, donc le score, mais n'éliminent pas le résultat. C'est le
 * compromis « trop afficher plutôt que ne rien trouver » : un nom qui couvre
 * deux mots sur trois reste visible, derrière ceux qui couvrent tout.
 *
 * Le catalogue réel sert de cas d'école : « choux fleur » → Chou-fleur,
 * « semoules » → les semoules, « oeufs » → Oeuf, « levure boulangere » → les
 * levures de boulanger puis les autres levures, « huile d'olive vierge » →
 * huile d'olive puis les autres huiles.
 */

import type {
  FuzzyIngredientResult,
  Ingredient,
} from "$lib/types/recipes.types";

/** Mots vides ignorés dans la comparaison, sauf si la requête n'en a pas d'autres. */
const STOPWORDS = new Set([
  "de",
  "du",
  "des",
  "d",
  "l",
  "le",
  "la",
  "les",
  "a",
  "au",
  "aux",
  "en",
  "et",
  "ou",
]);

/** Un mot (lettres/chiffres) ou un séparateur (tirets, apostrophes, parenthèses). */
const WORD_PATTERN = /[\p{L}\p{N}]+|[^\p{L}\p{N}]+/gu;

/**
 * Forme de comparaison : ligatures développées, accents retirés, casse
 * neutralisée, ponctuation remplacée par des espaces.
 *
 * La forme n'est jamais affichée — seul le nom original l'est.
 */
export function foldIngredientText(value: string): string {
  return value
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Pluriel naïf : s/x final retiré au-delà de 4 lettres (choux → chou). */
function stemIngredientToken(token: string): string {
  if (token.length > 4 && (token.endsWith("s") || token.endsWith("x"))) {
    return token.slice(0, -1);
  }
  return token;
}

/**
 * Tokens de comparaison d'une chaîne. Les mots vides sont retirés s'il reste
 * des tokens utiles ; une requête réduite à un mot vide (« a », « de ») reste
 * cherchable.
 */
export function tokenizeIngredientText(value: string): string[] {
  const all = foldIngredientText(value)
    .split(" ")
    .filter(Boolean)
    .map(stemIngredientToken);
  const useful = all.filter((token) => !STOPWORDS.has(token));
  return useful.length > 0 ? useful : all;
}

/** Distance de Levenshtein bornée — tolérance de frappe par token. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * Qualité d'appariement d'un token de requête à un token de nom.
 * Égalité de stem > préfixe > requête plus longue d'un caractère > faute de
 * frappe simple (même initiale, distance 1).
 */
function matchTokenScore(queryToken: string, nameToken: string): number {
  if (nameToken === queryToken) return 1;
  if (nameToken.startsWith(queryToken)) return 0.85;
  if (
    queryToken.startsWith(nameToken) &&
    queryToken.length - nameToken.length <= 1
  ) {
    return 0.7;
  }
  if (
    queryToken.length >= 4 &&
    nameToken.length >= 4 &&
    queryToken[0] === nameToken[0] &&
    editDistance(queryToken, nameToken) <= 1
  ) {
    return 0.55;
  }
  return 0;
}

interface NameScore {
  score: number;
  /** Départage des ex æquo : moins le nom a de tokens, mieux c'est. */
  concision: number;
}

/**
 * Score d'un nom pour une requête déjà tokenisée.
 *
 * - couverture : qualité cumulée des tokens reconnus / nombre de tokens requis ;
 * - position : un mot en début de nom vaut mieux qu'un mot en fin ;
 * - exactitude : la requête est exactement l'ensemble des tokens du nom ;
 * - ordre : les mots reconnus sont dans le même ordre que dans le nom.
 */
function scoreIngredientName(
  queryTokens: string[],
  name: string,
): NameScore | null {
  const nameTokens = tokenizeIngredientText(name);
  if (nameTokens.length === 0) return null;

  let coverageSum = 0;
  let positionSum = 0;
  let matched = 0;
  let lastIndex = -1;
  let ordered = 0;

  for (const queryToken of queryTokens) {
    let best = 0;
    let bestIndex = -1;
    for (let index = 0; index < nameTokens.length; index++) {
      const local = matchTokenScore(queryToken, nameTokens[index]);
      if (local > best) {
        best = local;
        bestIndex = index;
      }
    }
    if (best === 0) continue;
    coverageSum += best;
    positionSum += Math.max(0.4, 1 - 0.15 * bestIndex);
    matched++;
    if (bestIndex > lastIndex) {
      ordered++;
      lastIndex = bestIndex;
    }
  }

  if (matched === 0) return null;

  const coverage = coverageSum / queryTokens.length;
  const position = positionSum / queryTokens.length;
  const order = matched > 1 ? ordered / matched : 1;
  const exact =
    matched === queryTokens.length &&
    nameTokens.length === queryTokens.length &&
    queryTokens.every((token) => nameTokens.includes(token));

  const score =
    0.55 * coverage + 0.2 * position + (exact ? 0.2 : 0) + 0.05 * order;
  return { score, concision: 1 / nameTokens.length };
}

/** Échappe le HTML : le surlignage est injecté via {@html} côté composants. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isWordMatched(word: string, queryTokens: string[]): boolean {
  const folded = foldIngredientText(word);
  if (!folded) return false;
  const stemmed = stemIngredientToken(folded);
  if (STOPWORDS.has(stemmed)) return false;
  return queryTokens.some((token) => matchTokenScore(token, stemmed) > 0);
}

/**
 * Surligne les mots du nom original couverts par la requête. Les séparateurs
 * (tirets, apostrophes, parenthèses) restent visibles et le texte est échappé
 * avant l'injection des balises.
 */
export function highlightIngredientName(
  name: string,
  queryTokens: string[],
): string {
  if (queryTokens.length === 0) return escapeHtml(name);
  return name.replace(WORD_PATTERN, (chunk) => {
    const rendered = escapeHtml(chunk);
    if (!/^[\p{L}\p{N}]/u.test(chunk)) return rendered;
    return isWordMatched(chunk, queryTokens)
      ? `<mark>${rendered}</mark>`
      : rendered;
  });
}

export interface IngredientSearchOptions {
  /** Nombre maximum de résultats (0 = illimité). Défaut : 50. */
  limit?: number;
}

/**
 * Recherche les ingrédients du catalogue pour une requête libre.
 * Tri : score décroissant, puis concision, puis ordre alphabétique.
 */
export function searchIngredientCatalog(
  query: string,
  ingredients: readonly Ingredient[],
  options: IngredientSearchOptions = {},
): FuzzyIngredientResult[] {
  const queryTokens = tokenizeIngredientText(query);
  if (queryTokens.length === 0) return [];

  const scored: Array<{
    ingredient: Ingredient;
    score: number;
    concision: number;
  }> = [];

  for (const ingredient of ingredients) {
    const match = scoreIngredientName(queryTokens, ingredient.name);
    if (match) scored.push({ ingredient, ...match });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.concision - a.concision ||
      a.ingredient.name.localeCompare(b.ingredient.name, "fr"),
  );

  const limit = options.limit ?? 50;
  const limited = limit > 0 ? scored.slice(0, limit) : scored;

  return limited.map(({ ingredient, score }) => ({
    ingredient,
    score,
    highlighted: highlightIngredientName(ingredient.name, queryTokens),
  }));
}
