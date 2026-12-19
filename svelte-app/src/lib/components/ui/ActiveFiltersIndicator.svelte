<script lang="ts">
  import { FunnelX } from "@lucide/svelte";
  import { scale } from "svelte/transition";

  interface Props {
    /** Libellés courts des filtres actifs, dans l'ordre d'affichage. */
    filters: string[];
    /** Recherche active : son texte prend la priorité sur les filtres. */
    searchQuery?: string;
    onReset: () => void;
  }

  let { filters, searchQuery = "", onReset }: Props = $props();

  const searchActive = $derived(searchQuery.trim().length > 0);
  const visible = $derived(filters.length > 0 || searchActive);

  // Pendant une recherche : on affiche la recherche (priorité sur les filtres
  // de vue). Sinon : la liste des filtres actifs.
  const displayText = $derived(
    searchActive
      ? `"${searchQuery}"`
      : filters.length > 2
        ? `${filters.slice(0, 2).join(", ")}...`
        : filters.join(", "),
  );

  const resetTitle = $derived(
    searchActive ? "Effacer la recherche" : "Effacer tous les filtres",
  );
</script>

<!-- Indicateur flottant mobile : visible quand des filtres OU une recherche
     sont actifs. Sous lg, il commente le déclencheur de panneau du dock ; à
     partir de lg, le panneau (ou la rangée de chips du contenu) reste seul. -->
{#if visible}
  <div
    class="active-filters-indicator fixed bottom-[calc(var(--dock-h)+0.5rem)] left-2 z-30 lg:hidden print:hidden"
    data-role="active-filters-indicator"
    transition:scale={{ duration: 200, start: 0.8 }}
  >
    <div
      class="bg-secondary/80 text-secondary-content flex items-center gap-2 rounded-full px-3 py-1.5 shadow-lg"
    >
      <span class="max-w-32 truncate text-xs font-medium">{displayText}</span>
      <button
        class="btn btn-circle btn-secondary btn-sm"
        onclick={onReset}
        title={resetTitle}
        aria-label={resetTitle}
      >
        <FunnelX class="size-6" />
      </button>
    </div>
  </div>
{/if}
