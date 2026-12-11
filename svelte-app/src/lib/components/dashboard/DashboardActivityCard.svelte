<script lang="ts">
  import { Settings } from "@lucide/svelte";
  import { p } from "$lib/router";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import ExternalEventsCard from "./ExternalEventsCard.svelte";
  import LatestRecipesCard from "./LatestRecipesCard.svelte";
  import DocQuickAccess from "$lib/components/documents/DocQuickAccess.svelte";
  import LatestFavoritesCard from "./LatestFavoritesCard.svelte";
  import LatestLoansCard from "./LatestLoansCard.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";

  interface Props {
    currentEvents: EnrichedEvent[];
    userTeamIds: string[];
    loading?: boolean;
  }

  let { currentEvents, userTeamIds, loading = false }: Props = $props();
</script>

<!-- Carte N1 du dashboard personnel : événements en pleine largeur, puis
     documents, recettes et — pour une identité avec compte — réservations
     et favoris en grille 2×2. Le titre porte la hiérarchie ; les sections
     sont des h3. -->
<div class="card border-line bg-base-100/80 border shadow-lg">
  <div class="card-body gap-4 max-sm:px-3 md:gap-6">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h2>Vos activités</h2>
      <a class="btn btn-ghost btn-sm" href={p("/dashboard/user")}>
        <Settings size={16} class="shrink-0" />
        Mon compte
      </a>
    </header>

    <div class="flex flex-col gap-10 text-sm md:gap-6">
      <ExternalEventsCard {currentEvents} {userTeamIds} {loading} />

      <div class="grid grid-cols-1 gap-10 md:grid-cols-2 md:gap-6">
        <DocQuickAccess />
        <LatestRecipesCard />
        {#if globalState.isAuthenticated}
          <LatestLoansCard {userTeamIds} />
          <LatestFavoritesCard />
        {/if}
      </div>
    </div>
  </div>
</div>
