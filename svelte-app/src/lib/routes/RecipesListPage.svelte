<script lang="ts">
  import { onMount } from "svelte";
  import type { RecipeIndexEntry } from "$lib/types/recipes.types";
  import type { RecipeListFilters } from "$lib/types/recipe-filters";
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import RecipeFilters from "$lib/components/recipes/RecipeFilters.svelte";
  import ActiveFiltersDisplay from "$lib/components/recipes/ActiveFiltersDisplay.svelte";
  import RecipeCard from "$lib/components/recipes/RecipeCard.svelte";
  import ListActionBar from "$lib/components/ui/ListActionBar.svelte";
  import ActiveFiltersIndicator from "$lib/components/ui/ActiveFiltersIndicator.svelte";
  import type { ActiveFilter } from "$lib/components/ui/ActiveFilterChips.svelte";
  import type {
    SortDirection,
    SortOption,
  } from "$lib/components/ui/SortMenu.svelte";
  import LeftPanel from "$lib/components/ui/LeftPanel.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import RetryNotice from "$lib/components/ui/RetryNotice.svelte";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import { recipeStatsStore } from "$lib/stores/RecipeStatsStore.svelte";
  import { favoritesStore } from "$lib/stores/FavoritesStore.svelte";
  import { filterRecipesForViewer, getTypeLabel } from "$lib/utils/recipeUtils";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { Bookmark, PlusIcon } from "@lucide/svelte";
  import { navigate, p, route, searchParams } from "$lib/router";
  import { globalState } from "../stores/GlobalState.svelte";
  import { fade } from "svelte/transition";
  import { flip } from "svelte/animate";
  import fuzzysort from "fuzzysort";

  // État des filtres — le scope est initialisé depuis la route pour que la
  // première dérive des filtres voie le bon périmètre (l'effet de sync ne
  // corrige que les navigations suivantes).
  const initialScope: RecipeListFilters["scope"] =
    route.pathname === "/recipe/my/draft"
      ? "drafts"
      : route.pathname === "/recipe/my"
        ? "mine"
        : "all";
  let searchQuery = $state(String(searchParams.get("q") ?? ""));
  let filters = $state<RecipeListFilters>({
    categories: [],
    regimes: [],
    temperature: "",
    cuisson: "",
    saison: "",
    testedStatus: "all",
    ingredients: [],
    typeR: String(searchParams.get("type") ?? ""),
    scope: initialScope,
    // Un visiteur n'a pas de favoris : ignorer le paramètre plutôt que
    // d'afficher une liste vide trompeuse (contrat UI).
    favorites:
      globalState.isAuthenticated && searchParams.get("favorites") === "1",
  });

  // Pagination
  let pageSize = $state(20);
  let currentPage = $state(1);
  let sentinel = $state<HTMLElement | undefined>();

  // Tri — le sens par défaut suit la grammaire du prototype : asc pour le
  // texte, desc pour les dates.
  type RecipeSortField = "title" | "created" | "updated";
  let sortBy = $state<RecipeSortField>("title");
  let sortOrder = $state<SortDirection>("asc");

  const sortOptions: SortOption[] = [
    { id: "title", label: "Titre" },
    { id: "updated", label: "Modifié" },
    { id: "created", label: "Créé" },
  ];

  const scopeLinks: {
    id: RecipeListFilters["scope"];
    label: string;
    href: "/recipe" | "/recipe/my" | "/recipe/my/draft";
  }[] = [
    { id: "all", label: "Tout", href: "/recipe" },
    { id: "mine", label: "Mes recettes", href: "/recipe/my" },
    { id: "drafts", label: "Mes brouillons", href: "/recipe/my/draft" },
  ];

  // Récupérer toutes les recettes depuis le store
  const allRecipes = $derived.by(() => {
    // Retourner un tableau vide si le store n'est pas initialisé
    if (!recipesStore.isInitialized) {
      return [];
    }
    return recipesStore.getAllRecipes();
  });

  // Visibilité de base : un visiteur ne voit pas les brouillons (accès direct
  // par URL inchangé) — la liste filtrée et les facettes partent de cette liste
  const visibleRecipes = $derived(
    filterRecipesForViewer(allRecipes, globalState.isAuthenticated),
  );

  // Extraire les valeurs uniques pour les filtres
  const availableCategories = $derived.by(() => {
    const cats = new Set<string>();
    visibleRecipes.forEach((r) => r.categories?.forEach((c) => cats.add(c)));
    return Array.from(cats).sort();
  });

  const availableRegimes = [
    "vegan",
    "vegetarien",
    "sans-gluten",
    "sans-lactose",
  ];

  const availableIngredients = $derived.by(() => {
    return recipeDataStore.isInitialized ? recipeDataStore.ingredientNames : [];
  });

  // Logique de filtrage
  const filteredRecipes = $derived.by(() => {
    // Favori et scope restent actifs en recherche fuzzy comme hors recherche :
    // une seule définition pour les deux branches (spec D2, D6).
    const favoriteAndScopeMatch = (recipe: (typeof visibleRecipes)[number]) => {
      if (filters.favorites && !favoritesStore.has(recipe.id)) return false;
      if (filters.scope === "mine" && recipe.createdBy !== globalState.userId)
        return false;
      if (
        filters.scope === "drafts" &&
        (recipe.createdBy !== globalState.userId || recipe.draft !== true)
      )
        return false;
      return true;
    };

    // Si recherche active (>= 2 chars), ignorer les filtres sauf typeR
    if (searchQuery.length >= 2) {
      const query = searchQuery.trim();

      // Recherche fuzzy multi-champ en un seul passage
      const results = fuzzysort.go(query, visibleRecipes, {
        keys: ["title", "versionLabel", "auteur", "region"],
        threshold: 0.3,
        limit: 0, // recherche exhaustive : pas de plafond de résultats
      });

      const matchingIds = new Set(results.map((r) => r.obj.id));

      return visibleRecipes.filter((recipe) => {
        if (!matchingIds.has(recipe.id)) return false;
        if (filters.typeR && recipe.typeR !== filters.typeR) return false;
        return favoriteAndScopeMatch(recipe);
      });
    }

    // Sinon, appliquer les filtres
    return visibleRecipes.filter((recipe) => {
      // Catégories (OU logique)
      const categoryMatch =
        !filters.categories.length ||
        filters.categories.some((c) => recipe.categories?.includes(c));

      // Régimes (OU logique)
      const regimeMatch =
        !filters.regimes.length ||
        filters.regimes.some((r) => recipe.regime?.includes(r));

      // Température
      const temperatureMatch =
        !filters.temperature ||
        recipe.serveHot === (filters.temperature === "Chaud");

      // Cuisson
      const cuissonMatch =
        !filters.cuisson ||
        (filters.cuisson === "Oui"
          ? recipe.cuisson === true
          : recipe.cuisson === false);

      // Saison
      const saisonMatch =
        !filters.saison || recipe.saison?.includes(filters.saison);

      // Testé
      const testedMatch =
        filters.testedStatus === "all" ||
        (filters.testedStatus === "tested" && recipe.check) ||
        (filters.testedStatus === "untested" && !recipe.check);

      // Ingrédients (ET logique - tous les ingrédients sélectionnés doivent être présents)
      const ingredientMatch =
        !filters.ingredients.length ||
        filters.ingredients.every((ing) => recipe.ingredients?.includes(ing));

      // Type de recette
      const typeRMatch = !filters.typeR || recipe.typeR === filters.typeR;

      return (
        categoryMatch &&
        regimeMatch &&
        temperatureMatch &&
        cuissonMatch &&
        saisonMatch &&
        testedMatch &&
        ingredientMatch &&
        typeRMatch &&
        favoriteAndScopeMatch(recipe)
      );
    });
  });

  // Tri des recettes filtrées
  const sortedRecipes = $derived.by(() => {
    const recipes = [...filteredRecipes];
    return recipes.sort((a, b) => {
      if (sortBy === "title") {
        return sortOrder === "asc"
          ? a.title.localeCompare(b.title, "fr")
          : b.title.localeCompare(a.title, "fr");
      } else if (sortBy === "created") {
        const diff =
          new Date(b.created || 0).getTime() -
          new Date(a.created || 0).getTime();
        return sortOrder === "asc" ? -diff : diff;
      } else {
        const diff =
          new Date(b.updated || 0).getTime() -
          new Date(a.updated || 0).getTime();
        return sortOrder === "asc" ? -diff : diff;
      }
    });
  });

  // Pagination
  const paginatedRecipes = $derived(
    sortedRecipes.slice(0, currentPage * pageSize),
  );

  // Désactiver les filtres si recherche active
  const filtersDisabled = $derived(searchQuery.length >= 2);

  function updateSearchQuery(value: string) {
    searchQuery = value;
    if (value) searchParams.set("q", value);
    else searchParams.delete("q");
  }

  function resetFilters() {
    filters = {
      categories: [],
      regimes: [],
      temperature: "",
      cuisson: "",
      saison: "",
      testedStatus: "all",
      ingredients: [],
      typeR: "",
      scope: filters.scope, // Garder le scope actuel lors du reset des filtres techniques
      favorites: false,
    };
    searchParams.delete("type");
    searchParams.delete("favorites");
  }

  // Helper pour mettre à jour typeR + sync URL
  function setTypeR(value: string) {
    filters.typeR = value;
    if (value) searchParams.set("type", value);
    else searchParams.delete("type");
  }

  function setFavorites(value: boolean) {
    filters.favorites = value;
    if (value) searchParams.set("favorites", "1");
    else searchParams.delete("favorites");
  }

  // La rangée de tabs est un choix unique à 5 options : « Favoris » vit dans
  // favorites (?favorites=1), les quatre autres dans typeR (?type=). La
  // couche de filtrage reste orthogonale — l'exclusivité n'est qu'une
  // convention d'UI (une URL peut encore combiner les deux).
  type RecipeTab = "toutes" | "entree" | "plat" | "dessert" | "favoris";

  // Une URL combinant les deux champs affiche Favoris (priorité d'affichage).
  const activeTab = $derived<RecipeTab>(
    filters.favorites ? "favoris" : (filters.typeR as RecipeTab) || "toutes",
  );

  function selectTab(tab: RecipeTab) {
    if (tab === "favoris") {
      setTypeR("");
      setFavorites(true);
    } else {
      setFavorites(false);
      setTypeR(tab === "toutes" ? "" : tab);
    }
  }

  // Filtres actifs supprimables de la barre : chaque chip porte un identifiant
  // `<facet>:<valeur>` que `removeActiveFilter` sait rejouer sur l'état.
  const activeFilters = $derived.by<ActiveFilter[]>(() => {
    const chips: ActiveFilter[] = [];
    filters.categories.forEach((value) =>
      chips.push({
        id: `category:${value}`,
        facet: "category",
        value,
        label: value,
      }),
    );
    filters.regimes.forEach((value) =>
      chips.push({
        id: `regime:${value}`,
        facet: "regime",
        value,
        label: value,
      }),
    );
    filters.ingredients.forEach((value) =>
      chips.push({
        id: `ingredient:${value}`,
        facet: "ingredient",
        value,
        label: value,
      }),
    );
    if (filters.temperature) {
      chips.push({
        id: `temperature:${filters.temperature}`,
        facet: "temperature",
        value: filters.temperature,
        label:
          filters.temperature === "Chaud" ? "Servir Chaud" : "Servir Froid",
      });
    }
    if (filters.cuisson) {
      chips.push({
        id: `cuisson:${filters.cuisson}`,
        facet: "cuisson",
        value: filters.cuisson,
        label: filters.cuisson === "Oui" ? "Avec Cuisson" : "Sans Cuisson",
      });
    }
    if (filters.saison) {
      chips.push({
        id: `saison:${filters.saison}`,
        facet: "saison",
        value: filters.saison,
        label: filters.saison,
      });
    }
    if (filters.testedStatus !== "all") {
      chips.push({
        id: `status:${filters.testedStatus}`,
        facet: "status",
        value: filters.testedStatus,
        label: filters.testedStatus === "tested" ? "Testées" : "À tester",
      });
    }
    if (filters.typeR) {
      chips.push({
        id: `typeR:${filters.typeR}`,
        facet: "typeR",
        value: filters.typeR,
        label: getTypeLabel(filters.typeR).toLocaleLowerCase("fr"),
      });
    }
    if (filters.favorites) {
      chips.push({
        id: "favorites:1",
        facet: "favorites",
        value: "1",
        label: "Mes favoris",
      });
    }
    return chips;
  });

  // Décision produit post-prototype : la recherche à partir de 2 caractères
  // masque les chips sans toucher à l'état des filtres ; ils réapparaissent
  // tels quels quand la recherche repasse sous le seuil.
  const visibleFilters = $derived(filtersDisabled ? [] : activeFilters);

  function removeActiveFilter(id: string) {
    const separator = id.indexOf(":");
    const facet = id.slice(0, separator);
    const value = id.slice(separator + 1);
    switch (facet) {
      case "category":
        filters.categories = filters.categories.filter(
          (item) => item !== value,
        );
        break;
      case "regime":
        filters.regimes = filters.regimes.filter((item) => item !== value);
        break;
      case "ingredient":
        filters.ingredients = filters.ingredients.filter(
          (item) => item !== value,
        );
        break;
      case "temperature":
        filters.temperature = "";
        break;
      case "cuisson":
        filters.cuisson = "";
        break;
      case "saison":
        filters.saison = "";
        break;
      case "status":
        filters.testedStatus = "all";
        break;
      case "typeR":
        setTypeR("");
        break;
      case "favorites":
        setFavorites(false);
        break;
    }
  }

  function setSortField(field: string) {
    sortBy = field as RecipeSortField;
    sortOrder = field === "created" || field === "updated" ? "desc" : "asc";
  }

  function toggleSortDirection() {
    sortOrder = sortOrder === "asc" ? "desc" : "asc";
  }

  // Lazy loading avec Intersection Observer
  $effect(() => {
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0].isIntersecting &&
          paginatedRecipes.length < filteredRecipes.length
        ) {
          currentPage++;
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  // Reset pagination quand les filtres changent
  $effect(() => {
    // Dépendances : filteredRecipes, sortBy, sortOrder
    filteredRecipes;
    sortBy;
    sortOrder;
    currentPage = 1;
  });

  // Synchronisation du scope avec la route
  $effect(() => {
    const path = route.pathname;
    if (path === "/recipe/my/draft") {
      filters.scope = "drafts";
    } else if (path === "/recipe/my") {
      filters.scope = "mine";
    } else {
      filters.scope = "all";
    }
  });

  // Un favori n'existe que pour une identité avec compte : si l'identité
  // disparaît, le filtre et son paramètre URL tombent avec elle.
  $effect(() => {
    if (!globalState.isAuthenticated && filters.favorites) {
      setFavorites(false);
    }
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      title:
        filters.scope === "mine"
          ? "Mes recettes"
          : filters.scope === "drafts"
            ? "Mes brouillons"
            : "Recettes",
      // Une page ne pose des actions que si le snippet en rend au moins une
      // visible : la barre basse les afficherait sinon vide.
      actions: globalState.isAuthenticated ? navActions : undefined,
      // Barre mobile : [Filtres] [Recherche] [Créer une recette]. Le
      // déclencheur de filtres vient de `LeftPanel` ; le magnifier et la
      // ligne révélée lisent le même état `searchQuery` que la barre du
      // contenu (une seule source). La création reste libellée : le primaire
      // prend la place restante à droite, la barre garde sa pleine largeur.
      dockSearch: {
        placeholder: "Rechercher une recette…",
        ariaLabel: "Rechercher une recette",
        value: () => searchQuery,
        onInput: updateSearchQuery,
      },
    });
  });

  onMount(() => {
    // Note: recipesStore est déjà initialisé via App.svelte (loadCache + syncInitial)

    // Favoris : convergence par osmose (boot/login/TTL), sans temps réel.
    // Le refus d'auth est porté par la modale ; le rejet du refresh est
    // absorbé ici pour ne pas produire une promesse non gérée au montage.
    if (globalState.isAuthenticated) {
      favoritesStore.ensureFresh().catch((err) => {
        console.error(
          "[RecipesListPage] Rafraîchissement des favoris échoué:",
          err,
        );
      });
    }

    // Les badges de note des cartes : une passe pour toute la page, partagée
    // avec la fiche et les navigations suivantes (TTL du store).
    void recipeStatsStore.ensureLoaded();

    // recipeDataStore est initialisé à la demande (pas global)
    if (!recipeDataStore.isInitialized) {
      recipeDataStore.initialize();
    }

    // Navigation back/forward : le routeur est path-based, `popstate` est le
    // signal correct (`hashchange` ne se déclenche pas sur ces URLs).
    const handleNavigation = () => {
      const urlQ = String(searchParams.get("q") ?? "");
      const urlType = String(searchParams.get("type") ?? "");
      const urlFavorites =
        globalState.isAuthenticated && searchParams.get("favorites") === "1";
      if (searchQuery !== urlQ) searchQuery = urlQ;
      if (filters.typeR !== urlType) filters.typeR = urlType;
      if (filters.favorites !== urlFavorites) filters.favorites = urlFavorites;
    };
    window.addEventListener("popstate", handleNavigation);
    return () => window.removeEventListener("popstate", handleNavigation);
  });
</script>

{#snippet navActions()}
  {#if globalState.isAuthenticated}
    <a class="btn btn-primary btn-sm" href={p("/recipe/new")}>
      <PlusIcon size={18} />
      <span>Créer une recette</span>
    </a>
  {/if}
{/snippet}

{#snippet recipeScope(compact: boolean)}
  {#if globalState.isAuthenticated}
    <div class={compact ? "ms-auto w-full" : "ms-auto"}>
      <nav aria-label="Portée des recettes" class={compact ? "w-full" : ""}>
        <div class="join w-full">
          {#each scopeLinks as option (option.id)}
            <a
              class="btn join-item {compact
                ? ''
                : 'btn-sm'} flex-1 whitespace-nowrap {compact
                ? 'px-2'
                : 'px-3'} {filters.scope === option.id
                ? 'btn-secondary'
                : 'btn-secondary btn-outline'}"
              href={p(option.href)}
              aria-current={filters.scope === option.id ? "page" : undefined}
            >
              {option.label}
            </a>
          {/each}
        </div>
      </nav>
    </div>
  {/if}
{/snippet}

<ActiveFiltersIndicator
  filters={visibleFilters.map((filter) => filter.label)}
  onReset={resetFilters}
/>

<!-- Filtres - Sidebar Desktop / Drawer Mobile -->
<div class="flex">
  <div class="shrink-0 print:hidden">
    <LeftPanel sticky={true}>
      <RecipeFilters
        bind:filters
        disabled={filtersDisabled}
        {availableCategories}
        {availableRegimes}
        {availableIngredients}
        onReset={resetFilters}
      />
    </LeftPanel>
  </div>

  <!-- Contenu principal -->
  <div class="relative z-0 min-w-0 flex-1" in:fade>
    <PageContent class="h-full">
      <!-- header -->
      <div class="mb-10 space-y-6">
        <!-- Tabs : choix unique — type de plat, ou la vue « Favoris » (compte) -->
        <div class="tabs tabs-border sm:tabs-lg mb-6 flex-wrap font-bold">
          <button
            class="tab {activeTab === 'toutes' ? 'tab-active' : ''}"
            onclick={() => selectTab("toutes")}
          >
            Toutes
          </button>
          <button
            class="tab {activeTab === 'entree' ? 'tab-active' : ''}"
            onclick={() => selectTab("entree")}
          >
            Entrées
          </button>
          <button
            class="tab {activeTab === 'plat' ? 'tab-active' : ''}"
            onclick={() => selectTab("plat")}
          >
            Plats
          </button>
          <button
            class="tab {activeTab === 'dessert' ? 'tab-active' : ''}"
            onclick={() => selectTab("dessert")}
          >
            Desserts
          </button>
          {#if globalState.isAuthenticated}
            <button
              class="tab gap-1 {activeTab === 'favoris' ? 'tab-active' : ''}"
              onclick={() => selectTab("favoris")}
            >
              <Bookmark class="size-4" aria-hidden="true" />
              Favoris
            </button>
          {/if}
        </div>

        <!-- Barre d'actions : recherche, tri, portée et filtres actifs -->
        <ListActionBar
          search={searchQuery}
          onSearch={updateSearchQuery}
          searchPlaceholder="Rechercher une recette…"
          searchAriaLabel="Rechercher une recette"
          sortField={sortBy}
          direction={sortOrder}
          {sortOptions}
          onSortField={setSortField}
          onDirection={toggleSortDirection}
          activeFilters={visibleFilters}
          onRemoveFilter={removeActiveFilter}
          onResetFilters={resetFilters}
          contextAction={recipeScope}
        />

        <!-- Compteur : hors de la barre, comme dans le prototype -->
        <ActiveFiltersDisplay
          {searchQuery}
          {filters}
          resultCount={filteredRecipes.length}
        />
      </div>

      <!-- Liste des recettes -->
      {#if recipesStore.count === 0 && recipesStore.syncFailed === null}
        <!-- Première passe pas encore tranchée : pas de « vide » affirmé. -->
        <div class="my-8 space-y-10">
          {#each Array(5) as _, i (i)}
            <div class="skeleton h-40 w-full rounded-lg"></div>
          {/each}
        </div>
      {:else if recipesStore.count === 0 && recipesStore.syncFailed === true}
        <RetryNotice
          message="Impossible de charger les recettes."
          retrying={recipesStore.loading}
          onRetry={() => recipesStore.retry()}
        />
      {:else if recipesStore.loading && paginatedRecipes.length === 0}
        <!-- Chargement en cours (après initialisation) -->
        <div class="flex justify-center py-12">
          <div class="text-center">
            <div class="loading loading-lg loading-spinner text-primary"></div>
            <p class="text-base-content/60 mt-4 text-sm">
              Chargement des recettes...
            </p>
          </div>
        </div>
      {:else}
        <!-- Contenu normal -->
        <div class="my-8 space-y-10">
          {#each paginatedRecipes as recipe (recipe.id)}
            <div transition:fade={{ duration: 300 }}>
              <RecipeCard
                {recipe}
                highlightedIngredients={filters.ingredients}
              />
            </div>
          {/each}
        </div>

        <!-- Sentinelle pour lazy loading -->
        {#if paginatedRecipes.length < filteredRecipes.length}
          <div bind:this={sentinel} class="py-8 text-center">
            <span class="loading loading-md loading-spinner"></span>
          </div>
        {/if}

        <!-- Message si aucun résultat -->
        {#if filteredRecipes.length === 0 && recipesStore.isInitialized}
          <div class="py-12 text-center">
            <p class="text-base-content/60 text-lg">
              Aucune recette ne correspond aux critères...
            </p>
          </div>
        {/if}
      {/if}
    </PageContent>
  </div>
</div>
