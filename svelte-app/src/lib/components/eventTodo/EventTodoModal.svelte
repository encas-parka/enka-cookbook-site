<script lang="ts">
  import {
    Flag,
    Calendar,
    Users,
    Clock,
    Save,
    Plus,
    Check,
    AlignLeft,
    List,
  } from "@lucide/svelte";
  import { eventTodosStore } from "$lib/stores/EventTodosStore.svelte";
  import type { EventTodo } from "$lib/types/events";
  import type { EventContributor } from "$lib/types/events";
  import type {
    EventTodoPriority,
    EventTodoStatus,
    EventTodoTaskOn,
  } from "$lib/types/events";
  import { nanoid } from "nanoid";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import {
    dueDateWindow,
    isDueDateCoherent,
    normalizeTaskOn,
    taskColumnFor,
    TASK_COLUMN_LABELS,
  } from "$lib/utils/event-todo.utils";
  import { formatInputDayMonth } from "$lib/utils/date-helpers";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { IntentKey } from "$lib/db-sync/intent-key";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import ModalContainer from "$lib/components/ui/modal/ModalContainer.svelte";
  import ModalHeader from "$lib/components/ui/modal/ModalHeader.svelte";
  import ModalContent from "$lib/components/ui/modal/ModalContent.svelte";
  import ModalFooter from "$lib/components/ui/modal/ModalFooter.svelte";
  import BtnGroupCheck from "$lib/components/ui/BtnGroupCheck.svelte";

  interface Props {
    open: boolean;
    eventId: string;
    todoToEdit?: EventTodo | null;
    contributors?: EventContributor[];
    /** Journées locales `YYYY-MM-DD` de l'événement ; absentes = échéance non bornée. */
    eventStartDay?: string;
    eventEndDay?: string;
    onClose: () => void;
  }

  let {
    open,
    eventId,
    todoToEdit,
    contributors = [],
    eventStartDay,
    eventEndDay,
    onClose,
  }: Props = $props();

  /**
   * Vie de la modale : une soumission échouée puis rejouée garde ses ids, et
   * une autre cible (événement) ne reprend jamais ceux d'une précédente.
   */
  const intent = $derived(new IntentKey(`event-todo:modal:${eventId}`));

  // Limites alignées sur les `max` PocketBase des champs `task` (250) et
  // `taskDescription` (2000) de `event_todos` — jamais l'une sans l'autre.
  const TASK_NAME_MAX_LENGTH = 250;
  const TASK_DESCRIPTION_MAX_LENGTH = 2000;

  // Form State — `taskOn` vide = moment non précisé (état légitime, aucun défaut forcé).
  let taskName = $state("");
  let taskDescription = $state("");
  let priority = $state<EventTodoPriority>("medium" as EventTodoPriority);
  let taskOn = $state<EventTodoTaskOn | "">("");
  let requiredPeopleNb = $state(1);
  let dueDate = $state<string>(""); // YYYY-MM-DD
  let assignedTo = $state<string[]>([]); // Array of user IDs

  // Loading State
  let isSaving = $state(false);

  // Tab State
  let activeTab = $state<"individual" | "bulk">("individual");

  // Predefined tasks
  const predefinedTasks = {
    unspecified: ["Coordination", "Gestion matos"],
    beforeEvent: [
      "Gestion de l'approvisionnement / courses",
      "Choix des recettes/menus",
      "Communication (mail, texto, affiches)",
      "Préparation Matos",
    ],
    onEvent: ["Préparations des recettes", "Service", "Rangement", "Vaisselle"],
    afterEvent: ["Retour matos", "Démontage cuisine", "Gestion des restes"],
  } as const;

  // Initialize from edit mode - use derived to compute initial values
  const initialValues = $derived.by(() => {
    if (!todoToEdit) {
      return {
        taskName: "",
        taskDescription: "",
        priority: "medium" as EventTodoPriority,
        taskOn: "" as EventTodoTaskOn | "",
        requiredPeopleNb: 1,
        dueDate: "",
        assignedTo: [] as string[],
      };
    }

    return {
      taskName: todoToEdit.taskName,
      taskDescription: todoToEdit.taskDescription || "",
      priority: (todoToEdit.priority || "medium") as EventTodoPriority,
      taskOn: (todoToEdit.taskOn || "") as EventTodoTaskOn | "",
      requiredPeopleNb: todoToEdit.requiredPeopleNb || 1,
      dueDate: todoToEdit.dueDate ? todoToEdit.dueDate.split("T")[0] : "",
      assignedTo: todoToEdit.assignedTo ? [...todoToEdit.assignedTo] : [],
    };
  });

  // Fenêtre d'échéance du moment choisi (bornes incluses) : pilote les
  // min/max de l'input date et le texte d'aide. Absente = non bornée.
  const dueWindow = $derived(dueDateWindow(taskOn, eventStartDay, eventEndDay));
  const dueWindowHint = $derived.by(() => {
    // Moment choisi : fenêtre attendue. Moment non précisé + échéance :
    // aperçu de la colonne d'affichage dérivée de l'échéance.
    if (!normalizeTaskOn(taskOn)) {
      if (!dueDate) return "";
      const column = taskColumnFor(null, dueDate, eventStartDay, eventEndDay);
      return column === "unspecified"
        ? "Sans fenêtre d'événement, affichée dans « Non précisé »"
        : `Affichée dans « ${TASK_COLUMN_LABELS[column]} »`;
    }
    const { min, max } = dueWindow;
    if (min && max)
      return `Du ${formatInputDayMonth(min)} au ${formatInputDayMonth(max)}`;
    if (max) return `Au plus tard le ${formatInputDayMonth(max)}`;
    if (min) return `À partir du ${formatInputDayMonth(min)}`;
    return "";
  });

  /**
   * Changement de Moment : une échéance devenue incohérente est vidée
   * (plutôt que de bloquer la sauvegarde sur un champ que l'utilisateur
   * vient de déclasser). À l'ouverture en édition, une échéance legacy
   * incohérente n'est pas effacée en silence : la sauvegarde la bloque.
   */
  function handleTaskOnChange(event: Event) {
    const next = (event.currentTarget as HTMLSelectElement).value;
    if (
      dueDate &&
      !isDueDateCoherent(next, dueDate, eventStartDay, eventEndDay)
    ) {
      dueDate = "";
    }
  }

  // Initialize form when modal opens
  $effect(() => {
    if (open) {
      // Reset tab to individual when opening modal
      if (todoToEdit) {
        activeTab = "individual";
      } else {
        activeTab = "individual";
      }

      const values = initialValues;
      taskName = values.taskName;
      taskDescription = values.taskDescription;
      priority = values.priority;
      taskOn = values.taskOn;
      requiredPeopleNb = values.requiredPeopleNb;
      dueDate = values.dueDate;
      assignedTo = values.assignedTo;
    }
  });

  function resetForm() {
    taskName = "";
    taskDescription = "";
    priority = "medium" as EventTodoPriority;
    taskOn = "";
    requiredPeopleNb = 1;
    dueDate = "";
    assignedTo = [];
  }

  async function handleSave(createAnother = false) {
    if (!allowWrite()) return;
    if (!taskName.trim()) {
      toastService.warning("Le titre de la tâche est requis");
      return;
    }
    if (taskName.length > TASK_NAME_MAX_LENGTH) {
      toastService.warning(
        `Le titre ne peut pas dépasser ${TASK_NAME_MAX_LENGTH} caractères`,
      );
      return;
    }
    if (taskDescription.length > TASK_DESCRIPTION_MAX_LENGTH) {
      toastService.warning(
        `La description ne peut pas dépasser ${TASK_DESCRIPTION_MAX_LENGTH} caractères`,
      );
      return;
    }
    if (!isDueDateCoherent(taskOn, dueDate, eventStartDay, eventEndDay)) {
      toastService.warning("Échéance incohérente avec le moment de la tâche");
      return;
    }

    isSaving = true;
    try {
      const now = new Date().toISOString();

      if (todoToEdit) {
        // Update existing todo
        const updates: Partial<EventTodo> = {
          taskName,
          taskDescription: taskDescription || null,
          priority,
          taskOn: taskOn || null,
          requiredPeopleNb,
          dueDate: dueDate ? new Date(dueDate).toISOString() : null,
          assignedTo: assignedTo.length > 0 ? assignedTo : null,
        };

        await eventTodosStore.updateTodo(eventId, todoToEdit.id, updates);
        toastService.success("Tâche mise à jour");
        handleClose();
      } else {
        // Create new todo
        const newTodo: EventTodo = {
          id: nanoid(10),
          taskName,
          taskDescription: taskDescription || null,
          priority,
          taskOn: taskOn || null,
          requiredPeopleNb,
          dueDate: dueDate ? new Date(dueDate).toISOString() : null,
          assignedTo: assignedTo.length > 0 ? assignedTo : null,
          status: "todo" as EventTodoStatus,
        };

        await eventTodosStore.addTodo(eventId, newTodo, intent);
        intent.clear();
        toastService.success("Tâche créée");

        if (createAnother) {
          resetForm();
          // Keep modal open
        } else {
          handleClose();
        }
      }
    } catch (e) {
      reportActionError(e, { context: "EventTodoModal.save" });
    } finally {
      isSaving = false;
    }
  }

  function handleClose() {
    resetForm();
    onClose();
  }

  // Handle assignee toggle from BtnGroupCheck. La relation PB `assignedTo`
  // est multi-valuée : chaque personne s'ajoute ou se retire indépendamment.
  function handleToggleAssignee(userId: string) {
    assignedTo = assignedTo.includes(userId)
      ? assignedTo.filter((id) => id !== userId)
      : [...assignedTo, userId];
  }

  // Bulk task state
  type BulkTaskItem = {
    taskName: string;
    taskOn: EventTodoTaskOn | "";
    enabled: boolean;
    requiredPeopleNb: number;
  };

  let bulkTasks = $state<BulkTaskItem[]>([]);

  $effect(() => {
    if (open && activeTab === "bulk") {
      bulkTasks = [
        ...predefinedTasks.unspecified.map(
          (taskName) =>
            ({
              taskName,
              taskOn: "",
              enabled: true,
              requiredPeopleNb: 1,
            }) as BulkTaskItem,
        ),
        ...predefinedTasks.beforeEvent.map(
          (taskName) =>
            ({
              taskName,
              taskOn: "beforeEvent" as EventTodoTaskOn,
              enabled: true,
              requiredPeopleNb: 1,
            }) as BulkTaskItem,
        ),
        ...predefinedTasks.onEvent.map(
          (taskName) =>
            ({
              taskName,
              taskOn: "onEvent" as EventTodoTaskOn,
              enabled: true,
              requiredPeopleNb: 1,
            }) as BulkTaskItem,
        ),
        ...predefinedTasks.afterEvent.map(
          (taskName) =>
            ({
              taskName,
              taskOn: "afterEvent" as EventTodoTaskOn,
              enabled: false,
              requiredPeopleNb: 1,
            }) as BulkTaskItem,
        ),
      ];
    }
  });

  async function handleBulkSave() {
    if (!allowWrite()) return;
    const enabledTasks = bulkTasks.filter((t) => t.enabled);

    if (enabledTasks.length === 0) {
      toastService.warning("Sélectionnez au moins une tâche");
      return;
    }

    isSaving = true;
    try {
      const now = new Date().toISOString();
      const newTodos: EventTodo[] = enabledTasks.map((task) => ({
        id: nanoid(10),
        taskName: task.taskName,
        taskDescription: null,
        priority: "medium" as EventTodoPriority,
        taskOn: task.taskOn || null,
        requiredPeopleNb: task.requiredPeopleNb,
        dueDate: null,
        assignedTo: null,
        status: "todo" as EventTodoStatus,
      }));

      await eventTodosStore.addTodos(eventId, newTodos, intent);
      intent.clear();
      toastService.success(`${newTodos.length} tâche(s) créée(s)`);
      handleClose();
    } catch (e) {
      reportActionError(e, { context: "EventTodoModal.createMany" });
    } finally {
      isSaving = false;
    }
  }

  function toggleBulkTask(index: number) {
    bulkTasks[index].enabled = !bulkTasks[index].enabled;
  }

  function updateBulkTaskPeople(index: number, value: number) {
    bulkTasks[index].requiredPeopleNb = value;
  }

  // Build items for BtnGroupCheck
  const assigneeItems = $derived.by(() => {
    const items = [
      {
        id: globalState.userId || "",
        label: "Moi",
        selected: assignedTo.includes(globalState.userId || ""),
      },
    ];

    contributors.forEach((contributor) => {
      if (contributor.id !== globalState.userId) {
        items.push({
          id: contributor.id,
          label:
            contributor.name ||
            contributor.email ||
            contributor.id.substring(0, 5),
          selected: assignedTo.includes(contributor.id),
        });
      }
    });

    return items;
  });
</script>

<ModalContainer
  isOpen={open}
  onClose={handleClose}
  maxWidth="lg"
  maxHeight="xl"
>
  <ModalHeader
    title={todoToEdit ? "Modifier la Tâche" : "Nouvelle Tâche"}
    onClose={handleClose}
  />

  <ModalContent>
    {#if !todoToEdit}
      <div role="tablist" class="tabs tabs-border sm:tabs-lg mb-4 font-bold">
        <button
          role="tab"
          class="tab {activeTab === 'individual' ? 'tab-active' : ''}"
          onclick={() => (activeTab = "individual")}
        >
          <AlignLeft class="me-2 size-4" /> Tâche
        </button>
        <button
          role="tab"
          class="tab {activeTab === 'bulk' ? 'tab-active' : ''}"
          onclick={() => (activeTab = "bulk")}
        >
          <List class="me-2 size-4" /> Listes prédéfinies
        </button>
      </div>
    {/if}

    {#if todoToEdit || activeTab === "individual"}
      <div class="space-y-4">
        <!-- Title -->
        <fieldset class="fieldset">
          <legend class="fieldset-legend">Titre</legend>
          <label class="input w-full">
            <input
              type="text"
              placeholder="Ex: Acheter du pain, Préparer la salle..."
              maxlength={TASK_NAME_MAX_LENGTH}
              class="grow"
              bind:value={taskName}
            />
          </label>
        </fieldset>

        <!-- Description -->
        <fieldset class="fieldset">
          <legend class="fieldset-legend flex items-center gap-2">
            <AlignLeft class="size-4 opacity-50" /> Description
          </legend>
          <textarea
            class="textarea h-24 w-full"
            placeholder="Détails supplémentaires..."
            maxlength={TASK_DESCRIPTION_MAX_LENGTH}
            bind:value={taskDescription}></textarea>
        </fieldset>

        <div class="flex flex-wrap gap-4">
          <!-- Priority -->
          <!-- <fieldset class="fieldset">
          <legend class="fieldset-legend flex items-center gap-2">
            <Flag class="size-4 opacity-50" /> Priorité
          </legend>
          <select class="select w-full" bind:value={priority}>
            <option value="low">Basse</option>
            <option value="medium">Moyenne</option>
            <option value="high">Haute</option>
          </select>
        </fieldset> -->

          <!-- Moment (TaskOn) -->
          <fieldset class="fieldset w-80">
            <legend class="fieldset-legend flex items-center gap-2">
              <Clock class="size-4 opacity-50" /> Moment
            </legend>
            <select
              class="select"
              bind:value={taskOn}
              onchange={handleTaskOnChange}
            >
              <option value="">Non précisé</option>
              <option value="beforeEvent">Avant l'événement</option>
              <option value="onEvent">Pendant l'événement</option>
              <option value="afterEvent">Après l'événement</option>
            </select>
          </fieldset>
          <!-- Due Date -->
          <fieldset class="fieldset w-80">
            <legend class="fieldset-legend flex items-center gap-2">
              <Calendar class="size-4 opacity-50" /> Échéance
            </legend>
            <label class="input w-full">
              <input
                type="date"
                class="grow"
                min={dueWindow.min}
                max={dueWindow.max}
                bind:value={dueDate}
              />
            </label>
            {#if dueWindowHint}
              <p class="mt-1 text-xs opacity-70">{dueWindowHint}</p>
            {/if}
          </fieldset>

          <!-- Required People -->
          <fieldset class="fieldset">
            <legend class="fieldset-legend flex items-center gap-2">
              <Users class="size-4 opacity-50" /> Personnes requises
            </legend>
            <label class="input w-full">
              <input
                type="number"
                {@attach selectOnFocus}
                min="1"
                class="grow"
                bind:value={requiredPeopleNb}
              />
            </label>
          </fieldset>
        </div>

        <!-- Assignees Selection -->
        <fieldset class="fieldset">
          <legend class="fieldset-legend flex items-center gap-2">
            <Users class="size-4 opacity-50" /> Assignation ({assignedTo.length}/{requiredPeopleNb})
            {#if assignedTo.length < requiredPeopleNb}
              <span class="badge badge-sm badge-warning"
                >Manque {requiredPeopleNb - assignedTo.length} pers.</span
              >
            {:else}
              <span class="badge badge-sm badge-success flex items-center gap-1"
                ><Check class="size-3" /> ok</span
              >
            {/if}
          </legend>

          <BtnGroupCheck
            items={assigneeItems}
            size="lg"
            color="primary"
            onToggleItem={handleToggleAssignee}
          />
        </fieldset>
      </div>
    {:else}
      <div class="space-y-6">
        {#each ["", "beforeEvent", "onEvent", "afterEvent"] as moment}
          {const momentLabel = $derived(
            moment === ""
              ? "Non précisé"
              : moment === "beforeEvent"
                ? "Avant l'événement"
                : moment === "onEvent"
                  ? "Pendant l'événement"
                  : "Après l'événement",
          )}
          {const momentTasks = $derived(
            bulkTasks.filter((t) => t.taskOn === moment),
          )}

          {#if momentTasks.length > 0}
            <div class="collapse-arrow bg-base-200 collapse">
              <input type="checkbox" checked />
              <div
                class="collapse-title flex items-center gap-2 text-base font-medium"
              >
                <Clock class="size-4 opacity-50" />
                {momentLabel} ({momentTasks.filter((t) => t.enabled)
                  .length}/{momentTasks.length})
              </div>
              <div class="collapse-content">
                <div class="mt-4 space-y-3">
                  {#each momentTasks as task, index}
                    {const globalIndex = $derived(bulkTasks.indexOf(task))}
                    <div
                      class="bg-base-100 flex items-center gap-4 rounded-lg p-3"
                    >
                      <input
                        type="checkbox"
                        class="checkbox checkbox-primary"
                        checked={task.enabled}
                        onchange={() => toggleBulkTask(globalIndex)}
                      />
                      <input
                        type="text"
                        class="input flex-1"
                        value={task.taskName}
                        disabled={!task.enabled}
                      />
                      <div class="flex items-center gap-2">
                        <Users class="size-4 opacity-50" />
                        <input
                          type="number"
                          {@attach selectOnFocus}
                          class="input w-20"
                          min="1"
                          bind:value={task.requiredPeopleNb}
                          disabled={!task.enabled}
                        />
                      </div>
                    </div>
                  {/each}
                </div>
              </div>
            </div>
          {/if}
        {/each}
      </div>
    {/if}
  </ModalContent>

  <ModalFooter>
    {#if activeTab === "bulk"}
      <button
        type="button"
        class="btn btn-primary"
        onclick={handleBulkSave}
        disabled={isSaving}
      >
        {#if isSaving}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <List class="size-4" />
        {/if}
        Créer les tâches sélectionnées
      </button>
    {:else}
      {#if !todoToEdit}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={() => handleSave(true)}
          disabled={isSaving}
        >
          <Plus class="size-4" /> Sauvegarder & Créer
        </button>
      {/if}
      <button
        type="button"
        class="btn btn-primary"
        onclick={() => handleSave(false)}
        disabled={isSaving}
      >
        {#if isSaving}
          <span class="loading loading-sm loading-spinner"></span>
        {:else}
          <Save class="size-4" />
        {/if}
        {todoToEdit ? "Mettre à jour" : "Créer la tâche"}
      </button>
    {/if}
  </ModalFooter>
</ModalContainer>
