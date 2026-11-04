<script lang="ts">
  import { onMount } from "svelte";
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { p } from "$lib/router";
  import {
    FileText,
    ArrowBigRight,
    Plus,
    FilePlus,
    ArrowRight,
  } from "@lucide/svelte";
  import DocCard from "./DocCard.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";

  interface Props {
    teamId: string;
  }

  let { teamId }: Props = $props();

  // Récupérer les 5 derniers documents triés par updatedAt. Le bridge Dexie
  // porte le cache : ne pas le masquer derrière `isInitialized`.
  const latestDocs = $derived.by(() => {
    return teamdocsStore
      .getTeamDocuments(teamId)
      .sort((a, b) => {
        const dateA = a.updated ? new Date(a.updated).getTime() : 0;
        const dateB = b.updated ? new Date(b.updated).getTime() : 0;
        return dateB - dateA; // Plus récent d'abord
      })
      .slice(0, 5);
  });

  // Initialiser le store si nécessaire
  onMount(async () => {
    if (!teamdocsStore.isInitialized) {
      try {
        await teamdocsStore.initialize();
      } catch {
        // `syncFailed` porte l'état ; la carte affiche la relance.
      }
    }
  });
</script>

<div class="card border-neutral/20 bg-base-100 card-sm border shadow-sm">
  <div class="card-body">
    <div class="flex flex-wrap items-center justify-between">
      <h2 class="card-title flex items-center gap-2">
        <FileText class="text-primary h-5 w-5" />
        Documents récents
      </h2>
      <a
        class="btn btn-link btn-sm"
        href={p(`/documents/${teamId}`)}
        title="Voir tous les documents"
      >
        Voir tout
        <ArrowRight class="size-4" />
      </a>
    </div>

    {#if latestDocs.length === 0 && teamdocsStore.syncFailed === null}
      <div class="py-6 text-center">
        <span class="loading loading-md loading-spinner text-primary"></span>
        <p class="text-base-content/60 mt-2 text-sm">Chargement...</p>
      </div>
    {:else if latestDocs.length === 0 && teamdocsStore.syncFailed === true}
      <RetryNotice
        message="Impossible de charger les documents."
        retrying={teamdocsStore.loading}
        onRetry={() => teamdocsStore.retry()}
      />
    {:else if latestDocs.length === 0}
      <div class="py-6 text-center">
        <FilePlus size={32} class="text-base-content/20 mx-auto mb-3" />
        <p class="text-base-content/60 mb-4 text-sm">Aucun document</p>
      </div>
    {:else}
      <div class="space-y-2">
        {#each latestDocs as doc (doc.id)}
          <DocCard {doc} {teamId} />
        {/each}
      </div>
    {/if}
    <!-- Bouton Créer -->
    <div class="card-actions mt-4 justify-end pt-4">
      <a
        class="btn btn-soft btn-primary sm:btn-sm"
        href={p(`/createdocument/${teamId}/new`)}
      >
        <Plus class="h-4 w-4" />
        Créer un document
      </a>
    </div>
  </div>
</div>
