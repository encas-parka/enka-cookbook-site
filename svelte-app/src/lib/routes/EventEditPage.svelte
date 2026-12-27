<script lang="ts">
  import EventMealCard from "$lib/components/eventEdit/EventMealCard.svelte";
  import PermissionsManager from "$lib/components/PermissionsManager.svelte";

  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { eventsStore } from "$lib/stores/EventsStore.svelte";
  import { teamsStore } from "$lib/stores/TeamsStore.svelte";
  import { teamPageStore } from "$lib/stores/TeamPageStore.svelte";
  import { getContributors } from "$lib/utils/event-stats-helpers";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { tooltip } from "$lib/attachments/tooltip.svelte";
  import type {
    EventMeal,
    EventMealRecipe,
    EventPublicTeam,
  } from "$lib/types/events";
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
    CookingPot,
    Globe,
  } from "@lucide/svelte";
  import { nanoid } from "nanoid";
  import { flip } from "svelte/animate";
  import { onDestroy, untrack } from "svelte";
  import EventStats from "../components/EventStats.svelte";
  import PageHeader from "$lib/components/ui/PageHeader.svelte";
  import { formatDateRange, toInputDate } from "$lib/utils/date-helpers";
  import { isEventEditClosed } from "$lib/utils/events.utils";
  import { validateEventPublicFields } from "$lib/utils/event-public-fields";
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
  import ActionList from "$lib/components/ui/ActionList.svelte";
  import ActionRow from "$lib/components/ui/ActionRow.svelte";
  import AssignDateModal from "$lib/components/eventEdit/AssignDateModal.svelte";
  import EventPublicFieldsModal from "$lib/components/eventEdit/EventPublicFieldsModal.svelte";
  import { UNDATED_TARGET } from "$lib/components/eventEdit/assign-target";
  import { recipeCreateHref } from "$lib/recipes/recipe-links";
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
  // Opt-in public par équipe : snapshot `{ id, name }` des équipes dont la
  // page publique affiche l'événement (le nom est forcé serveur).
  let publicTeams = $state<EventPublicTeam[]>([]);
  let publicDescription = $state("");
  let publicDateStart = $state("");
  let publicDateEnd = $state("");
  let publicLocation = $state("");
  let showPublicFieldsModal = $state(false);
  let publicFieldsSnapshot: {
    publicTeams: EventPublicTeam[];
    publicDescription: string;
    publicDateStart: string;
    publicDateEnd: string;
    publicLocation: string;
  } | null = null;

  // Miroir de `listedPublicly` (forcé serveur depuis `publicTeams`) : dès
  // qu'au moins une équipe est cochée, les champs publics deviennent requis.
  const listedPublicly = $derived(publicTeams.length > 0);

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
  // Gestes discrets en attente de bail : le brouillon est encore propre pendant
  // l'acquisition, l'effet de libération ne doit pas l'annuler pour autant.
  let gestureLeaseIntent = $state(0);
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
    if (
      JSON.stringify(publicTeams) !==
      JSON.stringify(currentEvent.publicTeams ?? [])
    )
      return true;
    if (publicDescription !== (currentEvent.publicDescription || ""))
      return true;
    if (publicDateStart !== toInputDate(currentEvent.publicDateStart))
      return true;
    if (publicDateEnd !== toInputDate(currentEvent.publicDateEnd)) return true;
    if (publicLocation !== (currentEvent.publicLocation || "")) return true;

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
   * et la libération. Un refus laisse la page consultable ; seul « Réessayer »
   * relance `begin()` après un refus (ADR 0015 — pas de reprise automatique).
   * Les gestes discrets attendent cette promesse avant de muter le brouillon.
   */
  async function startEditing(): Promise<boolean> {
    if (lock.lease.held) return true;
    if (!globalState.userId || unmounted) return false;

    if (pendingBegin) return pendingBegin;
    const begun = lock.begin();
    pendingBegin = begun;
    void begun
      .then((acquired) => {
        if (unmounted || acquired) return;
        // Une libération volontaire (brouillon redevenu propre) annule une
        // acquisition en vol : ce n'est pas un refus, aucun toast.
        if (lock.lease.state !== "other" && lock.lease.state !== "error")
          return;
        toastService.warning(
          lock.observation.holderName
            ? `Cet événement est en cours de modification par ${lock.observation.holderName}`
            : "Impossible d'obtenir le verrou de l'événement",
        );
      })
      .finally(() => {
        if (pendingBegin === begun) pendingBegin = null;
        // Promesse périmée réglée alors que le brouillon est redevenu sale et
        // que le bail est libre : relancer l'acquisition (sans cela, le
        // brouillon resterait sale sans bail).
        if (unmounted || lock.lease.state !== "idle" || !isDirty) return;
        void startEditing();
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

  // --- Opt-in public : équipes de l'utilisateur actif éligibles -----------
  // L'identité est notifiée au store hors sync (il ne lit ni globalState ni
  // pb.authStore) ; un changement vide son cache.
  $effect(() => {
    const userId = globalState.userId;
    untrack(() => teamPageStore.setIdentity(userId ?? null));
  });

  // Charge la page publique de chaque équipe de l'utilisateur (cache TTL du
  // store ; la lecture est ouverte aux membres de l'équipe). Un échec de
  // lecture laisse l'équipe hors de l'offre, sans bloquer la page.
  $effect(() => {
    const ids = teamsStore.myTeams.map((team) => team.id);
    const userId = globalState.userId ?? null;
    if (!userId) return;
    for (const id of ids) {
      if (teamPageStore.isLoaded(id) || teamPageStore.isLoading(id)) continue;
      untrack(() => void teamPageStore.load(id));
    }
  });

  // Équipes offertes à l'opt-in : celles de l'utilisateur actif dont la page
  // publique est activée (`published && publicEventsEnabled`, seul cas à
  // effet public). Aucune intersection avec `events.teams` : un membre publie
  // sur la page de son équipe.
  const eligiblePublicTeams = $derived.by((): EventPublicTeam[] => {
    const teams: EventPublicTeam[] = [];
    for (const team of teamsStore.myTeams) {
      const page = teamPageStore.page(team.id);
      if (!page || page.published !== true || page.publicEventsEnabled !== true)
        continue;
      teams.push({ id: team.id, name: team.name });
    }
    return teams;
  });

  // DONNÉES RÉACTIVES DÉRIVÉES EN LECTURE SEULE (Single Source of Truth depuis currentEvent)
  // Note: eventName est maintenant un $state local (shadow draft), pas un $derived
  const contributors = $derived(getContributors(currentEvent));

  const isAcquiringLock = $derived(lock.lease.acquiring);
  // L'écran est en édition dès que le brouillon est sale : focus, dépliage et
  // ouverture de modale ne changent rien à cet état. Le bail suit le brouillon.
  const isEditing = $derived(isDirty);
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

  // Événement clôturé (surlendemain de dateEnd, jour local) : le cycle de vie
  // — statut, invitations, nombre minimum de participants — se fige, tandis
  // que le contenu (titre, description, repas et donc dates) reste éditable :
  // ajouter une date postérieure repousse dateEnd et rouvre l'événement.
  const editClosed = $derived(
    currentEvent ? isEventEditClosed(currentEvent) : false,
  );
  const canManageLifecycle = $derived(canEdit && !editClosed);

  const lockedByUserName = $derived(
    lock.observation.holderName || "un autre utilisateur",
  );

  // ============================================================================
  // SYNCHRONISATION UNIDIRECTIONNELLE (SHADOW DRAFT)
  // ============================================================================

  /** Rétablit explicitement le brouillon depuis la valeur persistée. */
  function applyPersistedToDraft(): void {
    const source = currentEvent;
    meals = $state.snapshot(source?.meals || []);
    eventName = source?.name || "";
    description = source?.description || "";
    status = source?.status || "proposition";
    minContrib = source?.minContrib || 1;
    publicTeams = (source?.publicTeams ?? []).map((entry) => ({
      id: entry.id,
      name: entry.name,
    }));
    publicDescription = source?.publicDescription || "";
    publicDateStart = toInputDate(source?.publicDateStart);
    publicDateEnd = toInputDate(source?.publicDateEnd);
    publicLocation = source?.publicLocation || "";
    showPublicFieldsModal = false;
    publicFieldsSnapshot = null;
  }

  $effect(() => {
    if (!currentEvent || !isInitialised) return;

    // Le garde est lu hors suivi : une frappe ne doit pas relancer l'effet qui
    // applique `currentEvent`. Seuls `currentEvent` et l'état du bail sont des
    // dépendances. Une acquisition en vol (`acquiring`) répond à la frappe tout
    // comme un bail tenu : ni l'un ni l'autre n'écrase le brouillon.
    const leaseState = lock.lease.state;
    const dirty = untrack(() => isDirty);
    if (dirty && (leaseState === "held" || leaseState === "acquiring")) return;

    // Bail perdu (`other`/`error`) ou refus : le brouillon périmé est abandonné.
    untrack(applyPersistedToDraft);
  });

  // ============================================================================
  // PILOTAGE DU BAIL PAR LE BROUILLON
  // ============================================================================

  /**
   * Décision unique « brouillon propre ⇒ bail rendu » : partagée par l'effet
   * de libération et les sorties d'écriture réussie (autosave, Enregistrer).
   * Sans bail vivant, no-op.
   */
  async function releaseLeaseIfClean(
    leaseState = lock.lease.state,
  ): Promise<void> {
    if (isDirty) return;
    if (leaseState !== "held" && leaseState !== "acquiring") return;
    await lock.end();
  }

  /**
   * Geste discret : acquiert le bail avant de muter, sans que l'effet de
   * libération n'annule l'acquisition pendant que le brouillon est encore
   * propre. La mutation s'exécute une fois le bail tenu ; un refus ne mute rien.
   */
  async function withLeaseForGesture(mutate: () => void): Promise<boolean> {
    gestureLeaseIntent += 1;
    try {
      if (!(await startEditing())) return false;
      mutate();
      return true;
    } finally {
      gestureLeaseIntent -= 1;
    }
  }

  // Acquisition : le premier changement effectif du brouillon ouvre le bail,
  // quelle que soit la source de la mutation (frappe, bind:, modale, repas).
  // Un état `other`/`error` n'est jamais repris automatiquement (ADR 0015) :
  // seul « Réessayer » relance `begin()` après un refus.
  $effect(() => {
    if (!isDirty || isBusy || !isInitialised || !canEdit || unmounted) return;
    if (lock.lease.state !== "idle") return;
    void startEditing();
  });

  // Libération : propre et aucun save en vol ⇒ bail rendu. Tant que la page
  // n'est pas initialisée, un brouillon vide ne compte pas comme « propre » ;
  // une acquisition demandée par un geste discret n'est pas annulée.
  $effect(() => {
    if (!isInitialised || isDirty || isBusy || unmounted) return;
    const leaseState = lock.lease.state;
    if (gestureLeaseIntent > 0) return;
    void releaseLeaseIfClean(leaseState);
  });

  // Autosave : armé une seule fois par période sale sous bail. Sortir de
  // `isBusy` réarme le compte si le brouillon est encore sale ou l'écriture a
  // échoué ; un brouillon devenu propre n'arme rien.
  $effect(() => {
    if (!isDirty || !lock.lease.held || isBusy || unmounted) return;
    scheduleAutoSave();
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

    const publicFieldsError = validateEventPublicFields(
      {
        description: publicDescription,
        location: publicLocation,
        dateStart: publicDateStart,
        dateEnd: publicDateEnd,
      },
      { requireStartDate: listedPublicly },
    );
    if (publicFieldsError) {
      return { isValid: false, errorMessage: publicFieldsError };
    }

    return { isValid: true };
  }

  interface SaveOutcome {
    ok: boolean;
    /** Bail mort pendant l'await : l'écriture a eu lieu, elle reste un succès. */
    leaseLost: boolean;
  }

  /** Empreinte du brouillon envoyé, pour ne pas écraser une frappe en vol. */
  function draftSignature(): string {
    return JSON.stringify({
      eventName,
      description,
      status,
      minContrib,
      meals,
      publicTeams,
      publicDescription,
      publicDateStart,
      publicDateEnd,
      publicLocation,
    });
  }

  /**
   * Écriture guarded par le jeton du bail : capturé avant l'await, revérifié
   * après. Un bail mort pendant l'écriture n'est pas un échec de validation :
   * le store a bien reçu l'écriture.
   */
  async function saveEventData(): Promise<SaveOutcome> {
    const token = lock.token();
    if (!token || !lock.holds(token)) return { ok: false, leaseLost: true };

    const validation = validateEventData();
    if (!validation.isValid) {
      toastService.error(validation.errorMessage || "Erreur de validation");
      return { ok: false, leaseLost: false };
    }

    const allDatesSorted = Array.from(
      new Set(sortedMeals.filter((m) => m.date !== "").map((m) => m.date)),
    ).sort();

    // Le payload réordonne les repas ; le brouillon ne suit cette
    // normalisation qu'après un succès, pour qu'une écriture en échec le
    // laisse dans son ordre.
    const eventData = {
      name: eventName,
      description,
      status,
      minContrib,
      // `listedPublicly` est un miroir serveur de `publicTeams` : envoyé pour
      // rester cohérent, le hook serveur le recalcule et fait foi.
      listedPublicly,
      publicTeams,
      publicDescription,
      publicDateStart: publicDateStart || null,
      publicDateEnd: publicDateEnd || null,
      publicLocation,
      dateStart: allDatesSorted.length > 0 ? allDatesSorted[0] : null,
      dateEnd:
        allDatesSorted.length > 0
          ? allDatesSorted[allDatesSorted.length - 1]
          : null,

      // Pas de teams/contributors ici : éditables de manière concurrente
      // par d'autres utilisateurs (gestion via PermissionsManager/invitations)
      meals: sortedMeals,
    };
    const sentSignature = draftSignature();

    try {
      await eventsStore.updateEvent(eventId, eventData);
      const leaseLost = !lock.holds(token);
      // Une frappe pendant l'await rend le brouillon plus récent que l'écriture
      // : on ne l'écrase pas, il reste sale et l'autosave se réarmera.
      if (!leaseLost && draftSignature() === sentSignature) {
        meals = $state.snapshot(sortedMeals);
        applyPersistedToDraft();
      }
      return { ok: true, leaseLost };
    } catch (error) {
      reportActionError(error, { context: "EventEditPage.save" });
      return { ok: false, leaseLost: !lock.holds(token) };
    }
  }

  /**
   * Autosave : n'écrit que pendant une période sale sous bail ; un succès
   * resynchronise le brouillon puis rend le bail.
   */
  async function performAutoSave(): Promise<void> {
    autoSaveTimeout = null;
    if (!eventId || isBusy || !isDirty || !lock.lease.held) return;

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

    const outcome = await saveEventData();

    toastService.update(toastId, {
      state: outcome.ok ? "success" : "warning",
      message: outcome.ok
        ? "Modifications sauvegardées automatiquement"
        : "Impossible de sauvegarder : modifications invalides",
    });

    if (outcome.ok) await releaseLeaseIfClean();
    isBusy = false;
    setTimeout(() => toastService.dismiss(toastId), 3000);
  }

  /**
   * Sauvegarde manuelle : succès ⇒ brouillon propre puis bail rendu. Le booléen
   * rendu pilote aussi la sortie d'un épisode de carte repas. Un seul save en
   * vol à la fois : un appel pendant un save en cours est refusé.
   */
  async function handleSave(): Promise<boolean> {
    if (isBusy) return false;
    if (!allowWrite()) return false;
    isBusy = true;

    // Assure le bail avant d'écrire : un save peut arriver pendant une
    // acquisition encore en vol (clic rapide, fin d'épisode de carte).
    if (!(await startEditing())) {
      isBusy = false;
      return false;
    }

    // Revalide le bail avant l'écriture (onglet en veille) : un refresh qui
    // découvre autrui ferme la session et empêche l'écrasement.
    await lock.refresh();
    const outcome = await saveEventData();

    if (outcome.ok) {
      await releaseLeaseIfClean();
      toastService.success("Événement mis à jour");
    }

    isBusy = false;
    return outcome.ok;
  }

  let autoSaveTimeout: ReturnType<typeof setTimeout> | null = null;

  function scheduleAutoSave() {
    if (autoSaveTimeout) clearTimeout(autoSaveTimeout);

    autoSaveTimeout = setTimeout(() => void performAutoSave(), 5 * 60 * 1000);
  }

  // Protection beforeunload : seulement si le brouillon est sale — un simple
  // focus ou dépliage n'a rien à perdre.
  $effect(() => {
    const dirty = isDirty;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty) {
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

  function handleNameInput(e: Event) {
    // Saisie continue : le brouillon mute immédiatement, le bail suit via
    // l'effet piloté par `isDirty`.
    eventName = (e.target as HTMLInputElement).value;
  }

  function publicFieldsAreEmpty(): boolean {
    return (
      publicDescription === "" &&
      publicDateStart === "" &&
      publicDateEnd === "" &&
      publicLocation === ""
    );
  }

  /**
   * Copie en instantané des valeurs internes de l'événement (description en
   * cours d'édition, dates internes persistées, lieu interne) : sert de
   * point de départ à la modale des champs publics, sans lien ensuite.
   */
  function copyPublicFieldsFromInternal() {
    return {
      publicDescription: description,
      publicDateStart: toInputDate(currentEvent?.dateStart),
      publicDateEnd: toInputDate(currentEvent?.dateEnd),
      publicLocation: currentEvent?.location || "",
    };
  }

  /** L'équipe figure-t-elle dans le brouillon public ? */
  function isPublicTeamSelected(teamId: string): boolean {
    return publicTeams.some((entry) => entry.id === teamId);
  }

  /**
   * Coche une équipe : ajoute son snapshot au brouillon sous bail. Au premier
   * passage dans le public (aucune équipe cochée avant), copie les valeurs
   * internes si les champs publics sont vides et ouvre la modale. Décoche :
   * retire l'entrée sans vider les champs publics (ferme la modale si plus
   * aucune équipe n'est cochée).
   */
  async function handleTogglePublicTeam(team: EventPublicTeam, event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const next = input.checked;
    if (next === isPublicTeamSelected(team.id)) return;

    if (!next) {
      const ok = await withLeaseForGesture(() => {
        publicTeams = publicTeams.filter((entry) => entry.id !== team.id);
        if (publicTeams.length === 0) {
          showPublicFieldsModal = false;
          publicFieldsSnapshot = null;
        }
      });
      if (!ok) input.checked = isPublicTeamSelected(team.id);
      return;
    }

    const before = {
      publicTeams: publicTeams.map((entry) => ({ ...entry })),
      publicDescription,
      publicDateStart,
      publicDateEnd,
      publicLocation,
    };
    const wasListed = publicTeams.length > 0;
    const ok = await withLeaseForGesture(() => {
      publicTeams = [...publicTeams, { id: team.id, name: team.name }];
      if (!wasListed) {
        if (publicFieldsAreEmpty()) {
          const copy = copyPublicFieldsFromInternal();
          publicDescription = copy.publicDescription;
          publicDateStart = copy.publicDateStart;
          publicDateEnd = copy.publicDateEnd;
          publicLocation = copy.publicLocation;
        }
        publicFieldsSnapshot = before;
        showPublicFieldsModal = true;
      }
    });
    if (!ok) input.checked = isPublicTeamSelected(team.id);
  }

  /** La modale a validé : retour au formulaire, le save persiste les champs. */
  function handleConfirmPublicFields() {
    publicFieldsSnapshot = null;
    showPublicFieldsModal = false;
  }

  /** Annuler la modale rétablit l'état du brouillon d'avant la coche. */
  function handleCancelPublicFields() {
    const snapshot = publicFieldsSnapshot;
    if (snapshot) {
      publicTeams = snapshot.publicTeams.map((entry) => ({ ...entry }));
      publicDescription = snapshot.publicDescription;
      publicDateStart = snapshot.publicDateStart;
      publicDateEnd = snapshot.publicDateEnd;
      publicLocation = snapshot.publicLocation;
    }
    publicFieldsSnapshot = null;
    showPublicFieldsModal = false;
  }

  async function addMeal() {
    await withLeaseForGesture(() => {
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
    });
  }

  function removeMeal(mealId: string) {
    meals = meals.filter((m) => m.id !== mealId);
  }

  /**
   * Termine l'épisode de carte ouvert : un brouillon sale est commis par le
   * chemin unique de `handleSave`, puis la carte se replie. Un échec (validation,
   * réseau, hors ligne) laisse la carte ouverte et ne bascule pas.
   */
  async function finishMealEpisode(): Promise<boolean> {
    if (isBusy) return false;
    if (editingMealIndex === null) return true;
    if (isDirty && !(await handleSave())) return false;
    editingMealIndex = null;
    return true;
  }

  /** Ouvre une carte : l'épisode courant est d'abord commité, puis on bascule. */
  async function handleEditToggle(mealId: string): Promise<void> {
    if (isBusy) return;
    if (editingMealIndex === mealId) return;
    if (editingMealIndex !== null && !(await finishMealEpisode())) return;
    editingMealIndex = mealId;
  }

  // Repli subi : droits perdus, takeover ou hors ligne — la carte se replie
  // sans aucune écriture (le bail et le brouillon suivent leur propre garde).
  $effect(() => {
    if (editingMealIndex !== null && !canEdit) {
      editingMealIndex = null;
    }
  });

  // ============================================================================
  // ASSIGNATION DE DATE (recettes à planifier)
  // ============================================================================

  function openAssignDateModal(
    mealId: string,
    recipeUuid: string,
    typeR: RecettesTypeR,
  ) {
    // Ouvrir la modale ne prend pas le bail : `handleAssignDateRecipe`
    // acquiert avant de muter le brouillon.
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

  async function handleAssignDateRecipe(targetMealId: string) {
    // Cible capturée avant l'await : la confirmation ferme la modale et vide
    // `assigningRecipe` immédiatement, l'assignation en vol garde sa cible.
    const assigning = assigningRecipe;
    if (!assigning) return;
    const {
      mealId: sourceMealId,
      recipeUuid,
      typeR,
      sourceHasDate,
    } = assigning;

    // Geste discret : acquisition d'abord, aucune mutation en cas de refus.
    await withLeaseForGesture(() => {
      // Trouver le meal source
      const sourceIdx = meals.findIndex((m) => m.id === sourceMealId);
      if (sourceIdx === -1) return;

      const sourceMeal = meals[sourceIdx];

      // 1. Retirer la recette du meal source
      const updatedSourceRecipes = sourceMeal.recipes.filter(
        (r) => r.recipeUuid !== recipeUuid,
      );

      let newMeals = [...meals];

      if (targetMealId === UNDATED_TARGET) {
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
        if (updatedSourceRecipes.length === 0 && !sourceHasDate) {
          // undated → dated : supprimer le meal source vide
          newMeals.splice(updatedSourceIdx, 1);
        } else {
          // Meal source conservé (encore des recettes, ou daté devenu vide)
          newMeals[updatedSourceIdx] = {
            ...updatedSource,
            recipes: updatedSourceRecipes,
          };
        }
      }

      meals = newMeals;
      // La fermeture de la modale appartient à `onClose` : une autre modale
      // ouverte pendant l'acquisition ne doit pas être refermée ici.
    });
  }

  // ============================================================================
  // AUTRES HANDLERS
  // ============================================================================

  // ============================================================================
  // STATUS CONFIRMATION HANDLERS
  // ============================================================================

  async function handleConfirmStatus() {
    await withLeaseForGesture(() => {
      status = "confirmed";
      showConfirmStatusModal = false;
    });
  }

  async function handleCancelStatus() {
    await withLeaseForGesture(() => {
      status = "canceled";
      showCancelStatusModal = false;
    });
  }

  async function handleCancelEdit() {
    showCancelEditModal = false;
    await lock.end();
    editingTitle = false;
    editingDescription = false;
    editingMealIndex = null;
    // Rétablissement explicite : on ne s'appuie pas sur l'effet de sync.
    applyPersistedToDraft();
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
      `${toSlug(eventName || "evenement") || "evenement"}-liste-recettes.md`,
    );
  }

  const exportEntry: ExportEntry = {
    id: "event-recipes-markdown",
    label: "Exporter la liste des recettes",
    icon: Download,
    onSelect: handleExportRecipes,
  };
</script>

{#snippet pageActions(surface: "header" | "dock")}
  <ExportButton
    entry={exportEntry}
    variant="outline"
    iconOnly={surface === "header"}
    dockIcon={surface === "dock"}
    ariaLabel="Exporter la liste des recettes"
  />
  {#if isEditing}
    <button
      class="btn btn-ghost btn-sm"
      onclick={() => (showCancelEditModal = true)}
      disabled={isBusy}
      data-action="cancel"
    >
      <XCircle size={18} class="mr-1" />
      <span>Annuler</span>
    </button>
  {/if}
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
                    disabled={!canManageLifecycle}
                  >
                    Confirmez l'événement
                  </button>
                  <button
                    class="btn btn-link btn-error btn-sm"
                    onclick={() => (showCancelStatusModal = true)}
                    disabled={!canManageLifecycle}
                  >
                    Annuler l'événement
                  </button>
                {:else if status === "confirmed"}
                  <button
                    class="btn btn-link btn-error btn-sm"
                    onclick={() => (showCancelStatusModal = true)}
                    disabled={!canManageLifecycle}
                  >
                    Annuler l'événement
                  </button>
                {:else}
                  <button
                    class="btn btn-link btn-sm"
                    onclick={() => {
                      void withLeaseForGesture(() => {
                        status = "proposition";
                      });
                    }}
                    disabled={!canManageLifecycle}
                  >
                    Réactiver
                  </button>
                {/if}
              </div>
              {#if editClosed}
                <p class="label">Événement clôturé : le statut est figé.</p>
              {/if}
            </Fieldset>
            <PermissionsManager
              {canEdit}
              canInvite={!editClosed}
              {contributors}
              {teamsStore}
              {eventsStore}
              bind:minContrib
              userId={globalState.userId || ""}
              {eventId}
            >
              {#snippet publicPages()}
                {#if eligiblePublicTeams.length > 0}
                  <Fieldset
                    bgClass="bg-base-100"
                    legend="Pages publiques"
                    section="public-pages"
                  >
                    <p
                      class="alert alert-info alert-soft text-sm"
                      role="note"
                      data-role="public-warning"
                    >
                      Cochez les équipes dont la page publique doit afficher cet
                      événement. Seront publics : le nom de l'événement et ses
                      champs publics — rien d'autre.
                    </p>
                    <div class="mt-3 space-y-1">
                      {#each eligiblePublicTeams as team (team.id)}
                        <label class="label cursor-pointer justify-start gap-3">
                          <input
                            type="checkbox"
                            class="checkbox"
                            checked={isPublicTeamSelected(team.id)}
                            onchange={(event) =>
                              void handleTogglePublicTeam(team, event)}
                            disabled={!canEdit}
                            data-action="toggle-public-team"
                            data-team-id={team.id}
                          />
                          <span class="label-text"
                            >Afficher sur la page publique de
                            <strong>{team.name}</strong></span
                          >
                        </label>
                      {/each}
                    </div>
                  </Fieldset>
                {/if}
              {/snippet}
            </PermissionsManager>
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
                <div class="flex flex-wrap items-center justify-end gap-2">
                  <BadgeEventStatus status={currentEvent.status} />
                  {#each currentEvent.publicTeams ?? [] as publicTeam (publicTeam.id)}
                    <span
                      class="badge badge-soft badge-info gap-1"
                      data-role="public-team-badge"
                    >
                      <Globe class="size-3.5" aria-hidden="true" />
                      Page publique : {publicTeam.name}
                    </span>
                  {/each}
                </div>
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
              <li>
                <strong>Valider un repas</strong> enregistre le brouillon, comme le
                bouton Enregistrer ; ouvrir un autre repas enregistre aussi le repas
                en cours.
              </li>
            </ul>

            <h3>Enregistrer et exporter</h3>
            <ul>
              <li>
                <strong>Exporter la liste des recettes</strong> en Markdown avec
                le bouton export <HelpAction icon={Download} shape="circle" /> de
                la barre de navigation.
              </li>
              <li>
                <strong>Annuler l'édition</strong> avec
                <HelpAction icon={XCircle} label="Annuler" /> ; quitter avec des modifications
                non enregistrées demande confirmation.
              </li>
              <li>
                <strong>Enregistrer</strong> avec
                <HelpAction icon={Save} label="Enregistrer" /> dans la barre de navigation,
                ou le bouton flottant sur mobile. Le bouton reste désactivé tant qu'aucune
                modification n'est en attente.
              </li>
            </ul>

            <h3>Bon à savoir</h3>
            <ul>
              <li>
                <strong>Un seul éditeur à la fois</strong> : le verrou est pris à
                la première modification, pas à la lecture. Si un autre utilisateur
                le détient, les contrôles sont désactivés jusqu'à sa libération. L'édition
                nécessite une connexion.
              </li>
            </ul>
          </InfoCollapse>

          {#if isInitialised}
            <Fieldset bgClass="bg-base-100/60" legend="Description">
              {#if editingDescription}
                <textarea
                  class="textarea w-full"
                  placeholder="Décrivez l'événement..."
                  bind:value={description}
                  onblur={() => (editingDescription = false)}
                  disabled={!canEdit}
                  maxlength="3000"
                  rows="9"></textarea>
                <p class="label">{description.length}/3000 caractères</p>
              {:else}
                <button
                  class="btn bg-base-100 btn-ghost h-auto w-full justify-start py-4 text-left font-normal"
                  onclick={() => (editingDescription = true)}
                  disabled={!canEdit}
                  data-action="edit-description"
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

            {#if globalState.userId && eventId}
              <div class="md:ms-auto md:max-w-3/5">
                <ActionList>
                  <ActionRow
                    icon={CookingPot}
                    title="Nouvelle recette"
                    description="Créer une recette pour cet événement que tous les participants pourront modifier, puis assignez-la à un repas."
                    href={recipeCreateHref(eventId)}
                  />
                </ActionList>
              </div>
            {/if}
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
                    onclick={() => void withLeaseForGesture(() => {})}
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
                data-section="undated-meals"
                class="fieldset rounded-box border-base-300 bg-base-100/50 mb-4 border p-4 shadow"
              >
                <legend
                  class="fieldset-legend bg-base-100/70 rounded-2xl px-4 text-lg"
                  >Recettes à planifier</legend
                >
                <div class="flex flex-wrap gap-2 p-2">
                  {#each undatedMeals as undatedMeal (undatedMeal.id)}
                    {#each undatedMeal.recipes as recipe (recipe.recipeUuid)}
                      {const recipeName = $derived(
                        recipeDisplayNameByUuid(recipe.recipeUuid),
                      )}
                      <div
                        data-recipe-uuid={recipe.recipeUuid}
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
                      onEditToggle={() => void handleEditToggle(meal.id || "")}
                      onEditDone={() => void finishMealEpisode()}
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

<!-- Modal des champs publics d'un événement publié -->
{#if showPublicFieldsModal}
  <EventPublicFieldsModal
    isOpen={showPublicFieldsModal}
    bind:publicDescription
    bind:publicDateStart
    bind:publicDateEnd
    bind:publicLocation
    onCancel={handleCancelPublicFields}
    onConfirm={handleConfirmPublicFields}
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
