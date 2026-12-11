/**
 * Transport fictif pour la sonde runtime et les démonstrations locales.
 *
 * Même interface que `lib/mailer.js` (`sendBatch`) mais aucun SMTP n'est
 * contacté : chaque lot est consigné dans la sortie serveur avec un préfixe
 * stable, ce qui permet de compter les expéditions réelles déclenchées par
 * l'API. `ENKA_MAILINGS_DRY_RUN=1` est requis pour l'activer ; le hook ne
 * l'utilise jamais sans ce flag.
 *
 * Stimuli de la sonde : une adresse `fail@…` échoue individuellement, une
 * adresse `throw@…` fait lever une exception pour tout le lot (le runner doit
 * continuer avec les lots suivants).
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant).
 * Réelles contraintes JSVM : CJS, require(__hooks + …) dans le handler,
 * pas d'handler async ni d'état mutable partagé (docs/pocketbase_collections.md).
 */

function sendBatch(emails, senderName) {
  var results = [];
  for (var i = 0; i < emails.length; i++) {
    var email = emails[i] || {};
    var to = email.to || "";
    if (/^throw@/i.test(to)) {
      throw new Error("dry-run: exception de lot sur " + to);
    }
    if (/^fail@/i.test(to)) {
      console.log("[mailings][dry-run] FAIL to=" + to);
      results.push({ to: to, ok: false, error: "dry-run: échec simulé" });
      continue;
    }
    console.log(
      "[mailings][dry-run] SEND to=" + to + " subject=" + (email.subject || ""),
    );
    results.push({ to: to, ok: true });
  }
  console.log(
    "[mailings][dry-run] BATCH sender=" +
      (senderName || "mailings") +
      " recipients=" +
      emails.length,
  );
  return results;
}

// CommonJS export
module.exports = { sendBatch: sendBatch };
