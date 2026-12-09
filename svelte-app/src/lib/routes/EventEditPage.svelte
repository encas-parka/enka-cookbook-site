<script lang="ts">
  import EventMealCard from "$lib/components/eventEdit/EventMealCard.svelte";
  import PermissionsManager from "$lib/components/PermissionsManager.svelte";

  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { getContributors } from "$lib/utils/event-stats-helpers";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import type { EventMeal, EventMealRecipe } from "$lib/types/events";
  import type { RecettesTypeR } from "$lib/types/recipes.types";
  import { getRecipeTypeColor } from "$lib/utils/recipeUtils";

  import {
    Calendar,
    Plus,
    Save,
    Lock as LockIcon,
    PencilLine,
    CheckCircle2,
    Clock,
    AlertTriangle,
    Users,
    Info,
    ChefHat,
    CalendarPlus,
    XCircle,
    Download,
    Settings2,
    Trash2,
  } from "@lucide/svelte";
  import { nanoid } from "nanoid";
  import { flip } from "svelte/animate";
  import { onDestroy, untrack } from "svelte";
  import EventStats from "../components/EventStats.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import { formatDateRange } from "$lib/utils/date-helpers";
  import { navBarStore } from "../stores/NavBarStore.svelte";
  import { createEditLock } from "$lib/locks/edit-lock.svelte";
  import { statusBarStore } from "../stores/StatusBarStore.svelte";
  import UnsavedChangesGuard from "../components/ui/UnsavedChangesGuard.svelte";
  import Fieldset from "../components/ui/Fieldset.svelte";
  import LeftPanel from "../components/ui/LeftPanel.svelte";
  import PageContent from "../components/ui/PageContent.svelte";
  import ConfirmModal from "../components/ui/ConfirmModal.svelte";
  import HelpAction from "../components/ui/HelpAction.svelte";
  import InfoCollapse from "../components/ui/InfoCollapse.svelte";
  import BadgeEventStatus from "../components/ui/BadgeEventStatus.svelte";
  import AssignDateModal from "../components/eventEdit/AssignDateModal.svelte";
  import { recipesStore } from "../stores/RecipesStore.svelte";
  import { recipeDisplayName } from "$lib/recipes/recipe-version-label";
  import { online } from "svelte/reactivity/window";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import ExportButton from "$lib/components/ui/ExportButton.svelte";
  import type { ExportEntry } from "$lib/components/ui/export-entry";

  // ============================================================================
  // PROPS & INITIALISATION
  // ============================================================================

  import { route } from "$lib/router";
  import { slide } from "svelte/transition";

  // Rendre eventId entièrement réactif aux changements de params
  const eventId = $derived(route.params.id ?? "");

  // Ressource fixe pour ce montage : le wrapper {#key route.params.id} remonte
  // la page au changement d'id. L'observation et le bail vivent ici, pas dans
  // un effet de page keyé à la main.
  const lock = createEditLock({
    resourceId: `event_${untrack(() => eventId)}`,
    userId: () => globalState.userId,
    userName: () => globalState.userName || "",
    enabled: () => true,
  });

  // Shadow Draft permanent (jamais null)
  // NOTE: meals est un $state brut (non trié) pour permettre les mutations
  let meals = $state<EventMeal[]>([]);
  let eventName = $state("");
  let description = $state("");
  let status = $state<
    "proposition" | "confirmed" | "canceled" | "archive" | "local"
  >("proposition");
  let minContrib = $state<number>(1);

  // Meals sans date (recettes à planifier)
  const undatedMeals = $derived(meals.filter((m) => m.date === ""));

  // Meals datés triés par date (pour l'affichage)
  const sortedDatedMeals = $derived(
    [...meals.filter((m) => m.date !== "")].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    ),
  );

  // Meals triés : datés en premier (triés par date), puis non-datés
  const sortedMeals = $derived([...sortedDatedMeals, ...undatedMeals]);

  // État UI
  let isBusy = $state(false); // Quand on sauvegarde (maître)
  let unmounted = false;
  let pendingBegin: Promise<boolean> | null = null;
  let editingMealIndex = $state<string | null>(null);
  let editingTitle = $state(false);

  let editingDescription = $state(false);

  // États des modales de confirmation
  let showConfirmStatusModal = $state(false);
  let showCancelStatusModal = $state(false);
  let showCancelEditModal = $state(false);

  // Assignation de date (recettes à planifier)
  let showAssignDateModal = $state(false);
  let assigningRecipe = $state<{
    mealId: string;
    recipeUuid: string;
    typeR: RecettesTypeR;
    sourceHasDate: boolean;
  } | null>(null);

  // Meals datés pour le modal (exclut le meal source si on réassigne depuis un meal daté)
  const modalDatedMeals = $derived.by(() => {
    const assigning = assigningRecipe;
    if (assigning?.sourceHasDate) {
      return sortedDatedMeals.filter((m) => m.id !== assigning.mealId);
    }
    return sortedDatedMeals;
  });

  // isDirty est calculé par comparaison avec currentEvent (la référence)
  const isDirty = $derived.by(() => {
    if (eventName === "" && meals.length === 0) return false;
    if (!isInitialised || !currentEvent) return false;

    // Comparaison des valeurs scalaires
    if (eventName !== currentEvent.name) return true;
    if (description !== (currentEvent.description || "")) return true;
    if (status !== currentEvent.status) return true;
    if (minContrib !== (currentEvent.minContrib || 1)) return true;

    // Comparaison structurelle des meals
    const currentMeals = currentEvent.meals || [];
    if (meals.length !== currentMeals.length) return true;

    // Comparer chaque meal via une signature légère (id, date, guests, recipes)
    const mealSig = (m: EventMeal) => ({
      id: m.id,
      date: m.date,
      guests: m.guests,
      recipes: m.recipes?.map((r) => [
        r.recipeUuid,
        r.typeR,
        r.plates,
        r.hasOwnPlatesNb,
      ]),
    });

    if (
      JSON.stringify(meals.map(mealSig)) !==
      JSON.stringify(currentMeals.map(mealSig))
    )
      return true;

    return false;
  });

  /**
   * Ouvre une session d'édition : le bail possède l'acquisition, le heartbeat
   * et la libération. Un refus laisse la page consultable ; seul un nouveau
   * geste (bouton « Réessayer » ou champ d'édition) relance `begin()`.
   */
  async function startEditing(): Promise<boolean> {
    if (lock.lease.held) return true;
    if (!globalState.userId || unmounted) return false;

    if (pendingBegin) return pendingBegin;
    const begun = lock.begin();
    pendingBegin = begun;
    void begun
      .then((acquired) => {
        if (unmounted) return;
        if (acquired) {
          scheduleAutoSave();
        } else {
          toastService.warning(
            lock.observation.holderName
              ? `Cet événement est en cours de modification par ${lock.observation.holderName}`
              : "Impossible d'obtenir le verrou de l'événement",
          );
        }
      })
      .finally(() => {
        if (pendingBegin === begun) pendingBegin = null;
      });
    return begun;
  }

  // ============================================================================
  // DERIVED STATES
  // ============================================================================

  // currentEvent directement depuis eventsStore
  const currentEvent = $derived(eventsStore.getEventById(eventId));

  // Le wrapper {#key} garantit un montage par event : l'id est fixe pour ce
  // bail, il n'y a plus d'init à rékeyer ni de cleanup manuel à déclencher.
  const isInitialised = $derived(!!currentEvent);

  // DONNÉES RÉACTIVES DÉRIVÉES EN LECTURE SEULE (Single Source of Truth depuis currentEvent)
  // Note: eventName est maintenant un $state local (shadow draft), pas un $derived
  const contributors = $derived(getContributors(currentEvent));

  const isAcquiringLock = $derived(lock.lease.acquiring);
  // Le mode édition inline est le reflet du bail : l'autosave ne le ferme pas,
  // `end()` (save manuel, annulation, sortie) le ferme localement avant réseau.
  const isEditing = $derived(lock.lease.held);
  const isLockedByMe = $derived(lock.lease.held);
  const isLockedByOthers = $derived(
    lock.observation.state === "other" || lock.lease.state === "other",
  );
  const isLockError = $derived(lock.lease.state === "error");
  const canEdit = $derived(
    // Mode normal : permissions + en ligne + verrou non confisqué. On ne
    // désactive pas pendant l'acquisition ou l'autosave : couper le DOM sous
    // le focus ferait perdre la frappe ; les écritures restent gardées par
    // le jeton du bail (`saveEventData`).
    !!online.current &&
      eventsStore.canUserEditEvent(eventId, globalState.userId || "") &&
      !isLockedByOthers &&
      !isLockError,
  );

  const lockedByUserName = $derived(
    lock.observation.holderName || "un autre utilisateur",
  );

  // ============================================================================
  // SYNCHRONISATION UNIDIRECTIONNELLE (SHADOW DRAFT)
  // ============================================================================

  $effect(() => {
    // Guard 1: currentEvent pas encore chargé
    if (!currentEvent) {
      console.log("[Sync] Guard 1 - Pas de currentEvent");
      return;
    }

    // Guard 2: composant pas initialisé
    if (!isInitialised) {
      console.log("[Sync] Guard 2 - Pas initialisé");
      return;
    }

    // Guard 3: déjà en édition (ne pas écraser les modifications)
    // ✅ IMPORTANT: Toujours permettre la PREMIÈRE sync (shadow draft vide)
    if (isEditing && eventName !== "") {
      console.log(
        "[Sync] Guard 3 - Mode édition actif, pas de sync (shadow draft déjà peuplé)",
      );
      return; // Déjà édité avec des données, ne pas écraser
    }

    // Synchronisation automatique (preview OU première sync démo)
    untrack(() => {
      const oldEventName = eventName;
      const oldMealsCount = meals.length;

      meals = $state.snapshot(currentEvent.meals || []);
      eventName = currentEvent.name || "";
      description = currentEvent.description || "";
      status = currentEvent.status || "proposition";
      minContrib = currentEvent.minContrib || 1;

      // console.log("🔄 Shadow draft synchronisé depuis currentEvent", {
      //   oldEventName,
      //   newEventName: eventName,
      //   oldMealsCount,
      //   newMealsCount: meals.length,
      // });
    });
  });

  // ============================================================================
  // NAVBAR CONFIGURATION
  // ============================================================================

  $effect(() => {
    navBarStore.setConfig({
      actions: navActions,
      // Barre mobile : export en outline, l'accent reste au CTA d'enregistrement.
      dockActions,
      hasUnsavedChanges: isDirty && !isLockedByOthers,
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

  // ============================================================================
  // FIN DE SESSION — le bail ferme localement avant le réseau
  // ============================================================================

  onDestroy(() => {
    unmounted = true;
    if (autoSaveTimeout) {
      clearTimeout(autoSaveTimeout);
      autoSaveTimeout = null;
    }
    lock.destroy();
    statusBarStore.clearLockStatus();
  });

  // ============================================================================
  // SAUVEGARDE
  // ============================================================================

  function validateEventData() {
    if (!eventName.trim()) {
      return {
        isValid: false,
        errorMessage: "Veuillez renseigner le nom de l'événement",
      };
    }

    if (meals.length === 0) {
      return {
        isValid: false,
        errorMessage: "Veuillez ajouter au moins un repas",
      };
    }

    // Vérification des doublons
    const allDatesValidation = meals.map((m) => m.date);
    const duplicatedDates = allDatesValidation.filter(
      (date, index, self) => self.indexOf(date) !== index,
    );

    if (duplicatedDates.length > 0) {
      const duplicatedDatesFormatted = duplicatedDates.map((date) => {
        try {
          return new Date(date).toLocaleString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });
        } catch (e) {
          return date;
        }
      });

      return {
        isValid: false,
        errorMessage: `Certaines dates sont en double: ${duplicatedDatesFormatted.join(", ")}`,
      };
    }

    return { isValid: true };
  }

  /**
   * Écriture guarded par le jeton du bail : capturé avant l'await, revérifié
   * après. Un takeover ou un `end()` pendant l'écriture la rend sans effet.
   */
  async function saveEventData(): Promise<boolean> {
    const token = lock.token();
    if (!token || !lock.holds(token)) return false;

    const validation = validateEventData();
    if (!validation.isValid) {
      toastService.error(validation.errorMessage || "Erreur de validation");
      return false;
    }

    const allDatesSorted = Array.from(
      new Set(sortedMeals.filter((m) => m.date !== "").map((m) => m.date)),
    ).sort();

    const eventData = {
      name: eventName,
      description,
      status,
      minContrib,
      dateStart: allDatesSorted.length > 0 ? allDatesSorted[0] : null,
      dateEnd:
        allDatesSorted.length > 0
          ? allDatesSorted[allDatesSorted.length - 1]
          : null,

      // Pas de teams/contributors ici : éditables de manière concurrente
      // par d'autres utilisateurs (gestion via PermissionsManager/invitations)
      meals: sortedMeals,
    };
    try {
      await eventsStore.updateEvent(eventId, eventData);
      // Le realtime mettra à jour currentEvent ; le bail vit encore après
      // l'autosave, seule la fin de session resynchronisera le draft complet.
      if (!lock.holds(token)) return false;

      return true;
    } catch (error) {
      reportActionError(error, { context: "EventEditPage.save" });
      return false;
    }
  }

  /**
   * Autosave : le bail continue (pas de end(), pas de heartbeat manuel).
   */
  async function performAutoSave(): Promise<void> {
    if (!eventId || isBusy || !lock.lease.held) return;

    isBusy = true;
    const toastId = toastService.loading("Sauvegarde automatique...");

    // Revalide un bail potentiellement expiré (onglet en veille) : un refresh
    // qui découvre autrui ferme la session, l'écriture n'a pas lieu.
    await lock.refresh();
    if (!lock.lease.held) {
      toastService.update(toastId, {
        state: "warning",
        message: "Session d'édition expirée — modifications non sauvegardées",
      });
      isBusy = false;
      setTimeout(() => toastService.dismiss(toastId), 3000);
      return;
    }

    const success = await saveEventData();

    toastService.update(toastId, {
      state: success ? "success" : "warning",
      message: success
        ? "Modifications sauvegardées automatiquement"
        : "Impossible de sauvegarder : modifications invalides",
    });

    isBusy = false;
    setTimeout(() => toastService.dismiss(toastId), 3000);
  }

  /**
   * Sauvegarde manuelle : succès ⇒ fin de session (end()).
   */
  async function handleSave() {
    if (!allowWrite()) return;
    isBusy = true;

    // Revalide le bail avant l'écriture (onglet en veille) : un refresh qui
    // découvre autrui ferme la session et empêche l'écrasement.
    await lock.refresh();
    const success = await saveEventData();

    if (success) {
      await lock.end();
      toastService.success("Événement mis à jour");
    }

    isBusy = false;
  }

  let autoSaveTimeout: ReturnType<typeof setTimeout> | null = null;

  function scheduleAutoSave() {
    if (autoSaveTimeout) clearTimeout(autoSaveTimeout);

    autoSaveTimeout = setTimeout(
      () => {
        performAutoSave();
      },
      5 * 60 * 1000,
    );

    console.log("Auto-save programme dans 5 minutes");
  }

  // Protection beforeunload - Avertir l'utilisateur s'il a des modifications non sauvegardées
  $effect(() => {
    // Capturer la valeur actuelle pour éviter les dépendances dynamiques dans le handler
    const editing = isEditing;
    const dirty = isDirty;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (editing || dirty) {
        e.preventDefault();
        e.returnValue =
          "Vous avez des modifications non sauvegardées. Voulez-vous vraiment quitter ?";
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  });

  // Reprise de visibilité : le bail possède son heartbeat, la page ne fait
  // que le relancer. Un refresh qui découvre autrui éteint le bail (other).
  $effect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      void lock.refresh();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  });

  // ============================================================================
  // HANDLERS DE MODIFICATION
  // ============================================================================

  async function handleNameInput(e: Event) {
    if (!(await startEditing())) return;

    // Mutation directe du shadow draft
    eventName = (e.target as HTMLInputElement).value;
  }

  async function addMeal() {
    if (!(await startEditing())) return;

    const mealId = nanoid(6);

    // Déterminer la date par défaut
    let defaultDateTime: string;

    if (sortedDatedMeals.length === 0) {
      const today = new Date();
      today.setDate(today.getDate() + 7);
      today.setHours(20, 0, 0, 0);
      defaultDateTime = today.toISOString();
    } else {
      const lastMeal = sortedDatedMeals[sortedDatedMeals.length - 1];
      const lastDate = new Date(lastMeal.date);
      const lastHour = lastDate.getHours();

      if (lastHour < 14) {
        lastDate.setHours(20, 0, 0, 0);
      } else {
        lastDate.setDate(lastDate.getDate() + 1);
        lastDate.setHours(12, 0, 0, 0);
      }

      defaultDateTime = lastDate.toISOString();
    }

    const newMeal: EventMeal = {
      id: mealId,
      date: defaultDateTime,
      guests: 100,
      recipes: [],
    };

    // Mutation directe du shadow draft
    meals = [...meals, newMeal];
    editingMealIndex = mealId;

    // Scroll vers le nouveau meal après le rendu Svelte
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document
          .getElementById(`meal-card-${mealId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  function removeMeal(mealId: string) {
    meals = meals.filter((m) => m.id !== mealId);
  }

  function toggleEditMeal(mealId: string) {
    editingMealIndex = editingMealIndex === mealId ? null : mealId;
  }

  // ============================================================================
  // ASSIGNATION DE DATE (recettes à planifier)
  // ============================================================================

  async function openAssignDateModal(
    mealId: string,
    recipeUuid: string,
    typeR: RecettesTypeR,
  ) {
    if (!(await startEditing())) return;
    assigningRecipe = { mealId, recipeUuid, typeR, sourceHasDate: false };
    showAssignDateModal = true;
  }

  function openReassignModal(
    mealId: string,
    recipeUuid: string,
    typeR: RecettesTypeR,
  ) {
    assigningRecipe = { mealId, recipeUuid, typeR, sourceHasDate: true };
    showAssignDateModal = true;
  }

  function handleAssignDateRecipe(targetMealId: string) {
    if (!assigningRecipe) return;

    const {
      mealId: sourceMealId,
      recipeUuid,
      typeR,
      sourceHasDate,
    } = assigningRecipe;

    // Trouver le meal source
    const sourceIdx = meals.findIndex((m) => m.id === sourceMealId);
    if (sourceIdx === -1) return;

    const sourceMeal = meals[sourceIdx];

    // 1. Retirer la recette du meal source
    const updatedSourceRecipes = sourceMeal.recipes.filter(
      (r) => r.recipeUuid !== recipeUuid,
    );

    let newMeals = [...meals];

    if (targetMealId === "__undated__") {
      // Mettre de côté : rejoindre ou créer un meal undated
      let undatedIdx = newMeals.findIndex((m) => m.date === "");

      const newRecipe: EventMealRecipe = {
        recipeUuid,
        plates: 0,
        typeR,
        hasOwnPlatesNb: false,
      };

      if (undatedIdx !== -1) {
        // Meal undated existant → ajouter la recette
        const existingUndated = newMeals[undatedIdx];
        newMeals[undatedIdx] = {
          ...existingUndated,
          recipes: [...existingUndated.recipes, newRecipe],
        };
      } else {
        // Créer un nouveau meal undated
        const newUndatedMeal: EventMeal = {
          id: nanoid(6),
          date: "",
          guests: 0,
          recipes: [newRecipe],
        };
        newMeals = [...newMeals, newUndatedMeal];
      }
    } else {
      // Cible datée
      const targetIdx = newMeals.findIndex((m) => m.id === targetMealId);
      if (targetIdx === -1) return;

      const targetMeal = newMeals[targetIdx];

      const updatedTargetRecipes = [
        ...targetMeal.recipes,
        {
          recipeUuid,
          plates: targetMeal.guests,
          typeR,
          hasOwnPlatesNb: false,
        } satisfies EventMealRecipe,
      ];

      newMeals[targetIdx] = {
        ...targetMeal,
        recipes: updatedTargetRecipes,
      };
    }

    // Gérer le meal source vide après retrait
    const updatedSourceIdx = newMeals.findIndex((m) => m.id === sourceMealId);
    if (updatedSourceIdx !== -1) {
      const updatedSource = newMeals[updatedSourceIdx];
      if (updatedSource.recipes.length === 0) {
        if (sourceHasDate) {
          // dated → autre : garder le meal vide
          // Ne rien faire, le meal reste
        } else {
          // undated → dated : supprimer le meal source vide
          newMeals.splice(updatedSourceIdx, 1);
        }
      } else {
        // Meal source a encore des recettes → mettre à jour
        newMeals[updatedSourceIdx] = {
          ...updatedSource,
          recipes: updatedSourceRecipes,
        };
      }
    }

    meals = newMeals;
    showAssignDateModal = false;
    assigningRecipe = null;
  }

  // ============================================================================
  // AUTRES HANDLERS
  // ============================================================================

  // ============================================================================
  // STATUS CONFIRMATION HANDLERS
  // ============================================================================

  async function handleConfirmStatus() {
    if (!(await startEditing())) return;
    status = "confirmed";
    showConfirmStatusModal = false;
  }

  async function handleCancelStatus() {
    if (!(await startEditing())) return;
    status = "canceled";
    showCancelStatusModal = false;
  }

  async function handleCancelEdit() {
    showCancelEditModal = false;
    await lock.end();
    editingTitle = false;
    editingDescription = false;
    editingMealIndex = null;
    // Le $effect de sync resynchronise le shadow draft depuis currentEvent
    // dès que le bail n'est plus tenu (end() ferme localement avant réseau).
  }

  /** Nom d'affichage de la recette, repli fourni quand l'index l'ignore. */
  function recipeDisplayNameByUuid(
    uuid: string,
    fallback = uuid.slice(0, 8),
  ): string {
    const indexEntry = recipesStore.getRecipeIndexByUuid(uuid);
    return indexEntry ? recipeDisplayName(indexEntry) : fallback;
  }

  function handleExportRecipes() {
    const lines: string[] = [];

    lines.push("---");
    lines.push(`# ${eventName || "Événement"} - Recettes`);
    lines.push("");

    for (const meal of sortedDatedMeals) {
      const date = new Date(meal.date).toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
      });
      lines.push(`## ${date} (${meal.guests} couverts)`);
      lines.push("");

      if (meal.recipes.length === 0) {
        lines.push("_Aucune recette_");
        lines.push("");
        continue;
      }

      for (const recipe of meal.recipes) {
        const name = recipeDisplayNameByUuid(recipe.recipeUuid);
        const suffix =
          recipe.hasOwnPlatesNb && recipe.plates !== meal.guests
            ? ` (${recipe.plates})`
            : "";
        lines.push(`- ${name}${suffix}`);
      }
      lines.push("");
    }

    if (undatedMeals.length > 0) {
      const allUndated = undatedMeals.flatMap((m) => m.recipes);
      if (allUndated.length > 0) {
        lines.push("## Recettes à planifier");
        lines.push("");
        for (const recipe of allUndated) {
          const name = recipeDisplayNameByUuid(recipe.recipeUuid);
          lines.push(`- ${name}`);
        }
        lines.push("");
      }
    }

    shareOrDownload(
      lines.join("\n"),
      `${toSlug(eventName || "evenement")}-recettes.md`,
    );
  }

  const exportEntry: ExportEntry = {
    id: "event-recipes-markdown",
    label: "Exporter",
    icon: Download,
    onSelect: handleExportRecipes,
  };
</script>

{#snippet pageActions(surface: "header" | "dock")}
  {#if isEditing}
    <button
      class="btn btn-ghost btn-sm"
      onclick={() => (showCancelEditModal = true)}
      disabled={isBusy}
    >
      <XCircle size={18} class="mr-1" />
      <span>Annuler</span>
    </button>
  {/if}
  <ExportButton
    entry={exportEntry}
    variant="outline"
    iconOnly={surface === "header"}
    dockIcon={surface === "dock"}
    ariaLabel="Exporter les recettes en Markdown"
  />
  <button
    class="btn btn-accent btn-sm"
    onclick={handleSave}
    disabled={isBusy || !isDirty || !canEdit}
    data-action="save"
  >
    {#if isBusy}
      <span class="loading loading-xs loading-spinner text-primary"></span>
    {:else}
      <Save size={18} class="mr-1" />
    {/if}
    <span class="font-bold">Enregistrer</span>
  </button>
{/snippet}

{#snippet navActions()}
  <div class="flex items-center gap-2">
    {@render pageActions("header")}
  </div>
{/snippet}

{#snippet dockActions()}
  {@render pageActions("dock")}
{/snippet}

<div
  class="relative min-h-lvh overflow-x-clip"
  data-editing={isEditing ? "true" : "false"}
>
  {#if isBusy && !isInitialised}
    <div class="flex items-center justify-center py-20">
      <div class="flex flex-col items-center gap-4">
        <span class="loading loading-lg loading-spinner text-primary"></span>
        <p class="text-base-content/60">Chargement de l'événement...</p>
      </div>
    </div>
  {:else}
    <div class="flex">
      <!-- Panneau de réglages : partage, participants, statut -->
      <div class="shrink-0 print:hidden">
        <LeftPanel sticky={true} icon={Settings2} label="Réglages">
          <div class="space-y-6">
            <Fieldset bgClass="bg-base-100" legend="Statut de l'événement">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <BadgeEventStatus {status} />

                {#if status === "proposition"}
                  <button
                    class="btn btn-link btn-md btn-success"
                    onclick={() => (showConfirmStatusModal = true)}
                    disabled={!canEdit}
                  >
                    Confirmez l'événement
                  </button>
                  <button
                    class="btn btn-link btn-error btn-sm"
                    onclick={() => (showCancelStatusModal = true)}
                    disabled={!canEdit}
                  >
                    Annuler l'événement
                  </button>
                {:else if status === "confirmed"}
                  <button
                    class="btn btn-link btn-error btn-sm"
                    onclick={() => (showCancelStatusModal = true)}
                    disabled={!canEdit}
                  >
                    Annuler l'événement
                  </button>
                {:else}
                  <button
                    class="btn btn-link btn-sm"
                    onclick={async () => {
                      if (await startEditing()) {
                        status = "proposition";
                      }
                    }}
                    disabled={!canEdit}
                  >
                    Réactiver
                  </button>
                {/if}
              </div>
            </Fieldset>
            <PermissionsManager
              {canEdit}
              {contributors}
              {teamsStore}
              {eventsStore}
              bind:minContrib
              userId={globalState.userId || ""}
              {eventId}
              onStartEdit={startEditing}
            />
          </div>
        </LeftPanel>
      </div>

      <div class="min-w-0 flex-1">
        <PageContent class="space-y-6">
          <PageHeader
            dateRange={formatDateRange(
              currentEvent?.dateStart,
              currentEvent?.dateEnd,
            )}
          >
            {#snippet titleSnippet()}
              <div class="min-w-3xs flex-1">
                {#if editingTitle}
                  <input
                    type="text"
                    class="input input-lg w-full shadow-md"
                    value={eventName}
                    oninput={handleNameInput}
                    onfocus={startEditing}
                    onblur={() => (editingTitle = false)}
                    disabled={!canEdit}
                    placeholder="Nom de l'événement"
                    aria-label="Nom de l'événement"
                  />
                {:else}
                  <button
                    class="btn btn-ghost -ms-2 h-auto min-h-0 justify-start px-2 py-1"
                    onclick={() => (editingTitle = !editingTitle)}
                    disabled={!canEdit}
                    data-action="edit-title"
                  >
                    <div class="flex items-baseline gap-4">
                      <h1 class="text-xl font-bold text-balance sm:text-2xl">
                        {eventName || "Nom de l'événement"}
                      </h1>
                      <PencilLine class="h-4 w-4" />
                    </div>
                  </button>
                {/if}
              </div>
            {/snippet}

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

          <InfoCollapse
            summary="Modifier l'événement, planifier les repas et gérer les participants. Les modifications sont enregistrées explicitement, sous verrou d'édition."
          >
            <h3>Modifier l'événement</h3>
            <ul>
              <li>
                <strong>Cliquez sur le titre ou la description</strong> pour les éditer
                ; le crayon indique les zones modifiables.
              </li>
              <li>
                <strong>Changer le statut</strong> depuis le panneau de réglages
                :
                <HelpAction label="Confirmez l'événement" />,
                <HelpAction label="Annuler l'événement" /> ou
                <HelpAction label="Réactiver" /> selon l'état.
              </li>
              <li>
                <strong>Participants et partage</strong> : invitez des membres, réglez
                le nombre minimum de participants et copiez le lien de partage dans
                le panneau de réglages.
              </li>
            </ul>

            <h3>Planifier les repas</h3>
            <ul>
              <li>
                <strong>Ajouter un repas</strong> avec
                <HelpAction icon={Plus} label="Ajouter un repas" />, puis
                complétez ses recettes et ses couverts.
              </li>
              <li>
                <strong>Recettes à planifier</strong> : les recettes sans date
                apparaissent dans cette section ; le bouton
                <HelpAction icon={CalendarPlus} /> leur assigne une date.
              </li>
              <li>
                <strong>Éditer un repas</strong> avec le crayon
                <HelpAction icon={PencilLine} /> ; la corbeille
                <HelpAction icon={Trash2} /> le supprime après confirmation.
              </li>
            </ul>

            <h3>Enregistrer et exporter</h3>
            <ul>
              <li>
                <strong>Enregistrer</strong> avec
                <HelpAction icon={Save} label="Enregistrer" /> dans la barre de navigation,
                ou le bouton flottant sur mobile. Le bouton reste désactivé tant qu'aucune
                modification n'est en attente.
              </li>
              <li>
                <strong>Annuler l'édition</strong> avec
                <HelpAction icon={XCircle} label="Annuler" /> ; quitter avec des modifications
                non enregistrées demande confirmation.
              </li>
              <li>
                <strong>Exporter les recettes</strong> en Markdown avec le
                bouton export <HelpAction icon={Download} shape="circle" /> de la
                barre de navigation.
              </li>
            </ul>

            <h3>Bon à savoir</h3>
            <ul>
              <li>
                <strong>Un seul éditeur à la fois</strong> : si un autre utilisateur
                détient le verrou, les contrôles sont désactivés jusqu'à sa libération.
                L'édition nécessite une connexion.
              </li>
            </ul>
          </InfoCollapse>

          {#if isInitialised}
            <Fieldset bgClass="bg-inherit" legend="Description">
              {#if editingDescription}
                <textarea
                  class="textarea w-full"
                  placeholder="Décrivez l'événement..."
                  bind:value={description}
                  onfocus={startEditing}
                  onblur={() => (editingDescription = false)}
                  disabled={!canEdit}
                  maxlength="3000"
                  rows="9"></textarea>
                <p class="label">{description.length}/3000 caractères</p>
              {:else}
                <button
                  class="btn bg-base-100 btn-ghost h-auto justify-start py-4 text-left font-normal"
                  onclick={() => (editingDescription = true)}
                  disabled={!canEdit}
                >
                  <div class="flex w-full items-start justify-between gap-4">
                    <div class="flex-1">
                      {#if description}
                        <p class="whitespace-pre-wrap">{description}</p>
                      {:else}
                        <p class="text-base-content/40 italic">
                          Ajoutez une description...
                        </p>
                      {/if}
                    </div>
                    <PencilLine class="h-4 w-4 shrink-0" />
                  </div>
                </button>
              {/if}
            </Fieldset>
          {/if}

          <div class="space-y-6">
            <!-- Refus ou takeover : lecture seule + reprise explicite -->
            {#if isLockedByOthers || isLockError}
              <div class="alert alert-warning max-md:alert-vertical">
                <LockIcon class="h-6 w-6 shrink-0" />
                <div>
                  <h3 class="font-bold">
                    {isLockedByOthers
                      ? "Événement en cours de modification"
                      : "Verrou indisponible"}
                  </h3>
                  <div class="text-xs">
                    {isLockedByOthers
                      ? `Cet événement est modifié par ${lockedByUserName}. Les contrôles restent désactivés.`
                      : "Impossible d'obtenir le verrou. Les contrôles restent désactivés."}
                  </div>
                  <button
                    class="btn btn-ghost btn-sm mt-2"
                    onclick={() => void startEditing()}
                    disabled={isBusy || isAcquiringLock}
                    data-action="retry-lock"
                  >
                    Réessayer
                  </button>
                </div>
              </div>
            {/if}

            <div class="mb-6 flex items-center justify-between">
              <h3 class="card-title text-lg">
                Repas & Menus ({sortedDatedMeals.length})
              </h3>
              <button
                class="btn btn-primary"
                onclick={addMeal}
                disabled={!canEdit}
                data-action="add-meal"
              >
                <Plus class="mr-1 h-4 w-4" />
                Ajouter un repas
              </button>
            </div>

            <!-- Recettes à planifier (meals sans date) -->
            {#if undatedMeals.length > 0}
              <fieldset
                class="fieldset rounded-box border-base-300 bg-base-100/50 mb-4 border p-4 shadow"
              >
                <legend
                  class="fieldset-legend bg-base-100/70 rounded-2xl px-4 text-lg"
                  >Recettes à planifier</legend
                >
                <div class="flex flex-wrap gap-2 p-2">
                  {#each undatedMeals as undatedMeal (undatedMeal.id)}
                    {#each undatedMeal.recipes as recipe (recipe.recipeUuid)}
                      {@const recipeName = recipeDisplayNameByUuid(
                        recipe.recipeUuid,
                      )}
                      <div
                        class="badge badge-lg {getRecipeTypeColor(
                          recipe.typeR,
                        )} h-auto gap-3 border py-1 font-medium"
                        transition:slide
                      >
                        <ChefHat class="size-4 shrink-0" />
                        <span class="leading-none">{recipeName}</span>
                        {#if sortedDatedMeals.length > 0}
                          <button
                            class="btn btn-square btn-outline btn-primary btn-sm"
                            onclick={() =>
                              openAssignDateModal(
                                undatedMeal.id || "",
                                recipe.recipeUuid,
                                recipe.typeR,
                              )}
                            disabled={!canEdit}
                            {@attach tooltip({
                              text: "Assigner une date",
                              placement: "top",
                            })}
                            aria-label="Assigner une date"
                          >
                            <CalendarPlus class="" />
                          </button>
                        {/if}
                      </div>
                    {/each}
                  {/each}
                </div>
              </fieldset>
            {/if}

            {#if sortedDatedMeals.length === 0}
              <div
                class="rounded-box border-base-200 bg-base-200 text-base-content/60 flex flex-col items-center justify-center border-2 border-dashed py-12"
              >
                <div class="bg-base-200 mb-4 rounded-full p-4">
                  <Calendar class="h-8 w-8 opacity-50" />
                </div>
                <p class="font-medium">Aucun repas planifié</p>
                <p class="mt-1 text-sm">
                  Commencez par ajouter un repas à votre événement
                </p>
              </div>
            {:else}
              <div class="space-y-4">
                {#each sortedDatedMeals as meal (meal.id + "-" + currentEvent?.updated)}
                  <div
                    id="meal-card-{meal.id}"
                    animate:flip={{ delay: 100, duration: 400 }}
                  >
                    <EventMealCard
                      bind:meal={
                        meals[meals.findIndex((m) => m.id === meal.id)]
                      }
                      isEditing={editingMealIndex === meal.id}
                      onEditToggle={async () => {
                        if (!(await startEditing())) return;
                        toggleEditMeal(meal.id || "");
                      }}
                      onDelete={() => removeMeal(meal.id || "")}
                      allDates={meals.map((m) => m.date)}
                      disabled={!canEdit || isLockedByOthers}
                      onOpenReassignMealDate={openReassignModal}
                    />
                  </div>
                {/each}
              </div>
            {/if}
            <div class="flex">
              <button
                class="btn btn-block btn-outline btn-primary mt-4"
                onclick={addMeal}
                disabled={!canEdit}
                data-action="add-meal"
              >
                <Plus class="mr-1 h-4 w-4" />
                Ajouter un repas
              </button>
            </div>
          </div>
        </PageContent>
      </div>
    </div>
  {/if}
</div>

<!-- Modales de confirmation pour le statut -->
<ConfirmModal
  isOpen={showConfirmStatusModal}
  title="Confirmer l'événement"
  message="Êtes-vous sûr de vouloir confirmer cet événement ? "
  variant="info"
  confirmLabel="Confirmer"
  cancelLabel="Annuler"
  onConfirm={handleConfirmStatus}
  onCancel={() => (showConfirmStatusModal = false)}
/>

<ConfirmModal
  isOpen={showCancelStatusModal}
  title="Annuler la confirmation"
  message="Êtes-vous sûr de vouloir annuler cet événement ?."
  variant="warning"
  confirmLabel="Oui, annuler"
  cancelLabel="Non, garder"
  onConfirm={handleCancelStatus}
  onCancel={() => (showCancelStatusModal = false)}
/>

<!-- Modal d'annulation des modifications -->
<ConfirmModal
  isOpen={showCancelEditModal}
  title="Annuler les modifications"
  message="Vos modifications non enregistrées seront perdues. La dernière version sauvegardée de l'événement sera rétablie."
  variant="warning"
  confirmLabel="Oui, annuler"
  cancelLabel="Continuer l'édition"
  onConfirm={handleCancelEdit}
  onCancel={() => (showCancelEditModal = false)}
/>

<!-- Modal d'assignation de date pour les recettes à planifier -->
{#if showAssignDateModal && assigningRecipe}
  <AssignDateModal
    isOpen={showAssignDateModal}
    onClose={() => {
      showAssignDateModal = false;
      assigningRecipe = null;
    }}
    recipeName={recipeDisplayNameByUuid(assigningRecipe.recipeUuid, "Recette")}
    datedMeals={modalDatedMeals}
    onAssign={handleAssignDateRecipe}
    allowSetAside={assigningRecipe.sourceHasDate}
  />
{/if}

<!-- Guard de navigation pour modifications non sauvegardées -->
<UnsavedChangesGuard
  routeKey={`/event/${eventId}`}
  shouldProtect={() => isDirty}
  onLeaveWithoutSave={() => {
    void lock.end();
  }}
  message="Vous avez des modifications non sauvegardées. Voulez-vous vraiment quitter ?"
/>
