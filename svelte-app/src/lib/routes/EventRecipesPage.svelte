<script lang="ts">
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import {
    getTotalGuests,
    getTotalRecipes,
  } from "$lib/utils/event-stats-helpers";
  import { route, searchParams } from "$lib/router";
  import { onMount, tick } from "svelte";
  import EventStats from "$lib/components/EventStats.svelte";
  import EventDocumentsBloc from "$lib/components/documents/EventDocumentsBloc.svelte";
  import DocumentsPanel from "$lib/components/documents/DocumentsPanel.svelte";
  import ResizableSidePanel from "$lib/components/ui/ResizableSidePanel.svelte";
  import { documentsAccess } from "$lib/documents/documents-access.svelte";
  import EventRecipeCard from "$lib/components/eventEdit/EventRecipeCard.svelte";
  import RecipeVariants from "$lib/components/recipes/RecipeVariants.svelte";
  import ForkReasonModal from "$lib/components/eventEdit/ForkReasonModal.svelte";
  import type {
    ExistingForkSummary,
    ExistingVariantSummary,
    ForkReasonIntent,
  } from "$lib/components/eventEdit/fork-reason";
  import {
    canEditRecipe,
    findEventFork,
    forkRecipeForEvent,
  } from "$lib/recipes/recipe-event-sharing";
  import {
    recipeCreateHref,
    recipeEditHref,
    recipeHref,
  } from "$lib/recipes/recipe-links";
  import { recipeDisplayName } from "$lib/recipes/recipe-version-label";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { reportReadError } from "$lib/utils/report-read-error";
  import {
    exportEventRecipesToMarkdown,
    selectEventRecipeExportMeals,
  } from "$lib/utils/event-recipes-markdown";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import { ResourceLockedError } from "$lib/services/pb-locks";
  import {
    RecordWriteDeniedError,
    db,
    useLiveQuery,
  } from "$lib/db-sync/pb-sync";
  import { buildMergedTargetsByRef } from "$lib/components/eventEdit/merged-product-targets";
  import { toastService } from "$lib/services/toast.service.svelte";
  import type { RecipeForDisplay } from "$lib/types/recipes.types";
  import type {
    EventMeal,
    EventMealRecipe,
    MealIngredientAdjustment,
  } from "$lib/types/events.d";
  import MealIngredientAdjustDrawer, {
    confirmDiscardAdjustments,
  } from "$lib/components/eventEdit/MealIngredientAdjustDrawer.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import ActionList from "$lib/components/ui/ActionList.svelte";
  import ActionRow from "$lib/components/ui/ActionRow.svelte";
  import PrintButton from "$lib/components/ui/PrintButton.svelte";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import ExportMenu from "$lib/components/ui/ExportMenu.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";
  import BadgeEventStatus from "$lib/components/ui/BadgeEventStatus.svelte";
  import AutocompleteInput from "$lib/components/ui/AutocompleteInput.svelte";
  import ActiveFilterChips, {
    type ActiveFilter,
  } from "$lib/components/ui/ActiveFilterChips.svelte";
  import ActiveFiltersIndicator from "$lib/components/ui/ActiveFiltersIndicator.svelte";
  import { formatDateShort } from "$lib/utils/products-display";
  import EventCalendar from "$lib/components/EventCalendar.svelte";
  import {
    ArrowLeft,
    CalendarDays,
    CookingPot,
    Utensils,
    Eye,
    X,
    Printer,
    FileText,
    CalendarMinus,
  } from "@lucide/svelte";
  import {
    extractTime,
    formatDateRange,
    formatDateWdDayMonth,
    extractDate,
    formatDateWdDayMonthShort,
  } from "../utils/date-helpers";
  import { globalState } from "../stores/GlobalState.svelte";
  import { online } from "svelte/reactivity/window";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { fade, slide } from "svelte/transition";
  import {
    Drawer,
    DrawerOverlay,
    DrawerContent,
    DrawerHandle,
  } from "@abhivarde/svelte-drawer";

  // État local
  let loading = $state(true);
  let error = $state<string | null>(null);
  let eventId = $derived(route.params.id ?? null);

  const currentEvent = $derived(
    eventId ? eventsStore.getEventById(eventId) : null,
  );

  // Fusions de la liste de courses, lues en cache local (records bruts de
  // l'event) : la carte recette les signale en lecture seule. Le cache
  // n'est synchronisé qu'après le scope produits (page produits) ; sur un
  // cache froid la map est vide et aucune mention ne s'affiche.
  const productsQuery = useLiveQuery(
    async () =>
      eventId ? db.products.where("eventId").equals(eventId).toArray() : [],
    () => [eventId],
  );
  const mergedTargetsByRef = $derived(
    buildMergedTargetsByRef(productsQuery.current ?? []),
  );

  // Permission d'édition
  const canEdit = $derived(
    eventId && globalState.userId
      ? online.current &&
          eventsStore.canUserEditEvent(eventId, globalState.userId)
      : false,
  );

  let eventMeals = $state<any[]>([]);
  let recipesDetails = $state<any[]>([]);

  // Flux « nouvelle version pour l'événement » : une seule modale, la cible
  // porte la recette source et la détection de version existante.
  let forkModalOpen = $state(false);
  let forkRecipeTarget = $state<RecipeForDisplay | null>(null);
  let forkExisting = $state<ExistingForkSummary | null>(null);
  let forkVariants = $state<ExistingVariantSummary[]>([]);
  let forkChecking = $state(false);
  let forkSubmitting = $state(false);
  let forkError = $state<string | null>(null);

  // Drawer des variantes : une seule instance pour la page, la cible porte la
  // recette dont on compare les versions (le diff est monté par RecipeVariants).
  let variantsDrawerOpen = $state(false);
  let variantsRecipeId = $state<string | null>(null);

  // Drawer des ajustements d'ingrédients : une seule instance pour la page,
  // la cible porte l'occurrence (recette dans un repas) à ajuster. Le
  // bouton d'ouverture vivra dans le footer de la carte recette ; le cycle
  // remonte le drawer à chaque ouverture pour relire les ajustements.
  let adjustDrawerOpen = $state(false);
  let adjustTarget = $state<{
    recipe: RecipeForDisplay;
    meal: EventMeal;
    mealRecipe: EventMealRecipe;
  } | null>(null);
  let adjustCycle = $state(0);
  // Brouillon du drawer modifié et non enregistré (gardes de fermeture).
  let adjustDirty = $state(false);

  const forkExistingHref = $derived(
    forkExisting && eventId ? recipeHref(forkExisting.id, eventId) : "",
  );

  /** L'utilisateur courant est l'auteur de la source (alerte propriétaire). */
  const forkSourceOwnedByCurrentUser = $derived(
    !!forkRecipeTarget &&
      !!globalState.userId &&
      forkRecipeTarget.createdBy === globalState.userId,
  );

  /** Éditeur de la source — sortie de secours de l'alerte propriétaire. */
  const forkEditSourceHref = $derived(
    forkRecipeTarget ? recipeEditHref(forkRecipeTarget.id, eventId) : "",
  );

  // Pour éviter les rechargements en boucle
  let isLoading = $state(false);

  // Pagination progressive (lazy loading par meals)
  let pageSize = $state(1);
  let currentPage = $state(1);
  let sentinel = $state<HTMLElement | undefined>();

  // Impression : `window.print()` n'imprime que le DOM monté, donc seule la
  // tranche paginée. Le geste d'impression monte tout le périmètre filtré le
  // temps du dialogue, puis replie à `afterprint` (docs/ui-conventions.md
  // § Impression).
  let printExpanded = $state(false);

  // État pour la recherche par ingrédient (un seul à la fois)
  let ingredientSearch = $state("");

  // Extraire tous les ingrédients uniques des recettes de l'événement
  const availableIngredients = $derived.by(() => {
    const ingredientsSet = new Set<string>();
    recipesDetails.forEach((recipe) => {
      recipe.ingredients?.forEach((ingredient: any) => {
        if (ingredient.name) {
          ingredientsSet.add(ingredient.name);
        }
      });
    });
    return Array.from(ingredientsSet).sort();
  });

  // ============================================================================
  // FILTRAGE : searchParams comme source de vérité unique
  // Params : recipe=uuid, meal=dateISO|"undated", ingredient=name
  // ============================================================================

  const urlFilter = $derived.by(() => {
    const r = searchParams.get("recipe");
    const m = searchParams.get("meal");
    const i = searchParams.get("ingredient");
    return {
      recipeUuid: r ? String(r) : null,
      mealDate: m ? String(m) : null,
      ingredient: i ? String(i) : null,
    };
  });

  const hasActiveFilter = $derived(
    !!urlFilter.recipeUuid || !!urlFilter.mealDate || !!urlFilter.ingredient,
  );

  // Filtres actifs de la page : une chip par critère porté par l'URL, retirable
  // par son identifiant `<facet>:<valeur>`. Le retrait d'une chip ne touche que
  // sa facette.
  const activeFilters = $derived.by<ActiveFilter[]>(() => {
    const chips: ActiveFilter[] = [];
    if (urlFilter.mealDate === "undated") {
      chips.push({
        id: "meal:undated",
        facet: "meal",
        value: "undated",
        label: "📌 Mise de côté",
      });
    } else if (urlFilter.mealDate) {
      chips.push({
        id: `meal:${urlFilter.mealDate}`,
        facet: "meal",
        value: urlFilter.mealDate,
        label: urlFilter.mealDate.includes("T")
          ? formatDateWdDayMonth(urlFilter.mealDate)
          : urlFilter.mealDate,
      });
    }
    if (urlFilter.recipeUuid) {
      const recipe = recipesDetails.find((r) => r.id === urlFilter.recipeUuid);
      chips.push({
        id: `recipe:${urlFilter.recipeUuid}`,
        facet: "recipe",
        value: urlFilter.recipeUuid,
        label: recipe ? recipeDisplayName(recipe) : "recette",
      });
    }
    if (urlFilter.ingredient) {
      chips.push({
        id: `ingredient:${urlFilter.ingredient}`,
        facet: "ingredient",
        value: urlFilter.ingredient,
        label: urlFilter.ingredient,
      });
    }
    return chips;
  });

  function removeFilter(id: string) {
    const separator = id.indexOf(":");
    switch (id.slice(0, separator)) {
      case "meal":
        searchParams.delete("meal");
        break;
      case "recipe":
        searchParams.delete("recipe");
        break;
      case "ingredient":
        searchParams.delete("ingredient");
        ingredientSearch = "";
        break;
    }
  }

  // Ingrédients disponibles pour l'autocomplétion (exclut celui déjà sélectionné)
  const availableIngredientsForAutocomplete = $derived(
    urlFilter.ingredient
      ? availableIngredients.filter((ing) => ing !== urlFilter.ingredient)
      : availableIngredients,
  );

  // Repas filtrés par date/meal (pour l'affichage principal)
  const filteredMeals = $derived.by(() => {
    const { mealDate } = urlFilter;

    if (!mealDate) {
      return eventMeals.filter((meal) => meal.date !== "");
    }

    if (mealDate === "undated") {
      return eventMeals.filter((meal) => meal.date === "");
    }

    // mealDate peut être une date complète (2026-04-15T12:00:00) ou juste la date (2026-04-15)
    if (mealDate.includes("T")) {
      return eventMeals.filter((meal) => meal.date === mealDate);
    }

    // Date seule → prefix match
    return eventMeals.filter((meal) => meal.date?.startsWith(mealDate));
  });

  // Recettes mises de côté (meals sans date)
  const undatedMeals = $derived(eventMeals.filter((meal) => meal.date === ""));

  // Recettes filtrées par ingrédient
  const filteredRecipes = $derived.by(() => {
    if (!urlFilter.ingredient) return recipesDetails;

    return recipesDetails.filter((recipe) =>
      recipe.ingredients?.some(
        (ingredient: any) =>
          ingredient.name &&
          ingredient.name.toLowerCase() === urlFilter.ingredient!.toLowerCase(),
      ),
    );
  });

  // Meals qui contiennent au moins une recette correspondant au filtre ingrédient
  const mealsWithIngredientMatch = $derived.by(() => {
    if (!urlFilter.ingredient) return [];
    return eventMeals.filter((meal) =>
      meal.recipes.some((mr: any) =>
        filteredRecipes.some((fr) => fr.id === mr.recipeUuid),
      ),
    );
  });

  // Source de meals à paginer selon le mode actif
  const mealsToPaginate = $derived(
    urlFilter.ingredient ? mealsWithIngredientMatch : filteredMeals,
  );

  // Meals paginés pour le lazy loading
  const paginatedMeals = $derived(
    mealsToPaginate.slice(0, currentPage * pageSize),
  );

  // Meals réellement rendus : la tranche paginée, ou tout le périmètre filtré
  // pendant une impression (voir `printRecipes`).
  const visibleMeals = $derived(
    printExpanded ? mealsToPaginate : paginatedMeals,
  );

  // Occurrences exportées : même périmètre filtré que l'affichage et l'impression.
  const exportMeals = $derived(
    selectEventRecipeExportMeals(eventMeals, recipesDetails, urlFilter),
  );

  // Organisation des repas pour le sommaire (par date et moment, exclut les meals sans date)
  const mealsByDate = $derived.by(() => {
    const groups = new Map();
    eventMeals.forEach((meal) => {
      if (meal.date === "") return;

      const date = formatDateShort(meal.date);
      const time = extractTime(meal.date);

      if (!groups.has(date)) {
        groups.set(date, new Map());
      }
      if (!groups.get(date).has(time)) {
        groups.get(date).set(time, []);
      }
      groups.get(date).get(time).push(meal);
    });
    return groups;
  });

  // ============================================================================
  // CALENDRIER : colonnes de dates × moments pour EventCalendar
  // ============================================================================

  const showCalendar = $derived(mealsByDate.size >= 3);

  // Toggle utilisateur : afficher/masquer le calendrier
  // svelte-ignore state_referenced_locally
  let calendarVisible = $state(showCalendar);

  // Synchroniser la valeur par défaut quand les données changent
  $effect(() => {
    if (showCalendar && !calendarVisible) calendarVisible = true;
  });

  // Le calendrier est pertinent uniquement s'il y a des dates
  const canShowCalendar = $derived(mealsByDate.size > 0);

  type CalendarRecipeInfo = {
    recipeUuid: string;
    /** Nom d'affichage complet (titre — libellé), consommé tel quel par
     *  EventCalendar : puce et infobulle héritent de la chaîne composée. */
    title: string;
    plates: number;
    mealDate: string;
    typeR: string;
    preparation24h: string | null;
  };

  const TYPE_ORDER: Record<string, number> = {
    entree: 0,
    plat: 1,
    dessert: 2,
    autre: 3,
  };

  const calendarColumns = $derived.by(() => {
    type ColumnData = {
      label: string;
      mealsByMoment: Map<string, CalendarRecipeInfo[]>;
    };
    const dateMap = new Map<string, ColumnData>();

    eventMeals.forEach((meal: any) => {
      if (meal.date === "") return;

      const dateISO = extractDate(meal.date);
      const moment = extractTime(meal.date);

      if (!dateMap.has(dateISO)) {
        dateMap.set(dateISO, {
          label: formatDateWdDayMonthShort(meal.date),
          mealsByMoment: new Map(),
        });
      }

      const col = dateMap.get(dateISO)!;

      meal.recipes.forEach((mealRecipe: any) => {
        const recipe = recipesDetails.find(
          (r: any) => r.id === mealRecipe.recipeUuid,
        );
        if (!recipe) return;

        if (!col.mealsByMoment.has(moment)) {
          col.mealsByMoment.set(moment, []);
        }
        col.mealsByMoment.get(moment)!.push({
          recipeUuid: mealRecipe.recipeUuid,
          title: recipeDisplayName(recipe),
          plates: mealRecipe.plates ?? meal.guests ?? 0,
          mealDate: meal.date,
          typeR: mealRecipe.typeR ?? "autre",
          preparation24h: recipe.preparation24h ?? null,
        });
      });
    });

    // Trier par date ISO et trier les recettes par typeR dans chaque moment
    return Array.from(dateMap.keys())
      .sort()
      .map((dateISO) => {
        const data = dateMap.get(dateISO)!;
        // Trier chaque moment par typeR (entree → plat → dessert → autre)
        data.mealsByMoment.forEach((recipes) => {
          recipes.sort(
            (a, b) => (TYPE_ORDER[a.typeR] ?? 9) - (TYPE_ORDER[b.typeR] ?? 9),
          );
        });
        return {
          dateISO,
          label: data.label,
          mealsByMoment: data.mealsByMoment,
        };
      });
  });

  const undatedCalendarRecipes = $derived.by(() => {
    const recipes: CalendarRecipeInfo[] = [];
    undatedMeals.forEach((meal: any) => {
      meal.recipes.forEach((mealRecipe: any) => {
        const recipe = recipesDetails.find(
          (r: any) => r.id === mealRecipe.recipeUuid,
        );
        if (!recipe) return;
        recipes.push({
          recipeUuid: mealRecipe.recipeUuid,
          title: recipeDisplayName(recipe),
          plates: mealRecipe.plates ?? meal.guests ?? 0,
          mealDate: "undated",
          typeR: mealRecipe.typeR ?? "autre",
          preparation24h: recipe.preparation24h ?? null,
        });
      });
    });
    return recipes;
  });

  // Calculer les informations de l'événement
  const eventName = $derived(currentEvent?.name ?? "");
  const startDate = $derived(currentEvent?.dateStart ?? null);
  const endDate = $derived(currentEvent?.dateEnd ?? null);
  const totalGuests = $derived(getTotalGuests(currentEvent));
  const totalRecipes = $derived(getTotalRecipes(currentEvent));

  // Charger les données
  async function loadEventData(currentEventId: string) {
    if (isLoading || !currentEventId) return;

    loading = true;
    isLoading = true;
    error = null;

    try {
      // Note: eventsStore et recipesStore sont déjà initialisés via App.svelte (loadCache + syncInitial)

      // Récupérer les repas de l'événement
      const event = eventsStore.getEventById(currentEventId);
      if (!event) {
        error = "Événement non trouvé";
        return;
      }

      eventMeals = event.meals || [];

      // OPTIMISATION BULK : Charger toutes les recettes en une seule transaction IDB
      // Extraire tous les UUIDs de recettes uniques
      const allRecipeUuids = eventMeals.flatMap((meal) =>
        meal.recipes.map((mealRecipe: any) => mealRecipe.recipeUuid),
      );

      // Utiliser la méthode bulk pour charger en une seule transaction
      const recipesMap =
        await recipesStore.getRecipesByUuidsBulk(allRecipeUuids);

      // Convertir la Map en array
      recipesDetails = Array.from(recipesMap.values()).filter(Boolean);

      console.log(
        `[EventRecipesPage] ${recipesDetails.length}/${allRecipeUuids.length} recettes chargées`,
      );
    } catch (err) {
      console.error("Erreur lors du chargement des données:", err);
      error = err instanceof Error ? err.message : "Erreur lors du chargement";
    } finally {
      loading = false;
      isLoading = false;
    }
  }

  // Charger au montage
  onMount(async () => {
    const id = eventId;
    if (!id) {
      error = "ID d'événement manquant";
      loading = false;
      return;
    }

    try {
      // Le guard matérialise l'event (ensureEvent) ; l'effet de rattrapage
      // plus bas recharge les meals si la donnée arrive après le montage.
      await loadEventData(id);
    } catch (err) {
      console.error("[EventRecipesPage] Erreur lors du chargement:", err);
      error = err instanceof Error ? err.message : "Erreur lors du chargement";
      loading = false;
    }
  });

  // Surveiller les changements realtime de l'événement
  $effect(() => {
    if (!eventId) return;

    const currentEvent = eventsStore.getEventById(eventId);
    if (!currentEvent) return;

    // Comparer les meals pour éviter les boucles infinies
    const currentMealsJson = JSON.stringify(currentEvent.meals);
    const localMealsJson = JSON.stringify(eventMeals);

    if (currentMealsJson !== localMealsJson && !isLoading) {
      console.log(
        "[EventRecipesPage] Meals mis à jour via realtime, rafraîchissement...",
      );
      loadEventData(eventId);
    }
  });

  // ============================================================================
  // SCROLL : vers la zone recettes quand les données sont prêtes
  // ============================================================================

  $effect(() => {
    const { recipeUuid, mealDate } = urlFilter;
    if (!recipeUuid || !mealDate || loading) return;
    if (eventMeals.length === 0) return;

    tick().then(() => {
      const anchor = document.getElementById("recipes-anchor");
      if (anchor) {
        anchor.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  });

  // Lazy loading avec Intersection Observer
  $effect(() => {
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0].isIntersecting &&
          paginatedMeals.length < mealsToPaginate.length
        ) {
          currentPage++;
        }
      },
      { threshold: 0.1, rootMargin: "150px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  // Reset pagination quand les filtres changent
  $effect(() => {
    urlFilter;
    mealsToPaginate;
    currentPage = 1;
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  /**
   * Impression des recettes : même geste pour le header et l'overflow mobile.
   *
   * La pagination progressive ne rend qu'une tranche de repas : on monte
   * d'abord tout le périmètre filtré, sinon la preview n'imprime que le repas
   * chargé. Le repli se fait à `afterprint`, quand le dialogue est clos.
   */
  async function printRecipes() {
    printExpanded = true;
    await tick();
    window.print();
  }

  // Retour à la tranche paginée une fois le dialogue d'impression clos.
  $effect(() => {
    if (!printExpanded) return;

    const collapse = () => (printExpanded = false);
    window.addEventListener("afterprint", collapse);
    return () => window.removeEventListener("afterprint", collapse);
  });

  /** Export Markdown des recettes visibles : même périmètre que l'impression. */
  function exportRecipes() {
    const markdown = exportEventRecipesToMarkdown(eventName, exportMeals);
    const slug = toSlug(eventName || "evenement") || "evenement";
    void shareOrDownload(markdown, `${slug}-recettes.md`);
  }

  const exportEntry: ExportEntry = {
    id: "event-recipes-markdown",
    label: "Exporter en Markdown",
    icon: FileText,
    onSelect: exportRecipes,
  };

  $effect(() => {
    navBarStore.setConfig({
      actions: navActions,
      // Barre mobile : export et impression reculent dans l'overflow, accessibles
      // d'un tap ; le header desktop garde ses boutons cerclés.
      dockActions,
    });
  });

  // Helpers pour écrire dans les searchParams
  function clearAllFilters() {
    searchParams.delete("recipe");
    searchParams.delete("meal");
    searchParams.delete("ingredient");
    ingredientSearch = "";
  }

  function setFilterRecipe(recipeUuid: string, mealDate: string) {
    searchParams.set("recipe", recipeUuid);
    searchParams.set("meal", mealDate);
    searchParams.delete("ingredient");
    ingredientSearch = "";
  }

  function setFilterMeal(mealDate: string) {
    searchParams.delete("recipe");
    searchParams.set("meal", mealDate);
    searchParams.delete("ingredient");
    ingredientSearch = "";
  }

  function setFilterIngredient(ingredient: string) {
    searchParams.delete("recipe");
    searchParams.delete("meal");
    searchParams.set("ingredient", ingredient);
  }

  function selectIngredient(ingredient: string) {
    setFilterIngredient(ingredient);
  }

  function resetIngredientFilter() {
    searchParams.delete("ingredient");
    ingredientSearch = "";
  }

  // ============================================================================
  // VERSIONS D'ÉVÉNEMENT
  // ============================================================================

  function openVariantsDrawer(recipe: RecipeForDisplay) {
    variantsRecipeId = recipe.id;
    variantsDrawerOpen = true;
  }

  function closeVariantsDrawer() {
    variantsDrawerOpen = false;
  }

  function openMealAdjustDrawer(
    recipe: RecipeForDisplay,
    meal: EventMeal,
    mealRecipe: EventMealRecipe,
  ) {
    adjustTarget = { recipe, meal, mealRecipe };
    adjustCycle++;
    adjustDirty = false;
    adjustDrawerOpen = true;
  }

  /**
   * Fermeture du drawer des ajustements, déjà arbitrée : les boutons du
   * drawer confirment eux-mêmes l'abandon d'un brouillon modifié avant
   * d'appeler ceci ; restent les fermetures de la lib (overlay/Échap),
   * gardées dans `onOpenChange` ci-dessous.
   */
  function closeMealAdjustDrawer() {
    adjustDrawerOpen = false;
    adjustDirty = false;
  }

  async function handleSaveMealAdjustments(
    adjustments: MealIngredientAdjustment[] | undefined,
  ): Promise<boolean> {
    if (!adjustTarget || !eventId || !globalState.userId) return false;
    if (!allowWrite()) return false;

    const { meal, mealRecipe } = adjustTarget;
    try {
      await eventsStore.setMealRecipeAdjustments(
        eventId,
        meal.id ?? "",
        mealRecipe.recipeUuid,
        adjustments,
      );
      toastService.success("Ajustements des ingrédients enregistrés");
      return true;
    } catch (err) {
      if (err instanceof RecordWriteDeniedError) {
        // Perte d'accès en écriture : canal silencieux, aucune redirection.
        return false;
      }
      reportActionError(err, {
        resolveDomainMessage: (error) =>
          error instanceof ResourceLockedError
            ? `Événement en cours d'édition par ${error.holderName} — réessayez dans un instant.`
            : undefined,
        context: "EventRecipesPage.ingredients-adjustments",
      });
      return false;
    }
  }

  async function openForkModal(recipe: RecipeForDisplay) {
    if (!eventId || !globalState.userId) return;
    if (!allowWrite()) return;

    const sourceRecipeId = recipe.id;
    forkRecipeTarget = recipe;
    forkExisting = null;
    forkVariants = [];
    forkError = null;
    forkModalOpen = true;
    forkChecking = true;

    try {
      // Groupe de variantes : lecture locale, best-effort et parallèle à la
      // détection serveur de la version d'event (qui garde la priorité). Un
      // échec de détection laisse `forkExisting` à null et le flux continue en
      // création — la course résiduelle (fork créé entre détection et
      // soumission) est acceptée.
      const [existing, group] = await Promise.all([
        findEventFork(sourceRecipeId, eventId).catch((err) => {
          reportReadError(err, { context: "EventRecipesPage.findEventFork" });
          return null;
        }),
        recipesStore.getVariantGroup(sourceRecipeId).catch(() => null),
      ]);
      // La modale a pu être fermée ou rouverte sur une autre recette pendant
      // la requête : seule la cible courante reçoit le résultat.
      if (forkRecipeTarget?.id !== sourceRecipeId) return;
      forkVariants = (group?.variants ?? [])
        .filter((variant) => variant.id !== sourceRecipeId)
        .map((variant) => ({
          id: variant.id,
          title: variant.title,
          versionLabel: variant.versionLabel ?? null,
          href: recipeHref(variant.id, eventId),
        }));
      forkExisting = existing
        ? {
            id: existing.id,
            title: existing.title,
            versionLabel: existing.versionLabel ?? null,
          }
        : null;
    } finally {
      if (forkRecipeTarget?.id === sourceRecipeId) forkChecking = false;
    }
  }

  function resetForkModal(): void {
    forkModalOpen = false;
    forkRecipeTarget = null;
    forkExisting = null;
    forkVariants = [];
    forkError = null;
  }

  function closeForkModal() {
    if (forkSubmitting) return;
    resetForkModal();
  }

  async function handleForkIntent(intent: ForkReasonIntent) {
    if (!forkRecipeTarget || !eventId || !globalState.userId) return;
    if (!allowWrite()) return;

    forkSubmitting = true;
    forkError = null;
    const sourceRecipeId = forkRecipeTarget.id;

    try {
      const result = await forkRecipeForEvent(
        intent.mode === "create"
          ? {
              sourceRecipeId,
              eventId,
              reason: intent.selection.reason,
              subReasons: intent.selection.subReasons,
            }
          : { sourceRecipeId, eventId, reason: "corriger" },
      );

      resetForkModal();
      toastService.success(
        result.reusedExisting
          ? "Version existante ajoutée au menu de l'événement"
          : "Version créée pour l'événement",
      );

      await loadEventData(eventId);
    } catch (err) {
      if (err instanceof RecordWriteDeniedError) {
        // Perte d'accès en écriture : canal silencieux, aucune redirection.
        resetForkModal();
        return;
      }

      forkError = reportActionError(err, {
        resolveDomainMessage: (error) =>
          error instanceof ResourceLockedError
            ? `Événement en cours d'édition par ${error.holderName} — réessayez dans un instant.`
            : undefined,
        context: "EventRecipesPage.version",
      });
    } finally {
      forkSubmitting = false;
    }
  }
</script>

{#snippet navActions()}
  <div class="flex items-center gap-2">
    <ExportButton
      entry={exportEntry}
      iconOnly
      ariaLabel="Exporter les recettes en Markdown"
    />
    <PrintButton label="Imprimer les recettes" onclick={printRecipes} />
  </div>
{/snippet}

{#snippet dockActions()}
  <ExportMenu
    label="Plus d'actions"
    tooltipPlacement="top"
    triggerAttrs={{ "data-dock-icon": "", "data-dock-overflow": "" }}
    menuClass="w-56"
    entries={[exportEntry]}
  >
    {#snippet extra(close)}
      <li>
        <button
          type="button"
          onclick={() => {
            close();
            printRecipes();
          }}
        >
          <Printer class="size-4 shrink-0" />
          Imprimer
        </button>
      </li>
    {/snippet}
  </ExportMenu>
{/snippet}

{#snippet eventHeader()}
  <div class="space-y-6 print:hidden">
    <PageHeader
      title={eventName}
      dateRange={formatDateRange(startDate, endDate)}
    >
      {#snippet badge()}
        {#if currentEvent}
          <BadgeEventStatus status={currentEvent.status} />
        {/if}
      {/snippet}

      {#snippet meta()}
        {#if currentEvent}
          <EventStats {currentEvent} />
        {/if}
      {/snippet}
    </PageHeader>

    {#if globalState.userId && eventId}
      <div class="md:ms-auto md:max-w-3/5">
        <ActionList variant="primary">
          <ActionRow
            icon={CookingPot}
            title="Nouvelle recette"
            description="Créer une recette pour cet événement que tous les participants pourront modifier, puis assignez-la à un repas."
            href={recipeCreateHref(eventId)}
            variant="primary"
          />
        </ActionList>
      </div>
    {/if}

    <div class="max-lg:hidden">
      <ActiveFilterChips
        active={activeFilters}
        onRemove={removeFilter}
        onReset={clearAllFilters}
      />
    </div>

    {#if eventId}
      <EventDocumentsBloc
        {eventId}
        tag="recette"
        tagLabel="Recettes"
        canEdit={!!canEdit}
      />
    {/if}
  </div>
{/snippet}

<ActiveFiltersIndicator
  filters={activeFilters.map((filter) => filter.label)}
  onReset={clearAllFilters}
/>

<ResizableSidePanel
  open={documentsAccess.isOpen &&
    documentsAccess.active &&
    !globalState.isMobile}
  persistKey="event-docs-panel-width"
  sideLabel="Documents"
  resizerLabel="Redimensionner les documents"
  sideHeight="fill"
>
  {#snippet main()}
    <div class="overflow-x-clip" in:fade>
      {#if !loading && eventName}
        <!-- Toggle calendrier -->
        {#if !showCalendar}
          <div class="flex justify-end px-6">
            <label
              class={["btn swap btn-ghost", { "swap-active": calendarVisible }]}
            >
              <input type="checkbox" bind:checked={calendarVisible} />
              <CalendarMinus class="swap-on size-6" />
              <CalendarDays class="swap-off size-6 opacity-40" />
            </label>
          </div>
        {/if}

        <!-- Calendrier (conditionnel) -->
        {#if calendarVisible}
          <div
            class="max-w-9xl mx-auto px-2 py-6 sm:px-4 print:hidden"
            transition:slide
          >
            <EventCalendar
              columns={calendarColumns}
              undatedRecipes={undatedCalendarRecipes}
              selectedRecipeUuid={urlFilter.recipeUuid}
              selectedMealDate={urlFilter.mealDate}
              onFilterRecipe={setFilterRecipe}
              onFilterMeal={setFilterMeal}
              onClearFilters={clearAllFilters}
            />
          </div>
        {/if}

        {#if calendarVisible}
          <!-- Zone LeftPanel sticky + contenu -->
          <div id="recipes-anchor" class="flex">
            <div class="shrink-0 print:hidden">
              <LeftPanel sticky={true}>
                <!-- Champ de recherche par ingrédient avec autocomplétion -->
                <button
                  class="absolute -z-50 size-0 opacity-0"
                  tabindex="-1"
                  aria-hidden="true"
                ></button>
                <div>
                  <h3 class="mb-3 text-lg font-semibold">
                    Rechercher par ingrédient
                  </h3>

                  <div class="relative mb-4">
                    <AutocompleteInput
                      items={availableIngredientsForAutocomplete}
                      onSelect={selectIngredient}
                      placeholder={urlFilter.ingredient ||
                        "Filtrer par ingrédients..."}
                      minQueryLength={1}
                      bind:value={ingredientSearch}
                    />
                    {#if urlFilter.ingredient}
                      <button
                        class="btn btn-circle btn-outline btn-error btn-xs absolute top-1/2 right-2 z-10 -translate-y-1/2 opacity-60 hover:opacity-100"
                        onclick={resetIngredientFilter}
                        aria-label="Effacer la recherche"
                      >
                        <X size={14} />
                      </button>
                    {/if}
                  </div>
                </div>

                <!-- Sommaire réactif des recettes avec filtrage -->
                <ul class="menu rounded-box bg-base-100 w-full drop-shadow-lg">
                  {#each Array.from(mealsByDate.entries()) as [date, times] (date)}
                    {const dateISO = $derived(
                      Array.from(
                        (times as Map<string, any[]>).values(),
                      )[0]?.[0]?.date?.split("T")[0] ?? "",
                    )}
                    <li>
                      <button
                        class="btn btn-sm justify-start {urlFilter.mealDate ===
                          dateISO && !urlFilter.recipeUuid
                          ? 'btn-accent'
                          : 'btn-ghost'}"
                        onclick={() => {
                          if (
                            urlFilter.mealDate === dateISO &&
                            !urlFilter.recipeUuid
                          ) {
                            clearAllFilters();
                          } else {
                            setFilterMeal(dateISO);
                          }
                        }}
                      >
                        <span>{date}</span>
                      </button>
                    </li>

                    <ul>
                      {#each Array.from((times as Map<string, any[]>).entries()) as [time, meals] (time)}
                        {const mealISO = $derived(meals[0].date)}
                        <li>
                          <button
                            class="btn btn-sm mb-1 h-auto justify-start pl-4 {urlFilter.mealDate ===
                              mealISO && !urlFilter.recipeUuid
                              ? 'btn-accent'
                              : 'btn-ghost '}"
                            onclick={() => {
                              if (
                                urlFilter.mealDate === mealISO &&
                                !urlFilter.recipeUuid
                              ) {
                                clearAllFilters();
                              } else {
                                setFilterMeal(mealISO);
                              }
                            }}
                          >
                            <span
                              class="flex w-full items-center justify-between"
                            >
                              <span>
                                {time === "matin"
                                  ? "🌅"
                                  : time === "midi"
                                    ? "☀️"
                                    : "🌙"}
                                {time}
                              </span>
                            </span>
                          </button>
                        </li>
                        <ul>
                          {#each meals[0].recipes as mealRecipe, recipeIndex (mealRecipe.recipeUuid + "-" + recipeIndex)}
                            {const recipe = $derived(
                              recipesDetails.find(
                                (r) => r.id === mealRecipe.recipeUuid,
                              ),
                            )}
                            {#if recipe}
                              <li>
                                <button
                                  class="btn btn-sm mb-1 ml-8 justify-start {urlFilter.recipeUuid ===
                                  mealRecipe.recipeUuid
                                    ? 'btn-accent'
                                    : 'btn-ghost'}"
                                  onclick={() => {
                                    if (
                                      urlFilter.recipeUuid ===
                                      mealRecipe.recipeUuid
                                    ) {
                                      clearAllFilters();
                                    } else {
                                      setFilterRecipe(
                                        mealRecipe.recipeUuid,
                                        mealISO,
                                      );
                                    }
                                  }}
                                >
                                  <span
                                    class="truncate text-left leading-none text-wrap"
                                  >
                                    {recipeDisplayName(recipe)}
                                  </span>
                                  {#if recipe.preparation24h}<span
                                      class="status status-warning status-md pb-2"
                                    ></span>{/if}
                                </button>
                              </li>
                            {/if}
                          {/each}
                        </ul>
                      {/each}
                    </ul>
                  {/each}

                  <!-- Section "Mise de côté" dans le sommaire -->
                  {#if undatedMeals.length > 0}
                    <li class="mt-2">
                      <button
                        class="btn btn-sm justify-start {urlFilter.mealDate ===
                          'undated' && !urlFilter.recipeUuid
                          ? 'btn-accent'
                          : 'btn-ghost'}"
                        onclick={() => {
                          if (
                            urlFilter.mealDate === "undated" &&
                            !urlFilter.recipeUuid
                          ) {
                            clearAllFilters();
                          } else {
                            setFilterMeal("undated");
                          }
                        }}
                      >
                        <span
                          >📌 Mise de côté ({undatedMeals.reduce(
                            (count, m) => count + m.recipes.length,
                            0,
                          )})</span
                        >
                      </button>
                    </li>
                    {#if urlFilter.mealDate === "undated"}
                      <ul>
                        {#each undatedMeals as undatedMeal (undatedMeal.id)}
                          {#each undatedMeal.recipes as mealRecipe, recipeIndex (mealRecipe.recipeUuid + "-" + recipeIndex)}
                            {const recipe = $derived(
                              recipesDetails.find(
                                (r) => r.id === mealRecipe.recipeUuid,
                              ),
                            )}
                            {#if recipe}
                              <li>
                                <button
                                  class="btn btn-sm mb-1 ml-4 justify-start {urlFilter.recipeUuid ===
                                  mealRecipe.recipeUuid
                                    ? 'btn-accent'
                                    : 'btn-ghost'}"
                                  onclick={() => {
                                    if (
                                      urlFilter.recipeUuid ===
                                      mealRecipe.recipeUuid
                                    ) {
                                      clearAllFilters();
                                    } else {
                                      setFilterRecipe(
                                        mealRecipe.recipeUuid,
                                        "undated",
                                      );
                                    }
                                  }}
                                >
                                  <span class="truncate text-left text-wrap">
                                    {recipeDisplayName(recipe)}
                                  </span>
                                </button>
                              </li>
                            {/if}
                          {/each}
                        {/each}
                      </ul>
                    {/if}
                  {/if}
                </ul>

                {#if hasActiveFilter}
                  <div class="my-4">
                    <button
                      class="btn btn-block btn-dash btn-primary"
                      onclick={clearAllFilters}
                      aria-label="Afficher toutes les recettes"
                    >
                      <Eye size={18} />
                      Afficher toutes les recettes
                    </button>
                  </div>
                {/if}
              </LeftPanel>
            </div>

            <!-- Contenu principal, à droite de la sidebar sticky -->
            <div class="min-w-0 flex-1">
              <PageContent>
                {@render eventHeader()}

                {#if urlFilter.ingredient}
                  <!-- Mode recherche par ingrédient -->
                  {#if filteredRecipes.length === 0}
                    <div
                      class="border-base-300 bg-base-100 rounded-xl border p-8 text-center print:hidden"
                    >
                      <p class="text-base-content/60 text-lg">
                        Aucune recette ne contient l'ingrédient "{urlFilter.ingredient}".
                      </p>
                    </div>
                  {:else}
                    <div class="space-y-8 print:space-y-0">
                      {#each visibleMeals as meal, mealIndex (meal.id || mealIndex)}
                        {const recipesMatchingSearch = $derived(
                          meal.recipes.filter((mr: any) =>
                            filteredRecipes.some(
                              (fr) => fr.id === mr.recipeUuid,
                            ),
                          ),
                        )}
                        {#if recipesMatchingSearch.length > 0}
                          <div
                            id="meal-{meal.date || 'undated'}"
                            class="card my-4 flex flex-row items-center justify-center gap-6 px-4 py-2 font-black print:hidden {meal.date
                              ? 'bg-accent text-accent-content'
                              : 'bg-warning/20 text-warning-content'}"
                          >
                            {#if meal.date}
                              <div class="">
                                {formatDateWdDayMonth(meal.date)}
                              </div>
                              <div>{extractTime(meal.date)}</div>
                            {:else}
                              <div class="flex items-center gap-2">
                                <span>📌</span>
                                <span>Mise de côté</span>
                              </div>
                            {/if}
                            <div class="badge badge-outline">
                              <Utensils class="size-4" />
                              {meal.guests}
                            </div>
                            <div class="badge badge-outline">
                              <CookingPot class="size-4" />
                              {recipesMatchingSearch.length}
                            </div>
                          </div>

                          {#each recipesMatchingSearch as mealRecipe, recipeIndex ((meal.id || mealIndex) + "-" + mealRecipe.recipeUuid + "-" + recipeIndex)}
                            {const recipe = $derived(
                              recipesDetails.find(
                                (r) => r.id === mealRecipe.recipeUuid,
                              ),
                            )}
                            <div class="page-break-after mb-8">
                              {#if recipe}
                                <EventRecipeCard
                                  {recipe}
                                  {meal}
                                  {mealRecipe}
                                  {totalGuests}
                                  eventId={eventId ?? undefined}
                                  canEdit={canEditRecipe(recipe)}
                                  canAdjust={!!canEdit}
                                  {mergedTargetsByRef}
                                  onForkRequest={openForkModal}
                                  onVariantsRequest={openVariantsDrawer}
                                  onAdjustRequest={openMealAdjustDrawer}
                                />
                              {/if}
                            </div>
                          {/each}
                        {/if}
                      {/each}
                    </div>
                  {/if}
                {:else}
                  <!-- Mode normal -->
                  {#if filteredMeals.length === 0 && urlFilter.mealDate}
                    <div
                      class="border-base-300 bg-base-100 rounded-xl border p-8 text-center"
                    >
                      <p class="text-base-content/60 text-lg">
                        Aucune recette ne correspond aux filtres sélectionnés.
                      </p>
                      <button
                        class="btn btn-primary mt-4"
                        onclick={clearAllFilters}
                      >
                        Réinitialiser les filtres
                      </button>
                    </div>
                  {:else}
                    <div class="space-y-10 print:space-y-0">
                      {#each visibleMeals as meal, mealIndex (meal.id || mealIndex)}
                        {const mealRecipesToDisplay = $derived(
                          urlFilter.recipeUuid
                            ? meal.recipes.filter(
                                (mr: any) =>
                                  mr.recipeUuid === urlFilter.recipeUuid,
                              )
                            : meal.recipes,
                        )}

                        {#if mealRecipesToDisplay.length > 0}
                          <div
                            id="meal-{meal.date || 'undated'}"
                            class="card my-4 flex flex-row flex-wrap items-center justify-center gap-4 p-2 font-black shadow-lg sm:gap-6 sm:px-4 sm:py-2 print:hidden {meal.date
                              ? 'bg-primary text-primary-content'
                              : 'bg-warning/80 text-warning-content'}"
                          >
                            {#if meal.date}
                              <div class="">
                                {formatDateWdDayMonth(meal.date)}
                              </div>
                              <div>{extractTime(meal.date)}</div>
                            {:else}
                              <div class="flex items-center gap-2">
                                <span>📌</span>
                                <span>Mise de côté</span>
                              </div>
                            {/if}
                            <div class="badge badge-outline">
                              <Utensils class="size-4" />
                              {meal.guests}
                            </div>
                            <div class="badge badge-outline">
                              <CookingPot class="size-4" />
                              {mealRecipesToDisplay.length}
                            </div>
                          </div>

                          {#each mealRecipesToDisplay as mealRecipe, recipeIndex ((meal.id || mealIndex) + "-" + mealRecipe.recipeUuid + "-" + recipeIndex)}
                            {const recipe = $derived(
                              recipesDetails.find(
                                (r) => r.id === mealRecipe.recipeUuid,
                              ),
                            )}
                            <div class="page-break-after">
                              {#if recipe}
                                <EventRecipeCard
                                  {recipe}
                                  {meal}
                                  {mealRecipe}
                                  {totalGuests}
                                  eventId={eventId ?? undefined}
                                  canEdit={canEditRecipe(recipe)}
                                  canAdjust={!!canEdit}
                                  {mergedTargetsByRef}
                                  onForkRequest={openForkModal}
                                  onVariantsRequest={openVariantsDrawer}
                                  onAdjustRequest={openMealAdjustDrawer}
                                />
                              {/if}
                            </div>
                          {/each}
                        {/if}
                      {/each}
                    </div>
                    {#if hasActiveFilter}
                      <button
                        class="btn btn-block btn-dash my-5"
                        onclick={clearAllFilters}
                        aria-label="Afficher toutes les recettes"
                      >
                        <Eye class="h-4 w-4" />
                        Afficher toutes les recettes
                      </button>
                    {/if}
                  {/if}
                {/if}

                <!-- Sentinelle pour lazy loading -->
                {#if paginatedMeals.length < mealsToPaginate.length}
                  <div
                    bind:this={sentinel}
                    class="py-8 text-center print:hidden"
                  >
                    <span class="loading loading-md loading-spinner"></span>
                  </div>
                {/if}

                <!-- Message si pas de recettes du tout -->
                {#if !urlFilter.ingredient && recipesDetails.length === 0 && !loading}
                  <div
                    class="border-base-300 bg-base-100 rounded-xl border p-8 text-center"
                  >
                    <p class="text-base-content/60 text-lg">
                      Aucune recette n'a encore été ajoutée à cet événement.
                    </p>
                  </div>
                {/if}
              </PageContent>
            </div>
          </div>
        {:else}
          <!-- ═══════════════════════════════════════════════════════════ -->
          <!-- MODE CLASSIQUE (sans calendrier) : layout original         -->
          <!-- ═══════════════════════════════════════════════════════════ -->

          <!-- LeftPanel contextuel + contenu : rangée unique, sidebar sticky -->
          <div id="recipes-anchor" class="flex">
            <div class="shrink-0 print:hidden">
              <LeftPanel sticky={true}>
                <!-- Champ de recherche par ingrédient avec autocomplétion -->
                <button
                  class="absolute -z-50 size-0 opacity-0"
                  tabindex="-1"
                  aria-hidden="true"
                ></button>
                <div>
                  <h3 class="mb-3 text-lg font-semibold">
                    Rechercher par ingrédient
                  </h3>

                  <div class="relative mb-4">
                    <AutocompleteInput
                      items={availableIngredientsForAutocomplete}
                      onSelect={selectIngredient}
                      placeholder={urlFilter.ingredient ||
                        "Filtrer par ingrédients..."}
                      minQueryLength={1}
                      bind:value={ingredientSearch}
                    />
                    {#if urlFilter.ingredient}
                      <button
                        class="btn btn-circle btn-outline btn-error btn-xs absolute top-1/2 right-2 z-10 -translate-y-1/2 opacity-60 hover:opacity-100"
                        onclick={resetIngredientFilter}
                        aria-label="Effacer la recherche"
                      >
                        <X size={14} />
                      </button>
                    {/if}
                  </div>
                </div>

                <!-- Sommaire réactif des recettes avec filtrage -->
                <ul class="menu rounded-box bg-base-100 w-full drop-shadow-lg">
                  {#each Array.from(mealsByDate.entries()) as [date, times] (date)}
                    {const dateISO = $derived(
                      Array.from(
                        (times as Map<string, any[]>).values(),
                      )[0]?.[0]?.date?.split("T")[0] ?? "",
                    )}
                    <li>
                      <button
                        class="btn btn-sm justify-start {urlFilter.mealDate ===
                          dateISO && !urlFilter.recipeUuid
                          ? 'btn-accent'
                          : 'btn-ghost'}"
                        onclick={() => {
                          if (
                            urlFilter.mealDate === dateISO &&
                            !urlFilter.recipeUuid
                          ) {
                            clearAllFilters();
                          } else {
                            setFilterMeal(dateISO);
                          }
                        }}
                      >
                        <span>{date}</span>
                      </button>
                    </li>

                    <ul>
                      {#each Array.from((times as Map<string, any[]>).entries()) as [time, meals] (time)}
                        {const mealISO = $derived(meals[0].date)}
                        <li>
                          <button
                            class="btn btn-sm mb-1 h-auto justify-start pl-4 {urlFilter.mealDate ===
                              mealISO && !urlFilter.recipeUuid
                              ? 'btn-accent'
                              : 'btn-ghost '}"
                            onclick={() => {
                              if (
                                urlFilter.mealDate === mealISO &&
                                !urlFilter.recipeUuid
                              ) {
                                clearAllFilters();
                              } else {
                                setFilterMeal(mealISO);
                              }
                            }}
                          >
                            <span
                              class="flex w-full items-center justify-between"
                            >
                              <span>
                                {time === "matin"
                                  ? "🌅"
                                  : time === "midi"
                                    ? "☀️"
                                    : "🌙"}
                                {time}
                              </span>
                            </span>
                          </button>
                        </li>
                        <ul>
                          {#each meals[0].recipes as mealRecipe, recipeIndex (mealRecipe.recipeUuid + "-" + recipeIndex)}
                            {const recipe = $derived(
                              recipesDetails.find(
                                (r) => r.id === mealRecipe.recipeUuid,
                              ),
                            )}
                            {#if recipe}
                              <li>
                                <button
                                  class="btn btn-sm mb-1 ml-8 justify-start {urlFilter.recipeUuid ===
                                  mealRecipe.recipeUuid
                                    ? 'btn-accent'
                                    : 'btn-ghost'}"
                                  onclick={() => {
                                    if (
                                      urlFilter.recipeUuid ===
                                      mealRecipe.recipeUuid
                                    ) {
                                      clearAllFilters();
                                    } else {
                                      setFilterRecipe(
                                        mealRecipe.recipeUuid,
                                        mealISO,
                                      );
                                    }
                                  }}
                                >
                                  <span
                                    class="truncate text-left leading-none text-wrap"
                                  >
                                    {recipeDisplayName(recipe)}
                                  </span>
                                </button>
                              </li>
                            {/if}
                          {/each}
                        </ul>
                      {/each}
                    </ul>
                  {/each}

                  <!-- Section "Mise de côté" dans le sommaire -->
                  {#if undatedMeals.length > 0}
                    <li class="mt-2">
                      <button
                        class="btn btn-sm justify-start {urlFilter.mealDate ===
                          'undated' && !urlFilter.recipeUuid
                          ? 'btn-accent'
                          : 'btn-soft btn-warning'}"
                        onclick={() => {
                          if (
                            urlFilter.mealDate === "undated" &&
                            !urlFilter.recipeUuid
                          ) {
                            clearAllFilters();
                          } else {
                            setFilterMeal("undated");
                          }
                        }}
                      >
                        <span
                          >📌 Mise de côté ({undatedMeals.reduce(
                            (count, m) => count + m.recipes.length,
                            0,
                          )})</span
                        >
                      </button>
                    </li>
                    {#if urlFilter.mealDate === "undated"}
                      <ul>
                        {#each undatedMeals as undatedMeal (undatedMeal.id)}
                          {#each undatedMeal.recipes as mealRecipe, recipeIndex (mealRecipe.recipeUuid + "-" + recipeIndex)}
                            {const recipe = $derived(
                              recipesDetails.find(
                                (r) => r.id === mealRecipe.recipeUuid,
                              ),
                            )}
                            {#if recipe}
                              <li>
                                <button
                                  class="btn btn-sm mb-1 ml-4 justify-start {urlFilter.recipeUuid ===
                                  mealRecipe.recipeUuid
                                    ? 'btn-accent'
                                    : 'btn-soft btn-warning'}"
                                  onclick={() => {
                                    if (
                                      urlFilter.recipeUuid ===
                                      mealRecipe.recipeUuid
                                    ) {
                                      clearAllFilters();
                                    } else {
                                      setFilterRecipe(
                                        mealRecipe.recipeUuid,
                                        "undated",
                                      );
                                    }
                                  }}
                                >
                                  <span class="truncate text-left text-wrap">
                                    {recipeDisplayName(recipe)}
                                  </span>
                                </button>
                              </li>
                            {/if}
                          {/each}
                        {/each}
                      </ul>
                    {/if}
                  {/if}
                </ul>

                {#if hasActiveFilter}
                  <div class="my-4">
                    <button
                      class="btn btn-block btn-dash btn-primary"
                      onclick={clearAllFilters}
                      aria-label="Afficher toutes les recettes"
                    >
                      <Eye size={18} />
                      Afficher toutes les recettes
                    </button>
                  </div>
                {/if}
              </LeftPanel>
            </div>

            <!-- Contenu principal, à droite de la sidebar sticky -->
            <div class="min-w-0 flex-1">
              <PageContent>
                {@render eventHeader()}

                {#if loading}
                  <!-- Skeleton de l'en-tête -->
                  <div class="mb-8 space-y-4 print:hidden">
                    <div
                      class="flex flex-wrap items-center justify-between gap-4"
                    >
                      <div class="space-y-2">
                        <div class="skeleton h-6 w-64"></div>
                        <div class="skeleton h-4 w-48"></div>
                      </div>
                    </div>
                    <div class="flex justify-end p-4">
                      <div class="skeleton h-10 w-3/4"></div>
                    </div>
                  </div>

                  <!-- Skeleton des cartes de recettes -->
                  <div class="space-y-10 print:hidden">
                    {#each Array(3) as _, i (i)}
                      <div class="space-y-6">
                        <!-- Skeleton de l'en-tête de repas -->
                        <div
                          class="card bg-accent/20 flex flex-row items-center justify-center gap-6 p-4"
                        >
                          <div class="skeleton h-6 w-32"></div>
                          <div class="skeleton h-6 w-20"></div>
                          <div class="skeleton h-8 w-16 rounded-full"></div>
                          <div class="skeleton h-8 w-16 rounded-full"></div>
                        </div>

                        <!-- Skeleton de la carte de recette -->
                        <div class="card bg-base-100 shadow-xl">
                          <div class="card-body">
                            <div class="flex justify-between">
                              <div class="flex-1">
                                <div class="mb-4">
                                  <div class="skeleton mb-2 h-8 w-3/4"></div>
                                  <div class="flex gap-2">
                                    <div
                                      class="skeleton h-5 w-20 rounded-full"
                                    ></div>
                                    <div
                                      class="skeleton h-5 w-16 rounded-full"
                                    ></div>
                                  </div>
                                </div>

                                <!-- Skeleton des métadonnées -->
                                <div class="mb-4 flex flex-wrap gap-4 text-sm">
                                  <div class="skeleton h-4 w-24"></div>
                                  <div class="skeleton h-4 w-24"></div>
                                  <div class="skeleton h-4 w-24"></div>
                                </div>

                                <!-- Skeleton des ingrédients -->
                                <div class="mb-6">
                                  <h3
                                    class="mb-2 flex items-center gap-2 font-semibold"
                                    aria-label="Chargement des ingrédients"
                                  >
                                    <div class="skeleton h-5 w-6"></div>
                                    <div class="skeleton h-5 w-32"></div>
                                  </h3>
                                  <div class="space-y-2">
                                    {#each Array(4) as _, j (j)}
                                      <div class="skeleton h-4 w-full"></div>
                                    {/each}
                                  </div>
                                </div>

                                <!-- Skeleton de la préparation -->
                                <div>
                                  <h3
                                    class="mb-2 flex items-center gap-2 font-semibold"
                                    aria-label="Chargement de la préparation"
                                  >
                                    <div class="skeleton h-5 w-6"></div>
                                    <div class="skeleton h-5 w-32"></div>
                                  </h3>
                                  <div class="space-y-2">
                                    {#each Array(3) as _, k (k)}
                                      <div class="flex gap-2">
                                        <div
                                          class="skeleton h-4 w-6 shrink-0"
                                        ></div>
                                        <div class="skeleton h-4 w-full"></div>
                                      </div>
                                    {/each}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    {/each}
                  </div>
                {:else if error}
                  <div class="alert alert-error">
                    <div>
                      <h3 class="font-bold">Erreur</h3>
                      <div>{error}</div>
                    </div>
                  </div>
                {:else if eventName}
                  <!-- Grille des recettes -->
                  {#if urlFilter.ingredient}
                    <!-- Mode recherche par ingrédient : afficher les recettes filtrées -->
                    {#if filteredRecipes.length === 0}
                      <div
                        class="border-base-300 bg-base-100 rounded-xl border p-8 text-center print:hidden"
                      >
                        <p class="text-base-content/60 text-lg">
                          Aucune recette ne contient l'ingrédient "{urlFilter.ingredient}".
                        </p>
                      </div>
                    {:else}
                      <div class="space-y-8 print:space-y-0">
                        {#each visibleMeals as meal, mealIndex (meal.id || mealIndex)}
                          {const recipesMatchingSearch = $derived(
                            meal.recipes.filter((mr: any) =>
                              filteredRecipes.some(
                                (fr) => fr.id === mr.recipeUuid,
                              ),
                            ),
                          )}
                          {#if recipesMatchingSearch.length > 0}
                            <!-- Date break / Mise de côté header -->
                            <div
                              id="meal-{meal.date || 'undated'}"
                              class="card my-4 flex flex-row items-center justify-center gap-6 px-4 py-2 font-black print:hidden {meal.date
                                ? 'bg-accent text-accent-content'
                                : 'bg-warning/20 text-warning-content'}"
                            >
                              {#if meal.date}
                                <div class="">
                                  {formatDateWdDayMonth(meal.date)}
                                </div>
                                <div>{extractTime(meal.date)}</div>
                              {:else}
                                <div class="flex items-center gap-2">
                                  <span>📌</span>
                                  <span>Mise de côté</span>
                                </div>
                              {/if}
                              <div class="badge badge-outline">
                                <Utensils class="size-4" />
                                {meal.guests}
                              </div>
                              <div class="badge badge-outline">
                                <CookingPot class="size-4" />
                                {recipesMatchingSearch.length}
                              </div>
                            </div>

                            <!-- Recettes qui correspondent à la recherche -->
                            {#each recipesMatchingSearch as mealRecipe, recipeIndex ((meal.id || mealIndex) + "-" + mealRecipe.recipeUuid + "-" + recipeIndex)}
                              {const recipe = $derived(
                                recipesDetails.find(
                                  (r) => r.id === mealRecipe.recipeUuid,
                                ),
                              )}
                              <div class="page-break-after mb-8">
                                {#if recipe}
                                  <EventRecipeCard
                                    {recipe}
                                    {meal}
                                    {mealRecipe}
                                    {totalGuests}
                                    eventId={eventId ?? undefined}
                                    canEdit={canEditRecipe(recipe)}
                                    canAdjust={!!canEdit}
                                    {mergedTargetsByRef}
                                    onForkRequest={openForkModal}
                                    onVariantsRequest={openVariantsDrawer}
                                    onAdjustRequest={openMealAdjustDrawer}
                                  />
                                {/if}
                              </div>
                            {/each}
                          {/if}
                        {/each}
                      </div>
                    {/if}
                  {:else}
                    <!-- Mode normal : afficher les repas filtrés par meal/recette -->
                    {#if filteredMeals.length === 0 && urlFilter.mealDate}
                      <div
                        class="border-base-300 bg-base-100 rounded-xl border p-8 text-center"
                      >
                        <p class="text-base-content/60 text-lg">
                          Aucune recette ne correspond aux filtres sélectionnés.
                        </p>
                        <button
                          class="btn btn-primary mt-4"
                          onclick={clearAllFilters}
                        >
                          Réinitialiser les filtres
                        </button>
                      </div>
                    {:else}
                      <div class="space-y-10 print:space-y-0">
                        {#each visibleMeals as meal, mealIndex (meal.id || mealIndex)}
                          {const mealRecipesToDisplay = $derived(
                            urlFilter.recipeUuid
                              ? meal.recipes.filter(
                                  (mr: any) =>
                                    mr.recipeUuid === urlFilter.recipeUuid,
                                )
                              : meal.recipes,
                          )}

                          {#if mealRecipesToDisplay.length > 0}
                            <!-- Date break / Mise de côté header -->
                            <div
                              id="meal-{meal.date || 'undated'}"
                              class="card my-4 flex flex-row flex-wrap items-center justify-center gap-4 p-2 font-black shadow-lg sm:gap-6 sm:px-4 sm:py-2 print:hidden {meal.date
                                ? 'bg-primary text-primary-content'
                                : 'bg-warning/80 text-warning-content'}"
                            >
                              {#if meal.date}
                                <div class="">
                                  {formatDateWdDayMonth(meal.date)}
                                </div>
                                <div>{extractTime(meal.date)}</div>
                              {:else}
                                <div class="flex items-center gap-2">
                                  <span>📌</span>
                                  <span>Mise de côté</span>
                                </div>
                              {/if}
                              <div class="badge badge-outline">
                                <Utensils class="size-4" />
                                {meal.guests}
                              </div>
                              <div class="badge badge-outline">
                                <CookingPot class="size-4" />
                                {mealRecipesToDisplay.length}
                              </div>
                            </div>

                            <!-- Recettes -->
                            {#each mealRecipesToDisplay as mealRecipe, recipeIndex ((meal.id || mealIndex) + "-" + mealRecipe.recipeUuid + "-" + recipeIndex)}
                              {const recipe = $derived(
                                recipesDetails.find(
                                  (r) => r.id === mealRecipe.recipeUuid,
                                ),
                              )}
                              <div class="page-break-after">
                                {#if recipe}
                                  <EventRecipeCard
                                    {recipe}
                                    {meal}
                                    {mealRecipe}
                                    {totalGuests}
                                    eventId={eventId ?? undefined}
                                    canEdit={canEditRecipe(recipe)}
                                    canAdjust={!!canEdit}
                                    {mergedTargetsByRef}
                                    onForkRequest={openForkModal}
                                    onVariantsRequest={openVariantsDrawer}
                                    onAdjustRequest={openMealAdjustDrawer}
                                  />
                                {/if}
                              </div>
                            {/each}
                          {/if}
                        {/each}
                      </div>
                      {#if hasActiveFilter}
                        <button
                          class="btn btn-block btn-dash my-5"
                          onclick={clearAllFilters}
                          aria-label="Afficher toutes les recettes"
                        >
                          <Eye class="h-4 w-4" />
                          Afficher toutes les recettes
                        </button>
                      {/if}
                    {/if}
                  {/if}

                  <!-- Sentinelle pour lazy loading -->
                  {#if paginatedMeals.length < mealsToPaginate.length}
                    <div
                      bind:this={sentinel}
                      class="py-8 text-center print:hidden"
                    >
                      <span class="loading loading-md loading-spinner"></span>
                    </div>
                  {/if}

                  <!-- Message si pas de recettes du tout -->
                  {#if !urlFilter.ingredient && recipesDetails.length === 0 && !loading}
                    <div
                      class="border-base-300 bg-base-100 my-10 rounded-xl border p-8 text-center"
                    >
                      <p class="text-base-content/60 text-lg">
                        Aucune recette n'a encore été ajoutée à cet événement.
                      </p>
                    </div>
                  {/if}
                {/if}
              </PageContent>
            </div>
          </div>
        {/if}
      {/if}
    </div>
  {/snippet}
  {#snippet side()}
    <DocumentsPanel />
  {/snippet}
</ResizableSidePanel>

{#if forkRecipeTarget}
  <ForkReasonModal
    isOpen={forkModalOpen}
    onClose={closeForkModal}
    recipeTitle={forkRecipeTarget.title}
    eventName={currentEvent?.name ?? ""}
    existingFork={forkExisting}
    existingForkHref={forkExistingHref}
    existingVariants={forkVariants}
    sourceOwnedByCurrentUser={forkSourceOwnedByCurrentUser}
    editSourceHref={forkEditSourceHref}
    checkingExisting={forkChecking}
    submitting={forkSubmitting}
    errorMessage={forkError}
    onConfirm={handleForkIntent}
  />
{/if}

<!-- Variantes : comparaison des versions sans quitter l'event -->
<Drawer bind:open={variantsDrawerOpen} direction="right">
  <DrawerOverlay class="fixed inset-0 z-1050 bg-black/40 backdrop-blur-sm" />
  <DrawerContent
    class="bg-base-100 fixed top-0 right-0 bottom-0 z-1060 flex h-full w-[90vw] max-w-lg flex-row shadow-xl"
  >
    <DrawerHandle class="mx-1 my-auto items-center bg-black/20 px-1" />

    <div
      class="min-h-0 flex-1 overflow-y-auto px-2 pt-16 pb-24"
      style="touch-action: pan-y;"
      role="presentation"
      onpointerdown={(e) => e.stopPropagation()}
      ontouchstart={(e) => e.stopPropagation()}
    >
      <button
        class="btn btn-circle absolute top-5 right-3 z-10"
        onclick={closeVariantsDrawer}
        aria-label="Fermer"
      >
        <X class="h-5 w-5" />
      </button>

      {#if variantsRecipeId}
        {#key variantsRecipeId}
          <RecipeVariants recipeId={variantsRecipeId} />
        {/key}
      {/if}
    </div>
  </DrawerContent>
</Drawer>

<!-- Ajustements des ingrédients d'une recette du repas -->
<Drawer
  bind:open={adjustDrawerOpen}
  direction="right"
  onOpenChange={(open) => {
    if (open) return;
    // Fermeture lib (overlay/Échap) : même garde que les boutons du
    // drawer — refus = le drawer se rouvre.
    if (!confirmDiscardAdjustments(adjustDirty)) {
      adjustDrawerOpen = true;
      return;
    }
    adjustDirty = false;
  }}
>
  <DrawerOverlay class="fixed inset-0 z-1050 bg-black/40 backdrop-blur-sm" />
  <DrawerContent
    class="bg-base-100 fixed top-0 right-0 bottom-0 z-1060 flex h-full w-[90vw] max-w-lg flex-row overflow-hidden shadow-xl"
  >
    <DrawerHandle class="mx-1 my-auto items-center bg-black/20 px-1" />

    <!-- min-w-0 : sans lui, l'item flex impose son min-content et déborde
         horizontalement du drawer. pt-16 : dégage la HeaderNav du site. -->
    <div
      class="flex min-h-0 min-w-0 flex-1 flex-col px-2 pt-16"
      style="touch-action: pan-y;"
      role="presentation"
      onpointerdown={(e) => e.stopPropagation()}
      ontouchstart={(e) => e.stopPropagation()}
    >
      {#if adjustTarget}
        {#key adjustCycle}
          <MealIngredientAdjustDrawer
            recipe={adjustTarget.recipe}
            meal={adjustTarget.meal}
            mealRecipe={adjustTarget.mealRecipe}
            onSaveAdjustments={handleSaveMealAdjustments}
            onClose={closeMealAdjustDrawer}
            onDirtyChange={(dirty) => (adjustDirty = dirty)}
          />
        {/key}
      {/if}
    </div>
  </DrawerContent>
</Drawer>

<!-- Garde de navigation : quitter la page avec un brouillon d'ajustements
     modifié et non enregistré demande confirmation native. -->
<UnsavedChangesGuard
  routeKey={`event-recipes-${eventId ?? "sans-event"}`}
  shouldProtect={() => adjustDrawerOpen && adjustDirty}
  message="Vous avez des ajustements non enregistrés. Voulez-vous quitter sans enregistrer ?"
/>
