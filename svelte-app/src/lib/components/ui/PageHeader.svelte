<script lang="ts">
  /**
   * Header de page N0 : identité (titre + badge + dates), contexte (L2),
   * actions de page (L3). Le composant ne connaît ni les events ni les
   * emprunts : les pages passent les données et les snippets.
   *
   * Convention complète : docs/ui-conventions.md § Header de page.
   */
  import { Calendar } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  interface Props {
    /** Titre de la page ; ignoré si `titleSnippet` est fourni. */
    title?: string;
    /** Titre personnalisé (ex. titre éditable) : doit rendre le h1. */
    titleSnippet?: Snippet;
    /** Badge de statut unique, dans le bloc aligné à droite. */
    badge?: Snippet;
    /** Période déjà formatée, alignée à droite. */
    dateRange?: string;
    /** Informations complémentaires (L2), en lecture seule. */
    meta?: Snippet;
    /** Actions de page (L3), alignées à droite. */
    actions?: Snippet;
    class?: string;
  }

  let {
    title = "",
    titleSnippet,
    badge,
    dateRange = "",
    meta,
    actions,
    class: className = "",
  }: Props = $props();
</script>

<div class="mb-10 space-y-3 {className}">
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    {#if titleSnippet}
      {@render titleSnippet()}
    {:else}
      <h1 class="text-xl font-bold text-balance sm:text-2xl">{title}</h1>
    {/if}
    <div class="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
      {#if dateRange}
        <div
          class="ms-auto flex min-w-0 items-center gap-2 text-right text-base font-medium"
        >
          <Calendar class="size-4 shrink-0 opacity-60" aria-hidden="true" />
          <span>{dateRange}</span>
        </div>
      {/if}
      {#if badge}
        <div class="shrink-0">{@render badge()}</div>
      {/if}
    </div>
  </div>
  {#if meta}
    <div>{@render meta()}</div>
  {/if}
  {#if actions}
    <div class="flex flex-wrap justify-end gap-2">
      {@render actions()}
    </div>
  {/if}
</div>
