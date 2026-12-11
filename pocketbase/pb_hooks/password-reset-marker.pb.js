/// <reference path="../pb_data/types.d.ts" />

/**
 * Hook : effacement du marqueur de compte migré à la confirmation d'un reset.
 *
 * `users.passwordResetRequired` est posé à vrai par l'import Appwrite (mot de
 * passe aléatoire, inconnu de l'utilisateur). Dès qu'un mot de passe est
 * réellement choisi via le lien de réinitialisation, le marqueur doit tomber.
 *
 * `onRecordConfirmPasswordResetRequest` se déclenche AVANT la sauvegarde par
 * défaut (`e.next()`), sur le record résolu par le jeton. Modifier le record en
 * mémoire ici suffit : la sauvegarde par défaut persiste le nouveau mot de
 * passe ET le marqueur à faux dans le même enregistrement.
 *
 * Portée `users` uniquement : `_superusers` n'a pas ce champ et suit un flux
 * d'administration distinct.
 *
 * Style local conservé par cohérence (goja accepte l'ES2020 courant) ;
 * contraintes réelles : CJS, require(__hooks + …) dans le handler, pas
 * d'handler async ni d'état mutable partagé. Aucun helper au top-level (les handlers
 * sont sérialisés puis rejoués isolément).
 */

onRecordConfirmPasswordResetRequest(function (e) {
  if (e.record) {
    e.record.set("passwordResetRequired", false);
  }
  e.next();
}, "users");
