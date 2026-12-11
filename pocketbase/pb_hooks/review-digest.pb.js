/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : résumé quotidien des avis sur les recettes (cron 07:00).
 *
 * Handler mince : la logique d'orchestration vit dans
 * `lib/review-digest-runner.js` (faux app/mailer sous Vitest), la sélection et
 * la construction dans `lib/review-digest.js`. Contrats et exploitation :
 * `docs/avis-et-notes.md` § Résumé quotidien ; décision :
 * `docs/adr/0013-recipe-reviews.md`.
 *
 * `ENKA_REVIEW_DIGEST_ENABLED=1` est requis : un serveur de dev ne doit jamais
 * envoyer d'emails réels, et le flag permet aussi de couper le cron sans
 * retirer le hook. Sans le flag, sortie immédiate — aucun helper chargé,
 * aucune lecture de la base.
 *
 * Les helpers sont chargés DANS le handler : les handlers JSVM sont sérialisés
 * puis rejoués isolément (`require(__hooks + "/lib/…")`).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

cronAdd("review_digest", "0 7 * * *", function () {
  if ($os.getenv("ENKA_REVIEW_DIGEST_ENABLED") !== "1") return;

  var runner = require(__hooks + "/lib/review-digest-runner.js");
  var digest = require(__hooks + "/lib/review-digest.js");
  var emailTemplates = require(__hooks + "/lib/email-templates.js");
  var mailer = require(__hooks + "/lib/mailer.js");

  runner.runReviewDigest({
    app: $app,
    mailer: mailer,
    digest: digest,
    baseUrl: emailTemplates.getBaseUrl(),
    now: new Date().toISOString(),
    enabled: true,
  });
});
