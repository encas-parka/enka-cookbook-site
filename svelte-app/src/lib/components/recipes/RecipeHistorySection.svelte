<script lang="ts">
  /**
   * Historique d'une recette — versions passées, comparaison à la demande.
   *
   * Le hook serveur stocke désormais l'**état avant remplacement** : chaque
   * révision est une version écrasée, et la version actuelle reste portée par
   * la fiche. La liste ne contient donc que des versions antérieures ; la
   * restauration vit dans le panneau de comparaison, après consultation.
   *
   * La section est repliée par défaut et charge les révisions au premier
   * dépliage : la fiche reste silencieuse tant qu'on ne demande pas
   * l'historique.
   */
  import { ChevronRight, Eye, History, RefreshCw } from "@lucide/svelte";
  import {
    recipeRevisionsStore,
    type RecipeRevisionView,
  } from "$lib/stores/RecipeRevisionsStore.svelte";
  import {
    formatDateRelative,
    formatDateWdDayMonthShort,
  } from "$lib/utils/date-helpers";

  interface Props {
    recipeId: string;
    /** Ouvre le panneau de comparaison sur la version choisie. */
    onCompare: (revision: RecipeRevisionView) => void;
  }

  let { recipeId, onCompare }: Props = $props();

  let expanded = $state(false);
  let trackedRecipeId: string | null = null;

  // Navigation vers une autre recette : l'historique se replie et repartira
  // d'une lecture fraîche au prochain dépliage.
  $effect(() => {
    if (recipeId !== trackedRecipeId) {
      trackedRecipeId = recipeId;
      expanded = false;
    }
  });

  const revisions = $derived(recipeRevisionsStore.revisions(recipeId));
  const loaded = $derived(recipeRevisionsStore.hasLoaded(recipeId));
  const loading = $derived(recipeRevisionsStore.loading);
  const readError = $derived(recipeRevisionsStore.readError);

  async function loadRevisions(force = false): Promise<void> {
    if (!force && recipeRevisionsStore.hasLoaded(recipeId)) return;
    await recipeRevisionsStore.load(recipeId, { force });
  }

  function toggle(): void {
    expanded = !expanded;
    if (expanded) void loadRevisions();
  }

  function revisionDateLabel(created: string): string {
    return formatDateWdDayMonthShort(created);
  }
</script>

<section class="print:hidden" data-section="recipe-history">
  <button
    type="button"
    class="rounded-box border-line bg-base-100/80 flex w-full items-center justify-between gap-3 border p-4 text-left shadow-sm"
    aria-expanded={expanded}
    aria-controls="recipe-history-list"
    data-action="toggle-history"
    onclick={toggle}
  >
    <span class="text-primary flex items-center gap-2 text-base font-semibold">
      <History class="size-4 shrink-0" aria-hidden="true" />
      Historique des modifications
      {#if loaded && revisions.length > 0}
        <span class="badge badge-ghost badge-sm">{revisions.length}</span>
      {/if}
    </span>
    <ChevronRight
      class="text-base-content/60 size-4 shrink-0 transition-transform {expanded
        ? 'rotate-90'
        : ''}"
      aria-hidden="true"
    />
  </button>

  {#if expanded}
    <div id="recipe-history-list" class="mt-3">
      {#if readError}
        <div class="alert alert-warning mb-3" data-role="history-error">
          <span>{readError}</span>
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => loadRevisions(true)}
            disabled={loading}
            data-action="retry-history"
          >
            Réessayer
          </button>
        </div>
      {/if}

      {#if loading && revisions.length === 0}
        <div class="flex items-center justify-center py-6">
          <span class="loading loading-sm loading-spinner"></span>
        </div>
      {:else if !loaded && !readError}
        <div class="flex items-center justify-center py-6">
          <span class="loading loading-sm loading-spinner"></span>
        </div>
      {:else if revisions.length === 0}
        {#if !readError}
          <p class="text-base-content/60 text-sm">
            Aucune version antérieure enregistrée pour cette recette.
          </p>
        {/if}
      {:else}
        <ol class="space-y-2">
          {#each revisions as revision (revision.id)}
            <li
              class="border-line bg-base-100 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 max-md:shadow-sm"
              data-revision-id={revision.id}
            >
              <div class="min-w-0">
                <p class="text-sm">
                  Remplacée le {revisionDateLabel(revision.created)}
                  {#if revision.authorName}
                    <span class="text-base-content/70">
                      · par {revision.authorName}
                    </span>
                  {/if}
                </p>
                <time
                  class="text-base-content/60 text-xs"
                  datetime={revision.created}
                >
                  {formatDateRelative(revision.created)}
                </time>
              </div>

              <button
                type="button"
                class="btn btn-outline btn-primary btn-xs gap-1"
                onclick={() => onCompare(revision)}
                data-action="compare-revision"
                aria-label="Comparer la version du {revisionDateLabel(
                  revision.created,
                )}"
              >
                <Eye class="size-3.5" aria-hidden="true" />
                Comparer
              </button>
            </li>
          {/each}
        </ol>
      {/if}
    </div>
  {/if}
</section>
