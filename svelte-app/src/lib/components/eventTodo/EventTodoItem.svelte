<script lang="ts">
  import {
    Users,
    UserMinus,
    UserPlus,
    Calendar,
    Clock,
    ChevronDown,
    AlertTriangle,
    PencilLine,
  } from "@lucide/svelte";
  import type { EventTodo, EventContributor } from "$lib/types/events";
  import type { EventTodoStatus } from "$lib/types/events";
  import { eventTodosStore } from "$lib/stores/EventTodosStore.svelte";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import {
    canMarkDone,
    deadlineState,
    normalizeTaskOn,
  } from "$lib/utils/event-todo.utils";
  import CheckboxBadge from "../ui/CheckboxBadge.svelte";

  interface Props {
    todo: EventTodo;
    eventId: string;
    onEdit: (todo: EventTodo) => void;
    disabled?: boolean;
    contributors?: EventContributor[];
    /** Journées locales `YYYY-MM-DD` de l'événement ; absentes = aucun gate de date sur « Fait ». */
    eventStartDay?: string;
    eventEndDay?: string;
  }

  let {
    todo,
    eventId,
    onEdit,
    disabled = false,
    contributors = [],
    eventStartDay,
    eventEndDay,
  }: Props = $props();

  // Action en cours : pilote le spinner du bouton concerné et la désactivation
  // des trois actions pendant l'appel (un seul geste d'écriture à la fois).
  let updatingAction = $state<"status" | "assign" | null>(null);
  const isUpdating = $derived(updatingAction !== null);

  // Description tronquée à 2 lignes : dépliage sur place plutôt que lecture
  // via la modale d'édition. Le seuil évite un bouton pour une ligne courte.
  const DESCRIPTION_EXPAND_MIN_LENGTH = 120;
  let descriptionExpanded = $state(false);
  const isDescriptionExpandable = $derived(
    (todo.taskDescription?.length ?? 0) > DESCRIPTION_EXPAND_MIN_LENGTH,
  );

  // Parse assignedTo - now it's string[] | null directly
  const assignedList = $derived(
    Array.isArray(todo.assignedTo) ? todo.assignedTo : [],
  );

  const isAssigned = $derived(
    globalState.userId && assignedList.includes(globalState.userId),
  );

  // Derive assignee information with avatars
  const assigneeInfos = $derived.by(() => {
    if (!todo.assignedTo) return [];
    return todo.assignedTo.map((userId: string) => {
      const contributor = contributors.find((c) => c.id === userId);
      const isCurrentUser = userId === globalState.userId;
      const name =
        contributor?.name || (isCurrentUser ? "Moi" : userId.substring(0, 5));
      return { userId, name, isCurrentUser };
    });
  });

  const requiredNb = $derived(todo.requiredPeopleNb || 1);
  const missingNb = $derived(Math.max(requiredNb - assigneeInfos.length, 0));

  const isDone = $derived(todo.status === "done");
  // Moment stocké normalisé (null = non précisé) : pilote le gate de la
  // checkbox — une tâche ne se marque « fait » qu'à partir du moment où
  // elle peut exister dans la fenêtre de l'événement. Le gate suit le
  // stocké, pas la colonne dérivée d'affichage de la liste.
  const moment = $derived(normalizeTaskOn(todo.taskOn));
  const canComplete = $derived(canMarkDone(moment, eventStartDay, eventEndDay));
  const doneTitle = $derived(
    !canComplete
      ? moment === "afterEvent"
        ? "Disponible à partir de la fin de l'événement"
        : "Disponible à partir du début de l'événement"
      : isDone
        ? "Marquer à faire"
        : "Marquer comme fait",
  );
  const deadline = $derived(deadlineState(todo));
  const dueLabel = $derived(
    todo.dueDate
      ? new Date(todo.dueDate).toLocaleDateString("fr-FR", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : "",
  );
  const assigneeNamesLabel = $derived(
    assigneeInfos.map((a) => a.name).join(", "),
  );

  // Bordure d'état (pattern des cartes dashboard) : toujours présente en
  // largeur pour ne rien décaler, prioritaire finie > retard > incomplet.
  // Elle redouble un libellé (badge d'échéance, hint « Manque »), jamais seule.
  const edgeClass = $derived(
    isDone
      ? "border-l-success/60"
      : deadline === "overdue"
        ? "border-l-error/70"
        : missingNb > 0
          ? "border-l-warning/70"
          : "border-l-transparent",
  );

  async function handleToggleStatus() {
    if (!allowWrite()) return;
    if (isUpdating || disabled || !canComplete) return;

    // Simplified: toggle between todo and done
    const s = todo.status as string;
    const next: EventTodoStatus = (
      s === "done" ? "todo" : "done"
    ) as EventTodoStatus;

    updatingAction = "status";
    try {
      await eventTodosStore.updateTodo(eventId, todo.id, { status: next });
    } catch (err) {
      reportActionError(err, { context: "EventTodoItem.toggleStatus" });
    } finally {
      updatingAction = null;
    }
  }

  async function handleToggleAssign() {
    if (!allowWrite()) return;
    if (!globalState.userId || isUpdating || disabled) return;

    // Relation PB multi-valuée : on ajoute ou retire l'utilisateur courant du
    // tableau d'assignés. `joining` est figé avant l'await — le message décrit
    // l'action intentée, pas l'état relu après l'écriture.
    const joining = !isAssigned;
    const newAssigned = joining
      ? [...assignedList, globalState.userId]
      : assignedList.filter((id: string) => id !== globalState.userId);

    updatingAction = "assign";
    try {
      await eventTodosStore.updateTodo(eventId, todo.id, {
        assignedTo: newAssigned.length > 0 ? newAssigned : null,
      });
      toastService.success(
        joining ? "Vous avez rejoint la tâche" : "Vous avez quitté la tâche",
      );
    } catch (e) {
      reportActionError(e, { context: "EventTodoItem.toggleAssign" });
    } finally {
      updatingAction = null;
    }
  }
</script>

<div
  class={[
    `border-base-200 rounded-box relative border border-l-4 ${edgeClass} p-4 shadow-sm ${isDone ? "bg-base-200/40" : "bg-base-100"}`,
    { "opacity-50": isUpdating },
  ]}
  aria-busy={isUpdating}
>
  <div class="flex flex-col gap-3">
    <!-- Left: Status + Content -->
    <div class="flex min-w-0 items-start gap-3">
      <!-- Content -->
      <div class="flex min-w-0 grow flex-col gap-4">
        <!-- Title + Due date -->
        <div class="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div
            class="min-w-0 flex-1 text-base font-semibold {isDone
              ? 'line-through opacity-50'
              : ''}"
          >
            {todo.taskName}
          </div>

          {#if todo.dueDate}
            {#if deadline === "overdue"}
              <span class="badge badge-error badge-soft ms-auto gap-1">
                <AlertTriangle class="size-4 shrink-0" />
                En retard · {dueLabel}
              </span>
            {:else if deadline === "today"}
              <span class="badge badge-warning badge-soft ms-auto gap-1">
                <Clock class="size-4 shrink-0" />
                Aujourd'hui
              </span>
            {:else if deadline === "tomorrow"}
              <span class="badge badge-info badge-soft ms-auto gap-1">
                <Calendar class="size-4 shrink-0" />
                Demain · {dueLabel}
              </span>
            {:else}
              <div
                class="ms-auto flex items-center gap-1.5 text-sm {isDone
                  ? 'opacity-60'
                  : ''}"
              >
                <Calendar class="size-4 shrink-0 opacity-70" />
                <span>Avant le</span>
                <span class="font-medium">{dueLabel}</span>
              </div>
            {/if}
          {/if}
        </div>

        <!-- Meta Information Grid -->
        <!-- Assignees -->
        {#if isDone}
          {#if assigneeInfos.length > 0}
            <div class="text-base-content/50 flex items-center gap-2 text-sm">
              <Users class="size-4 shrink-0" />
              <span class="min-w-0 truncate">{assigneeNamesLabel}</span>
              <span class="badge badge-neutral badge-soft badge-sm shrink-0">
                Terminée
              </span>
            </div>
          {/if}
        {:else}
          <div class="flex flex-col gap-1">
            <div class="flex items-center gap-2">
              <Users
                class="size-4 shrink-0 {missingNb > 0
                  ? 'text-warning'
                  : 'text-success'}"
              />
              <span
                class="text-sm font-medium {missingNb > 0
                  ? 'text-warning'
                  : 'text-success'}"
              >
                ({assigneeInfos.length}/{requiredNb}) :
              </span>
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                {#each assigneeInfos.slice(0, 3) as assignee (assignee.userId)}
                  <div
                    title={assignee.name +
                      (assignee.isCurrentUser ? " (vous)" : "")}
                  >
                    <div
                      class="badge badge-soft badge-sm badge-info {assignee.isCurrentUser &&
                        'ring-info font-semibold ring-1'}"
                    >
                      <span>{assignee.name}</span>
                    </div>
                  </div>
                {/each}

                {#if assigneeInfos.length > 3}
                  <div title="+{assigneeInfos.length - 3} autres">
                    <div class="bg-base-300 text-base-content w-7 rounded-full">
                      <span class="text-base">+{assigneeInfos.length - 3}</span>
                    </div>
                  </div>
                {/if}
              </div>
            </div>
            {#if missingNb > 0}
              <p class="text-warning text-xs">
                Manque {missingNb} pers.
              </p>
            {/if}
          </div>
        {/if}

        <!-- Description (if exists) -->
        {#if todo.taskDescription}
          <div>
            <p
              class="text-base-content/60 mt-1 text-sm {descriptionExpanded
                ? ''
                : 'line-clamp-2'}"
            >
              {todo.taskDescription}
            </p>
            {#if isDescriptionExpandable}
              <button
                type="button"
                class="btn btn-ghost btn-sm text-primary -ms-2 mt-0.5 gap-1"
                aria-expanded={descriptionExpanded}
                onclick={() => (descriptionExpanded = !descriptionExpanded)}
              >
                {descriptionExpanded ? "Réduire" : "Lire la suite"}
                <ChevronDown
                  class="size-4 transition-transform {descriptionExpanded
                    ? 'rotate-180'
                    : ''}"
                />
              </button>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </div>
  <!-- Actions -->
  <div class="mt-4 flex items-center justify-between gap-2">
    <CheckboxBadge
      checked={isDone}
      label="Fait"
      size="md"
      disabled={disabled || isUpdating || !canComplete}
      title={doneTitle}
      bgUnchecked="bg-warning/20 hover:bg-success/25"
      bgChecked="bg-success/25 hover:bg-warning/25"
      onchange={handleToggleStatus}
    />
    <div class="ms-auto flex gap-2">
      <!-- Assign/Unassign button : sans objet sur une tâche terminée -->
      {#if !isDone}
        {#if !isAssigned}
          <button
            class="btn btn-outline btn-primary btn-sm gap-1"
            onclick={handleToggleAssign}
            disabled={disabled || isUpdating}
          >
            {#if updatingAction === "assign"}
              <span class="loading loading-spinner loading-xs"></span>
            {:else}
              <UserPlus class="size-4" />
            {/if}
            <span>M'inscrire</span>
          </button>
        {:else if isAssigned}
          <button
            class="btn btn-outline btn-neutral btn-sm gap-1"
            onclick={handleToggleAssign}
            disabled={disabled || isUpdating}
          >
            {#if updatingAction === "assign"}
              <span class="loading loading-spinner loading-xs"></span>
            {:else}
              <UserMinus class="size-4" />
            {/if}
            <span>Se désinscrire</span>
          </button>
        {/if}
      {/if}

      <!-- Edit button (always visible) -->
      <button
        class="btn btn-square btn-sm"
        onclick={() => onEdit(todo)}
        disabled={disabled || isUpdating}
        aria-label="Modifier la tâche"
        title="Modifier la tâche"
      >
        <PencilLine class="size-4" />
      </button>
    </div>
  </div>
</div>
