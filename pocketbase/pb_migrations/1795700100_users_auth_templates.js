/// <reference path="../pb_data/types.d.ts" />

// Emails transactionnels de `users` — reset, vérification et OTP.
//
// Les templates du snapshot pointaient vers les routes de l'admin PocketBase
// (`{APP_URL}/_/#/auth/...`) : un lien de récupération atterrissait donc dans
// l'Admin UI, pas dans la SPA. On repointe vers les routes SPA et on réécrit
// les emails en français.
//
// OTP : code à 8 chiffres valable 180 s, `{OTP}` UNIQUEMENT — aucun `{OTP_ID}`,
// aucun lien magique. Le code se saisit dans la modale d'authentification.
//
// Les templates utilisent `{APP_URL}` ; les hooks JSVM continuent d'utiliser
// `ENKA_BASE_URL` (URLS construites côté serveur, pas de substitution PB).
//
// Down : restauration des templates anglais du snapshot 1791277647.
//
// Les mutations portent sur les sous-structures de la collection (goja expose
// les champs adressables du struct Go) ; `app.save(users)` persiste l'ensemble.

const OTP_SUBJECT_FR = "Votre code de connexion enka-cookbook";
const OTP_BODY_FR =
  "<p>Bonjour,</p>\n<p>Voici votre code de connexion enka-cookbook :</p>\n<p style=\"font-size:28px;font-weight:bold;letter-spacing:4px;\">{OTP}</p>\n<p>Il est valable 3 minutes. Ne le partagez avec personne.</p>\n<p><i>Si vous n'avez pas demandé ce code, vous pouvez ignorer cet email.</i></p>\n<p>\n  À bientôt,<br/>\n  {APP_NAME}\n</p>";

const RESET_SUBJECT_FR = "Réinitialisez votre mot de passe enka-cookbook";
const RESET_BODY_FR =
  "<p>Bonjour,</p>\n<p>Vous avez demandé à réinitialiser le mot de passe de votre compte enka-cookbook.</p>\n<p>Cliquez sur le bouton ci-dessous pour choisir un nouveau mot de passe :</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/reset-password?token={TOKEN}\" target=\"_blank\" rel=\"noopener\">Définir mon mot de passe</a>\n</p>\n<p>Ce lien est valable 30 minutes.</p>\n<p><i>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.</i></p>\n<p>\n  À bientôt,<br/>\n  {APP_NAME}\n</p>";

const VERIFY_SUBJECT_FR = "Vérifiez votre adresse email enka-cookbook";
const VERIFY_BODY_FR =
  "<p>Bonjour,</p>\n<p>Merci d'avoir rejoint enka-cookbook.</p>\n<p>Cliquez sur le bouton ci-dessous pour confirmer votre adresse email :</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/verify-email?token={TOKEN}\" target=\"_blank\" rel=\"noopener\">Vérifier mon adresse</a>\n</p>\n<p><i>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.</i></p>\n<p>\n  À bientôt,<br/>\n  {APP_NAME}\n</p>";

const OTP_SUBJECT_EN = "OTP for {APP_NAME}";
const OTP_BODY_EN =
  "<p>Hello,</p>\n<p>Your one-time password is: <strong>{OTP}</strong></p>\n<p><i>If you didn't ask for the one-time password, you can ignore this email.</i></p>\n<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>";

const RESET_SUBJECT_EN = "Reset your {APP_NAME} password";
const RESET_BODY_EN =
  "<p>Hello,</p>\n<p>Click on the button below to reset your password.</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/_/#/auth/confirm-password-reset/{TOKEN}\" target=\"_blank\" rel=\"noopener\">Reset password</a>\n</p>\n<p><i>If you didn't ask to reset your password, you can ignore this email.</i></p>\n<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>";

const VERIFY_SUBJECT_EN = "Verify your {APP_NAME} email";
const VERIFY_BODY_EN =
  "<p>Hello,</p>\n<p>Thank you for joining us at {APP_NAME}.</p>\n<p>Click on the button below to verify your email address.</p>\n<p>\n  <a class=\"btn\" href=\"{APP_URL}/_/#/auth/confirm-verification/{TOKEN}\" target=\"_blank\" rel=\"noopener\">Verify</a>\n</p>\n<p>\n  Thanks,<br/>\n  {APP_NAME} team\n</p>";

function applyTemplates(app, otpSubject, otpBody, resetSubject, resetBody, verifySubject, verifyBody) {
  const users = app.findCollectionByNameOrId("users");

  users.otp.enabled = true;
  users.otp.duration = 180;
  users.otp.length = 8;
  users.otp.emailTemplate.subject = otpSubject;
  users.otp.emailTemplate.body = otpBody;

  users.resetPasswordTemplate.subject = resetSubject;
  users.resetPasswordTemplate.body = resetBody;

  users.verificationTemplate.subject = verifySubject;
  users.verificationTemplate.body = verifyBody;

  return app.save(users);
}

migrate(
  (app) =>
    applyTemplates(
      app,
      OTP_SUBJECT_FR,
      OTP_BODY_FR,
      RESET_SUBJECT_FR,
      RESET_BODY_FR,
      VERIFY_SUBJECT_FR,
      VERIFY_BODY_FR,
    ),
  (app) =>
    applyTemplates(
      app,
      OTP_SUBJECT_EN,
      OTP_BODY_EN,
      RESET_SUBJECT_EN,
      RESET_BODY_EN,
      VERIFY_SUBJECT_EN,
      VERIFY_BODY_EN,
    ),
);
