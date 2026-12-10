/**
 * Issue de la passe d'initialisation d'un scope dépassable.
 *
 * L'epoch est une préoccupation LOCALE des stores event-scoped : le noyau
 * db-sync ne reçoit qu'un mandat opaque et une issue de passe. Le couple
 * `{ epoch, outcome }` et sa garde vivent ici, une seule fois, pour que deux
 * stores ne puissent pas diverger sur la façon de reconnaître leur passe.
 */
import type { PassOutcome } from "$lib/db-sync/pb-sync";

export interface InitPass {
  epoch: number;
  outcome: PassOutcome | null;
}

export function startInitPass(epoch: number): InitPass {
  return { epoch, outcome: null };
}

/** Une passe dépassée ne pose ni verdict ni erreur sur le scope courant. */
export function currentInitPass(
  pass: InitPass | null,
  epoch: number,
): InitPass | null {
  return pass?.epoch === epoch ? pass : null;
}
