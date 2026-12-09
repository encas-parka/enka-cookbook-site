import type { Attachment } from "svelte/attachments";
import {
  computePopoverPosition,
  type PopoverAlign,
  type PopoverPlacement,
} from "$lib/utils/popover-position";

export interface PopoverAnchorOptions {
  /** Côté d'ouverture ; `top` par défaut. */
  placement?: PopoverPlacement;
  /**
   * Alignement sur l'axe perpendiculaire au placement ; `start` par défaut.
   */
  align?: PopoverAlign;
  /** Écart déclencheur ↔ menu, en px. */
  offset?: number;
  /** Marge minimale avec les bords de la fenêtre, en px. */
  margin?: number;
  /**
   * Déclencheur mesuré. Par défaut, le `<summary>` du `<details>` parent — le
   * cas des menus ; une fonction sert un déclencheur quelconque, comme la
   * primitive tooltip qui ancre sa bulle à son nœud porteur.
   */
  getTrigger?: () => HTMLElement | null | undefined;
}

/** Déclencheur par défaut : le `<summary>` du `<details>` parent. */
function defaultTrigger(node: HTMLElement): HTMLElement | null {
  return node.closest("details")?.querySelector<HTMLElement>("summary") ?? null;
}

/**
 * Positionne un élément du top layer au déclencheur, dans le viewport.
 *
 * Coordonnées `fixed` calculées par `computePopoverPosition` (alignement,
 * clamp des deux axes, flip). La mesure a lieu en `requestAnimationFrame` :
 * l'appelant a posé son `showPopover()` au même flush, l'élément a donc sa
 * taille réelle. Un `resize` remesure ; le cleanup rendu retire l'écouteur, les
 * coordonnées inline et la frame en attente.
 *
 * Socle partagé des menus (`popoverAnchor`) et de la primitive tooltip.
 */
export function placePopover(
  node: HTMLElement,
  options: PopoverAnchorOptions = {},
): () => void {
  let frame: number | null = null;

  function apply(): void {
    frame = null;
    const trigger = options.getTrigger
      ? options.getTrigger()
      : defaultTrigger(node);
    if (!trigger) return;

    const triggerRect = trigger.getBoundingClientRect();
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
}

/**
 * Ancre un menu (popover du top layer) au `<summary>` de son `<details>`.
 *
 * À attacher conditionnellement à l'ouverture :
 * `{@attach open && popoverAnchor({ align: "start" })}`.
 */
export function popoverAnchor(
  options: PopoverAnchorOptions = {},
): Attachment<HTMLElement> {
  return (node) => placePopover(node, options);
}
