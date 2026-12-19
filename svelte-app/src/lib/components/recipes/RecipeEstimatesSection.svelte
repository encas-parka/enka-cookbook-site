<script lang="ts">
  /**
   * Section N1 « Nutrition et coût » de la fiche recette.
   *
   * Présentationnel : reçoit les deux estimations déjà calculées (ou `null`),
   * les drapeaux de chargement/erreur et les totaux par qualité pour les
   * couverts courants. Aucune lecture de store, de service, de Dexie ou de
   * PocketBase.
   *
   * États : rien du tout sans donnée ni chargement ni erreur ; squelette avec
   * la même ancre pendant un chargement sans cache ; une seule moitié prend
   * toute la largeur quand l'autre manque ; erreur sans cache → alerte
   * discrète. Le tout est masqué à l'impression.
   *
   * La section ne décide pas seule de son cycle de vie : la page fournit
   * l'action d'en-tête (`headerAction`) et, si elle veut garder la section
   * montée sans données, un état vide (`emptyState`) ; elle marque aussi la
   * péremption (`stale`), qui atténue les chiffres sans masquer l'aide.
   */
  import { Scale } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import InfoCollapse from "$lib/components/ui/InfoCollapse.svelte";
  import { ANCHOR_SCROLL_MARGIN_PX } from "$lib/recipes/recipe-anchors";
  import type {
    CostTotalsByQuality,
    NutritionEstimate,
    PriceEstimate,
  } from "$lib/types/ingredient-estimates";
  import NutritionEstimatePanel from "./NutritionEstimate.svelte";
  import PriceEstimatePanel from "./PriceEstimate.svelte";

  interface Props {
    nutrition: NutritionEstimate | null;
    price: PriceEstimate | null;
    loading: boolean;
    refreshing: boolean;
    nutritionError: boolean;
    priceError: boolean;
    /** Coûts par qualité pour les couverts courants ; `null` sans prix. */
    totals: CostTotalsByQuality | null;
    /** Réessai du fetch après une erreur sans cache (absent = pas de bouton). */
    onRetry?: () => void;
    /** Couverts courants : le coût total est établi pour ce nombre. */
    servings: number;
    /** Action de l'en-tête, à droite (bouton de génération de l'éditeur). */
    headerAction?: Snippet;
    /** Contenu de remplacement quand il n'y a rien à montrer ; fourni, la
     *  section reste montée au lieu de disparaître. */
    emptyState?: Snippet;
    /** Estimation périmée : les chiffres restent lisibles mais atténués. */
    stale?: boolean;
    /** Remplace la phrase d'en-tête par défaut. */
    description?: string;
  }

  let {
    nutrition,
    price,
    loading,
    refreshing,
    nutritionError,
    priceError,
    totals,
    onRetry,
    servings,
    headerAction,
    emptyState,
    stale = false,
    description,
  }: Props = $props();

  const hasNutrition = $derived(nutrition !== null);
  const hasPrice = $derived(price !== null);
  const hasData = $derived(hasNutrition || hasPrice);
  const hasError = $derived(nutritionError || priceError);

  /** Chargement sans cache : squelette, mais la section garde son ancre. */
  const showSkeleton = $derived(!hasData && loading);
  /**
   * Erreur sans cache d'une moitié : alerte discrète. Une erreur de
   * rafraîchissement sur une moitié déjà en cache ne masque pas ses chiffres.
   */
  const showError = $derived(
    hasData
      ? (nutritionError && !hasNutrition) || (priceError && !hasPrice)
      : !loading && hasError,
  );
  const descriptionText = $derived(
    description ??
      "Ordres de grandeur calculés à partir des ingrédients, pas des valeurs exactes.",
  );
  /** Rien à dire : ni donnée, ni chargement, ni erreur, ni état vide fourni. */
  const hidden = $derived(!hasData && !loading && !hasError && !emptyState);
  /** État vide rendu à la place des volets. */
  const showEmpty = $derived(!hasData && !loading && !hasError && !!emptyState);
</script>

{#if !hidden}
  <section
    id="recipe-estimates"
    data-section="recipe-estimates"
    class="rounded-box border-line bg-base-100/80 border p-4 shadow-sm print:hidden"
    style="scroll-margin-top: {ANCHOR_SCROLL_MARGIN_PX}px"
    aria-busy={showSkeleton}
  >
    <header class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div class="min-w-0">
        <h3
          class="text-primary flex flex-wrap items-center gap-2 text-base font-semibold"
        >
          <Scale class="size-4 shrink-0" aria-hidden="true" /> Nutrition et coût
          {#if stale}
            <span
              class="badge badge-warning badge-sm"
              data-role="estimates-stale">À recalculer</span
            >
          {/if}
        </h3>
        <p class="text-base-content/70 mt-1 text-sm">
          {descriptionText}
        </p>
      </div>
      <div class="flex items-center gap-2">
        {#if refreshing && hasData}
          <span
            class="text-base-content/60 inline-flex items-center gap-1 text-xs"
            data-role="estimates-refreshing"
          >
            <span class="loading loading-xs loading-spinner" aria-hidden="true"
            ></span>
            Actualisation…
          </span>
        {/if}
        {@render headerAction?.()}
      </div>
    </header>

    {#if showEmpty}
      <div class="mt-3" data-role="estimates-empty">
        {@render emptyState?.()}
      </div>
    {:else if showSkeleton}
      <div
        class="mt-4 grid gap-4 md:grid-cols-2"
        data-role="estimates-section-skeleton"
        aria-hidden="true"
      >
        <div class="space-y-2">
          <span class="skeleton block h-4 w-40"></span>
          <span class="skeleton block h-8 w-28"></span>
          <span class="skeleton block h-4 w-56"></span>
        </div>
        <div class="space-y-2">
          <span class="skeleton block h-4 w-32"></span>
          <span class="skeleton block h-8 w-24"></span>
          <span class="skeleton block h-4 w-48"></span>
        </div>
      </div>
    {:else}
      {#if showError}
        <div
          class="alert alert-warning mt-3"
          role="status"
          data-role="estimates-error"
        >
          <span>Estimations momentanément indisponibles</span>
          {#if onRetry}
            <button
              type="button"
              class="btn btn-sm"
              onclick={onRetry}
              disabled={loading}
              data-action="retry-estimates"
            >
              Réessayer
            </button>
          {/if}
        </div>
      {/if}

      {#if hasData}
        <div
          class={[
            `mt-4 grid gap-6 ${hasNutrition && hasPrice ? "md:grid-cols-2" : ""}`,
            { "opacity-60": stale },
          ]}
          data-stale={stale ? "true" : "false"}
          data-role="estimates-halves"
        >
          {#if nutrition}
            <div class="min-w-0">
              <NutritionEstimatePanel estimate={nutrition} />
            </div>
          {/if}
          {#if price}
            <div
              class="min-w-0 {hasNutrition
                ? 'md:border-line md:border-l md:pl-6'
                : ''}"
            >
              <PriceEstimatePanel estimate={price} {totals} {servings} />
            </div>
          {/if}
        </div>

        <InfoCollapse
          variant="inline"
          title="Méthode, sources et limites"
          summary="Ce que ces ordres de grandeur comptent — et ce qu'ils laissent de côté."
          class="mt-4"
        >
          <ul>
            <li>
              Valeurs nutritionnelles issues de la table CIQUAL (ANSES) et
              d'Open Food Facts ; prix estimés à partir d'Open Prices (ODbL).
            </li>
            <li>
              Le calcul part des quantités utilisées : c'est un coût marginal,
              pas le prix d'achat du format.
            </li>
            <li>
              Une donnée absente n'est jamais comptée comme zéro : un total
              partiel est marqué ≥, une valeur inconnue s'affiche —.
            </li>
            <li>
              L'intervalle bas &lt; haut additionne les p10 et p90 de chaque
              ingrédient : ce n'est pas un intervalle statistique du coût total.
            </li>
            <li>
              Les quantités « au goût » ne sont pas chiffrées ; une conversion
              d'unité absente rend la ligne non calculable.
            </li>
            <li>Le sel ajouté en cuisson n'est pas compté.</li>
          </ul>
        </InfoCollapse>
      {/if}
    {/if}
  </section>
{/if}
