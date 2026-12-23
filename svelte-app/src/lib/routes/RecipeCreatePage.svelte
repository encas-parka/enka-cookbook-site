<script lang="ts">
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
  import { linkRecipeToEvent } from "$lib/recipes/recipe-event-sharing";
  import { deriveVersionLabel } from "$lib/recipes/recipe-version-derive";
  import {
    eventRecipesHref,
    readEventContextId,
    recipeEditHref,
    recipeHref,
  } from "$lib/recipes/recipe-links";
  import { navigate, navigateTo, route } from "$lib/router";
  import { Save } from "@lucide/svelte";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import RecipeHeaderForm from "$lib/components/recipeEdit/RecipeHeaderForm.svelte";
  import RecipePrepaForm from "$lib/components/recipeEdit/RecipePrepaForm.svelte";
  import RecipeMaterielHintsModal from "$lib/components/recipeEdit/RecipeMaterielHintsModal.svelte";
  import { detectMissingMaterielHints } from "$lib/recipes/recipe-materiel-hints";
  import { mergeRecipeMaterielSelection } from "$lib/utils/recipe-materiel";
  import type { RecipeMaterielRef } from "$lib/types/recipe-materiel.types";
  import RecipeSharingForm from "$lib/components/recipeEdit/RecipeSharingForm.svelte";
  import EventRecipeShareBanner from "$lib/components/eventEdit/EventRecipeShareBanner.svelte";
  import ForkReasonModal from "$lib/components/eventEdit/ForkReasonModal.svelte";
  import type {
    ExistingVariantSummary,
    ForkReasonIntent,
    ForkReasonSelection,
  } from "$lib/components/eventEdit/fork-reason";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import {
    type RecipeFormState,
    type ValidationError,
    createDefaultRecipe,
    transformStoreDataToForm,
    createRecipeSnapshot,
    validateRecipe,
  } from "./RecipeEditPage";
  import { onDestroy } from "svelte";
  import { fade } from "svelte/transition";

  // ============================================================================
  // INITIALISATION
  // ============================================================================

  const sourceRecipeId = $derived(route.params.uuid);

  // Contexte event : la page de création accepte `?event=<id>`.
  const eventContextId = $derived(readEventContextId());
  const eventContext = $derived(
    eventContextId ? eventsStore.getEventById(eventContextId) : null,
  );
  const createForEvent = $derived(!sourceRecipeId && !!eventContext);
  let shareWithEvent = $state(true);

  // Duplication : la modale de raison ouvre le flux, comme le fork d'event.
  // Aucune raison n'est pré-sélectionnée ; le formulaire n'est utilisable
  // qu'après la modale.
  let duplicationReason = $state<ForkReasonSelection | null>(null);
  let reasonModalOpen = $state(false);
  let reasonPrompted = $state(false);
  const duplicationReady = $derived(
    !sourceRecipeId || duplicationReason !== null,
  );

  // Contexte de la source, capturé au chargement : autres versions du groupe
  // et propriété de la recette (alertes de la modale).
  let sourceVariants = $state<ExistingVariantSummary[]>([]);
  let sourceOwnedByCurrentUser = $state(false);
  const sourceEditHref = $derived(
    sourceRecipeId ? recipeEditHref(sourceRecipeId, eventContextId) : "",
  );

  // ============================================================================
  // ÉTAT LOCAL
  // ============================================================================

  let recipe = $state<RecipeFormState | null>(null);

  /** Vie de la page : une création resoumise garde son id. */
  const createIntent = new IntentKey("recipe:create");
  let loaded = $state(false);
  let isSaving = $state(false);
  let initialRecipeSnapshot = $state<string | null>(null);
  let saveSuccessful = $state(false);

  // État de validation
  let validationErrors = $state<{ value: ValidationError }>({
    value: {},
  });

  // Suggestions de matériel détectées dans la préparation, en attente de
  // décision : la modale résout la promesse (tableau = valider, null =
  // abandonner l'enregistrement).
  let pendingMaterielHints = $state<RecipeMaterielRef[] | null>(null);
  let materielHintsResolver:
    ((selection: RecipeMaterielRef[] | null) => void) | null = null;
  let saveInFlight = false;
  let unmounted = false;

  onDestroy(() => {
    unmounted = true;
    resolveMaterielHints(null);
  });

  // Calcul de isDirty par comparaison avec le snapshot initial
  const isDirty = $derived.by(() => {
    if (!recipe || !initialRecipeSnapshot) return false;
    return createRecipeSnapshot(recipe) !== initialRecipeSnapshot;
  });

  // Logique réactive pour le brouillon
  $effect(() => {
    if (recipe && recipe.check !== true) {
      recipe.draft = true;
    }
  });

  // ============================================================================
  // DERIVED STATES
  // ============================================================================

  const canEdit = $derived(true); // Toujours éditable en création

  // Données de référence depuis RecipeDataStore
  const recipeInfo = $derived.by(() => ({
    categories: recipeDataStore.categories,
    regimes: recipeDataStore.regimes,
  }));

  // ============================================================================
  // AUTO-EFFECTS
  // ============================================================================

  // Initialiser la recette (mode création vs duplication)
  $effect(() => {
    if (loaded || !globalState.userId) return;

    // Mode duplication : charger la recette source
    if (sourceRecipeId && !loaded && !isSaving) {
      isSaving = true;
      recipesStore
        .getRecipeByUuid(sourceRecipeId)
        .then(async (data) => {
          if (data) {
            const userName = globalState.userName || "utilisateur";

            // Trouver la racine de la recette source
            const rootRecipeId = data.rootRecipeId || data.id;

            // Autres versions du groupe, proposées à la réutilisation
            const variantGroup =
              await recipesStore.getVariantGroup(sourceRecipeId);
            sourceVariants = variantGroup.variants
              .filter((variant) => variant.id !== sourceRecipeId)
              .map((variant) => ({
                id: variant.id,
                title: variant.title,
                versionLabel: variant.versionLabel ?? null,
                href: recipeHref(variant.id, eventContextId),
              }));
            sourceOwnedByCurrentUser =
              !!globalState.userId && data.createdBy === globalState.userId;

            recipe = transformStoreDataToForm(data, {
              title: data.title, // Title inchangé
              id: "new-recipe",
              created: undefined,
              updated: undefined,
              createdBy: globalState.userId || "",
              auteur: userName, // IMPORTANT: Nouvel auteur pour la duplication
              permissionWrite: [globalState.userId || ""],
              check: null,
              draft: true,
              // Nouveaux champs de versionnage : le label est dérivé des choix
              // de la modale, à sa confirmation.
              rootRecipeId: rootRecipeId,
              versionLabel: null,
              // Le consentement d'event ne se recopie jamais : seuls P1
              // (`?event=`) et le fork d'event le posent, à consentement
              // explicite.
              eventIds: [],
            });
            loaded = true;
          } else {
            toastService.error("Recette source introuvable");
            navigate("/recipe");
          }
        })
        .catch((error) => {
          reportReadError(error, { context: "RecipeCreatePage.load" });
          navigate("/recipe");
        })
        .finally(() => {
          isSaving = false;
        });
      return;
    }

    // Mode création : initialiser avec la recette par défaut
    if (!sourceRecipeId && !loaded) {
      recipe = {
        ...createDefaultRecipe(),
        id: "new-recipe",
      } as RecipeFormState;
      loaded = true;
      return;
    }
  });

  // Ouvre la modale de raison une fois la source chargée (titre disponible).
  $effect(() => {
    if (!sourceRecipeId || !loaded || duplicationReason || reasonPrompted) {
      return;
    }
    reasonPrompted = true;
    reasonModalOpen = true;
  });

  // Capturer le snapshot initial quand la recette est chargée
  $effect(() => {
    if (recipe && loaded && !initialRecipeSnapshot) {
      initialRecipeSnapshot = createRecipeSnapshot(recipe);
    }
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  const navTitle = $derived(
    sourceRecipeId ? "Nouvelle version de recette" : "Nouvelle recette",
  );
  const backLabel = $derived(
    eventContextId
      ? "Retour à l'événement"
      : sourceRecipeId
        ? "Retour à la recette"
        : "Retour aux recettes",
  );

  $effect(() => {
    navBarStore.setConfig({
      title: navTitle,
      actions: navActions,
    });
  });

  // ============================================================================
  // SAVE
  // ============================================================================

  function promptMaterielHints(
    suggestions: RecipeMaterielRef[],
  ): Promise<RecipeMaterielRef[] | null> {
    return new Promise((resolve) => {
      pendingMaterielHints = suggestions;
      materielHintsResolver = resolve;
    });
  }

  function resolveMaterielHints(selection: RecipeMaterielRef[] | null): void {
    const resolve = materielHintsResolver;
    materielHintsResolver = null;
    pendingMaterielHints = null;
    resolve?.(selection);
  }

  async function resolveMaterielHintsBeforeSave(): Promise<boolean> {
    if (!recipe) return false;
    const suggestions = detectMissingMaterielHints({
      preparation: recipe.preparation,
      preparation24h: recipe.preparation24h,
      materiel: recipe.materiel,
      categories: recipe.categories,
      cuisson: recipe.cuisson,
    });
    if (suggestions.length === 0) return true;

    const selection = await promptMaterielHints(suggestions);
    if (selection === null) return false;
    if (selection.length > 0 && recipe) {
      recipe.materiel = mergeRecipeMaterielSelection(
        recipe.materiel,
        selection,
      );
    }
    return true;
  }

  async function save(): Promise<void> {
    if (saveInFlight) return;
    if (!allowWrite()) return;
    if (!recipe || isSaving || !globalState.userId) return;
    // Le flux de duplication attend la raison avant toute écriture.
    if (!duplicationReady) return;

    saveInFlight = true;
    try {
      const isValid = validateRecipe(recipe, validationErrors);
      if (!isValid) {
        return;
      }

      const continueSave = await resolveMaterielHintsBeforeSave();
      if (!continueSave) return;
      // L'attente de la modale a pu démonter la page ou fermer la session.
      if (
        unmounted ||
        isSaving ||
        !allowWrite() ||
        !recipe ||
        !duplicationReady
      ) {
        return;
      }

      await performSave();
    } finally {
      saveInFlight = false;
    }
  }

  async function performSave(): Promise<void> {
    const currentRecipe = recipe;
    const userId = globalState.userId;
    if (!currentRecipe || !userId) return;

    isSaving = true;
    const toastId = toastService.loading("Sauvegarde en cours...");

    try {
      const targetEvent = createForEvent ? eventContext : null;
      const shouldLinkToEvent = targetEvent !== null && shareWithEvent;

      // Le consentement d'event est posé dès la création quand l'option est
      // active ; le lien complète ensuite le menu (idempotent).
      const payload =
        shouldLinkToEvent && targetEvent
          ? { ...currentRecipe, eventIds: [targetEvent.id] }
          : currentRecipe;

      // La clé d'intention devient l'id client ; une resoumission après une
      // réponse perdue relit la recette existante au lieu de la dupliquer.
      const created = await recipesStore.createRecipe(
        payload as any,
        userId,
        createIntent,
      );
      createIntent.clear();

      let linkedToEvent = false;
      let linkFailed = false;
      if (shouldLinkToEvent && targetEvent) {
        try {
          await linkRecipeToEvent({
            recipeId: created.id,
            eventId: targetEvent.id,
            typeR: created.typeR ?? undefined,
          });
          linkedToEvent = true;
        } catch (error) {
          // La recette est créée avec son consentement d'event : l'échec de
          // l'ajout au menu n'invalide pas la création. Une perte d'accès en
          // écriture reste silencieuse (copie locale conservée).
          if (!(error instanceof RecordWriteDeniedError)) {
            console.error(
              "[RecipeCreatePage] Ajout au menu de l'événement impossible:",
              error,
            );
            linkFailed = true;
          }
        }
      }

      toastService.update(toastId, {
        state: linkFailed ? "warning" : "success",
        message: linkFailed
          ? "Recette créée, mais son ajout au menu de l'événement a échoué."
          : linkedToEvent
            ? "Recette créée et ajoutée à l'événement !"
            : "Recette créée avec succès !",
      });

      // Marquer la sauvegarde comme réussie pour le guard
      saveSuccessful = true;

      // Retour au contexte : la recette liée apparaît en « non datée » dans
      // l'événement ; sinon la fiche garde le repère de l'événement.
      setTimeout(() => {
        if (linkedToEvent && eventContextId) {
          navigateTo(`/event/${eventContextId}/recipes`, {
            search: { meal: "undated" },
          });
        } else if (eventContextId) {
          navigateTo(recipeHref(created.id, eventContextId));
        } else {
          navigateTo(recipeHref(created.id));
        }
      }, 1500);
    } catch (error) {
      console.error("Erreur sauvegarde:", error);
      toastService.update(toastId, {
        state: "error",
        message: "Erreur lors de la création",
      });
    } finally {
      isSaving = false;
      setTimeout(() => toastService.dismiss(toastId), 3000);
    }
  }

  function goBack(): void {
    if (eventContextId) {
      navigateTo(eventRecipesHref(eventContextId));
      return;
    }
    if (sourceRecipeId) {
      navigateTo(recipeHref(sourceRecipeId));
      return;
    }
    navigate("/recipe");
  }

  function handleDuplicateReason(intent: ForkReasonIntent): void {
    if (intent.mode !== "create") return;
    const selection = intent.selection;
    duplicationReason = selection;
    reasonModalOpen = false;
    if (!recipe) return;

    // La raison et les sous-raisons suivent la version ; le label est dérivé
    // des orientations cochées. Régime et saison ne sont jamais saisis ici :
    // le régime reste dérivé des ingrédients, la saison s'édite en fiche.
    recipe.forkReason = selection.reason;
    recipe.forkSubReasons = selection.subReasons.length
      ? [...selection.subReasons]
      : null;

    recipe.versionLabel = deriveVersionLabel({
      title: recipe.title,
      reason: selection.reason,
      subReasons: selection.subReasons,
      existing: recipesStore.recipesIndex,
    });
  }

  function cancelDuplication(): void {
    reasonModalOpen = false;
    if (sourceRecipeId) {
      navigateTo(recipeHref(sourceRecipeId, eventContextId));
      return;
    }
    navigate("/recipe");
  }
</script>

<!-- ============================================================================ -->
{#snippet navActions()}
  <div class="flex items-center gap-2">
    <!-- Save button -->
    <button
      onclick={save}
      disabled={isSaving || !isDirty || !duplicationReady}
      class="btn btn-primary btn-sm"
    >
      <Save class="h-4 w-4" />

      {isSaving ? "Sauvegarde..." : "Créer la recette"}
    </button>
  </div>
{/snippet}

<!-- TEMPLATE -->
<!-- ============================================================================ -->

<div
  class="max-w-9xl container mx-auto p-4 pb-[calc(5rem+var(--dock-h))]"
  in:fade
>
  <PageBack label={backLabel} go={goBack} disabled={isSaving} />

  {#if createForEvent && eventContext}
    <div class="mb-6">
      <EventRecipeShareBanner
        eventId={eventContext.id}
        eventName={eventContext.name}
        bind:checked={shareWithEvent}
      />
    </div>
  {/if}

  {#if !loaded}
    <div class="flex items-center justify-center py-20">
      <div class="loading loading-lg loading-spinner"></div>
    </div>
  {:else if recipe}
    <!-- Form -->
    <div class="space-y-6">
      <!-- Métadonnées de base -->
      <RecipeHeaderForm
        bind:recipe
        {recipeInfo}
        validationErrors={validationErrors.value}
        {canEdit}
      />

      <!-- Ingrédients et Préparation -->
      <RecipePrepaForm
        bind:recipe
        validationErrors={validationErrors.value}
        {canEdit}
      />

      <!-- Droits d'édition : collaborateurs seulement, enregistrés à la création -->
      <RecipeSharingForm
        bind:permissionWrite={recipe.permissionWrite}
        createdBy={recipe.createdBy}
        bind:eventIds={recipe.eventIds}
        {canEdit}
        isAuthor={true}
        showEvents={false}
      />
    </div>
  {/if}
</div>

{#if sourceRecipeId && recipe && !duplicationReason}
  <ForkReasonModal
    isOpen={reasonModalOpen}
    onClose={cancelDuplication}
    recipeTitle={recipe.title}
    existingVariants={sourceVariants}
    {sourceOwnedByCurrentUser}
    editSourceHref={sourceEditHref}
    confirmLabel="Continuer"
    onConfirm={handleDuplicateReason}
  />
{/if}

<!-- Guard de navigation pour modifications non sauvegardées -->
<UnsavedChangesGuard
  routeKey={sourceRecipeId
    ? `/recipe/${sourceRecipeId}/duplicate`
    : "/recipe/new"}
  shouldProtect={() => isDirty && !saveSuccessful}
  message="Vous avez des modifications non sauvegardées. Voulez-vous vraiment quitter ?"
/>

<!-- Suggestions de matériel détecté : la modale résout le save en attente -->
{#if pendingMaterielHints}
  <RecipeMaterielHintsModal
    suggestions={pendingMaterielHints}
    onResolve={resolveMaterielHints}
  />
{/if}
