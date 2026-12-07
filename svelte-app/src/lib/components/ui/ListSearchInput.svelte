<script lang="ts">
  import { Search, X } from "@lucide/svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  interface Props {
    value: string;
    onInput: (value: string) => void;
    placeholder: string;
    /** Nom accessible ; par défaut le placeholder, comme dans le prototype. */
    ariaLabel?: string;
    /** Touches de l'input — ex. Échap pour refermer un slot révélé. */
    onKeydown?: (event: KeyboardEvent) => void;
  }

  let {
    value,
    onInput,
    placeholder,
    ariaLabel = placeholder,
    onKeydown,
  }: Props = $props();

  const compact = $derived(globalState.isMobile);
</script>

<label
  class="input {compact
    ? ''
    : 'min-w-64'} flex w-full min-w-0 items-center gap-2"
>
  <Search class="size-4 shrink-0 opacity-50" />
  <input
    type="text"
    class="min-w-0 flex-1"
    {value}
    oninput={(event) => onInput(event.currentTarget.value)}
    {placeholder}
    aria-label={ariaLabel}
    onkeydown={onKeydown}
  />
  {#if value}
    <button
      type="button"
      class="btn btn-circle btn-ghost {compact ? '' : 'btn-sm'} shrink-0"
      onclick={() => onInput("")}
      aria-label="Effacer la recherche"
      title="Effacer la recherche"
      data-action="clear-search"
    >
      <X class="size-4" />
    </button>
  {/if}
</label>
