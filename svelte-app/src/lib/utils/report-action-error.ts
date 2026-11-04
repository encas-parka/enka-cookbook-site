import { toastService } from "$lib/services/toast.service.svelte";
import { describeActionError } from "./sync-error-messages";

export interface ReportActionErrorOptions {
  /**
   * Message métier du domaine de l'erreur (`undefined` = pas la sienne).
   * Même contrat que `resolveMaterielWriteError` : un résolveur qui ne
   * reconnaît rien laisse la classification décider.
   */
  resolveDomainMessage?: (err: unknown) => string | undefined;
  /** Contexte de diagnostic, préfixe du log console (ex. `ProductModalState`). */
  context?: string;
}

/**
 * Point d'entrée unique d'un échec d'action : traduit, affiche un toast et
 * rend le message pour l'affichage inline (`state.error`).
 *
 * Ordre de résolution : message métier du domaine, puis classification de
 * transport, puis repli action. Le texto de l'erreur n'atteint jamais l'écran ;
 * le détail technique reste en console pour le diagnostic.
 *
 * Ne pas appeler pour un refus de validation locale : ce n'est pas un échec,
 * le message adressé à l'utilisateur porte l'information (`toastService.error`
 * direct).
 */
export function reportActionError(
  err: unknown,
  options: ReportActionErrorOptions = {},
): string {
  const message =
    options.resolveDomainMessage?.(err) ?? describeActionError(err);

  console.error(
    options.context ? `[action:${options.context}]` : "[action]",
    err,
  );
  toastService.error(message);

  return message;
}
