<script lang="ts">
  import { Ellipsis } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { dismissable } from "$lib/attachments/dismissable.svelte";

  interface Props {
    /**
     * Nom accessible du déclencheur. À omettre quand le déclencheur porte du
     * texte visible : son contenu fait alors le nom. Requis pour une icône
     * seule (le bouton « … » par défaut).
     */
    label?: string;
    triggerClass?: string;
    menuClass?: string;
    /** Ancrage du menu sous le déclencheur. */
    align?: "start" | "center" | "end";
    /** Contenu du déclencheur ; sans lui, le bouton « … ». */
    trigger?: Snippet;
    /** Attributs supplémentaires posés sur le `<summary>` (ex. marqueur de dock). */
    triggerAttrs?: Record<string, string>;
    /** Entrées du menu ; reçoit `close` à appeler avant l'action. */
    items: Snippet<[() => void]>;
  }

  let {
    label,
    triggerClass = "btn btn-ghost btn-sm",
    menuClass = "w-52",
    align = "end",
    trigger,
    triggerAttrs = {},
    items,
  }: Props = $props();

  let open = $state(false);

  function close() {
    open = false;
  }
</script>

<details
  class="dropdown dropdown-{align} pointer-events-auto"
  bind:open
  {@attach open && dismissable({ onDismiss: close, returnFocusTo: "summary" })}
>
  <summary
    {...triggerAttrs}
    class="{triggerClass} list-none {label ? 'tooltip tooltip-left' : ''}"
    aria-label={label}
    data-tip={label}
  >
    {#if trigger}
      {@render trigger()}
    {:else}
      <Ellipsis class="size-4 shrink-0 @max-xs:size-3" />
    {/if}
  </summary>
  <ul
    class="menu dropdown-content bg-base-100 rounded-box z-10 {menuClass} p-2 shadow-sm"
  >
    {@render items(close)}
  </ul>
</details>
