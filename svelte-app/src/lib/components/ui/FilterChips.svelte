<script lang="ts" generics="T extends string">
  /**
   * Chips de facette multi-sélection, entièrement contrôlés : le parent
   * possède la sélection et reçoit chaque bascule.
   *
   * Grammaire visuelle : plein = inclus, pointillés = exclu (une sélection
   * existe), soft = neutre (aucune contrainte). Ce que signifie l'état neutre
   * — et ce que fait « Tous » — appartient au parent.
   */
  import type { Component } from "svelte";

  interface ChipItem<T extends string> {
    id: T;
    label: string;
    /** Icône optionnelle, rendue à 16 px. */
    icon?: Component<{ size?: number }>;
    /** Compteur optionnel affiché en badge. */
    count?: number;
    title?: string;
    disabled?: boolean;
  }

  interface Props<T extends string> {
    items: ChipItem<T>[];
    /** Identifiants inclus ; vide = aucune contrainte (au parent de décider). */
    selected: T[];
    onToggle: (id: T) => void;
    allLabel?: string;
    /** Vrai quand la facette est sans contrainte (chip « Tous » plein). */
    allActive?: boolean;
    onAll?: () => void;
    disabled?: boolean;
    ariaLabel?: string;
  }

  let {
    items,
    selected,
    onToggle,
    allLabel,
    allActive = false,
    onAll,
    disabled = false,
    ariaLabel,
  }: Props<T> = $props();

  function chipClass(included: boolean): string {
    if (included) return "btn-secondary";
    return selected.length === 0
      ? "btn-soft btn-secondary"
      : "btn-dash btn-secondary";
  }
</script>

<div
  class="flex flex-wrap items-center gap-2"
  role="group"
  aria-label={ariaLabel}
>
  {#if allLabel && onAll}
    <button
      type="button"
      class="btn btn-sm {allActive
        ? 'btn-secondary'
        : 'btn-soft btn-secondary'}"
      aria-pressed={allActive}
      onclick={onAll}
      {disabled}
    >
      {allLabel}
    </button>
  {/if}

  {#each items as item (item.id)}
    {const included = $derived(selected.includes(item.id))}
    <button
      type="button"
      class="btn btn-sm {chipClass(included)}"
      aria-pressed={included}
      onclick={() => onToggle(item.id)}
      disabled={disabled || item.disabled}
      title={item.title}
    >
      {#if item.icon}
        {const Icon = $derived(item.icon)}
        <Icon size={16} />
      {/if}
      <span>{item.label}</span>
      {#if item.count !== undefined}
        <span class="badge badge-sm badge-outline tabular-nums"
          >{item.count}</span
        >
      {/if}
    </button>
  {/each}
</div>
