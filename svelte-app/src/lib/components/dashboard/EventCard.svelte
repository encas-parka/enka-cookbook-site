<script lang="ts">
  import {
    Calendar,
    Users,
    ChefHat,
    ArrowRight,
    Rocket,
    Edit,
    FileText,
    Image,
    ShoppingCart,
    ListTodo,
    Package,
    CircleSlash,
  } from "@lucide/svelte";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import { navigate } from "$lib/router";
  import { formatDateShort } from "@/lib/utils/products-display";
  import { getEventDates } from "$lib/utils/events.utils";
  import {
    getMealsCount,
    getTotalRecipes,
  } from "$lib/utils/event-stats-helpers";
  import { slide } from "svelte/transition";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import BadgeEventStatus from "../ui/BadgeEventStatus.svelte";

  interface Props {
    event: EnrichedEvent;
    cardClass?: string;
    contributorStatus?: "invited" | "declined" | null;
    /** `card` = surface autonome (pages listes) ; `row` = rangée N3 (dashboard). */
    variant?: "card" | "row";
    /** Ligne réduite au titre, à la date et au statut (invitation déclinée). */
    compact?: boolean;
  }

  let {
    event,
    cardClass = "",
    contributorStatus = null,
    variant = "card",
    compact = false,
  }: Props = $props();

  const surfaceClass = $derived(
    variant === "row"
      ? "border-line bg-base-100 group flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:border-accent/60 max-md:shadow-sm"
      : "bg-base-200/60 hover:bg-base-200 flex cursor-pointer items-start gap-3 rounded-lg p-3 shadow-sm transition-colors",
  );

  // Dates dérivées du JSON `date` (fallback : dates des repas)
  const eventDates = $derived(getEventDates(event));
</script>

<div
  class="{surfaceClass} {cardClass} @container"
  onclick={() => navigate(`/event/${event.id}`)}
  role="button"
  tabindex="0"
  title="Voir les détails de {event.name}"
  onkeydown={(e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      navigate(`/event/${event.id}`);
    }
  }}
  transition:slide
>
  <div class="min-w-0 flex-1 space-y-4">
    <div class="flex flex-wrap items-center gap-4">
      <div class="text-primary truncate text-base font-semibold">
        {event.name}
      </div>
      <div class="badge h-auto font-medium">
        {#if eventDates.length > 1 && event.dateStart && event.dateEnd}
          <Calendar class="h-4 w-4" />
          {formatDateShort(event.dateStart)} au {formatDateShort(event.dateEnd)}
        {:else if event.dateStart}
          <Calendar class="h-4 w-4" />
          {formatDateShort(event.dateStart)}
        {/if}
      </div>

      <BadgeEventStatus
        status={event.status}
        size="badge-sm"
        class="badge-outline font-medium"
      />

      {#if contributorStatus === "invited"}
        <div class="badge badge-lg badge-info ms-auto h-auto">
          <Rocket class="size-4" />
          Vous êtes invité à participer
        </div>
      {:else if contributorStatus === "declined"}
        <div class="badge badge-lg badge-ghost ms-auto h-auto">
          <CircleSlash class="size-4" />
          Invitation déclinée
        </div>
      {/if}
    </div>

    {#if !compact}
      <!-- Métadonnées -->
      <div
        class="text-base-content/70 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
      >
        {#if event.teams && event.teams.length > 0}
          <div class="text-primary flex items-center gap-1 font-semibold">
            <Users class="h-3 w-3 stroke-3" />
            <span>{teamsStore.teamNames(event.teams).join(", ")}</span>
          </div>
        {/if}

        {#if event.contributors && event.contributors.length > 0}
          {@const acceptedCount = event.contributors.filter(
            (c) => c.status === "accepted",
          ).length}
          <div class="text-base-content/90 flex items-center gap-1">
            <Users class="h-3 w-3" />
            <span
              >{acceptedCount} participant{acceptedCount > 1 ? "s" : ""}</span
            >
            <span>({event.minContrib} requis)</span>
          </div>
        {/if}

        <div class="flex items-center gap-1">
          <ChefHat class="h-3 w-3" />
          <span>{getMealsCount(event)} repas</span>
        </div>
      </div>

      <!-- Actions -->
      <div class="mt-6 flex flex-wrap justify-center gap-2 sm:justify-end">
        <button
          class="btn btn-outline btn-secondary btn-sm"
          data-action="edit"
          onclick={(e) => {
            e.stopPropagation();
            navigate(`/event/${event.id}`);
          }}
        >
          <Edit class="size-4 @max-xs:size-3" />
          Éditer
        </button>

        <button
          class="btn btn-outline btn-secondary btn-sm"
          onclick={(e) => {
            e.stopPropagation();
            navigate(`/event/${event.id}/recipes`);
          }}
        >
          <FileText class="size-4 @max-xs:size-3" />
          Recettes ({getTotalRecipes(event)})
        </button>

        <button
          class="btn btn-outline btn-secondary btn-sm"
          onclick={(e) => {
            e.stopPropagation();
            navigate(`/event/${event.id}/products`);
          }}
        >
          <ShoppingCart class="size-4 @max-xs:size-3" />
          Produits
        </button>

        <button
          class="btn btn-outline btn-secondary btn-sm"
          onclick={(e) => {
            e.stopPropagation();
            navigate(`/event/${event.id}/posters`);
          }}
        >
          <Image class="size-4 @max-xs:size-3" />
          Affiches
        </button>

        <button
          class="btn btn-outline btn-secondary btn-sm"
          onclick={(e) => {
            e.stopPropagation();
            navigate(`/event/${event.id}/documents`);
          }}
        >
          <FileText class="size-4 @max-xs:size-3" />
          Documents
        </button>

        <button
          class="btn btn-outline btn-secondary btn-sm"
          onclick={(e) => {
            e.stopPropagation();
            navigate(`/event/${event.id}/todos`);
          }}
        >
          <ListTodo class="size-4 @max-xs:size-3" />
          Tâches
        </button>

        <button
          class="btn btn-outline btn-secondary btn-sm"
          onclick={(e) => {
            e.stopPropagation();
            navigate(`/event/${event.id}/materiel`);
          }}
        >
          <Package class="size-4 @max-xs:size-3" />
          Matériel
        </button>
      </div>
    {/if}
  </div>

  <ArrowRight
    class="mt-1 h-4 w-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
  />
</div>
