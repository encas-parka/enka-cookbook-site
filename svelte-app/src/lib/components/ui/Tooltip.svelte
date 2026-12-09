<script lang="ts">
  import { type Icon as IconType } from "@lucide/svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";

  interface Props {
    tip: string;
    icon?: IconType;
    iconSize?: number;
  }

  let { tip, icon, iconSize = 24 } = $props();

  // svelte-ignore state_referenced_locally
  let Icon = icon || undefined;
</script>

<div
  class="text-xs font-normal"
  {@attach tooltip({ text: tip, placement: "top" })}
>
  {#if icon}
    <Icon
      size={iconSize}
      class="align-top
"
    />
  {/if}
</div>
