<script lang="ts">
  import {
    ArrowDown,
    ArrowDownAZ,
    ArrowUp,
    CalendarClock,
    CalendarPlus,
    Check,
    ChevronDown,
    MapPin,
    Shapes,
  } from "@lucide/svelte";
  import { dismissable } from "$lib/attachments/dismissable.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  export type SortDirection = "asc" | "desc";

  export interface SortOption {
    id: string;
    label: string;
    /** Surcharge facultative ; sinon l'icône est déduite de l'identifiant. */
    icon?: typeof ArrowDownAZ;
  }

  interface Props {
    sortField: string;
    direction: SortDirection;
    options: SortOption[];
    onSortField: (field: string) => void;
    onDirection: () => void;
  }

  let { sortField, direction, options, onSortField, onDirection }: Props =
    $props();

  const ICON_BY_FIELD: Record<string, typeof ArrowDownAZ> = {
    title: ArrowDownAZ,
    name: ArrowDownAZ,
    updated: CalendarClock,
    created: CalendarPlus,
    type: Shapes,
    where: MapPin,
  };

  let open = $state(false);
  let triggerEl = $state<HTMLButtonElement | null>(null);

  // Un seul point de décision responsive, partagé avec la barre et la recherche.
  const compact = $derived(globalState.isMobile);
  const currentLabel = $derived(
    options.find((option) => option.id === sortField)?.label ?? sortField,
  );
  const CurrentIcon = $derived(
    options.find((option) => option.id === sortField)?.icon ??
      ICON_BY_FIELD[sortField] ??
      ArrowDownAZ,
  );

  const captureTrigger = (node: HTMLButtonElement) => {
    triggerEl = node;
  };

  function choose(field: string) {
    onSortField(field);
    open = false;
  }
</script>

{#snippet directionButton(dimensions: string)}
  <button
    type="button"
    class="flex {dimensions} border-base-content/20 bg-base-200 text-base-content shrink-0 cursor-pointer touch-manipulation items-center justify-center border-l"
    onclick={onDirection}
    aria-label={direction === "asc"
      ? "Inverser le tri, actuellement croissant"
      : "Inverser le tri, actuellement décroissant"}
    title={direction === "asc" ? "Tri croissant" : "Tri décroissant"}
    data-action="toggle-sort-direction"
  >
    {#if direction === "asc"}
      <ArrowUp class="size-4" />
    {:else}
      <ArrowDown class="size-4" />
    {/if}
  </button>
{/snippet}

{#if compact}
  <div class="relative">
    <div
      class="rounded-field border-base-content/20 focus-within:outline-base-content flex overflow-hidden border focus-within:outline focus-within:outline-2 focus-within:outline-offset-2"
    >
      <label class="select">
        <span class="label"><ArrowDownAZ class="size-5 opacity-80" /></span>
        <select
          class="bg-base-100 min-w-0 flex-1 rounded-none border-0!"
          value={sortField}
          onchange={(event) => onSortField(event.currentTarget.value)}
          aria-label="Trier par"
        >
          {#each options as option (option.id)}
            <option value={option.id}>{option.label}</option>
          {/each}
        </select>
      </label>
      {@render directionButton("h-10 w-10")}
    </div>
  </div>
{:else}
  <div
    class="relative"
    {@attach open &&
      dismissable({
        onDismiss: () => (open = false),
        returnFocusTo: () => triggerEl,
      })}
  >
    <div
      class="rounded-field border-base-content/20 focus-within:outline-base-content flex overflow-hidden border focus-within:outline-2 focus-within:outline-offset-2"
    >
      <button
        {@attach captureTrigger}
        type="button"
        class="bg-base-100 text-base-content flex h-10 min-w-0 cursor-pointer touch-manipulation items-center gap-2 px-3"
        onclick={() => (open = !open)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Trier par {currentLabel}"
        data-action="open-sort-menu"
      >
        <CurrentIcon class="size-4" />
        <span>{currentLabel}</span>
        <ChevronDown class="size-3 opacity-60" />
      </button>
      {@render directionButton("h-10 w-10")}
    </div>

    {#if open}
      <ul
        class="menu bg-base-100 border-line rounded-box absolute top-full left-0 z-30 mt-2 w-56 border p-2 shadow-lg"
      >
        {#each options as option (option.id)}
          {const Icon = $derived(
            option.icon ?? ICON_BY_FIELD[option.id] ?? ArrowDownAZ,
          )}
          <li>
            <button
              type="button"
              class="flex items-center gap-2"
              onclick={() => choose(option.id)}
              aria-pressed={sortField === option.id}
              data-sort={option.id}
            >
              <Icon class="size-4" />
              <span>{option.label}</span>
              {#if sortField === option.id}
                <Check class="ms-auto size-4" />
              {/if}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
{/if}
