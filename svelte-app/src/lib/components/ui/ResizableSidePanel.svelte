<script lang="ts">
  import type { Snippet } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { PersistedState } from "runed";

  /**
   * Séparateur redimensionnable à deux zones : contenu principal + panneau
   * latéral. La primitive ne connaît ni la recette ni la comparaison : elle
   * possède la largeur, la poignée, la bascule mobile et le scroll du panneau.
   *
   * Desktop : deux zones côte à côte ; le panneau est une carte collée sous la
   * navbar, de la hauteur de son contenu, plafonnée au viewport et scrollable —
   * `sideHeight="fill"` en fait un panneau à plat qui remplit la hauteur du
   * viewport sous la navbar (sans bordure, coins arrondis ni ombre, pour ne pas
   * lire comme une carte posée dans le panneau). Le wrapper du panneau est
   * `self-stretch` (et non `self-start`)
   * pour que le `sticky` du panneau ait une course dans la page : sinon le
   * panneau défile avec le contenu.
   * Mobile : le contenu principal est masqué, le panneau occupe la largeur et
   * garde son propre scroll — le bouton retour de son en-tête reste donc
   * toujours visible.
   *
   * Ouverture et fermeture glissent en largeur : la page se comprime et le
   * panneau entre par le bord droit. Le contenu du panneau garde sa largeur
   * finale pendant le glissement (`lg:w-[var(--panel-width)]` sur le scroll),
   * donc il glisse sans se recomposer ; `prefers-reduced-motion` coupe le
   * mouvement.
   *
   * `resetKey` remet le scroll du panneau au sommet quand il change (changer
   * de version comparée), sans démonter le contenu.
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
    /** Change de valeur ⇒ le panneau repart de son sommet. */
    resetKey?: string | number;
    /** Clé localStorage pour persister la largeur (runed). Absente ⇒ pas de persistence. */
    persistKey?: string;
    /** Libellé accessible de la poignée de redimensionnement. */
    resizerLabel?: string;
    /**
     * Hauteur du panneau sur desktop : `content` (défaut) = carte à la hauteur
     * de son contenu, plafonnée au viewport (coins arrondis, bordure, ombre) ;
     * `fill` = panneau à plat de pleine hauteur sous la navbar (sans bordure,
     * coins arrondis ni ombre), le contenu remplit tout l'espace disponible.
     */
    sideHeight?: "content" | "fill";
  }

  let {
    open,
    main,
    side,
    defaultWidth = 440,
    minWidth = 320,
    maxWidth = 640,
    sideLabel = "Panneau",
    resetKey = undefined,
    persistKey = undefined,
    resizerLabel = "Redimensionner le panneau",
    sideHeight = "content",
  }: Props = $props();

  const sideScrollClass = $derived(
    sideHeight === "fill"
      ? "bg-base-100 sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain lg:w-[var(--panel-width)]"
      : "bg-base-100/80 lg:rounded-box lg:border-line sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain lg:h-auto lg:max-h-[calc(100dvh-4rem)] lg:w-[var(--panel-width)] lg:border lg:shadow-lg",
  );

  // Glissement en largeur : la page se comprime pendant que le panneau entre
  // par le bord droit (et l'inverse à la fermeture). Coupé quand
  // l'utilisateur demande moins de mouvement : le panneau apparaît net.
  const reduceMotion =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false);

  /**
   * Transition en largeur maison plutôt que `slide` : `slide` pose
   * `overflow: hidden`, qui ferait du wrapper un conteneur de défilement et
   * casserait le `sticky` du panneau pendant l'animation (le panneau
   * décollerait du viewport puis reviendrait d'un coup). Les deux zones
   * portent `overflow-x-clip` (pas un conteneur de défilement) : le contenu
   * de largeur fixe est borné à la largeur animée sans perdre son `sticky`.
   */
  function widthSlide(node: HTMLElement) {
    // Largeur de boîte (bordure comprise) : `getComputedStyle` rendrait la
    // largeur hors bordure, et la poignée finirait 2 px trop courte.
    const width = node.getBoundingClientRect().width;
    return {
      duration: reduceMotion ? 0 : 200,
      easing: cubicOut,
      css: (t: number) => `width: ${t * width}px;`,
    };
  }

  // svelte-ignore state_referenced_locally
  const persisted = persistKey
    ? new PersistedState<number>(persistKey, defaultWidth)
    : null;

  // svelte-ignore state_referenced_locally
  let width = $state(defaultWidth);
  let viewportWidth = $state(
    typeof window === "undefined" ? 1440 : window.innerWidth,
  );
  let dragging = $state(false);
  let dragStartX = 0;
  let dragStartWidth = 0;

  let scrollEl = $state<HTMLDivElement | null>(null);
  // Variable simple : écrire la trace ne doit pas relancer l'effet.
  let appliedResetKey: string | number | undefined = undefined;

  // La moitié de l'écran est le plafond réel : au-delà, le contenu principal
  // n'a plus de place pour rester comparable.
  const upperBound = $derived(
    Math.max(minWidth, Math.min(maxWidth, Math.floor(viewportWidth * 0.5))),
  );
  const clampedWidth = $derived(
    Math.min(upperBound, Math.max(minWidth, width)),
  );

  let initialized = false;
  $effect(() => {
    if (initialized) return;
    const initial = persisted ? persisted.current : defaultWidth;
    width = Math.min(upperBound, Math.max(minWidth, initial));
    initialized = true;
  });

  $effect(() => {
    if (persisted) persisted.current = width;
  });

  $effect(() => {
    const onResize = () => {
      viewportWidth = window.innerWidth;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  });

  // Le conteneur est créé à l'ouverture mais survit à un changement de
  // version : sans remise à zéro, la comparaison suivante s'ouvrirait au
  // milieu du contenu précédent.
  $effect(() => {
    const key = resetKey;
    const el = scrollEl;
    if (!el || key === appliedResetKey) return;
    appliedResetKey = key;
    el.scrollTop = 0;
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
      class="group bg-primary/20 hover:bg-primary/30 focus-visible:bg-primary/30 border-line sticky top-12 hidden h-[calc(100dvh-3rem)] w-3 shrink-0 cursor-col-resize self-start overflow-x-clip border-x transition-colors lg:block {dragging
        ? 'bg-primary/40'
        : ''}"
      role="separator"
      aria-orientation="vertical"
      aria-label={resizerLabel}
      aria-valuenow={Math.round(clampedWidth)}
      aria-valuemin={minWidth}
      aria-valuemax={upperBound}
      tabindex="0"
      data-role="side-resizer"
      onpointerdown={startDrag}
      onpointermove={moveDrag}
      onpointerup={endDrag}
      onpointercancel={endDrag}
      onkeydown={handleKeydown}
      transition:widthSlide
    >
      <!-- Ancre visible au milieu de la barre : signale la poignée de
           redimensionnement sans texte ni icône. -->
      <span
        class="pointer-events-none absolute top-1/2 left-1/2 h-16 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors {dragging
          ? 'bg-primary'
          : 'bg-base-content/25 group-hover:bg-primary/70 group-focus-visible:bg-primary/70'}"
        aria-hidden="true"
        data-role="side-resizer-grip"
      ></span>
    </div>

    <div
      class="z-40 w-full self-stretch overflow-x-clip lg:w-[var(--panel-width)] lg:shrink-0"
      style="--panel-width: {clampedWidth}px"
      role="region"
      aria-label={sideLabel}
      data-role="side-panel"
      transition:widthSlide
    >
      <div bind:this={scrollEl} class={sideScrollClass} data-role="side-scroll">
        {@render side()}
      </div>
    </div>
  {/if}
</div>
