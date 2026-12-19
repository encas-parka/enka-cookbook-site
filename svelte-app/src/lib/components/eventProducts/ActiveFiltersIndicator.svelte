<script lang="ts">
  import ActiveFiltersIndicator from "$lib/components/ui/ActiveFiltersIndicator.svelte";
  import { productsStore } from "$lib/stores/ProductsStore.svelte";

  const activeFilters = $derived(productsStore.activeFiltersDescription);
  const searchQuery = $derived(productsStore.filters.searchQuery);

  // Contextuel : sort de la recherche si active (filtres de vue préservés
  // et réactivés), sinon clear tous les filtres.
  function handleReset() {
    if (productsStore.isSearchActive) {
      productsStore.setSearchQuery("");
    } else {
      productsStore.clearFilters();
    }
  }
</script>

<ActiveFiltersIndicator
  filters={activeFilters}
  {searchQuery}
  onReset={handleReset}
/>
