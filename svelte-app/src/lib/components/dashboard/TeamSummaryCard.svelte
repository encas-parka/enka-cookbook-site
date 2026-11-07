<script lang="ts">
  import { Users, Calendar, CheckCircle, XCircle, Plus } from "@lucide/svelte";
  import { p } from "$lib/router";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import TeamDetailModal from "$lib/components/teams/TeamDetailModal.svelte";
  import { nativeTeamsStore as teamsStore } from "$lib/stores/NativeTeamsStore.svelte";
  import CreateTeamModal from "../teams/CreateTeamModal.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";

  interface Team {
    id: string;
    name: string;
    description?: string | null;
    members: readonly unknown[];
  }

  interface PendingInvite {
    teamId: string;
    teamName: string;
    membershipId: string;
  }

  interface Props {
    teams: Team[];
    invitations: PendingInvite[];
    loading?: boolean;
  }

  let { teams = [], invitations = [], loading = false }: Props = $props();

  // État pour le modal de détails d'équipe
  let selectedTeamId = $state<string | null>(null);

  let createModalOpen = $state(false);

  function openCreateModal() {
    createModalOpen = true;
  }

  function closeCreateModal() {
    createModalOpen = false;
  }

  function handleTeamCreated(teamId: string) {
    closeCreateModal();
    openTeamDetailModal(teamId);
  }

  function openTeamDetailModal(teamId: string) {
    selectedTeamId = teamId;
  }

  function closeTeamDetailModal() {
    selectedTeamId = null;
  }
</script>

<div class="card border-base-200 bg-base-100 border shadow-xl">
  <div class="card-body">
    <div class="flex items-center justify-between">
      <h2 class="card-title flex items-center gap-2">
        <Users class="text-primary h-5 w-5" />
        Mes Équipes
      </h2>
      <a
        class="btn btn-ghost btn-sm"
        href={p("/dashboard/teams")}
        title="Voir toutes les équipes"
      >
        Voir tout
      </a>
    </div>

    {#if loading}
      <!-- Skeleton loader -->
      <div class="space-y-3 py-4">
        <div class="skeleton h-24 w-full rounded-lg"></div>
        <div class="skeleton h-24 w-full rounded-lg"></div>
        <div class="skeleton h-24 w-full rounded-lg"></div>
      </div>
    {:else if teams.length === 0 && invitations.length === 0}
      {#if teamsStore.count === 0 && teamsStore.syncFailed === null}
        <div class="flex justify-center py-6">
          <div class="text-center">
            <div class="loading loading-lg loading-spinner text-primary"></div>
            <p class="text-base-content/60 mt-4 text-sm">
              Chargement des équipes...
            </p>
          </div>
        </div>
      {:else if teamsStore.count === 0 && teamsStore.syncFailed === true}
        <RetryNotice
          message="Impossible de charger les équipes."
          retrying={teamsStore.loading}
          onRetry={() => teamsStore.retry()}
        />
      {:else}
        <div class="py-6 text-center">
          <Users class="mx-auto mb-3 h-12 w-12 opacity-20" />
          <p class="text-base-content/60 text-sm">
            Aucune équipe ou invitation
          </p>
          <a class="btn btn-primary btn-sm mt-3" href={p("/dashboard/teams")}>
            Créer une équipe
          </a>
        </div>
      {/if}
    {:else}
      <div class="space-y-4">
        <!-- Équipes -->
        {#if teams.length > 0}
          <div>
            <h3 class="text-base-content/70 mb-2 text-sm font-semibold">
              Vos équipes ({teams.length})
            </h3>
            <div class="space-y-2">
              {#each teams as team (team.id)}
                <div
                  class="bg-base-200 hover:bg-base-300 flex cursor-pointer items-center justify-between rounded-lg p-2 transition-colors"
                  onclick={() => openTeamDetailModal(team.id)}
                  role="button"
                  tabindex="0"
                  title="Voir les détails de {team.name}"
                  onkeydown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      openTeamDetailModal(team.id);
                    }
                  }}
                >
                  <div>
                    <div class="text-sm font-medium">{team.name}</div>
                    {#if team.members.length > 0}
                      <div class="text-base-content/60 text-xs">
                        {team.members.length} membre{team.members.length > 1
                          ? "s"
                          : ""}
                      </div>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
    <div class="card-actions mt-4">
      <button class="btn btn-primary btn-sm ms-auto" onclick={openCreateModal}
        ><Plus class="size-4" /> Créer une équipe</button
      >
    </div>
  </div>
</div>

<!-- Modals -->
<CreateTeamModal
  isOpen={createModalOpen}
  onClose={closeCreateModal}
  onSuccess={handleTeamCreated}
/>

<!-- Modal de détails d'équipe -->
{#if selectedTeamId}
  <TeamDetailModal teamId={selectedTeamId} onClose={closeTeamDetailModal} />
{/if}
