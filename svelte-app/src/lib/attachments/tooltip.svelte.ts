import type { Attachment } from "svelte/attachments";

export type TooltipPlacement = "top" | "bottom" | "left" | "right";

export interface TooltipOptions {
  /** Texte affiché ; c'est aussi le `data-tip` lu par daisyUI. */
  text: string;
  /** Côté du tooltip ; `top` par défaut. */
  placement?: TooltipPlacement;
}

/**
 * Affordance de pointeur daisyUI : pose `data-tip` et la paire
 * `tooltip tooltip-{placement}`, et retire les deux au démontage.
 *
 * Le nom accessible reste l'`aria-label` écrit par le composant : le tooltip
 * n'existe qu'au survol (masqué au pointeur grossier, `app.css`) et ne porte
 * jamais seul le nom. Le texte est relu à chaque réattachement — un libellé qui
 * change (favori, bascule de vue) met le tooltip à jour.
 *
 * Pour un déclencheur de menu, `ActionMenu` porte le placement par sa prop
 * `tooltipPlacement` ; cette primitive sert les contrôles simples.
 */
export function tooltip(options: TooltipOptions): Attachment<HTMLElement> {
  return (node) => {
    const placement = options.placement ?? "top";
    node.setAttribute("data-tip", options.text);
    node.classList.add("tooltip", `tooltip-${placement}`);

    return () => {
      node.removeAttribute("data-tip");
      node.classList.remove("tooltip", `tooltip-${placement}`);
    };
  };
}
