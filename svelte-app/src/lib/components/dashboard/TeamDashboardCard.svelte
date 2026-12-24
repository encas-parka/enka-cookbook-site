<script lang="ts">
  import { untrack } from "svelte";
  import {
    Users,
    MapPin,
    Settings,
    Plus,
    ArrowRight,
    Calendar,
    Inbox,
  } from "@lucide/svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { contactRequestsStore } from "$lib/stores/ContactRequestsStore.svelte";
  import { p } from "$lib/router";
  import TeamDetailModal from "$lib/components/teams/TeamDetailModal.svelte";
  import ListEventCard from "./ListEventCard.svelte";
  import TeamMaterielCard from "./TeamMaterielCard.svelte";
  import type { EnrichedNativeTeam } from "$lib/types/aw_native_team.d";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import DocQuickAccess from "$lib/components/documents/DocQuickAccess.svelte";
  import SectionCard from "$lib/components/ui/SectionCard.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import {
    contactRequestStatusLabel,
    formatContactRequestDate,
  } from "$lib/utils/contact-request-status";

  interface Props {
    team: EnrichedNativeTeam;
    currentEvents: EnrichedEvent[]; // Déjà triés par dateStart croissant
    pastEvents: EnrichedEvent[]; // Déjà triés par dateStart décroissant
    loading?: boolean;
  }

  let { team, currentEvents, pastEvents, loading = false }: Props = $props();

  /** Nombre d'événements à venir rendus avant dépliage. */
  const UPCOMING_LIMIT = 4;
  /** Nombre de noms affichés dans l'en-tête avant le « +N ». */
  const MEMBER_PREVIEW_LIMIT = 4;

  // État local
  let showTeamModal = $state(false);
  let teamModalTab = $state("");
  let showAllUpcoming = $state(false);

  // Dérivés - Informations équipe
  const teamCity = $derived(team.city || null);

  const teamMembers = $derived(team.members || []);

  const memberNames = $derived(teamsStore.getTeamMemberNames(team.id));

  const memberNamesPreview = $derived.by(() => {
    if (memberNames.length === 0) return "";
    const shown = memberNames.slice(0, MEMBER_PREVIEW_LIMIT).join(", ");
    const hidden = memberNames.length - MEMBER_PREVIEW_LIMIT;
    return hidden > 0 ? `${shown} +${hidden}` : shown;
  });

  // Dérivés - Événements filtrés par équipe
  // Les événements entrants sont déjà triés par date dans le store
  // Le filtre préserve l'ordre établi
  const teamCurrentEvents = $derived.by(() => {
    return currentEvents.filter((event) => event.teams?.includes(team.id));
  });

  const visibleCurrentEvents = $derived.by(() => {
    if (showAllUpcoming) return teamCurrentEvents;
    return teamCurrentEvents.slice(0, UPCOMING_LIMIT);
  });

  const teamPastEvents = $derived.by(() => {
    return pastEvents
      .filter((event) => event.teams?.includes(team.id))
      .slice(0, 3); // 3 événements passés récents
  });

  // Demandes de contact — cache mémoire TTL du store, vidé au changement
  // d'identité (le store ne lit ni globalState ni pb.authStore).
  $effect(() => {
    const userId = globalState.userId ?? null;
    untrack(() => contactRequestsStore.setIdentity(userId));
  });

  $effect(() => {
    const id = team.id;
    const userId = globalState.userId ?? null;
    if (!id || !userId) return;
    untrack(() => {
      void contactRequestsStore.load(id);
    });
  });

  const contactItems = $derived(contactRequestsStore.items(team.id));
  const contactNewCount = $derived(contactRequestsStore.newCount(team.id));
  const contactLoaded = $derived(contactRequestsStore.isLoaded(team.id));
  const contactLoading = $derived(contactRequestsStore.isLoading(team.id));
  const contactReadError = $derived(contactRequestsStore.readError(team.id));
  const contactPreview = $derived(contactItems.slice(0, 3));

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

<div class="card border-line bg-base-100/80 border shadow-lg">
  <div class="card-body gap-4 max-sm:px-3 md:gap-6">
    <!-- === EN-TÊTE IDENTITÉ === -->
    <header class="flex flex-col gap-2">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="flex min-w-0 flex-wrap items-center gap-3">
          <Users class="text-primary size-6 shrink-0 stroke-3" />
          <h2 class="min-w-0 truncate">{team.name}</h2>
          {#if teamCity}
            <div class="badge badge-soft badge-secondary gap-1">
              <MapPin class="h-3 w-3 shrink-0" />
              {teamCity}
            </div>
          {/if}
        </div>

        <button
          class="btn btn-circle btn-ghost"
          aria-label="Paramètres de l'équipe"
          {@attach tooltip({
            text: "Paramètres de l'équipe",
            placement: "left",
          })}
          onclick={openTeamModal}
        >
          <Settings />
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <span class="text-primary flex items-center gap-1 font-medium">
          <Users class="size-4" />
          {teamMembers.length}
          {teamMembers.length > 1 ? "membres" : "membre"}
        </span>
        {#if memberNamesPreview}
          <span
            class="text-base-content/70 min-w-0 truncate"
            title={memberNames.join(", ")}
          >
            {memberNamesPreview}
          </span>
        {/if}
        <button class="btn btn-accent btn-sm ms-auto" onclick={inviteMember}>
          <Plus class="size-4 shrink-0" />
          Inviter
        </button>
      </div>

      {#if team.description}
        <p
          class="text-base-content/70 line-clamp-2 text-sm"
          data-role="team-description"
          title={team.description}
        >
          {team.description}
        </p>
      {/if}
    </header>

    <div class="flex flex-col gap-10 text-sm md:gap-6">
      <!-- === ÉVÉNEMENTS (pleine largeur) === -->
      <SectionCard section="events" title="Événements" icon={Calendar}>
        {#snippet actions()}
          <a
            class="btn btn-link btn-sm"
            href={`${p("/eventList")}?team=${team.id}`}
          >
            Voir les événements passés
            <ArrowRight class="size-4 shrink-0" />
          </a>
        {/snippet}

        <!-- Événements à venir -->
        <ListEventCard
          events={visibleCurrentEvents}
          {loading}
          cardClass="border-l-4 border-l-accent/60"
        />

        {#if teamCurrentEvents.length > UPCOMING_LIMIT}
          <button
            class="btn btn-link btn-sm self-start"
            aria-expanded={showAllUpcoming}
            onclick={() => (showAllUpcoming = !showAllUpcoming)}
          >
            {#if showAllUpcoming}
              Réduire
            {:else}
              Voir les {teamCurrentEvents.length - UPCOMING_LIMIT} autres événements
            {/if}
          </button>
        {/if}

        <!-- Événements récents -->
        {#if teamPastEvents.length > 0}
          <div
            class="text-base-content/70 text-sm font-semibold tracking-wide uppercase"
          >
            Récents
          </div>
          <ListEventCard events={teamPastEvents} {loading} />
        {/if}

        {#snippet footer()}
          <a
            class="btn btn-primary sm:btn-sm"
            href={p(`/dashboard/eventCreate/${team.id}`)}
          >
            <Plus class="h-4 w-4 shrink-0" />
            Créer un événement
          </a>
        {/snippet}
      </SectionCard>

      <!-- === DEMANDES DE CONTACT === -->
      <SectionCard
        section="contact-requests"
        title="Demandes de contact"
        icon={Inbox}
      >
        {#snippet actions()}
          {#if contactNewCount > 0}
            <span
              class="badge badge-soft badge-secondary whitespace-nowrap"
              data-role="contact-new-count"
            >
              {contactNewCount}
              {contactNewCount > 1 ? "nouvelles" : "nouvelle"}
            </span>
          {/if}
          <a
            class="btn btn-link btn-sm"
            href={p(`/dashboard/teams/${team.id}/contact`)}
          >
            Voir toutes les demandes
            <ArrowRight size={16} class="shrink-0" />
          </a>
        {/snippet}

        {#if contactReadError}
          <RetryNotice
            message="Impossible de charger les demandes de contact."
            retrying={contactLoading}
            onRetry={() => {
              void contactRequestsStore.load(team.id, { force: true });
            }}
          />
        {:else if !contactLoaded}
          <div
            class="text-base-content/60 flex items-center gap-2 text-sm"
            data-role="contact-loading"
          >
            <span class="loading loading-spinner loading-sm"></span>
            Chargement des demandes...
          </div>
        {:else if contactItems.length === 0}
          <p class="text-base-content/60 text-sm" data-role="contact-empty">
            Aucune demande de contact pour le moment.
          </p>
        {:else}
          <ul class="space-y-2">
            {#each contactPreview as request (request.id)}
              <li>
                <a
                  class="border-line bg-base-100 hover:border-accent/60 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition"
                  href={p(`/dashboard/teams/${team.id}/contact/${request.id}`)}
                  data-role="contact-preview-row"
                >
                  <span class="min-w-0 truncate font-medium">
                    {request.senderName}
                  </span>
                  <span
                    class="text-base-content/60 shrink-0 text-xs"
                    data-role="contact-preview-status"
                  >
                    {contactRequestStatusLabel(request.status)} ·
                    {formatContactRequestDate(request.updated)}
                  </span>
                </a>
              </li>
            {/each}
          </ul>
        {/if}
      </SectionCard>

      <!-- === MATÉRIEL | DOCUMENTS === -->
      <div class="grid grid-cols-1 gap-10 md:grid-cols-2 md:gap-6">
        <TeamMaterielCard teamId={team.id} />
        <DocQuickAccess teamId={team.id} />
      </div>
    </div>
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
