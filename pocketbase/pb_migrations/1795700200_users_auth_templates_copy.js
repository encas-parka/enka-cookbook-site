/// <reference path="../pb_data/types.d.ts" />

// Retouche de copie des emails de récupération : boutons courts, alignés sur
// les actions de l'app. Les templates eux-mêmes viennent de 1795700100 ; cette
// migration ne change que les libellés d'action.
//
// Down : restauration des libellés précédents.

const RESET_BODY =
  "<p>Bonjour,</p>\n<p>Vous avez demandé à réinitialiser le mot de passe de votre compte enka-cookbook.</p>\n<p>Cliquez sur le bouton ci-dessous pour choisir un nouveau mot de passe :</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/reset-password?token={TOKEN}\" target=\"_blank\" rel=\"noopener\">Réinitialiser</a>\n</p>\n<p>Ce lien est valable 30 minutes.</p>\n<p><i>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.</i></p>\n<p>\n  À bientôt,<br/>\n  {APP_NAME}\n</p>";

const VERIFY_BODY =
  "<p>Bonjour,</p>\n<p>Merci d'avoir rejoint enka-cookbook.</p>\n<p>Cliquez sur le bouton ci-dessous pour confirmer votre adresse email :</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/verify-email?token={TOKEN}\" target=\"_blank\" rel=\"noopener\">Vérifier</a>\n</p>\n<p><i>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.</i></p>\n<p>\n  À bientôt,<br/>\n  {APP_NAME}\n</p>";

const RESET_BODY_PREVIOUS =
  "<p>Bonjour,</p>\n<p>Vous avez demandé à réinitialiser le mot de passe de votre compte enka-cookbook.</p>\n<p>Cliquez sur le bouton ci-dessous pour choisir un nouveau mot de passe :</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/reset-password?token={TOKEN}\" target=\"_blank\" rel=\"noopener\">Définir mon mot de passe</a>\n</p>\n<p>Ce lien est valable 30 minutes.</p>\n<p><i>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.</i></p>\n<p>\n  À bientôt,<br/>\n  {APP_NAME}\n</p>";

const VERIFY_BODY_PREVIOUS =
  "<p>Bonjour,</p>\n<p>Merci d'avoir rejoint enka-cookbook.</p>\n<p>Cliquez sur le bouton ci-dessous pour confirmer votre adresse email :</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/verify-email?token={TOKEN}\" target=\"_blank\" rel=\"noopener\">Vérifier mon adresse</a>\n</p>\n<p><i>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.</i></p>\n<p>\n  À bientôt,<br/>\n  {APP_NAME}\n</p>";

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.resetPasswordTemplate.body = RESET_BODY;
    users.verificationTemplate.body = VERIFY_BODY;
    return app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.resetPasswordTemplate.body = RESET_BODY_PREVIOUS;
    users.verificationTemplate.body = VERIFY_BODY_PREVIOUS;
    return app.save(users);
  },
);
