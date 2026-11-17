<script lang="ts">
  import { ChevronDown, Plus } from "@lucide/svelte";
  import { dismissable } from "$lib/attachments/dismissable.svelte";
  import { ADD_LABELS } from "./fixtures";

  interface Props {
    compact: boolean;
    onAddOption: (label: string) => void;
  }

  let { compact, onAddOption }: Props = $props();

  let open = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);

  const captureTrigger = (node: HTMLButtonElement) => {
    triggerEl = node;
  };

  function choose(label: string) {
    onAddOption(label);
    open = false;
  }
</script>

<div
  class="dropdown dropdown-end {open ? 'dropdown-open' : ''}"
  {@attach open &&
    dismissable({
      onDismiss: () => (open = false),
      returnFocusTo: () => triggerEl,
    })}
>
  <button
    {@attach captureTrigger}
    type="button"
    class="btn {compact ? '' : 'btn-sm'} btn-primary {compact
      ? 'btn-square'
      : ''}"
    onclick={() => (open = !open)}
    aria-label={compact ? "Ajouter du matériel" : undefined}
    aria-expanded={open}
    aria-haspopup="menu"
  >
    <Plus class="size-4" />
    {#if !compact}
      <span>{ADD_LABELS.materiel}</span>
      <ChevronDown class="size-3 opacity-60" />
    {/if}
  </button>

  {#if open}
    <ul
      class="dropdown-content menu bg-base-100 border-line rounded-box z-30 mt-2 w-56 border p-2 shadow-lg"
    >
      <li>
        <button onclick={() => choose("ajout d'un besoin")}>Un besoin</button>
      </li>
      <li>
        <button onclick={() => choose("ajout depuis le catalogue")}>
          Depuis le catalogue
        </button>
      </li>
      <li>
        <button onclick={() => choose("import depuis une équipe")}>
          Depuis une équipe
        </button>
      </li>
    </ul>
  {/if}
</div>
