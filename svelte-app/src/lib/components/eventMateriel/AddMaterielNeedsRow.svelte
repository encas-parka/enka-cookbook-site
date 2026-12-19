<script lang="ts">
  import { Check, Minus, Plus, X } from "@lucide/svelte";
  import {
    materielNeedSourceKey,
    type MaterielNeedLine,
    type MaterielNeedSourceInput,
  } from "$lib/utils/materiel-needs-lines";
  import {
    getMaterielTypeConfig,
    MATERIEL_TYPE_ORDER,
  } from "$lib/utils/materiel.utils";
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";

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
    /** Plancher : mes réservations déjà figées (prêt non éditable) sur ce header. */
    blockedQuantity?: number;
    /** Teams des réservations figées du plancher, nommées dans le hint. */
    blockedTeams?: string[];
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
    blockedQuantity = 0,
    blockedTeams = [],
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
  const canDecrement = $derived(quantity > blockedQuantity);

  /** Apports de la ligne, pour le hint de suppression à quantité 0. */
  const apportParts = $derived.by(() => {
    const parts: string[] = [];
    if (line.confirmedTotalQty > 0) parts.push(`Ok ×${line.confirmedTotalQty}`);
    if (line.toCheckTotalQty > 0)
      parts.push(`À vérifier ×${line.toCheckTotalQty}`);
    return parts;
  });

  function setNeed(value: number) {
    if (!Number.isFinite(value)) return;
    onQuantityChange(Math.max(blockedQuantity, Math.floor(value)));
  }

  /**
   * Resynchronise le DOM après le handler : la valeur bornée peut égaler la
   * valeur d'état précédente (prop inchangée côté Svelte), l'input garderait
   * alors la saisie brute au-delà du plafond.
   */
  function syncNeedInput(e: Event & { currentTarget: HTMLInputElement }) {
    const parsed = parseInt(e.currentTarget.value);
    setNeed(parsed);
    e.currentTarget.value = String(
      Number.isFinite(parsed)
        ? Math.max(blockedQuantity, Math.floor(parsed))
        : quantity,
    );
  }

  function syncReservationInput(
    source: (typeof line.sources)[number],
    sourceKey: string,
    e: Event & { currentTarget: HTMLInputElement },
  ) {
    const parsed = parseInt(e.currentTarget.value);
    // La valeur remontée est déjà plafonnée au besoin courant et à la
    // disponibilité relative : le plafond ne dépend pas du seul parent.
    const bounded = Number.isFinite(parsed)
      ? Math.max(
          0,
          Math.min(Math.floor(parsed), source.dispoRelative, quantity),
        )
      : reservationOf(sourceKey).quantity;
    onReservationQuantityChange(sourceKey, bounded);
    e.currentTarget.value = String(bounded);
  }

  function reservationOf(sourceKey: string): ReservationState {
    const source = [...line.sources, ...(line.compatibleSources ?? [])].find(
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

  /**
   * Message d'une source non éditable (prêt d'équipe figé). La mention
   * « modification de la » ne s'affiche que si l'équipe a déjà une
   * réservation pour cet événement (prêt existant porté par la source) :
   * sans prêt, il n'y a rien à modifier, seulement une création impossible.
   */
  function frozenMessage(source: MaterielNeedSourceInput): string {
    return source.existingLoanId
      ? "Modification de la réservation impossible pour un événement en cours"
      : "Réservation impossible pour un événement en cours";
  }
</script>

<div
  class="border-line bg-base-100 flex flex-col gap-2 rounded-lg border px-3 py-2 {isActive
    ? 'ring-neutral/30 ring-2 ring-inset'
    : ''}"
  data-line-id={line.id}
>
  <div
    class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
  >
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      {#if editableName}
        <input
          type="text"
          class="input input-ghost input-sm w-full min-w-40 font-medium {isActive
            ? 'text-primary'
            : ''} sm:w-auto"
          value={name}
          aria-label="Nom du besoin"
          oninput={(e) => onNameChange?.(e.currentTarget.value)}
        />
      {:else}
        <span class="text-base font-medium {isActive ? 'text-primary' : ''}"
          >{name}</span
        >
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
        {#if source.reservedBaseline <= 0}
          <span
            class="badge badge-soft badge-sm flex-none tabular-nums {source.availableForPeriod >
            0
              ? 'badge-info'
              : 'badge-neutral'}"
            title={source.teamName}
          >
            {source.teamName.slice(0, 8)} : {source.availableForPeriod}/{source.totalQty}
          </span>
        {/if}
        {#if source.reservedBaseline > 0}
          <span class="badge badge-success badge-sm flex-none gap-0.5">
            <Check class="size-2.5" />
            {source.teamName}: {source.reservedBaseline}
          </span>
        {/if}
      {/each}
    </div>

    <div class="flex flex-none flex-wrap items-center justify-end gap-1">
      {#if line.confirmedTotalQty > 0}
        <span class="badge badge-soft badge-success badge-sm tabular-nums"
          >Ok ×{line.confirmedTotalQty}</span
        >
      {/if}
      {#if line.toCheckTotalQty > 0}
        <span class="badge badge-soft badge-sm badge-warning tabular-nums"
          >À vérifier ×{line.toCheckTotalQty}</span
        >
      {/if}
      {#each line.foreignReservations as foreign (foreign.teamName)}
        <span class="badge badge-soft badge-neutral badge-sm tabular-nums"
          >Réservé à {foreign.teamName} ×{foreign.quantity}</span
        >
      {/each}
      <button
        class="btn btn-square btn-ghost btn-md scroll-mt-40"
        onclick={() => setNeed(0)}
        disabled={blockedQuantity > 0 || quantity <= 0}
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
        min={blockedQuantity}
        step="1"
        value={quantity}
        autocomplete="off"
        {@attach selectOnFocus}
        oninput={syncNeedInput}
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

  {#if blockedQuantity > 0}
    <!-- <p class="text-warning text-xs">
      Minimum {blockedQuantity} : réservation {blockedTeams.join(", ")} déjà figée
      — modifiable depuis le prêt.
    </p> -->
  {:else if quantity === 0 && apportParts.length > 0}
    <p class="text-warning text-xs">
      0 supprime ce besoin et ses apports ({apportParts.join(" · ")}) à
      l'enregistrement.
    </p>
  {/if}

  {#snippet sourceBlock(
    source: MaterielNeedSourceInput,
    showName: boolean = false,
  )}
    {const sourceKey = $derived(
      materielNeedSourceKey(source.teamId, source.materielId),
    )}
    {const reservation = $derived(reservationOf(sourceKey))}
    <div
      class="border-base-200 bg-base-200/40 flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5"
      data-source-key={sourceKey}
    >
      {#if showName}
        <span class="text-sm font-medium">{source.materielName}</span>
      {/if}
      <label class="flex cursor-pointer items-center gap-1.5 text-sm">
        <input
          type="checkbox"
          class="checkbox checkbox-sm"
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
            {@attach selectOnFocus}
            oninput={(e) => syncReservationInput(source, sourceKey, e)}
            class="qty-input input input-sm w-14 scroll-mt-40 [appearance:textfield] text-center font-semibold tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            aria-label="Réservation chez {source.teamName}"
          />
          <button
            class="btn btn-square btn-ghost btn-sm scroll-mt-40"
            onclick={() =>
              onReservationQuantityChange(
                sourceKey,
                Math.min(
                  quantity,
                  source.dispoRelative,
                  reservation.quantity + 1,
                ),
              )}
            disabled={reservation.quantity >=
              Math.min(quantity, source.dispoRelative)}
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
          <span class="text-warning text-xs">{frozenMessage(source)}</span>
          <input
            type="number"
            value={source.reservedBaseline}
            disabled={true}
            class="qty-input input input-sm w-14 scroll-mt-40 [appearance:textfield] text-center tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            aria-label="Réservation chez {source.teamName}"
          />
        </div>
      {/if}
    </div>
  {/snippet}

  {#each line.sources as source (materielNeedSourceKey(source.teamId, source.materielId))}
    {#if quantity > 0 || source.reservedBaseline > 0}
      {@render sourceBlock(source)}
    {/if}
  {/each}

  {#if (line.compatibleSources?.length ?? 0) > 0 && quantity > 0}
    <details class="border-base-200 bg-base-200/30 rounded-md px-2 py-1.5">
      <summary class="text-base-content/70 cursor-pointer text-xs">
        Compatibles (variante ou générique) : {line.compatibleSources!.length}
      </summary>
      <p class="text-base-content/60 mt-1 text-xs">
        Réservables ici : la quantité est partagée avec la ligne exacte du
        matériel.
      </p>
      <div class="mt-1 space-y-1.5">
        {#each line.compatibleSources! as source (materielNeedSourceKey(source.teamId, source.materielId))}
          {@render sourceBlock(source, true)}
        {/each}
      </div>
    </details>
  {/if}
</div>
