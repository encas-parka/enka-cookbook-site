import type { Attachment } from "svelte/attachments";
import {
  computePopoverPosition,
  type PopoverAlign,
  type PopoverPlacement,
} from "$lib/utils/popover-position";

export interface PopoverAnchorOptions {
  /** Côté d'ouverture ; `top` par défaut. */
  placement?: PopoverPlacement;
  /** Alignement horizontal sur le déclencheur ; `start` par défaut. */
  align?: PopoverAlign;
  /** Écart déclencheur ↔ menu, en px. */
  offset?: number;
  /** Marge minimale avec les bords de la fenêtre, en px. */
  margin?: number;
}

/**
 * Ancre un menu (popover du top layer) au `<summary>` de son `<details>`.
 *
 * Le menu marqué vit hors du flux : `position: fixed` avec les coordonnées
 * calculées par `computePopoverPosition` (clamp horizontal, flip vertical). La
 * mesure a lieu en `requestAnimationFrame` — après le `showPopover()` posé par
 * `ActionMenu` au même flush, le menu du top layer a sa taille réelle. Un
 * `resize` remesure ; le cleanup retire l'écouteur et les coordonnées inline.
 *
 * À attacher conditionnellement à l'ouverture :
 * `{@attach open && popoverAnchor({ align: "start" })}`.
 */
export function popoverAnchor(
  options: PopoverAnchorOptions = {},
): Attachment<HTMLElement> {
  return (node) => {
    const trigger = node
      .closest("details")
      ?.querySelector<HTMLElement>("summary");
    if (!trigger) return;

    let frame: number | null = null;

    function apply(): void {
      frame = null;
      const triggerRect = trigger!.getBoundingClientRect();
      const menuRect = node.getBoundingClientRect();
      const { left, top } = computePopoverPosition({
        triggerRect: {
          top: triggerRect.top,
          left: triggerRect.left,
          width: triggerRect.width,
          height: triggerRect.height,
        },
        menuSize: { width: menuRect.width, height: menuRect.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        placement: options.placement,
        align: options.align,
        offset: options.offset,
        margin: options.margin,
      });

      node.style.position = "fixed";
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
      node.style.right = "auto";
      node.style.bottom = "auto";
    }

    function schedule(): void {
      if (frame !== null) return;
      frame = requestAnimationFrame(apply);
    }

    schedule();
    window.addEventListener("resize", schedule);

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      node.style.removeProperty("position");
      node.style.removeProperty("left");
      node.style.removeProperty("top");
      node.style.removeProperty("right");
      node.style.removeProperty("bottom");
    };
  };
}
