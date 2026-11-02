<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import EventTodoItem from "./EventTodoItem.svelte";
  import EventTodoModal from "./EventTodoModal.svelte";
  import type {
    EventContributor,
    EventTodo,
    EventTodoTaskOn,
  } from "$lib/types/events";
  import {
    normalizeTaskOn,
    TASK_ON_LABELS,
    TASK_ON_ORDER,
  } from "$lib/utils/event-todo.utils";

  interface Props {
    eventId: string;
    todos: EventTodo[];
    contributors?: EventContributor[];
    disabled?: boolean;
  }

  let { eventId, todos, contributors = [], disabled = false }: Props = $props();

  // Groupement par moment — source unique des colonnes : une tâche comptée est
  // toujours une tâche rendue (plus de prédicat parallèle pour les colonnes).
  const columns = $derived.by(() => {
    const groups = new Map<EventTodoTaskOn, EventTodo[]>();

    const sortedTodos = [...todos].sort((a, b) => {
      const weightDiff =
        TASK_ON_ORDER.indexOf(normalizeTaskOn(a.taskOn)) -
        TASK_ON_ORDER.indexOf(normalizeTaskOn(b.taskOn));
      if (weightDiff !== 0) return weightDiff;

      const aDueDate = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
      const bDueDate = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
      return aDueDate - bDueDate;
    });

    for (const todo of sortedTodos) {
      const key = normalizeTaskOn(todo.taskOn);
      const bucket = groups.get(key);
      if (bucket) bucket.push(todo);
      else groups.set(key, [todo]);
    }

    return TASK_ON_ORDER.filter((key) => groups.has(key)).map((key) => ({
      key,
      label: TASK_ON_LABELS[key],
      todos: groups.get(key) ?? [],
    }));
  });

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

<!-- Header / Actions -->
<div class="mb-4 flex items-center justify-end">
  <button class="btn btn-primary btn-sm gap-2" onclick={handleAdd} {disabled}>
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
{:else}
  <!-- Grid with columns based on unique taskOn types -->
  <div
    class="grid gap-4 {numColumns === 3
      ? 'grid-cols-1 md:grid-cols-3'
      : numColumns === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1'}"
  >
    {#each columns as column (column.key)}
      <div class="flex flex-col gap-3">
        <!-- Column Header -->
        <div
          class="border-base-200 text-base-content/70 border-b pb-2 text-sm font-medium"
        >
          {column.label}
          <span class="text-base-content/40 ml-1 text-xs"
            >({column.todos.length})</span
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
  onClose={() => (showModal = false)}
/>
