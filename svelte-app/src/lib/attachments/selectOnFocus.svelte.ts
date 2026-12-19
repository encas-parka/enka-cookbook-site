import type { Attachment } from "svelte/attachments";

/**
 * Sélectionne tout le contenu d'un champ à son focus.
 *
 * Pour une saisie numérique courte : cliquer ou tabuler puis taper remplace
 * la valeur au lieu de l'insérer à côté. À poser sur tout
 * `input[type="number"]` focusable : `{@attach selectOnFocus}`.
 */
export const selectOnFocus: Attachment<HTMLInputElement> = (node) => {
  function handleFocus() {
    node.select();
  }

  node.addEventListener("focus", handleFocus);
  return () => node.removeEventListener("focus", handleFocus);
};
