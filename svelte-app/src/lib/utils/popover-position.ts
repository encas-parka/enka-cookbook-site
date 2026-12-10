/**
 * Position d'un popover ancré à son déclencheur.
 *
 * Fonction pure : aucune lecture ni écriture du DOM. L'appelant fournit les
 * rectangles mesurés (déclencheur et menu) et la taille de la fenêtre ; il ne
 * reste que de l'arithmétique, donc testable sans layout (l'environnement simulé n'en a pas).
 */

/** Côté d'ouverture du menu, relatif au déclencheur. */
export type PopoverPlacement = "top" | "bottom" | "left" | "right";

/** Bord du déclencheur auquel le menu s'aligne, sur l'axe perpendiculaire. */
export type PopoverAlign = "start" | "center" | "end";

/** Rectangle du déclencheur, en coordonnées viewport. */
export interface PopoverTriggerRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Dimensions d'un élément ou de la fenêtre, en px. */
export interface PopoverSize {
  width: number;
  height: number;
}

export interface PopoverPositionInput {
  triggerRect: PopoverTriggerRect;
  menuSize: PopoverSize;
  viewport: PopoverSize;
  /** Côté demandé ; `top` par défaut (le menu s'ouvre au-dessus). */
  placement?: PopoverPlacement;
  /**
   * Alignement sur l'axe perpendiculaire : le bord gauche pour `top`/`bottom`,
   * le bord haut pour `left`/`right`. `start` par défaut.
   */
  align?: PopoverAlign;
  /** Écart entre déclencheur et menu, en px. */
  offset?: number;
  /** Marge minimale avec les bords de la fenêtre, en px. */
  margin?: number;
}

export interface PopoverPosition {
  left: number;
  top: number;
  /** Côté retenu : le côté demandé, ou l'autre quand la place y manque. */
  placement: PopoverPlacement;
}

const DEFAULT_OFFSET = 4;
const DEFAULT_MARGIN = 8;

/** Borne `value` dans `[min, max]` ; une plage vide garde `min`. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Calcule `left`/`top` (position `fixed`) d'un menu ancré à son déclencheur.
 *
 * - Alignement au bord demandé sur l'axe perpendiculaire, puis clamp des deux
 *   axes dans la fenêtre (marge de chaque côté) ;
 * - flip : le côté demandé est abandonné quand le menu n'y tient pas et que
 *   l'autre côté l'accueille entièrement ; sinon le côté demandé reste,
 *   simplement ramené dans la fenêtre.
 */
export function computePopoverPosition({
  triggerRect,
  menuSize,
  viewport,
  placement = "top",
  align = "start",
  offset = DEFAULT_OFFSET,
  margin = DEFAULT_MARGIN,
}: PopoverPositionInput): PopoverPosition {
  const vertical = placement === "top" || placement === "bottom";
  let side = placement;

  if (vertical) {
    const spaceAbove = triggerRect.top - offset;
    const spaceBelow =
      viewport.height - (triggerRect.top + triggerRect.height) - offset;
    if (
      placement === "top" &&
      menuSize.height > spaceAbove &&
      spaceBelow >= menuSize.height
    ) {
      side = "bottom";
    } else if (
      placement === "bottom" &&
      menuSize.height > spaceBelow &&
      spaceAbove >= menuSize.height
    ) {
      side = "top";
    }
  } else {
    const spaceLeft = triggerRect.left - offset;
    const spaceRight =
      viewport.width - (triggerRect.left + triggerRect.width) - offset;
    if (
      placement === "left" &&
      menuSize.width > spaceLeft &&
      spaceRight >= menuSize.width
    ) {
      side = "right";
    } else if (
      placement === "right" &&
      menuSize.width > spaceRight &&
      spaceLeft >= menuSize.width
    ) {
      side = "left";
    }
  }

  const alignedLeft =
    align === "start"
      ? triggerRect.left
      : align === "end"
        ? triggerRect.left + triggerRect.width - menuSize.width
        : triggerRect.left + (triggerRect.width - menuSize.width) / 2;

  const alignedTop =
    align === "start"
      ? triggerRect.top
      : align === "end"
        ? triggerRect.top + triggerRect.height - menuSize.height
        : triggerRect.top + (triggerRect.height - menuSize.height) / 2;

  const rawLeft =
    side === "left"
      ? triggerRect.left - offset - menuSize.width
      : side === "right"
        ? triggerRect.left + triggerRect.width + offset
        : alignedLeft;

  const rawTop =
    side === "top"
      ? triggerRect.top - offset - menuSize.height
      : side === "bottom"
        ? triggerRect.top + triggerRect.height + offset
        : alignedTop;

  return {
    left: clamp(rawLeft, margin, viewport.width - menuSize.width - margin),
    top: clamp(rawTop, margin, viewport.height - menuSize.height - margin),
    placement: side,
  };
}
