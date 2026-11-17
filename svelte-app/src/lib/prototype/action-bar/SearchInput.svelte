<script lang="ts">
  import { Search, X } from "@lucide/svelte";

  interface Props {
    value: string;
    onInput: (value: string) => void;
    placeholder: string;
    ariaLabel: string;
    compact: boolean;
  }

  let { value, onInput, placeholder, ariaLabel, compact }: Props = $props();
</script>

<label
  class="input {compact
    ? ''
    : 'input-sm min-w-64'} flex w-full min-w-0 items-center gap-2"
>
  <Search class="size-4 shrink-0 opacity-50" />
  <input
    type="text"
    class="min-w-0 flex-1"
    {value}
    oninput={(event) => onInput(event.currentTarget.value)}
    {placeholder}
    aria-label={ariaLabel}
  />
  {#if value}
    <button
      type="button"
      class="btn btn-circle btn-ghost {compact ? '' : 'btn-sm'} shrink-0"
      onclick={() => onInput("")}
      aria-label="Effacer la recherche"
      title="Effacer la recherche"
    >
      <X class="size-4" />
    </button>
  {/if}
</label>
