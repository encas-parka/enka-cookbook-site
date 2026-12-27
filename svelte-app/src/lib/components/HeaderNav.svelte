<script lang="ts">
  import { navigate, p, route } from "$lib/router";
  import { refreshAllStores } from "$lib/utils/storesReload";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { globalState } from "../stores/GlobalState.svelte";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { recipesStore } from "../stores/RecipesStore.svelte";
  import { eventsStore } from "../stores/EventsStore.svelte";
  import { teamsStore } from "../stores/TeamsStore.svelte";
  import {
    allEventTabs,
    getEventActiveIndex,
    getEventTabPath,
  } from "./eventEdit/event-tabs-config";
  import InstallButton from "./ui/InstallButton.svelte";
  import ActionMenu from "./ui/ActionMenu.svelte";

  import {
    BookOpenIcon,
    Calendar,
    ChevronDown,
    CookingPot,
    DatabaseIcon,
    LayoutDashboardIcon,
    LogInIcon,
    LogOutIcon,
    Package,
    PlusIcon,
    RefreshCwIcon,
    Store,
    UserIcon,
    Users,
  } from "@lucide/svelte";

  import { formatDateShort } from "$lib/utils/products-display";

  let isReloading = $state(false);
  let isRefreshingAll = $state(false);

  // Détection mode dev
  const isDev = import.meta.env.DEV;

  // Détection automatique du contexte via le router
  // Extrait toutes les informations de contexte depuis l'URL courante
  type ContextType =
    | { type: "eventEdit"; basePath: string; eventId: string }
    | { type: "eventDocumentEdit"; eventId: string; docId: string }
    | { type: "eventDocumentCreate"; eventId: string }
    | { type: "materiel"; teamId: string }
    | { type: "loans"; teamId: string }
    | { type: "documentEdit"; teamId: string; docId: string }
    | null;

  const context: ContextType = $derived.by(() => {
    const pathname = route.pathname;
    const params = route.params;

    // Routes documents événement: /event/:id/document/:docId/edit
    if (
      pathname.includes("/event/") &&
      pathname.includes("/document/") &&
      params.id &&
      params.docId
    ) {
      return {
        type: "eventDocumentEdit",
        eventId: params.id as string,
        docId: params.docId as string,
      };
    }

    // Routes création document événement: /event/:id/document/create
    if (
      pathname.includes("/event/") &&
      pathname.includes("/document/create") &&
      params.id
    ) {
      return {
        type: "eventDocumentCreate",
        eventId: params.id as string,
      };
    }

    // Routes documents événement (liste): /event/:id/documents
    if (
      pathname.includes("/event/") &&
      pathname.endsWith("/documents") &&
      params.id
    ) {
      return {
        type: "eventEdit",
        basePath: "/event",
        eventId: params.id as string,
      };
    }

    // Routes dashboard: /event/:id, /event/:id/recipes, /event/:id/products, /event/:id/posters
    if (pathname.includes("/event/") && params.id) {
      return {
        type: "eventEdit",
        basePath: "/event",
        eventId: params.id as string,
      };
    }

    // Routes matériel: /dashboard/materiel/:teamId
    if (pathname.includes("/dashboard/materiel/") && params.teamId) {
      return {
        type: "materiel",
        teamId: params.teamId as string,
      };
    }

    // Routes emprunts: /dashboard/loans/:teamId
    if (pathname.includes("/dashboard/loans/") && params.teamId) {
      return {
        type: "loans",
        teamId: params.teamId as string,
      };
    }

    // Routes documents : lecture/édition /documents/:teamId/:docId(/edit),
    // plus l'ancienne URL /editdocument/ pendant sa redirection.
    if (
      (pathname.includes("/editdocument/") ||
        pathname.includes("/documents/")) &&
      params.teamId &&
      params.docId
    ) {
      return {
        type: "documentEdit",
        teamId: params.teamId as string,
        docId: params.docId as string,
      };
    }

    return null;
  });

  // ---------------------------------------------------------------------------
  // Event tabs context helper (pour le dropdown navbar)
  // ---------------------------------------------------------------------------
  const eventContext = $derived(
    context?.type === "eventEdit" ||
      context?.type === "eventDocumentEdit" ||
      context?.type === "eventDocumentCreate"
      ? {
          eventId: context.eventId,
          basePath: context.type === "eventEdit" ? context.basePath : "/event",
        }
      : null,
  );

  const eventActiveIdx = $derived(
    eventContext ? getEventActiveIndex(route.pathname) : -1,
  );

  const eventActiveTab = $derived(
    eventActiveIdx >= 0 ? allEventTabs[eventActiveIdx] : null,
  );

  const eventOtherTabs = $derived(
    eventActiveIdx >= 0
      ? allEventTabs.filter((_, i) => i !== eventActiveIdx)
      : [],
  );

  const eventTitle = $derived(
    eventContext ? eventsStore.getEventById(eventContext.eventId)?.name : null,
  );

  // Nom de l'équipe pour le contexte matériel/loans
  const matosTeamName = $derived.by(() => {
    if (context?.type === "materiel" || context?.type === "loans") {
      const team = teamsStore.getTeamById(context.teamId);
      return team?.name || null;
    }
    return null;
  });

  // 2 prochains événements de l'utilisateur (pour le dropdown)
  const upcomingEvents = $derived(
    eventsStore.getUpcomingEventsForUser().slice(0, 2),
  );

  /**
   * Sélecteur de section du header (event, matériel/réservations). Ghost quand
   * la barre d'onglets est visible (≥ md) ; tint accent sous md, où la barre
   * est masquée : le sélecteur reprend le chrome de `EventTabs` et porte seul
   * le rappel de la navigation par onglets. Le `min-w-0` et le `flex-nowrap`
   * laissent le nom d'événement se réduire en ellipsis au lieu de passer à la
   * ligne.
   */
  const SECTION_SELECTOR_TRIGGER =
    "btn font-family-fredoka max-sm:btn-sm gap-2 font-bold uppercase min-w-0 max-w-full flex-nowrap md:btn-ghost max-md:btn-soft max-md:btn-accent max-md:border-accent/40";

  // Obtenir le chemin pour la page matériel
  function getMaterielPath(): string {
    const teamId =
      context?.type === "materiel" || context?.type === "loans"
        ? context.teamId
        : null;

    if (teamId) {
      return `/dashboard/materiel/${teamId}`;
    }

    const myTeams = teamsStore.myTeams;
    if (myTeams.length > 0) {
      return `/dashboard/materiel/${myTeams[0].id}`;
    }

    return "/dashboard/materiel";
  }

  // Obtenir le chemin pour la page emprunts
  function getLoansPath(): string {
    const teamId =
      context?.type === "materiel" || context?.type === "loans"
        ? context.teamId
        : null;

    if (teamId) {
      return `/dashboard/loans/${teamId}`;
    }

    const myTeams = teamsStore.myTeams;
    if (myTeams.length > 0) {
      return `/dashboard/loans/${myTeams[0].id}`;
    }

    return "/dashboard/loans";
  }

  async function handleLogout() {
    try {
      await globalState.logout();
      window.location.href = "/"; // Rediriger vers la home après logout
    } catch (error) {
      console.error("Erreur lors de la déconnexion:", error);
    }
  }

  function handleLogin() {
    globalState.openAuthModal();
  }

  async function handleReloadRecipes() {
    if (!globalState.userId) return;

    isReloading = true;
    try {
      await recipesStore.forceReloadAllRecipes();
    } catch (error) {
      reportReadError(error, { context: "HeaderNav.reloadRecipes" });
    } finally {
      isReloading = false;
    }
  }

  async function handleRefreshAllStores() {
    if (!globalState.userId) return;

    isRefreshingAll = true;
    try {
      const result = await refreshAllStores();

      if (result.success) {
        console.log(
          "[HeaderNav] Tous les stores ont été rechargés avec succès",
        );
      } else {
        console.error(
          "[HeaderNav] Erreur lors du rechargement des stores:",
          result.results,
        );
        toastService.error("Le rechargement de certains stores a échoué.");
      }
    } catch (error) {
      reportReadError(error, { context: "HeaderNav.refreshAllStores" });
    } finally {
      isRefreshingAll = false;
    }
  }
</script>

<div
  class="justify-items-between navbar border-base-300 bg-base-100 sticky top-0 z-1000 min-h-12 border-b px-4 py-0 shadow-sm transition-transform duration-300 print:hidden {globalState.isMobile &&
    'min-h-12'}
    {globalState.isMobile && !globalState.headerVisible
    ? '-translate-y-full'
    : ''}"
>
  <div class="navbar-start w-fit flex-1 shrink-0 gap-2 max-md:grow-0">
    <!-- Brand -->
    <a
      href={globalState.isAuthenticated ? p("/dashboard") : p("/")}
      class="btn btn-ghost max-sm:btn-circle sm:btn-sm"
    >
      <img src="/images/favicon.png" alt="logo" class="size-7" />
      <span class="hidden md:inline">Tableau de bord</span>
    </a>

    <!-- Permanent Nav Links -->
    <div class=" flex items-center gap-1">
      <a
        href={p("/recipe")}
        class="btn btn-ghost not-md:btn-square sm:btn-sm md:gap-2"
      >
        <CookingPot size={18} />
        <span class="hidden md:inline">Recettes</span>
      </a>
      <!-- Page publique rendue par PocketBase : target oblige sv-router à
           laisser la navigation document (son écouteur global intercepte
           toute ancre même origine sans target) et ouvre le site public à
           côté de l'app. -->
      <!-- <a
        href="/cantines"
        target="_blank"
        rel="noopener noreferrer"
        class="btn btn-ghost not-md:btn-square sm:btn-sm md:gap-2"
      >
        <Store size={18} />
        <span class="hidden md:inline">Cantines</span>
      </a> -->
    </div>
  </div>

  <!-- navbar-center : onglet actif + dropdown des autres routes -->
  <div
    class="navbar-center mx-auto min-w-0 flex-1 items-center justify-center px-2"
  >
    {#if eventContext && eventActiveTab}
      <ActionMenu
        triggerClass={SECTION_SELECTOR_TRIGGER}
        rootClass="min-w-0 max-w-full"
        menuClass="w-48 mt-3 border border-base-200"
        align="center"
      >
        {#snippet trigger()}
          {#if globalState.isDesktop && eventTitle}
            <span class="min-w-0 truncate opacity-70" title={eventTitle}
              >{eventTitle}</span
            >
            <span class="shrink-0 text-xs opacity-40">›</span>
          {/if}
          <span
            class="max-md:text-base-content/80 min-w-0 truncate opacity-80 max-md:opacity-100 md:shrink-0"
          >
            {eventActiveTab.label}
          </span>
          <ChevronDown class="size-4 shrink-0 opacity-50" />
        {/snippet}
        {#snippet items(close)}
          {#each eventOtherTabs as tab (tab.relativePath)}
            {const TabIcon = $derived(tab.icon)}
            <li>
              <a
                href={getEventTabPath(
                  tab,
                  eventContext.eventId,
                  eventContext.basePath,
                )}
                onclick={close}
              >
                <TabIcon class="size-4" />
                {tab.label}
              </a>
            </li>
          {/each}
        {/snippet}
      </ActionMenu>
    {:else if context?.type === "materiel" || context?.type === "loans"}
      <!-- Inventaire / Réservations, avec le nom d'équipe (pattern events) -->
      <ActionMenu
        triggerClass={SECTION_SELECTOR_TRIGGER}
        rootClass="min-w-0 max-w-full"
        menuClass="w-48 mt-3 border border-base-200"
        align="center"
      >
        {#snippet trigger()}
          {#if globalState.isDesktop && matosTeamName}
            <span class="min-w-0 truncate opacity-70" title={matosTeamName}
              >{matosTeamName}</span
            >
            <span class="shrink-0 text-xs opacity-40">›</span>
          {/if}
          <span
            class="max-md:text-base-content/80 min-w-0 truncate opacity-80 max-md:opacity-100 md:shrink-0"
          >
            {context?.type === "loans" ? "Réservations" : "Inventaire"}
          </span>
          <ChevronDown class="size-4 shrink-0 opacity-50" />
        {/snippet}
        {#snippet items(close)}
          {#if context?.type === "loans"}
            <li>
              <a href={getMaterielPath()} onclick={close}>
                <Package class="size-4" />
                Inventaire
              </a>
            </li>
          {:else}
            <li>
              <a href={getLoansPath()} onclick={close}>
                <Users class="size-4" />
                Réservations
              </a>
            </li>
          {/if}
        {/snippet}
      </ActionMenu>
    {:else if context?.type === "documentEdit"}
      <span class="btn btn-ghost btn-sm font-medium">Documents</span>
    {:else if navBarStore.title}
      <h1
        class="font-family-fredoka mx-auto truncate text-sm font-bold tracking-wider uppercase opacity-70"
        title={navBarStore.title}
      >
        {navBarStore.title}
      </h1>
    {/if}
  </div>

  <div
    class="navbar-end z-10 ms-auto w-fit flex-1 shrink-0 gap-4 max-md:grow-0"
  >
    <!-- Actions : la barre d'actions mobile prend le relais sous lg, seuil où
         le panneau latéral bascule aside ↔ drawer (isDesktop, 1024 px). -->
    <div class="hidden items-center gap-2 lg:flex" data-nav-actions>
      {#if navBarStore.actions}
        {@render navBarStore.actions()}
      {/if}
    </div>

    <!-- User dropdown -->
    {#if globalState.isAuthenticated}
      <ActionMenu
        label="Menu utilisateur"
        tooltipPlacement="bottom"
        triggerClass="btn avatar btn-circle border-primary/20 bg-primary/10 btn-ghost text-primary sm:btn-sm border"
        menuClass="w-60 mt-3 border border-base-200"
      >
        {#snippet trigger()}
          <div
            class="flex w-10 items-center justify-center rounded-full text-lg font-bold"
          >
            {globalState.user?.name?.charAt(0).toUpperCase() || "U"}
          </div>
        {/snippet}

        {#snippet items(close)}
          <!-- Email -->
          <li class="border-base-100 mb-1 border-b px-4 py-2">
            <span
              class="block truncate p-0 text-xs font-medium italic opacity-60"
            >
              {globalState.user?.email}
            </span>
          </li>

          <!-- Navigation -->
          <li>
            <a
              href={p("/dashboard")}
              class="flex items-center gap-2"
              onclick={close}
            >
              <LayoutDashboardIcon class="size-4" /> Dashboard
            </a>
          </li>
          <li>
            <a
              href={p("/dashboard/user")}
              class="flex items-center gap-2"
              onclick={close}
            >
              <UserIcon class="size-4" /> Mon compte
            </a>
          </li>

          <!-- Création & contenu -->
          <li class="border-base-100 my-1 border-t"></li>
          <li>
            <a
              href={p("/dashboard/eventCreate")}
              class="flex items-center gap-2"
              onclick={close}
            >
              <PlusIcon class="size-4" /> Nouvel événement
            </a>
          </li>
          <li>
            <a
              href={p("/recipe/new")}
              class="flex items-center gap-2"
              onclick={close}
            >
              <PlusIcon class="size-4" /> Nouvelle recette
            </a>
          </li>
          <li>
            <a
              href={p("/recipe")}
              class="flex items-center gap-2"
              onclick={close}
            >
              <BookOpenIcon class="size-4" /> Recettes
            </a>
          </li>

          <!-- Prochains événements -->
          {#if upcomingEvents.length > 0}
            <li class="border-base-100 my-1 border-t"></li>
            <li
              class="pointer-events-none px-4 pt-1 pb-0.5 text-xs font-semibold uppercase opacity-40"
            >
              Prochains événements
            </li>
            {#each upcomingEvents as event (event.id)}
              <li class="w-full min-w-0 shrink overflow-hidden">
                <a
                  href={`/event/${event.id}`}
                  class="flex w-full min-w-0 items-center gap-2 overflow-hidden"
                  onclick={close}
                >
                  <Calendar class="size-4 shrink-0 opacity-60" />
                  <div class="flex min-w-0 flex-col gap-0.5 overflow-hidden">
                    <span
                      class="block min-w-0 truncate text-sm"
                      title={event.name}
                    >
                      {event.name}
                    </span>
                    <span class="block min-w-0 truncate text-xs opacity-50">
                      {event.dateStart
                        ? formatDateShort(event.dateStart)
                        : "N/A"}
                    </span>
                  </div>
                </a>
              </li>
            {/each}
          {/if}

          <!-- Actions -->
          <li class="border-base-100 my-1 border-t"></li>
          <li>
            <button
              onclick={async () => {
                await handleReloadRecipes();
                close();
              }}
              disabled={isReloading}
              class="disabled:opacity-50"
            >
              <RefreshCwIcon
                size={16}
                class={isReloading ? "animate-spin" : ""}
              />
              {isReloading ? "Chargement..." : "Recharger les recettes"}
            </button>
          </li>
          {#if isDev}
            <li>
              <button
                onclick={async () => {
                  await handleRefreshAllStores();
                  close();
                }}
                disabled={isRefreshingAll}
                class="text-info disabled:opacity-50"
              >
                <DatabaseIcon
                  size={16}
                  class={isRefreshingAll ? "animate-pulse" : ""}
                />
                {isRefreshingAll ? "Refresh..." : "Force Refresh All (Dev)"}
              </button>
            </li>
          {/if}
          <li class="border-base-100 my-1 border-t"></li>
          <li><InstallButton /></li>
          <li>
            <button class="text-error hover:bg-error/10" onclick={handleLogout}
              ><LogOutIcon class="size-4" /> Se déconnecter</button
            >
          </li>
        {/snippet}
      </ActionMenu>
    {:else}
      <button class="btn btn-primary sm:btn-sm shadow-md" onclick={handleLogin}>
        <LogInIcon class="size-4" />
        <span class="hidden sm:inline">Connexion</span>
      </button>
    {/if}
  </div>
</div>

<style>
  /* On garde juste ce qui est nécessaire pour sticky ou transitions spécifiques si non géré par DaisyUI */
  :global(.breadcrumbs ul li > button) {
    background: transparent;
    border: none;
    padding: 0;
    font-size: inherit;
    color: inherit;
    font-family: inherit;
    display: flex;
    align-items: center;
  }
</style>
