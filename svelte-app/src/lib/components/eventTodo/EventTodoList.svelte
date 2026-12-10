<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import EventTodoItem from "./EventTodoItem.svelte";
  import EventTodoModal from "./EventTodoModal.svelte";
  import type { EventContributor, EventTodo } from "$lib/types/events";
  import {
    deadlineState,
    isTodoCompleted,
    isTodoUnderstaffed,
    taskColumnFor,
    TASK_COLUMN_LABELS,
    TASK_COLUMN_ORDER,
    TASK_ON_LABELS,
    TASK_ON_ORDER,
    type TaskColumnKey,
  } from "$lib/utils/event-todo.utils";
  import { globalState } from "$lib/stores/GlobalState.svelte";
  import CheckboxBadge from "../ui/CheckboxBadge.svelte";

  interface Props {
    eventId: string;
    todos: EventTodo[];
    contributors?: EventContributor[];
    disabled?: boolean;
    /** Journées `YYYY-MM-DD` de l'événement : bornent les échéances des tâches et le gate « Fait » de leurs items. */
    eventStartDay?: string;
    eventEndDay?: string;
  }

  let {
    eventId,
    todos,
    contributors = [],
    disabled = false,
    eventStartDay,
    eventEndDay,
  }: Props = $props();

  // Filtres combinables (ET logique) — prédicats partagés avec la carte
  // (deadlineState / isTodoUnderstaffed), jamais redéfinis localement.
  let filters = $state({ mine: false, incomplete: false, overdue: false });

  const mineCount = $derived.by(() =>
    globalState.userId
      ? todos.filter((t) =>
          Array.isArray(t.assignedTo)
            ? t.assignedTo.includes(globalState.userId as string)
            : false,
        ).length
      : 0,
  );
  const incompleteCount = $derived(
    todos.filter((t) => !isTodoCompleted(t) && isTodoUnderstaffed(t)).length,
  );
  const overdueCount = $derived(
    todos.filter((t) => deadlineState(t) === "overdue").length,
  );

  const filteredTodos = $derived.by(() =>
    todos.filter((t) => {
      if (filters.mine) {
        if (
          !globalState.userId ||
          !Array.isArray(t.assignedTo) ||
          !t.assignedTo.includes(globalState.userId)
        ) {
          return false;
        }
      }
      if (
        filters.incomplete &&
        (isTodoCompleted(t) || !isTodoUnderstaffed(t))
      ) {
        return false;
      }
      if (filters.overdue && deadlineState(t) !== "overdue") return false;
      return true;
    }),
  );

  // Groupement par colonne d'affichage — source unique : une tâche comptée
  // est toujours une tâche rendue (plus de prédicat parallèle pour les
  // colonnes). Le moment stocké prime ; sans moment, l'échéance classe la
  // carte (`taskColumnFor`), faute d'échéance elle tombe en « non
  // précisé », rendu en bande au-dessus des trois colonnes temporelles.
  const groups = $derived.by(() => {
    const byColumn = new Map<TaskColumnKey, EventTodo[]>();

    // Tri par défaut dans un groupe : reste-à-faire d'abord, terminées en
    // dessous (indépendamment de l'échéance), puis échéance croissante
    // (sans échéance en dernier) au sein de chaque statut.
    const sortedTodos = [...filteredTodos].sort((a, b) => {
      const weightDiff =
        TASK_COLUMN_ORDER.indexOf(
          taskColumnFor(a.taskOn, a.dueDate, eventStartDay, eventEndDay),
        ) -
        TASK_COLUMN_ORDER.indexOf(
          taskColumnFor(b.taskOn, b.dueDate, eventStartDay, eventEndDay),
        );
      if (weightDiff !== 0) return weightDiff;

      const doneDiff = Number(isTodoCompleted(a)) - Number(isTodoCompleted(b));
      if (doneDiff !== 0) return doneDiff;

      const aDueDate = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
      const bDueDate = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
      return aDueDate - bDueDate;
    });

    for (const todo of sortedTodos) {
      const key = taskColumnFor(
        todo.taskOn,
        todo.dueDate,
        eventStartDay,
        eventEndDay,
      );
      const bucket = byColumn.get(key);
      if (bucket) bucket.push(todo);
      else byColumn.set(key, [todo]);
    }

    return byColumn;
  });

  const unspecifiedTodos = $derived(groups.get("unspecified") ?? []);
  const unspecifiedDoneCount = $derived(
    unspecifiedTodos.filter(isTodoCompleted).length,
  );
  const columns = $derived(
    TASK_ON_ORDER.filter((key) => groups.has(key)).map((key) => {
      const columnTodos = groups.get(key) ?? [];
      return {
        key,
        label: TASK_ON_LABELS[key],
        todos: columnTodos,
        doneCount: columnTodos.filter(isTodoCompleted).length,
      };
    }),
  );

  const numColumns = $derived(Math.min(Math.max(columns.length, 1), 3));

  // Modal State
  let showModal = $state(false);
  let todoToEdit = $state<EventTodo | null>(null);

  function handleAdd() {
    todoToEdit = null;
    showModal = true;
  }

  function handleEdit(todo: EventTodo) {
    todoToEdit = todo;
    showModal = true;
  }
</script>

<!-- Header / Actions + filtres -->
<div class="my-10 flex flex-wrap items-center justify-between gap-2">
  {#if todos.length > 0}
    <div
      class="flex flex-wrap gap-2"
      role="group"
      aria-label="Filtrer les tâches"
    >
      <CheckboxBadge
        checked={filters.mine}
        label={`Mes tâches (${mineCount})`}
        color={filters.mine ? "primary" : "secondary"}
        size="sm"
        disabled={disabled || (mineCount === 0 && !filters.mine)}
        onchange={() => (filters.mine = !filters.mine)}
      />
      <CheckboxBadge
        checked={filters.incomplete}
        label={`À compléter (${incompleteCount})`}
        color={filters.incomplete ? "warning" : "secondary"}
        size="sm"
        disabled={disabled || (incompleteCount === 0 && !filters.incomplete)}
        onchange={() => (filters.incomplete = !filters.incomplete)}
      />
      <CheckboxBadge
        checked={filters.overdue}
        label={`En retard (${overdueCount})`}
        color={filters.overdue ? "error" : "secondary"}
        size="sm"
        disabled={disabled || (overdueCount === 0 && !filters.overdue)}
        onchange={() => (filters.overdue = !filters.overdue)}
      />
    </div>
  {/if}
  <button
    class="btn btn-primary btn-sm ms-auto gap-2"
    onclick={handleAdd}
    {disabled}
  >
    <Plus class="size-4" /> Nouvelle tâche
  </button>
</div>

<!-- List - Grouped by taskOn type -->
{#if todos.length === 0}
  <div
    class="border-base-200 text-base-content/50 hover:border-primary/50 cursor-pointer rounded-lg border-2 border-dashed py-8 text-center text-sm italic transition-colors"
    onclick={handleAdd}
    onkeydown={(e) => e.key === "Enter" && handleAdd()}
    role="button"
    tabindex="0"
  >
    Aucune tâche pour le moment.
    <br />
    <span class="text-primary mt-1 inline-block font-medium"
      >Créer la première tâche +</span
    >
  </div>
{:else if filteredTodos.length === 0}
  <div
    class="border-base-200 text-base-content/50 rounded-lg border py-8 text-center text-sm"
  >
    Aucune tâche ne correspond à ces filtres.
    <button
      class="btn btn-ghost btn-sm"
      onclick={() =>
        (filters = { mine: false, incomplete: false, overdue: false })}
    >
      Réinitialiser les filtres
    </button>
  </div>
{:else}
  <!-- Bande « non précisé » : tâches sans moment stocké ni échéance
       classante, rendue en premier au-dessus des colonnes temporelles. -->
  {#if unspecifiedTodos.length > 0}
    <div class="mb-10">
      <div
        class="border-base-200 text-primary border-b pb-2 text-base font-semibold"
      >
        {TASK_COLUMN_LABELS.unspecified}
        <span class="text-base-content/40 ml-1 text-xs"
          >({unspecifiedDoneCount}/{unspecifiedTodos.length})</span
        >
      </div>
      <div class="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
        {#each unspecifiedTodos as todo (todo.id)}
          <EventTodoItem
            {todo}
            {eventId}
            onEdit={handleEdit}
            {disabled}
            {contributors}
            {eventStartDay}
            {eventEndDay}
          />
        {/each}
      </div>
    </div>
  {/if}

  <!-- Grid with columns based on unique taskOn types -->
  <div
    class="grid gap-10 {numColumns === 3
      ? 'grid-cols-1 md:grid-cols-3'
      : numColumns === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1'}"
  >
    {#each columns as column (column.key)}
      <div class="flex flex-col gap-3">
        <!-- Column Header -->
        <div
          class="border-base-200 text-primary border-b pb-2 text-sm font-semibold"
        >
          {column.label}
          <span class="text-base-content/40 ml-1 text-xs"
            >({column.doneCount}/{column.todos.length})</span
          >
        </div>

        <!-- Tasks in this column -->
        {#each column.todos as todo (todo.id)}
          <EventTodoItem
            {todo}
            {eventId}
            onEdit={handleEdit}
            {disabled}
            {contributors}
            {eventStartDay}
            {eventEndDay}
          />
        {/each}
      </div>
    {/each}
  </div>
{/if}

<!-- Modal -->
<EventTodoModal
  open={showModal}
  {eventId}
  {todoToEdit}
  {contributors}
  {eventStartDay}
  {eventEndDay}
  onClose={() => (showModal = false)}
/>
