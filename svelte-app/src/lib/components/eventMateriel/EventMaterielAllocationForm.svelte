<script lang="ts">
  import type { EventMaterielStatus } from "$lib/types/event-materiel.types";
  import { getEventMaterielStatusConfig } from "$lib/utils/materiel.utils";
  import {
    Hash,
    MapPin,
    User,
    CircleDot,
    CircleAlert,
    Check,
    ExternalLink,
  } from "@lucide/svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import type { HeaderTeamAvailability } from "$lib/utils/materiel-needs-lines";

  interface Props {
    remainingQuantity: number;
    confirmedQuantity: number;
    toCheckQuantity: number;
    /**
     * Sources d'équipes du header en allocation, dérivées par l'appelant :
     * le formulaire les rend sans jamais recalculer de disponibilité.
     * Absent ou vide = rangée de badges actuelle inchangée.
     */
    teamAvailabilities?: HeaderTeamAvailability[];
    /**
     * Redirection « Réserver chez {team} » : l'appelant ferme ce formulaire
     * et ouvre la réservation. Absent = pas de bouton.
     */
    onReserveTeam?: (teamId: string) => void;
    whereSuggestions?: string[];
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
    remainingQuantity,
    confirmedQuantity,
    toCheckQuantity,
    teamAvailabilities = [],
    onReserveTeam,
    whereSuggestions = [],
    presetStatus,
    defaultWho,
    onSubmit,
    onCancel,
  }: Props = $props();

  let quantity = $state(0);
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

  const missingQty = $derived(Math.max(0, remainingQuantity));

  const exceedsMax = $derived(
    remainingQuantity > 0 && quantity > remainingQuantity,
  );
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
    <div class="mb-2 flex flex-wrap items-center gap-1">
      <span class="ml-auto flex flex-wrap gap-1">
        {#if missingQty > 0}
          <span class="badge badge-error">Manque: {missingQty}</span>
        {/if}
        {#if toCheckQuantity > 0}
          <span class="badge badge-warning">vérifier: {toCheckQuantity}</span>
        {/if}
        {#if confirmedQuantity > 0}
          <span class="badge badge-success">Ok: {confirmedQuantity}</span>
        {/if}
        <div class="flex flex-wrap items-center gap-1">
          {#each teamAvailabilities as source (source.teamId)}
            {#if source.reservedBaseline <= 0}
              <span
                class="badge badge-soft badge-sm flex-none tabular-nums {source.availableForPeriod >
                0
                  ? 'badge-info'
                  : 'badge-neutral'}"
                title={source.teamName}
              >
                {source.teamName.slice(0, 8)} : {source.dispoRelative}/{source.totalQty}
              </span>
            {/if}
            {#if source.reservedBaseline > 0}
              <span class="badge badge-success badge-sm flex-none gap-0.5">
                <Check class="size-2.5" />
                {source.teamName}: {source.reservedBaseline}
              </span>
            {/if}
            {#if onReserveTeam}
              <button
                type="button"
                class="btn btn-ghost text-secondary btn-sm gap-1"
                onclick={() => onReserveTeam(source.teamId)}
              >
                <ExternalLink class="size-3" />
                Réserver chez {source.teamName}
              </button>
            {/if}
          {/each}
        </div>
      </span>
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
          {@attach selectOnFocus}
          min="1"
          bind:value={quantity}
          placeholder="Quantité"
          aria-label="Quantité"
          class="grow"
          required
        />
        {#if missingQty > 0}
          <button
            type="button"
            class="btn btn-primary btn-soft btn-sm"
            disabled={quantity === remainingQuantity}
            onclick={() => (quantity = remainingQuantity)}
            aria-label="Utiliser la quantité manquante ({remainingQuantity})"
            title="Utiliser la quantité manquante ({remainingQuantity})"
          >
            +{remainingQuantity}
          </button>
        {/if}
      </label>
      {#if exceedsMax}
        <span class="text-warning/80 flex items-center gap-1 text-xs">
          <CircleAlert class="size-3" />
          Dépasse la quantité à trouver ({remainingQuantity})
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
        ><User class="inline size-4" /> Qui s'en charge ?</legend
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
          list="allocation-where-suggestions"
          placeholder="Lieu de stockage"
          aria-label="Lieu de stockage"
          class="grow"
        />
      </label>
      {#if whereSuggestions.length > 0}
        <datalist id="allocation-where-suggestions">
          {#each whereSuggestions as suggestion (suggestion)}
            <option value={suggestion}></option>
          {/each}
        </datalist>
      {/if}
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
