<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { navBarStore } from "$lib/stores/NavBarStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { navigate, searchParams } from "$lib/router";
  import { Calendar, TriangleAlert, Users } from "@lucide/svelte";
  import EventCard from "$lib/components/dashboard/EventCard.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import { resolveEventListScope } from "$lib/utils/events.utils";

  let loading = $state(false);

  function goBack() {
    navigate("/dashboard");
  }

  // Paramètre URL `?team` — coercion String() obligatoire : parseSearchValue
  // (sv-router) livre les valeurs tout-numériques en number, or un id PB
  // peut l'être.
  const requestedTeamId = $derived.by(() => {
    const raw = searchParams.get("team");
    if (raw === null) return null;
    const value = String(raw).trim();
    return value === "" ? null : value;
  });

  // Périmètre demandé : tous, une équipe, ou id inexistant / non autorisé
  // (indiscernables côté client — teamExists ne voit que les équipes de
  // l'utilisateur). L'état invalid est annoncé, jamais fallback muet.
  const scope = $derived.by(() =>
    resolveEventListScope(
      eventsStore.pastEvents,
      requestedTeamId,
      (id) => teamsStore.getTeamById(id) !== undefined,
    ),
  );

  const scopeTeam = $derived(
    scope.kind === "team" ? teamsStore.getTeamById(scope.teamId) : undefined,
  );

  // Lien profond à froid : le sync des équipes tourne en arrière-plan
  // (App.svelte) et peut ne pas avoir encore alimenté le store — on attend
  // la fin du sync avant de trancher « introuvable », sinon faux
  // avertissement auto-corrigé à l'écran.
  const waitingForTeams = $derived(
    requestedTeamId !== null && teamsStore.loading && scope.kind === "invalid",
  );

  const showSpinner = $derived(loading || waitingForTeams);

  // Retire le filtre d'équipe : réactif, sans navigation. Laisse une entrée
  // d'historique (retour = revenir au périmètre équipe).
  function showAllPastEvents() {
    searchParams.delete("team");
  }

  onMount(async () => {
    navBarStore.reset();
    loading = true;
    try {
      await eventsStore.loadAllPastEvents();
    } catch (err) {
      console.error("[EventListPage] Erreur lors du chargement:", err);
    } finally {
      loading = false;
    }
  });
</script>

<div transition:fade>
  <PageContent width="work">
    <PageBack label="Retour au dashboard" go={goBack} />

    <div class="mb-4 flex flex-wrap items-center gap-2">
      <h1 class="text-2xl font-bold">Événements passés</h1>
      {#if scope.kind === "team" && scopeTeam}
        <div class="badge badge-soft badge-secondary gap-1">
          <Users class="size-3" />
          {scopeTeam.name}
        </div>
        <button class="btn btn-link btn-sm" onclick={showAllPastEvents}>
          Voir tous mes événements passés
        </button>
      {/if}
    </div>

    {#if showSpinner}
      <div class="flex items-center justify-center py-8">
        <span class="loading loading-md loading-spinner"></span>
      </div>
    {:else if scope.kind === "invalid"}
      <div class="alert alert-warning" role="alert">
        <TriangleAlert class="size-5 shrink-0" />
        <span>
          Cette équipe est introuvable ou n'est pas accessible avec votre compte
          (supprimée, ou vous n'en faites plus partie).
        </span>
        <button class="btn btn-outline btn-sm" onclick={showAllPastEvents}>
          Voir tous mes événements passés
        </button>
      </div>
    {:else if scope.events.length === 0}
      <div class="py-6 text-center">
        <Calendar class="mx-auto mb-3 h-12 w-12 opacity-20" />
        <p class="text-base-content/60">
          {#if scope.kind === "team"}
            Aucun événement passé pour {scopeTeam?.name ?? "cette équipe"}
          {:else}
            Aucun événement passé
          {/if}
        </p>
        {#if scope.kind === "team"}
          <button class="btn btn-link btn-sm" onclick={showAllPastEvents}>
            Voir tous mes événements passés
          </button>
        {/if}
      </div>
    {:else}
      <div class="card bg-base-100">
        <div class="card-body">
          <div class="grid grid-cols-1 gap-8 md:grid-cols-2">
            {#each scope.events as event (event.id)}
              <EventCard {event} />
            {/each}
          </div>
        </div>
      </div>
    {/if}
  </PageContent>
</div>
