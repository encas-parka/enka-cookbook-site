<script lang="ts">
  import type { EnrichedEvent } from "$lib/types/events.d";
  import ExternalEventsCard from "./ExternalEventsCard.svelte";
  import LatestRecipesCard from "./LatestRecipesCard.svelte";
  import DocQuickAccess from "$lib/components/documents/DocQuickAccess.svelte";

  interface Props {
    currentEvents: EnrichedEvent[];
    userTeamIds: string[];
    loading?: boolean;
  }

  let { currentEvents, userTeamIds, loading = false }: Props = $props();
</script>

<!-- Carte N1 du dashboard personnel : événements + recettes à gauche,
     documents récents à droite. Sans titre : les sections portent la
     hiérarchie (h2). -->
<div class="card border-line bg-base-100 max-sm:card-sm border shadow-sm">
  <div class="card-body gap-6 max-sm:px-2">
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-6">
      <div class="flex flex-col gap-6 lg:col-span-4">
        <ExternalEventsCard {currentEvents} {userTeamIds} {loading} />
        <LatestRecipesCard />
      </div>
      <div class="lg:col-span-2">
        <DocQuickAccess />
      </div>
    </div>
  </div>
</div>
