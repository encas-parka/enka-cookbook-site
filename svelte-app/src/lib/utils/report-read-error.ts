import { toastService } from "$lib/services/toast.service.svelte";
import { describeSyncError } from "./sync-error-messages";

export interface ReportReadErrorOptions {
  /** Contexte de diagnostic, préfixe du log console (ex. `EditDocumentPage.load`). */
  context?: string;
}

/**
 * Point d'entrée d'un échec de lecture : traduit par le canal de
 * synchronisation (ce que l'utilisateur voit vient du cache), jamais par le
 * vocabulaire d'écriture — un chargement raté n'a rien enregistré parce qu'il
 * n'enregistrait rien.
 *
 * Le détail technique reste en console. Comme pour une écriture, le message
 * est rendu pour l'affichage inline éventuel.
 */
export function reportReadError(
  err: unknown,
  options: ReportReadErrorOptions = {},
): string {
  const message = describeSyncError(err);

  console.error(options.context ? `[read:${options.context}]` : "[read]", err);
  toastService.error(message);

  return message;
}
