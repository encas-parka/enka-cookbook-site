import type { PBAuthUser } from "$lib/services/pb-auth";

/**
 * Session pilotable pour la page compte. La page lit `globalState.user` ;
 * réassigner `user` simule un rafraîchissement de session (login OTP, reset
 * confirmé) sans passer par le vrai store.
 */
export const userPageSession = $state<{ user: PBAuthUser | null }>({
  user: null,
});
