<script lang="ts">
  /**
   * Panneau de comparaison — version historique vs contenu actuel.
   *
   * L'en-tête identifie la version (badge, date de remplacement, auteur) et
   * reste collé en haut du panneau : sur mobile, où le panneau occupe tout
   * l'écran, le bouton retour reste donc toujours accessible.
   *
   * Le contenu est en lecture seule. Seul le contenu est restauré par le
   * revert : `revertRecipeToRevision` filtre identité, droits, `eventIds` et
   * verrou. La restauration est réservée à `canRevert` et vit ici, après que
   * l'utilisateur a consulté la version.
   */
  import { ArrowLeft, History, RotateCcw, X } from "@lucide/svelte";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import RecipeIngredientsList from "$lib/components/recipes/RecipeIngredientsList.svelte";
  import RecipePreparation from "$lib/components/recipes/RecipePreparation.svelte";
  import RecipeRegimeBadges from "$lib/components/recipes/RecipeRegimeBadges.svelte";
  import {
    getRecipeTypeColor,
    getTypeDisplay,
    getTypeLabel,
  } from "$lib/utils/recipeUtils";
  import { recipeMaterielDisplayItems } from "$lib/utils/recipe-materiel";
  import { formatDateWdDayMonthShort } from "$lib/utils/date-helpers";
  import {
    compareRecipeVersion,
    toVersionDisplay,
  } from "$lib/recipes/recipe-version-compare";
  import { assertRecipeUnlocked } from "$lib/recipes/recipe-locks";
  import { revertRecipeToRevision } from "$lib/recipes/recipe-revision";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { ResourceLockedError } from "$lib/services/pb-locks";
  import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
  import { toastService } from "$lib/services/toast.service.svelte";
  import {
    recipeRevisionsStore,
    type RecipeRevisionView,
  } from "$lib/stores/RecipeRevisionsStore.svelte";
  import type { RecipeForDisplay } from "$lib/types/recipes.types";
  import type { Recettes } from "$lib/types/pb";

  interface Props {
    recipeId: string;
    revision: RecipeRevisionView;
    currentRecipe: RecipeForDisplay;
    /** Droit d'édition dérivé par la page (`canEditRecipe`). */
    canRevert: boolean;
    onClose: () => void;
    /** Recette à jour après un revert (la page rafraîchit son affichage). */
    onReverted?: (recipe: Recettes) => void;
  }

  let {
    recipeId,
    revision,
    currentRecipe,
    canRevert,
    onClose,
    onReverted = undefined,
  }: Props = $props();

  const version = $derived(toVersionDisplay(revision.snapshot));
  const versionMateriel = $derived(
    recipeMaterielDisplayItems(version.materiel),
  );
  const comparison = $derived(compareRecipeVersion(currentRecipe, version));
  const typeDisplay = $derived(
    getTypeDisplay(version.typeR, version.categories ?? undefined),
  );
  const dateLabel = $derived(formatDateWdDayMonthShort(revision.created));

  let confirmOpen = $state(false);
  let reverting = $state(false);
  let revertError = $state<string | null>(null);

  async function confirmRevert(): Promise<void> {
    if (!canRevert) return;
    if (!allowWrite()) {
      confirmOpen = false;
      return;
    }

    confirmOpen = false;
    reverting = true;
    revertError = null;
    // Toast piloté à la main : une perte d'accès en écriture doit rester
    // silencieuse (ADR 0009 — canal par information), sans toast d'erreur.
    const toastId = toastService.loading("Restauration de la version...");

    try {
      await assertRecipeUnlocked(recipeId);
      const updated = await revertRecipeToRevision(recipeId, revision);
      await recipeRevisionsStore.load(recipeId, { force: true });
      toastService.update(toastId, {
        state: "success",
        message: "Version restaurée",
      });
      onReverted?.(updated);
      onClose();
    } catch (err) {
      if (err instanceof RecordWriteDeniedError) {
        toastService.dismiss(toastId);
        console.warn("[RecipeVersionPanel] Revert refusé (droits) :", err);
        return;
      }
      const message =
        err instanceof ResourceLockedError
          ? `${err.holderName} modifie actuellement cette recette. Réessayez quand la modification sera terminée.`
          : "La version n'a pas pu être restaurée. Réessayez.";
      revertError = message;
      toastService.update(toastId, { state: "error", message });
      console.error("[RecipeVersionPanel] Revert échoué:", err);
    } finally {
      reverting = false;
    }
  }
</script>

<article data-section="recipe-version-panel">
  <header
    class="bg-base-100/95 border-line sticky top-0 z-10 flex items-center gap-2 border-b px-3 py-3 shadow backdrop-blur"
  >
    <button
      type="button"
      class="btn btn-ghost btn-sm btn-square lg:hidden"
      onclick={onClose}
      aria-label="Retour à la recette"
      data-action="close-version-panel"
      data-role="panel-back"
    >
      <ArrowLeft class="size-5" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="btn btn-ghost btn-sm btn-square max-lg:hidden"
      onclick={onClose}
      aria-label="Fermer la comparaison"
      data-action="close-version-panel"
      data-role="panel-close"
    >
      <X class="size-5" aria-hidden="true" />
    </button>

    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-2">
        <span class="badge badge-soft badge-warning badge-sm">
          Version historique
        </span>
        <span class="text-base-content/70 text-xs">
          Remplacée le {dateLabel}
          {#if revision.authorName}
            · par {revision.authorName}
          {/if}
        </span>
      </div>
      <p class="text-base-content/60 mt-1 flex items-center gap-1 text-xs">
        <History class="size-3.5 shrink-0" aria-hidden="true" />
        Lecture seule. La version actuelle reste affichée sur la fiche.
      </p>
    </div>
  </header>

  <div class="space-y-6 p-4 pb-[calc(1.5rem+var(--dock-h))]">
    <div class="border-line border-b pb-4" data-role="version-identity">
      <div class="flex items-center gap-2 pr-2">
        <svg class="size-6 shrink-0" aria-hidden="true">
          <use href={`/icons/sprite.svg#${typeDisplay.iconId}`} />
        </svg>
        <h2 class="text-xl font-bold">{version.title}</h2>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        {#if version.typeR}
          <span class="badge font-medium {getRecipeTypeColor(version.typeR)}">
            {getTypeLabel(version.typeR)}
          </span>
        {/if}
        {#if version.regime && version.regime.length > 0}
          <RecipeRegimeBadges regimes={version.regime} iconOnly />
        {/if}
        <span class="badge badge-ghost">{version.plate} couverts</span>
        {#if version.serveHot}
          <span class="badge badge-soft badge-sm badge-error">Servir chaud</span
          >
        {:else}
          <span class="badge badge-soft badge-sm badge-info">Servir froid</span>
        {/if}
        {#if version.cuisson}
          <span class="badge badge-soft badge-sm badge-warning">
            Avec cuisson
          </span>
        {:else}
          <span class="badge badge-soft badge-sm badge-success">
            Sans cuisson
          </span>
        {/if}
      </div>

      {#if version.quantite_desc}
        <p class="text-base-content/70 mt-3 text-sm italic">
          {version.quantite_desc}
        </p>
      {/if}

      {#if version.description}
        <p class="text-base-content/70 mt-3 text-sm">{version.description}</p>
      {/if}

      {#if versionMateriel.length > 0}
        <div class="mt-3 flex flex-wrap gap-1">
          {#each versionMateriel as item (item.key)}
            <span class="badge badge-ghost badge-sm">{item.name}</span>
          {/each}
        </div>
      {/if}
    </div>

    <div>
      {#if comparison.changedIngredientKeys.size > 0}
        <p
          class="text-base-content/60 mb-2 flex items-center gap-2 text-xs"
          data-role="highlight-legend"
        >
          <span
            class="bg-warning/40 inline-block size-3 rounded-sm"
            aria-hidden="true"
          ></span>
          Surligné : différent de la version actuelle.
        </p>
      {/if}

      <RecipeIngredientsList
        ingredients={version.ingredients}
        servings={version.plate}
        defaultServings={version.plate}
        highlightedKeys={comparison.changedIngredientKeys}
      />

      {#if comparison.addedIngredientCount > 0}
        <p class="text-warning text-sm" data-role="added-ingredients">
          {comparison.addedIngredientCount} ingrédient{comparison.addedIngredientCount >
          1
            ? "s"
            : ""} ajouté{comparison.addedIngredientCount > 1 ? "s" : ""} depuis cette
          version.
        </p>
      {/if}
    </div>

    <RecipePreparation
      preparation={version.preparation}
      preparation24h={version.preparation24h ?? undefined}
      astuces={version.astuces}
      preparationModified={comparison.preparationModified}
      preparation24hModified={comparison.preparation24hModified}
    />

    {#if revertError}
      <div class="alert alert-error text-sm" data-role="revert-error">
        <span>{revertError}</span>
      </div>
    {/if}

    {#if canRevert}
      <div class="border-line border-t pt-4">
        <button
          type="button"
          class="btn btn-primary w-full"
          onclick={() => (confirmOpen = true)}
          disabled={reverting}
          data-action="request-revert"
        >
          <RotateCcw class="size-4" aria-hidden="true" />
          Revenir à cette version
        </button>
      </div>
    {/if}
  </div>
</article>

<ConfirmModal
  isOpen={confirmOpen}
  title="Restaurer cette version ?"
  message={`Le contenu de la version remplacée le ${dateLabel} sera restauré. Seul le contenu change : les droits d'édition et les événements liés restent intacts.`}
  variant="warning"
  confirmLabel="Restaurer"
  cancelLabel="Annuler"
  onConfirm={confirmRevert}
  onCancel={() => (confirmOpen = false)}
/>
