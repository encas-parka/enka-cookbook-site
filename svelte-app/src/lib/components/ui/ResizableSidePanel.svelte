<script lang="ts">
  import type { Snippet } from "svelte";

  /**
   * Séparateur redimensionnable à deux zones : contenu principal + panneau
   * latéral. La primitive ne connaît ni la recette ni la comparaison : elle
   * possède la largeur, la poignée et la bascule mobile.
   *
   * Desktop : deux zones côte à côte, panneau `sticky` sous la navbar avec
   * son propre scroll. Mobile : le contenu principal est masqué, le panneau
   * occupe la largeur et garde son propre scroll — le bouton retour de son
   * en-tête reste donc toujours visible.
   */
  interface Props {
    open: boolean;
    main: Snippet;
    side: Snippet;
    /** Largeur initiale du panneau, en pixels. */
    defaultWidth?: number;
    minWidth?: number;
    maxWidth?: number;
    sideLabel?: string;
  }

  let {
    open,
    main,
    side,
    defaultWidth = 440,
    minWidth = 320,
    maxWidth = 640,
    sideLabel = "Panneau de comparaison",
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  let width = $state(defaultWidth);
  let viewportWidth = $state(
    typeof window === "undefined" ? 1440 : window.innerWidth,
  );
  let dragging = $state(false);
  let dragStartX = 0;
  let dragStartWidth = 0;

  // La moitié de l'écran est le plafond réel : au-delà, le contenu principal
  // n'a plus de place pour rester comparable.
  const upperBound = $derived(
    Math.max(minWidth, Math.min(maxWidth, Math.floor(viewportWidth * 0.5))),
  );
  const clampedWidth = $derived(
    Math.min(upperBound, Math.max(minWidth, width)),
  );

  $effect(() => {
    const onResize = () => {
      viewportWidth = window.innerWidth;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  function clamp(value: number): number {
    return Math.min(upperBound, Math.max(minWidth, value));
  }

  function startDrag(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault();
    dragging = true;
    dragStartX = event.clientX;
    dragStartWidth = clampedWidth;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  function moveDrag(event: PointerEvent): void {
    if (!dragging) return;
    // Le panneau est à droite : tirer vers la gauche l'élargit.
    width = clamp(dragStartWidth - (event.clientX - dragStartX));
  }

  function endDrag(event: PointerEvent): void {
    if (!dragging) return;
    dragging = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(
      event.pointerId,
    );
  }

  function handleKeydown(event: KeyboardEvent): void {
    const step = event.shiftKey ? 64 : 16;

    if (event.key === "ArrowLeft") {
      width = clamp(clampedWidth + step);
      event.preventDefault();
    } else if (event.key === "ArrowRight") {
      width = clamp(clampedWidth - step);
      event.preventDefault();
    } else if (event.key === "Home") {
      width = minWidth;
      event.preventDefault();
    } else if (event.key === "End") {
      width = upperBound;
      event.preventDefault();
    }
  }
</script>

<div class="flex min-w-0 items-start">
  <div class="min-w-0 flex-1 {open ? 'max-lg:hidden' : ''}">
    {@render main()}
  </div>

  {#if open}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="border-line hover:bg-primary/20 focus-visible:bg-primary/30 sticky top-12 hidden h-[calc(100dvh-3rem)] w-2 shrink-0 cursor-col-resize self-start border-x transition-colors lg:block {dragging
        ? 'bg-primary/30'
        : ''}"
      role="separator"
      aria-orientation="vertical"
      aria-label="Redimensionner le panneau de comparaison"
      aria-valuenow={Math.round(clampedWidth)}
      aria-valuemin={minWidth}
      aria-valuemax={upperBound}
      tabindex="0"
      data-role="comparison-resizer"
      onpointerdown={startDrag}
      onpointermove={moveDrag}
      onpointerup={endDrag}
      onpointercancel={endDrag}
      onkeydown={handleKeydown}
    ></div>

    <div
      class="w-full lg:w-[var(--panel-width)] lg:shrink-0"
      style="--panel-width: {clampedWidth}px"
      role="region"
      aria-label={sideLabel}
      data-role="comparison-panel"
    >
      <div
        class="sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain"
      >
        {@render side()}
      </div>
    </div>
  {/if}
</div>
