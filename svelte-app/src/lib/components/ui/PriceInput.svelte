<script lang="ts">
  import { Euro } from "@lucide/svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";

  interface Props {
    value: number | null;
    disabled?: boolean;
  }

  let { value = $bindable(), disabled = false }: Props = $props();
</script>

<label class="input w-28">
  <Euro class="opacity-50" />
  <input
    type="number"
    {@attach selectOnFocus}
    step="1"
    min="0"
    placeholder="0.00"
    bind:value
    {disabled}
  />
</label>
