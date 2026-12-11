<script lang="ts">
  import { Check, Minus, Plus, X } from "@lucide/svelte";
  import {
    materielNeedSourceKey,
    type MaterielNeedLine,
  } from "$lib/utils/materiel-needs-lines";
  import {
    getMaterielTypeConfig,
    MATERIEL_TYPE_ORDER,
  } from "$lib/utils/materiel.utils";

  interface ReservationState {
    checked: boolean;
    quantity: number;
  }

  interface Props {
    line: MaterielNeedLine;
    name: string;
    /** Type de la ligne — éditable seulement pour une ligne custom. */
    type?: string;
    quantity: number;
    /** Plancher imposé par les apports déjà enregistrés sur le header. */
    minQuantity?: number;
    reservations: Record<string, ReservationState>;
    editableName?: boolean;
    editableType?: boolean;
    onQuantityChange: (quantity: number) => void;
    onNameChange?: (name: string) => void;
    onTypeChange?: (type: string) => void;
    onReservationToggle: (sourceKey: string, checked: boolean) => void;
    onReservationQuantityChange: (sourceKey: string, quantity: number) => void;
  }

  let {
    line,
    name,
    type = "other",
    quantity,
    minQuantity = 0,
    reservations,
    editableName = false,
    editableType = false,
    onQuantityChange,
    onNameChange,
    onTypeChange,
    onReservationToggle,
    onReservationQuantityChange,
  }: Props = $props();

  const isActive = $derived(quantity > 0);
  const canDecrement = $derived(quantity > minQuantity);

  function setNeed(value: number) {
    if (!Number.isFinite(value)) return;
    onQuantityChange(Math.max(minQuantity, Math.floor(value)));
  }

  function reservationOf(sourceKey: string): ReservationState {
    const source = line.sources.find(
      (s) => materielNeedSourceKey(s.teamId, s.materielId) === sourceKey,
    );
    return (
      reservations[sourceKey] ?? {
        checked: (source?.reservedBaseline ?? 0) > 0,
        quantity: source?.reservedBaseline ?? 0,
      }
    );
  }

  function takeAll(sourceKey: string, dispoRelative: number, need: number) {
    onReservationQuantityChange(sourceKey, Math.min(need, dispoRelative));
  }
</script>

<div
  class="flex flex-col gap-2 rounded-lg border px-3 py-2 {isActive
    ? 'border-neutral/30 bg-base-100'
    : 'border-neutral/20 bg-base-100/80 '}"
  data-line-id={line.id}
>
  <div
    class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
  >
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      {#if editableName}
        <input
          type="text"
          class="input input-ghost input-sm w-full min-w-40 font-medium sm:w-auto"
          value={name}
          aria-label="Nom du besoin"
          oninput={(e) => onNameChange?.(e.currentTarget.value)}
        />
      {:else}
        <span class="text-base font-medium">{name}</span>
      {/if}

      {#if editableType}
        <label class="flex items-center gap-1 text-xs">
          <span>Type</span>
          <select
            class="select select-sm"
            value={type}
            aria-label="Type"
            onchange={(e) => onTypeChange?.(e.currentTarget.value)}
          >
            {#each MATERIEL_TYPE_ORDER as typeOption (typeOption)}
              <option value={typeOption}
                >{getMaterielTypeConfig(typeOption).label}</option
              >
            {/each}
          </select>
        </label>
      {/if}

      {#each line.sources as source (materielNeedSourceKey(source.teamId, source.materielId))}
        <span
          class="badge badge-soft badge-sm flex-none tabular-nums {source.availableForPeriod >
          0
            ? 'badge-info'
            : 'badge-neutral'}"
          title={source.teamName}
        >
          {source.teamName.slice(0, 8)} : {source.availableForPeriod}/{source.totalQty}
        </span>
        {#if source.reservedBaseline > 0}
          <span class="badge badge-success badge-xs flex-none gap-0.5">
            <Check class="size-2.5" />
            {source.teamName}: {source.reservedBaseline}
          </span>
        {/if}
      {/each}
    </div>

    <div class="flex flex-none flex-wrap items-center justify-end gap-1">
      {#if line.manualConfirmedQty > 0}
        <span class="badge badge-soft badge-success badge-sm tabular-nums"
          >Ok ×{line.manualConfirmedQty}</span
        >
      {/if}
      {#if line.manualToCheckQty > 0}
        <span class="badge badge-soft badge-sm badge-warning tabular-nums"
          >À vérifier ×{line.manualToCheckQty}</span
        >
      {/if}
      {#each line.foreignReservations as foreign (foreign.teamName)}
        <span class="badge badge-soft badge-neutral badge-sm tabular-nums"
          >Réservé par {foreign.teamName} ×{foreign.quantity}</span
        >
      {/each}
      <button
        class="btn btn-square btn-ghost btn-md scroll-mt-40"
        onclick={() => setNeed(0)}
        disabled={minQuantity > 0 || quantity <= 0}
        aria-label="Tout retirer"
      >
        <X class="size-5" />
      </button>
      <button
        class="btn btn-square btn-ghost btn-md scroll-mt-40"
        onclick={() => setNeed(quantity - 1)}
        disabled={!canDecrement}
        aria-label="Diminuer"
      >
        <Minus class="size-5" />
      </button>
      <input
        type="number"
        min={minQuantity}
        step="1"
        value={quantity}
        autocomplete="off"
        onfocus={(e) => e.currentTarget.select()}
        oninput={(e) => setNeed(parseInt(e.currentTarget.value))}
        class="qty-input input input-md w-16 scroll-mt-40 text-center font-semibold tabular-nums {isActive
          ? 'input-primary'
          : ''}"
        aria-label="Quantité"
      />
      <button
        class="btn btn-square btn-ghost btn-md scroll-mt-40"
        onclick={() => setNeed(quantity + 1)}
        aria-label="Augmenter"
      >
        <Plus class="size-5" />
      </button>
    </div>
  </div>

  {#if minQuantity > 0}
    <p class="text-warning text-xs">
      Minimum {minQuantity} : retirez d'abord les apports depuis la liste pour supprimer
      ce besoin.
    </p>
  {/if}

  {#each line.sources as source (materielNeedSourceKey(source.teamId, source.materielId))}
    {@const sourceKey = materielNeedSourceKey(source.teamId, source.materielId)}
    {@const reservation = reservationOf(sourceKey)}
    {#if quantity > 0 || source.reservedBaseline > 0}
      <div
        class="border-base-200 bg-base-200/40 flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5"
        data-source-key={sourceKey}
      >
        <label class="flex cursor-pointer items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            class="checkbox checkbox-xs"
            checked={reservation.checked}
            disabled={!source.loanEditable}
            onchange={(e) =>
              onReservationToggle(sourceKey, e.currentTarget.checked)}
            aria-label="Réserver chez {source.teamName}"
          />
          Réserver chez {source.teamName}
        </label>

        <span class="badge badge-ghost badge-sm tabular-nums">
          dispo {source.availableForPeriod}/{source.totalQty}
        </span>

        {#if source.responsibleName && (source.reservedBaseline > 0 || source.existingLoanId)}
          <span class="text-base-content/70 text-xs"
            >Responsable : {source.responsibleName}</span
          >
        {/if}

        {#if source.loanEditable && reservation.checked}
          <div class="ml-auto flex items-center gap-1">
            <button
              class="btn btn-square btn-ghost btn-sm scroll-mt-40"
              onclick={() =>
                onReservationQuantityChange(
                  sourceKey,
                  Math.max(0, reservation.quantity - 1),
                )}
              disabled={reservation.quantity <= 0}
              aria-label="Diminuer la réservation"
            >
              <Minus class="size-3" />
            </button>
            <input
              type="number"
              min="0"
              max={source.dispoRelative}
              step="1"
              value={reservation.quantity}
              autocomplete="off"
              oninput={(e) =>
                onReservationQuantityChange(
                  sourceKey,
                  parseInt(e.currentTarget.value),
                )}
              class="qty-input input input-sm w-14 scroll-mt-40 [appearance:textfield] text-center font-semibold tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              aria-label="Réservation chez {source.teamName}"
            />
            <button
              class="btn btn-square btn-ghost btn-sm scroll-mt-40"
              onclick={() =>
                onReservationQuantityChange(
                  sourceKey,
                  Math.min(source.dispoRelative, reservation.quantity + 1),
                )}
              disabled={reservation.quantity >= source.dispoRelative}
              aria-label="Augmenter la réservation"
            >
              <Plus class="size-3" />
            </button>
            <button
              class="btn btn-ghost btn-sm"
              onclick={() => takeAll(sourceKey, source.dispoRelative, quantity)}
              disabled={reservation.quantity >=
                Math.min(quantity, source.dispoRelative)}
            >
              Tout
            </button>
          </div>
          {#if reservation.quantity < source.reservedBaseline}
            <span class="text-warning w-full text-xs">
              {reservation.quantity === 0
                ? "Réservation retirée à l'enregistrement"
                : `Réservation modifiée à l'enregistrement (${source.reservedBaseline} → ${reservation.quantity})`}
            </span>
          {/if}
        {:else if source.loanEditable && !reservation.checked && source.reservedBaseline > 0}
          <span class="text-warning text-xs"
            >Réservation retirée à l'enregistrement</span
          >
        {:else if !source.loanEditable}
          <div class="ml-auto flex items-center gap-2">
            <input
              type="number"
              value={source.reservedBaseline}
              disabled={true}
              class="qty-input input input-sm w-14 scroll-mt-40 [appearance:textfield] text-center tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              aria-label="Réservation chez {source.teamName}"
            />
            <span class="text-base-content/60 text-xs"
              >réservation existante, voir le prêt</span
            >
          </div>
        {/if}
      </div>
    {/if}
  {/each}
</div>
