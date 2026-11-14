# 08 — Résumé quotidien par email

Type: feat · Status: closed · Blocked by: 01, 02

## But

Envoyer un email quotidien unique par auteur, regroupant les nouveaux avis sur ses recettes, opt-in, avec curseur et flag d'environnement.

## Fichiers

- `pocketbase/pb_hooks/review-digest.pb.js` (nouveau, handler cron mince)
- `pocketbase/pb_hooks/lib/review-digest.js` (ticket 02, fonctions pures)
- `pocketbase/pb_hooks/lib/review-digest-runner.js` (nouveau : orchestration testable recevant `app`, `mailer`, `now`, `env`)
- `svelte-app/src/lib/db-sync/__tests__/review-digest-runner.test.ts` (nouveau, faux app/mailer)
- `pocketbase/pb_hooks/lib/email-templates.js` : exporter `getBaseUrl` (une ligne) pour le handler
- `docs/pocketbase_collections.md` § hooks/cron si nécessaire

## Comportement

- Cron `cronAdd("review_digest", "0 7 * * *", handler)` ; identifiant stable, handler mince.
- Flag `ENKA_REVIEW_DIGEST_ENABLED=1` : sans lui, le handler sort immédiatement (dev sans emails réels).
- Pour chaque utilisateur `notifyRecipeReviews = true` avec email réel :
  - avis créés depuis `recipeReviewsNotifiedAt` sur les recettes `createdBy = user.id` ;
  - exclure les avis de l'utilisateur lui-même ;
  - grouper par recette (`selectReviewsForDigest`, `groupReviewsForDigest`) ;
  - aucun avis → pas d'email, curseur avancé au début du run ;
  - sinon, un seul email (`buildReviewDigestEmail`, `mailer.sendEmail`), puis curseur avancé au début du run ;
  - échec SMTP → curseur non avancé (au moins une fois).
- Utiliser `getBaseUrl` (exporté depuis `email-templates.js`), `escapeHtml` et le mailer existants. Ne pas envoyer aux comptes de migration sans email.
- Le handler charge ses helpers par `require(__hooks + "/lib/...")` dans le handler ; ES5.
- Factoriser l'orchestration dans `review-digest-runner.js`, testable avec un faux `app` et un faux `mailer`, pour prouver : préférence off → pas d'email, curseur avancé ; aucun avis → pas d'email, curseur avancé ; échec mailer → curseur non avancé ; avis de l'auteur exclu.
- Deux formes d'échec du mailer à couvrir : `sendEmail` retourne `{ ok: false }` sur erreur d'envoi, et `getSenderAddress` peut **lever** une `InternalServerError` hors du `try` de `sendEmail`. Dans les deux cas, le curseur ne bouge pas et le résumé repart le lendemain.

## Critères

- [x] Cron enregistré (vérifiable par `GET /api/crons` en superuser ou par le log de démarrage), flag d'environnement effectif.
- [x] Un seul email par auteur et par jour, groupé par recette.
- [x] Curseur avancé sur succès et sur absence d'avis, pas sur échec SMTP.
- [x] Avis de l'auteur exclus ; comptes sans email ignorés.
- [x] Tests purs + probe mince verts ; pas de SMTP réel.
- [x] Check complet vert.
- [x] Commit path-scoped.

## Validation

```sh
cd svelte-app && bunx vitest run src/lib/db-sync/__tests__/review-digest-runner.test.ts
bun run check
```

Log : `/tmp/agents/tests-reviews-digest.log`.

## Revue

- S-F6 (revue du 14-11) : en-têtes du digest (handler et runner) renvoyant à `docs/pocketbase_collections.md` § Résumé quotidien et à `docs/adr/0013-recipe-reviews.md` — aucun changement de comportement (`be2463b3`).
