<script lang="ts">
  import { navigate } from "$lib/router";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import {
    CalendarPlus,
    CookingPot,
    Plus,
    Settings,
    Users,
  } from "@lucide/svelte";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";

  import DashboardActivityCard from "../components/dashboard/DashboardActivityCard.svelte";
  import TeamDashboardCard from "../components/dashboard/TeamDashboardCard.svelte";
  import { fade } from "svelte/transition";
  import EmailVerificationAlert from "../components/ui/EmailVerificationAlert.svelte";
  import ActionCard from "../components/ui/ActionCard.svelte";

  let createModalOpen = $state(false);

  function handleTeamCreated(teamId: string) {
    createModalOpen = false;
  }

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      title: "Dashboard",
      actions: navActions,
    });
  });
</script>

{#snippet navActions()}
  <div class="flex shrink-0 gap-2">
    <button
      class="btn btn-primary btn-sm"
      onclick={() => navigate("/dashboard/eventCreate")}
    >
      <Plus class="h-4 w-4 shrink-0" />
      Créer un Événement
    </button>
    <button
      class="btn btn-primary btn-sm"
      onclick={() => navigate("/recipe/new")}
    >
      <Plus class="h-4 w-4 shrink-0" />
      Créer une Recette
    </button>
  </div>
{/snippet}

<div class="min-h-screen" in:fade>
  <!-- Alerte de vérification d'email -->
  <EmailVerificationAlert />

  <!-- Greeting -->
  <div class="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
    <h2 class="text-base-content">
      Bienvenue {globalState.user?.name || ""}
    </h2>
  </div>

  <!-- Contenu principal -->
  <div class="mx-auto max-w-7xl px-1 py-8 sm:px-4">
    {#if !globalState.isAuthenticated}
      <!-- État non connecté -->
      <div
        class="border-line bg-base-100 rounded-box border p-8 text-center shadow-sm"
      >
        <Settings class="mx-auto mb-4 h-16 w-16 opacity-20" />
        <h2 class="mb-2 text-xl font-semibold">
          Connectez-vous pour accéder à votre tableau de bord
        </h2>
        <p class="text-base-content/60 mb-6">
          Connectez-vous pour voir vos équipes, événements et recettes.
        </p>
        <button class="btn btn-primary" onclick={() => {}}>
          Se connecter
        </button>
      </div>
    {:else}
      <!-- Tableau de bord -->

      <!-- Actions rapides -->
      <div class="mb-8">
        <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
          <ActionCard
            title="Créer un Événement"
            description="Organisez un nouvel événement et invitez des équipes ou des individus à participer"
          >
            {#snippet icon()}
              <CalendarPlus class="size-5" />
            {/snippet}
            {#snippet action()}
              <button
                class="btn btn-primary btn-sm"
                aria-label="Créer un événement"
                {@attach tooltip({
                  text: "Créer un événement",
                  placement: "left",
                })}
                onclick={() => navigate("/dashboard/eventCreate")}
              >
                <Plus class="size-5 shrink-0" />
              </button>
            {/snippet}
          </ActionCard>

          <ActionCard
            title="Créer une Recette"
            description="Partager une nouvelle recette pour pouvoir l'ajouter à des événements"
          >
            {#snippet icon()}
              <CookingPot class="size-5" />
            {/snippet}
            {#snippet action()}
              <button
                class="btn btn-primary btn-sm"
                aria-label="Créer une recette"
                {@attach tooltip({
                  text: "Créer une recette",
                  placement: "left",
                })}
                onclick={() => navigate("/recipe/new")}
              >
                <Plus class="size-5 shrink-0" />
              </button>
            {/snippet}
          </ActionCard>

          <ActionCard
            title="Créer une Équipe"
            description="Créez un groupe et invitez des membres pour ensuite vous organiser ensemble sur des événements, gérer du matos en commun, partager des documents..."
          >
            {#snippet icon()}
              <Users class="size-5" />
            {/snippet}
            {#snippet action()}
              <button
                class="btn btn-primary btn-sm"
                aria-label="Créer une équipe"
                {@attach tooltip({
                  text: "Créer une équipe",
                  placement: "left",
                })}
                onclick={() => (createModalOpen = true)}
              >
                <Plus class="size-5 shrink-0" />
              </button>
            {/snippet}
          </ActionCard>
        </div>
      </div>

      <!-- SECTION 1: Activité personnelle (événements, recettes, documents) -->
      <div class="py-8">
        <DashboardActivityCard
          currentEvents={eventsStore.currentEvents}
          userTeamIds={globalState.userTeams}
          loading={eventsStore.loading}
        />
      </div>

      <!-- SECTION 2: Team Cards (uniquement si authentifié avec équipes) -->
      {#if globalState.userTeams.length > 0}
        <section class="py-8">
          <div class="mx-auto">
            <div class="grid grid-cols-1 gap-16">
              {#each globalState.userTeams as teamId (teamId)}
                {@const team = teamsStore.getTeamById(teamId)}
                {#if team}
                  <TeamDashboardCard
                    {team}
                    currentEvents={eventsStore.currentEvents}
                    pastEvents={eventsStore.pastEvents}
                    loading={eventsStore.loading}
                  />
                {/if}
              {/each}
            </div>
          </div>
        </section>
      {/if}
    {/if}
  </div>
</div>

{#if createModalOpen}
  {#await import("../components/teams/CreateTeamModal.svelte") then { default: CreateTeamModal }}
    <CreateTeamModal
      isOpen={createModalOpen}
      onClose={() => (createModalOpen = false)}
      onSuccess={handleTeamCreated}
    />
  {/await}
{/if}
