# 02 — Domaine pur : agrégat et digest

Type: feat · Status: closed · Blocked by: none

## But

Écrire les modules purs partagés entre les hooks JSVM et les tests Vitest : calcul de l'agrégat, sélection et groupement du digest, construction de l'email. Aucune dépendance à PocketBase, aucun état mutable.

## Fichiers

- `pocketbase/pb_hooks/lib/review-stats.js` (nouveau)
- `pocketbase/pb_hooks/lib/review-digest.js` (nouveau)
- `svelte-app/src/lib/db-sync/__tests__/review-stats.test.ts` (nouveau)
- `svelte-app/src/lib/db-sync/__tests__/review-digest.test.ts` (nouveau)

## API

`review-stats.js` (CommonJS) :

- `computeRecipeStats(reviews)` → `{ ratingSum, ratingCount, reviewCount }`. `ratingCount` = avis avec `rating > 0` ; `ratingSum` = somme de ces notes ; `reviewCount` = nombre total d'avis, y compris sans note.

`review-digest.js` (CommonJS) :

- `selectReviewsForDigest(reviews, authorId, cursor)` → avis `created > cursor`, `createdBy != authorId` (les avis supprimés sont absents de l'entrée).
- `groupReviewsForDigest(reviews, recipes)` → groupes par recette, avec titre et fallback. Un avis dont la recette est absente est **ignoré** (la cascade supprime normalement ces avis ; le digest ne doit pas contenir de lien mort). Un titre manquant reçoit un libellé générique, documenté dans le module.
- `buildReviewDigestEmail(digest, options)` → `{ subject, html }` (ou `{ subject, text, html }`) : sujet singulier/pluriel, extrait du commentaire tronqué, échappement HTML, lien direct vers la recette, pied de page « Mon compte ». `options` porte `baseUrl` explicitement.

## Règles

- CommonJS, ES5 compatible (`var`, `function`, pas d'arrow/`let`/`const`/template literals) : ces modules sont chargés par le JSVM.
- Aucun accès à `$app`, `$os`, au mailer ou au DOM. Les entrées sont des objets simples.
- Ne pas lire `ENKA_BASE_URL` dans le module : le handler fournit `baseUrl`. Réutiliser `escapeHtml` de `pocketbase/pb_hooks/lib/email-templates.js` si le require reste pur ; sinon dupliquer la fonction d'échappement dans le module avec un test.
- Textes en français, ton existant des emails.
- Tests via `require()` du module réel, sur le modèle de `materiel-delete-guard.test.ts`.

## Critères

- [x] `computeRecipeStats` : notes 0, notes 1–5, mélange, aucun avis, `reviewCount` incluant les avis sans note.
- [x] `selectReviewsForDigest` : curseur, exclusion de l'auteur, avis supprimés absents.
- [x] `groupReviewsForDigest` : regroupement par recette, recette disparue, titre manquant.
- [x] `buildReviewDigestEmail` : sujet singulier/pluriel, extrait tronqué, échappement HTML, lien recette, pied de page.
- [x] Suites ciblées vertes + check complet.
- [x] Commit path-scoped.

## Validation

```sh
cd svelte-app && bunx vitest run src/lib/db-sync/__tests__/review-stats.test.ts src/lib/db-sync/__tests__/review-digest.test.ts
```

Log : `/tmp/agents/tests-reviews-domain.log`.
