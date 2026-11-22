<script lang="ts">
  import { Settings } from "@lucide/svelte";
  import { p } from "$lib/router";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import ExternalEventsCard from "./ExternalEventsCard.svelte";
  import LatestRecipesCard from "./LatestRecipesCard.svelte";
  import DocQuickAccess from "$lib/components/documents/DocQuickAccess.svelte";
  import LatestFavoritesCard from "./LatestFavoritesCard.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  interface Props {
    currentEvents: EnrichedEvent[];
    userTeamIds: string[];
    loading?: boolean;
  }

  let { currentEvents, userTeamIds, loading = false }: Props = $props();
</script>

<!-- Carte N1 du dashboard personnel : événements en pleine largeur, puis
     documents et recettes en deux colonnes, plus les favoris en 3e colonne
     pour une identité avec compte. Le titre porte la hiérarchie ; les
     sections sont des h3. -->
<div class="card border-line bg-base-100/80 max-sm:card-sm border shadow-lg">
  <div class="card-body gap-4 max-sm:px-2 md:gap-6">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="card-title">Vos activités</h2>
      <a class="btn btn-ghost btn-sm" href={p("/dashboard/user")}>
        <Settings size={16} class="shrink-0" />
        Mon compte
      </a>
    </header>

    <div class="flex flex-col gap-4 text-sm md:gap-6">
      <ExternalEventsCard {currentEvents} {userTeamIds} {loading} />

      <div
        class="grid grid-cols-1 gap-4 md:gap-6 {globalState.isAuthenticated
          ? 'md:grid-cols-3'
          : 'md:grid-cols-2'}"
      >
        <DocQuickAccess />
        <LatestRecipesCard />
        {#if globalState.isAuthenticated}
          <LatestFavoritesCard />
        {/if}
      </div>
    </div>
  </div>
</div>
