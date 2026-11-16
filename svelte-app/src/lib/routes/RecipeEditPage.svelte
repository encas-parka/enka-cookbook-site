<script lang="ts">
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { locksService, type Lock as PbLock } from "$lib/services/pb-locks";
  import { navigate, navigateTo, route } from "$lib/router";
  import { Save, Lock, Copy, Trash2 } from "@lucide/svelte";
  import { onDestroy } from "svelte";
  import { fade } from "svelte/transition";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { statusBarStore } from "../stores/StatusBarStore.svelte";
  import RecipeHeaderForm from "$lib/components/recipeEdit/RecipeHeaderForm.svelte";
  import RecipePrepaForm from "$lib/components/recipeEdit/RecipePrepaForm.svelte";
  import RecipePermissionsManager from "$lib/components/recipeEdit/RecipePermissionsManager.svelte";
  import UnsavedChangesGuard from "$lib/components/ui/UnsavedChangesGuard.svelte";
  import PageBack from "$lib/components/ui/PageBack.svelte";
  import RecipeMetadata from "$lib/components/recipes/RecipeMetadata.svelte";
  import RecipeDeleteModal from "$lib/components/recipeEdit/RecipeDeleteModal.svelte";
  import {
    type RecipeFormState,
    type ValidationError,
    transformStoreDataToForm,
    createRecipeSnapshot,
    buildRecipeUpdatePayload,
    determineAllergensAndRegimes,
    validateRecipe,
    deleteRecipe,
  } from "./RecipeEditPage";
  import RecipeVariants from "../components/recipes/RecipeVariants.svelte";
  import { online } from "svelte/reactivity/window";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { recipeRevisionsStore } from "$lib/stores/RecipeRevisionsStore.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
  import {
    canEditRecipe,
    findEventsReferencingRecipe,
    hasMultiplePotentialEditors,
    resolveRecipeDeleteError,
    unlinkRecipeFromEvent,
  } from "$lib/recipes/recipe-event-sharing";
  import {
    eventRecipesHref,
    readEventContextId,
    recipeDuplicateHref,
    recipeHref,
  } from "$lib/recipes/recipe-links";
  import type { EnrichedEvent } from "$lib/types/events.d";

  // ============================================================================
  // INITIALISATION
  // ============================================================================

  const recipeId = $derived(route.params.uuid as string);

  // Contexte event : l'éditeur garde le repère de l'event d'origine.
  const eventContextId = $derived(readEventContextId());
  const eventContext = $derived(
    eventContextId ? eventsStore.getEventById(eventContextId) : null,
  );
  const backLabel = $derived(
    eventContext ? "Retour à l'événement" : "Retour à la recette",
  );

  // svelte-ignore state_referenced_locally
  if (!recipeId) {
    toastService.error("ID de recette manquant");
    navigate("/recipe");
    throw new Error("recipeId is required");
  }

  // ============================================================================
  // ÉTAT LOCAL
  // ============================================================================

  let recipe = $state<RecipeFormState | null>(null);
  let loaded = $state(false);
  let isLoading = $state(true);
  let isSaving = $state(false);

  // Verrou porté par la collection `locks` (locksService) : TTL `expiresAt`,
  // takeover de l'expiré, release idempotent. L'ancien champ recipes.lockedBy
  // est mort — retrait du schéma au cutover.
  let activeLock = $state<PbLock | null>(null);
  let lockedResourceId: string | null = null;
  let isAcquiringLock = $state(false);
  // Résolution du verrou : smart lock (contributeur unique, pas de verrou
  // posé) et tentative d'acquisition terminée (succès, refus ou panne).
  let smartLock = $state(false);
  let lockSettled = $state(false);
  // Latch « verrou d'autrui déjà vu » : passé par le gate, l'acquisition ne
  // repart plus seule au release (SSE) — le formulaire ne s'ouvre que par
  // le bouton, sur un re-chargement complet. C'est ce qui garantit des
  // données fraîches : jamais le form monté sur les données du montage.
  let hasBeenGated = $state(false);
  // Latch de libération : dès qu'on rend le verrou (save, suppression, sortie
  // sans sauvegarde, démontage), l'acquisition automatique ne doit plus
  // repartir sur l'événement SSE de libération — sinon le verrou est repris
  // après coup, alors que la page quitte l'édition.
  let lockReleased = $state(false);
  // Composant démonté : une acquisition en vol doit rendre le verrou au lieu
  // de démarrer un heartbeat que plus personne ne libérera.
  let isDestroyed = false;
  // Dernier détenteur vu (le nom disparaît du lock au release).
  let lastLockerName = $state("un autre utilisateur");
  let lockUnsub: (() => void) | null = null;
  let heartbeatInterval: any = null;
  let initialRecipeSnapshot = $state<string | null>(null);

  // Modal de suppression — avertissement (scan local) avant l'appel
  let showDeleteModal = $state(false);
  let isDeleting = $state(false);
  let deleteReferencingEvents = $state<EnrichedEvent[]>([]);
  let deleteError = $state<string | null>(null);

  // État de validation
  let validationErrors = $state<{ value: ValidationError }>({
    value: {},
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

  const isLockedByOthers = $derived.by(
    () => !!activeLock && activeLock.userId !== globalState.userId,
  );
  const isLockedByMe = $derived.by(
    () => !!activeLock && activeLock.userId === globalState.userId,
  );
  // isAcquiringLock ferme l'édition pendant l'acquisition : aucune fenêtre
  // éditable hors verrou (la refus du lock verrouille dès sa réponse).
  const canEdit = $derived(
    !!online.current &&
      !lockReleased &&
      !isLockedByOthers &&
      !isLoading &&
      !isAcquiringLock &&
      !isSaving,
  );
  // Droit réel (auteur, collaborateur, participant d'un event lié) — distinct
  // de l'ouverture du formulaire (verrou, réseau).
  const hasEditRight = $derived(canEditRecipe(recipe));
  // Suppression : créateur seul (`deleteRule`) — un éditeur d'event ne doit
  // pas voir l'action que le serveur refuserait.
  const isAuthor = $derived(
    !!recipe?.createdBy && recipe.createdBy === globalState.userId,
  );

  const lockedByUserName = $derived(
    activeLock?.userName || "un autre utilisateur",
  );

  // Machine à états de rendu (option A, gate bloquant) : le formulaire
  // n'est JAMAIS rendu sans verrou résolu en notre faveur — détenu par nous
  // ou smart lock. Pas de handover à chaud, donc pas de formulaire périmé.
  const pageState = $derived.by(() => {
    if (isLoading || isAcquiringLock) return "loading";
    if (isLockedByOthers) return "gate";
    if (isLockedByMe || smartLock) return "ready";
    if (!lockSettled) return "loading"; // acquisition en cours de résolution
    return "gate"; // échec d'acquisition sans état lisible : bloquer (fail-closed)
  });
  // Variante du gate : verrou d'autrui détenu (attente passive), verrou
  // parti (prêt à ouvrir le formulaire), ou résolution impossible.
  const gateVariant = $derived.by(() => {
    if (isLockedByOthers) return "held";
    if (hasBeenGated && !activeLock) return "released";
    return "unresolved";
  });
  const gateTitle = $derived.by(() => {
    if (gateVariant === "held") return "Édition en cours";
    if (gateVariant === "released") return "Édition terminée";
    return "Édition indisponible";
  });
  const gateMessage = $derived.by(() => {
    if (gateVariant === "held") {
      return `${lockedByUserName} modifie actuellement cette recette. Vous pouvez patienter sur cette page : le bouton d'édition apparaîtra dès que le verrou sera libéré.`;
    }
    if (gateVariant === "released") {
      return `L'édition par ${lastLockerName} est terminée et ses modifications sont enregistrées. Ouvrez le formulaire pour éditer à votre tour.`;
    }
    return "Impossible de vérifier le verrou d'édition. Vérifiez votre connexion puis réessayez.";
  });

  // Données de référence depuis RecipeDataStore
  const recipeInfo = $derived.by(() => ({
    materiel: recipeDataStore.materiel,
    categories: recipeDataStore.categories,
    regimes: recipeDataStore.regimes,
  }));

  // ============================================================================
  // AUTO-EFFECTS
  // ============================================================================

  // Charger la recette depuis le store
  $effect(() => {
    if (recipeId && !loaded && !isLoading) {
      return; // Déjà en cours de chargement
    }

    if (recipeId && loaded) {
      return; // Déjà chargé
    }

    if (recipeId && !loaded && isLoading) {
      recipesStore
        .getRecipeByUuid(recipeId)
        .then((data) => {
          if (data) {
            recipe = transformStoreDataToForm(data, {
              created: data.created,
              updated: data.updated ?? undefined,
              createdBy: data.createdBy ?? undefined,
            });
            loaded = true;
            isLoading = false;
            // Verrou : lecture initiale + souscription temps réel —
            // l'acquisition est pilotée par l'$effect réactif plus bas
            setupLockSubscription();
          } else {
            toastService.error("Recette introuvable");
            navigate("/recipe");
          }
        })
        .catch((error) => {
          reportReadError(error, { context: "RecipeEditPage.load" });
          navigate("/recipe");
        })
        .finally(() => {
          isLoading = false;
        });
    }
  });

  // Capturer le snapshot initial quand la recette est chargée
  $effect(() => {
    if (recipe && loaded && !initialRecipeSnapshot) {
      initialRecipeSnapshot = createRecipeSnapshot(recipe);
    }
  });

  // Latch : mémoriser le passage d'un verrou d'autrui (et son détenteur —
  // le nom disparaît du lock au release).
  $effect(() => {
    if (isLockedByOthers) {
      hasBeenGated = true;
      lastLockerName = lockedByUserName;
    }
  });

  // Acquérir le lock au montage si la page est chargée et le verrou libre.
  // Après un passage par le gate (hasBeenGated), plus d'acquisition
  // automatique : le gate annonce la fin du verrou (SSE) et le bouton
  // déclenche un re-cycle complet — le formulaire ne s'ouvre jamais sur
  // des données chargées avant l'édition d'autrui.
  $effect(() => {
    if (
      loaded &&
      !lockReleased &&
      !hasBeenGated &&
      !isLockedByOthers &&
      !isLockedByMe
    ) {
      acquireLock().catch((err) =>
        console.error("[RecipeEditPage] Auto-acquire lock failed:", err),
      );
    }
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      title: recipe?.title || "Édition de recette",
      actions: navActions,
    });
  });

  // ============================================================================
  // STATUS BAR (lock info)
  // ============================================================================

  $effect(() => {
    if (isLockedByOthers) {
      statusBarStore.setLockStatus({
        type: "locked-by-other",
        userName: lockedByUserName,
      });
    } else if (isLockedByMe) {
      statusBarStore.setLockStatus({ type: "locked-by-me" });
    } else {
      statusBarStore.setLockStatus(null);
    }
  });

  onDestroy(() => {
    isDestroyed = true;
    if (lockUnsub) {
      lockUnsub();
      lockUnsub = null;
    }
    stopHeartbeat();
    releaseLock();
    statusBarStore.clearLockStatus();
    window.removeEventListener("beforeunload", handleBeforeUnload);
  });

  function handleBeforeUnload(e: BeforeUnloadEvent) {
    if (isDirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  }

  $effect(() => {
    if (isDirty) {
      window.addEventListener("beforeunload", handleBeforeUnload);
    } else {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    }
  });

  function startHeartbeat() {
    stopHeartbeat();
    heartbeatInterval = setInterval(async () => {
      if (lockedResourceId && globalState.userId) {
        try {
          await locksService.acquireLock(
            lockedResourceId,
            globalState.userId,
            globalState.userName || "",
          );
        } catch (e) {
          console.error("[RecipeEditPage] Erreur heartbeat lock:", e);
        }
      }
    }, 240000); // 4 minutes (le lock expire à 7 min)
  }

  function stopHeartbeat() {
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
      heartbeatInterval = null;
    }
  }

  // ============================================================================
  // LOCK MANAGEMENT (locksService — collection `locks`)
  // ============================================================================

  /**
   * Lecture initiale du verrou + souscription temps réel. L'état local
   * `activeLock` est la seule source du badge : plus aucun aller-retour via
   * l'index des recettes (source des releases manquées au destroy).
   */
  async function setupLockSubscription(): Promise<void> {
    if (!recipeId) return;
    const resourceId = `recipe_${recipeId}`;
    // Lecture initiale best-effort : un échec (autocancel du SDK au remount
    // rapide, panne passagère) ne doit pas empêcher la souscription — le
    // temps réel fait foi pour la suite.
    try {
      const lock = await locksService.getLock(resourceId);
      if (!isDestroyed && !lockReleased) activeLock = lock;
    } catch (error) {
      console.warn("[RecipeEditPage] Lock initial illisible:", error);
    }
    try {
      const unsubscribe = await locksService.subscribeToLock(
        resourceId,
        (lock) => {
          if (!isDestroyed) activeLock = lock;
        },
      );
      // Le montage a été quitté pendant la souscription : ne pas laisser un
      // abonnement orphelin derrière le composant.
      if (isDestroyed || lockReleased) {
        unsubscribe();
        return;
      }
      lockUnsub = unsubscribe;
    } catch (error) {
      console.error("[RecipeEditPage] Erreur souscription lock:", error);
    }
  }

  async function acquireLock(): Promise<boolean> {
    if (
      isDestroyed ||
      lockReleased ||
      !recipeId ||
      !globalState.userId ||
      !recipe ||
      isAcquiringLock
    )
      return false;

    // Smart lock : aucun verrou si la recette n'a qu'un éditeur potentiel.
    // Un event lié ouvre l'écriture à tous ses participants, non énumérables
    // côté client — le verrou est alors obligatoire.
    if (!hasMultiplePotentialEditors(recipe)) {
      smartLock = true;
      console.log("ℹ️ Verrou ignoré (éditeur unique)");
      return true;
    }

    isAcquiringLock = true;
    try {
      const resourceId = `recipe_${recipeId}`;
      // Le service renvoie TOUJOURS l'état du verrou après tentative — on le
      // pose immédiatement : acquis ou pas, la page reflète qui détient le
      // verrou (statusBar + canEdit), sans attendre le SSE.
      const lock = await locksService.acquireLock(
        resourceId,
        globalState.userId,
        globalState.userName || "",
      );
      // L'édition a été quittée pendant l'acquisition : le verrou n'a plus de
      // propriétaire pour le libérer, il faut le rendre immédiatement.
      if (isDestroyed || lockReleased) {
        if (lock.userId === globalState.userId) {
          await locksService.releaseLock(resourceId, globalState.userId);
        }
        return false;
      }
      activeLock = lock;

      if (lock.userId === globalState.userId) {
        lockedResourceId = resourceId;
        startHeartbeat();
        console.log(`[RecipeEditPage] Lock acquis pour ${resourceId}`);
        return true;
      }
      // Verrou d'autrui : le gate bloque l'accès au formulaire.
      return false;
    } catch (error) {
      if (isDestroyed || lockReleased) return false;
      console.error("[RecipeEditPage] Erreur acquisition lock:", error);
      // L'échec peut masquer une prise concurrente (la règle update répond
      // 404 quand le verrou vient d'être repris par autrui) : relire l'état
      // réel du verrou avant quoi que ce soit — le gate suivra.
      try {
        activeLock = await locksService.getLock(`recipe_${recipeId}`);
      } catch {
        toastService.error("Impossible de vérifier le verrou de la recette");
      }
      return false;
    } finally {
      isAcquiringLock = false;
      lockSettled = true;
    }
  }

  async function releaseLock(): Promise<void> {
    // Une libération est définitive pour ce montage : l'événement SSE qui
    // remet `activeLock` à null ne doit pas relancer l'acquisition.
    lockReleased = true;
    const resourceIdToRelease = lockedResourceId;
    if (!resourceIdToRelease || !globalState.userId) return;

    // 1. Cleanup local IMMÉDIAT (synchrone) — rend le release idempotent
    //    quand onDestroy suit le release du save
    stopHeartbeat();
    lockedResourceId = null;

    // 2. Release serveur ; activeLock suivra par SSE
    try {
      await locksService.releaseLock(resourceIdToRelease, globalState.userId);
    } catch (error) {
      console.error("[RecipeEditPage] Erreur libération lock:", error);
    }
  }

  /**
   * Re-cycle complet depuis le gate : désabonner le verrou, repartir du
   * chargement (recette puis verrou puis acquisition). Le formulaire
   * n'étant jamais rendu sans verrou résolu, tout rechargement est frais
   * par construction — il n'existe aucun handover à chaud.
   */
  function retryAcquisition(): void {
    if (!recipeId) return;
    if (lockUnsub) {
      lockUnsub();
      lockUnsub = null;
    }
    stopHeartbeat();
    lockedResourceId = null;
    activeLock = null;
    smartLock = false;
    lockSettled = false;
    lockReleased = false;
    hasBeenGated = false;
    loaded = false;
    isLoading = true;
    recipe = null;
    initialRecipeSnapshot = null;
  }

  function goBack(): void {
    if (eventContext) {
      navigateTo(eventRecipesHref(eventContext.id));
      return;
    }
    navigate(`/recipe/${recipeId}`);
  }

  // ============================================================================
  // SAVE
  // ============================================================================

  async function save(): Promise<void> {
    if (!allowWrite()) return;
    if (!recipe || isSaving || !globalState.userId) return;

    const isValid = validateRecipe(recipe, validationErrors);
    if (!isValid) {
      return;
    }

    isSaving = true;
    const toastId = toastService.loading("Sauvegarde en cours...");

    try {
      // Déterminer les régimes automatiquement
      const { regimes } = determineAllergensAndRegimes(recipe.ingredients);

      // Identité et partage repartent tels que chargés : les gardes serveur
      // `:changed` refusent un update qui les réécrit.
      const recipeData = buildRecipeUpdatePayload(recipe, regimes);

      const updated = await recipesStore.updateRecipe(recipeId, recipeData);

      // Libérer le verrou — la consultation n'en a plus besoin
      await releaseLock();

      // Réinitialiser isDirty après sauvegarde réussie en recapturant le snapshot
      initialRecipeSnapshot = createRecipeSnapshot(recipe);

      // Le hook serveur vient d'ajouter une révision de contenu : le cache
      // d'historique de la fiche ne doit pas la manquer.
      recipeRevisionsStore.invalidate(recipeId);

      toastService.update(toastId, {
        state: "success",
        message: "Recette sauvegardée !",
      });

      // Rediriger vers la page de consultation, contexte event conservé
      navigateTo(recipeHref(recipeId, eventContextId));
    } catch (error) {
      if (error instanceof RecordWriteDeniedError) {
        // Perte d'accès en écriture : canal silencieux (ADR 0009 §4). La
        // copie locale reste lisible, la saisie reste dans le formulaire —
        // ni toast d'erreur, ni redirection.
        toastService.dismiss(toastId);
        console.warn("[RecipeEditPage] Sauvegarde refusée (droits):", error);
        return;
      }
      console.error("Erreur sauvegarde:", error);
      toastService.update(toastId, {
        state: "error",
        message: "Erreur lors de la sauvegarde",
      });
    } finally {
      isSaving = false;
      setTimeout(() => toastService.dismiss(toastId), 3000);
    }
  }

  // ============================================================================
  // DUPLICATE
  // ============================================================================

  function duplicate(): void {
    if (!recipe) return;
    // Le contexte event suit la duplication (geste retour et fiche après création)
    navigateTo(recipeDuplicateHref(recipeId, eventContextId));
  }

  // ============================================================================
  // DELETE
  // ============================================================================

  function confirmDelete(): void {
    deleteReferencingEvents = findEventsReferencingRecipe(recipeId);
    deleteError = null;
    showDeleteModal = true;
  }

  async function handleDelete(): Promise<void> {
    if (!allowWrite()) return;
    if (!recipeId) return;

    deleteError = null;
    isDeleting = true;

    try {
      await deleteRecipe(
        recipeId,
        async () => {
          // Libérer le verrou si on le détient
          if (isLockedByMe) {
            await releaseLock();
          }
        },
        (error) => resolveRecipeDeleteError(error, deleteReferencingEvents),
      );

      // Rediriger vers la liste des recettes après un court délai
      showDeleteModal = false;
      setTimeout(() => {
        navigate("/recipe");
      }, 1500);
    } catch (error) {
      // Le serveur reste autoritaire : la modale porte le message, elle
      // reste ouverte pour laisser l'utilisateur retirer la recette des menus.
      deleteError =
        resolveRecipeDeleteError(error, deleteReferencingEvents) ??
        "La recette n'a pas pu être supprimée. Réessayez.";
      console.error("Erreur lors de la suppression:", error);
    } finally {
      isDeleting = false;
    }
  }

  /**
   * Retrait d'un event lié (auteur seul). Une perte d'accès en écriture reste
   * silencieuse (copie locale conservée, ADR 0009).
   */
  async function handleUnlinkEvent(eventId: string): Promise<void> {
    if (!recipe?.id || !allowWrite()) return;
    try {
      const updated = await unlinkRecipeFromEvent(recipe.id, eventId);
      recipe.eventIds = updated.eventIds;
      toastService.success(
        "Événement retiré : ses participants ne peuvent plus modifier cette recette.",
      );
    } catch (error) {
      if (error instanceof RecordWriteDeniedError) {
        console.warn("[RecipeEditPage] Retrait d'événement refusé:", error);
        return;
      }
      reportActionError(error, { context: "RecipeEditPage.unlinkEvent" });
    }
  }
</script>

<!-- ============================================================================ -->
{#snippet navActions()}
  <div class="flex items-center gap-2">
    <!-- Duplicate button -->
    <button
      onclick={duplicate}
      disabled={!canEdit || isSaving}
      class="btn btn-soft btn-secondary btn-sm"
    >
      <Copy class="h-4 w-4" />
      <span class="hidden sm:inline">Créer une version alternative</span>
    </button>

    <!-- Save button -->
    <button
      onclick={save}
      disabled={!canEdit || isSaving || !isDirty}
      class="btn btn-accent btn-sm"
    >
      {#if isSaving}
        <span class="loading loading-xs loading-spinner text-primary"></span>
      {:else}
        <Save class="h-4 w-4" />
      {/if}
      <span class="hidden sm:inline"
        >{isSaving ? "Sauvegarde..." : "Sauvegarder"}</span
      >
    </button>
  </div>
{/snippet}

<!-- TEMPLATE -->
<!-- ============================================================================ -->

<div transition:fade class="max-w-9xl container mx-auto px-4 py-8">
  <PageBack label={backLabel} go={goBack} disabled={isSaving} />

  {#if pageState === "gate"}
    <!-- Gate bloquant : aucun formulaire rendu sans verrou résolu en notre
         faveur — l'écrasement de modifications concurrentes est impossible
         par construction. -->
    <div
      class="flex flex-col items-center justify-center gap-4 py-24 text-center"
    >
      <div class="bg-warning/20 rounded-full p-4">
        <Lock class="text-warning h-8 w-8" />
      </div>
      <h2 class="text-lg font-bold">{gateTitle}</h2>
      <p class="text-base-content/70 max-w-md">{gateMessage}</p>
      <div class="mt-2 flex gap-2">
        {#if gateVariant === "released"}
          <button class="btn btn-primary" onclick={retryAcquisition}>
            Éditer
          </button>
        {:else if gateVariant === "unresolved"}
          <button class="btn btn-primary" onclick={retryAcquisition}>
            Réessayer
          </button>
        {/if}
      </div>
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

      <!-- Permissions / Collaborateurs / Événements liés -->
      <RecipePermissionsManager
        bind:permissionWrite={recipe.permissionWrite}
        createdBy={recipe.createdBy}
        recipeId={recipe.id ?? recipeId}
        {canEdit}
        bind:eventIds={recipe.eventIds}
        {isAuthor}
        currentUserCanEdit={hasEditRight}
        onUnlinkEvent={handleUnlinkEvent}
      />

      <!-- Métadonnées système -->
      {#if recipe.created}
        <RecipeMetadata
          auteur={recipe.auteur}
          createdBy={recipe.createdBy}
          id={recipe.id ?? ""}
          createdAt={recipe.created}
          updatedAt={recipe.updated}
        />
      {/if}

      {#if recipeId}
        <div class="mt-8 print:hidden">
          <RecipeVariants {recipeId} />
        </div>
      {/if}

      <!-- Zone de danger - Suppression (auteur seul) -->
      {#if canEdit && isAuthor}
        <div
          class="alert border-error alert-soft alert-error max-md:alert-vertical mt-8 border"
        >
          <Trash2 class="h-5 w-5 shrink-0" />
          <div class="flex-1">
            <h4 class="font-bold">Zone de danger</h4>
            <p class="text-sm">
              La suppression d'une recette est irréversible. Une recette encore
              utilisée dans le menu d'un événement en cours ou à venir ne peut
              pas être supprimée : retirez-la d'abord de ses menus. Les versions
              alternatives créées à partir de cette recette ne seront pas
              supprimées.
            </p>
          </div>
          <button
            onclick={confirmDelete}
            disabled={isDeleting}
            class="btn btn-error btn-sm"
          >
            {isDeleting ? "Suppression..." : "Supprimer la recette"}
          </button>
        </div>
      {/if}

      <!-- Bouton flottant Sauvegarder (mobile uniquement) -->
      {#if isDirty && !isSaving}
        <button
          class="btn btn-accent btn-sm sticky bottom-2 shadow-lg {!globalState.isMobile &&
            'hidden'}"
          onclick={save}
          disabled={!canEdit || isSaving || !isDirty}
        >
          <Save class="mr-1 size-4" />
          Sauvegarder
        </button>
      {/if}
    </div>
  {:else}
    <div class="flex items-center justify-center py-20">
      <div class="loading loading-lg loading-spinner"></div>
    </div>
  {/if}
</div>

<!-- Guard de navigation pour modifications non sauvegardées -->
<UnsavedChangesGuard
  routeKey={`/recipe/${recipeId}/edit`}
  shouldProtect={() => isDirty && !isLockedByOthers}
  onLeaveWithoutSave={async () => {
    // Libérer le lock si on le détient
    if (isLockedByMe) {
      await releaseLock();
    }
  }}
  message="Vous avez des modifications non sauvegardées. Voulez-vous vraiment quitter ?"
/>

<!-- Modal de confirmation de suppression -->
<RecipeDeleteModal
  isOpen={showDeleteModal}
  recipeTitle={recipe?.title ?? ""}
  referencingEvents={deleteReferencingEvents}
  deleting={isDeleting}
  errorMessage={deleteError}
  onConfirm={handleDelete}
  onCancel={() => {
    showDeleteModal = false;
    deleteError = null;
  }}
/>
