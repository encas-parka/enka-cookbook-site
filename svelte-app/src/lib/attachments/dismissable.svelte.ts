import type { Attachment } from "svelte/attachments";

export interface DismissableOptions {
  /** Appelé sur un pointerdown extérieur ou sur Échap. */
  onDismiss: () => void;
  /**
   * Élément à refocaliser après Échap. Un sélecteur est cherché dans le nœud ;
   * un résolveur permet de viser un déclencheur hors du nœud.
   */
  returnFocusTo?: string | (() => HTMLElement | null | undefined);
}

/**
 * Ferme un disclosure (menu, popover) sur clic extérieur ou Échap.
 *
 * À attacher conditionnellement à l'ouverture :
 * `{@attach open && dismissable(...)}`. Après Échap, le focus revient au
 * déclencheur — indispensable pour le clavier.
 */
export function dismissable(
  options: DismissableOptions,
): Attachment<HTMLElement> {
  return (node) => {
    function handlePointerDown(event: PointerEvent) {
      if (node.contains(event.target as Node)) return;
      options.onDismiss();
    }

    function handleKeydown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      options.onDismiss();

      const target =
        typeof options.returnFocusTo === "function"
          ? options.returnFocusTo()
          : options.returnFocusTo
            ? node.querySelector<HTMLElement>(options.returnFocusTo)
            : null;
      target?.focus();
    }

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeydown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeydown);
    };
  };
}
