<script lang="ts">
  import {
    Users,
    MapPin,
    Settings,
    Plus,
    ArrowRight,
    Calendar,
    ScrollText,
    NotebookPen,
  } from "@lucide/svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { p } from "$lib/router";
  import TeamDetailModal from "$lib/components/teams/TeamDetailModal.svelte";
  import ListEventCard from "./ListEventCard.svelte";
  import type { EnrichedNativeTeam } from "$lib/types/aw_native_team.d";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import DocQuickAccess from "$lib/components/documents/DocQuickAccess.svelte";

  interface Props {
    team: EnrichedNativeTeam;
    currentEvents: EnrichedEvent[]; // Déjà triés par dateStart croissant
    pastEvents: EnrichedEvent[]; // Déjà triés par dateStart décroissant
    loading?: boolean;
  }

  let { team, currentEvents, pastEvents, loading = false }: Props = $props();

  // État local
  let showTeamModal = $state(false);
  let teamModalTab = $state("");

  // Dérivés - Informations équipe
  const teamCity = $derived(team.city || null);

  const teamMembers = $derived.by(() => {
    return team.members || [];
  });

  const memberNames = $derived(teamsStore.getTeamMemberNames(team.id));

  const memberNamesDisplay = $derived.by(() => {
    if (memberNames.length <= 20) return memberNames.join(", ");
    return `${memberNames.slice(0, 20).join(", ")} +${memberNames.length - 20}`;
  });

  // Dérivés - Événements filtrés par équipe
  // Les événements entrants sont déjà triés par date dans le store
  // Le filtre préserve l'ordre établi
  const teamCurrentEvents = $derived.by(() => {
    return currentEvents.filter((event) => event.teams?.includes(team.id));
  });

  const teamPastEvents = $derived.by(() => {
    return pastEvents
      .filter((event) => event.teams?.includes(team.id))
      .slice(0, 3); // 3 événements passés récents
  });

  // Handlers
  function openTeamModal() {
    teamModalTab = "members";

    showTeamModal = true;
  }

  function inviteMember() {
    teamModalTab = "invitations";
    showTeamModal = true;
  }
</script>

<div class="card border-line bg-base-100 border shadow-sm">
  <div class="card-body gap-4 max-sm:px-2">
    <!-- === HEADER PRINCIPAL === -->
    <div class="flex flex-wrap items-start justify-between gap-2">
      <!-- Nom + Localisation -->
      <div class="flex items-center gap-2">
        <Users class="text-primary size-6 shrink-0 stroke-3" />
        <h2>{team.name}</h2>
        {#if teamCity}
          <div class="badge badge-soft badge-secondary gap-1">
            <MapPin class="h-3 w-3" />
            {teamCity}
          </div>
        {/if}
      </div>

      <!-- Bouton Paramètres -->
      <button
        class="btn btn-circle btn-ghost"
        aria-label="Paramètres de l'équipe"
        onclick={openTeamModal}
        title="Paramètres de l'équipe"
      >
        <Settings />
      </button>
    </div>

    <!-- === SOUS-CARD MEMBRES | materiel  -->
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div
        class="bg-base-200 rounded-box max-md:border-line self-start p-4 max-md:rounded-none max-md:border-t max-md:bg-transparent max-md:p-0 max-md:pt-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div class="flex items-center gap-2">
            <div class="indicator bg-primary/20 rounded-full p-2">
              <span class="indicator-item badge badge-sm badge-primary">
                {teamMembers.length}</span
              >
              <Users class=" text-primary inline size-5 shrink-0 " />
            </div>
            <!-- Liste des noms -->
            <div class="text-base-content/70">{memberNamesDisplay}</div>
          </div>
          <button
            class="btn btn-accent sm:btn-sm ms-auto"
            onclick={inviteMember}
          >
            <Plus class="h-4 w-4" />
            Inviter
          </button>
        </div>
        {#if team.description}
          <blockquote
            class="border-neutral/20 bg-base-100 text-base-content/70 mt-2 rounded-lg border-x-4 p-2"
          >
            {team.description.slice(0, 250)}
            {#if team.description.length > 250}
              ...
            {/if}
          </blockquote>
        {/if}
      </div>

      <div
        class="bg-base-200 rounded-box max-md:border-line mb-auto flex w-full flex-col gap-3 p-4 max-md:rounded-none max-md:border-t max-md:bg-transparent max-md:p-0 max-md:pt-4"
      >
        <!-- Actions Matériel -->
        <div class="bg-base-300/60 rounded-lg p-4 text-center">
          <p class="font-semibold">Gérez le matériel collectif de cantine :</p>
          <p>inventaire, gestion des emprunt, partage, etc.</p>
        </div>
        <div class="flex w-full flex-wrap justify-around gap-2">
          <a
            class="btn btn-outline btn-primary flex-1"
            href={p(`/dashboard/materiel/${team.id}`)}
          >
            <NotebookPen class="size-4" />
            Inventaire
          </a>
          <a
            class="btn btn-outline btn-primary flex-1"
            href={p(`/dashboard/loans/${team.id}`)}
          >
            <ScrollText class="size-4" />
            Réservations
          </a>
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-6 text-sm lg:grid-cols-6">
      <!-- === ÉVÉNEMENTS === -->
      <div
        class="bg-base-200 rounded-box max-md:border-line flex flex-col gap-3 p-4 max-md:rounded-none max-md:border-t max-md:bg-transparent max-md:p-0 max-md:pt-4 lg:col-span-4"
      >
        <div class="flex flex-wrap justify-between gap-2">
          <h3 class="card-title items-center">
            <Calendar class="text-primary inline size-5" /> Événements
          </h3>
          <a
            class="btn btn-link btn-sm"
            href={`${p("/eventList")}?team=${team.id}`}
          >
            Voir les événements passés
            <ArrowRight class="ml-2 h-4 w-4" />
          </a>
        </div>
        <!-- Événements à venir -->
        <ListEventCard
          events={teamCurrentEvents}
          {loading}
          cardClass="border-l-4 border-l-accent/60"
        />

        <!-- Événements récents -->
        {#if teamPastEvents.length > 0}
          <div
            class="text-base-content/70 text-sm font-semibold tracking-wide uppercase"
          >
            Récents
          </div>
          <ListEventCard events={teamPastEvents} {loading} />
        {/if}
        <div class="mt-auto flex items-center justify-end">
          <!-- Bouton Créer un événement -->
          <a
            class="btn btn-primary sm:btn-sm"
            href={p(`/dashboard/eventCreate/${team.id}`)}
          >
            <Plus class="h-4 w-4" />
            Créer un événement
          </a>
        </div>
      </div>

      <div class="lg:col-span-2">
        <DocQuickAccess teamId={team.id} />
      </div>
    </div>

    <div class="flex justify-center"></div>
  </div>
</div>

<!-- Modal de détails de l'équipe -->
{#if showTeamModal}
  <TeamDetailModal
    teamId={team.id}
    onClose={() => (showTeamModal = false)}
    initialTab={teamModalTab}
  />
{/if}
