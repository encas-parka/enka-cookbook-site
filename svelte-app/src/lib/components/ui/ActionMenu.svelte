<script lang="ts">
  import { Ellipsis } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { dismissable } from "$lib/attachments/dismissable.svelte";
  import { popoverAnchor } from "$lib/attachments/popover-anchor.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";

  interface Props {
    /**
     * Nom accessible du déclencheur. À omettre quand le déclencheur porte du
     * texte visible : son contenu fait alors le nom. Requis pour une icône
     * seule (le bouton « … » par défaut).
     */
    label?: string;
    triggerClass?: string;
    /**
     * Classes du conteneur `<details>`. Sert aux contraintes de largeur du
     * déclencheur (`min-w-0` pour laisser un libellé `truncate` se réduire).
     */
    rootClass?: string;
    menuClass?: string;
    /** Ancrage du menu sous le déclencheur. */
    align?: "start" | "center" | "end";
    /**
     * Côté du tooltip du déclencheur icône seule : `top` dans la barre basse,
     * `bottom` dans le header. `left` reste le défaut hors chrome.
     */
    tooltipPlacement?: "top" | "bottom" | "left";
    /**
     * `trigger` : le menu, en top layer, est positionné au déclencheur
     * (`align`, au-dessus, clamp/flip viewport) au lieu de l'ancrage relatif
     * du `<details>`. Le burger de dock garde son ancrage bord droit.
     */
    anchor?: "default" | "trigger";
    /** Contenu du déclencheur ; sans lui, le bouton « … ». */
    trigger?: Snippet;
    /** Attributs supplémentaires posés sur le `<summary>` (ex. marqueur de dock). */
    triggerAttrs?: Record<string, string>;
    /** Entrées du menu ; reçoit `close` à appeler avant l'action. */
    items: Snippet<[() => void]>;
  }

  let {
    label,
    triggerClass = "btn btn-primary btn-soft border-primary/40 btn-sm",
    rootClass = "",
    menuClass = "w-52",
    align = "end",
    tooltipPlacement = "left",
    anchor = "default",
    trigger,
    triggerAttrs = {},
    items,
  }: Props = $props();

  let open = $state(false);
  let menuEl = $state<HTMLUListElement | null>(null);

  /**
   * Menu du dock (marqueur `data-dock-overflow`, ou `anchor="trigger"`) : il
   * vit dans le top layer pour passer au-dessus des flottants `z-50` sans
   * élever le z de la barre. Les menus du header gardent leur ancrage relatif.
   */
  const topLayer = $derived(
    triggerAttrs["data-dock-overflow"] !== undefined || anchor === "trigger",
  );

  function close() {
    open = false;
  }

  // Top layer piloté par l'état `open`. Sans Popover API (environnement simulé, navigateur
  // ancien), la classe `is-open` reste l'état équivalent testable.
  $effect(() => {
    if (!topLayer) return;
    const el = menuEl;
    if (!el) return;
    if (open) {
      if (typeof el.showPopover === "function") {
        try {
          if (!el.matches(":popover-open")) el.showPopover();
        } catch {
          /* déjà ouvert / non supporté */
        }
      }
    } else if (typeof el.hidePopover === "function") {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
      } catch {
        /* déjà fermé / non supporté */
      }
    }
  });
</script>

<details
  class="dropdown dropdown-{align} pointer-events-auto {rootClass}"
  bind:open
  {@attach open && dismissable({ onDismiss: close, returnFocusTo: "summary" })}
>
  <summary
    {...triggerAttrs}
    class="{triggerClass} list-none"
    aria-label={label}
    {@attach label && tooltip({ text: label, placement: tooltipPlacement })}
  >
    {#if trigger}
      {@render trigger()}
    {:else}
      <Ellipsis class="size-4 shrink-0 @max-xs:size-3" />
    {/if}
  </summary>
  <ul
    bind:this={menuEl}
    popover={topLayer ? "manual" : undefined}
    class={[
      `menu dropdown-content bg-base-100 rounded-box z-10 ${menuClass} border-neutral/20 border p-2 shadow-lg`,
      { "is-open": topLayer && open },
    ]}
    data-dock-anchor={anchor === "trigger" ? "trigger" : undefined}
    {@attach open && anchor === "trigger" && popoverAnchor({ align })}
  >
    {@render items(close)}
  </ul>
</details>
