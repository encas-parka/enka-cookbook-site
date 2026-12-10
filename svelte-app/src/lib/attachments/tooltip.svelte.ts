import type { Attachment } from "svelte/attachments";
import type { PopoverPlacement } from "$lib/utils/popover-position";
import { placePopover } from "./popover-anchor.svelte";

export type TooltipPlacement = PopoverPlacement;

export interface TooltipOptions {
  /** Texte affiché dans la bulle. */
  text: string;
  /** Côté de la bulle ; `top` par défaut. */
  placement?: TooltipPlacement;
}

const HOVER_DELAY_MS = 300;
const OFFSET = 6;
const MARGIN = 8;

interface TooltipSession {
  node: HTMLElement;
  disposePosition: () => void;
  disposeDismiss: () => void;
}

/**
 * Bulle partagée par tous les attachements : une seule à l'écran.
 * Créée au premier affichage, retirée du DOM quand plus aucun nœud n'en porte.
 */
let bubble: HTMLDivElement | null = null;
let bubbleUsers = 0;
let session: TooltipSession | null = null;

function canUsePopoverApi(): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    typeof (HTMLElement.prototype as { showPopover?: unknown }).showPopover ===
      "function"
  );
}

/** Pointeur grossier (tactile) : pas de survol à honorer, pas de bulle. */
function prefersCoarsePointer(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia?.("(hover: none)")?.matches ?? false)
  );
}

/**
 * `:focus-visible` n'est pas évaluable partout (environnement simulé, navigateur ancien) :
 * en cas d'échec on affiche au focus, faute d'un signal plus fin.
 */
function isFocusVisible(node: HTMLElement): boolean {
  try {
    return node.matches(":focus-visible");
  } catch {
    return true;
  }
}

function ensureBubble(): HTMLDivElement {
  if (bubble) return bubble;

  const el = document.createElement("div");
  el.className = "floating-tooltip";
  el.setAttribute("aria-hidden", "true");
  el.setAttribute("popover", "manual");
  if (!canUsePopoverApi()) {
    // Repli sans Popover API : la classe porte `position: fixed` et le z-index.
    el.style.position = "fixed";
    el.style.zIndex = "1100";
    el.style.display = "none";
  }
  document.body.appendChild(el);
  bubble = el;
  return el;
}

function hide(): void {
  const current = session;
  if (!current) return;
  session = null;
  current.disposeDismiss();
  current.disposePosition();

  if (!bubble) return;
  if (canUsePopoverApi()) {
    try {
      if (bubble.matches(":popover-open")) bubble.hidePopover();
    } catch {
      bubble.style.display = "none";
    }
  } else {
    bubble.style.display = "none";
  }
}

function show(
  node: HTMLElement,
  text: string,
  placement: TooltipPlacement,
): void {
  if (session?.node === node) {
    if (bubble) bubble.textContent = text;
    return;
  }
  hide();

  const el = ensureBubble();
  el.textContent = text;

  if (canUsePopoverApi()) {
    try {
      el.showPopover();
    } catch {
      el.style.display = "block";
    }
  } else {
    el.style.display = "block";
  }

  const disposePosition = placePopover(el, {
    getTrigger: () => node,
    placement,
    align: "center",
    offset: OFFSET,
    margin: MARGIN,
  });

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") hide();
  }
  function onPointerDown(): void {
    hide();
  }
  function onViewportChange(): void {
    hide();
  }

  document.addEventListener("keydown", onKeydown);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("click", onPointerDown, true);
  window.addEventListener("scroll", onViewportChange, true);
  window.addEventListener("resize", onViewportChange);

  session = {
    node,
    disposePosition,
    disposeDismiss: () => {
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onPointerDown, true);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    },
  };
}

/**
 * Bulle d'aide flottante : un `popover="manual"` unique, partagé par toutes les
 * attachements et positionné par le socle des menus (`placePopover` →
 * `computePopoverPosition` : alignement centré, clamp des deux axes, flip).
 *
 * Le nom accessible reste l'`aria-label` du déclencheur : la bulle est
 * `aria-hidden` et `pointer-events: none`, sans `role="tooltip"` ni
 * `aria-describedby` — un libellé identique serait annoncé deux fois.
 *
 * Intention : survol pointeur fin après 300 ms, focus `:focus-visible` immédiat.
 * La bulle disparaît sur sortie, blur, Échap, scroll, resize et
 * `pointerdown`/clic ; un seul tooltip est montré à la fois. Pointeur grossier :
 * aucun tooltip, l'`aria-label` reste seul. Le texte est relu à chaque
 * réattachement — un libellé qui change met la bulle à jour.
 *
 * `placement` conserve la convention du chrome : `top` dans la barre basse,
 * `bottom` dans le header, `left` hors chrome (cartes).
 */
export function tooltip(options: TooltipOptions): Attachment<HTMLElement> {
  return (node) => {
    if (typeof window === "undefined" || prefersCoarsePointer()) return;

    const placement = options.placement ?? "top";
    let hoverTimer: ReturnType<typeof setTimeout> | null = null;

    function cancelHover(): void {
      if (hoverTimer !== null) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    }

    function hideIfOwn(): void {
      if (session?.node === node) hide();
    }

    function onPointerEnter(): void {
      cancelHover();
      hoverTimer = setTimeout(() => {
        hoverTimer = null;
        show(node, options.text, placement);
      }, HOVER_DELAY_MS);
    }

    function onPointerLeave(): void {
      cancelHover();
      hideIfOwn();
    }

    function onFocusIn(): void {
      if (!isFocusVisible(node)) return;
      cancelHover();
      show(node, options.text, placement);
    }

    function onFocusOut(): void {
      cancelHover();
      hideIfOwn();
    }

    function onPress(): void {
      cancelHover();
      hideIfOwn();
    }

    node.addEventListener("pointerenter", onPointerEnter);
    node.addEventListener("pointerleave", onPointerLeave);
    node.addEventListener("focusin", onFocusIn);
    node.addEventListener("focusout", onFocusOut);
    node.addEventListener("pointerdown", onPress);
    node.addEventListener("click", onPress);

    bubbleUsers += 1;

    return () => {
      cancelHover();
      hideIfOwn();
      node.removeEventListener("pointerenter", onPointerEnter);
      node.removeEventListener("pointerleave", onPointerLeave);
      node.removeEventListener("focusin", onFocusIn);
      node.removeEventListener("focusout", onFocusOut);
      node.removeEventListener("pointerdown", onPress);
      node.removeEventListener("click", onPress);

      bubbleUsers -= 1;
      if (bubbleUsers === 0) {
        hide();
        bubble?.remove();
        bubble = null;
      }
    };
  };
}
