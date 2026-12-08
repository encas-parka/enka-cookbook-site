/**
 * Vues de la modale d'authentification.
 *
 * Source unique : le store (`GlobalState`) et le composant `AuthModal` la
 * partagent sans que le store importe le composant. Un import de type pur est
 * effacé à la compilation, donc aucun cycle runtime (`check:cycles`).
 */
export type AuthView =
  "login" | "register" | "forgot" | "otp-request" | "otp-entry";
