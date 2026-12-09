<script lang="ts">
  import { onMount } from "svelte";
  import { teamdocsStore } from "$lib/stores/TeamdocsStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { p } from "$lib/router";
  import { FileText, Plus, FilePlus, ArrowRight } from "@lucide/svelte";
  import DocCard from "./DocCard.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import SectionCard from "$lib/components/ui/SectionCard.svelte";
  import type { Teamdocs } from "$lib/types/pb";

  interface Props {
    /** Si absent : tous les documents accessibles, toutes équipes. */
    teamId?: string;
    /** Nombre maximum de documents affichés. */
    limit?: number;
  }

  let { teamId, limit = 5 }: Props = $props();

  // Récupérer les derniers documents triés par updatedAt. Le bridge Dexie
  // porte le cache : ne pas le masquer derrière `isInitialized`.
  const latestDocs = $derived.by(() => {
    const docs = teamId
      ? teamdocsStore.getTeamDocuments(teamId)
      : teamdocsStore.documents;

    return [...docs]
      .sort((a, b) => {
        const dateA = a.updated ? new Date(a.updated).getTime() : 0;
        const dateB = b.updated ? new Date(b.updated).getTime() : 0;
        return dateB - dateA; // Plus récent d'abord
      })
      .slice(0, limit);
  });

  /** Contexte visible quand la liste n'est pas déjà scopée à une équipe. */
  function contextLabels(doc: Teamdocs): string[] {
    const labels: string[] = [];

    if (doc.eventId) {
      const event = eventsStore.getEventById(doc.eventId);
      if (event) labels.push(event.name);
    }
    if (doc.teamId) {
      const team = teamsStore.getTeamById(doc.teamId);
      if (team) labels.push(team.name);
    }

    return labels;
  }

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

{#snippet createFooter()}
  <a
    class="btn btn-primary sm:btn-sm"
    href={p(`/createdocument/${teamId}/new`)}
  >
    <Plus class="h-4 w-4 shrink-0" />
    Créer un document
  </a>
{/snippet}

<!-- La carte N1 est portée par DashboardActivityCard ou TeamDashboardCard. -->
<SectionCard
  section="documents"
  title="Documents récents"
  icon={FileText}
  subtitle={teamId ? undefined : "Toutes équipes"}
  footer={teamId ? createFooter : undefined}
>
  {#snippet actions()}
    {#if teamId}
      <a
        class="btn btn-link btn-sm"
        href={p(`/documents/${teamId}`)}
        title="Voir tous les documents"
      >
        Voir tout
        <ArrowRight class="size-4 shrink-0" />
      </a>
    {/if}
  {/snippet}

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
      <p class="text-base-content/60 text-sm">Aucun document</p>
    </div>
  {:else}
    <div class="space-y-2 max-md:space-y-3">
      {#each latestDocs as doc (doc.id)}
        <DocCard
          {doc}
          teamId={teamId ?? doc.teamId ?? undefined}
          eventId={doc.eventId ?? undefined}
          contextLabels={teamId ? [] : contextLabels(doc)}
          variant="row"
        />
      {/each}
    </div>
  {/if}
</SectionCard>
