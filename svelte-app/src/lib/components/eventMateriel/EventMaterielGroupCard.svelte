<script lang="ts">
  import type {
    MaterielGroup,
    EventMaterielStatus,
  } from "$lib/types/event-materiel.types";
  import type { EventMateriel } from "$lib/types/pb";
  import { eventMaterielStore } from "$lib/stores/EventMaterielStore.svelte";
  import {
    getEventMaterielStatusConfig,
    getMaterielTypeBadgeClass,
    getMaterielTypeColorClass,
    getMaterielTypeConfig,
  } from "$lib/utils/materiel.utils";
  import EventMaterielBadgeStatus from "./EventMaterielBadgeStatus.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import {
    Check,
    ChefHat,
    CircleAlert,
    CircleDot,
    ClipboardEdit,
    Flame,
    MapPin,
    Package,
    Pencil,
    Plus,
    SoapDispenserDroplet,
    User,
    MessageSquare,
    MessageSquareWarning,
    Utensils,
    Wrench,
    Zap,
    CookingPot,
  } from "@lucide/svelte";

  interface Props {
    group: MaterielGroup;
    canEdit?: boolean;
    onEditItem?: (item: EventMateriel) => void;
    onAddAllocation?: (headerId: string, status?: EventMaterielStatus) => void;
  }

  let { group, canEdit = true, onEditItem, onAddAllocation }: Props = $props();

  const header = $derived(group.header);

  // Type icon derived component
  const TypeIcon = $derived.by(() => {
    switch (header.type) {
      case "electronic":
        return Zap;
      case "cooking":
        return CookingPot;
      case "gaz":
        return Flame;
      case "dish":
        return Utensils;
      case "hygiene":
        return SoapDispenserDroplet;
      case "tools":
        return Wrench;
      case "manual":
        return ChefHat;
      case "other":
      default:
        return Package;
    }
  });

  function handleAddAllocation(headerId: string, status: EventMaterielStatus) {
    onAddAllocation?.(headerId, status);
  }

  function handleEditHeader() {
    onEditItem?.(header);
  }
</script>

<div
  class="card border-line bg-base-100 card-xs border shadow-sm"
  data-materiel-group={header.id}
>
  <div class="card-body">
    <!-- Header row -->
    <div class="flex flex-wrap items-center gap-3">
      <div class="flex flex-1 flex-col gap-1">
        <div class="item-center flex flex-wrap gap-x-4 gap-y-2">
          <button
            class="btn btn-ghost btn-sm"
            onclick={handleEditHeader}
            title="Editer"
          >
            <!-- Type icon -->
            <TypeIcon
              class="{getMaterielTypeColorClass(header.type)} size-5 shrink-0"
            />

            <!-- Name -->
            <span
              class="truncate text-base font-medium"
              role={header.name ? "heading" : undefined}
              aria-level={header.name ? 2 : undefined}>{header.name || ""}</span
            >

            <!-- Quantity -->
            <span class="badge badge-ghost">x{header.quantity || 0}</span>

            <!-- {#if canEdit}
              <button
                class="btn-squarre btn btn-ghost btn-sm"
                onclick={handleEditHeader}
                title="Editer"
              >
                <Pencil class="size-3" />
              </button>
            {/if} -->
            <!-- Type badge -->
            <!-- <span
              class="badge hidden sm:flex {getMaterielTypeBadgeClass(
                header.type,
              )} badge-soft badge-sm gap-1 py-0"
            >
              {getMaterielTypeConfig(header.type).label}
            </span> -->
          </button>
          <!-- Allocations (always visible) -->
          {#if group.allocations.length > 0}
            <div class="flex flex-wrap items-center gap-x-2">
              {#each group.allocations as alloc (alloc.id)}
                {@const allocStatus = eventMaterielStore.resolveStatus(alloc)}
                {@const allocConfig = getEventMaterielStatusConfig(allocStatus)}
                {@const AllocIcon =
                  allocStatus === "confirmed"
                    ? Check
                    : allocStatus === "to_check"
                      ? CircleDot
                      : CircleAlert}
                <button
                  class="flex flex-wrap items-center gap-2 rounded-md px-2 py-1 {allocConfig.bgClass} group hover:cursor-pointer hover:shadow-sm"
                  onclick={(e) => {
                    e.stopPropagation();
                    onEditItem?.(alloc);
                  }}
                  aria-label="Éditer l'allocation"
                >
                  <!-- Alloc info -->
                  {#if alloc.where}
                    <div class="flex items-center gap-1 sm:text-sm">
                      <MapPin class="h-3 w-3 shrink-0" />
                      <span class="max-w-40 truncate">{alloc.where}</span>
                    </div>
                  {/if}
                  {#if alloc.who}
                    <div class="flex items-center gap-1 sm:text-sm">
                      <User class="h-3 w-3 shrink-0" />
                      <span class="truncate">{alloc.who}</span>
                    </div>
                  {/if}
                  {#if alloc.fromTeamName}
                    <span
                      class="text-base-content/50 max-w-30 truncate text-sm sm:text-xs"
                    >
                      ({alloc.fromTeamName})
                    </span>
                  {/if}

                  {#if alloc.notes}
                    <div
                      class="max-w-24"
                      {@attach tooltip({ text: alloc.notes, placement: "top" })}
                    >
                      <span class="text-base-content/60 max-w-24 truncate">
                        <MessageSquareWarning class="inline-block size-4" />
                      </span>
                    </div>
                  {/if}

                  <!-- Alloc status -->
                  <span
                    class="badge {allocConfig.badgeClass}  gap-1 py-0"
                    title={allocConfig.label}
                  >
                    <AllocIcon class="size-3" />
                    {allocConfig.label} x{alloc.quantity || 0}
                  </span>

                  <!-- Edit alloc -->
                  {#if canEdit && onEditItem}
                    <Pencil class="ms-2 size-3.5 group-hover:scale-105" />
                  {/if}

                  <!-- Loan indicator (visual only) -->
                  {#if alloc.loanId}
                    <ClipboardEdit class="ms-1 size-3.5 opacity-50" />
                  {/if}
                </button>
              {/each}

              <!-- Add allocation button removed -->
            </div>
          {/if}
          <!-- Status badges -->
          <div class="ml-auto">
            <EventMaterielBadgeStatus
              {group}
              onEditHeader={handleEditHeader}
              onAddAllocation={handleAddAllocation}
            />
          </div>
        </div>
        <!-- Note row -->
        {#if header.notes}
          <div class="flex items-center gap-1 ps-4 text-xs italic opacity-50">
            <MessageSquare class="size-3 shrink-0" />
            <button
              class="max-w-54 truncate p-0 text-left transition-opacity hover:opacity-100"
              onclick={handleEditHeader}
            >
              {header.notes.length > 80
                ? header.notes.slice(0, 80) + "..."
                : header.notes}
            </button>
          </div>
        {/if}
      </div>
    </div>
  </div>
</div>
