<script lang="ts">
  import type { Teamdocs } from "$lib/types/pb";
  import { formatDateRelative } from "$lib/utils/date-helpers";
  import { p } from "$lib/router";
  import { FileText, Calendar, Clock, ArrowRight } from "@lucide/svelte";

  interface Props {
    doc: Teamdocs;
    teamId?: string;
    eventId?: string;
    highlightedTags?: string[];
    /** Contexte affiché en badge (nom d'équipe ou d'événement). */
    contextLabels?: string[];
    bgClass?: string;
    /** `card` = surface autonome (pages listes) ; `row` = rangée N3 (dashboard). */
    variant?: "card" | "row";
  }

  let {
    doc,
    teamId,
    eventId,
    highlightedTags = [],
    contextLabels = [],
    bgClass = "bg-base-200/60",
    variant = "card",
  }: Props = $props();

  const surfaceClass = $derived(
    variant === "row"
      ? "border-line bg-base-100 group flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors hover:border-accent/60 max-md:shadow-sm"
      : `${bgClass} group hover:bg-base-200 flex cursor-pointer items-start gap-3 rounded-lg p-4 shadow-sm transition-colors hover:shadow-md`,
  );

  const href = $derived(
    eventId
      ? p(`/event/${eventId}/document/${doc.id}`)
      : teamId
        ? p(`/documents/${teamId}/${doc.id}`)
        : "#",
  );
</script>

<a class={surfaceClass} {href}>
  <div class="min-w-0 flex-1">
    <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
      <!-- Title with icon -->
      <div class="text-primary flex items-center gap-2">
        <FileText class="text-primary h-4 w-4 shrink-0" />
        <div class="truncate text-sm font-medium">
          {doc.title}
        </div>
      </div>

      <!-- Status badge -->
      <!-- {#if doc.status}
        <div class="badge {getStatusBadge(doc.status)} badge-xs">
          {getStatusLabel(doc.status)}
        </div>
      {/if} -->

      <div class="flex flex-wrap gap-x-2">
        <!-- Contexte (équipe / événement) -->
        {#if contextLabels.length > 0}
          <div class="flex flex-wrap gap-1">
            {#each contextLabels as label}
              <span class="badge badge-outline badge-secondary badge-sm">
                {label}
              </span>
            {/each}
          </div>
        {/if}

        <!-- Tags -->
        {#if doc.tags && doc.tags.length > 0}
          <div class="flex flex-wrap gap-1">
            {#each doc.tags as tag}
              <span
                class={[
                  "badge badge-ghost badge-sm",
                  { "badge-primary": highlightedTags.includes(tag) },
                ]}
              >
                #{tag}
              </span>
            {/each}
          </div>
        {/if}
      </div>

      <!-- Metadata -->
      <div class="text-base-content/50 me-4 flex items-center gap-3 text-xs">
        <!-- Created date -->
        {#if !doc.updated}
          <div class="flex items-center gap-1">
            <Calendar class="h-3 w-3" />
            <span>Crée {formatDateRelative(doc.created)}</span>
          </div>
        {/if}

        <!-- Updated date (if different from created) -->
        {#if doc.updated && doc.updated !== doc.created}
          <div class="flex items-center gap-1">
            <Clock class="h-3 w-3" />
            <span>Modifié {formatDateRelative(doc.updated)}</span>
          </div>
        {/if}
      </div>
    </div>
  </div>

  <div class="flex shrink-0 flex-col items-start gap-3 sm:flex-row">
    <ArrowRight
      class="mt-0.5 h-4 w-4 opacity-40 {variant === 'row'
        ? 'transition-transform group-hover:translate-x-0.5 group-hover:opacity-70'
        : ''}"
    />
  </div>
</a>
