<script lang="ts">
  import { recipesStore } from "$lib/stores/RecipesStore.svelte";
  import { recipeDataStore } from "$lib/stores/RecipeDataStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportReadError } from "$lib/utils/report-read-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { navigate, navigateTo, route, searchParams } from "$lib/router";
  import { Save, Lock, Copy, Trash2, Eye } from "@lucide/svelte";
  import { onDestroy, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { statusBarStore } from "../stores/StatusBarStore.svelte";
  import RecipeHeaderForm from "$lib/components/recipeEdit/RecipeHeaderForm.svelte";
  import RecipePrepaForm from "$lib/components/recipeEdit/RecipePrepaForm.svelte";
  import RecipeMaterielHintsModal from "$lib/components/recipeEdit/RecipeMaterielHintsModal.svelte";
  import { detectMissingMaterielHints } from "$lib/recipes/recipe-materiel-hints";
  import { mergeRecipeMaterielSelection } from "$lib/utils/recipe-materiel";
  import type { RecipeMaterielRef } from "$lib/types/recipe-materiel.types";
  import RecipeSharingForm from "$lib/components/recipeEdit/RecipeSharingForm.svelte";
  import RecipeEventContextBand from "$lib/components/recipeEdit/RecipeEventContextBand.svelte";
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
  import { normalizeAllIngredients } from "$lib/recipes/ingredient-normalization";
  import RecipeVariants from "../components/recipes/RecipeVariants.svelte";
  import RecipeEstimatesSection from "$lib/components/recipes/RecipeEstimatesSection.svelte";
  import { RecipeEstimatesStore } from "$lib/recipes/recipe-estimates-store.svelte";
  import { scrollToAnchor } from "$lib/recipes/recipe-anchors";
  import {
    estimateBlockReason,
    estimateRunSignature,
    type EstimateRun,
  } from "$lib/recipes/recipe-estimates-run";
  import { online } from "svelte/reactivity/window";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { recipeRevisionsStore } from "$lib/stores/RecipeRevisionsStore.svelte";
  import { RecordWriteDeniedError } from "$lib/db-sync/pb-sync";
  import { ResourceLockedError } from "$lib/services/pb-locks";
  import {
    canEditRecipe,
    ensureRecipeInEventMenu,
    findEventsReferencingRecipe,
    hasMultiplePotentialEditors,
    resolveRecipeDeleteError,
  } from "$lib/recipes/recipe-event-sharing";
  import {
    eventRecipesHref,
    readEventContextId,
    recipeDuplicateHref,
    recipeHref,
  } from "$lib/recipes/recipe-links";
  import { createEditLock, type EditLock } from "$lib/locks/edit-lock.svelte";
  import type { EnrichedEvent } from "$lib/types/events.d";
  import type { RecettesTypeR } from "$lib/types/recipes.types";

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

  // Le bail possède l'observation SSE, le heartbeat et le release ; la page ne
  // garde que ses politiques (gate, latch de libération, auto-begin une fois).
  // `resourceId` est figé : le wrapper {#key} remonte la page au changement d'id.
  const resourceId = `recipe_${untrack(() => recipeId)}`;

  // État de partage persisté au chargement : il fige la nature du bail. Un
  // collaborateur ou un lien ajouté au brouillon ne change pas l'état serveur
  // avant le save ; un rekey prématuré basculerait la page en verrou réseau
  // pour une modification non enregistrée (ADR 0018). Déclaré avant le bail :
  // `createEditLock` lit `enabled()` dès sa construction.
  let persistedRights = $state.raw<{
    permissionWrite: string[] | null;
    eventIds: string[] | null;
  } | null>(null);

  let lock = $state.raw<EditLock>(createLock());

  // Un SSE libre après end() ne doit jamais relancer l'acquisition : ce latch
  // est une politique de page, pas un invariant du bail.
  let lockReleased = $state(false);
  // Latch « verrou d'autrui déjà vu » : après le gate, seule l'action explicite
  // relance, sur un re-chargement complet (données fraîches garanties).
  let hasBeenGated = $state(false);
  // Dernier détenteur vu : le nom disparaît du lock au release.
  let lastLockerName = $state("un autre utilisateur");
  let initialRecipeSnapshot = $state<string | null>(null);

  // Un begin() est-il encore en vol ? Appelé avant le first begin, il reste un
  // booléen ordinaire : aucun effet ne doit en dépendre.
  let unmounted = false;
  let unmountClosed = false;
  let pendingBegin: Promise<boolean> | null = null;
  // Drapeau de page non réactif, posé AVANT le premier begin() : la résolution
  // du bail (acquiring/error) ne doit jamais rejouer l'auto-acquisition.
  let autoBeginConsumed = false;
  // Observation de référence au moment de la libération : toute évolution
  // postérieure est étrangère à la session terminée et justifie de détruire
  // le bail (côté service : une souscription tardive s'annule alors).
  let observationAtRelease: string | null = null;

  // Modal de suppression — avertissement (scan local) avant l'appel
  let showDeleteModal = $state(false);
  let isDeleting = $state(false);
  let deleteReferencingEvents = $state<EnrichedEvent[]>([]);
  let deleteError = $state<string | null>(null);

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
  // Garde d'invocation pendant l'attente de la modale (double-clic, re-entrée).
  let saveInFlight = false;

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

  // Après une libération (ou un échec d'acquisition), l'observation continue
  // de vivre dans le bail mais la page ne doit plus afficher l'état d'autrui :
  // la sortie d'édition est définitive pour ce montage. Le retry remet ce latch
  // à faux et reconstruit le bail.
  // L'observation est la vérité de la ressource : un SSE libre rend la page
  // éditable même si le bail clos porte encore l'état « other » de sa session
  // précédente. Le latch interdit la reprise automatique, pas l'affichage.
  const isLockedByOthers = $derived(
    !lockReleased && lock.observation.state === "other",
  );
  // Droit réel (auteur, collaborateur, participant d'un event lié) — distinct
  // de l'ouverture du formulaire (verrou, réseau).
  const hasEditRight = $derived(canEditRecipe(recipe));
  // Le formulaire n'est éditable que sous bail : aucune fenêtre d'écriture
  // hors verrou, même si un chemin futur appelle save() directement.
  const canEdit = $derived(
    !!online.current &&
      lock.lease.held &&
      hasEditRight &&
      !isLoading &&
      !isSaving,
  );
  // Suppression : créateur seul (`deleteRule`) — un éditeur d'event ne doit
  // pas voir l'action que le serveur refuserait.
  const isAuthor = $derived(
    !!recipe?.createdBy && recipe.createdBy === globalState.userId,
  );

  const lockedByUserName = $derived(
    lock.observation.holderName || lastLockerName,
  );

  // Gate bloquant : le formulaire n'est JAMAIS rendu sans bail résolu en notre
  // faveur. Observation non résolue + bail au repos = chargement ; error/other
  // = gate, sans aucune reprise automatique.
  const pageState = $derived.by(() => {
    if (isLoading || lock.lease.acquiring) return "loading";
    if (lock.lease.held) return "ready";
    if (lock.lease.state === "idle" && lock.observation.state === "unknown") {
      return "loading";
    }
    return "gate";
  });
  // Le latch ne fige QUE l'affichage « Édition en cours » : tant que
  // hasBeenGated est posé, un SSE libre garde la reprise explicite « Éditer ».
  const gateVariant = $derived.by(() => {
    if (isLockedByOthers) return "held";
    if (hasBeenGated && lock.observation.state === "free") return "released";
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
            persistedRights = {
              permissionWrite: data.permissionWrite
                ? [...data.permissionWrite]
                : null,
              eventIds: data.eventIds ? [...data.eventIds] : null,
            };
            recipe = transformStoreDataToForm(data, {
              created: data.created,
              updated: data.updated ?? undefined,
              createdBy: data.createdBy ?? undefined,
            });
            loaded = true;
            isLoading = false;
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

  // Mémoriser le passage d'un verrou d'autrui (et son détenteur).
  $effect(() => {
    if (isLockedByOthers) {
      hasBeenGated = true;
      lastLockerName = lockedByUserName;
    }
  });

  // Une seule tentative auto par montage : le drapeau est posé AVANT begin().
  // Cet effet ne lit ni lease.acquiring ni lease.error — c'était la boucle Q9.
  $effect(() => {
    if (!loaded || isLoading || hasBeenGated || autoBeginConsumed) return;
    autoBeginConsumed = true;
    void beginSession();
  });

  $effect(() => {
    if (!lockReleased) {
      observationAtRelease = null;
      return;
    }
    const state = lock.observation.state;
    if (observationAtRelease === null) {
      observationAtRelease = state;
      return;
    }
    if (state !== observationAtRelease) lock.destroy();
  });

  // ============================================================================
  // ESTIMATIONS NUTRITION ET COÛT — génération à la demande
  // ============================================================================

  /**
   * Une passe n'est déclenchée que par un clic. Le store n'est pas un
   * observateur : son `loading` initial (vrai dès la construction) ne doit
   * jamais atteindre la section, qui afficherait un squelette sans calcul.
   * La page ne transmet `loading`/`refreshing` qu'autour d'une passe.
   */
  const estimatesStore = new RecipeEstimatesStore();
  /** Dernière passe : couverts figés et empreinte prise au clic. */
  let estimateRun = $state<EstimateRun | null>(null);
  let generating = $state(false);

  const estimateBlock = $derived(
    recipe
      ? estimateBlockReason(recipe.ingredients, recipe.plate)
      : "no-ingredients",
  );

  /** Les entrées ont bougé depuis la passe : les chiffres affichés sont périmés. */
  const estimatesStale = $derived(
    recipe !== null &&
      estimateRun !== null &&
      estimateRunSignature(recipe.ingredients, recipe.plate) !==
        estimateRun.signature,
  );

  const canGenerateEstimate = $derived(
    recipe !== null && estimateBlock === null && !generating,
  );

  /**
   * Lance une passe sur l'état courant du formulaire.
   *
   * Les quantités normalisées sont recalculées sur une copie : au moment du
   * clic, `normalizedQuantity`/`normalizedUnit` datent du dernier
   * `validateRecipe` et ne suivent pas la saisie. Le calcul reçoit donc
   * exactement ce que la sauvegarde écrirait.
   */
  async function generateEstimates(): Promise<void> {
    const source = recipe;
    if (!source || !canGenerateEstimate) return;

    const plate = source.plate;
    // Empreinte prise au clic : une saisie pendant l'attente rend la passe
    // immédiatement périmée, ce qui est la vérité.
    const signature = estimateRunSignature(source.ingredients, plate);

    generating = true;
    try {
      await estimatesStore.load(
        normalizeAllIngredients(source.ingredients),
        plate,
      );
      estimateRun = { plate, signature };
    } finally {
      generating = false;
    }
  }

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      title: recipe?.title || "Édition de recette",
      actions: navActions,
    });
  });

  // `?focus=sharing` : descend une seule fois, quand le formulaire existe (le
  // bail est acquis). Un hash seul serait fragile : la section n'est rendue
  // qu'après l'acquisition du bail.
  let focusConsumed = false;
  $effect(() => {
    if (focusConsumed || pageState !== "ready") return;
    focusConsumed = true;
    if (searchParams.get("focus") !== "sharing") return;

    const target = document.getElementById("recipe-sharing");
    if (!target) return;
    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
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
    } else if (lock.lease.held && lock.observation.state === "mine") {
      statusBarStore.setLockStatus({ type: "locked-by-me" });
    } else {
      statusBarStore.setLockStatus(null);
    }
  });

  onDestroy(() => {
    unmounted = true;
    resolveMaterielHints(null);
    if (pendingBegin) {
      void pendingBegin.then(closeAfterUnmount, closeAfterUnmount);
    } else {
      closeAfterUnmount();
    }
    lockReleased = true;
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

  // Reprise de visibilité : revalide le bail avant toute écriture. `refresh()`
  // est idempotent (no-op si le dernier heartbeat est récent) ; au-delà du TTL,
  // il découvre un takeover et ferme la session.
  $effect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void lock.refresh();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  });

  // ============================================================================
  // LOCK MANAGEMENT — bail d'édition
  // ============================================================================

  function createLock(): EditLock {
    return createEditLock({
      resourceId,
      userId: () => globalState.userId,
      userName: () => globalState.userName || "",
      // Nature figée sur l'état persisté au chargement : le brouillon ne
      // rekey pas, et une recette mono-éditeur reste en smart lock même si
      // l'auteur ajoute un lien avant de sauvegarder.
      enabled: () =>
        !!persistedRights && hasMultiplePotentialEditors(persistedRights),
    });
  }

  function closeAfterUnmount(): void {
    if (unmountClosed) return;
    unmountClosed = true;
    // end() ferme localement avant le réseau : destroy() ne voit plus de bail
    // tenu/en vol et n'enfile pas de second release.
    void lock.end();
    lock.destroy();
  }

  async function beginSession(): Promise<void> {
    const begun = lock.begin();
    pendingBegin = begun;
    let acquired: boolean;
    try {
      acquired = await begun;
    } finally {
      if (pendingBegin === begun) pendingBegin = null;
    }
    // Une acquisition résolue après le démontage est rendue par le bail ; la
    // page ne décide plus rien (closeAfterUnmount s'en charge).
    if (unmounted) return;
    if (!acquired && lock.lease.state === "error") {
      // Échec technique : seule la réconciliation reste possible ; le latch
      // gèle la réaffichage tardif d'un tiers. Seul le retry le relève.
      lockReleased = true;
    }
  }

  /** Ferme la session ; le latch de page gèle toute reprise automatique. */
  async function endHeldSession(): Promise<void> {
    const token = lock.token();
    if (!token || !lock.holds(token)) return;
    lockReleased = true;
    await lock.end();
  }

  /**
   * Re-cycle complet depuis le gate : une nouvelle instance de bail ré-arme
   * l'observation (T1 ne souscrit qu'une fois par instance), l'ancienne est
   * détruite (désinscription). Le formulaire n'étant jamais rendu sans bail,
   * tout rechargement est frais par construction.
   */
  function retryAcquisition(): void {
    if (!recipeId) return;
    lock.destroy();
    pendingBegin = null;
    lock = createLock();
    persistedRights = null;
    autoBeginConsumed = false;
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
    if (!recipe || isSaving || !globalState.userId) return;
    if (!allowWrite()) return;

    saveInFlight = true;
    try {
      const isValid = validateRecipe(recipe, validationErrors);
      if (!isValid) {
        return;
      }

      const continueSave = await resolveMaterielHintsBeforeSave();
      if (!continueSave) return;
      // L'attente de la modale a pu démonter la page ou fermer la session.
      if (unmounted || isSaving || !allowWrite() || !recipe) return;

      await performSave();
    } finally {
      saveInFlight = false;
    }
  }

  async function performSave(): Promise<void> {
    const currentRecipe = recipe;
    if (!currentRecipe) return;
    // Revalide un bail potentiellement expiré (onglet en veille) avant de
    // capturer le jeton : un refresh qui découvre autrui ferme la session.
    await lock.refresh();
    // Jeton capturé avant toute écriture : un bail rendu pendant un await
    // n'interdit plus d'écrire, même si un chemin appelle save() hors UI.
    const token = lock.token();
    if (!token || !lock.holds(token)) return;

    isSaving = true;
    const toastId = toastService.loading("Sauvegarde en cours...");

    try {
      // Déterminer les régimes automatiquement
      const { regimes } = determineAllergensAndRegimes(
        currentRecipe.ingredients,
      );

      // Le payload porte le contenu et le partage du brouillon : l'auteur y
      // persiste ses changements de `permissionWrite`/`eventIds` ; un
      // non-auteur les renvoie inchangés (gardes serveur `:changed`).
      const recipeData = buildRecipeUpdatePayload(currentRecipe, regimes);

      // Menu d'abord : chaque event nouvellement lié doit référencer la
      // recette avant l'update. Un event verrouillé annule le save avant
      // toute écriture de droits ; le formulaire reste intact.
      const persistedEventIds = new Set(persistedRights?.eventIds ?? []);
      const newEventIds = (currentRecipe.eventIds ?? []).filter(
        (eventId) => !persistedEventIds.has(eventId),
      );
      try {
        for (const eventId of newEventIds) {
          await ensureRecipeInEventMenu(
            eventId,
            currentRecipe.id ?? recipeId,
            (currentRecipe.typeR || "autre") as RecettesTypeR,
          );
        }
      } catch (error) {
        if (error instanceof ResourceLockedError) {
          toastService.update(toastId, {
            state: "error",
            message: `Événement en cours d'édition par ${error.holderName} — les droits n'ont pas été enregistrés. Réessayez dans un instant.`,
          });
          return;
        }
        throw error;
      }

      const updated = await recipesStore.updateRecipe(recipeId, recipeData);
      if (!lock.holds(token)) {
        // L'écriture est acquise côté serveur ; le bail a pu mourir pendant
        // l'aller-retour (takeover). On termine la session et on navigue pour
        // ne pas laisser un dirty fictif et un toast orphelin.
        console.warn(
          "[RecipeEditPage] Bail perdu pendant la sauvegarde — écriture acquise",
        );
      }

      // Libérer le verrou — la consultation n'en a plus besoin.
      lockReleased = true;
      await lock.end();

      // Réinitialiser isDirty après sauvegarde réussie en recapturant le snapshot
      initialRecipeSnapshot = createRecipeSnapshot(currentRecipe);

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
        // Perte d'accès en écriture : canal silencieux (ADR 0009 — canal par information). Le
        // verrou n'a plus de raison d'être tenu — le heartbeat le
        // renouvellerait sans fin ; la copie locale reste lisible.
        lockReleased = true;
        await lock.end();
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
    // Le formulaire n'est rendu que sous bail : pas de bail, pas de suppression.
    const token = lock.token();
    if (!token || !lock.holds(token)) return;

    deleteError = null;
    isDeleting = true;

    try {
      // Le bail ferme avant l'écriture (smart lock : end() est un no-op réseau).
      await endHeldSession();
      if (unmounted) return;

      await deleteRecipe(recipeId, undefined, (error) =>
        resolveRecipeDeleteError(error, deleteReferencingEvents),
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
      <span>Version alternative</span>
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
      <span>{isSaving ? "Sauvegarde..." : "Sauvegarder"}</span>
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
      <!-- Contexte event : ce que le save fera du lien d'origine. -->
      <RecipeEventContextBand
        {eventContext}
        recipeId={recipe.id ?? recipeId}
        persistedEventIds={persistedRights?.eventIds ?? null}
        draftEventIds={recipe.eventIds}
        {isAuthor}
      />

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
      >
        {#snippet headerAction()}
          <!-- Découvrabilité : la carte d'estimation est plus bas dans la page. -->
          <a
            href="#recipe-estimates"
            class="btn btn-link btn-sm"
            onclick={(event) => scrollToAnchor("recipe-estimates", event)}
          >
            <Eye class="size-4" aria-hidden="true" />
            Estimation nutrition et coût
          </a>
        {/snippet}
      </RecipePrepaForm>

      <!-- Estimations nutrition et coût : générées à la demande, sur l'état du
           formulaire — pas sur la version enregistrée. Les couverts du calcul
           sont figés au clic ; les modifier rend l'estimation périmée. -->
      <RecipeEstimatesSection
        nutrition={estimatesStore.nutrition}
        price={estimatesStore.price}
        loading={generating && !estimatesStore.hasAny}
        refreshing={generating && estimatesStore.hasAny}
        nutritionError={estimatesStore.nutritionError}
        priceError={estimatesStore.priceError}
        totals={estimateRun
          ? estimatesStore.totalsFor(estimateRun.plate)
          : null}
        onRetry={generateEstimates}
        servings={estimateRun?.plate ?? 1}
        stale={estimatesStale}
        description="Calculée sur les modifications en cours, pas sur la version enregistrée."
      >
        {#snippet headerAction()}
          <div class="flex flex-col items-end gap-1">
            <button
              type="button"
              class="btn btn-sm {estimatesStale
                ? 'btn-warning'
                : 'btn-secondary'}"
              disabled={!canGenerateEstimate}
              onclick={generateEstimates}
              data-role="estimates-generate"
              aria-describedby={estimateBlock
                ? "recipe-estimates-block"
                : undefined}
            >
              {#if generating}
                <span
                  class="loading loading-xs loading-spinner"
                  aria-hidden="true"
                ></span>
              {/if}
              {estimateRun ? "Recalculer" : "Générer l'estimation"}
            </button>
            {#if estimateBlock}
              <p
                id="recipe-estimates-block"
                class="text-base-content/70 max-w-64 text-right text-xs"
                data-role="estimates-block-reason"
              >
                {estimateBlock === "no-plate"
                  ? "Renseignez le nombre de couverts pour générer l'estimation."
                  : "Ajoutez des ingrédients avec leur quantité pour générer l'estimation."}
              </p>
            {/if}
          </div>
        {/snippet}

        {#snippet emptyState()}
          <p class="text-base-content/70 text-sm">
            {estimateRun
              ? "Aucune donnée nutritionnelle ni de prix n'est disponible pour ces ingrédients."
              : "Aucune estimation n'a encore été calculée."}
          </p>
        {/snippet}
      </RecipeEstimatesSection>

      <!-- Droits d'édition : brouillon local, persisté au save -->
      <RecipeSharingForm
        bind:permissionWrite={recipe.permissionWrite}
        createdBy={recipe.createdBy}
        recipeId={recipe.id ?? recipeId}
        recipeTitle={recipe.title}
        recipeTypeR={recipe.typeR || undefined}
        {canEdit}
        bind:eventIds={recipe.eventIds}
        {isAuthor}
      />

      <!-- Métadonnées système -->
      {#if recipe.created}
        <RecipeMetadata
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
    await endHeldSession();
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

<!-- Suggestions de matériel détecté : la modale résout le save en attente -->
{#if pendingMaterielHints}
  <RecipeMaterielHintsModal
    suggestions={pendingMaterielHints}
    onResolve={resolveMaterielHints}
  />
{/if}
