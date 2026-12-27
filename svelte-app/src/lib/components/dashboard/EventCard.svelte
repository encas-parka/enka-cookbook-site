<script lang="ts">
  import {
    Calendar,
    Users,
    UserCheck,
    ChefHat,
    ArrowRight,
    Rocket,
    FileText,
    Image,
    ShoppingCart,
    ListTodo,
    Package,
    CircleSlash,
  } from "@lucide/svelte";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import { navigate } from "$lib/router";
  import { formatDateRange } from "$lib/utils/date-helpers";
  import { getEventDates } from "$lib/utils/events.utils";
  import {
    getMealsCount,
    getTotalRecipes,
  } from "$lib/utils/event-stats-helpers";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import BadgeEventStatus from "../ui/BadgeEventStatus.svelte";
  import ActionMenu from "../ui/ActionMenu.svelte";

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
      ? "border-line bg-base-100 group relative flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors hover:border-accent/60 max-md:shadow-sm"
      : "bg-base-200/60 hover:bg-base-200 group relative flex cursor-pointer items-start gap-3 rounded-lg p-3 shadow-sm transition-colors",
  );

  // `btn-soft` est réservé aux surfaces `base-100` ; la variante carte, posée
  // sur `base-200/60`, garde l'outline.
  const actionButtonClass = $derived(
    variant === "row"
      ? "btn btn-soft btn-secondary btn-sm border-secondary/40"
      : "btn btn-outline btn-secondary btn-sm",
  );

  // Dates dérivées du JSON `date` (fallback : dates des repas)
  const eventDates = $derived(getEventDates(event));

  const dateLabel = $derived.by(() => {
    const start = event.dateStart || eventDates[0] || null;
    const end = event.dateEnd || eventDates[eventDates.length - 1] || null;
    return formatDateRange(start, end);
  });

  const teamLabel = $derived(
    event.teams && event.teams.length > 0
      ? teamsStore.teamNames(event.teams).join(", ")
      : "",
  );
</script>

<div class="{surfaceClass} {cardClass} @container" data-event-id={event.id}>
  <!-- Surface d'ouverture : elle couvre la carte, les textes sont en
       `pointer-events-none` et les actions passent au-dessus (z-10). -->
  <button
    type="button"
    class="focus-visible:ring-accent/60 absolute inset-0 z-0 cursor-pointer rounded-lg border-0 bg-transparent p-0 focus-visible:ring-2 focus-visible:outline-none"
    aria-label="Voir les détails de {event.name}"
    title="Voir les détails de {event.name}"
    onclick={() => navigate(`/event/${event.id}`)}
  ></button>

  <div class="pointer-events-none relative flex min-w-0 flex-1 flex-col gap-6">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div
        class="text-primary min-w-0 truncate text-base font-semibold"
        title={event.name}
      >
        {event.name}
      </div>

      {#if dateLabel}
        <div
          class="flex shrink-0 items-center gap-2 font-medium"
          data-role="event-date"
        >
          <Calendar class="h-4 w-4" />
          {dateLabel}
        </div>
      {/if}

      <BadgeEventStatus
        status={event.status}
        size="badge-sm"
        class="badge-outline shrink-0 font-medium"
      />

      {#if !compact}
        <div
          class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm"
        >
          {#if teamLabel}
            <div
              class="text-base-content/90 flex min-w-0 items-center gap-1 font-medium"
            >
              <Users size={14} class="shrink-0 -translate-y-0.5 stroke-3" />
              <span class="truncate" title={teamLabel}>{teamLabel}</span>
            </div>
          {/if}

          {#if event.contributors && event.contributors.length > 0}
            {const acceptedCount = $derived(
              event.contributors.filter((c) => c.status === "accepted").length,
            )}
            <div class="text-base-content/90 flex items-center gap-1">
              <UserCheck size={14} class="shrink-0 -translate-y-0.5" />
              <span
                >{acceptedCount} participant{acceptedCount > 1 ? "s" : ""}</span
              >
              {#if event.minContrib != null}
                <span>({event.minContrib} requis)</span>
              {/if}
            </div>
          {/if}

          <div class="text-base-content/70 flex items-center gap-1">
            <ChefHat size={14} class="shrink-0 -translate-y-0.5" />
            <span> {getMealsCount(event)} repas</span>
          </div>
        </div>
      {/if}

      {#if contributorStatus === "invited"}
        <div class="badge badge-lg badge-info ms-auto h-auto">
          <Rocket class="size-4 shrink-0" />
          Vous êtes invité à participer
        </div>
      {:else if contributorStatus === "declined"}
        <div class="badge badge-lg badge-ghost ms-auto h-auto">
          <CircleSlash class="size-4 shrink-0" />
          Invitation déclinée
        </div>
      {/if}
    </div>

    {#if !compact}
      <div
        class="pointer-events-none relative z-10 flex flex-wrap justify-end gap-2"
      >
        <button
          class="pointer-events-auto {actionButtonClass}"
          data-action="recipes"
          onclick={() => navigate(`/event/${event.id}/recipes`)}
        >
          <FileText class="size-4 shrink-0 @max-xs:size-3" />
          Recettes ({getTotalRecipes(event)})
        </button>

        <button
          class="pointer-events-auto {actionButtonClass}"
          data-action="products"
          onclick={() => navigate(`/event/${event.id}/products`)}
        >
          <ShoppingCart class="size-4 shrink-0 @max-xs:size-3" />
          Produits
        </button>

        <button
          class="pointer-events-auto {actionButtonClass}"
          data-action="todos"
          onclick={() => navigate(`/event/${event.id}/todos`)}
        >
          <ListTodo class="size-4 shrink-0 @max-xs:size-3" />
          Tâches
        </button>

        <button
          class="pointer-events-auto {actionButtonClass}"
          data-action="materiel"
          onclick={() => navigate(`/event/${event.id}/materiel`)}
        >
          <Package class="size-4 shrink-0 @max-xs:size-3" />
          Matériel
        </button>

        <!-- Affiches et Documents en boutons plats dès que la carte est
             assez large ; repli dans le burger ci-dessous en dessous de
             `@md` (28rem), donc en mobile. -->
        <button
          class="pointer-events-auto @max-md:hidden {actionButtonClass}"
          data-action="posters"
          onclick={() => navigate(`/event/${event.id}/posters`)}
        >
          <Image class="size-4 shrink-0 @max-xs:size-3" />
          Affiches
        </button>

        <button
          class="pointer-events-auto @max-md:hidden {actionButtonClass}"
          data-action="documents"
          onclick={() => navigate(`/event/${event.id}/documents`)}
        >
          <FileText class="size-4 shrink-0 @max-xs:size-3" />
          Documents
        </button>

        <div class="@md:hidden">
          <ActionMenu label="Plus d'actions" triggerClass={actionButtonClass}>
            {#snippet items(close)}
              <li>
                <button
                  data-action="posters"
                  onclick={() => {
                    close();
                    navigate(`/event/${event.id}/posters`);
                  }}
                >
                  <Image class="size-4 shrink-0" />
                  Affiches
                </button>
              </li>
              <li>
                <button
                  data-action="documents"
                  onclick={() => {
                    close();
                    navigate(`/event/${event.id}/documents`);
                  }}
                >
                  <FileText class="size-4 shrink-0" />
                  Documents
                </button>
              </li>
            {/snippet}
          </ActionMenu>
        </div>
      </div>
    {/if}
  </div>

  <ArrowRight
    class="pointer-events-none mt-1 h-4 w-4 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-70"
    aria-hidden="true"
  />
</div>
