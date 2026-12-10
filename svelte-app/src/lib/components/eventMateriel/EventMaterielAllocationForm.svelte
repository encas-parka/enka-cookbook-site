<script lang="ts">
  import type {
    EventMaterielType,
    EventMaterielStatus,
  } from "$lib/types/event-materiel.types";
  import { getEventMaterielStatusConfig } from "$lib/utils/materiel.utils";
  import { Hash, MapPin, User, CircleDot, CircleAlert } from "@lucide/svelte";
  import { toastService } from "$lib/services/toast.service.svelte";

  interface Props {
    maxQuantity: number;
    headerName: string;
    headerType: EventMaterielType;
    presetStatus?: EventMaterielStatus;
    defaultWho?: string;
    onSubmit: (data: {
      quantity: number;
      status: EventMaterielStatus;
      who: string;
      where: string;
      notes?: string;
    }) => Promise<void>;
    onCancel: () => void;
  }

  let {
    maxQuantity,
    headerName,
    headerType,
    presetStatus,
    defaultWho,
    onSubmit,
    onCancel,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  let quantity = $state(Math.min(1, maxQuantity));
  // svelte-ignore state_referenced_locally
  let status = $state<EventMaterielStatus>(presetStatus ?? "to_check");
  // svelte-ignore state_referenced_locally
  let who = $state(defaultWho ?? "");
  let where = $state("");
  let notes = $state("");
  let submitting = $state(false);
  let attempted = $state(false);

  const statuses: { value: EventMaterielStatus; label: string }[] = [
    "to_check",
    "confirmed",
  ].map((s) => ({
    value: s as EventMaterielStatus,
    label: getEventMaterielStatusConfig(s).label,
  }));

  const statusClass = $derived(
    getEventMaterielStatusConfig(status).selectClass,
  );

  const needsSource = $derived(status === "to_check" || status === "confirmed");

  const whoOrWhereError = $derived(
    attempted && needsSource && !who.trim() && !where.trim(),
  );

  const whoError = $derived(whoOrWhereError && !who.trim());
  const whereError = $derived(whoOrWhereError && !where.trim());

  const exceedsMax = $derived(maxQuantity > 0 && quantity > maxQuantity);
  const quantityError = $derived(attempted && quantity <= 0);

  const validationErrors = $derived.by(() => {
    const errs: string[] = [];
    if (quantity <= 0) errs.push("La quantité doit être ≥ 1.");
    if (needsSource && !who.trim() && !where.trim()) {
      errs.push("Indiquez qui apporte le matériel ou d'où il vient.");
    }
    return errs;
  });

  async function handleSubmit(e: Event) {
    e.preventDefault();
    attempted = true;
    if (validationErrors.length > 0) {
      validationErrors.forEach((err) => toastService.error(err));
      return;
    }

    submitting = true;
    try {
      await onSubmit({
        quantity,
        status,
        who: who.trim(),
        where: where.trim(),
        notes: notes.trim() || undefined,
      });
    } finally {
      submitting = false;
    }
  }
</script>

<form onsubmit={handleSubmit} class="space-y-4">
  <div class="text-base-content/70 py-2 text-sm">
    <div class="mb-2">
      <strong>{headerName}</strong>
      {#if maxQuantity > 0}
        <span class="badge badge-warning float-end"
          >besoin total: {maxQuantity}</span
        >
      {/if}
    </div>
    <p>Indiquez la quantité disponible, empruntable ou à demander.</p>
  </div>

  <div class="grid grid-cols-1 gap-4">
    <fieldset class="fieldset">
      <legend class="fieldset-legend"
        ><Hash class="inline size-4" /> Quantité</legend
      >
      <label class="input w-full {quantityError ? 'input-error' : ''}">
        <input
          type="number"
          min="1"
          bind:value={quantity}
          placeholder="Quantité"
          aria-label="Quantité"
          class="grow"
          required
        />
      </label>
      {#if exceedsMax}
        <span class="text-warning/80 flex items-center gap-1 text-xs">
          <CircleAlert class="size-3" />
          Dépasse la quantité à trouver ({maxQuantity})
        </span>
      {/if}
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend"
        ><CircleDot class="inline size-4" /> Statut</legend
      >
      <select bind:value={status} class="select w-full {statusClass}">
        {#each statuses as s (s.value)}
          <option value={s.value}>{s.label}</option>
        {/each}
      </select>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="required fieldset-legend"
        ><User class="inline size-4" /> Qui ?</legend
      >
      <label class="input w-full {whoError ? 'input-error' : ''}">
        <input
          type="text"
          bind:value={who}
          placeholder="Personne responsable"
          aria-label="Personne responsable"
          class="grow"
        />
      </label>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="required fieldset-legend"
        ><MapPin class="inline size-4" /> Où ?</legend
      >
      <label class="input w-full {whereError ? 'input-error' : ''}">
        <input
          type="text"
          bind:value={where}
          placeholder="Lieu de stockage"
          aria-label="Lieu de stockage"
          class="grow"
        />
      </label>
    </fieldset>

    <fieldset class="fieldset">
      <legend class="fieldset-legend">Notes</legend>
      <textarea
        rows="2"
        bind:value={notes}
        placeholder="Notes supplémentaires..."
        aria-label="Notes supplémentaires"
        class="textarea w-full"
        maxlength="255"></textarea>
    </fieldset>
  </div>
</form>
