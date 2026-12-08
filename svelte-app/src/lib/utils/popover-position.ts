/**
 * Position d'un popover ancré à son déclencheur.
 *
 * Fonction pure : aucune lecture ni écriture du DOM. L'appelant fournit les
 * rectangles mesurés (déclencheur et menu) et la taille de la fenêtre ; il ne
 * reste que de l'arithmétique, donc testable sans layout (jsdom n'en a pas).
 */

/** Côté d'ouverture du menu, relatif au déclencheur. */
export type PopoverPlacement = "top" | "bottom";

/** Bord du déclencheur auquel le menu s'aligne horizontalement. */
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
  /** Alignement horizontal ; `start` par défaut (bord gauche du déclencheur). */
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
 * - Alignement horizontal au bord demandé, puis clamp dans la fenêtre
 *   (marge de chaque côté) ;
 * - flip vertical : le côté demandé est abandonné quand le menu n'y tient pas
 *   et que l'autre côté l'accueille entièrement ; sinon le côté demandé reste,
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
  const spaceAbove = triggerRect.top - offset;
  const spaceBelow =
    viewport.height - (triggerRect.top + triggerRect.height) - offset;

  let side = placement;
  if (placement === "top" && menuSize.height > spaceAbove) {
    if (spaceBelow >= menuSize.height) side = "bottom";
  } else if (placement === "bottom" && menuSize.height > spaceBelow) {
    if (spaceAbove >= menuSize.height) side = "top";
  }

  const alignedLeft =
    align === "start"
      ? triggerRect.left
      : align === "end"
        ? triggerRect.left + triggerRect.width - menuSize.width
        : triggerRect.left + (triggerRect.width - menuSize.width) / 2;

  const left = clamp(
    alignedLeft,
    margin,
    viewport.width - menuSize.width - margin,
  );

  const rawTop =
    side === "top"
      ? triggerRect.top - offset - menuSize.height
      : triggerRect.top + triggerRect.height + offset;
  const top = clamp(rawTop, margin, viewport.height - menuSize.height - margin);

  return { left, top, placement: side };
}
