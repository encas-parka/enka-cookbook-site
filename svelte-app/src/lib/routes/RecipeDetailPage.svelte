<script lang="ts">
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import type { RecipeForDisplay } from "$lib/types/recipes.types";
  import RecipeRegimeBadges from "$lib/components/recipes/RecipeRegimeBadges.svelte";
  import { Printer, Users } from "@lucide/svelte";
  import RecipeIngredientsList from "$lib/components/recipes/RecipeIngredientsList.svelte";
  import RecipePreparation from "$lib/components/recipes/RecipePreparation.svelte";
  import RecipeAlerts from "$lib/components/recipes/RecipeAlerts.svelte";
  import RecipeAlternatives from "$lib/components/recipes/RecipeAlternatives.svelte";
  import RecipeSectionNav from "$lib/components/recipes/RecipeSectionNav.svelte";
  import RecipeVariants from "$lib/components/recipes/RecipeVariants.svelte";
  import {
    ChefHat,
    PencilIcon,
    Copy,
    CalendarDays,
    Share2,
    FileText,
    ChevronDown,
  } from "@lucide/svelte";
  import { navigate, navigateTo, route } from "$lib/router";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { globalState } from "../stores/GlobalState.svelte";
  import { getTypeDisplay } from "$lib/utils/recipeUtils";
  import RecipeMetadata from "$lib/components/recipes/RecipeMetadata.svelte";
  import { fade } from "svelte/transition";
  import { tick } from "svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import RecipeReviewsSection from "$lib/components/reviews/RecipeReviewsSection.svelte";
  import RecipeSharingSummary from "$lib/components/recipeEdit/RecipeSharingSummary.svelte";
  import RecipeHistorySection from "$lib/components/recipes/RecipeHistorySection.svelte";
  import RecipeVersionPanel from "$lib/components/recipes/RecipeVersionPanel.svelte";
  import ResizableSidePanel from "$lib/components/ui/ResizableSidePanel.svelte";
  import type { RecipeRevisionView } from "$lib/stores/RecipeRevisionsStore.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import PageContent from "$lib/components/ui/PageContent.svelte";
  import ExportMenu from "$lib/components/ui/ExportMenu.svelte";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import PrintButton from "$lib/components/ui/PrintButton.svelte";
  import ActionMenu from "$lib/components/ui/ActionMenu.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { shareLink, shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import { exportRecipeToMarkdown } from "$lib/utils/recipe-markdown-export";
  import { canEditRecipe } from "$lib/recipes/recipe-event-sharing";
  import {
    eventRecipesHref,
    readEventContextId,
    recipeDuplicateHref,
    recipeEditHref,
    recipeEditSharingHref,
    recipeHref,
  } from "$lib/recipes/recipe-links";
  import { ANCHOR_SCROLL_MARGIN_PX } from "$lib/recipes/recipe-anchors";
  import { formatDateRange } from "$lib/utils/date-helpers";
  import FavoriteToggle from "$lib/components/recipes/FavoriteToggle.svelte";
  import EstimateBanner from "$lib/components/recipes/EstimateBanner.svelte";
  import RecipeEstimatesSection from "$lib/components/recipes/RecipeEstimatesSection.svelte";
  import { recipeMaterielDisplayItems } from "$lib/utils/recipe-materiel";
  import { RecipeEstimatesStore } from "$lib/recipes/recipe-estimates-store.svelte";

  // ✅ sv-router : les params sont accessibles via route.params
  let recipeId = $derived(route.params.uuid);

  // Contexte event : la fiche ouverte depuis un event garde ses repères.
  const eventContextId = $derived(readEventContextId());
  const eventContext = $derived(
    eventContextId ? eventsStore.getEventById(eventContextId) : null,
  );
  const backLabel = $derived(
    eventContext ? "Retour à l'événement" : "Retour aux recettes",
  );

  // État local
  let loading = $state(true);
  let error = $state<string | null>(null);
  let recipeDetails = $state<RecipeForDisplay | null>(null);
  const materielItems = $derived(
    recipeMaterielDisplayItems(recipeDetails?.materiel),
  );
  let currentServings = $state(4); // Valeur par défaut
  /** Variantes affichées, remontées par RecipeVariants : entrée du rail. */
  let variantCount = $state(0);
  /** Version historique ouverte dans le panneau de comparaison. */
  let selectedRevision = $state<RecipeRevisionView | null>(null);
  /**
   * Estimations nutrition/coût : instance par recette. sv-router réutilise la
   * page entre deux uuid du même motif, on recrée donc le store au changement
   * de recette pour ne pas transporter le choix bio ni les chiffres précédents.
   */
  let estimatesStore = $state(new RecipeEstimatesStore());
  let estimatesRecipeId: string | null = null;
  /** Jeton de chargement : la réponse tardive d'une recette quittée est ignorée. */
  let loadSeq = 0;

  // Réagir aux changements d'UUID
  $effect(() => {
    if (recipeId) {
      loadRecipe(recipeId);
    } else {
      error = "UUID de recette manquant";
      loading = false;
    }
  });

  // Extraire les allergènes des ingrédients
  const allergens = $derived.by(() => {
    if (!recipeDetails?.ingredients) return [];
    const uniqueAllergens = new Set<string>();
    recipeDetails.ingredients.forEach((ing) => {
      if (ing.allergens && Array.isArray(ing.allergens)) {
        ing.allergens.forEach((a) => uniqueAllergens.add(a));
      }
    });
    return Array.from(uniqueAllergens).sort();
  });

  // Charger la recette
  async function loadRecipe(uuid: string) {
    const seq = ++loadSeq;
    loading = true;
    error = null;

    try {
      // Charger les détails (source unique de vérité)
      const details = await recipesStore.getRecipeByUuid(uuid);
      if (seq !== loadSeq) return;
      if (!details) {
        error = "Impossible de charger les détails de la recette";
        return;
      }
      recipeDetails = details;

      // Estimations : chargement piloté par le handler, jamais par un $effect
      // qui lit les ingrédients (piège de boucle documenté).
      if (estimatesRecipeId !== uuid) {
        estimatesStore = new RecipeEstimatesStore();
        estimatesRecipeId = uuid;
      }
      void estimatesStore.load(details.ingredients, details.plate ?? 1);

      // Initialiser le nombre de couverts (plate nullable → 1 par défaut)
      currentServings = details.plate ?? 1;
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("Erreur lors du chargement de la recette:", err);
      error = err instanceof Error ? err.message : "Erreur lors du chargement";
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  // Gérer le changement de servings
  function handleServingsChange(servings: number) {
    currentServings = servings;
  }

  // Gérer l'input des servings
  function handleServingsInput(event: Event) {
    const target = event.target as HTMLInputElement;
    const value = parseInt(target.value);
    if (!isNaN(value) && value > 0) {
      currentServings = value;
    }
  }

  // Créer un index Map pour RecipeAlternatives avec les noms
  const recipesIndexMap = $derived.by(() => {
    const map = new Map();
    recipesStore.recipesIndex.forEach((recipe) => {
      map.set(recipe.id, { n: recipe.title });
    });
    return map;
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  const canEdit = $derived(canEditRecipe(recipeDetails));

  // Liens de la gouvernance : la fiche garde le contexte event d'origine.
  const editSharingHref = $derived(
    recipeDetails
      ? recipeEditSharingHref(recipeDetails.id, eventContextId)
      : "",
  );
  const duplicateHref = $derived(
    recipeDetails ? recipeDuplicateHref(recipeDetails.id, eventContextId) : "",
  );

  /** Export Markdown de la fiche : `shareOrDownload` porte le toast d'issue. */
  async function handleExportRecipe(): Promise<void> {
    if (!recipeDetails) return;
    const filename = `${toSlug(recipeDetails.title) || "recette"}.md`;
    await shareOrDownload(exportRecipeToMarkdown(recipeDetails), filename);
  }

  /**
   * Partage du lien neutre `/recipe/<id>`, sans `?event=` : la recette reste
   * consultable hors du contexte événement d'origine.
   */
  async function handleShareRecipe(): Promise<void> {
    if (!recipeDetails) return;
    await shareLink(recipeHref(recipeDetails.id), {
      title: recipeDetails.title,
      text: `Recette « ${recipeDetails.title} »`,
    });
  }

  const markdownExportEntry: ExportEntry = {
    id: "markdown",
    label: "Exporter en Markdown",
    icon: FileText,
    onSelect: handleExportRecipe,
  };

  const exportEntries: ExportEntry[] = [markdownExportEntry];

  $effect(() => {
    navBarStore.setConfig({
      title: recipeDetails?.title || "Recette",
      // Le snippet ne rend rien sans compte ni fiche : la barre basse serait
      // vide. Les actions ne sont donc posées que si elles sont visibles.
      actions:
        globalState.isAuthenticated && recipeDetails ? navActions : undefined,
      dockActions:
        globalState.isAuthenticated && recipeDetails ? dockActions : undefined,
    });
  });

  function goBack(): void {
    if (eventContext) {
      navigateTo(eventRecipesHref(eventContext.id));
      return;
    }
    navigate("/recipe");
  }

  /** Rafraîchit la fiche sans repasser la page en chargement (revert). */
  async function refreshRecipe(): Promise<void> {
    if (!recipeId) return;
    const seq = loadSeq;
    try {
      const details = await recipesStore.getRecipeByUuid(recipeId);
      if (seq !== loadSeq) return;
      if (details) {
        recipeDetails = details;
        void estimatesStore.load(details.ingredients, details.plate ?? 1);
      }
    } catch (error) {
      if (seq !== loadSeq) return;
      reportReadError(error, { context: "RecipeDetailPage.refresh" });
    }
  }

  /** Après un revert : la fiche se rafraîchit et le panneau se referme. */
  function handleReverted(): void {
    selectedRevision = null;
    void refreshRecipe();
  }

  /**
   * Ouvre la comparaison. En desktop, la fenêtre revient au sommet de la
   * fiche : la liste d'historique vit en fin de page, et les deux colonnes
   * doivent démarrer au même niveau. En mobile, le panneau remplace le
   * contenu et le document se replie de lui-même.
   */
  async function openComparison(revision: RecipeRevisionView): Promise<void> {
    selectedRevision = revision;
    const isDesktop =
      window.matchMedia?.("(min-width: 64rem)")?.matches ?? false;
    if (!isDesktop) return;

    await tick();
    const top = document.getElementById("recipe-top");
    if (!top) return;
    const reduceMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    top.scrollIntoView?.({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  }

  /** Réessai du fetch après une erreur sans cache (bouton de la section). */
  function retryEstimates(): void {
    if (!recipeDetails) return;
    void estimatesStore.load(
      recipeDetails.ingredients,
      recipeDetails.plate ?? 1,
    );
  }

  // Récupérer l'affichage avec la priorité : catégorie > type
  const typeDisplay = $derived.by(() =>
    recipeDetails
      ? getTypeDisplay(
          recipeDetails.typeR,
          recipeDetails.categories || undefined,
        )
      : { label: "", iconId: "no-cat" },
  );
</script>

{#snippet editTrigger()}
  <PencilIcon size={18} />
  <span>Modifier</span>
  <ChevronDown size={16} aria-hidden="true" />
{/snippet}

{#snippet editDockTrigger()}
  <PencilIcon size={18} aria-hidden="true" />
{/snippet}

<!--
  Entrées du menu « Modifier », communes au header et à la barre : la même
  garde `canEditRecipe` décide de l'édition ; sans droit, le hint explique et
  la version alternative reste offerte.
-->
{#snippet editMenu(close)}
  {#if canEdit}
    <li>
      <button
        type="button"
        onclick={() => {
          close();
          navigateTo(recipeEditHref(recipeDetails!.id, eventContextId));
        }}
      >
        <PencilIcon size={18} />
        Éditer la recette
      </button>
    </li>
  {:else}
    <li class="menu-title text-xs leading-snug whitespace-normal">
      Vous n'avez pas les droits d'édition de cette recette.
    </li>
  {/if}
  <li>
    <button
      type="button"
      onclick={() => {
        close();
        navigateTo(recipeDuplicateHref(recipeDetails!.id, eventContextId));
      }}
    >
      <Copy size={18} />
      Créer une version alternative
    </button>
  </li>
{/snippet}

{#snippet navActions()}
  {#if globalState.isAuthenticated && recipeDetails}
    <!-- Export et impression en cercles icône-seule (`aria-label` +
         tooltip bas) : « Modifier » reste le seul accent plein du header. -->
    <div class="flex items-center gap-2">
      <ExportButton
        entry={markdownExportEntry}
        iconOnly
        ariaLabel="Exporter la recette en Markdown"
      />
      <PrintButton label="Imprimer la recette" onclick={() => window.print()} />
      <!-- Menu unique des actions d'écriture : édition et version alternative. -->
      <ActionMenu
        triggerClass="btn btn-primary btn-sm"
        menuClass="w-56"
        trigger={editTrigger}
      >
        {#snippet items(close)}
          {@render editMenu(close)}
        {/snippet}
      </ActionMenu>
    </div>
  {/if}
{/snippet}

{#snippet dockActions()}
  {#if globalState.isAuthenticated && recipeDetails}
    <FavoriteToggle {recipeId} dockIcon />
    <!-- Partage : le geste mobile, sur le lien neutre sans contexte event. -->
    <button
      type="button"
      class="btn btn-ghost btn-sm shrink-0"
      data-dock-icon
      aria-label="Partager la recette"
      {@attach tooltip({ text: "Partager la recette", placement: "top" })}
      onclick={handleShareRecipe}
    >
      <Share2 class="size-5 shrink-0" aria-hidden="true" />
    </button>
    <!-- Même menu que le header, ancré au déclencheur (`anchor="trigger"`) :
         il s'ouvre au-dessus du carré, aligné à son bord gauche. Marqué
         `data-dock-primary`, il absorbe l'espace libre du dock : l'accent reste
         collé au burger au bord droit, après les actions contextuelles. -->
    <ActionMenu
      label="Modifier"
      tooltipPlacement="top"
      triggerClass="btn btn-primary btn-sm"
      menuClass="w-56"
      anchor="trigger"
      align="start"
      triggerAttrs={{ "data-dock-icon": "", "data-dock-primary": "" }}
      trigger={editDockTrigger}
    >
      {#snippet items(close)}
        {@render editMenu(close)}
      {/snippet}
    </ActionMenu>
    <!-- Le burger ferme la barre, au bord droit ; export et impression y vivent. -->
    <ExportMenu
      label="Plus d'actions"
      tooltipPlacement="top"
      triggerAttrs={{ "data-dock-icon": "", "data-dock-overflow": "" }}
      menuClass="w-56"
      entries={exportEntries}
    >
      {#snippet extra(close)}
        <li>
          <button
            type="button"
            onclick={() => {
              close();
              window.print();
            }}
          >
            <Printer size={18} />
            Imprimer
          </button>
        </li>
      {/snippet}
    </ExportMenu>
  {/if}
{/snippet}

<!-- Rail d'ancres : hors du conteneur de page, sa position fixed vise la
     gouttière réservée par `lg:pr-16`. Il s'efface pendant la comparaison :
     le panneau occupe la même gouttière. -->
{#if recipeDetails && selectedRevision === null}
  <RecipeSectionNav
    recipeId={recipeDetails.id}
    {variantCount}
    showSettings={globalState.isAuthenticated}
    showEstimates={estimatesStore.visible && !loading}
  />
{/if}

<ResizableSidePanel
  open={selectedRevision !== null}
  resetKey={selectedRevision?.id}
>
  {#snippet main()}
    <PageContent
      width="wide"
      class={selectedRevision === null ? "lg:pr-16" : ""}
    >
      <div in:fade>
        {#if eventContextId}
          <div class="print:hidden">
            <PageBack label={backLabel} go={goBack} />
          </div>
        {/if}

        {#if eventContext}
          <div
            class="alert alert-soft alert-info max-md:alert-vertical mb-4 print:hidden"
            data-role="event-context"
          >
            <CalendarDays class="size-5 shrink-0" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <p class="text-sm">
                Version prévue pour
                <span class="font-semibold">{eventContext.name}</span>
              </p>
              {#if formatDateRange(eventContext.dateStart, eventContext.dateEnd)}
                <p class="text-base-content/70 text-xs">
                  {formatDateRange(
                    eventContext.dateStart,
                    eventContext.dateEnd,
                  )}
                </p>
              {/if}
            </div>
            <a
              class="btn btn-ghost btn-xs"
              href={eventRecipesHref(eventContext.id)}
            >
              Voir l'événement
            </a>
          </div>
        {/if}

        {#if loading}
          <div class="flex items-center justify-center py-20">
            <div class="loading loading-lg loading-spinner"></div>
          </div>
        {:else if error}
          <div class="alert alert-error">
            <div>
              <h3 class="font-bold">Erreur</h3>
              <div>{error}</div>
            </div>
          </div>
        {:else if recipeDetails}
          <div
            id="recipe-top"
            class="card bg-base-100/80 mb-16 shadow-lg"
            style="scroll-margin-top: {ANCHOR_SCROLL_MARGIN_PX}px"
          >
            <div class="card-body not-md:px-1">
              <!-- En-tête -->
              <div class="mb-4 print:mb-2">
                <div
                  class="flex items-center justify-between gap-x-4 gap-y-2 sm:gap-x-10 sm:gap-y-4"
                >
                  <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <h1
                      class="text-primary flex items-center gap-3 print:text-xl print:text-black"
                    >
                      <svg
                        class="me-2 size-6 shrink-0 stroke-3 sm:size-9 print:stroke-black"
                      >
                        <use href={`/icons/sprite.svg#${typeDisplay.iconId}`} />
                      </svg>
                      <!-- Titre et version partagent la ligne de base ; le libellé est
                     non compressible pour ne pas se replier en bloc de deux lignes. -->
                      <span
                        class="inline-flex flex-wrap items-baseline gap-x-3"
                      >
                        {recipeDetails.title}
                        {#if recipeDetails.versionLabel}
                          <span
                            class="text-primary shrink-0 text-base font-medium whitespace-nowrap print:text-sm print:text-black"
                          >
                            {recipeDetails.versionLabel}
                          </span>
                        {/if}
                      </span>
                    </h1>

                    {#if globalState.isAuthenticated}
                      <!-- Instance contenu : masquée sous `lg` par classe (reste
                       dans le DOM, le test de page la cible) ; la barre
                       mobile porte l'instance visible sous le seuil. -->
                      <FavoriteToggle {recipeId} class="max-lg:hidden" />
                    {/if}
                  </div>

                  <!-- Badges régimes -->
                  {#if recipeDetails?.regime && recipeDetails.regime.length > 0}
                    <div class="">
                      <RecipeRegimeBadges
                        regimes={recipeDetails.regime}
                        iconOnly={false}
                      />
                    </div>
                  {/if}
                </div>
                <!-- {#if recipeDetails.auteur}
            <p class="text-base-content/60 text-lg print:text-sm">
              une recette de {recipeDetails.auteur}
            </p>
          {/if} -->
              </div>

              <!-- Description -->
              {#if recipeDetails.description || (recipeDetails.categories && recipeDetails.categories.length > 0)}
                <div class="flex flex-wrap gap-2 print:hidden">
                  {#each recipeDetails.categories as category}
                    <div>
                      <span class="badge badge-soft badge-primary"
                        >{category}</span
                      >
                    </div>
                  {/each}
                  <p class="text-base-content/70 text-base italic">
                    {recipeDetails.description}
                  </p>
                </div>
              {/if}

              <!-- badge info -->
              <div class="border-line mb-6 border-b py-4 print:mb-1 print:pb-2">
                <div
                  class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
                >
                  <div class="flex gap-2">
                    <!-- Badges température -->
                    {#if recipeDetails?.serveHot !== undefined}
                      <div class="">
                        {#if recipeDetails.serveHot}
                          <span class="badge badge-warning">Servir Chaud</span>
                        {:else}
                          <span class="badge badge-info">Servir Froid</span>
                        {/if}
                      </div>
                    {/if}

                    <!-- Badges cuisson -->
                    {#if recipeDetails?.cuisson !== undefined}
                      <div class="">
                        {#if recipeDetails.cuisson}
                          <span class="badge badge-warning">Avec Cuisson</span>
                        {:else}
                          <span class="badge badge-info">Sans Cuisson</span>
                        {/if}
                      </div>
                    {/if}
                  </div>

                  <!-- Badges allergènes -->

                  {#if allergens.length > 0}
                    <div class="flex w-fit flex-wrap items-center gap-2">
                      <span class="text-base-content/70 font-semibold"
                        >Allergenes :</span
                      >
                      {#each allergens as allergen}
                        <span class="badge badge-error">{allergen}</span>
                      {/each}
                    </div>
                  {/if}
                  <!-- Badges matériel -->
                  {#if materielItems.length > 0}
                    <div class="flex flex-wrap gap-2">
                      {#each materielItems as item (item.key)}
                        <span class="badge">{item.name}</span>
                      {/each}
                    </div>
                  {/if}
                </div>
              </div>

              <!-- Contrôle des quantités -->
              <div
                class="mb-6 flex flex-wrap items-center justify-between gap-6 print:hidden"
              >
                <div class="flex items-center gap-4">
                  <label
                    for="servings-input"
                    class="flex items-center gap-2 font-medium"
                  >
                    <Users class="h-5 w-5" />
                    Nombre de couverts à servir :
                  </label>
                  <input
                    id="servings-input"
                    type="number"
                    {@attach selectOnFocus}
                    min="1"
                    value={currentServings}
                    oninput={handleServingsInput}
                    class="input input-primary w-24"
                  />
                </div>

                <!-- Alertes de validation -->
                {#if recipeDetails.check !== undefined}
                  <RecipeAlerts
                    isChecked={recipeDetails.check}
                    defaultServings={recipeDetails.plate ?? 1}
                  />
                {/if}
              </div>

              <div class="flex justify-between">
                <p class="print-only font-medium">
                  Quantité pour {currentServings} couverts
                </p>
                {#if recipeDetails.quantite_desc}
                  <p class="text-end text-base">
                    {recipeDetails.quantite_desc}
                  </p>
                {/if}
              </div>
              <!-- Bandeau d'estimations : sous le contrôle des couverts. -->
              <EstimateBanner
                nutrition={estimatesStore.nutrition}
                activePrice={estimatesStore.activePrice}
                total={estimatesStore.totalFor(currentServings)}
                quality={estimatesStore.activeQuality}
                loading={estimatesStore.loading}
                servings={currentServings}
              />

              <!-- Contenu principal : Ingrédients + Préparation.
                   Colonnes en flex et non en grid : en impression, app.css
                   neutralise `.grid` en block (docs/ui-conventions.md § Impression). -->
              <div
                class="mt-8 flex flex-col gap-8 lg:flex-row print:mt-2 print:flex-row print:gap-4"
                style="break-before: avoid;"
              >
                <!-- Ingrédients (1/3 à l'écran, 3/10 à l'impression) -->
                <div class="w-full min-w-0 lg:w-1/3 print:w-3/10">
                  <div class="">
                    <RecipeIngredientsList
                      ingredients={recipeDetails.ingredients}
                      servings={currentServings}
                      defaultServings={recipeDetails.plate ?? 1}
                      shadow
                    />
                  </div>
                </div>

                <!-- Préparation (2/3 à l'écran, 7/10 à l'impression) -->
                <div class="min-w-0 flex-1">
                  <RecipePreparation
                    preparation={recipeDetails.preparation ?? ""}
                    preparation24h={recipeDetails.preparation24h || undefined}
                    astuces={recipeDetails.astuces || []}
                    shadow
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Estimations nutrition et coût : section pleine largeur, hors impression. -->
          {#if estimatesStore.visible}
            <div class="mt-8">
              <RecipeEstimatesSection
                nutrition={estimatesStore.nutrition}
                price={estimatesStore.price}
                loading={estimatesStore.loading}
                refreshing={estimatesStore.refreshing}
                nutritionError={estimatesStore.nutritionError}
                priceError={estimatesStore.priceError}
                totals={estimatesStore.totalsFor(currentServings)}
                onRetry={retryEstimates}
                servings={currentServings}
              />
            </div>
          {/if}

          <div class="mt-8 space-y-8">
            {#if recipeId}
              <div
                id="recipe-variants"
                class="print:hidden"
                style="scroll-margin-top: {ANCHOR_SCROLL_MARGIN_PX}px"
              >
                <RecipeVariants
                  {recipeId}
                  onCountChange={(count) => (variantCount = count)}
                />
              </div>
            {/if}

            <!-- Avis et notes (masqués à l'impression) -->
            <div
              id="recipe-reviews"
              style="scroll-margin-top: {ANCHOR_SCROLL_MARGIN_PX}px"
            >
              <RecipeReviewsSection
                recipeId={recipeDetails.id}
                recipeAuthorId={recipeDetails.createdBy}
              />
            </div>

            <!-- Préparations alternatives (prepAlt → recettes liées) -->
            <RecipeAlternatives
              alternatives={(recipeDetails.prepAlt ?? []).map((id) => ({
                recetteAlt: id,
              }))}
              recipesIndex={recipesIndexMap}
            />

            <!-- Gouvernance : partage et ajout au menu, puis l'historique. -->
            {#if globalState.isAuthenticated}
              <div
                id="recipe-sharing"
                class="print:hidden"
                style="scroll-margin-top: {ANCHOR_SCROLL_MARGIN_PX}px"
              >
                <RecipeSharingSummary
                  recipe={recipeDetails}
                  isAuthor={recipeDetails.createdBy === globalState.userId}
                  editHref={editSharingHref}
                  {duplicateHref}
                />
              </div>

              <div
                id="recipe-history"
                class="print:hidden"
                style="scroll-margin-top: {ANCHOR_SCROLL_MARGIN_PX}px"
              >
                <RecipeHistorySection
                  recipeId={recipeDetails.id}
                  onCompare={openComparison}
                />
              </div>
            {/if}
          </div>

          <!-- Métadonnées -->
          {#if globalState.isAuthenticated}
            <RecipeMetadata
              id={recipeDetails.id}
              createdAt={recipeDetails.created}
              updatedAt={recipeDetails.updated}
            />
          {/if}
        {/if}
      </div>
    </PageContent>
  {/snippet}

  {#snippet side()}
    {#if selectedRevision && recipeDetails}
      <RecipeVersionPanel
        recipeId={recipeDetails.id}
        revision={selectedRevision}
        currentRecipe={recipeDetails}
        canRevert={canEdit}
        onClose={() => (selectedRevision = null)}
        onReverted={handleReverted}
      />
    {/if}
  {/snippet}
</ResizableSidePanel>
