<script lang="ts">
  import { Ellipsis } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { dismissable } from "$lib/attachments/dismissable.svelte";

  interface Props {
    label: string;
    triggerClass?: string;
    menuClass?: string;
    /** Entrées du menu ; reçoit `close` à appeler avant l'action. */
    items: Snippet<[() => void]>;
  }

  let {
    label,
    triggerClass = "btn btn-ghost btn-sm",
    menuClass = "w-52",
    items,
  }: Props = $props();

  let open = $state(false);

  function close() {
    open = false;
  }
</script>

<details
  class="dropdown dropdown-end pointer-events-auto"
  bind:open
  {@attach open && dismissable({ onDismiss: close, returnFocusTo: "summary" })}
>
  <summary class="{triggerClass} list-none" aria-label={label} title={label}>
    <Ellipsis class="size-4 @max-xs:size-3" />
  </summary>
  <ul
    class="menu dropdown-content bg-base-100 rounded-box z-10 {menuClass} p-2 shadow"
  >
    {@render items(close)}
  </ul>
</details>
